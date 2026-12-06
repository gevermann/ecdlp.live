#!/usr/bin/env node
/**
 * Shared environment & Wrangler config resolver with strict prod/staging isolation assertions.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const CONFIG_PATH = path.join(ROOT, "wrangler.jsonc");
export const MIGRATIONS_DIR = path.join(ROOT, "migrations");
export const BACKUP_DIR = path.join(ROOT, ".backups");
export const MANIFEST_DIR = path.join(BACKUP_DIR, "deploy-manifests");

export const PROD_DB_ID = "f32a310e-f86a-4b51-9e45-f9bb5e9d9a0d";

export const CORE_TABLES = [
  "beacons",
  "daily_challenges",
  "submissions",
  "daily_winners",
  "curve_records",
  "solver_stats",
  "canary_breaches",
];

/** Strips JSONC comments and trailing commas without mangling strings containing `//`. */
export function parseJsonc(raw) {
  let out = "";
  let inStr = false;
  let escaped = false;
  let inLineComment = false;
  let inBlockComment = false;

  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    const next = raw[i + 1];

    if (inLineComment) {
      if (ch === "\n") {
        inLineComment = false;
        out += ch;
      }
      continue;
    }
    if (inBlockComment) {
      if (ch === "*" && next === "/") {
        inBlockComment = false;
        i++;
      }
      continue;
    }
    if (inStr) {
      out += ch;
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === '"') {
        inStr = false;
      }
      continue;
    }

    if (ch === '"') {
      inStr = true;
      out += ch;
    } else if (ch === "/" && next === "/") {
      inLineComment = true;
      i++;
    } else if (ch === "/" && next === "*") {
      inBlockComment = true;
      i++;
    } else {
      out += ch;
    }
  }

  const noTrailingCommas = out.replace(/,\s*([}\]])/g, "$1");
  return JSON.parse(noTrailingCommas);
}

export function parseEnvArg(argv = process.argv.slice(2)) {
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--env" && argv[i + 1]) {
      return argv[i + 1];
    }
    if (a.startsWith("--env=")) {
      return a.slice("--env=".length);
    }
  }
  return "prod";
}

export function getArgValue(flag, argv = process.argv.slice(2)) {
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === flag && argv[i + 1]) return argv[i + 1];
    if (a.startsWith(`${flag}=`)) return a.slice(flag.length + 1);
  }
  return null;
}

export function resolveEnvConfig(rawEnv = "prod") {
  const envName = rawEnv === "production" ? "prod" : rawEnv;
  if (envName !== "prod" && envName !== "staging") {
    throw new Error(`Unsupported --env '${rawEnv}'. Expected 'prod' or 'staging'.`);
  }

  const wrangler = parseJsonc(fs.readFileSync(CONFIG_PATH, "utf8"));
  const block = envName === "prod" ? wrangler : wrangler?.env?.staging;
  if (!block) {
    throw new Error(`Missing env.${envName} block in wrangler.jsonc`);
  }

  const db = block.d1_databases?.[0];
  if (!db?.database_name || !db?.database_id) {
    throw new Error(`Missing d1_databases[0] configuration for env '${envName}'`);
  }

  const workerName = block.name;
  const origin = block.vars?.PUBLIC_ORIGIN;
  const environmentVar = block.vars?.ENVIRONMENT;

  if (envName === "prod") {
    if (workerName !== "ecdlp-live") {
      throw new Error(`Prod safety assertion failed: expected worker 'ecdlp-live', got '${workerName}'`);
    }
    if (db.database_name !== "ecdlp-live-db" || db.database_id !== PROD_DB_ID) {
      throw new Error(
        `Prod safety assertion failed: expected DB ecdlp-live-db (${PROD_DB_ID}), got ${db.database_name} (${db.database_id})`
      );
    }
    if (origin !== "https://ecdlp.live" || environmentVar !== "production") {
      throw new Error(`Prod safety assertion failed: unexpected vars PUBLIC_ORIGIN=${origin}, ENVIRONMENT=${environmentVar}`);
    }
  } else {
    if (workerName !== "ecdlp-live-staging") {
      throw new Error(`Staging safety assertion failed: expected worker 'ecdlp-live-staging', got '${workerName}'`);
    }
    if (db.database_name !== "ecdlp-live-staging-db") {
      throw new Error(`Staging safety assertion failed: expected DB 'ecdlp-live-staging-db', got '${db.database_name}'`);
    }
    if (db.database_id === PROD_DB_ID) {
      throw new Error(
        `CRITICAL ISOLATION VIOLATION: env.staging points at production D1 database_id ${PROD_DB_ID}! Aborting.`
      );
    }
    if (origin !== "https://staging.ecdlp.live" || environmentVar !== "staging") {
      throw new Error(`Staging safety assertion failed: unexpected vars PUBLIC_ORIGIN=${origin}, ENVIRONMENT=${environmentVar}`);
    }
    const routePatterns = (block.routes ?? []).map((r) => r.pattern);
    if (!routePatterns.includes("staging.ecdlp.live") || routePatterns.includes("ecdlp.live")) {
      throw new Error(`Staging route safety assertion failed: routes=${JSON.stringify(routePatterns)}`);
    }
  }

  return {
    envName,
    expectedHealthEnv: envName === "prod" ? "production" : "staging",
    wranglerEnvArgs: envName === "staging" ? ["--env", "staging"] : [],
    workerName,
    dbName: db.database_name,
    dbId: db.database_id,
    origin,
    configPath: CONFIG_PATH,
  };
}
