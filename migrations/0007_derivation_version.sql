-- Additive migration 0007: tag cached daily_challenges rows with explicit seed-to-pubkey map version.
-- Existing rows were already materialized under v3.2.0 full RFC 9380 (rfc9380-v1).
-- If H2C_DERIVATION_VERSION is ever bumped in the future, cached rows with an older version
-- are automatically regenerated on read/cron without losing any beacons or submissions.
ALTER TABLE daily_challenges
  ADD COLUMN derivation_version TEXT NOT NULL DEFAULT 'rfc9380-v1';
