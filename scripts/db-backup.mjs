#!/usr/bin/env node
/**
 * On-demand logical SQL backup + Time Travel bookmark recorder for prod or staging D1.
 * Exports to `.backups/` (gitignored; contains forensics PII) and prints the exact restore command.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { BACKUP_DIR, CONFIG_PATH, ROOT, parseEnvArg, resolveEnvConfig } from "./env-config.mjs";

function runCapture(cmd, args) {
  return execFileSync(cmd, args, {
    cwd: ROOT,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
}

export function getTimeTravelBookmark(envCfg) {
  const out = runCapture("npx", [
    "wrangler",
    "d1",
    "time-travel",
    "info",
    envCfg.dbName,
    "--json",
    "--config",
    CONFIG_PATH,
    ...envCfg.wranglerEnvArgs,
  ]);
  const parsed = JSON.parse(out);
  return parsed.bookmark;
}

export function createBackup(label = "manual", envName = "prod") {
  const envCfg = resolveEnvConfig(envName);
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const outFile = path.join(BACKUP_DIR, `${envCfg.dbName}-${label}-${stamp}.sql`);
  const bookmark = getTimeTravelBookmark(envCfg);

  console.log(`[db:backup:${envCfg.envName}] Recording D1 Time Travel bookmark: ${bookmark}`);
  console.log(
    `[db:backup:${envCfg.envName}] Exporting logical SQL backup to ${path.relative(ROOT, outFile)} ...`
  );

  execFileSync(
    "npx",
    [
      "wrangler",
      "d1",
      "export",
      envCfg.dbName,
      "--remote",
      "--skip-confirmation",
      "--output",
      outFile,
      "--config",
      CONFIG_PATH,
      ...envCfg.wranglerEnvArgs,
    ],
    { cwd: ROOT, stdio: "inherit" }
  );

  const stat = fs.statSync(outFile);
  if (stat.size === 0) {
    throw new Error(`Exported backup file is empty: ${outFile}`);
  }

  const envSuffix = envCfg.envName === "staging" ? " --env staging" : "";
  const restoreCmd = `npx wrangler d1 time-travel restore ${envCfg.dbName} --bookmark=${bookmark} --config wrangler.jsonc${envSuffix}`;
  const metaFile = `${outFile}.meta.json`;
  fs.writeFileSync(
    metaFile,
    JSON.stringify(
      {
        env: envCfg.envName,
        database: envCfg.dbName,
        databaseId: envCfg.dbId,
        createdAtUtc: new Date().toISOString(),
        label,
        bookmark,
        sqlBytes: stat.size,
        timeTravelRestoreCmd: restoreCmd,
      },
      null,
      2
    ) + "\n"
  );

  console.log(
    `[db:backup:${envCfg.envName}] Saved ${(stat.size / 1024).toFixed(1)} KiB -> ${path.relative(ROOT, outFile)}`
  );
  console.log(`[db:backup:${envCfg.envName}] Instant Time Travel restore command:\n  ${restoreCmd}`);
  return { outFile, bookmark, bytes: stat.size };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const argv = process.argv.slice(2);
  const envName = parseEnvArg(argv);
  const positional = argv.filter((a, idx) => !a.startsWith("--") && argv[idx - 1] !== "--env");
  const label = positional[0] || "manual";
  createBackup(label, envName);
}
