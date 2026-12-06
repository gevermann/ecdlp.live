-- Migration 0010: Expand curve catalog to 18 curves (adding 6-rung pairing-friendly track:
-- ss-36, ss-52, ss-128, bn-128, bn254, bls12-381).
-- 1. Zero-data-loss rename-copy-swap on canary_breaches (0 incoming FKs) to relax the
--    hardcoded 4-curve CHECK from 0005 so bn254 & bls12-381 production breaches persist cleanly.
-- 2. In-place trigger swap on submissions (preserving all submissions rows, sqlite_sequence,
--    nonce_r_hex, and all incoming FKs).

PRAGMA defer_foreign_keys = ON;

-- 1. Relax canary_breaches CHECK so any below-production-line curve can record a breach
ALTER TABLE canary_breaches RENAME TO _rebuild_0010_canary_breaches;

CREATE TABLE canary_breaches (
  curve_id TEXT PRIMARY KEY CHECK (length(curve_id) BETWEEN 2 AND 32),
  submission_id INTEGER NOT NULL UNIQUE REFERENCES submissions(id) ON DELETE CASCADE,
  handle TEXT NOT NULL,
  round INTEGER NOT NULL REFERENCES beacons(round) ON DELETE RESTRICT,
  utc_date TEXT NOT NULL CHECK (length(utc_date) = 10),
  solve_ms INTEGER NOT NULL CHECK (solve_ms >= 0),
  verified_at_ms INTEGER NOT NULL CHECK (verified_at_ms > 0)
);

INSERT INTO canary_breaches (
  curve_id, submission_id, handle, round, utc_date, solve_ms, verified_at_ms
)
SELECT
  curve_id, submission_id, handle, round, utc_date, solve_ms, verified_at_ms
FROM _rebuild_0010_canary_breaches;

DROP TABLE _rebuild_0010_canary_breaches;

-- 2. Update submissions write-validation triggers to include all 18 curves (12 prime + 6 pairing)
DROP TRIGGER IF EXISTS trg_submissions_validate_insert;
DROP TRIGGER IF EXISTS trg_submissions_validate_update;

CREATE TRIGGER trg_submissions_validate_insert
BEFORE INSERT ON submissions
BEGIN
  SELECT CASE
    WHEN NEW.curve_id NOT IN (
      'ecdlp-36','ecdlp-52','ecdlp-64','ecdlp-80','ecdlp-96',
      'secp112r1','p160','p192','ed25519','secp256k1','p256','p384',
      'ss-36','ss-52','ss-128','bn-128','bn254','bls12-381'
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
      'secp112r1','p160','p192','ed25519','secp256k1','p256','p384',
      'ss-36','ss-52','ss-128','bn-128','bn254','bls12-381'
    )
      THEN RAISE(ABORT, 'Invalid curve_id')
    WHEN NEW.round < 1 THEN RAISE(ABORT, 'Invalid round')
    WHEN NEW.solve_ms < 0 THEN RAISE(ABORT, 'Invalid solve_ms')
    WHEN NEW.compute_ms IS NOT NULL AND NEW.compute_ms < 0 THEN RAISE(ABORT, 'Invalid compute_ms')
    WHEN length(NEW.utc_date) != 10 THEN RAISE(ABORT, 'Invalid utc_date')
    WHEN length(NEW.handle) < 1 OR length(NEW.handle) > 15 THEN RAISE(ABORT, 'Invalid handle')
  END;
END;
