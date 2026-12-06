#!/usr/bin/env node
/**
 * Two-tier safe rollback orchestrator for ecdlp.live (prod) and staging.ecdlp.live (staging).
 *
 * Tier 1 (Fast Code Rollback, <30s, ZERO data loss):
 *   node scripts/rollback.mjs --env prod --tier 1 [--to-version <uuid>] [--reason "..."] [--dry-run]
 *
 * Tier 2 (Full Code + D1 Time Travel Rollback, ~2m, point-in-time DB restore):
 *   node scripts/rollback.mjs --env prod --tier 2 --confirm-data-loss [--bookmark <bm>] [--reason "..."] [--dry-run]
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { createBackup, getTimeTravelBookmark } from "./db-backup.mjs";
import {
  CONFIG_PATH,
  CORE_TABLES,
  MANIFEST_DIR,
  ROOT,
  getArgValue,
  parseEnvArg,
  resolveEnvConfig,
} from "./env-config.mjs";

const argv = process.argv.slice(2);
const flags = new Set(argv);
const ENV_CFG = resolveEnvConfig(parseEnvArg(argv));
const TIER = Number(getArgValue("--tier", argv) ?? "1");
const DRY_RUN = flags.has("--dry-run");
const CONFIRM_DATA_LOSS = flags.has("--confirm-data-loss");
const FORCE = flags.has("--force");
const REASON = getArgValue("--reason", argv) ?? `Tier ${TIER} safe rollback (${ENV_CFG.envName})`;
const MANIFEST_OVERRIDE = getArgValue("--manifest", argv);
const TO_VERSION_OVERRIDE = getArgValue("--to-version", argv);
const BOOKMARK_OVERRIDE = getArgValue("--bookmark", argv);

function runInherit(cmd, args) {
  execFileSync(cmd, args, {
    cwd: ROOT,
    stdio: ["ignore", "inherit", "inherit"],
    env: { ...process.env, CI: "true" },
  });
}

function runJson(cmd, args) {
  const out = execFileSync(cmd, args, {
    cwd: ROOT,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
  return JSON.parse(out);
}

function d1Query(sql) {
  return runJson("npx", [
    "wrangler",
    "d1",
    "execute",
    ENV_CFG.dbName,
    "--remote",
    "--json",
    "--config",
    CONFIG_PATH,
    ...ENV_CFG.wranglerEnvArgs,
    "--command",
    sql,
  ]);
}

function loadManifest() {
  const filePath = MANIFEST_OVERRIDE
    ? path.resolve(ROOT, MANIFEST_OVERRIDE)
    : path.join(MANIFEST_DIR, `latest-${ENV_CFG.envName}.json`);
  if (!fs.existsSync(filePath)) return null;
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

function readCoreCounts() {
  const selectExprs = CORE_TABLES.map((t) => `(SELECT COUNT(*) FROM ${t}) AS ${t}`).join(", ");
  const [res] = d1Query(`SELECT ${selectExprs};`);
  const row = res?.results?.[0] ?? {};
  const counts = {};
  for (const t of CORE_TABLES) counts[t] = Number(row[t] ?? 0);
  return counts;
}

async function purgeEdgeCacheIfConfigured() {
  const token = process.env.ECDLP_ADMIN_TOKEN?.trim();
  if (!token) {
    console.log(
      `  ℹ Set ECDLP_ADMIN_TOKEN to auto-purge Workers Cache, or run:\n` +
        `    curl -X POST -H "Authorization: Bearer <ADMIN_TOKEN>" ${ENV_CFG.origin}/api/admin/cache/purge`
    );
    return;
  }
  try {
    const resp = await fetch(`${ENV_CFG.origin}/api/admin/cache/purge`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(10_000),
    });
    if (resp.ok) {
      console.log(`  ✓ Purged Workers edge cache via ${ENV_CFG.origin}/api/admin/cache/purge`);
    } else {
      console.warn(`  ⚠ Cache purge returned HTTP ${resp.status}`);
    }
  } catch (err) {
    console.warn(`  ⚠ Cache purge request failed: ${err instanceof Error ? err.message : String(err)}`);
  }
}

async function verifyHealth() {
  for (let attempt = 1; attempt <= 5; attempt++) {
    try {
      const resp = await fetch(`${ENV_CFG.origin}/api/health`, {
        headers: { "cache-control": "no-cache" },
        signal: AbortSignal.timeout(10_000),
      });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const data = await resp.json();
      if (!data?.ok) throw new Error(`ok=false: ${JSON.stringify(data)}`);
      return data;
    } catch (err) {
      if (attempt === 5) throw err;
      await new Promise((r) => setTimeout(r, 2500));
    }
  }
}

async function main() {
  if (TIER !== 1 && TIER !== 2) {
    throw new Error(`Invalid --tier '${TIER}'. Expected 1 (Worker only) or 2 (Worker + D1 Time Travel).`);
  }

  const manifest = loadManifest();
  const targetVersionId = TO_VERSION_OVERRIDE ?? manifest?.previousVersionId ?? null;
  const targetBookmark = BOOKMARK_OVERRIDE ?? manifest?.preBookmark ?? null;

  console.log(
    `\n=== ${ENV_CFG.workerName} SAFE ROLLBACK — TIER ${TIER} ${DRY_RUN ? "(DRY RUN)" : ""} ===`
  );
  console.log(`  Origin:          ${ENV_CFG.origin}`);
  console.log(`  Database:        ${ENV_CFG.dbName} (${ENV_CFG.dbId})`);
  console.log(`  Target Version:  ${targetVersionId ?? "(wrangler default previous)"}`);
  if (TIER === 2) {
    console.log(`  Target Bookmark: ${targetBookmark ?? "(missing!)"}`);
  }
  console.log(`  Reason:          ${REASON}\n`);

  if (TIER === 2 && !targetBookmark) {
    throw new Error(
      "ABORT: Tier 2 rollback requires a D1 Time Travel bookmark (via latest deploy manifest or --bookmark=<bm>)."
    );
  }
  if (TIER === 2 && !DRY_RUN && !CONFIRM_DATA_LOSS) {
    throw new Error(
      "ABORT: Tier 2 restores D1 to an earlier Time Travel bookmark (discarding post-bookmark writes). Pass --confirm-data-loss to proceed."
    );
  }

  // Warn if rolling back with new-curve submissions present (informational; v3.0.9+ handles them safely)
  try {
    const [r] = d1Query(
      "SELECT COUNT(*) AS cnt FROM submissions WHERE curve_id IN ('ecdlp-80','ecdlp-96');"
    );
    const newCurveCount = Number(r?.results?.[0]?.cnt ?? 0);
    if (newCurveCount > 0 && TIER === 1) {
      console.log(
        `  ℹ Note: ${newCurveCount} verified ecdlp-80/ecdlp-96 submission(s) exist in ${ENV_CFG.dbName}. ` +
          `v3.0.9+ handles these safely; if rolling back earlier than v3.0.9, prefer Tier 2 or pass --force.`
      );
      if (manifest && manifest.packageVersion === "3.0.8" && !FORCE && !DRY_RUN) {
        throw new Error("Refusing Tier 1 rollback onto v3.0.8 with 80/96 rows present (pass --force or use Tier 2).");
      }
    }
  } catch (err) {
    if (err instanceof Error && err.message.startsWith("Refusing")) throw err;
  }

  if (DRY_RUN) {
    console.log("DRY RUN plan:");
    console.log(
      `  1. npx wrangler rollback ${targetVersionId ?? ""} --yes -m ${JSON.stringify(REASON)} --config wrangler.jsonc ${ENV_CFG.wranglerEnvArgs.join(" ")}`
    );
    if (TIER === 2) {
      console.log(`  2. Snapshot pre-rollback SQL backup + Time Travel bookmark`);
      console.log(
        `  3. npx wrangler d1 time-travel restore ${ENV_CFG.dbName} --bookmark=${targetBookmark} --config wrangler.jsonc ${ENV_CFG.wranglerEnvArgs.join(" ")}`
      );
    }
    console.log(`  ${TIER === 2 ? 4 : 2}. Purge edge cache + verify PRAGMA foreign_key_check & /api/health\n`);
    return;
  }

  // Tier 2 safety net: snapshot current DB BEFORE touching anything so rollback itself is reversible
  if (TIER === 2) {
    console.log("[1/4] Capturing pre-rollback safety backup & reversible Time Travel bookmark...");
    const preRollback = createBackup("pre-rollback", ENV_CFG.envName);
    fs.mkdirSync(MANIFEST_DIR, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    fs.writeFileSync(
      path.join(MANIFEST_DIR, `rollback-${ENV_CFG.envName}-${stamp}.json`),
      JSON.stringify(
        {
          env: ENV_CFG.envName,
          tier: 2,
          reason: REASON,
          rolledBackToVersion: targetVersionId,
          restoredToBookmark: targetBookmark,
          reversibleForwardBookmark: preRollback.bookmark,
          executedAtUtc: new Date().toISOString(),
        },
        null,
        2
      ) + "\n"
    );
  }

  // Step A (ALWAYS Worker FIRST so new Worker code stops writing before any DB Time Travel restore!)
  console.log(`\n[${TIER === 2 ? "2/4" : "1/2"}] Rolling back Worker ${ENV_CFG.workerName}...`);
  const rbArgs = ["wrangler", "rollback"];
  if (targetVersionId) rbArgs.push(targetVersionId);
  rbArgs.push("--yes", "-m", REASON, "--config", CONFIG_PATH, ...ENV_CFG.wranglerEnvArgs);
  runInherit("npx", rbArgs);

  // Step B (Tier 2 only): Restore D1 to pre-deploy bookmark
  if (TIER === 2) {
    console.log(`\n[3/4] Restoring ${ENV_CFG.dbName} to Time Travel bookmark ${targetBookmark}...`);
    runInherit("npx", [
      "wrangler",
      "d1",
      "time-travel",
      "restore",
      ENV_CFG.dbName,
      `--bookmark=${targetBookmark}`,
      "--config",
      CONFIG_PATH,
      ...ENV_CFG.wranglerEnvArgs,
    ]);
  }

  // Step C: Cache purge + post-rollback verification
  console.log(`\n[${TIER === 2 ? "4/4" : "2/2"}] Purging edge cache & verifying DB integrity + /api/health...`);
  await purgeEdgeCacheIfConfigured();

  const [fkRes] = d1Query("PRAGMA foreign_key_check;");
  const fkViolations = fkRes?.results ?? [];
  if (fkViolations.length > 0) {
    throw new Error(`PRAGMA foreign_key_check FAILED after rollback: ${JSON.stringify(fkViolations)}`);
  }
  const counts = readCoreCounts();
  const postBookmark = getTimeTravelBookmark(ENV_CFG);
  const health = await verifyHealth();

  console.log(`  Post-rollback counts:   ${JSON.stringify(counts)}`);
  console.log(`  Post-rollback bookmark: ${postBookmark}`);
  console.log(
    `  /api/health OK:         version=${health.version}, env=${health.environment ?? "n/a"}, curves=${health.curveCount ?? "n/a"}`
  );
  console.log(`\n✓ Tier ${TIER} rollback complete on ${ENV_CFG.workerName} (${ENV_CFG.origin}).\n`);
}

main().catch((err) => {
  console.error(`\n✗ Rollback FAILED: ${err instanceof Error ? err.message : String(err)}\n`);
  process.exit(1);
});
