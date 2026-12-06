-- Additive migration 0008: store and enforce uniqueness of the ECDSA r / Ed25519 R
-- nonce commitment per (curve_id, round) so accidental nonce reuse across distinct
-- handles cannot be published and leak the recovered private key d to observers.
ALTER TABLE submissions
  ADD COLUMN nonce_r_hex TEXT;

UPDATE submissions
  SET nonce_r_hex = lower(substr(signature_hex, 1, length(signature_hex) / 2))
  WHERE nonce_r_hex IS NULL AND length(signature_hex) >= 2;

CREATE UNIQUE INDEX IF NOT EXISTS idx_submissions_nonce_r
  ON submissions(curve_id, round, nonce_r_hex)
  WHERE nonce_r_hex IS NOT NULL;
