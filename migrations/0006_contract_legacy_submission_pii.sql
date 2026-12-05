-- Migration 0006: Contract legacy submission PII columns & enforce write invariants (Phase 2)
-- Run AFTER deploying the v2.7.0 Worker that writes forensics exclusively to submission_forensics
-- and enforces rate limiting via Workers Rate Limiting bindings.

-- Drop index on submitter_ip BEFORE dropping column (required by SQLite)
DROP INDEX IF EXISTS idx_submissions_ip;
DROP INDEX IF EXISTS idx_submissions_date;

-- Remove redundant PII columns from public submissions table in-place (zero row loss, preserves sqlite_sequence & child FKs)
ALTER TABLE submissions DROP COLUMN submitter_ip;
ALTER TABLE submissions DROP COLUMN submitter_country;
ALTER TABLE submissions DROP COLUMN submitter_region;
ALTER TABLE submissions DROP COLUMN submitter_city;
ALTER TABLE submissions DROP COLUMN submitter_asn;
ALTER TABLE submissions DROP COLUMN submitter_as_org;
ALTER TABLE submissions DROP COLUMN submitter_colo;
ALTER TABLE submissions DROP COLUMN submitter_tls;
ALTER TABLE submissions DROP COLUMN submitter_user_agent;
ALTER TABLE submissions DROP COLUMN submitter_origin;
ALTER TABLE submissions DROP COLUMN submitter_ray_id;

-- Retire legacy D1 rate_limits table (replaced by Workers Rate Limiting edge binding)
DROP TABLE IF EXISTS rate_limits;

-- Enforce domain invariants on submissions without rebuilding table or breaking foreign keys
CREATE TRIGGER IF NOT EXISTS trg_submissions_validate_insert
BEFORE INSERT ON submissions
BEGIN
  SELECT CASE
    WHEN NEW.curve_id NOT IN ('ecdlp-36','ecdlp-52','ecdlp-64','secp112r1','p160','p192','ed25519','secp256k1','p256','p384')
      THEN RAISE(ABORT, 'Invalid curve_id')
    WHEN NEW.round < 1 THEN RAISE(ABORT, 'Invalid round')
    WHEN NEW.solve_ms < 0 THEN RAISE(ABORT, 'Invalid solve_ms')
    WHEN NEW.compute_ms IS NOT NULL AND NEW.compute_ms < 0 THEN RAISE(ABORT, 'Invalid compute_ms')
    WHEN length(NEW.utc_date) != 10 THEN RAISE(ABORT, 'Invalid utc_date')
    WHEN length(NEW.handle) < 1 OR length(NEW.handle) > 15 THEN RAISE(ABORT, 'Invalid handle')
  END;
END;

CREATE TRIGGER IF NOT EXISTS trg_submissions_validate_update
BEFORE UPDATE ON submissions
BEGIN
  SELECT CASE
    WHEN NEW.curve_id NOT IN ('ecdlp-36','ecdlp-52','ecdlp-64','secp112r1','p160','p192','ed25519','secp256k1','p256','p384')
      THEN RAISE(ABORT, 'Invalid curve_id')
    WHEN NEW.round < 1 THEN RAISE(ABORT, 'Invalid round')
    WHEN NEW.solve_ms < 0 THEN RAISE(ABORT, 'Invalid solve_ms')
    WHEN NEW.compute_ms IS NOT NULL AND NEW.compute_ms < 0 THEN RAISE(ABORT, 'Invalid compute_ms')
    WHEN length(NEW.utc_date) != 10 THEN RAISE(ABORT, 'Invalid utc_date')
    WHEN length(NEW.handle) < 1 OR length(NEW.handle) > 15 THEN RAISE(ABORT, 'Invalid handle')
  END;
END;
