#!/usr/bin/env node
/**
 * Four-tier content-addressed test runner & cache for ecdlp.live.
 *
 * Splits verification into:
 *   - `typecheck`      (tsc -p tsconfig.build.json --noEmit)
 *   - `fast`           (13 quick UI, protocol, API, DB, social & chart suites)
 *   - `crypto-core`    (40-curve BigInt RFC 9380/ECDSA/EdDSA/SchnorrQ + Python audit)
 *   - `e2e-quarantine` (Worker + SQLite D1 quarantine, pending receipt & canary banner E2E)
 *
 * Results are cached in `.wrangler/test-cache.json` keyed by content tree hashes
 * (independent of git commit SHA), so tests run asynchronously right after staging
 * deploys (and on GitHub Actions CI) and hit cache instantly when squashing
 * staging -> main for production.
 *
 * Usage:
 *   node scripts/test-cache.mjs                  # ensure all 4 tiers pass (using cache / CI)
 *   node scripts/test-cache.mjs --typecheck      # typecheck tier only
 *   node scripts/test-cache.mjs --fast           # fast tier only
 *   node scripts/test-cache.mjs --crypto-core    # pure 40-curve crypto + Python audit tier
 *   node scripts/test-cache.mjs --e2e-quarantine # Worker + D1 quarantine/canary E2E tier
 *   node scripts/test-cache.mjs --crypto         # both crypto-core + e2e-quarantine
 *   node scripts/test-cache.mjs --force          # bypass cache/CI and re-run selected tiers
 *   node scripts/test-cache.mjs --no-ci          # skip GitHub Actions CI cache hydration
 *   node scripts/test-cache.mjs --status         # print cache HIT/MISS status
 *   node scripts/test-cache.mjs --background     # run uncached tiers detached at low priority
 */
import { execFileSync, spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  computeCryptoCoreTreeHash,
  computeE2eQuarantineTreeHash,
  computeFastTestTreeHash,
  computeWebTreeHash,
} from "./tree-hash.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const WRANGLER_DIR = path.join(ROOT, ".wrangler");
const CACHE_PATH = path.join(WRANGLER_DIR, "test-cache.json");
const BG_LOCK_PATH = path.join(WRANGLER_DIR, "bg-test.lock.json");
const BG_LOG_PATH = path.join(WRANGLER_DIR, "bg-test-cache.log");
const CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const CI_WORKFLOW_FILE = "ci-staging.yml";

export const FAST_TEST_FILES = [
  "worker/src/protocolAndHof.test.ts",
  "worker/src/db.test.ts",
  "worker/src/social.test.ts",
  "worker/src/scoreArrival.test.ts",
  "worker/src/solar.test.ts",
  "worker/src/specialKeys.test.ts",
  "worker/src/startDate.test.ts",
  "worker/src/proofOgImage.test.ts",
  "worker/src/solverLinks.test.ts",
  "web/src/lib/chartLabelLayout.test.ts",
  "web/src/lib/movTrace.test.ts",
  "web/src/lib/offlineBundleVerify.test.ts",
  "web/src/lib/predictedZone.test.ts",
  "web/src/lib/useDropCountdown.test.ts",
];

export const CRYPTO_CORE_TEST_FILES = ["worker/src/crypto.test.ts"];

export const E2E_QUARANTINE_TEST_FILES = [
  "worker/src/pending.test.ts",
  "worker/src/banner.test.ts",
  "worker/src/transparencyLog.test.ts",
];

export const CRYPTO_TEST_FILES = [
  ...CRYPTO_CORE_TEST_FILES,
  ...E2E_QUARANTINE_TEST_FILES,
];

const TIER_SPEC = {
  typecheck: {
    label: "typecheck (tsc -p tsconfig.build.json --noEmit)",
    kind: "tsc",
    computeHash: computeWebTreeHash,
  },
  fast: {
    label: "fast (13 UI, protocol, API, DB & social suites)",
    kind: "vitest",
    files: FAST_TEST_FILES,
    computeHash: computeFastTestTreeHash,
    maxWorkers: "2",
  },
  "crypto-core": {
    label: "crypto-core (40-curve BigInt vectors & Python audit)",
    kind: "vitest",
    files: CRYPTO_CORE_TEST_FILES,
    computeHash: computeCryptoCoreTreeHash,
    maxWorkers: "1",
  },
  "e2e-quarantine": {
    label: "e2e-quarantine (Worker + SQLite D1 quarantine & canary E2E)",
    kind: "vitest",
    files: E2E_QUARANTINE_TEST_FILES,
    computeHash: computeE2eQuarantineTreeHash,
    maxWorkers: "2",
  },
};

export const ALL_TIERS = ["typecheck", "fast", "crypto-core", "e2e-quarantine"];

export function readTestCache() {
  if (!fs.existsSync(CACHE_PATH)) return {};
  try {
    return JSON.parse(fs.readFileSync(CACHE_PATH, "utf8")) || {};
  } catch {
    return {};
  }
}

function writeTestCache(cache) {
  fs.mkdirSync(WRANGLER_DIR, { recursive: true });
  fs.writeFileSync(CACHE_PATH, JSON.stringify(cache, null, 2) + "\n", "utf8");
}

function isFreshEntry(entry, expectedHash) {
  if (!entry || entry.treeHash !== expectedHash) return false;
  const ts = Date.parse(entry.passedAtUtc || "");
  if (!Number.isFinite(ts)) return false;
  return Date.now() - ts < CACHE_TTL_MS;
}

function isPidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function readBgLock() {
  if (!fs.existsSync(BG_LOCK_PATH)) return null;
  try {
    const data = JSON.parse(fs.readFileSync(BG_LOCK_PATH, "utf8"));
    if (isPidAlive(data?.pid)) return data;
  } catch {}
  return null;
}

export function getTestCacheStatus(tiers = ALL_TIERS) {
  const cache = readTestCache();
  const result = {};
  for (const tier of tiers) {
    const spec = TIER_SPEC[tier];
    const hash = spec.computeHash();
    const entry = cache[tier];
    result[tier] = {
      hit: isFreshEntry(entry, hash),
      treeHash: hash,
      cachedAtUtc: entry?.passedAtUtc ?? null,
      durationSec: entry?.durationSec ?? null,
      source: entry?.source ?? "local",
    };
  }
  return result;
}

function gitCapture(args) {
  try {
    return execFileSync("git", args, {
      cwd: ROOT,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return "";
  }
}

/**
 * Checks whether GitHub Actions `ci-staging.yml` has already passed green for a commit
 * whose git tree (`<ref>^{tree}`) is byte-for-byte identical to the clean working tree
 * (including staging commits right before a squash onto main). Silently no-ops if
 * the tree is dirty, `gh` is unavailable/unauthenticated, or offline.
 */
export function tryHydrateCacheFromGitHubCi(tiers = ALL_TIERS) {
  if (process.env.GITHUB_ACTIONS === "true" || process.env.ECDLP_NO_CI_CACHE === "1") {
    return false;
  }
  const status = getTestCacheStatus(tiers);
  const missing = tiers.filter((t) => !status[t].hit);
  if (missing.length === 0) return false;

  // Never trust CI against uncommitted local edits
  if (gitCapture(["status", "--porcelain"]).length > 0) return false;

  const headTree = gitCapture(["rev-parse", "HEAD^{tree}"]);
  if (!headTree) return false;

  const candidateShas = [];
  for (const ref of ["HEAD", "origin/staging", "origin/main", "staging", "main"]) {
    const sha = gitCapture(["rev-parse", ref]);
    if (!sha || candidateShas.includes(sha)) continue;
    const tree = gitCapture(["rev-parse", `${sha}^{tree}`]);
    if (tree === headTree) {
      candidateShas.push(sha);
    }
  }
  if (candidateShas.length === 0) return false;

  for (const sha of candidateShas) {
    let raw = "";
    try {
      raw = execFileSync(
        "gh",
        [
          "run",
          "list",
          "--workflow",
          CI_WORKFLOW_FILE,
          "--commit",
          sha,
          "--status",
          "completed",
          "--limit",
          "5",
          "--json",
          "conclusion,databaseId,updatedAt,headSha",
        ],
        {
          cwd: ROOT,
          encoding: "utf8",
          timeout: 4500,
          stdio: ["ignore", "pipe", "ignore"],
        }
      ).trim();
    } catch {
      return false;
    }

    let runs;
    try {
      runs = JSON.parse(raw);
    } catch {
      continue;
    }
    const green = Array.isArray(runs)
      ? runs.find((r) => r?.conclusion === "success")
      : null;
    if (!green) continue;

    const latestCache = readTestCache();
    const allStatus = getTestCacheStatus(ALL_TIERS);
    const passedAtUtc = green.updatedAt || new Date().toISOString();
    for (const tier of ALL_TIERS) {
      if (!allStatus[tier].hit) {
        const spec = TIER_SPEC[tier];
        latestCache[tier] = {
          treeHash: allStatus[tier].treeHash,
          passedAtUtc,
          durationSec: 0,
          files: spec.files ? spec.files.length : 1,
          source: `github-ci#${green.databaseId}`,
          ciCommit: sha.slice(0, 7),
        };
      }
    }
    writeTestCache(latestCache);
    console.log(
      `  ✓ Hydrated [${missing.join(", ")}] from green GitHub Actions CI run #${green.databaseId} (${sha.slice(0, 7)}, identical tree)`
    );
    return true;
  }

  return false;
}

function runTier(tier, hash) {
  const spec = TIER_SPEC[tier];
  const started = Date.now();
  let res;
  if (spec.kind === "tsc") {
    console.log("  ▶ Running typecheck tier (tsc -p tsconfig.build.json --noEmit)...");
    const tscBin = path.join(ROOT, "node_modules", ".bin", "tsc");
    res = spawnSync(tscBin, ["-p", "tsconfig.build.json", "--noEmit"], {
      cwd: ROOT,
      stdio: "inherit",
      env: process.env,
    });
  } else {
    console.log(
      `  ▶ Running ${tier} test tier (${spec.files.length} file${spec.files.length === 1 ? "" : "s"}, maxWorkers=${spec.maxWorkers})...`
    );
    const vitestBin = path.join(ROOT, "node_modules", ".bin", "vitest");
    res = spawnSync(
      vitestBin,
      ["run", `--maxWorkers=${spec.maxWorkers}`, ...spec.files],
      {
        cwd: ROOT,
        stdio: "inherit",
        env: process.env,
      }
    );
  }
  if (res.status !== 0) {
    throw new Error(`Verification ${tier} tier failed (exit ${res.status ?? "unknown"})`);
  }
  const durationSec = Number(((Date.now() - started) / 1000).toFixed(1));
  const latestCache = readTestCache();
  latestCache[tier] = {
    treeHash: hash,
    passedAtUtc: new Date().toISOString(),
    durationSec,
    files: spec.files ? spec.files.length : 1,
    source: "local",
  };
  writeTestCache(latestCache);
  console.log(`  ✓ ${tier} tier passed in ${durationSec}s (cached ${hash.slice(0, 12)})`);
}

/**
 * Ensures the requested verification tiers pass for the current working tree, using
 * cached local results or a green GitHub Actions CI run on the exact same tree when
 * fresh. If a matching background test run is already in progress, waits for it
 * instead of duplicating CPU work.
 */
export async function ensureTestsCached({
  tiers = ALL_TIERS,
  force = false,
  skipBgWait = false,
  allowCi = true,
} = {}) {
  if (!force && allowCi) {
    tryHydrateCacheFromGitHubCi(tiers);
  }

  const status = getTestCacheStatus(tiers);

  // If a detached post-staging test job is already running for this exact tree, wait for it
  // (never wait on our own PID when invoked as --bg-worker).
  if (!force && !skipBgWait) {
    const activeBg = readBgLock();
    const allNeededMatchBg =
      activeBg &&
      activeBg.pid !== process.pid &&
      tiers.every(
        (t) => status[t].hit || activeBg.hashes?.[t] === status[t].treeHash
      );
    if (allNeededMatchBg && tiers.some((t) => !status[t].hit)) {
      console.log(
        `  ⏳ Background verification runner (pid ${activeBg.pid}) is already verifying this exact tree; waiting for completion...`
      );
      while (isPidAlive(activeBg.pid)) {
        await new Promise((r) => setTimeout(r, 2000));
        const refreshed = getTestCacheStatus(tiers);
        if (tiers.every((t) => refreshed[t].hit)) break;
      }
    }
  }

  const finalStatus = getTestCacheStatus(tiers);
  for (const tier of tiers) {
    const info = finalStatus[tier];
    if (!force && info.hit) {
      const via = info.source && info.source !== "local" ? `, via ${info.source}` : `, ${info.durationSec}s`;
      console.log(
        `  ✓ ${tier} tier CACHE HIT (${info.treeHash.slice(0, 12)}, passed ${info.cachedAtUtc}${via})`
      );
      continue;
    }
    runTier(tier, info.treeHash);
  }
}

/**
 * Spawns a detached low-priority background verification run after staging deploys (or
 * after a --rush prod deploy) so uncached tiers finish and populate `.wrangler/test-cache.json`.
 */
export function spawnBackgroundTestCache({
  tiers = ALL_TIERS,
  rollbackHint = null,
  allowCi = true,
} = {}) {
  if (allowCi) {
    tryHydrateCacheFromGitHubCi(tiers);
  }
  const status = getTestCacheStatus(tiers);
  const missing = tiers.filter((t) => !status[t].hit);
  if (missing.length === 0) {
    console.log(
      `  ✓ Verification cache already warm (${tiers.join(" + ")}; 0 background work).`
    );
    return { spawned: false, reason: "already_warm" };
  }

  const activeBg = readBgLock();
  if (activeBg) {
    if (missing.every((t) => activeBg.hashes?.[t] === status[t].treeHash)) {
      console.log(
        `  ✓ Background verification cache run already in progress for this tree (pid ${activeBg.pid}).`
      );
      return { spawned: false, reason: "already_running", pid: activeBg.pid };
    }
    // Supersede outdated background run for an older tree
    try {
      process.kill(activeBg.pid, "SIGTERM");
    } catch {}
  }

  fs.mkdirSync(WRANGLER_DIR, { recursive: true });
  const logFd = fs.openSync(BG_LOG_PATH, "w");
  const scriptPath = fileURLToPath(import.meta.url);
  const tierFlags = missing.map((t) => `--${t}`);
  const env = rollbackHint
    ? { ...process.env, ECDLP_POST_RUSH_ROLLBACK_HINT: rollbackHint }
    : process.env;
  const child = spawn(
    "nice",
    ["-n", "15", process.execPath, scriptPath, "--bg-worker", ...tierFlags],
    {
      cwd: ROOT,
      detached: true,
      stdio: ["ignore", logFd, logFd],
      env,
    }
  );
  child.unref();
  fs.closeSync(logFd);

  fs.writeFileSync(
    BG_LOCK_PATH,
    JSON.stringify(
      {
        pid: child.pid,
        startedAtUtc: new Date().toISOString(),
        tiers: missing,
        hashes: Object.fromEntries(tiers.map((t) => [t, status[t].treeHash])),
      },
      null,
      2
    ) + "\n"
  );

  console.log(
    `  ↻ Started low-priority background verification (pid ${child.pid}, tiers=${missing.join("+")}, log=.wrangler/bg-test-cache.log).`
  );
  return { spawned: true, pid: child.pid, missing };
}

const isCli =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isCli) {
  const flags = new Set(process.argv.slice(2));
  const selected = [];
  if (flags.has("--typecheck")) selected.push("typecheck");
  if (flags.has("--fast")) selected.push("fast");
  if (flags.has("--crypto-core")) selected.push("crypto-core");
  if (flags.has("--e2e-quarantine")) selected.push("e2e-quarantine");
  if (flags.has("--crypto")) {
    if (!selected.includes("crypto-core")) selected.push("crypto-core");
    if (!selected.includes("e2e-quarantine")) selected.push("e2e-quarantine");
  }
  const tiers = selected.length > 0 ? selected : ALL_TIERS;

  if (flags.has("--status")) {
    if (!flags.has("--no-ci")) {
      tryHydrateCacheFromGitHubCi(ALL_TIERS);
    }
    const status = getTestCacheStatus(ALL_TIERS);
    const webHash = computeWebTreeHash();
    const stampPath = path.join(WRANGLER_DIR, "web-build-stamp.json");
    let distHit = false;
    if (fs.existsSync(stampPath) && fs.existsSync(path.join(ROOT, "dist", "index.html"))) {
      try {
        const st = JSON.parse(fs.readFileSync(stampPath, "utf8"));
        distHit = st.webTreeHash === webHash;
      } catch {}
    }
    const bg = readBgLock();
    console.log(`dist/ build:          ${distHit ? "HIT" : "MISS"} (${webHash.slice(0, 12)})`);
    for (const t of ALL_TIERS) {
      const info = status[t];
      const via =
        info.hit && info.source && info.source !== "local" ? `, ${info.source}` : "";
      console.log(
        `${(t + " tier:").padEnd(22)}${info.hit ? "HIT" : "MISS"} (${info.treeHash.slice(0, 12)}${info.cachedAtUtc ? `, ${info.cachedAtUtc}` : ""}${via})`
      );
    }
    if (bg) {
      console.log(
        `background:           RUNNING (pid ${bg.pid}, started ${bg.startedAtUtc})`
      );
    }
    process.exit(0);
  }

  if (flags.has("--background")) {
    spawnBackgroundTestCache({ tiers });
    process.exit(0);
  }

  const isBgWorker = flags.has("--bg-worker");
  try {
    await ensureTestsCached({
      tiers,
      force: flags.has("--force"),
      skipBgWait: isBgWorker,
      allowCi: !flags.has("--no-ci"),
    });
  } catch (err) {
    console.error(`✗ Test cache run failed: ${err instanceof Error ? err.message : String(err)}`);
    if (process.env.ECDLP_POST_RUSH_ROLLBACK_HINT) {
      console.error(
        `⚠ POST-RUSH VERIFICATION FAILED! Roll back immediately:\n  ${process.env.ECDLP_POST_RUSH_ROLLBACK_HINT}`
      );
    }
    process.exitCode = 1;
  } finally {
    if (isBgWorker) {
      try {
        const lock = JSON.parse(fs.readFileSync(BG_LOCK_PATH, "utf8"));
        if (lock?.pid === process.pid) fs.unlinkSync(BG_LOCK_PATH);
      } catch {}
    }
  }
}
