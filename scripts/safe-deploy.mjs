#!/usr/bin/env node
/**
 * Zero-data-loss dual-environment deployment orchestrator for ecdlp.live & staging.ecdlp.live.
 *
 * Usage:
 *   node scripts/safe-deploy.mjs --env staging [--dry-run] [--backup] [--skip-tests]
 *   node scripts/safe-deploy.mjs --env prod [--dry-run] [--backup] [--skip-tests] [--allow-unpushed]
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { createBackup, getTimeTravelBookmark } from "./db-backup.mjs";
import { checkOgFreshness } from "./generate-og-previews.mjs";
import {
  CONFIG_PATH,
  CORE_TABLES,
  MANIFEST_DIR,
  MIGRATIONS_DIR,
  ROOT,
  parseEnvArg,
  resolveEnvConfig,
} from "./env-config.mjs";

const argv = process.argv.slice(2);
const flags = new Set(argv);
const ENV_CFG = resolveEnvConfig(parseEnvArg(argv));
const DRY_RUN = flags.has("--dry-run");
const FORCE_BACKUP = flags.has("--backup");
const SKIP_TESTS = flags.has("--skip-tests");
const ALLOW_MAIN = flags.has("--allow-main");
const ALLOW_UNPUSHED = flags.has("--allow-unpushed");

function runInherit(cmd, cmdArgs) {
  execFileSync(cmd, cmdArgs, { cwd: ROOT, stdio: "inherit" });
}

function runCapture(cmd, cmdArgs) {
  return execFileSync(cmd, cmdArgs, {
    cwd: ROOT,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}

function runJson(cmd, cmdArgs) {
  const out = runCapture(cmd, cmdArgs);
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

function getLatestActiveVersionId() {
  try {
    const out = runCapture("npx", [
      "wrangler",
      "deployments",
      "list",
      "--json",
      "--config",
      CONFIG_PATH,
      ...ENV_CFG.wranglerEnvArgs,
    ]);
    const parsed = JSON.parse(out);
    const list = Array.isArray(parsed) ? parsed : parsed?.items ?? parsed?.deployments ?? [];
    if (!Array.isArray(list) || list.length === 0) return null;
    // wrangler deployments list returns chronological or reverse-chronological; pick newest created_on
    const sorted = [...list].sort(
      (a, b) => Date.parse(b.created_on ?? 0) - Date.parse(a.created_on ?? 0)
    );
    return sorted[0]?.versions?.[0]?.version_id ?? null;
  } catch {
    return null;
  }
}

function errorOutputText(err) {
  if (!err || typeof err !== "object") return String(err);
  const parts = [err.message, err.stdout, err.stderr].filter(Boolean);
  return parts.map((p) => (Buffer.isBuffer(p) ? p.toString("utf8") : String(p))).join("\n");
}

function readCoreCounts({ allowMissingTables = false } = {}) {
  const selectExprs = CORE_TABLES.map((t) => `(SELECT COUNT(*) FROM ${t}) AS ${t}`).join(", ");
  try {
    const [res] = d1Query(`SELECT ${selectExprs};`);
    const row = res?.results?.[0];
    if (!row) throw new Error("Failed to query remote D1 core table counts");
    const counts = {};
    for (const t of CORE_TABLES) {
      counts[t] = Number(row[t] ?? 0);
    }
    return counts;
  } catch (err) {
    const msg = errorOutputText(err);
    if (allowMissingTables && /no such table/i.test(msg)) {
      return Object.fromEntries(CORE_TABLES.map((t) => [t, 0]));
    }
    throw err;
  }
}

function getLocalMigrations() {
  return fs
    .readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith(".sql"))
    .sort();
}

function getRemoteMigrations({ allowBootstrap = false } = {}) {
  try {
    const [res] = d1Query("SELECT name FROM d1_migrations ORDER BY id ASC;");
    return (res?.results ?? []).map((r) => String(r.name));
  } catch (err) {
    const msg = errorOutputText(err);
    if (allowBootstrap && /no such table/i.test(msg)) {
      return [];
    }
    throw err;
  }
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

function checkPreflightGates(pkgVersion) {
  const branch = runCapture("git", ["rev-parse", "--abbrev-ref", "HEAD"]);
  const sha = runCapture("git", ["rev-parse", "HEAD"]);
  const dirty = runCapture("git", ["status", "--porcelain"]);

  // 1. Branch & cleanliness gates
  if (ENV_CFG.envName === "prod") {
    if (branch !== "main") {
      throw new Error(
        `ABORT: Production deploys must run from branch 'main' (currently on '${branch}').`
      );
    }
    if (!DRY_RUN && dirty.length > 0) {
      throw new Error(
        `ABORT: Working tree is dirty. Commit or stash changes before deploying production.`
      );
    }
    if (!DRY_RUN && !ALLOW_UNPUSHED) {
      try {
        const originSha = runCapture("git", ["rev-parse", "origin/main"]);
        if (originSha !== sha) {
          throw new Error(
            `ABORT: Local main (${sha.slice(0, 7)}) differs from origin/main (${originSha.slice(0, 7)}). Push first (or pass --allow-unpushed).`
          );
        }
      } catch (err) {
        if (err instanceof Error && err.message.startsWith("ABORT:")) throw err;
      }
    }
  } else {
    if (branch === "main" && !ALLOW_MAIN) {
      throw new Error(
        `ABORT: Refusing to deploy staging from 'main' branch. Switch to 'staging' (or pass --allow-main).`
      );
    }
  }

  // 2. Unified version parity (package.json === Cargo.toml === worker SERVICE_VERSION) BEFORE mutating D1
  const workerIndex = fs.readFileSync(path.join(ROOT, "worker/src/index.ts"), "utf8");
  const usesPkgVersion = /const\s+SERVICE_VERSION\s*=\s*packageJson\.version\b/.test(workerIndex);
  if (!usesPkgVersion) {
    const m = workerIndex.match(/const\s+SERVICE_VERSION\s*=\s*"([^"]+)"/);
    if (!m) {
      throw new Error("Could not locate SERVICE_VERSION in worker/src/index.ts");
    }
    if (m[1] !== pkgVersion) {
      throw new Error(
        `ABORT: Version mismatch before deploy — package.json=${pkgVersion} vs worker/src/index.ts SERVICE_VERSION=${m[1]}.`
      );
    }
  }
  const cargoToml = fs.readFileSync(path.join(ROOT, "Cargo.toml"), "utf8");
  const cargoMatch = cargoToml.match(/\[workspace\.package\][\s\S]*?^version\s*=\s*"([^"]+)"/m);
  if (!cargoMatch) {
    throw new Error("Could not locate [workspace.package] version in Cargo.toml");
  }
  if (cargoMatch[1] !== pkgVersion) {
    throw new Error(
      `ABORT: Version mismatch before deploy — package.json=${pkgVersion} vs Cargo.toml=${cargoMatch[1]}. Run \`npm run release:bump -- ${pkgVersion}\`.`
    );
  }

  // 3. OG preview freshness gate (auto-sync on minor/major staging bumps; hard gate on prod)
  const ogStatus = checkOgFreshness(pkgVersion);
  if (!ogStatus.ok) {
    if (ENV_CFG.envName === "prod") {
      throw new Error(
        `ABORT: OG previews are stale for minor/major release ${ogStatus.majorMinor}:\n` +
          ogStatus.issues.map((i) => `  - ${i}`).join("\n") +
          `\nRun \`npm run og:generate\`, commit, and push before deploying production.`
      );
    } else if (!DRY_RUN) {
      console.log(
        `  ↻ OG previews stale for ${ogStatus.majorMinor} — auto-regenerating for minor/major release...`
      );
      runInherit("node", ["scripts/generate-og-previews.mjs", "--if-minor-or-major"]);
    } else {
      console.warn(
        `  ⚠ DRY RUN: OG previews stale for ${ogStatus.majorMinor} (would auto-regenerate via \`npm run og:sync\`).`
      );
    }
  }

  // 4. WASM freshness warning
  const wasmPath = path.join(ROOT, "web/src/wasm/ecdlp_wasm_bg.wasm");
  if (fs.existsSync(wasmPath)) {
    const wasmMtime = fs.statSync(wasmPath).mtimeMs;
    const rustSrc = path.join(ROOT, "crates/ecdlp-wasm/src/lib.rs");
    if (fs.existsSync(rustSrc) && fs.statSync(rustSrc).mtimeMs > wasmMtime) {
      console.warn(
        "  ⚠ Warning: crates/ecdlp-wasm/src/lib.rs is newer than web/src/wasm/ecdlp_wasm_bg.wasm (run `npm run build:wasm` if WASM changed)."
      );
    }
  }

  return { branch, sha };
}

async function verifyHealthEndpoint(expectedVersion) {
  let lastErr = null;
  for (let attempt = 1; attempt <= 5; attempt++) {
    try {
      const resp = await fetch(`${ENV_CFG.origin}/api/health`, {
        headers: { "cache-control": "no-cache" },
        signal: AbortSignal.timeout(10_000),
      });
      if (!resp.ok) {
        throw new Error(`${ENV_CFG.origin}/api/health returned HTTP ${resp.status}`);
      }
      const data = await resp.json();
      if (!data?.ok) {
        throw new Error(`${ENV_CFG.origin}/api/health returned ok=false: ${JSON.stringify(data)}`);
      }
      if (!DRY_RUN && expectedVersion && data.version !== expectedVersion) {
        throw new Error(
          `/api/health version mismatch: expected ${expectedVersion}, got ${data.version}`
        );
      }
      if (!DRY_RUN && data.environment && data.environment !== ENV_CFG.expectedHealthEnv) {
        throw new Error(
          `/api/health environment mismatch: expected ${ENV_CFG.expectedHealthEnv}, got ${data.environment}`
        );
      }
      return data;
    } catch (err) {
      lastErr = err;
      if (attempt < 5) {
        await new Promise((r) => setTimeout(r, 3000));
      }
    }
  }
  throw lastErr;
}

async function verifyStagingNoIndex() {
  const robotsResp = await fetch(`${ENV_CFG.origin}/robots.txt`, {
    headers: { "cache-control": "no-cache" },
    signal: AbortSignal.timeout(10_000),
  });
  const robotsText = await robotsResp.text();
  const robotsHeader = (robotsResp.headers.get("x-robots-tag") ?? "").toLowerCase();
  if (!robotsText.includes("Disallow: /") || !robotsHeader.includes("noindex")) {
    throw new Error(
      `Staging anti-SEO check FAILED on /robots.txt (X-Robots-Tag='${robotsHeader}', body='${robotsText.slice(0, 80)}')`
    );
  }

  const homeResp = await fetch(`${ENV_CFG.origin}/`, {
    headers: { "cache-control": "no-cache" },
    signal: AbortSignal.timeout(10_000),
  });
  const homeHtml = await homeResp.text();
  const homeHeader = (homeResp.headers.get("x-robots-tag") ?? "").toLowerCase();
  if (!homeHeader.includes("noindex") || !homeHtml.includes('content="noindex, nofollow"')) {
    throw new Error(
      `Staging anti-SEO check FAILED on / (X-Robots-Tag='${homeHeader}', meta noindex present=${homeHtml.includes("noindex")})`
    );
  }
  console.log("  Staging anti-SEO check OK: robots.txt Disallow:/ & X-Robots-Tag: noindex, nofollow verified.");
}

async function main() {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
  const modeLabel = DRY_RUN ? "DRY RUN" : ENV_CFG.envName.toUpperCase();
  console.log(
    `\n=== ${ENV_CFG.workerName} safe deploy v${pkg.version} (${modeLabel}) ===\n` +
      `  Target URL: ${ENV_CFG.origin}\n` +
      `  Target DB:  ${ENV_CFG.dbName} (${ENV_CFG.dbId})\n`
  );

  // 0. Pre-flight isolation & branch/version checks
  const { branch, sha } = checkPreflightGates(pkg.version);
  console.log(`[0/6] Pre-flight gates passed (branch=${branch}, sha=${sha.slice(0, 7)}, version=${pkg.version})`);

  // 1. Run automated tests
  if (!SKIP_TESTS) {
    console.log("\n[1/6] Running test suite & DB migration safety checks...");
    runInherit("npm", ["run", "test:worker"]);
  } else {
    console.log("\n[1/6] Skipping tests (--skip-tests)");
  }

  // 2. Verify remote D1 migration ledger consistency
  console.log("\n[2/6] Checking remote D1 migration ledger against local migrations/...");
  const isStaging = ENV_CFG.envName === "staging";
  const localMigrations = getLocalMigrations();
  const remoteMigrations = getRemoteMigrations({ allowBootstrap: isStaging });
  const localSet = new Set(localMigrations);
  const remoteSet = new Set(remoteMigrations);

  const missingLocally = remoteMigrations.filter((m) => !localSet.has(m));
  if (missingLocally.length > 0) {
    throw new Error(
      `ABORT: Remote D1 (${ENV_CFG.dbName}) has applied migration(s) missing locally: ${missingLocally.join(", ")}. Never delete or rename applied migrations!`
    );
  }

  const pendingMigrations = localMigrations.filter((m) => !remoteSet.has(m));
  const isFreshBootstrap = isStaging && remoteMigrations.length === 0;
  console.log(
    `  Applied remotely: ${remoteMigrations.length} | Local files: ${localMigrations.length} | Pending: ${pendingMigrations.length}${isFreshBootstrap ? " (fresh staging bootstrap)" : ""}`
  );
  if (pendingMigrations.length > 0) {
    console.log(`  Pending migrations: ${pendingMigrations.join(", ")}`);
  }

  // 3. Record pre-deploy Time Travel bookmark, Worker Version ID & core row counts
  console.log("\n[3/6] Capturing pre-deploy D1 Time Travel bookmark, Worker version & row counts...");
  const preBookmark = getTimeTravelBookmark(ENV_CFG);
  const previousVersionId = getLatestActiveVersionId();
  const preCounts = readCoreCounts({ allowMissingTables: isFreshBootstrap });
  if (!isFreshBootstrap) {
    checkForeignKeyIntegrity();
  }
  console.log(`  Previous Worker Version: ${previousVersionId ?? "(first deployment)"}`);
  console.log(`  Pre-deploy Bookmark:     ${preBookmark}`);
  console.log(`  Pre-deploy counts:       ${JSON.stringify(preCounts)}`);

  // 4. Backup (when pending migrations or --backup) and apply additive migrations
  if (pendingMigrations.length > 0) {
    if (DRY_RUN) {
      console.log(
        `\n[4/6] DRY RUN: would export logical backup and apply ${pendingMigrations.length} pending migration(s) to ${ENV_CFG.dbName}.`
      );
    } else {
      console.log(`\n[4/6] Exporting pre-migration SQL backup & applying pending migrations to ${ENV_CFG.dbName}...`);
      if (!isFreshBootstrap) {
        createBackup("pre-migrate", ENV_CFG.envName);
      }
      runInherit("npx", [
        "wrangler",
        "d1",
        "migrations",
        "apply",
        ENV_CFG.dbName,
        "--remote",
        "-y",
        "--config",
        CONFIG_PATH,
        ...ENV_CFG.wranglerEnvArgs,
      ]);
    }
  } else if (FORCE_BACKUP && !DRY_RUN && !isFreshBootstrap) {
    console.log("\n[4/6] No pending migrations; taking requested --backup snapshot...");
    createBackup("pre-deploy", ENV_CFG.envName);
  } else {
    console.log("\n[4/6] No pending migrations — existing D1 schema and data stay untouched.");
  }

  // 5. Build web bundle & deploy Worker
  console.log(`\n[5/6] Building web bundle and deploying ${ENV_CFG.workerName}${DRY_RUN ? " (--dry-run)" : ""}...`);
  runInherit("npm", ["run", "build:web"]);
  const deployArgs = ["wrangler", "deploy", "--config", CONFIG_PATH, ...ENV_CFG.wranglerEnvArgs];
  if (DRY_RUN) deployArgs.push("--dry-run");
  runInherit("npx", deployArgs);

  // 6. Post-deploy verification & deploy receipt persistence
  console.log("\n[6/6] Verifying post-deploy D1 row preservation, FK integrity, and /api/health...");
  if (!DRY_RUN || !isFreshBootstrap) {
    checkForeignKeyIntegrity();
  }
  const postCounts = readCoreCounts({ allowMissingTables: DRY_RUN && isFreshBootstrap });
  console.log(`  Post-deploy counts: ${JSON.stringify(postCounts)}`);

  for (const table of CORE_TABLES) {
    if (postCounts[table] < preCounts[table]) {
      const envFlag = ENV_CFG.envName === "staging" ? " --env staging" : "";
      throw new Error(
        `DATA LOSS DETECTED on table '${table}': before=${preCounts[table]}, after=${postCounts[table]}!\n` +
          `Restore immediately via:\n  npx wrangler d1 time-travel restore ${ENV_CFG.dbName} --bookmark=${preBookmark} --config wrangler.jsonc${envFlag}`
      );
    }
  }

  if (!DRY_RUN) {
    const newVersionId = getLatestActiveVersionId();
    const postBookmark = getTimeTravelBookmark(ENV_CFG);
    fs.mkdirSync(MANIFEST_DIR, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    const manifest = {
      env: ENV_CFG.envName,
      workerName: ENV_CFG.workerName,
      origin: ENV_CFG.origin,
      dbName: ENV_CFG.dbName,
      dbId: ENV_CFG.dbId,
      gitBranch: branch,
      gitSha: sha,
      packageVersion: pkg.version,
      previousVersionId,
      newVersionId,
      preBookmark,
      postBookmark,
      appliedMigrations: pendingMigrations,
      preCounts,
      postCounts,
      deployedAtUtc: new Date().toISOString(),
    };
    const manifestFile = path.join(MANIFEST_DIR, `${ENV_CFG.envName}-${stamp}-v${pkg.version}.json`);
    const latestFile = path.join(MANIFEST_DIR, `latest-${ENV_CFG.envName}.json`);
    fs.writeFileSync(manifestFile, JSON.stringify(manifest, null, 2) + "\n");
    fs.writeFileSync(latestFile, JSON.stringify(manifest, null, 2) + "\n");
    console.log(`  Saved deploy receipt: ${path.relative(ROOT, manifestFile)}`);

    const health = await verifyHealthEndpoint(pkg.version);
    console.log(
      `  /api/health OK: version=${health.version}, env=${health.environment ?? "n/a"}, curves=${health.curveCount ?? "n/a"}, utcDate=${health.utcDate}, round=${health.dailyRound}`
    );

    if (isStaging) {
      await verifyStagingNoIndex();
    }
  }

  console.log(
    `\n✓ Safe deploy ${DRY_RUN ? "dry-run " : ""}complete for ${ENV_CFG.workerName} (${ENV_CFG.origin}) — all ${CORE_TABLES.length} core D1 tables preserved with 0 FK violations.`
  );
  console.log(`  Pre-deploy Time Travel bookmark: ${preBookmark}\n`);
}

main().catch((err) => {
  console.error(`\n✗ Safe deploy FAILED: ${err instanceof Error ? err.message : String(err)}\n`);
  process.exit(1);
});
