-- Migration 0005: Expand storage architecture (zero-downtime Phase 1)
-- Compatible with both Cloudflare D1 (SQLite 3.45+) and Node 22 node:sqlite.
-- Preserves all existing beacons, submissions, and failed_attempt_stats rows.

-- 1. Materialized immutable daily NUMS challenge public keys (10 rows/day)
CREATE TABLE IF NOT EXISTS daily_challenges (
  round INTEGER NOT NULL REFERENCES beacons(round) ON DELETE RESTRICT,
  curve_id TEXT NOT NULL CHECK (
    curve_id IN (
      'ecdlp-36','ecdlp-52','ecdlp-64','secp112r1','p160',
      'p192','ed25519','secp256k1','p256','p384'
    )
  ),
  counter INTEGER NOT NULL CHECK (counter >= 0),
  compressed_hex TEXT NOT NULL,
  uncompressed_hex TEXT,
  x_hex TEXT NOT NULL,
  y_hex TEXT,
  x25519_u_hex TEXT,
  derived_at_ms INTEGER NOT NULL CHECK (derived_at_ms > 0),
  PRIMARY KEY (round, curve_id)
);

-- 2. Strict PII / network telemetry isolated from the public submissions ledger
CREATE TABLE IF NOT EXISTS submission_forensics (
  submission_id INTEGER PRIMARY KEY REFERENCES submissions(id) ON DELETE CASCADE,
  submitter_ip TEXT,
  submitter_country TEXT,
  submitter_region TEXT,
  submitter_city TEXT,
  submitter_asn INTEGER,
  submitter_as_org TEXT,
  submitter_colo TEXT,
  submitter_tls TEXT,
  submitter_user_agent TEXT,
  submitter_origin TEXT,
  submitter_ray_id TEXT,
  captured_at_ms INTEGER NOT NULL CHECK (captured_at_ms > 0)
);

CREATE INDEX IF NOT EXISTS idx_submission_forensics_captured
  ON submission_forensics (captured_at_ms ASC);

CREATE INDEX IF NOT EXISTS idx_submission_forensics_ip
  ON submission_forensics (submitter_ip)
  WHERE submitter_ip IS NOT NULL;

-- 3. Materialized daily winners + solve counts per (curve_id, round)
CREATE TABLE IF NOT EXISTS daily_winners (
  curve_id TEXT NOT NULL CHECK (
    curve_id IN (
      'ecdlp-36','ecdlp-52','ecdlp-64','secp112r1','p160',
      'p192','ed25519','secp256k1','p256','p384'
    )
  ),
  round INTEGER NOT NULL REFERENCES beacons(round) ON DELETE RESTRICT,
  utc_date TEXT NOT NULL CHECK (length(utc_date) = 10),
  solve_count INTEGER NOT NULL DEFAULT 0 CHECK (solve_count >= 0),
  winner_submission_id INTEGER NOT NULL REFERENCES submissions(id),
  winner_handle TEXT NOT NULL,
  fastest_solve_ms INTEGER NOT NULL CHECK (fastest_solve_ms >= 0),
  fastest_compute_ms INTEGER CHECK (fastest_compute_ms IS NULL OR fastest_compute_ms >= 0),
  winner_verified_at_ms INTEGER NOT NULL CHECK (winner_verified_at_ms > 0),
  PRIMARY KEY (curve_id, round)
);

CREATE INDEX IF NOT EXISTS idx_daily_winners_round
  ON daily_winners (round, curve_id);

CREATE INDEX IF NOT EXISTS idx_daily_winners_curve_round_desc
  ON daily_winners (curve_id, round DESC);

CREATE INDEX IF NOT EXISTS idx_daily_winners_winner_handle
  ON daily_winners (winner_handle);

-- 4. Materialized per-curve all-time fastest & inaugural first-ever records (max 10 rows)
CREATE TABLE IF NOT EXISTS curve_records (
  curve_id TEXT PRIMARY KEY CHECK (
    curve_id IN (
      'ecdlp-36','ecdlp-52','ecdlp-64','secp112r1','p160',
      'p192','ed25519','secp256k1','p256','p384'
    )
  ),
  total_solves INTEGER NOT NULL DEFAULT 0 CHECK (total_solves >= 0),
  fastest_submission_id INTEGER REFERENCES submissions(id),
  fastest_solve_ms INTEGER CHECK (fastest_solve_ms IS NULL OR fastest_solve_ms >= 0),
  fastest_verified_at_ms INTEGER,
  first_ever_submission_id INTEGER REFERENCES submissions(id)
);

-- 5. Materialized career solver standings (10-bit bitmask encodes curves broken)
CREATE TABLE IF NOT EXISTS solver_stats (
  handle TEXT PRIMARY KEY CHECK (length(handle) BETWEEN 1 AND 15),
  daily_wins INTEGER NOT NULL DEFAULT 0 CHECK (daily_wins >= 0),
  total_solves INTEGER NOT NULL DEFAULT 0 CHECK (total_solves >= 0),
  curves_broken_mask INTEGER NOT NULL DEFAULT 0 CHECK (curves_broken_mask >= 0),
  curves_broken_count INTEGER NOT NULL DEFAULT 0 CHECK (curves_broken_count BETWEEN 0 AND 10),
  fastest_solve_ms INTEGER NOT NULL CHECK (fastest_solve_ms >= 0),
  first_seen_utc_date TEXT NOT NULL CHECK (length(first_seen_utc_date) = 10)
);

CREATE INDEX IF NOT EXISTS idx_solver_stats_rank
  ON solver_stats (daily_wins DESC, curves_broken_count DESC, total_solves DESC, fastest_solve_ms ASC);

-- 6. Materialized first-ever production canary breaches (0 rows normal; max 4 rows)
CREATE TABLE IF NOT EXISTS canary_breaches (
  curve_id TEXT PRIMARY KEY CHECK (
    curve_id IN ('ed25519','secp256k1','p256','p384')
  ),
  submission_id INTEGER NOT NULL REFERENCES submissions(id) ON DELETE CASCADE,
  handle TEXT NOT NULL,
  round INTEGER NOT NULL REFERENCES beacons(round) ON DELETE RESTRICT,
  utc_date TEXT NOT NULL CHECK (length(utc_date) = 10),
  solve_ms INTEGER NOT NULL CHECK (solve_ms >= 0),
  verified_at_ms INTEGER NOT NULL CHECK (verified_at_ms > 0)
);

-- 7. Admin audit log for deletions & operational hygiene
CREATE TABLE IF NOT EXISTS admin_audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  action TEXT NOT NULL CHECK (action IN ('delete_submission', 'prune_forensics', 'backfill')),
  target_id INTEGER,
  actor_hint TEXT,
  details_json TEXT,
  created_at_ms INTEGER NOT NULL CHECK (created_at_ms > 0)
);

CREATE INDEX IF NOT EXISTS idx_admin_audit_log_created
  ON admin_audit_log (created_at_ms DESC);

-- 8. Missing ordered/covering indexes on submissions + transitional index on rate_limits
CREATE INDEX IF NOT EXISTS idx_submissions_round_solve
  ON submissions (round, solve_ms ASC, verified_at_ms ASC);

CREATE INDEX IF NOT EXISTS idx_submissions_alltime_solve
  ON submissions (solve_ms ASC, verified_at_ms ASC);

CREATE INDEX IF NOT EXISTS idx_submissions_curve_verified
  ON submissions (curve_id, verified_at_ms ASC);

CREATE INDEX IF NOT EXISTS idx_submissions_handle
  ON submissions (handle, verified_at_ms DESC);

CREATE INDEX IF NOT EXISTS idx_rate_limits_window
  ON rate_limits (window_start_ms ASC);

-- 9. Backfill existing production data (zero data loss)
INSERT OR IGNORE INTO submission_forensics (
  submission_id, submitter_ip, submitter_country, submitter_region, submitter_city,
  submitter_asn, submitter_as_org, submitter_colo, submitter_tls,
  submitter_user_agent, submitter_origin, submitter_ray_id, captured_at_ms
)
SELECT
  id, submitter_ip, submitter_country, submitter_region, submitter_city,
  submitter_asn, submitter_as_org, submitter_colo, submitter_tls,
  submitter_user_agent, submitter_origin, submitter_ray_id, verified_at_ms
FROM submissions
WHERE submitter_ip IS NOT NULL
   OR submitter_country IS NOT NULL
   OR submitter_ray_id IS NOT NULL
   OR submitter_user_agent IS NOT NULL;

INSERT OR REPLACE INTO daily_winners (
  curve_id, round, utc_date, solve_count,
  winner_submission_id, winner_handle, fastest_solve_ms,
  fastest_compute_ms, winner_verified_at_ms
)
SELECT
  ranked.curve_id,
  ranked.round,
  ranked.utc_date,
  agg.solve_count,
  ranked.id,
  ranked.handle,
  ranked.solve_ms,
  agg.fastest_compute_ms,
  ranked.verified_at_ms
FROM (
  SELECT
    id, curve_id, round, utc_date, handle, solve_ms, verified_at_ms,
    ROW_NUMBER() OVER (
      PARTITION BY curve_id, round
      ORDER BY solve_ms ASC, verified_at_ms ASC, id ASC
    ) AS rn
  FROM submissions
) ranked
INNER JOIN (
  SELECT curve_id, round, COUNT(*) AS solve_count, MIN(compute_ms) AS fastest_compute_ms
  FROM submissions
  GROUP BY curve_id, round
) agg ON agg.curve_id = ranked.curve_id AND agg.round = ranked.round
WHERE ranked.rn = 1;

INSERT OR REPLACE INTO curve_records (
  curve_id, total_solves, fastest_submission_id,
  fastest_solve_ms, fastest_verified_at_ms, first_ever_submission_id
)
SELECT
  f.curve_id,
  agg.total_solves,
  f.id,
  f.solve_ms,
  f.verified_at_ms,
  first_ev.id
FROM (
  SELECT
    id, curve_id, solve_ms, verified_at_ms,
    ROW_NUMBER() OVER (PARTITION BY curve_id ORDER BY solve_ms ASC, verified_at_ms ASC, id ASC) AS rn
  FROM submissions
) f
INNER JOIN (
  SELECT
    id, curve_id,
    ROW_NUMBER() OVER (PARTITION BY curve_id ORDER BY verified_at_ms ASC, id ASC) AS rn
  FROM submissions
) first_ev ON first_ev.curve_id = f.curve_id AND first_ev.rn = 1
INNER JOIN (
  SELECT curve_id, COUNT(*) AS total_solves
  FROM submissions
  GROUP BY curve_id
) agg ON agg.curve_id = f.curve_id
WHERE f.rn = 1;

INSERT OR REPLACE INTO solver_stats (
  handle, daily_wins, total_solves, curves_broken_mask,
  curves_broken_count, fastest_solve_ms, first_seen_utc_date
)
WITH curve_bits AS (
  SELECT
    s.handle,
    CASE s.curve_id
      WHEN 'ecdlp-36'  THEN 1
      WHEN 'ecdlp-52'  THEN 2
      WHEN 'ecdlp-64'  THEN 4
      WHEN 'secp112r1' THEN 8
      WHEN 'p160'      THEN 16
      WHEN 'p192'      THEN 32
      WHEN 'ed25519'   THEN 64
      WHEN 'secp256k1' THEN 128
      WHEN 'p256'      THEN 256
      WHEN 'p384'      THEN 512
      ELSE 0
    END AS bit_val
  FROM submissions s
  GROUP BY s.handle, s.curve_id
),
handle_masks AS (
  SELECT handle, SUM(bit_val) AS mask, COUNT(*) AS broken_count
  FROM curve_bits
  GROUP BY handle
),
handle_wins AS (
  SELECT winner_handle AS handle, COUNT(*) AS wins
  FROM daily_winners
  GROUP BY winner_handle
)
SELECT
  s.handle,
  COALESCE(w.wins, 0),
  COUNT(*),
  COALESCE(m.mask, 0),
  COALESCE(m.broken_count, 0),
  MIN(s.solve_ms),
  MIN(s.utc_date)
FROM submissions s
LEFT JOIN handle_masks m ON m.handle = s.handle
LEFT JOIN handle_wins w ON w.handle = s.handle
GROUP BY s.handle;

INSERT OR IGNORE INTO canary_breaches (
  curve_id, submission_id, handle, round, utc_date, solve_ms, verified_at_ms
)
SELECT curve_id, id, handle, round, utc_date, solve_ms, verified_at_ms
FROM (
  SELECT
    id, curve_id, handle, round, utc_date, solve_ms, verified_at_ms,
    ROW_NUMBER() OVER (PARTITION BY curve_id ORDER BY verified_at_ms ASC, id ASC) AS rn
  FROM submissions
  WHERE curve_id IN ('ed25519', 'secp256k1', 'p256', 'p384')
)
WHERE rn = 1;
