-- Additive migration 0016: Famous Public Keys ("special challenges") table.
-- 100% additive; leaves all existing tables, rows, and indexes untouched.

CREATE TABLE IF NOT EXISTS special_submissions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL,
  curve_id TEXT NOT NULL,
  handle TEXT NOT NULL,
  signature_hex TEXT NOT NULL,
  nonce_r_hex TEXT NOT NULL,
  public_key_hex TEXT NOT NULL,
  verified_at_ms INTEGER NOT NULL,
  client_meta TEXT,
  verified_by TEXT,
  UNIQUE(slug, handle),
  UNIQUE(slug, signature_hex),
  UNIQUE(slug, nonce_r_hex)
);

CREATE INDEX IF NOT EXISTS idx_special_submissions_slug_verified
  ON special_submissions(slug, verified_at_ms ASC, id ASC);

CREATE TRIGGER IF NOT EXISTS trg_special_submissions_validate_insert
BEFORE INSERT ON special_submissions
FOR EACH ROW
WHEN NEW.slug NOT IN (
  'satoshi-genesis',
  'dual-ec-p256',
  'com-dnssec-ksk',
  'isrg-root-x2',
  'digicert-root-g3',
  'github-ssh-ed25519',
  'ppot-bn254-tau',
  'ethereum-kzg-tau',
  'drand-loe-default'
)
OR NEW.curve_id NOT IN ('ed25519', 'secp256k1', 'p256', 'p384', 'bn254', 'bls12-381')
OR length(NEW.handle) < 1 OR length(NEW.handle) > 15
BEGIN
  SELECT RAISE(ABORT, 'Invalid special submission slug, curve_id, or handle');
END;

CREATE TRIGGER IF NOT EXISTS trg_special_submissions_validate_update
BEFORE UPDATE ON special_submissions
FOR EACH ROW
WHEN NEW.slug NOT IN (
  'satoshi-genesis',
  'dual-ec-p256',
  'com-dnssec-ksk',
  'isrg-root-x2',
  'digicert-root-g3',
  'github-ssh-ed25519',
  'ppot-bn254-tau',
  'ethereum-kzg-tau',
  'drand-loe-default'
)
OR NEW.curve_id NOT IN ('ed25519', 'secp256k1', 'p256', 'p384', 'bn254', 'bls12-381')
OR length(NEW.handle) < 1 OR length(NEW.handle) > 15
BEGIN
  SELECT RAISE(ABORT, 'Invalid special submission slug, curve_id, or handle');
END;
