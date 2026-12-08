#!/usr/bin/env node
/**
 * Rehearsal utility: clones live production D1 (`ecdlp-live-db`) into `ecdlp-live-staging-db`
 * with ALL submitter PII (`submission_forensics`, `admin_audit_log`) stripped so you can
 * rehearse the exact production migration upgrade path (`deploy:staging`) against real prod data.
 *
 * Usage:
 *   node scripts/clone-prod-to-staging.mjs [--dry-run]
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { BACKUP_DIR, CONFIG_PATH, PROD_DB_ID, ROOT, resolveEnvConfig } from "./env-config.mjs";

const DRY_RUN = process.argv.includes("--dry-run");

function runCapture(cmd, args) {
  return execFileSync(cmd, args, {
    cwd: ROOT,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
}

function runInherit(cmd, args) {
  execFileSync(cmd, args, { cwd: ROOT, stdio: "inherit" });
}

function sanitizeSqlDump(rawSql) {
  // Strip any INSERT statements targeting PII tables (`submission_forensics`, `admin_audit_log`)
  // and `sqlite_sequence` entries for those tables, plus Cloudflare internal `_cf_*` tables.
  const lines = rawSql.split(/\r?\n/);
  let strippedLines = 0;
  const kept = [];

  for (const line of lines) {
    const trimmed = line.trim();
    if (
      /^INSERT\s+(?:OR\s+\w+\s+)?INTO\s+"?(?:submission_forensics|admin_audit_log|x_oauth_tokens|pending_validations)"?\b/i.test(trimmed) ||
      /^INSERT\s+(?:OR\s+\w+\s+)?INTO\s+"?sqlite_sequence"?\s+VALUES\('(?:submission_forensics|admin_audit_log|x_oauth_tokens|pending_validations)'/i.test(
        trimmed
      ) ||
      /^CREATE\s+TABLE\s+"?_cf_/i.test(trimmed) ||
      /^INSERT\s+INTO\s+"?_cf_/i.test(trimmed) ||
      /^PRAGMA\s+defer_foreign_keys/i.test(trimmed)
    ) {
      strippedLines++;
      continue;
    }
    kept.push(line);
  }
  return { sanitizedSql: kept.join("\n") + "\n", strippedLines };
}

function main() {
  const prod = resolveEnvConfig("prod");
  const staging = resolveEnvConfig("staging");

  if (staging.dbId === PROD_DB_ID || staging.dbName === prod.dbName) {
    throw new Error("CRITICAL ABORT: staging D1 matches production D1!");
  }

  console.log(`\n=== Clone Prod D1 -> Staging D1 (PII-Stripped Rehearsal) ===`);
  console.log(`  Source (READ-ONLY): ${prod.dbName} (${prod.dbId})`);
  console.log(`  Target (OVERWRITE): ${staging.dbName} (${staging.dbId})\n`);

  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const rawFile = path.join(BACKUP_DIR, `prod-clone-${stamp}.raw.sql`);
  const sanitizedFile = path.join(BACKUP_DIR, `prod-clone-${stamp}.sanitized.sql`);

  console.log("[1/4] Exporting read-only logical SQL dump from production D1...");
  runInherit("npx", [
    "wrangler",
    "d1",
    "export",
    prod.dbName,
    "--remote",
    "--skip-confirmation",
    "--output",
    rawFile,
    "--config",
    CONFIG_PATH,
  ]);

  console.log("[2/4] Stripping PII & secret tables (submission_forensics, admin_audit_log, x_oauth_tokens, pending_validations)...");
  const rawSql = fs.readFileSync(rawFile, "utf8");
  const { sanitizedSql, strippedLines } = sanitizeSqlDump(rawSql);
  fs.writeFileSync(sanitizedFile, sanitizedSql);
  console.log(
    `  Wrote ${(Buffer.byteLength(sanitizedSql) / 1024).toFixed(1)} KiB -> ${path.relative(ROOT, sanitizedFile)} (stripped ${strippedLines} PII/internal statement(s))`
  );

  if (DRY_RUN) {
    console.log("\n[3/4] DRY RUN: skipping staging DB reset & import.");
    console.log("✓ Dry-run complete. Inspect sanitized SQL in .backups/ before importing.\n");
    return;
  }

  console.log(`[3/4] Resetting existing schema on ${staging.dbName} (staging ONLY)...`);
  const objOut = runCapture("npx", [
    "wrangler",
    "d1",
    "execute",
    staging.dbName,
    "--remote",
    "--json",
    "--config",
    CONFIG_PATH,
    "--env",
    "staging",
    "--command",
    "SELECT type, name FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%';",
  ]);
  const [objRes] = JSON.parse(objOut);
  const objects = objRes?.results ?? [];
  const dropStmts = ["PRAGMA foreign_keys = OFF;"];
  for (const o of objects) {
    if (o.type === "trigger") dropStmts.push(`DROP TRIGGER IF EXISTS "${o.name}";`);
  }
  for (const o of objects) {
    if (o.type === "view") dropStmts.push(`DROP VIEW IF EXISTS "${o.name}";`);
  }
  for (const o of objects) {
    if (o.type === "table") dropStmts.push(`DROP TABLE IF EXISTS "${o.name}";`);
  }
  dropStmts.push("PRAGMA foreign_keys = ON;");

  const resetFile = path.join(BACKUP_DIR, `staging-reset-${stamp}.sql`);
  fs.writeFileSync(resetFile, dropStmts.join("\n") + "\n");
  runInherit("npx", [
    "wrangler",
    "d1",
    "execute",
    staging.dbName,
    "--remote",
    "-y",
    "--config",
    CONFIG_PATH,
    "--env",
    "staging",
    "--file",
    resetFile,
  ]);

  console.log(`[4/4] Importing sanitized prod snapshot into ${staging.dbName}...`);
  runInherit("npx", [
    "wrangler",
    "d1",
    "execute",
    staging.dbName,
    "--remote",
    "-y",
    "--config",
    CONFIG_PATH,
    "--env",
    "staging",
    "--file",
    sanitizedFile,
  ]);

  // Clean up raw PII dump immediately so only the sanitized file remains
  fs.rmSync(rawFile, { force: true });
  fs.rmSync(resetFile, { force: true });

  console.log(
    `\n✓ Cloned sanitized prod snapshot into ${staging.dbName} (raw PII dump deleted).` +
      `\n  Next step to rehearse exact prod migration:\n    npm run deploy:staging\n`
  );
}

main();
