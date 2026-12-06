use crate::curves::{canonical_message, validate_handle, CurveId};
use crate::keygen::{derive_public_key, DerivedPublicKey};
#[cfg(feature = "full-curves")]
use crate::p160::Secp160r1;
#[cfg(feature = "full-curves")]
use crate::p192::Secp192r1;
#[cfg(feature = "full-curves")]
use crate::secp112::Secp112r1;
use crate::small_curve::get_small_curve;
#[cfg(feature = "full-curves")]
use curve25519_dalek::constants::ED25519_BASEPOINT_POINT;
#[cfg(feature = "full-curves")]
use curve25519_dalek::scalar::Scalar as EdScalar;
#[cfg(feature = "full-curves")]
use num_bigint::BigUint;
use serde::{Deserialize, Serialize};
#[cfg(feature = "full-curves")]
use sha2::{Digest, Sha512};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VerifyResult {
    pub valid: bool,
    pub curve_id: CurveId,
    pub round: u64,
    pub handle: String,
    pub message: String,
    pub normalized_signature_hex: String,
    pub public_key: DerivedPublicKey,
    pub error: Option<String>,
}

fn clean_hex(s: &str) -> Result<Vec<u8>, String> {
    let stripped: String = s
        .trim()
        .trim_start_matches("0x")
        .trim_start_matches("0X")
        .chars()
        .filter(|c| !c.is_whitespace())
        .collect();
    if stripped.is_empty() || stripped.len() % 2 != 0 {
        return Err("signature must be valid even-length hex".to_string());
    }
    hex::decode(&stripped).map_err(|e| format!("invalid hex: {}", e))
}

pub fn verify_signature(
    curve_id: CurveId,
    round: u64,
    randomness: &[u8; 32],
    handle: &str,
    signature_hex: &str,
) -> Result<VerifyResult, String> {
    if !validate_handle(handle) {
        return Err("handle must match ^[A-Za-z0-9_]{1,15}$ (Twitter/X handle rules)".to_string());
    }
    let pk = derive_public_key(curve_id, round, randomness)?;
    let msg = canonical_message(curve_id, round, handle);
    let sig_bytes = clean_hex(signature_hex)?;

    if let Some(sc) = get_small_curve(curve_id) {
        let expected_len = sc.coord_bytes * 2;
        if sig_bytes.len() != expected_len {
            return Ok(VerifyResult {
                valid: false,
                curve_id,
                round,
                handle: handle.to_string(),
                message: msg,
                normalized_signature_hex: hex::encode(&sig_bytes),
                public_key: pk,
                error: Some(format!(
                    "expected {} bytes ({} hex chars) for r||s, got {} bytes",
                    expected_len,
                    expected_len * 2,
                    sig_bytes.len()
                )),
            });
        }
        let r = sc.decode_coord(&sig_bytes[..sc.coord_bytes])?;
        let s = sc.decode_coord(&sig_bytes[sc.coord_bytes..])?;
        if s > sc.n / 2 {
            return Ok(VerifyResult {
                valid: false,
                curve_id,
                round,
                handle: handle.to_string(),
                message: msg,
                normalized_signature_hex: hex::encode(&sig_bytes),
                public_key: pk,
                error: Some(
                    "Non-canonical high-s signature rejected (malleability protection requires low-s: s <= floor(n/2))"
                        .to_string(),
                ),
            });
        }
        let qx = sc.decode_coord(&hex::decode(&pk.x_hex).unwrap())?;
        let qy = sc.decode_coord(&hex::decode(pk.y_hex.as_ref().unwrap()).unwrap())?;
        let valid = sc.verify(qx, qy, msg.as_bytes(), r, s);
        return Ok(VerifyResult {
            valid,
            curve_id,
            round,
            handle: handle.to_string(),
            message: msg,
            normalized_signature_hex: hex::encode(&sig_bytes),
            public_key: pk,
            error: if valid {
                None
            } else {
                Some("ECDSA-SHA256 verification failed".to_string())
            },
        });
    }

    #[cfg(not(feature = "full-curves"))]
    {
        let _ = (pk, msg, sig_bytes);
        Err(format!("curve {} not enabled in slim WASM build", curve_id.as_str()))
    }

    #[cfg(feature = "full-curves")]
    match curve_id {
        CurveId::Secp112r1 => {
            if sig_bytes.len() != 28 {
                return Ok(VerifyResult {
                    valid: false,
                    curve_id,
                    round,
                    handle: handle.to_string(),
                    message: msg,
                    normalized_signature_hex: hex::encode(&sig_bytes),
                    public_key: pk,
                    error: Some(format!("expected 28 bytes (56 hex chars), got {}", sig_bytes.len())),
                });
            }
            let c = Secp112r1::params();
            let r = BigUint::from_bytes_be(&sig_bytes[..14]);
            let s = BigUint::from_bytes_be(&sig_bytes[14..]);
            if s > (&c.n >> 1) {
                return Ok(VerifyResult {
                    valid: false,
                    curve_id,
                    round,
                    handle: handle.to_string(),
                    message: msg,
                    normalized_signature_hex: hex::encode(&sig_bytes),
                    public_key: pk,
                    error: Some(
                        "Non-canonical high-s signature rejected (malleability protection requires low-s: s <= floor(n/2))"
                            .to_string(),
                    ),
                });
            }
            let qx = BigUint::from_bytes_be(&hex::decode(&pk.x_hex).unwrap());
            let qy = BigUint::from_bytes_be(&hex::decode(pk.y_hex.as_ref().unwrap()).unwrap());
            let valid = c.verify(&qx, &qy, msg.as_bytes(), &r, &s);
            Ok(VerifyResult {
                valid,
                curve_id,
                round,
                handle: handle.to_string(),
                message: msg,
                normalized_signature_hex: hex::encode(&sig_bytes),
                public_key: pk,
                error: if valid {
                    None
                } else {
                    Some("secp112r1 ECDSA verification failed".to_string())
                },
            })
        }
        CurveId::P160 => {
            if sig_bytes.len() != 42 {
                return Ok(VerifyResult {
                    valid: false,
                    curve_id,
                    round,
                    handle: handle.to_string(),
                    message: msg,
                    normalized_signature_hex: hex::encode(&sig_bytes),
                    public_key: pk,
                    error: Some(format!(
                        "expected canonical 42-byte P1363 r||s signature (21B r || 21B s for 161-bit order n, 84 hex chars), got {}",
                        sig_bytes.len()
                    )),
                });
            }
            let c = Secp160r1::params();
            let r = BigUint::from_bytes_be(&sig_bytes[..21]);
            let s = BigUint::from_bytes_be(&sig_bytes[21..]);
            if s > (&c.n >> 1) {
                return Ok(VerifyResult {
                    valid: false,
                    curve_id,
                    round,
                    handle: handle.to_string(),
                    message: msg,
                    normalized_signature_hex: hex::encode(&sig_bytes),
                    public_key: pk,
                    error: Some(
                        "Non-canonical high-s signature rejected (malleability protection requires low-s: s <= floor(n/2))"
                            .to_string(),
                    ),
                });
            }
            let qx = BigUint::from_bytes_be(&hex::decode(&pk.x_hex).unwrap());
            let qy = BigUint::from_bytes_be(&hex::decode(pk.y_hex.as_ref().unwrap()).unwrap());
            let valid = c.verify(&qx, &qy, msg.as_bytes(), &r, &s);
            Ok(VerifyResult {
                valid,
                curve_id,
                round,
                handle: handle.to_string(),
                message: msg,
                normalized_signature_hex: hex::encode(&sig_bytes),
                public_key: pk,
                error: if valid {
                    None
                } else {
                    Some("P-160 ECDSA-SHA256 verification failed".to_string())
                },
            })
        }
        CurveId::P192 => {
            if sig_bytes.len() != 48 {
                return Ok(VerifyResult {
                    valid: false,
                    curve_id,
                    round,
                    handle: handle.to_string(),
                    message: msg,
                    normalized_signature_hex: hex::encode(&sig_bytes),
                    public_key: pk,
                    error: Some(format!("expected 48 bytes (96 hex chars), got {}", sig_bytes.len())),
                });
            }
            let c = Secp192r1::params();
            let r = BigUint::from_bytes_be(&sig_bytes[..24]);
            let s = BigUint::from_bytes_be(&sig_bytes[24..]);
            if s > (&c.n >> 1) {
                return Ok(VerifyResult {
                    valid: false,
                    curve_id,
                    round,
                    handle: handle.to_string(),
                    message: msg,
                    normalized_signature_hex: hex::encode(&sig_bytes),
                    public_key: pk,
                    error: Some(
                        "Non-canonical high-s signature rejected (malleability protection requires low-s: s <= floor(n/2))"
                            .to_string(),
                    ),
                });
            }
            let qx = BigUint::from_bytes_be(&hex::decode(&pk.x_hex).unwrap());
            let qy = BigUint::from_bytes_be(&hex::decode(pk.y_hex.as_ref().unwrap()).unwrap());
            let valid = c.verify(&qx, &qy, msg.as_bytes(), &r, &s);
            Ok(VerifyResult {
                valid,
                curve_id,
                round,
                handle: handle.to_string(),
                message: msg,
                normalized_signature_hex: hex::encode(&sig_bytes),
                public_key: pk,
                error: if valid {
                    None
                } else {
                    Some("P-192 ECDSA-SHA256 verification failed".to_string())
                },
            })
        }
        CurveId::Secp256k1 => {
            use k256::ecdsa::signature::Verifier;
            use k256::ecdsa::{Signature, VerifyingKey};
            if sig_bytes.len() != 64 {
                return Ok(VerifyResult {
                    valid: false,
                    curve_id,
                    round,
                    handle: handle.to_string(),
                    message: msg,
                    normalized_signature_hex: hex::encode(&sig_bytes),
                    public_key: pk,
                    error: Some(format!(
                        "expected canonical 64-byte P1363 r||s signature (DER disallowed for malleability resistance), got {} bytes",
                        sig_bytes.len()
                    )),
                });
            }
            let pk_bytes = hex::decode(&pk.compressed_hex).unwrap();
            let vk = VerifyingKey::from_sec1_bytes(&pk_bytes)
                .map_err(|e| format!("secp256k1 vk error: {}", e))?;
            let Ok(sig) = Signature::from_slice(&sig_bytes) else {
                return Ok(VerifyResult {
                    valid: false,
                    curve_id,
                    round,
                    handle: handle.to_string(),
                    message: msg,
                    normalized_signature_hex: hex::encode(&sig_bytes),
                    public_key: pk,
                    error: Some("invalid 64-byte secp256k1 r||s signature".to_string()),
                });
            };
            if sig.normalize_s().is_some() {
                return Ok(VerifyResult {
                    valid: false,
                    curve_id,
                    round,
                    handle: handle.to_string(),
                    message: msg,
                    normalized_signature_hex: hex::encode(&sig_bytes),
                    public_key: pk,
                    error: Some(
                        "Non-canonical high-s signature rejected (malleability protection requires low-s: s <= floor(n/2))"
                            .to_string(),
                    ),
                });
            }
            let valid = vk.verify(msg.as_bytes(), &sig).is_ok();
            Ok(VerifyResult {
                valid,
                curve_id,
                round,
                handle: handle.to_string(),
                message: msg,
                normalized_signature_hex: hex::encode(sig.to_bytes()),
                public_key: pk,
                error: if valid {
                    None
                } else {
                    Some("secp256k1 ECDSA verification failed".to_string())
                },
            })
        }
        CurveId::P256 => {
            use p256::ecdsa::signature::Verifier;
            use p256::ecdsa::{Signature, VerifyingKey};
            if sig_bytes.len() != 64 {
                return Ok(VerifyResult {
                    valid: false,
                    curve_id,
                    round,
                    handle: handle.to_string(),
                    message: msg,
                    normalized_signature_hex: hex::encode(&sig_bytes),
                    public_key: pk,
                    error: Some(format!(
                        "expected canonical 64-byte P1363 r||s signature (DER disallowed for malleability resistance), got {} bytes",
                        sig_bytes.len()
                    )),
                });
            }
            let pk_bytes = hex::decode(&pk.compressed_hex).unwrap();
            let vk = VerifyingKey::from_sec1_bytes(&pk_bytes)
                .map_err(|e| format!("p256 vk error: {}", e))?;
            let Ok(sig) = Signature::from_slice(&sig_bytes) else {
                return Ok(VerifyResult {
                    valid: false,
                    curve_id,
                    round,
                    handle: handle.to_string(),
                    message: msg,
                    normalized_signature_hex: hex::encode(&sig_bytes),
                    public_key: pk,
                    error: Some("invalid 64-byte P-256 r||s signature".to_string()),
                });
            };
            if sig.normalize_s().is_some() {
                return Ok(VerifyResult {
                    valid: false,
                    curve_id,
                    round,
                    handle: handle.to_string(),
                    message: msg,
                    normalized_signature_hex: hex::encode(&sig_bytes),
                    public_key: pk,
                    error: Some(
                        "Non-canonical high-s signature rejected (malleability protection requires low-s: s <= floor(n/2))"
                            .to_string(),
                    ),
                });
            }
            let valid = vk.verify(msg.as_bytes(), &sig).is_ok();
            Ok(VerifyResult {
                valid,
                curve_id,
                round,
                handle: handle.to_string(),
                message: msg,
                normalized_signature_hex: hex::encode(sig.to_bytes()),
                public_key: pk,
                error: if valid {
                    None
                } else {
                    Some("P-256 ECDSA-SHA256 verification failed".to_string())
                },
            })
        }
        CurveId::P384 => {
            use p384::ecdsa::signature::Verifier;
            use p384::ecdsa::{Signature, VerifyingKey};
            if sig_bytes.len() != 96 {
                return Ok(VerifyResult {
                    valid: false,
                    curve_id,
                    round,
                    handle: handle.to_string(),
                    message: msg,
                    normalized_signature_hex: hex::encode(&sig_bytes),
                    public_key: pk,
                    error: Some(format!(
                        "expected canonical 96-byte P1363 r||s signature (DER disallowed for malleability resistance), got {} bytes",
                        sig_bytes.len()
                    )),
                });
            }
            let pk_bytes = hex::decode(&pk.compressed_hex).unwrap();
            let vk = VerifyingKey::from_sec1_bytes(&pk_bytes)
                .map_err(|e| format!("p384 vk error: {}", e))?;
            let Ok(sig) = Signature::from_slice(&sig_bytes) else {
                return Ok(VerifyResult {
                    valid: false,
                    curve_id,
                    round,
                    handle: handle.to_string(),
                    message: msg,
                    normalized_signature_hex: hex::encode(&sig_bytes),
                    public_key: pk,
                    error: Some("invalid 96-byte P-384 r||s signature".to_string()),
                });
            };
            if sig.normalize_s().is_some() {
                return Ok(VerifyResult {
                    valid: false,
                    curve_id,
                    round,
                    handle: handle.to_string(),
                    message: msg,
                    normalized_signature_hex: hex::encode(&sig_bytes),
                    public_key: pk,
                    error: Some(
                        "Non-canonical high-s signature rejected (malleability protection requires low-s: s <= floor(n/2))"
                            .to_string(),
                    ),
                });
            }
            let valid = vk.verify(msg.as_bytes(), &sig).is_ok();
            Ok(VerifyResult {
                valid,
                curve_id,
                round,
                handle: handle.to_string(),
                message: msg,
                normalized_signature_hex: hex::encode(sig.to_bytes()),
                public_key: pk,
                error: if valid {
                    None
                } else {
                    Some("P-384 ECDSA-SHA384 verification failed".to_string())
                },
            })
        }
        CurveId::Ed25519 => {
            use ed25519_dalek::{Signature, VerifyingKey};
            if sig_bytes.len() != 64 {
                return Ok(VerifyResult {
                    valid: false,
                    curve_id,
                    round,
                    handle: handle.to_string(),
                    message: msg,
                    normalized_signature_hex: hex::encode(&sig_bytes),
                    public_key: pk,
                    error: Some(format!("expected 64-byte Ed25519 signature, got {}", sig_bytes.len())),
                });
            }
            let pk_arr: [u8; 32] = hex::decode(&pk.compressed_hex)
                .unwrap()
                .try_into()
                .unwrap();
            let vk = VerifyingKey::from_bytes(&pk_arr)
                .map_err(|e| format!("ed25519 vk error: {}", e))?;
            let sig_arr: [u8; 64] = sig_bytes.clone().try_into().unwrap();
            let sig = Signature::from_bytes(&sig_arr);
            let valid = vk.verify_strict(msg.as_bytes(), &sig).is_ok();
            Ok(VerifyResult {
                valid,
                curve_id,
                round,
                handle: handle.to_string(),
                message: msg,
                normalized_signature_hex: hex::encode(&sig_bytes),
                public_key: pk,
                error: if valid {
                    None
                } else {
                    Some("Ed25519 signature verification failed".to_string())
                },
            })
        }
        _ => unreachable!(),
    }
}

/// Sign the canonical ecdlp.live payload using a recovered private scalar (hex).
pub fn sign_with_scalar(
    curve_id: CurveId,
    round: u64,
    handle: &str,
    scalar_hex: &str,
) -> Result<String, String> {
    if !validate_handle(handle) {
        return Err("invalid handle".to_string());
    }
    let msg = canonical_message(curve_id, round, handle);
    let raw = clean_hex(scalar_hex)?;

    if let Some(sc) = get_small_curve(curve_id) {
        if raw.len() > 8 {
            return Err("scalar too large for 64-bit curve".to_string());
        }
        let mut buf = [0u8; 8];
        buf[(8 - raw.len())..].copy_from_slice(&raw);
        let d = u64::from_be_bytes(buf);
        let (r, s) = sc.sign(d, msg.as_bytes())?;
        let mut out = Vec::with_capacity(sc.coord_bytes * 2);
        out.extend_from_slice(&sc.encode_coord(r));
        out.extend_from_slice(&sc.encode_coord(s));
        return Ok(hex::encode(out));
    }

    #[cfg(not(feature = "full-curves"))]
    {
        let _ = (msg, raw);
        Err(format!("curve {} not enabled in slim WASM build", curve_id.as_str()))
    }

    #[cfg(feature = "full-curves")]
    match curve_id {
        CurveId::Secp112r1 => {
            let c = Secp112r1::params();
            let d = BigUint::from_bytes_be(&raw);
            let (r, s) = c.sign(&d, msg.as_bytes())?;
            let mut out = Vec::with_capacity(28);
            out.extend_from_slice(&Secp112r1::encode_coord(&r));
            out.extend_from_slice(&Secp112r1::encode_coord(&s));
            Ok(hex::encode(out))
        }
        CurveId::P160 => {
            let c = Secp160r1::params();
            let d = BigUint::from_bytes_be(&raw);
            let (r, s) = c.sign(&d, msg.as_bytes())?;
            let mut out = Vec::with_capacity(42);
            out.extend_from_slice(&Secp160r1::encode_scalar(&r));
            out.extend_from_slice(&Secp160r1::encode_scalar(&s));
            Ok(hex::encode(out))
        }
        CurveId::P192 => {
            let c = Secp192r1::params();
            let d = BigUint::from_bytes_be(&raw);
            let (r, s) = c.sign(&d, msg.as_bytes())?;
            let mut out = Vec::with_capacity(48);
            out.extend_from_slice(&Secp192r1::encode_coord(&r));
            out.extend_from_slice(&Secp192r1::encode_coord(&s));
            Ok(hex::encode(out))
        }
        CurveId::Secp256k1 => {
            use k256::ecdsa::signature::Signer;
            use k256::ecdsa::{Signature, SigningKey};
            let sk = SigningKey::from_slice(&raw).map_err(|e| format!("{}", e))?;
            let sig: Signature = sk.sign(msg.as_bytes());
            let low = sig.normalize_s().unwrap_or(sig);
            Ok(hex::encode(low.to_bytes()))
        }
        CurveId::P256 => {
            use p256::ecdsa::signature::Signer;
            use p256::ecdsa::{Signature, SigningKey};
            let sk = SigningKey::from_slice(&raw).map_err(|e| format!("{}", e))?;
            let sig: Signature = sk.sign(msg.as_bytes());
            let low = sig.normalize_s().unwrap_or(sig);
            Ok(hex::encode(low.to_bytes()))
        }
        CurveId::P384 => {
            use p384::ecdsa::signature::Signer;
            use p384::ecdsa::{Signature, SigningKey};
            let sk = SigningKey::from_slice(&raw).map_err(|e| format!("{}", e))?;
            let sig: Signature = sk.sign(msg.as_bytes());
            let low = sig.normalize_s().unwrap_or(sig);
            Ok(hex::encode(low.to_bytes()))
        }
        CurveId::Ed25519 => {
            // IETF RFC 8032 §5.1.6 deterministic signing from recovered prime-subgroup scalar a:
            // Derive a deterministic 32-byte RFC 8032 prefix from scalar a (since a NUMS point
            // has no 32-byte seed preimage), then compute r = SHA-512(prefix || msg) mod L.
            if raw.len() > 32 {
                return Err("Ed25519 scalar must be <= 32 bytes".to_string());
            }
            let mut be = [0u8; 32];
            be[(32 - raw.len())..].copy_from_slice(&raw);
            be.reverse(); // LE for curve25519-dalek
            let a = EdScalar::from_bytes_mod_order(be);
            if a == EdScalar::ZERO {
                return Err("Ed25519 scalar must be non-zero mod L".to_string());
            }
            let a_pub = (a * ED25519_BASEPOINT_POINT).compress().to_bytes();

            let mut ph = Sha512::new();
            ph.update(b"ecdlp.live:v1:ed25519-rfc8032-prefix:");
            ph.update(a.to_bytes());
            let prefix_digest = ph.finalize();
            let prefix = &prefix_digest[32..64];

            let mut nh = Sha512::new();
            nh.update(prefix);
            nh.update(msg.as_bytes());
            let r = EdScalar::from_hash(nh);
            let r_bytes = (r * ED25519_BASEPOINT_POINT).compress().to_bytes();

            let mut kh = Sha512::new();
            kh.update(r_bytes);
            kh.update(a_pub);
            kh.update(msg.as_bytes());
            let k = EdScalar::from_hash(kh);
            let s = r + k * a;

            let mut out = [0u8; 64];
            out[..32].copy_from_slice(&r_bytes);
            out[32..].copy_from_slice(&s.to_bytes());
            Ok(hex::encode(out))
        }
        _ => unreachable!(),
    }
}

#[cfg(all(test, feature = "full-curves"))]
mod tests {
    use super::*;

    #[test]
    fn test_production_curves_rfc6979_and_rfc8032_roundtrip() {
        let round = 34541812u64;
        let handle = "verifier_one";

        // secp256k1
        {
            use k256::ecdsa::signature::Verifier;
            use k256::ecdsa::{Signature, SigningKey};
            let sk_hex = "11223344556677889900aabbccddeeff11223344556677889900aabbccddeeff";
            let sig_hex = sign_with_scalar(CurveId::Secp256k1, round, handle, sk_hex).unwrap();
            let sig_bytes = hex::decode(&sig_hex).unwrap();
            assert_eq!(sig_bytes.len(), 64);
            let sig = Signature::from_slice(&sig_bytes).unwrap();
            assert!(sig.normalize_s().is_none(), "secp256k1 signature must be strict low-s");
            let sk = SigningKey::from_slice(&hex::decode(sk_hex).unwrap()).unwrap();
            let msg = canonical_message(CurveId::Secp256k1, round, handle);
            assert!(sk.verifying_key().verify(msg.as_bytes(), &sig).is_ok());
        }

        // P-256
        {
            use p256::ecdsa::signature::Verifier;
            use p256::ecdsa::{Signature, SigningKey};
            let sk_hex = "223344556677889900aabbccddeeff11223344556677889900aabbccddeeff11";
            let sig_hex = sign_with_scalar(CurveId::P256, round, handle, sk_hex).unwrap();
            let sig_bytes = hex::decode(&sig_hex).unwrap();
            assert_eq!(sig_bytes.len(), 64);
            let sig = Signature::from_slice(&sig_bytes).unwrap();
            assert!(sig.normalize_s().is_none(), "P-256 signature must be strict low-s");
            let sk = SigningKey::from_slice(&hex::decode(sk_hex).unwrap()).unwrap();
            let msg = canonical_message(CurveId::P256, round, handle);
            assert!(sk.verifying_key().verify(msg.as_bytes(), &sig).is_ok());
        }

        // P-384
        {
            use p384::ecdsa::signature::Verifier;
            use p384::ecdsa::{Signature, SigningKey};
            let sk_hex = "3344556677889900aabbccddeeff11223344556677889900aabbccddeeff11223344556677889900aabbccddeeff1122";
            let sig_hex = sign_with_scalar(CurveId::P384, round, handle, sk_hex).unwrap();
            let sig_bytes = hex::decode(&sig_hex).unwrap();
            assert_eq!(sig_bytes.len(), 96);
            let sig = Signature::from_slice(&sig_bytes).unwrap();
            assert!(sig.normalize_s().is_none(), "P-384 signature must be strict low-s");
            let sk = SigningKey::from_slice(&hex::decode(sk_hex).unwrap()).unwrap();
            let msg = canonical_message(CurveId::P384, round, handle);
            assert!(sk.verifying_key().verify(msg.as_bytes(), &sig).is_ok());
        }

        // Ed25519 (strict RFC 8032)
        {
            use ed25519_dalek::{Signature, VerifyingKey};
            let sk_hex = "0c1d2e3f4a5b6c7d8e9f0123456789abcdef0123456789abcdef0123456789ab";
            let sig_hex = sign_with_scalar(CurveId::Ed25519, round, handle, sk_hex).unwrap();
            let sig_bytes: [u8; 64] = hex::decode(&sig_hex).unwrap().try_into().unwrap();
            let mut be: [u8; 32] = hex::decode(sk_hex).unwrap().try_into().unwrap();
            be.reverse();
            let a = EdScalar::from_bytes_mod_order(be);
            let pk_bytes = (a * ED25519_BASEPOINT_POINT).compress().to_bytes();
            let vk = VerifyingKey::from_bytes(&pk_bytes).unwrap();
            let msg = canonical_message(CurveId::Ed25519, round, handle);
            assert!(vk.verify_strict(msg.as_bytes(), &Signature::from_bytes(&sig_bytes)).is_ok());
        }
    }
}
