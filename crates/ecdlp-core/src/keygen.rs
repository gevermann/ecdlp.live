use crate::curves::CurveId;
use crate::h2c::{hash_to_curve_small_sswu, rfc9380_dst, rfc9380_message, H2C_DERIVATION_VERSION};
#[cfg(feature = "full-curves")]
use crate::h2c::{hash_to_curve_big_sswu, hash_to_curve_edwards25519};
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
use curve25519_dalek::edwards::EdwardsPoint;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DerivedPublicKey {
    pub curve_id: CurveId,
    pub round: u64,
    pub derivation_version: String,
    /// Always 0 under constant-time RFC 9380 hash_to_curve (retained for schema compatibility).
    pub counter: u32,
    pub compressed_hex: String,
    pub uncompressed_hex: Option<String>,
    pub x_hex: String,
    pub y_hex: Option<String>,
    pub x25519_u_hex: Option<String>,
}

fn encode_sec1(xb: &[u8], yb: &[u8]) -> (Vec<u8>, Vec<u8>) {
    let prefix = if (yb[yb.len() - 1] & 1) == 1 { 0x03u8 } else { 0x02u8 };
    let mut comp = Vec::with_capacity(1 + xb.len());
    comp.push(prefix);
    comp.extend_from_slice(xb);
    let mut uncomp = Vec::with_capacity(1 + xb.len() + yb.len());
    uncomp.push(0x04u8);
    uncomp.extend_from_slice(xb);
    uncomp.extend_from_slice(yb);
    (comp, uncomp)
}

/// Deterministic IETF RFC 9380 Nothing-Up-My-Sleeve (NUMS) public key derivation.
/// Maps verified drand quicknet randomness directly into the prime-order subgroup with
/// zero private-key generation and zero try-and-increment loops.
pub fn derive_public_key(
    curve_id: CurveId,
    round: u64,
    randomness: &[u8; 32],
) -> Result<DerivedPublicKey, String> {
    let msg = rfc9380_message(round, randomness);
    let dst = rfc9380_dst(curve_id);

    if let Some(sc) = get_small_curve(curve_id) {
        let (z_signed, l_bytes) = match curve_id {
            CurveId::Ecdlp36 => (-5i64, 21usize),
            CurveId::Ecdlp52 => (-3i64, 23usize),
            CurveId::Ecdlp64 => (7i64, 24usize),
            _ => unreachable!(),
        };
        let (x, y) = hash_to_curve_small_sswu(sc, z_signed, l_bytes, &msg, dst)?;
        if x == sc.gx && y == sc.gy {
            return Err("derived point equals generator".to_string());
        }
        let xb = sc.encode_coord(x);
        let yb = sc.encode_coord(y);
        let (comp, uncomp) = encode_sec1(&xb, &yb);
        return Ok(DerivedPublicKey {
            curve_id,
            round,
            derivation_version: H2C_DERIVATION_VERSION.to_string(),
            counter: 0,
            compressed_hex: hex::encode(&comp),
            uncompressed_hex: Some(hex::encode(&uncomp)),
            x_hex: hex::encode(&xb),
            y_hex: Some(hex::encode(&yb)),
            x25519_u_hex: None,
        });
    }

    #[cfg(not(feature = "full-curves"))]
    {
        let _ = (msg, dst);
        Err(format!("curve {} not enabled in slim WASM build", curve_id.as_str()))
    }

    #[cfg(feature = "full-curves")]
    match curve_id {
        CurveId::Secp112r1 => {
            let c = Secp112r1::params();
            let (x, y) = hash_to_curve_big_sswu(&c.p, &c.a, &c.b, 14, 30, &msg, dst)?;
            if x == c.gx && y == c.gy {
                return Err("derived secp112r1 point equals generator".to_string());
            }
            let xb = Secp112r1::encode_coord(&x);
            let yb = Secp112r1::encode_coord(&y);
            let (comp, uncomp) = encode_sec1(&xb, &yb);
            Ok(DerivedPublicKey {
                curve_id,
                round,
                derivation_version: H2C_DERIVATION_VERSION.to_string(),
                counter: 0,
                compressed_hex: hex::encode(&comp),
                uncompressed_hex: Some(hex::encode(&uncomp)),
                x_hex: hex::encode(&xb),
                y_hex: Some(hex::encode(&yb)),
                x25519_u_hex: None,
            })
        }
        CurveId::P160 => {
            let c = Secp160r1::params();
            let (x, y) = hash_to_curve_big_sswu(&c.p, &c.a, &c.b, 3, 36, &msg, dst)?;
            if x == c.gx && y == c.gy {
                return Err("derived P-160 point equals generator".to_string());
            }
            let xb = Secp160r1::encode_coord(&x);
            let yb = Secp160r1::encode_coord(&y);
            let (comp, uncomp) = encode_sec1(&xb, &yb);
            Ok(DerivedPublicKey {
                curve_id,
                round,
                derivation_version: H2C_DERIVATION_VERSION.to_string(),
                counter: 0,
                compressed_hex: hex::encode(&comp),
                uncompressed_hex: Some(hex::encode(&uncomp)),
                x_hex: hex::encode(&xb),
                y_hex: Some(hex::encode(&yb)),
                x25519_u_hex: None,
            })
        }
        CurveId::P192 => {
            let c = Secp192r1::params();
            let (x, y) = hash_to_curve_big_sswu(&c.p, &c.a, &c.b, -5, 40, &msg, dst)?;
            if x == c.gx && y == c.gy {
                return Err("derived P-192 point equals generator".to_string());
            }
            let xb = Secp192r1::encode_coord(&x);
            let yb = Secp192r1::encode_coord(&y);
            let (comp, uncomp) = encode_sec1(&xb, &yb);
            Ok(DerivedPublicKey {
                curve_id,
                round,
                derivation_version: H2C_DERIVATION_VERSION.to_string(),
                counter: 0,
                compressed_hex: hex::encode(&comp),
                uncompressed_hex: Some(hex::encode(&uncomp)),
                x_hex: hex::encode(&xb),
                y_hex: Some(hex::encode(&yb)),
                x25519_u_hex: None,
            })
        }
        CurveId::Secp256k1 => {
            use k256::elliptic_curve::group::prime::PrimeCurveAffine;
            use k256::elliptic_curve::hash2curve::{ExpandMsgXmd, GroupDigest};
            use k256::elliptic_curve::sec1::ToEncodedPoint;
            use k256::{AffinePoint, Secp256k1};
            use sha2::Sha256;
            let pt = Secp256k1::hash_from_bytes::<ExpandMsgXmd<Sha256>>(&[&msg], &[dst])
                .map_err(|e| format!("secp256k1 RFC 9380 h2c error: {:?}", e))?
                .to_affine();
            if bool::from(pt.is_identity()) || pt == AffinePoint::GENERATOR {
                return Err("derived secp256k1 point is identity or generator".to_string());
            }
            let comp = pt.to_encoded_point(true);
            let uncomp = pt.to_encoded_point(false);
            Ok(DerivedPublicKey {
                curve_id,
                round,
                derivation_version: H2C_DERIVATION_VERSION.to_string(),
                counter: 0,
                compressed_hex: hex::encode(comp.as_bytes()),
                uncompressed_hex: Some(hex::encode(uncomp.as_bytes())),
                x_hex: hex::encode(uncomp.x().unwrap()),
                y_hex: Some(hex::encode(uncomp.y().unwrap())),
                x25519_u_hex: None,
            })
        }
        CurveId::P256 => {
            use p256::elliptic_curve::hash2curve::{ExpandMsgXmd, GroupDigest};
            use p256::elliptic_curve::sec1::ToEncodedPoint;
            use p256::{AffinePoint, NistP256};
            use sha2::Sha256;
            let pt = NistP256::hash_from_bytes::<ExpandMsgXmd<Sha256>>(&[&msg], &[dst])
                .map_err(|e| format!("P-256 RFC 9380 h2c error: {:?}", e))?
                .to_affine();
            if bool::from(pt.is_identity()) || pt == AffinePoint::GENERATOR {
                return Err("derived P-256 point is identity or generator".to_string());
            }
            let comp = pt.to_encoded_point(true);
            let uncomp = pt.to_encoded_point(false);
            Ok(DerivedPublicKey {
                curve_id,
                round,
                derivation_version: H2C_DERIVATION_VERSION.to_string(),
                counter: 0,
                compressed_hex: hex::encode(comp.as_bytes()),
                uncompressed_hex: Some(hex::encode(uncomp.as_bytes())),
                x_hex: hex::encode(uncomp.x().unwrap()),
                y_hex: Some(hex::encode(uncomp.y().unwrap())),
                x25519_u_hex: None,
            })
        }
        CurveId::P384 => {
            use p384::elliptic_curve::hash2curve::{ExpandMsgXmd, GroupDigest};
            use p384::elliptic_curve::sec1::ToEncodedPoint;
            use p384::{AffinePoint, NistP384};
            use sha2::Sha384;
            let pt = NistP384::hash_from_bytes::<ExpandMsgXmd<Sha384>>(&[&msg], &[dst])
                .map_err(|e| format!("P-384 RFC 9380 h2c error: {:?}", e))?
                .to_affine();
            if bool::from(pt.is_identity()) || pt == AffinePoint::GENERATOR {
                return Err("derived P-384 point is identity or generator".to_string());
            }
            let comp = pt.to_encoded_point(true);
            let uncomp = pt.to_encoded_point(false);
            Ok(DerivedPublicKey {
                curve_id,
                round,
                derivation_version: H2C_DERIVATION_VERSION.to_string(),
                counter: 0,
                compressed_hex: hex::encode(comp.as_bytes()),
                uncompressed_hex: Some(hex::encode(uncomp.as_bytes())),
                x_hex: hex::encode(uncomp.x().unwrap()),
                y_hex: Some(hex::encode(uncomp.y().unwrap())),
                x25519_u_hex: None,
            })
        }
        CurveId::Ed25519 => {
            let q = hash_to_curve_edwards25519(&msg, dst)?;
            if q == EdwardsPoint::default() || q == ED25519_BASEPOINT_POINT {
                return Err("derived Ed25519 point is identity or generator".to_string());
            }
            let comp = q.compress().to_bytes();
            let x25519_u = q.to_montgomery().to_bytes();
            Ok(DerivedPublicKey {
                curve_id,
                round,
                derivation_version: H2C_DERIVATION_VERSION.to_string(),
                counter: 0,
                compressed_hex: hex::encode(comp),
                uncompressed_hex: None,
                x_hex: hex::encode(x25519_u),
                y_hex: Some(hex::encode(comp)),
                x25519_u_hex: Some(hex::encode(x25519_u)),
            })
        }
        _ => unreachable!(),
    }
}

#[cfg(all(test, feature = "full-curves"))]
mod tests {
    use super::*;
    use crate::curves::ALL_CURVES;

    #[test]
    fn test_derive_all_10_curves_rfc9380_for_live_beacon() {
        let rand: [u8; 32] = hex::decode(
            "d4d4d8ddd26e605073576945d3d7601fe0fd1030a640502b3d7f777345f6bfe1",
        )
        .unwrap()
        .try_into()
        .unwrap();
        for spec in ALL_CURVES {
            let pk = derive_public_key(spec.id, 34570612, &rand).unwrap();
            assert_eq!(pk.counter, 0);
            assert!(!pk.compressed_hex.is_empty());
            if spec.id == CurveId::Ed25519 {
                assert!(pk.x25519_u_hex.is_some());
                assert_eq!(pk.compressed_hex.len(), 64);
            }
        }
    }
}
