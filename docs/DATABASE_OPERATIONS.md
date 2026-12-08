# Database Persistence, Staging Isolation & Rollback Operations

`ecdlp.live` runs strictly isolated **Production** and **Staging** environments on Cloudflare Workers + D1 so schema migrations and new curves can be rehearsed end-to-end without ever touching live production data.

| Property | Production (`main`) | Staging (`staging`) |
| --- | --- | --- |
| **Public URL** | `https://ecdlp.live` | `https://staging.ecdlp.live` |
| **Worker Name** | `ecdlp-live` | `ecdlp-live-staging` |
| **D1 Binding** | `DB` | `DB` |
| **D1 Database Name** | `ecdlp-live-db` | `ecdlp-live-staging-db` |
| **D1 Database ID** | `f32a310e-f86a-4b51-9e45-f9bb5e9d9a0d` | `cd402b8d-a334-43f3-ad30-e2ecf450c75a` |
| **Rate Limit Namespaces** | `1001` / `1002` | `2001` / `2002` |
| **Search Indexing** | Indexed (`robots.txt` + `sitemap.xml`) | Blocked (`X-Robots-Tag: noindex, nofollow`, `Disallow: /`, `404` sitemap) |
| **Solution Emails** | Enabled for non-browser curves (`NOTIFY_EMAIL_ENABLED="true"`, recipient via Cloudflare Secret `NOTIFY_EMAIL_TO`; `ecdlp-36`, `ecdlp-52`, `ss-36`, `ss-52` muted) | Disabled by default (`NOTIFY_EMAIL_ENABLED="false"`, recipient via `NOTIFY_EMAIL_TO` secret; `[STAGING]` prefix if enabled) |
| **X (Twitter) Auto-Posts** | Live (`X_POSTING_ENABLED="true"`, `@ecdlplive` via OAuth 2.0 auto-refresh in `x_oauth_tokens`) | Always disabled (`X_POSTING_ENABLED="false"`; `x_oauth_tokens` stripped on prod→staging clone) |
| **Cloudflare Time Travel** | 30-day PITR | 30-day PITR |

All bindings and database IDs are pinned in [wrangler.jsonc](../wrangler.jsonc). Every deploy and rollback script passes through [scripts/env-config.mjs](../scripts/env-config.mjs), which hard-fails if staging and production ever share a D1 `database_id` or custom domain route.

## Core Guarantees

1. **Worker deploys never touch or clear D1 data.** Updating frontend assets or Worker code preserves every row in `ecdlp-live-db`.
2. **All schema changes are strictly additive / expand-and-contract.** Migrations in `migrations/` are append-only (`0001_...`, `0002_...`, ...). Automated Vitest checks in [worker/src/db.test.ts](../worker/src/db.test.ts) fail the build if any migration ever attempts `DROP TABLE`, `DELETE FROM`, or `TRUNCATE` on a persistent core table (`beacons`, `daily_challenges`, `submissions`, `submission_forensics`, `daily_winners`, `curve_records`, `solver_stats`, `canary_breaches`, `admin_audit_log`, `failed_attempt_stats`). When a SQLite table rebuild is required (e.g., `0009_add_ecdlp_80_96.sql`), the migration uses a zero-data-loss rename-copy-swap (`ALTER TABLE <t> RENAME TO _rebuild_...`, copy, drop `_rebuild_...`) with `PRAGMA defer_foreign_keys = ON`.
3. **Never edit, rename, or delete an already-applied migration.** [scripts/safe-deploy.mjs](../scripts/safe-deploy.mjs) compares remote `d1_migrations` against local `migrations/` and aborts immediately if an applied migration is missing locally.
4. **Branch-locked deployments.** `npm run deploy:prod` requires `main` (clean working tree) and `npm run deploy:staging` refuses to accidentally deploy `main` unless explicitly overridden with `--allow-branch`.

## Standard Staging-to-Production Promotion Workflow

### 1. Develop & Verify on Staging (`staging` branch)

```bash
# Preview every step (verifies staging-only route + staging DB ID)
npm run deploy:staging:dry-run

# Test -> bookmark/backup -> migrate staging D1 -> build -> deploy -> health + anti-SEO verify
npm run deploy:staging
```

### 2. Rehearse Production Migration on a PII-Stripped Prod Clone

Before promoting a release that includes a new D1 migration (like `0009_add_ecdlp_80_96.sql`), rehearse the exact upgrade against a real snapshot of production data in staging:

```bash
# Dry-run first to inspect export & PII-stripping steps
npm run db:clone-prod-to-staging -- --dry-run

# Clone prod -> staging (strips all rows from submission_forensics & admin_audit_log before import)
npm run db:clone-prod-to-staging

# Apply the pending migration on staging and verify 0 FK errors & 100% row survival
npm run deploy:staging
```

> **Privacy guarantee:** [scripts/clone-prod-to-staging.mjs](../scripts/clone-prod-to-staging.mjs) strips every `INSERT INTO submission_forensics` and `INSERT INTO admin_audit_log` statement before importing into `ecdlp-live-staging-db`, and stores temporary SQL dumps exclusively in gitignored `.backups/`.

### 3. Promote to Production (`main` branch)

```bash
git checkout main
git merge --no-ff staging -m "Release v3.1.0"
npm run deploy:prod:dry-run
npm run deploy:prod
```

What [scripts/safe-deploy.mjs](../scripts/safe-deploy.mjs) enforces automatically on every deploy:
1. Runs `npm run test:worker` (including non-destructive migration & `0008 -> 0009` in-place upgrade preservation tests).
2. Verifies the remote `d1_migrations` ledger matches local `migrations/`.
3. Captures the pre-deploy Worker version ID, D1 Time Travel bookmark, and core table row counts (`PRAGMA foreign_key_check` must pass with 0 violations).
4. Checks the live Worker's `SERVICE_VERSION` before applying pending migrations so a rollback target is guaranteed compatible with the migrated schema.
5. If new migrations are pending: exports a pre-migration logical SQL backup to `.backups/` and applies pending migrations via `wrangler d1 migrations apply <db> --remote -y`.
6. Runs `npm run build:web` and `wrangler deploy`, then persists a deploy receipt to `.backups/deploy-manifests/latest-<env>.json` (recording `previousVersionId`, `deployedVersionId`, `preDeployBookmark`, `postDeployBookmark`, and `migrationsApplied`).
7. Verifies post-deploy `PRAGMA foreign_key_check`, asserts **zero rows were lost** (`after >= before` for every core table), checks `/api/health`, and (for staging) verifies `/robots.txt` (`Disallow: /`) and `X-Robots-Tag: noindex, nofollow`.

## Two-Tier Rollback Procedures ([scripts/rollback.mjs](../scripts/rollback.mjs))

### Tier 1 — Instant Worker-Only Rollback (Zero Data Loss, ~15s)

Use when the migrated schema is healthy (forward/backward compatible) and only the new Worker/frontend code needs to be reverted. **Preserves all new submissions written since the deploy.**

```bash
# Staging
npm run rollback:staging -- --tier 1 --reason "Staging rollback drill"

# Production
npm run rollback:prod -- --tier 1 --reason "Revert production Worker"
```

What Tier 1 does:
1. Reads `previousVersionId` from `.backups/deploy-manifests/latest-<env>.json` (or explicit `--version <uuid>`).
2. Runs `wrangler rollback <versionId>` for the target environment.
3. Calls `POST /api/admin/cache/purge` (if `ADMIN_TOKEN` is set in the environment) to clear stale Workers Cache tags.
4. Verifies `/api/health` responds `ok: true` with the reverted version.

### Tier 2 — Full Worker + D1 Time Travel Rollback (Destructive to Post-Deploy Writes)

Use **only** if a bad migration corrupted D1 data and must be rewound to the pre-deploy bookmark.

```bash
npm run rollback:prod -- --tier 2 --reason "Restore pre-migration D1 state" --confirm-data-loss
```

What Tier 2 does:
1. Exports a safety logical backup of the current DB state to `.backups/` BEFORE rewinding (so any post-deploy submissions are archived locally).
2. Rolls back the Worker **first** (so incoming traffic doesn't hit old schema with new code).
3. Rewinds D1 to `preDeployBookmark` via `wrangler d1 time-travel restore <db> --bookmark=<bookmark>` (note: Time Travel restore is itself reversible because D1 records a new restore bookmark).
4. Purges Workers Cache, verifies `PRAGMA foreign_key_check` = 0 violations, and verifies `/api/health`.

## Backups & Point-in-Time Inspection

- **Check remote migration status & current Time Travel bookmark:**
  ```bash
  npm run db:status           # production
  npm run db:status:staging   # staging
  ```
- **Take an on-demand logical SQL backup (saved to gitignored `.backups/`):**
  ```bash
  npm run db:backup           # production
  npm run db:backup:staging   # staging
  ```
  > **Privacy note:** `.backups/` is gitignored because production logical dumps include `submission_forensics` (submitter IPs / request metadata). Never commit SQL dumps to git.

## Local Development Isolation

- Always use `--local` (never `--remote`) when developing or testing schema changes locally:
  ```bash
  npm run db:migrate:local
  npm run dev:worker
  ```
- Never run ad-hoc `DELETE`, `DROP`, or `UPDATE` SQL commands against `--remote` `ecdlp-live-db` during routine site updates.
