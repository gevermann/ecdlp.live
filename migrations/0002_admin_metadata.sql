ALTER TABLE submissions ADD COLUMN verified_by TEXT;
ALTER TABLE submissions ADD COLUMN submitter_ip TEXT;
ALTER TABLE submissions ADD COLUMN submitter_country TEXT;
ALTER TABLE submissions ADD COLUMN submitter_region TEXT;
ALTER TABLE submissions ADD COLUMN submitter_city TEXT;
ALTER TABLE submissions ADD COLUMN submitter_asn INTEGER;
ALTER TABLE submissions ADD COLUMN submitter_as_org TEXT;
ALTER TABLE submissions ADD COLUMN submitter_colo TEXT;
ALTER TABLE submissions ADD COLUMN submitter_tls TEXT;
ALTER TABLE submissions ADD COLUMN submitter_user_agent TEXT;
ALTER TABLE submissions ADD COLUMN submitter_origin TEXT;
ALTER TABLE submissions ADD COLUMN submitter_ray_id TEXT;

CREATE INDEX IF NOT EXISTS idx_submissions_verified_at_desc
  ON submissions (verified_at_ms DESC);

CREATE INDEX IF NOT EXISTS idx_submissions_ip
  ON submissions (submitter_ip);
