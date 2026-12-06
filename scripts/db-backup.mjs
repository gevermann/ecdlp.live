#!/usr/bin/env node
/**
 * On-demand logical SQL backup + Time Travel bookmark recorder for production D1 (`ecdlp-live-db`).
 * Exports to `.backups/` (gitignored; contains forensics PII) and prints the exact restore command.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CONFIG = path.join(ROOT, "wrangler.jsonc");
const DB_NAME = "ecdlp-live-db";
const BACKUP_DIR = path.join(ROOT, ".backups");

function runCapture(cmd, args) {
  return execFileSync(cmd, args, {
    cwd: ROOT,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
}

function getBookmark() {
  const out = runCapture("npx", ["wrangler", "d1", "time-travel", "info", DB_NAME, "--json", "--config", CONFIG]);
  const parsed = JSON.parse(out);
  return parsed.bookmark;
}

export function createBackup(label = "manual") {
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const outFile = path.join(BACKUP_DIR, `${DB_NAME}-${label}-${stamp}.sql`);
  const bookmark = getBookmark();

  console.log(`[db:backup] Recording D1 Time Travel bookmark: ${bookmark}`);
  console.log(`[db:backup] Exporting logical SQL backup to ${path.relative(ROOT, outFile)} ...`);

  execFileSync(
    "npx",
    [
      "wrangler",
      "d1",
      "export",
      DB_NAME,
      "--remote",
      "--skip-confirmation",
      "--output",
      outFile,
      "--config",
      CONFIG,
    ],
    { cwd: ROOT, stdio: "inherit" }
  );

  const stat = fs.statSync(outFile);
  if (stat.size === 0) {
    throw new Error(`Exported backup file is empty: ${outFile}`);
  }

  const metaFile = `${outFile}.meta.json`;
  fs.writeFileSync(
    metaFile,
    JSON.stringify(
      {
        database: DB_NAME,
        createdAtUtc: new Date().toISOString(),
        label,
        bookmark,
        sqlBytes: stat.size,
        timeTravelRestoreCmd: `npx wrangler d1 time-travel restore ${DB_NAME} --bookmark=${bookmark} --config wrangler.jsonc`,
      },
      null,
      2
    ) + "\n"
  );

  console.log(`[db:backup] Saved ${(stat.size / 1024).toFixed(1)} KiB -> ${path.relative(ROOT, outFile)}`);
  console.log(
    `[db:backup] Instant Time Travel restore command:\n  npx wrangler d1 time-travel restore ${DB_NAME} --bookmark=${bookmark} --config wrangler.jsonc`
  );
  return { outFile, bookmark, bytes: stat.size };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const label = process.argv[2] || "manual";
  createBackup(label);
}
