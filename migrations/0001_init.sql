CREATE TABLE IF NOT EXISTS beacons (
  round INTEGER PRIMARY KEY,
  utc_date TEXT NOT NULL UNIQUE,
  beacon_time_sec INTEGER NOT NULL,
  randomness_hex TEXT NOT NULL,
  signature_hex TEXT NOT NULL,
  verified_at_ms INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS submissions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  curve_id TEXT NOT NULL,
  round INTEGER NOT NULL,
  utc_date TEXT NOT NULL,
  handle TEXT NOT NULL,
  signature_hex TEXT NOT NULL,
  public_key_hex TEXT NOT NULL,
  verified_at_ms INTEGER NOT NULL,
  solve_ms INTEGER NOT NULL,
  client_meta TEXT,
  FOREIGN KEY (round) REFERENCES beacons(round),
  UNIQUE (curve_id, round, handle)
);

CREATE INDEX IF NOT EXISTS idx_submissions_curve_round_solve
  ON submissions (curve_id, round, solve_ms ASC, verified_at_ms ASC);

CREATE INDEX IF NOT EXISTS idx_submissions_curve_alltime
  ON submissions (curve_id, solve_ms ASC, verified_at_ms ASC);

CREATE INDEX IF NOT EXISTS idx_submissions_date
  ON submissions (utc_date, solve_ms ASC);
