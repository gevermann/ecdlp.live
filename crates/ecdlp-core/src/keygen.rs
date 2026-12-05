use crate::curves::CurveId;
use crate::p160::Secp160r1;
use crate::p192::Secp192r1;
use crate::secp112::Secp112r1;
use crate::small_curve::{add_mod, get_small_curve, mul_mod};
use curve25519_dalek::constants::ED25519_BASEPOINT_POINT;
use curve25519_dalek::edwards::CompressedEdwardsY;
use num_bigint::BigUint;
use num_traits::Zero;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha512};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DerivedPublicKey {
    pub curve_id: CurveId,
    pub round: u64,
    pub counter: u32,
    pub compressed_hex: String,
    pub uncompressed_hex: Option<String>,
    pub x_hex: String,
    pub y_hex: Option<String>,
    pub x25519_u_hex: Option<String>,
}

fn sha512_candidate(curve_id: CurveId, round: u64, randomness: &[u8; 32], counter: u32) -> [u8; 64] {
    let mut h = Sha512::new();
    h.update(b"ecdlp.live:v1:keygen:");
    h.update(curve_id.as_str().as_bytes());
    h.update(b":");
    h.update(round.to_string().as_bytes());
    h.update(b":");
    h.update(randomness);
    h.update(b":");
    h.update(counter.to_be_bytes());
    h.finalize().into()
}

/// Deterministic Nothing-Up-My-Sleeve (NUMS) public key derivation.
/// No private scalar is ever generated or known.
pub fn derive_public_key(
    curve_id: CurveId,
    round: u64,
    randomness: &[u8; 32],
) -> Result<DerivedPublicKey, String> {
    if let Some(sc) = get_small_curve(curve_id) {
        let mask: u64 = if sc.bits == 64 {
            u64::MAX
        } else {
            (1u64 << sc.bits) - 1
        };
        for counter in 0u32..10_000 {
            let digest = sha512_candidate(curve_id, round, randomness, counter);
            let mut buf = [0u8; 8];
            buf[(8 - sc.coord_bytes)..].copy_from_slice(&digest[..sc.coord_bytes]);
            let x = u64::from_be_bytes(buf) & mask;
            if x >= sc.p {
                continue;
            }
            let x2 = mul_mod(x, x, sc.p);
            let x3 = mul_mod(x2, x, sc.p);
            let ax = mul_mod(sc.a, x, sc.p);
            let rhs = add_mod(add_mod(x3, ax, sc.p), sc.b, sc.p);
            let Some(mut y) = sc.sqrt_mod_p(rhs) else {
                continue;
            };
            if y == 0 {
                continue;
            }
            if y & 1 == 1 {
                y = sc.p - y;
            }
            if x == sc.gx && y == sc.gy {
                continue;
            }
            let xb = sc.encode_coord(x);
            let yb = sc.encode_coord(y);
            let mut comp = Vec::with_capacity(1 + sc.coord_bytes);
            comp.push(0x02);
            comp.extend_from_slice(&xb);
            let mut uncomp = Vec::with_capacity(1 + 2 * sc.coord_bytes);
            uncomp.push(0x04);
            uncomp.extend_from_slice(&xb);
            uncomp.extend_from_slice(&yb);
            return Ok(DerivedPublicKey {
                curve_id,
                round,
                counter,
                compressed_hex: hex::encode(&comp),
                uncompressed_hex: Some(hex::encode(&uncomp)),
                x_hex: hex::encode(&xb),
                y_hex: Some(hex::encode(&yb)),
                x25519_u_hex: None,
            });
        }
        return Err("failed to derive small-curve public key".to_string());
    }

    match curve_id {
        CurveId::Secp112r1 => {
            let c = Secp112r1::params();
            for counter in 0u32..10_000 {
                let digest = sha512_candidate(curve_id, round, randomness, counter);
                let x = BigUint::from_bytes_be(&digest[..14]);
                if x >= c.p {
                    continue;
                }
                let x2 = Secp112r1::mul_mod(&x, &x, &c.p);
                let x3 = Secp112r1::mul_mod(&x2, &x, &c.p);
                let ax = Secp112r1::mul_mod(&c.a, &x, &c.p);
                let rhs = Secp112r1::add_mod(&Secp112r1::add_mod(&x3, &ax, &c.p), &c.b, &c.p);
                let Some(mut y) = c.sqrt_mod_p(&rhs) else {
                    continue;
                };
                if y.is_zero() {
                    continue;
                }
                if y.bit(0) {
                    y = &c.p - y;
                }
                if x == c.gx && y == c.gy {
                    continue;
                }
                let xb = Secp112r1::encode_coord(&x);
                let yb = Secp112r1::encode_coord(&y);
                let mut comp = Vec::with_capacity(15);
                comp.push(0x02);
                comp.extend_from_slice(&xb);
                let mut uncomp = Vec::with_capacity(29);
                uncomp.push(0x04);
                uncomp.extend_from_slice(&xb);
                uncomp.extend_from_slice(&yb);
                return Ok(DerivedPublicKey {
                    curve_id,
                    round,
                    counter,
                    compressed_hex: hex::encode(&comp),
                    uncompressed_hex: Some(hex::encode(&uncomp)),
                    x_hex: hex::encode(&xb),
                    y_hex: Some(hex::encode(&yb)),
                    x25519_u_hex: None,
                });
            }
            Err("failed to derive secp112r1 public key".to_string())
        }
        CurveId::P160 => {
            let c = Secp160r1::params();
            for counter in 0u32..10_000 {
                let digest = sha512_candidate(curve_id, round, randomness, counter);
                let x = BigUint::from_bytes_be(&digest[..20]);
                if x >= c.p {
                    continue;
                }
                let x2 = Secp160r1::mul_mod(&x, &x, &c.p);
                let x3 = Secp160r1::mul_mod(&x2, &x, &c.p);
                let ax = Secp160r1::mul_mod(&c.a, &x, &c.p);
                let rhs = Secp160r1::add_mod(&Secp160r1::add_mod(&x3, &ax, &c.p), &c.b, &c.p);
                let Some(mut y) = c.sqrt_mod_p(&rhs) else {
                    continue;
                };
                if y.is_zero() {
                    continue;
                }
                if y.bit(0) {
                    y = &c.p - y;
                }
                if x == c.gx && y == c.gy {
                    continue;
                }
                let xb = Secp160r1::encode_coord(&x);
                let yb = Secp160r1::encode_coord(&y);
                let mut comp = Vec::with_capacity(21);
                comp.push(0x02);
                comp.extend_from_slice(&xb);
                let mut uncomp = Vec::with_capacity(41);
                uncomp.push(0x04);
                uncomp.extend_from_slice(&xb);
                uncomp.extend_from_slice(&yb);
                return Ok(DerivedPublicKey {
                    curve_id,
                    round,
                    counter,
                    compressed_hex: hex::encode(&comp),
                    uncompressed_hex: Some(hex::encode(&uncomp)),
                    x_hex: hex::encode(&xb),
                    y_hex: Some(hex::encode(&yb)),
                    x25519_u_hex: None,
                });
            }
            Err("failed to derive P-160 public key".to_string())
        }
        CurveId::P192 => {
            let c = Secp192r1::params();
            for counter in 0u32..10_000 {
                let digest = sha512_candidate(curve_id, round, randomness, counter);
                let x = BigUint::from_bytes_be(&digest[..24]);
                if x >= c.p {
                    continue;
                }
                let x2 = Secp192r1::mul_mod(&x, &x, &c.p);
                let x3 = Secp192r1::mul_mod(&x2, &x, &c.p);
                let ax = Secp192r1::mul_mod(&c.a, &x, &c.p);
                let rhs = Secp192r1::add_mod(&Secp192r1::add_mod(&x3, &ax, &c.p), &c.b, &c.p);
                let Some(mut y) = c.sqrt_mod_p(&rhs) else {
                    continue;
                };
                if y.is_zero() {
                    continue;
                }
                if y.bit(0) {
                    y = &c.p - y;
                }
                if x == c.gx && y == c.gy {
                    continue;
                }
                let xb = Secp192r1::encode_coord(&x);
                let yb = Secp192r1::encode_coord(&y);
                let mut comp = Vec::with_capacity(25);
                comp.push(0x02);
                comp.extend_from_slice(&xb);
                let mut uncomp = Vec::with_capacity(49);
                uncomp.push(0x04);
                uncomp.extend_from_slice(&xb);
                uncomp.extend_from_slice(&yb);
                return Ok(DerivedPublicKey {
                    curve_id,
                    round,
                    counter,
                    compressed_hex: hex::encode(&comp),
                    uncompressed_hex: Some(hex::encode(&uncomp)),
                    x_hex: hex::encode(&xb),
                    y_hex: Some(hex::encode(&yb)),
                    x25519_u_hex: None,
                });
            }
            Err("failed to derive P-192 public key".to_string())
        }
        CurveId::Secp256k1 => {
            use k256::elliptic_curve::sec1::{FromEncodedPoint, ToEncodedPoint};
            use k256::{AffinePoint, EncodedPoint};
            let gen = AffinePoint::GENERATOR;
            for counter in 0u32..10_000 {
                let digest = sha512_candidate(curve_id, round, randomness, counter);
                let mut comp_bytes = [0u8; 33];
                comp_bytes[0] = 0x02;
                comp_bytes[1..].copy_from_slice(&digest[..32]);
                let Ok(ep) = EncodedPoint::from_bytes(&comp_bytes) else {
                    continue;
                };
                let pt_opt = AffinePoint::from_encoded_point(&ep);
                if pt_opt.is_none().into() {
                    continue;
                }
                let pt = pt_opt.unwrap();
                if pt == gen {
                    continue;
                }
                let uncomp = pt.to_encoded_point(false);
                let comp = pt.to_encoded_point(true);
                return Ok(DerivedPublicKey {
                    curve_id,
                    round,
                    counter,
                    compressed_hex: hex::encode(comp.as_bytes()),
                    uncompressed_hex: Some(hex::encode(uncomp.as_bytes())),
                    x_hex: hex::encode(uncomp.x().unwrap()),
                    y_hex: Some(hex::encode(uncomp.y().unwrap())),
                    x25519_u_hex: None,
                });
            }
            Err("failed to derive secp256k1 public key".to_string())
        }
        CurveId::P256 => {
            use p256::elliptic_curve::sec1::{FromEncodedPoint, ToEncodedPoint};
            use p256::{AffinePoint, EncodedPoint};
            let gen = AffinePoint::GENERATOR;
            for counter in 0u32..10_000 {
                let digest = sha512_candidate(curve_id, round, randomness, counter);
                let mut comp_bytes = [0u8; 33];
                comp_bytes[0] = 0x02;
                comp_bytes[1..].copy_from_slice(&digest[..32]);
                let Ok(ep) = EncodedPoint::from_bytes(&comp_bytes) else {
                    continue;
                };
                let pt_opt = AffinePoint::from_encoded_point(&ep);
                if pt_opt.is_none().into() {
                    continue;
                }
                let pt = pt_opt.unwrap();
                if pt == gen {
                    continue;
                }
                let uncomp = pt.to_encoded_point(false);
                let comp = pt.to_encoded_point(true);
                return Ok(DerivedPublicKey {
                    curve_id,
                    round,
                    counter,
                    compressed_hex: hex::encode(comp.as_bytes()),
                    uncompressed_hex: Some(hex::encode(uncomp.as_bytes())),
                    x_hex: hex::encode(uncomp.x().unwrap()),
                    y_hex: Some(hex::encode(uncomp.y().unwrap())),
                    x25519_u_hex: None,
                });
            }
            Err("failed to derive P-256 public key".to_string())
        }
        CurveId::P384 => {
            use p384::elliptic_curve::sec1::{FromEncodedPoint, ToEncodedPoint};
            use p384::{AffinePoint, EncodedPoint};
            let gen = AffinePoint::GENERATOR;
            for counter in 0u32..10_000 {
                let digest = sha512_candidate(curve_id, round, randomness, counter);
                let mut comp_bytes = [0u8; 49];
                comp_bytes[0] = 0x02;
                comp_bytes[1..].copy_from_slice(&digest[..48]);
                let Ok(ep) = EncodedPoint::from_bytes(&comp_bytes) else {
                    continue;
                };
                let pt_opt = AffinePoint::from_encoded_point(&ep);
                if pt_opt.is_none().into() {
                    continue;
                }
                let pt = pt_opt.unwrap();
                if pt == gen {
                    continue;
                }
                let uncomp = pt.to_encoded_point(false);
                let comp = pt.to_encoded_point(true);
                return Ok(DerivedPublicKey {
                    curve_id,
                    round,
                    counter,
                    compressed_hex: hex::encode(comp.as_bytes()),
                    uncompressed_hex: Some(hex::encode(uncomp.as_bytes())),
                    x_hex: hex::encode(uncomp.x().unwrap()),
                    y_hex: Some(hex::encode(uncomp.y().unwrap())),
                    x25519_u_hex: None,
                });
            }
            Err("failed to derive P-384 public key".to_string())
        }
        CurveId::Ed25519 => {
            for counter in 0u32..10_000 {
                let digest = sha512_candidate(curve_id, round, randomness, counter);
                let mut y_bytes = [0u8; 32];
                y_bytes.copy_from_slice(&digest[..32]);
                y_bytes[31] &= 0x7F; // canonical positive x sign bit
                let Some(pt) = CompressedEdwardsY(y_bytes).decompress() else {
                    continue;
                };
                let q = pt.mul_by_cofactor();
                if q == curve25519_dalek::edwards::EdwardsPoint::default()
                    || q == ED25519_BASEPOINT_POINT
                {
                    continue;
                }
                let comp = q.compress().to_bytes();
                let x25519_u = q.to_montgomery().to_bytes();
                return Ok(DerivedPublicKey {
                    curve_id,
                    round,
                    counter,
                    compressed_hex: hex::encode(comp),
                    uncompressed_hex: None,
                    x_hex: hex::encode(x25519_u),
                    y_hex: Some(hex::encode(comp)),
                    x25519_u_hex: Some(hex::encode(x25519_u)),
                });
            }
            Err("failed to derive Ed25519 public key".to_string())
        }
        _ => unreachable!(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::curves::ALL_CURVES;

    #[test]
    fn test_derive_all_8_curves_for_live_beacon() {
        let rand: [u8; 32] = hex::decode(
            "19eea97251b48b310fa7895c4940c17507d52c0b3a5a03f99a0627fe9a10de1e",
        )
        .unwrap()
        .try_into()
        .unwrap();
        for spec in ALL_CURVES {
            let pk = derive_public_key(spec.id, 34541812, &rand).unwrap();
            assert!(!pk.compressed_hex.is_empty());
            if spec.id == CurveId::Ed25519 {
                assert!(pk.x25519_u_hex.is_some());
                assert_eq!(pk.compressed_hex.len(), 64);
            }
        }
    }
}
