CREATE UNIQUE INDEX IF NOT EXISTS idx_submissions_sig
  ON submissions(curve_id, round, signature_hex);
