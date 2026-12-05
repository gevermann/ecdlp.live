ALTER TABLE submissions ADD COLUMN compute_ms INTEGER;

CREATE TABLE IF NOT EXISTS failed_attempt_stats (
  utc_date TEXT NOT NULL,
  curve_id TEXT NOT NULL,
  reason TEXT NOT NULL,
  attempt_count INTEGER NOT NULL DEFAULT 0,
  updated_at_ms INTEGER NOT NULL,
  PRIMARY KEY (utc_date, curve_id, reason)
);

CREATE TABLE IF NOT EXISTS rate_limits (
  bucket_key TEXT PRIMARY KEY,
  hit_count INTEGER NOT NULL DEFAULT 0,
  window_start_ms INTEGER NOT NULL
);
