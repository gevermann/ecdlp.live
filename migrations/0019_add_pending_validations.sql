-- Additive migration 0019: Offline validation quarantine table for >=60-bit curves & /vault keys.
-- 100% additive: zero mutations or rebuilds on any existing core table.
-- Tier-1 Worker rollback safe: prior Worker versions never read this table.

CREATE TABLE IF NOT EXISTS pending_validations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL CHECK (kind IN ('curve', 'special')),
  status TEXT NOT NULL DEFAULT 'pending_validation'
    CHECK (status IN ('pending_validation', 'approved', 'rejected')),
  curve_id TEXT NOT NULL CHECK (length(curve_id) BETWEEN 2 AND 32),
  special_slug TEXT,
  round INTEGER REFERENCES beacons(round) ON DELETE RESTRICT,
  utc_date TEXT,
  handle TEXT NOT NULL CHECK (length(handle) BETWEEN 1 AND 15),
  signature_hex TEXT NOT NULL,
  nonce_r_hex TEXT NOT NULL,
  public_key_hex TEXT NOT NULL,
  submitted_at_ms INTEGER NOT NULL CHECK (submitted_at_ms > 0),
  solve_ms INTEGER CHECK (solve_ms IS NULL OR solve_ms >= 0),
  compute_ms INTEGER CHECK (compute_ms IS NULL OR compute_ms >= 0),
  client_meta TEXT,
  verified_by TEXT,
  receipt_token_hash TEXT NOT NULL,
  -- Isolated submitter forensics (transferred to submission_forensics on curve approve; scrubbed after 90d)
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
  -- Operator audit trail (no FK on accepted_submission_id so later admin deletion never blocks)
  reviewed_at_ms INTEGER,
  reviewed_by TEXT,
  reviewer_note TEXT,
  accepted_submission_id INTEGER,
  CHECK (
    (kind = 'curve' AND special_slug IS NULL AND round IS NOT NULL AND round >= 1 AND length(utc_date) = 10 AND solve_ms IS NOT NULL)
    OR
    (kind = 'special' AND special_slug IS NOT NULL AND round IS NULL AND utc_date IS NULL AND solve_ms IS NULL)
  )
);

-- Active quarantine uniqueness (partial indexes: rejected rows never block future resubmissions)
CREATE UNIQUE INDEX IF NOT EXISTS idx_pending_curve_handle
  ON pending_validations (curve_id, round, handle)
  WHERE kind = 'curve' AND status = 'pending_validation';

CREATE UNIQUE INDEX IF NOT EXISTS idx_pending_curve_sig
  ON pending_validations (curve_id, round, signature_hex)
  WHERE kind = 'curve' AND status = 'pending_validation';

CREATE UNIQUE INDEX IF NOT EXISTS idx_pending_curve_nonce
  ON pending_validations (curve_id, round, nonce_r_hex)
  WHERE kind = 'curve' AND status = 'pending_validation';

CREATE UNIQUE INDEX IF NOT EXISTS idx_pending_special_handle
  ON pending_validations (special_slug, handle)
  WHERE kind = 'special' AND status = 'pending_validation';

CREATE UNIQUE INDEX IF NOT EXISTS idx_pending_special_sig
  ON pending_validations (special_slug, signature_hex)
  WHERE kind = 'special' AND status = 'pending_validation';

CREATE UNIQUE INDEX IF NOT EXISTS idx_pending_special_nonce
  ON pending_validations (special_slug, nonce_r_hex)
  WHERE kind = 'special' AND status = 'pending_validation';

CREATE UNIQUE INDEX IF NOT EXISTS idx_pending_receipt_token_hash
  ON pending_validations (receipt_token_hash);

CREATE INDEX IF NOT EXISTS idx_pending_status_submitted
  ON pending_validations (status, submitted_at_ms DESC, id DESC);
