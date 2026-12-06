-- Migration 0009: Expand curve catalog to 12 curves (adding ecdlp-80 and ecdlp-96)
-- Zero-data-loss rename-copy-swap on the 4 leaf rollup tables (0 incoming FKs) and
-- in-place trigger replacement on submissions (preserving submissions rows, sqlite_sequence,
-- nonce_r_hex, and all incoming foreign keys).
-- Relaxes hardcoded curve_id IN (...) table CHECKs on the 4 leaf rollup tables so future
-- curve additions only require swapping triggers — never another table rebuild.

PRAGMA defer_foreign_keys = ON;

-- 1. Rebuild daily_challenges (preserving derivation_version from 0007)
ALTER TABLE daily_challenges RENAME TO _rebuild_0009_daily_challenges;

CREATE TABLE daily_challenges (
  round INTEGER NOT NULL REFERENCES beacons(round) ON DELETE RESTRICT,
  curve_id TEXT NOT NULL CHECK (length(curve_id) BETWEEN 2 AND 32),
  counter INTEGER NOT NULL CHECK (counter >= 0),
  compressed_hex TEXT NOT NULL,
  uncompressed_hex TEXT,
  x_hex TEXT NOT NULL,
  y_hex TEXT,
  x25519_u_hex TEXT,
  derived_at_ms INTEGER NOT NULL CHECK (derived_at_ms > 0),
  derivation_version TEXT NOT NULL DEFAULT 'rfc9380-v1',
  PRIMARY KEY (round, curve_id)
);

INSERT INTO daily_challenges (
  round, curve_id, counter, compressed_hex, uncompressed_hex,
  x_hex, y_hex, x25519_u_hex, derived_at_ms, derivation_version
)
SELECT
  round, curve_id, counter, compressed_hex, uncompressed_hex,
  x_hex, y_hex, x25519_u_hex, derived_at_ms, derivation_version
FROM _rebuild_0009_daily_challenges;

DROP TABLE _rebuild_0009_daily_challenges;

-- 2. Rebuild daily_winners (recreating all 3 covering indexes)
ALTER TABLE daily_winners RENAME TO _rebuild_0009_daily_winners;

CREATE TABLE daily_winners (
  curve_id TEXT NOT NULL CHECK (length(curve_id) BETWEEN 2 AND 32),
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

INSERT INTO daily_winners (
  curve_id, round, utc_date, solve_count,
  winner_submission_id, winner_handle, fastest_solve_ms,
  fastest_compute_ms, winner_verified_at_ms
)
SELECT
  curve_id, round, utc_date, solve_count,
  winner_submission_id, winner_handle, fastest_solve_ms,
  fastest_compute_ms, winner_verified_at_ms
FROM _rebuild_0009_daily_winners;

DROP TABLE _rebuild_0009_daily_winners;

CREATE INDEX IF NOT EXISTS idx_daily_winners_round
  ON daily_winners (round, curve_id);

CREATE INDEX IF NOT EXISTS idx_daily_winners_curve_round_desc
  ON daily_winners (curve_id, round DESC);

CREATE INDEX IF NOT EXISTS idx_daily_winners_winner_handle
  ON daily_winners (winner_handle);

-- 3. Rebuild curve_records
ALTER TABLE curve_records RENAME TO _rebuild_0009_curve_records;

CREATE TABLE curve_records (
  curve_id TEXT PRIMARY KEY CHECK (length(curve_id) BETWEEN 2 AND 32),
  total_solves INTEGER NOT NULL DEFAULT 0 CHECK (total_solves >= 0),
  fastest_submission_id INTEGER REFERENCES submissions(id),
  fastest_solve_ms INTEGER CHECK (fastest_solve_ms IS NULL OR fastest_solve_ms >= 0),
  fastest_verified_at_ms INTEGER,
  first_ever_submission_id INTEGER REFERENCES submissions(id)
);

INSERT INTO curve_records (
  curve_id, total_solves, fastest_submission_id,
  fastest_solve_ms, fastest_verified_at_ms, first_ever_submission_id
)
SELECT
  curve_id, total_solves, fastest_submission_id,
  fastest_solve_ms, fastest_verified_at_ms, first_ever_submission_id
FROM _rebuild_0009_curve_records;

DROP TABLE _rebuild_0009_curve_records;

-- 4. Rebuild solver_stats (relaxing curves_broken_count cap from 10 to 62 to match bitmask capacity)
ALTER TABLE solver_stats RENAME TO _rebuild_0009_solver_stats;

CREATE TABLE solver_stats (
  handle TEXT PRIMARY KEY CHECK (length(handle) BETWEEN 1 AND 15),
  daily_wins INTEGER NOT NULL DEFAULT 0 CHECK (daily_wins >= 0),
  total_solves INTEGER NOT NULL DEFAULT 0 CHECK (total_solves >= 0),
  curves_broken_mask INTEGER NOT NULL DEFAULT 0 CHECK (curves_broken_mask >= 0),
  curves_broken_count INTEGER NOT NULL DEFAULT 0 CHECK (curves_broken_count BETWEEN 0 AND 62),
  fastest_solve_ms INTEGER NOT NULL CHECK (fastest_solve_ms >= 0),
  first_seen_utc_date TEXT NOT NULL CHECK (length(first_seen_utc_date) = 10)
);

INSERT INTO solver_stats (
  handle, daily_wins, total_solves, curves_broken_mask,
  curves_broken_count, fastest_solve_ms, first_seen_utc_date
)
SELECT
  handle, daily_wins, total_solves, curves_broken_mask,
  curves_broken_count, fastest_solve_ms, first_seen_utc_date
FROM _rebuild_0009_solver_stats;

DROP TABLE _rebuild_0009_solver_stats;

CREATE INDEX IF NOT EXISTS idx_solver_stats_rank
  ON solver_stats (daily_wins DESC, curves_broken_count DESC, total_solves DESC, fastest_solve_ms ASC);

-- 5. Update submissions write-validation triggers to include ecdlp-80 and ecdlp-96
DROP TRIGGER IF EXISTS trg_submissions_validate_insert;
DROP TRIGGER IF EXISTS trg_submissions_validate_update;

CREATE TRIGGER trg_submissions_validate_insert
BEFORE INSERT ON submissions
BEGIN
  SELECT CASE
    WHEN NEW.curve_id NOT IN (
      'ecdlp-36','ecdlp-52','ecdlp-64','ecdlp-80','ecdlp-96',
      'secp112r1','p160','p192','ed25519','secp256k1','p256','p384'
    )
      THEN RAISE(ABORT, 'Invalid curve_id')
    WHEN NEW.round < 1 THEN RAISE(ABORT, 'Invalid round')
    WHEN NEW.solve_ms < 0 THEN RAISE(ABORT, 'Invalid solve_ms')
    WHEN NEW.compute_ms IS NOT NULL AND NEW.compute_ms < 0 THEN RAISE(ABORT, 'Invalid compute_ms')
    WHEN length(NEW.utc_date) != 10 THEN RAISE(ABORT, 'Invalid utc_date')
    WHEN length(NEW.handle) < 1 OR length(NEW.handle) > 15 THEN RAISE(ABORT, 'Invalid handle')
  END;
END;

CREATE TRIGGER trg_submissions_validate_update
BEFORE UPDATE ON submissions
BEGIN
  SELECT CASE
    WHEN NEW.curve_id NOT IN (
      'ecdlp-36','ecdlp-52','ecdlp-64','ecdlp-80','ecdlp-96',
      'secp112r1','p160','p192','ed25519','secp256k1','p256','p384'
    )
      THEN RAISE(ABORT, 'Invalid curve_id')
    WHEN NEW.round < 1 THEN RAISE(ABORT, 'Invalid round')
    WHEN NEW.solve_ms < 0 THEN RAISE(ABORT, 'Invalid solve_ms')
    WHEN NEW.compute_ms IS NOT NULL AND NEW.compute_ms < 0 THEN RAISE(ABORT, 'Invalid compute_ms')
    WHEN length(NEW.utc_date) != 10 THEN RAISE(ABORT, 'Invalid utc_date')
    WHEN length(NEW.handle) < 1 OR length(NEW.handle) > 15 THEN RAISE(ABORT, 'Invalid handle')
  END;
END;
