-- Additive migration 0018: Allow 'bitcoin-dormant-whale-31k' (31,000 BTC Dormant Whale, 12ib7dApVFvg82TXKycWBNpN8kFyiAN1dr) in special_submissions triggers.
-- Zero table rebuilds or mutations to existing rows.

DROP TRIGGER IF EXISTS trg_special_submissions_validate_insert;
DROP TRIGGER IF EXISTS trg_special_submissions_validate_update;

CREATE TRIGGER trg_special_submissions_validate_insert
BEFORE INSERT ON special_submissions
FOR EACH ROW
WHEN NEW.slug NOT IN (
  'ppot-bn254-tau',
  'drand-loe-default',
  'ethereum-kzg-tau',
  'github-ssh-ed25519',
  'satoshi-genesis',
  'bitcoin-dormant-whale-31k',
  'dual-ec-p256',
  'com-dnssec-ksk',
  'cloudflare-nimbus2027',
  'digicert-root-g3',
  'isrg-root-x2'
)
OR NEW.curve_id NOT IN ('ed25519', 'secp256k1', 'p256', 'p384', 'bn254', 'bls12-381')
OR length(NEW.handle) < 1 OR length(NEW.handle) > 15
BEGIN
  SELECT RAISE(ABORT, 'Invalid special submission slug, curve_id, or handle');
END;

CREATE TRIGGER trg_special_submissions_validate_update
BEFORE UPDATE ON special_submissions
FOR EACH ROW
WHEN NEW.slug NOT IN (
  'ppot-bn254-tau',
  'drand-loe-default',
  'ethereum-kzg-tau',
  'github-ssh-ed25519',
  'satoshi-genesis',
  'bitcoin-dormant-whale-31k',
  'dual-ec-p256',
  'com-dnssec-ksk',
  'cloudflare-nimbus2027',
  'digicert-root-g3',
  'isrg-root-x2'
)
OR NEW.curve_id NOT IN ('ed25519', 'secp256k1', 'p256', 'p384', 'bn254', 'bls12-381')
OR length(NEW.handle) < 1 OR length(NEW.handle) > 15
BEGIN
  SELECT RAISE(ABORT, 'Invalid special submission slug, curve_id, or handle');
END;
