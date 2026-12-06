# Database Persistence & Safe Site Updates (`ecdlp-live-db`)

`ecdlp.live` stores verified `drand` beacons, derived challenge public keys, verified solver proofs, rollups, and canary alerts in a single persistent Cloudflare D1 database:

- **Binding:** `DB`
- **Database Name:** `ecdlp-live-db`
- **Database ID:** `f32a310e-f86a-4b51-9e45-f9bb5e9d9a0d` (pinned in [wrangler.jsonc](../wrangler.jsonc))
- **Migrations Directory:** `migrations/` (`d1_migrations` ledger)
- **Cloudflare Time Travel:** 30-day point-in-time recovery enabled automatically on D1

## Core Guarantees

1. **Worker deploys never touch or clear D1 data.** Updating frontend assets or Worker code (`npm run deploy`) preserves every row in `ecdlp-live-db`.
2. **All schema changes are strictly additive / expand-and-contract.** Migrations in `migrations/` are append-only (`0001_...`, `0002_...`, …). Automated Vitest checks in [worker/src/db.test.ts](../worker/src/db.test.ts) fail the build if any migration ever attempts `DROP TABLE`, `DELETE FROM`, or `TRUNCATE` on a persistent table (`beacons`, `daily_challenges`, `submissions`, `submission_forensics`, `daily_winners`, `curve_records`, `solver_stats`, `canary_breaches`, `admin_audit_log`, `failed_attempt_stats`).
3. **Never edit, rename, or delete an already-applied migration.** `scripts/safe-deploy.mjs` compares remote `d1_migrations` against local `migrations/` and aborts immediately if an applied migration is missing locally.

## Standard Update Workflow

Always deploy site updates via:

```bash
npm run deploy
```

What [scripts/safe-deploy.mjs](../scripts/safe-deploy.mjs) enforces automatically on every deploy:
1. Runs `npm run test:worker` (including non-destructive migration & in-place upgrade preservation tests).
2. Verifies the remote `d1_migrations` ledger matches local `migrations/`.
3. Captures the pre-deploy D1 Time Travel bookmark and core table row counts (`PRAGMA foreign_key_check` must pass with 0 violations).
4. If new migrations are pending: exports a pre-migration logical SQL backup to `.backups/` (gitignored) and applies pending migrations via `wrangler d1 migrations apply ecdlp-live-db --remote -y`.
5. Runs `npm run build:web` and `wrangler deploy`.
6. Verifies post-deploy `PRAGMA foreign_key_check`, asserts **zero rows were lost** (`after >= before` for every core table), and checks `https://ecdlp.live/api/health`.

To preview everything without mutating production:

```bash
npm run deploy:dry-run
```

## Backups & Point-in-Time Recovery

- **Check remote migration status & current Time Travel bookmark:**
  ```bash
  npm run db:status
  ```
- **Take an on-demand logical SQL backup (saved to gitignored `.backups/`):**
  ```bash
  npm run db:backup
  ```
  > **Privacy note:** `.backups/` is gitignored because logical dumps include `submission_forensics` (submitter IPs / request metadata). Never commit SQL dumps to git.
- **Instant point-in-time restore via D1 Time Travel (up to 30 days back):**
  ```bash
  npx wrangler d1 time-travel restore ecdlp-live-db --bookmark=<BOOKMARK> --config wrangler.jsonc
  # or by ISO timestamp:
  npx wrangler d1 time-travel restore ecdlp-live-db --timestamp=2026-12-06T01:00:00Z --config wrangler.jsonc
  ```

## Local Development Isolation

- Always use `--local` (never `--remote`) when developing or testing schema changes locally:
  ```bash
  npm run db:migrate:local
  npm run dev:worker
  ```
- Never run ad-hoc `DELETE`, `DROP`, or `UPDATE` SQL commands against `--remote` `ecdlp-live-db` during routine site updates.
