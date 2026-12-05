use crate::curves::{canonical_message, validate_handle, CurveId};
use crate::keygen::{derive_public_key, DerivedPublicKey};
use crate::p192::Secp192r1;
use crate::secp112::Secp112r1;
use crate::small_curve::get_small_curve;
use curve25519_dalek::constants::ED25519_BASEPOINT_TABLE;
use curve25519_dalek::scalar::Scalar as EdScalar;
use num_bigint::BigUint;
use serde::{Deserialize, Serialize};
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
            let pk_bytes = hex::decode(&pk.compressed_hex).unwrap();
            let vk = VerifyingKey::from_sec1_bytes(&pk_bytes)
                .map_err(|e| format!("secp256k1 vk error: {}", e))?;
            let sig_res = if sig_bytes.len() == 64 {
                Signature::from_slice(&sig_bytes)
            } else {
                Signature::from_der(&sig_bytes)
            };
            let Ok(sig) = sig_res else {
                return Ok(VerifyResult {
                    valid: false,
                    curve_id,
                    round,
                    handle: handle.to_string(),
                    message: msg,
                    normalized_signature_hex: hex::encode(&sig_bytes),
                    public_key: pk,
                    error: Some("invalid secp256k1 signature encoding (expect 64-byte r||s or DER)".to_string()),
                });
            };
            let norm = sig.normalize_s().unwrap_or(sig);
            let valid = vk.verify(msg.as_bytes(), &norm).is_ok()
                || vk.verify(msg.as_bytes(), &sig).is_ok();
            Ok(VerifyResult {
                valid,
                curve_id,
                round,
                handle: handle.to_string(),
                message: msg,
                normalized_signature_hex: hex::encode(norm.to_bytes()),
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
            let pk_bytes = hex::decode(&pk.compressed_hex).unwrap();
            let vk = VerifyingKey::from_sec1_bytes(&pk_bytes)
                .map_err(|e| format!("p256 vk error: {}", e))?;
            let sig_res = if sig_bytes.len() == 64 {
                Signature::from_slice(&sig_bytes)
            } else {
                Signature::from_der(&sig_bytes)
            };
            let Ok(sig) = sig_res else {
                return Ok(VerifyResult {
                    valid: false,
                    curve_id,
                    round,
                    handle: handle.to_string(),
                    message: msg,
                    normalized_signature_hex: hex::encode(&sig_bytes),
                    public_key: pk,
                    error: Some("invalid P-256 signature encoding (expect 64-byte P1363 or DER)".to_string()),
                });
            };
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
            let pk_bytes = hex::decode(&pk.compressed_hex).unwrap();
            let vk = VerifyingKey::from_sec1_bytes(&pk_bytes)
                .map_err(|e| format!("p384 vk error: {}", e))?;
            let sig_res = if sig_bytes.len() == 96 {
                Signature::from_slice(&sig_bytes)
            } else {
                Signature::from_der(&sig_bytes)
            };
            let Ok(sig) = sig_res else {
                return Ok(VerifyResult {
                    valid: false,
                    curve_id,
                    round,
                    handle: handle.to_string(),
                    message: msg,
                    normalized_signature_hex: hex::encode(&sig_bytes),
                    public_key: pk,
                    error: Some("invalid P-384 signature encoding (expect 96-byte P1363 or DER)".to_string()),
                });
            };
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
            Ok(hex::encode(sig.to_bytes()))
        }
        CurveId::P256 => {
            use p256::ecdsa::signature::Signer;
            use p256::ecdsa::{Signature, SigningKey};
            let sk = SigningKey::from_slice(&raw).map_err(|e| format!("{}", e))?;
            let sig: Signature = sk.sign(msg.as_bytes());
            Ok(hex::encode(sig.to_bytes()))
        }
        CurveId::P384 => {
            use p384::ecdsa::signature::Signer;
            use p384::ecdsa::{Signature, SigningKey};
            let sk = SigningKey::from_slice(&raw).map_err(|e| format!("{}", e))?;
            let sig: Signature = sk.sign(msg.as_bytes());
            Ok(hex::encode(sig.to_bytes()))
        }
        CurveId::Ed25519 => {
            // Interpret raw 32-byte big-endian recovered scalar a -> convert to LE Scalar
            if raw.len() > 32 {
                return Err("Ed25519 scalar must be <= 32 bytes".to_string());
            }
            let mut be = [0u8; 32];
            be[(32 - raw.len())..].copy_from_slice(&raw);
            be.reverse(); // LE for curve25519-dalek
            let a = EdScalar::from_bytes_mod_order(be);
            let a_pub = (&a * ED25519_BASEPOINT_TABLE).compress().to_bytes();

            let mut nh = Sha512::new();
            nh.update(b"ecdlp.live:v1:ed25519-nonce:");
            nh.update(a.to_bytes());
            nh.update(msg.as_bytes());
            let r = EdScalar::from_hash(nh);
            let r_bytes = (&r * ED25519_BASEPOINT_TABLE).compress().to_bytes();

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
