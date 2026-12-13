#[cfg(feature = "full-curves")]
use crate::big_weierstrass::{BigWeierstrassCurve, H2cMapKind};
use crate::curves::CurveId;
use crate::h2c::{
    hash_to_curve_small_sswu, hash_to_curve_small_svdw, rfc9380_dst, rfc9380_message,
    H2C_DERIVATION_VERSION,
};
#[cfg(feature = "full-curves")]
use crate::h2c::{
    hash_to_curve_big_sswu_sha512, hash_to_curve_big_sswu_with_cofactor, hash_to_curve_big_svdw,
    hash_to_curve_big_svdw_with_hash, hash_to_curve_bls12381_g1, hash_to_curve_edwards25519,
};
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
        let (x, y) = match curve_id {
            CurveId::Ecdlp36 => hash_to_curve_small_sswu(sc, -5, 21, &msg, dst)?,
            CurveId::Ecdlp52 => hash_to_curve_small_sswu(sc, -3, 23, &msg, dst)?,
            CurveId::Ecdlp64 => hash_to_curve_small_sswu(sc, 7, 24, &msg, dst)?,
            CurveId::Ss36 => hash_to_curve_small_svdw(sc, -1, 21, &msg, dst)?,
            CurveId::Ss52 => hash_to_curve_small_svdw(sc, -1, 23, &msg, dst)?,
            _ => unreachable!(),
        };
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
    if let Some(c) = BigWeierstrassCurve::for_curve(curve_id) {
        let (xb, yb, montgomery_u_hex) = match c.h2c_map {
            H2cMapKind::Sswu => {
                let (x, y) = hash_to_curve_big_sswu_with_cofactor(
                    &c.p,
                    &c.a,
                    &c.b,
                    &c.h,
                    c.z_signed,
                    c.h2c_l_bytes,
                    &msg,
                    dst,
                )?;
                if x == c.gx && y == c.gy {
                    return Err(format!("derived {} point equals generator", curve_id.as_str()));
                }
                let montgomery_u = if curve_id == CurveId::Curve125 {
                    let inv3 = BigWeierstrassCurve::inv_mod(&num_bigint::BigUint::from(3u32), &c.p)
                        .unwrap();
                    let shift = BigWeierstrassCurve::mul_mod(
                        &num_bigint::BigUint::from(163634u32),
                        &inv3,
                        &c.p,
                    );
                    let u_val = BigWeierstrassCurve::sub_mod(&x, &shift, &c.p);
                    Some(hex::encode(c.encode_coord(&u_val)))
                } else {
                    None
                };
                (c.encode_coord(&x), c.encode_coord(&y), montgomery_u)
            }
            H2cMapKind::SswuSha512 => {
                let (x, y) = hash_to_curve_big_sswu_sha512(
                    &c.p,
                    &c.a,
                    &c.b,
                    c.z_signed,
                    c.h2c_l_bytes,
                    &msg,
                    dst,
                )?;
                if x == c.gx && y == c.gy {
                    return Err(format!("derived {} point equals generator", curve_id.as_str()));
                }
                (c.encode_coord(&x), c.encode_coord(&y), None)
            }
            H2cMapKind::Svdw => {
                let (x, y) = hash_to_curve_big_svdw(&c, &msg, dst)?;
                if x == c.gx && y == c.gy {
                    return Err(format!("derived {} point equals generator", curve_id.as_str()));
                }
                (c.encode_coord(&x), c.encode_coord(&y), None)
            }
            H2cMapKind::SvdwSha512 => {
                let (x, y) = hash_to_curve_big_svdw_with_hash(&c, &msg, dst, true)?;
                if x == c.gx && y == c.gy {
                    return Err(format!("derived {} point equals generator", curve_id.as_str()));
                }
                (c.encode_coord(&x), c.encode_coord(&y), None)
            }
            H2cMapKind::Bls12381G1 => {
                let (x_arr, y_arr) = hash_to_curve_bls12381_g1(&msg, dst)?;
                let gx_b = c.encode_coord(&c.gx);
                let gy_b = c.encode_coord(&c.gy);
                if x_arr.as_slice() == gx_b.as_slice() && y_arr.as_slice() == gy_b.as_slice() {
                    return Err("derived bls12-381 point equals generator".to_string());
                }
                (x_arr.to_vec(), y_arr.to_vec(), None)
            }
        };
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
            x25519_u_hex: montgomery_u_hex,
        });
    }

    #[cfg(feature = "full-curves")]
    match curve_id {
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
        CurveId::FourQ => {
            let q = crate::fourq::hash_to_curve_fourq(&msg, dst)?;
            let comp = crate::fourq::encode_point(&q);
            let x_le = crate::fourq::encode_field_elem(&q.0);
            let y_le = crate::fourq::encode_field_elem(&q.1);
            Ok(DerivedPublicKey {
                curve_id,
                round,
                derivation_version: H2C_DERIVATION_VERSION.to_string(),
                counter: 0,
                compressed_hex: hex::encode(comp),
                uncompressed_hex: None,
                x_hex: hex::encode(x_le),
                y_hex: Some(hex::encode(y_le)),
                x25519_u_hex: None,
            })
        }
        CurveId::Ed448 => {
            let q = crate::ed448::hash_to_curve_edwards448(&msg, dst)?;
            if crate::ed448::is_identity(&q) || q == crate::ed448::basepoint() {
                return Err("derived Ed448 point is identity or generator".to_string());
            }
            if !crate::ed448::is_prime_order_point(&q) {
                return Err("derived Ed448 point failed prime-order subgroup check".to_string());
            }
            let comp = crate::ed448::encode_point(&q);
            let x448_u = crate::ed448::to_x448_u_bytes(&q);
            Ok(DerivedPublicKey {
                curve_id,
                round,
                derivation_version: H2C_DERIVATION_VERSION.to_string(),
                counter: 0,
                compressed_hex: hex::encode(comp),
                uncompressed_hex: None,
                x_hex: hex::encode(x448_u),
                y_hex: Some(hex::encode(comp)),
                x25519_u_hex: Some(hex::encode(x448_u)),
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
    fn test_derive_all_42_curves_rfc9380_for_live_beacon() {
        assert_eq!(ALL_CURVES.len(), 42);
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
            if spec.id == CurveId::Eccp109 {
                assert_eq!(pk.compressed_hex, "0312d4638aa5856cd25c9797775a7f");
                assert_eq!(
                    pk.uncompressed_hex.as_deref(),
                    Some("0412d4638aa5856cd25c9797775a7f09232bc5a19002d10dfd59b30407")
                );
            }
            if spec.id == CurveId::Ss68 {
                assert_eq!(pk.compressed_hex, "0309140acf68445d873b");
                assert_eq!(
                    pk.uncompressed_hex.as_deref(),
                    Some("0409140acf68445d873b0c7e3b98ed09f2a931")
                );
            }
            if spec.id == CurveId::Ss192 {
                assert_eq!(pk.compressed_hex, "034f094fca8fdd1ffb6aef47fe8088123b694b319134d05a03");
            }
            if spec.id == CurveId::Ss224 {
                assert_eq!(
                    pk.compressed_hex,
                    "0308e3d8137179fe2dff360d771d67978f60acabbc38a820c208fcc921"
                );
                assert_eq!(
                    pk.uncompressed_hex.as_deref(),
                    Some("0408e3d8137179fe2dff360d771d67978f60acabbc38a820c208fcc9219d5edaee905c7240e957fed457c0ea656014dcd44a8c5e6cd98ef95d")
                );
                let live_rand: [u8; 32] = hex::decode(
                    "22a6bc33d2b276fc2566e0d3d94527e1a7e9440838b4a6fbb4b38a0a840f9973",
                )
                .unwrap()
                .try_into()
                .unwrap();
                let live_pk = derive_public_key(CurveId::Ss224, 34772212, &live_rand).unwrap();
                assert_eq!(
                    live_pk.compressed_hex,
                    "0221520672c6c2d6a09edf04157c57ce17a4cb70dbaa8dea23b983e409"
                );
                assert_eq!(
                    live_pk.uncompressed_hex.as_deref(),
                    Some("0421520672c6c2d6a09edf04157c57ce17a4cb70dbaa8dea23b983e409a96f3831d4b4af6695c59b596cd3daf5b93f32ca92e88efab473e624")
                );
            }
            if spec.id == CurveId::Bn96 {
                assert_eq!(pk.compressed_hex, "0213013b232aece08df8a8adbd");
                assert_eq!(
                    pk.uncompressed_hex.as_deref(),
                    Some("0413013b232aece08df8a8adbd3bd8394da24db15b4c1dbd26")
                );
            }
            if spec.id == CurveId::Ss256 {
                assert_eq!(pk.compressed_hex, "03aa236f1560b9f1bea96f33d103c27c11663928d3cc5be81936f62380a8a05b83");
            }
            if spec.id == CurveId::Mnt4126 {
                assert_eq!(pk.compressed_hex, "021ebd4666ffc34cfdbdf7ceb564dd786a");
            }
            if spec.id == CurveId::Ss320 {
                assert_eq!(
                    pk.compressed_hex,
                    "0203b9dd3c801746103febb32be4547ae69c8575635a3bf284209588ce958d863e82d8611fe7e35eae"
                );
            }
            if spec.id == CurveId::Ss384 {
                assert_eq!(
                    pk.compressed_hex,
                    "030ac35d4bccbeef6e4605a623f177a9cb33953fd62514a0f46e8837b5e0a8c9865831f7e335bc6ee24539ef2c4d4518fc"
                );
            }
            if spec.id == CurveId::BrainpoolP256r1 {
                assert_eq!(
                    pk.compressed_hex,
                    "023b17b2874185c16bc0a409eea1a6b6d4407ae76a9b27a0e3a1a72c641b56c51f"
                );
            }
            if spec.id == CurveId::Cp3240 {
                assert_eq!(
                    pk.compressed_hex,
                    "038e327df05cfdfc78ced58a9d7e5a0fe7b62989f60536cf9c432d81fd6d2f"
                );
            }
            if spec.id == CurveId::Mnt6159 {
                assert_eq!(
                    pk.compressed_hex,
                    "02099bf362fb20670513845759beca192b15018df6"
                );
            }
            if spec.id == CurveId::Mnt4298 {
                assert_eq!(
                    pk.compressed_hex,
                    "02009ac413b42b479c2992f7cca0c46e321ceb15090bcbcfcf51fbe432ea3be631c4040d9d79c1"
                );
            }
            if spec.id == CurveId::Bls12256 {
                assert_eq!(
                    pk.compressed_hex,
                    "0345c8df46a4ab5de0961337e72c0e2b687ef14601ea4cefb558f13226eb0a0b12"
                );
            }
            if spec.id == CurveId::Mnt6124 {
                assert_eq!(
                    pk.compressed_hex,
                    "0204fc2028db8af22ed8515fba6a2a8c14"
                );
                assert_eq!(
                    pk.uncompressed_hex.as_deref(),
                    Some("0404fc2028db8af22ed8515fba6a2a8c1409f6f747f7caf0703d303b7941bf5f46")
                );
            }
            if spec.id == CurveId::Bls12184 {
                assert_eq!(
                    pk.compressed_hex,
                    "0271186b293e7fd5a1e4f233d4d3b8cf6e315b532091b104"
                );
                assert_eq!(
                    pk.uncompressed_hex.as_deref(),
                    Some("0471186b293e7fd5a1e4f233d4d3b8cf6e315b532091b10493d5e7e8dd9fcdd3814b8845cc5b7d04abf52b5123e96c")
                );
            }
            if spec.id == CurveId::Bls24509 {
                assert_eq!(
                    pk.compressed_hex,
                    "0212f0ae95b5e971b7ecf20419fb03b55eedc3624f885e1c1b727bebd98ab60d516deafb794e7def5e9893601da82724c2016e0333751a2c8394418b4437ca2433"
                );
                assert_eq!(
                    pk.uncompressed_hex.as_deref(),
                    Some("0412f0ae95b5e971b7ecf20419fb03b55eedc3624f885e1c1b727bebd98ab60d516deafb794e7def5e9893601da82724c2016e0333751a2c8394418b4437ca24331657718aa5549bd9a61d13162aa1077686ea1a2421d07fd151856752e4156d26cf21354630acd8f8c15f3ee318c5a5fc6d0c2ee9a8942cc65d1c369f74138cb4")
                );
            }
            if spec.id == CurveId::Ss512 {
                assert_eq!(
                    pk.compressed_hex,
                    "038cc72b163d5cafb965a4a43865282206141a4664285d21aa1f477a3bbf734fd9ab786092dcf8c0c5777ff5dc429c6fe7e1b6192427c746c77203db9206ff618e"
                );
                assert_eq!(
                    pk.uncompressed_hex.as_deref(),
                    Some("048cc72b163d5cafb965a4a43865282206141a4664285d21aa1f477a3bbf734fd9ab786092dcf8c0c5777ff5dc429c6fe7e1b6192427c746c77203db9206ff618e0824e9f12256c41057431081f7ce4e6909d363f77fdc1992b1c49fa2c9c1786d848e404838ba6610611197e6d6a5b0392cf2ad8d15a2eeea3814c84834bbb9a9")
                );
            }
        }
    }
}
