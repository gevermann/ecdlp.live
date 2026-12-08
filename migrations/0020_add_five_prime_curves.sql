-- Migration 0020: Add 5 new prime-field curves (Curve125, ECCp-131, secp144k1, Ed448/X448, P-521)
-- expanding the ladder to 29 total curves (18 Prime + 11 Pairing-friendly).
-- Pure in-place trigger swap on `submissions` (zero table rebuild, zero data loss, all FKs preserved).
-- Note: `daily_challenges`, `daily_winners`, `curve_records`, `solver_stats`, `canary_breaches`,
-- and `pending_validations` already accept any valid curve_id (length 2..32) from migrations 0009/0010/0019.

DROP TRIGGER IF EXISTS trg_submissions_validate_insert;
DROP TRIGGER IF EXISTS trg_submissions_validate_update;

CREATE TRIGGER trg_submissions_validate_insert
BEFORE INSERT ON submissions
BEGIN
  SELECT CASE
    WHEN NEW.curve_id NOT IN (
      'ecdlp-36','ecdlp-52','ecdlp-64','ecdlp-80','ecdlp-96','eccp-109',
      'secp112r1','curve125','eccp-131','secp144k1','p160','p192',
      'ed25519','secp256k1','p256','p384','ed448','p521',
      'ss-36','ss-52','ss-128','ss-192','ss-256','mnt4-126','ss-320','ss-384','bn-128','bn254','bls12-381'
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
      'ecdlp-36','ecdlp-52','ecdlp-64','ecdlp-80','ecdlp-96','eccp-109',
      'secp112r1','curve125','eccp-131','secp144k1','p160','p192',
      'ed25519','secp256k1','p256','p384','ed448','p521',
      'ss-36','ss-52','ss-128','ss-192','ss-256','mnt4-126','ss-320','ss-384','bn-128','bn254','bls12-381'
    )
      THEN RAISE(ABORT, 'Invalid curve_id')
    WHEN NEW.round < 1 THEN RAISE(ABORT, 'Invalid round')
    WHEN NEW.solve_ms < 0 THEN RAISE(ABORT, 'Invalid solve_ms')
    WHEN NEW.compute_ms IS NOT NULL AND NEW.compute_ms < 0 THEN RAISE(ABORT, 'Invalid compute_ms')
    WHEN length(NEW.utc_date) != 10 THEN RAISE(ABORT, 'Invalid utc_date')
    WHEN length(NEW.handle) < 1 OR length(NEW.handle) > 15 THEN RAISE(ABORT, 'Invalid handle')
  END;
END;
