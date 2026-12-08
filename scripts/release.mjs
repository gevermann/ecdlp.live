#!/usr/bin/env node
/**
 * Unified SemVer release bumper for ecdlp.live.
 *
 * Keeps package.json (source of truth), package-lock.json, Cargo.toml, Cargo.lock,
 * and (on minor/major bumps) the 1200x630 OG preview PNGs + ?v=X.Y cache-busters in lockstep.
 *
 * Usage:
 *   npm run release:bump -- patch
 *   npm run release:bump -- minor
 *   npm run release:bump -- major
 *   npm run release:bump -- 4.0.0 [--skip-og]
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PKG_PATH = path.join(ROOT, "package.json");
const LOCK_PATH = path.join(ROOT, "package-lock.json");
const CARGO_TOML_PATH = path.join(ROOT, "Cargo.toml");
const CARGO_LOCK_PATH = path.join(ROOT, "Cargo.lock");

const SEMVER_RE = /^(\d+)\.(\d+)\.(\d+)$/;

function parseSemver(v) {
  const m = String(v).trim().match(SEMVER_RE);
  if (!m) throw new Error(`Invalid SemVer '${v}' (expected X.Y.Z)`);
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

function resolveNextVersion(current, arg) {
  const [maj, min, pat] = parseSemver(current);
  if (arg === "major") return `${maj + 1}.0.0`;
  if (arg === "minor") return `${maj}.${min + 1}.0`;
  if (arg === "patch") return `${maj}.${min}.${pat + 1}`;
  if (SEMVER_RE.test(arg)) return arg;
  throw new Error(
    `Invalid version argument '${arg}'. Expected 'patch', 'minor', 'major', or 'X.Y.Z'.`
  );
}

const args = process.argv.slice(2);
const flags = new Set(args.filter((a) => a.startsWith("--")));
const positional = args.filter((a) => !a.startsWith("--"));

if (positional.length !== 1) {
  console.error("Usage: npm run release:bump -- <patch|minor|major|X.Y.Z> [--skip-og]");
  process.exit(1);
}

const pkg = JSON.parse(fs.readFileSync(PKG_PATH, "utf8"));
const prevVersion = pkg.version;
const nextVersion = resolveNextVersion(prevVersion, positional[0]);
const [prevMaj, prevMin] = parseSemver(prevVersion);
const [nextMaj, nextMin] = parseSemver(nextVersion);
const minorOrMajorChanged = prevMaj !== nextMaj || prevMin !== nextMin;

console.log(`Bumping ecdlp.live: ${prevVersion} -> ${nextVersion}`);

// 1. Update package.json
pkg.version = nextVersion;
fs.writeFileSync(PKG_PATH, JSON.stringify(pkg, null, 2) + "\n", "utf8");
console.log("  ✓ Updated package.json");

// 2. Update package-lock.json
if (fs.existsSync(LOCK_PATH)) {
  const lock = JSON.parse(fs.readFileSync(LOCK_PATH, "utf8"));
  lock.version = nextVersion;
  if (lock.packages?.[""]) {
    lock.packages[""].version = nextVersion;
  }
  fs.writeFileSync(LOCK_PATH, JSON.stringify(lock, null, 2) + "\n", "utf8");
  console.log("  ✓ Updated package-lock.json");
}

// 3. Update [workspace.package] version in Cargo.toml
const cargoToml = fs.readFileSync(CARGO_TOML_PATH, "utf8");
const updatedCargoToml = cargoToml.replace(
  /(\[workspace\.package\][\s\S]*?^version\s*=\s*")([^"]+)(")/m,
  `$1${nextVersion}$3`
);
if (updatedCargoToml === cargoToml && !cargoToml.includes(`version = "${nextVersion}"`)) {
  throw new Error("Failed to update [workspace.package] version in Cargo.toml");
}
fs.writeFileSync(CARGO_TOML_PATH, updatedCargoToml, "utf8");
console.log("  ✓ Updated Cargo.toml ([workspace.package])");

// 4. Sync Cargo.lock for workspace crates so `cargo build --release --locked` succeeds
let cargoSynced = false;
try {
  execFileSync("cargo", ["metadata", "--format-version", "1"], {
    cwd: ROOT,
    stdio: "ignore",
  });
  cargoSynced = true;
} catch {
  // Fallback: update workspace package versions directly in Cargo.lock
  if (fs.existsSync(CARGO_LOCK_PATH)) {
    let cargoLock = fs.readFileSync(CARGO_LOCK_PATH, "utf8");
    for (const crateName of ["ecdlp-core", "ecdlp-wasm", "ecdlp-solver"]) {
      const re = new RegExp(
        `(name = "${crateName}"\\nversion = ")([^"]+)(")`,
        "g"
      );
      cargoLock = cargoLock.replace(re, `$1${nextVersion}$3`);
    }
    fs.writeFileSync(CARGO_LOCK_PATH, cargoLock, "utf8");
    cargoSynced = true;
  }
}
if (cargoSynced) {
  console.log("  ✓ Synced Cargo.lock");
}

// 5. Regenerate 1200x630 OG previews on minor/major bumps (unless --skip-og)
if (minorOrMajorChanged && !flags.has("--skip-og")) {
  console.log(`  ↻ Minor/major version changed (${prevMaj}.${prevMin} -> ${nextMaj}.${nextMin}) — syncing OG previews...`);
  execFileSync("node", ["scripts/generate-og-previews.mjs", "--if-minor-or-major"], {
    cwd: ROOT,
    stdio: "inherit",
  });
} else {
  console.log("  ✓ Verifying OG preview freshness...");
  execFileSync("node", ["scripts/generate-og-previews.mjs", "--check"], {
    cwd: ROOT,
    stdio: "inherit",
  });
}

console.log(`\n✓ Version bump to v${nextVersion} complete.`);
console.log("Next steps:");
console.log("  1. npm run test:worker && npm run build:web");
console.log("  2. Commit, push, and deploy (see docs/RELEASING.md)");
