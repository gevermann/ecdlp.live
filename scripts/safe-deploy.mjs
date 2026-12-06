#!/usr/bin/env node
/**
 * Zero-data-loss deployment orchestrator for ecdlp.live.
 *
 * Lifecycle enforced on every site update:
 *   1. Run Vitest (including migration safety & upgrade-preservation tests)
 *   2. Audit remote D1 migration ledger against local `migrations/` (abort on divergence)
 *   3. Record pre-deploy D1 Time Travel recovery bookmark & core table row counts
 *   4. If pending migrations exist: export a logical `.backups/` SQL dump, then apply additive migrations
 *   5. Build web bundle & deploy Worker (`wrangler deploy` or `--dry-run`)
 *   6. Verify post-deploy `PRAGMA foreign_key_check`, assert ZERO row loss across all core tables,
 *      and check live `/api/health`
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createBackup } from "./db-backup.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CONFIG = path.join(ROOT, "wrangler.jsonc");
const MIGRATIONS_DIR = path.join(ROOT, "migrations");
const DB_NAME = "ecdlp-live-db";
const CORE_TABLES = [
  "beacons",
  "daily_challenges",
  "submissions",
  "daily_winners",
  "curve_records",
  "solver_stats",
  "canary_breaches",
];

const args = new Set(process.argv.slice(2));
const DRY_RUN = args.has("--dry-run");
const FORCE_BACKUP = args.has("--backup");
const SKIP_TESTS = args.has("--skip-tests");

function runInherit(cmd, cmdArgs) {
  execFileSync(cmd, cmdArgs, { cwd: ROOT, stdio: "inherit" });
}

function runJson(cmd, cmdArgs) {
  const out = execFileSync(cmd, cmdArgs, {
    cwd: ROOT,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
  return JSON.parse(out);
}

function d1Query(sql) {
  const res = runJson("npx", [
    "wrangler",
    "d1",
    "execute",
    DB_NAME,
    "--remote",
    "--json",
    "--config",
    CONFIG,
    "--command",
    sql,
  ]);
  return res;
}

function getTimeTravelBookmark() {
  const res = runJson("npx", [
    "wrangler",
    "d1",
    "time-travel",
    "info",
    DB_NAME,
    "--json",
    "--config",
    CONFIG,
  ]);
  return res.bookmark;
}

function readCoreCounts() {
  const selectExprs = CORE_TABLES.map((t) => `(SELECT COUNT(*) FROM ${t}) AS ${t}`).join(", ");
  const [res] = d1Query(`SELECT ${selectExprs};`);
  const row = res?.results?.[0];
  if (!row) throw new Error("Failed to query remote D1 core table counts");
  const counts = {};
  for (const t of CORE_TABLES) {
    counts[t] = Number(row[t] ?? 0);
  }
  return counts;
}

function getLocalMigrations() {
  return fs
    .readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith(".sql"))
    .sort();
}

function getRemoteMigrations() {
  const [res] = d1Query("SELECT name FROM d1_migrations ORDER BY id ASC;");
  return (res?.results ?? []).map((r) => String(r.name));
}

function checkForeignKeyIntegrity() {
  const [res] = d1Query("PRAGMA foreign_key_check;");
  const violations = res?.results ?? [];
  if (violations.length > 0) {
    throw new Error(
      `D1 foreign key integrity check failed with ${violations.length} violation(s): ${JSON.stringify(violations)}`
    );
  }
}

async function verifyHealthEndpoint(expectedVersion) {
  const resp = await fetch("https://ecdlp.live/api/health", {
    headers: { "cache-control": "no-cache" },
    signal: AbortSignal.timeout(10_000),
  });
  if (!resp.ok) {
    throw new Error(`/api/health returned HTTP ${resp.status}`);
  }
  const data = await resp.json();
  if (!data?.ok) {
    throw new Error(`/api/health returned ok=false: ${JSON.stringify(data)}`);
  }
  if (!DRY_RUN && expectedVersion && data.version !== expectedVersion) {
    throw new Error(
      `/api/health version mismatch: expected ${expectedVersion}, got ${data.version}`
    );
  }
  return data;
}

async function main() {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
  console.log(
    `\n=== ecdlp.live safe deploy v${pkg.version} ${DRY_RUN ? "(DRY RUN)" : "(PRODUCTION)"} ===\n`
  );

  // 1. Run automated tests including non-destructive migration & DB preservation suites
  if (!SKIP_TESTS) {
    console.log("[1/6] Running test suite & DB migration safety checks...");
    runInherit("npm", ["run", "test:worker"]);
  } else {
    console.log("[1/6] Skipping tests (--skip-tests)");
  }

  // 2. Verify remote D1 migration ledger consistency
  console.log("\n[2/6] Checking remote D1 migration ledger against local migrations/...");
  const localMigrations = getLocalMigrations();
  const remoteMigrations = getRemoteMigrations();
  const localSet = new Set(localMigrations);
  const remoteSet = new Set(remoteMigrations);

  const missingLocally = remoteMigrations.filter((m) => !localSet.has(m));
  if (missingLocally.length > 0) {
    throw new Error(
      `ABORT: Remote D1 has applied migration(s) missing from local migrations/: ${missingLocally.join(", ")}. Never delete or rename applied migrations!`
    );
  }

  const pendingMigrations = localMigrations.filter((m) => !remoteSet.has(m));
  console.log(
    `  Applied remotely: ${remoteMigrations.length} | Local files: ${localMigrations.length} | Pending: ${pendingMigrations.length}`
  );
  if (pendingMigrations.length > 0) {
    console.log(`  Pending migrations: ${pendingMigrations.join(", ")}`);
  }

  // 3. Record pre-deploy D1 Time Travel bookmark & core row counts
  console.log("\n[3/6] Capturing pre-deploy D1 Time Travel bookmark & row counts...");
  const preBookmark = getTimeTravelBookmark();
  const preCounts = readCoreCounts();
  checkForeignKeyIntegrity();
  console.log(`  Bookmark: ${preBookmark}`);
  console.log(`  Pre-deploy counts: ${JSON.stringify(preCounts)}`);

  // 4. Take backup if pending migrations (or --backup) and apply additive migrations
  if (pendingMigrations.length > 0) {
    if (DRY_RUN) {
      console.log(
        `\n[4/6] DRY RUN: would export logical backup and apply ${pendingMigrations.length} pending migration(s).`
      );
    } else {
      console.log("\n[4/6] Exporting pre-migration SQL backup & applying pending migrations...");
      createBackup("pre-migrate");
      runInherit("npx", [
        "wrangler",
        "d1",
        "migrations",
        "apply",
        DB_NAME,
        "--remote",
        "-y",
        "--config",
        CONFIG,
      ]);
    }
  } else if (FORCE_BACKUP && !DRY_RUN) {
    console.log("\n[4/6] No pending migrations; taking requested --backup snapshot...");
    createBackup("pre-deploy");
  } else {
    console.log("\n[4/6] No pending migrations — existing D1 schema and data stay untouched.");
  }

  // 5. Build frontend + deploy Worker (or --dry-run)
  console.log(`\n[5/6] Building web bundle and deploying Worker${DRY_RUN ? " (--dry-run)" : ""}...`);
  runInherit("npm", ["run", "build:web"]);
  const deployArgs = ["wrangler", "deploy", "--config", CONFIG];
  if (DRY_RUN) deployArgs.push("--dry-run");
  runInherit("npx", deployArgs);

  // 6. Post-deploy database preservation & health verification
  console.log("\n[6/6] Verifying post-deploy D1 row preservation, FK integrity, and /api/health...");
  checkForeignKeyIntegrity();
  const postCounts = readCoreCounts();
  console.log(`  Post-deploy counts: ${JSON.stringify(postCounts)}`);

  for (const table of CORE_TABLES) {
    if (postCounts[table] < preCounts[table]) {
      throw new Error(
        `DATA LOSS DETECTED on table '${table}': before=${preCounts[table]}, after=${postCounts[table]}!\n` +
          `Restore immediately via:\n  npx wrangler d1 time-travel restore ${DB_NAME} --bookmark=${preBookmark} --config wrangler.jsonc`
      );
    }
  }

  const health = await verifyHealthEndpoint(pkg.version);
  console.log(
    `  /api/health OK: version=${health.version}, utcDate=${health.utcDate}, round=${health.dailyRound}`
  );
  console.log(
    `\n✓ Safe deploy ${DRY_RUN ? "dry-run " : ""}complete — all ${CORE_TABLES.length} core D1 tables preserved with 0 FK violations.`
  );
  console.log(`  Pre-deploy Time Travel bookmark: ${preBookmark}\n`);
}

main().catch((err) => {
  console.error(`\n✗ Safe deploy FAILED: ${err instanceof Error ? err.message : String(err)}\n`);
  process.exit(1);
});
