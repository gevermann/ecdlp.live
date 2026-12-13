use curve25519_dalek::constants::ED25519_BASEPOINT_POINT;
use curve25519_dalek::scalar::Scalar as EdScalar;
use ecdlp_core::big_weierstrass::{BigPoint, BigWeierstrassCurve};
use ecdlp_core::curves::{canonical_message, CurveId};
use ecdlp_core::small_curve::{get_small_curve, SmallPoint};
use ecdlp_core::verify::sign_with_scalar;
use num_bigint::BigUint;
use serde::Serialize;

#[derive(Serialize)]
struct CurveTestVector {
    curve_id: String,
    round: u64,
    handle: String,
    message: String,
    scalar_hex: String,
    public_key_compressed_hex: String,
    public_key_uncompressed_hex: Option<String>,
    wrong_public_key_compressed_hex: String,
    signature_hex: String,
    malleated_signature_hex: String,
}

fn sec1_from_xy(xb: &[u8], yb: &[u8]) -> (String, String) {
    let prefix = if (yb[yb.len() - 1] & 1) == 1 { 0x03u8 } else { 0x02u8 };
    let mut comp = Vec::with_capacity(1 + xb.len());
    comp.push(prefix);
    comp.extend_from_slice(xb);
    let mut uncomp = Vec::with_capacity(1 + xb.len() + yb.len());
    uncomp.push(0x04u8);
    uncomp.extend_from_slice(xb);
    uncomp.extend_from_slice(yb);
    (hex::encode(comp), hex::encode(uncomp))
}

fn malleate_ecdsa_high_s(sig_hex: &str, scalar_bytes: usize, n_hex: &str) -> String {
    let raw = hex::decode(sig_hex).unwrap();
    let r_hex = hex::encode(&raw[..scalar_bytes]);
    let s = BigUint::from_bytes_be(&raw[scalar_bytes..]);
    let n = BigUint::parse_bytes(n_hex.as_bytes(), 16).unwrap();
    let high_s = n - s;
    let high_s_raw = high_s.to_bytes_be();
    let mut padded = vec![0u8; scalar_bytes];
    let start = scalar_bytes - high_s_raw.len();
    padded[start..].copy_from_slice(&high_s_raw);
    format!("{}{}", r_hex, hex::encode(padded))
}

fn main() {
    let round = 34570612u64; // 2026-12-06 UTC drand quicknet anchor
    let handle = "sig_test";
    let mut vectors: Vec<CurveTestVector> = Vec::new();

    // 1..5: ecdlp-36, ecdlp-52, ecdlp-64, ss-36, ss-52
    let small_cases: &[(CurveId, u64)] = &[
        (CurveId::Ecdlp36, 0x0000_000a_1b2c_3d4eu64),
        (CurveId::Ecdlp52, 0x0009_8765_4321_fedcu64),
        (CurveId::Ecdlp64, 0xcafe_babe_dead_beefu64),
        (CurveId::Ss36, 0x0000_0007_1357_9bdfu64),
        (CurveId::Ss52, 0x0006_5432_10fe_dcabu64),
    ];
    for &(cid, d) in small_cases {
        let sc = get_small_curve(cid).unwrap();
        let SmallPoint::Affine(qx, qy) = sc.scalar_mul(sc.generator(), d) else {
            panic!("small point at infinity");
        };
        let SmallPoint::Affine(wx, wy) = sc.scalar_mul(sc.generator(), d + 1) else {
            panic!("wrong point at infinity");
        };
        let (comp, uncomp) = sec1_from_xy(&sc.encode_coord(qx), &sc.encode_coord(qy));
        let (wrong_comp, _) = sec1_from_xy(&sc.encode_coord(wx), &sc.encode_coord(wy));
        let d_hex = hex::encode(sc.encode_coord(d));
        let sig_hex = sign_with_scalar(cid, round, handle, &d_hex).unwrap();
        let mal_hex = malleate_ecdsa_high_s(&sig_hex, sc.coord_bytes, &format!("{:x}", sc.n));
        vectors.push(CurveTestVector {
            curve_id: cid.as_str().to_string(),
            round,
            handle: handle.to_string(),
            message: canonical_message(cid, round, handle),
            scalar_hex: d_hex,
            public_key_compressed_hex: comp,
            public_key_uncompressed_hex: Some(uncomp),
            wrong_public_key_compressed_hex: wrong_comp,
            signature_hex: sig_hex,
            malleated_signature_hex: mal_hex,
        });
    }

    // 6..14: ecdlp-80, ecdlp-96, secp112r1, p160, p192, ss-128, bn-128, bn254, bls12-381
    let big_cases: &[(CurveId, &str)] = &[
        (CurveId::Ecdlp80, "1a2b3c4d5e6f708192a3"),
        (CurveId::Ecdlp96, "0123456789abcdef01234567"),
        (CurveId::Eccp109, "0d1e2f3a4b5c6d7e8f90a1b2c3d4"),
        (CurveId::Secp112r1, "7a1b2c3d4e5f60718293a4b5c6d7"),
        (CurveId::Curve125, "05123456789abcdef0123456789abcde"),
        (CurveId::Eccp131, "02a1b2c3d4e5f60718293a4b5c6d7e8f90"),
        (CurveId::Secp144k1, "33445566778899aabbccddeeff0011223344"),
        (CurveId::P160, "00a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4"),
        (CurveId::P192, "5566778899aabbccddeeff00112233445566778899aabbcc"),
        (
            CurveId::BrainpoolP256r1,
            "66778899aabbccddeeff00112233445566778899aabbccddeeff001122334455",
        ),
        (
            CurveId::P521,
            "00aabbccddeeff00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff00112233445566778899aa",
        ),
        (CurveId::Ss68, "0123456789abcde1"),
        (CurveId::Ss128, "123456789abcdef0123456789abcdef1"),
        (CurveId::Ss192, "13579bdf2468ace013579bdf2468ace013579bdf2468ace1"),
        (CurveId::Ss224, "1a2b3c4d5e6f70811a2b3c4d5e6f70811a2b3c4d5e6f70811a2b3c41"),
        (CurveId::Bn96, "2468ace013579bdf2468ace1"),
        (CurveId::Ss256, "2468ace013579bdf2468ace013579bdf2468ace013579bdf2468ace013579bd1"),
        (CurveId::Mnt4126, "112233445566778899aabbccddeeff01"),
        (CurveId::Mnt6124, "0123456789abcdef0123456789abcd01"),
        (
            CurveId::Ss320,
            "112233445566778899aabbccddeeff00112233445566778899aabbccddeeff001122334455667781",
        ),
        (CurveId::Cp3240, "112233445566778899aabbccddeef1"),
        (
            CurveId::Mnt6159,
            "112233445566778899aabbccddeeff0011223341",
        ),
        (
            CurveId::Ss384,
            "123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef1",
        ),
        (CurveId::Bls12184, "0123456789abcdef0123456789abcde1"),
        (CurveId::Bn128, "2468ace013579bdf2468ace013579bdf"),
        (
            CurveId::Ss512,
            "112233445566778899aabbccddeeff00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff01",
        ),
        (
            CurveId::Mnt4298,
            "0112233445566778899aabbccddeeff00112233445566778899aabbccddeeff0011223344551",
        ),
        (
            CurveId::Bls12256,
            "0123456789abcdef0123456789abcdef0123456789ab",
        ),
        (CurveId::Bn254, "102030405060708090a0b0c0d0e0f001102030405060708090a0b0c0d0e0f001"),
        (CurveId::Bls12381, "2030405060708090a0b0c0d0e0f001122030405060708090a0b0c0d0e0f00112"),
        (
            CurveId::Bls24509,
            "00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff00112233",
        ),
    ];
    for &(cid, d_hex) in big_cases {
        let c = BigWeierstrassCurve::for_curve(cid).unwrap();
        let d = BigUint::parse_bytes(d_hex.as_bytes(), 16).unwrap();
        let BigPoint::Affine(qx, qy) = c.scalar_mul(&c.generator(), &d) else {
            panic!("{} inf", cid.as_str());
        };
        let BigPoint::Affine(wx, wy) = c.scalar_mul(&c.generator(), &(&d + 1u32)) else {
            panic!("{} wrong inf", cid.as_str());
        };
        let (comp, uncomp) = sec1_from_xy(&c.encode_coord(&qx), &c.encode_coord(&qy));
        let (wrong_comp, _) = sec1_from_xy(&c.encode_coord(&wx), &c.encode_coord(&wy));
        let sig_hex = sign_with_scalar(cid, round, handle, d_hex).unwrap();
        let mal_hex = malleate_ecdsa_high_s(&sig_hex, c.scalar_bytes, &c.n.to_str_radix(16));
        vectors.push(CurveTestVector {
            curve_id: cid.as_str().to_string(),
            round,
            handle: handle.to_string(),
            message: canonical_message(cid, round, handle),
            scalar_hex: d_hex.to_string(),
            public_key_compressed_hex: comp,
            public_key_uncompressed_hex: Some(uncomp),
            wrong_public_key_compressed_hex: wrong_comp,
            signature_hex: sig_hex,
            malleated_signature_hex: mal_hex,
        });
    }

    // 9: ed25519 (strict RFC 8032 prime-order subgroup scalar)
    {
        let d_hex = "0c1d2e3f4a5b6c7d8e9f0123456789abcdef0123456789abcdef0123456789ab";
        let mut be: [u8; 32] = hex::decode(d_hex).unwrap().try_into().unwrap();
        be.reverse();
        let a = EdScalar::from_bytes_mod_order(be);
        let q_bytes = (a * ED25519_BASEPOINT_POINT).compress().to_bytes();
        let w_bytes = ((a + EdScalar::ONE) * ED25519_BASEPOINT_POINT).compress().to_bytes();
        let sig_hex = sign_with_scalar(CurveId::Ed25519, round, handle, d_hex).unwrap();
        // Malleated S >= L (set top byte to 0xff)
        let mut mal_raw = hex::decode(&sig_hex).unwrap();
        mal_raw[63] = 0xff;
        vectors.push(CurveTestVector {
            curve_id: "ed25519".to_string(),
            round,
            handle: handle.to_string(),
            message: canonical_message(CurveId::Ed25519, round, handle),
            scalar_hex: d_hex.to_string(),
            public_key_compressed_hex: hex::encode(q_bytes),
            public_key_uncompressed_hex: None,
            wrong_public_key_compressed_hex: hex::encode(w_bytes),
            signature_hex: sig_hex,
            malleated_signature_hex: hex::encode(mal_raw),
        });
    }

    // ed448 (strict RFC 8032 prime-order subgroup scalar)
    {
        let d_hex = "0a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f6071";
        let a = BigUint::parse_bytes(d_hex.as_bytes(), 16).unwrap() % ecdlp_core::ed448::order_l();
        let p448 = ecdlp_core::ed448::field_p();
        let d448 = &p448 - BigUint::from(39081u32);
        let b448 = ecdlp_core::ed448::basepoint();
        let q_pt = ecdlp_core::ed448::ed448_scalar_mul(&b448, &a, &p448, &d448);
        let w_pt = ecdlp_core::ed448::ed448_scalar_mul(&b448, &(&a + 1u32), &p448, &d448);
        let q_bytes = ecdlp_core::ed448::encode_point(&q_pt);
        let w_bytes = ecdlp_core::ed448::encode_point(&w_pt);
        let sig_hex = sign_with_scalar(CurveId::Ed448, round, handle, d_hex).unwrap();
        let mut mal_raw = hex::decode(&sig_hex).unwrap();
        mal_raw[113] = 0xff;
        vectors.push(CurveTestVector {
            curve_id: "ed448".to_string(),
            round,
            handle: handle.to_string(),
            message: canonical_message(CurveId::Ed448, round, handle),
            scalar_hex: d_hex.to_string(),
            public_key_compressed_hex: hex::encode(q_bytes),
            public_key_uncompressed_hex: None,
            wrong_public_key_compressed_hex: hex::encode(w_bytes),
            signature_hex: sig_hex,
            malleated_signature_hex: hex::encode(mal_raw),
        });
    }

    // 10: secp256k1
    {
        use k256::ecdsa::SigningKey;
        let d_hex = "11223344556677889900aabbccddeeff11223344556677889900aabbccddeeff";
        let w_hex = "11223344556677889900aabbccddeeff11223344556677889900aabbccddef00";
        let sk = SigningKey::from_slice(&hex::decode(d_hex).unwrap()).unwrap();
        let wk = SigningKey::from_slice(&hex::decode(w_hex).unwrap()).unwrap();
        let comp = hex::encode(sk.verifying_key().to_encoded_point(true).as_bytes());
        let uncomp = hex::encode(sk.verifying_key().to_encoded_point(false).as_bytes());
        let wrong_comp = hex::encode(wk.verifying_key().to_encoded_point(true).as_bytes());
        let sig_hex = sign_with_scalar(CurveId::Secp256k1, round, handle, d_hex).unwrap();
        let mal_hex = malleate_ecdsa_high_s(
            &sig_hex,
            32,
            "fffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141",
        );
        vectors.push(CurveTestVector {
            curve_id: "secp256k1".to_string(),
            round,
            handle: handle.to_string(),
            message: canonical_message(CurveId::Secp256k1, round, handle),
            scalar_hex: d_hex.to_string(),
            public_key_compressed_hex: comp,
            public_key_uncompressed_hex: Some(uncomp),
            wrong_public_key_compressed_hex: wrong_comp,
            signature_hex: sig_hex,
            malleated_signature_hex: mal_hex,
        });
    }

    // 11: p256
    {
        use p256::ecdsa::SigningKey;
        let d_hex = "223344556677889900aabbccddeeff11223344556677889900aabbccddeeff11";
        let w_hex = "223344556677889900aabbccddeeff11223344556677889900aabbccddeeff12";
        let sk = SigningKey::from_slice(&hex::decode(d_hex).unwrap()).unwrap();
        let wk = SigningKey::from_slice(&hex::decode(w_hex).unwrap()).unwrap();
        let comp = hex::encode(sk.verifying_key().to_encoded_point(true).as_bytes());
        let uncomp = hex::encode(sk.verifying_key().to_encoded_point(false).as_bytes());
        let wrong_comp = hex::encode(wk.verifying_key().to_encoded_point(true).as_bytes());
        let sig_hex = sign_with_scalar(CurveId::P256, round, handle, d_hex).unwrap();
        let mal_hex = malleate_ecdsa_high_s(
            &sig_hex,
            32,
            "ffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551",
        );
        vectors.push(CurveTestVector {
            curve_id: "p256".to_string(),
            round,
            handle: handle.to_string(),
            message: canonical_message(CurveId::P256, round, handle),
            scalar_hex: d_hex.to_string(),
            public_key_compressed_hex: comp,
            public_key_uncompressed_hex: Some(uncomp),
            wrong_public_key_compressed_hex: wrong_comp,
            signature_hex: sig_hex,
            malleated_signature_hex: mal_hex,
        });
    }

    // 12: p384
    {
        use p384::ecdsa::SigningKey;
        let d_hex = "3344556677889900aabbccddeeff11223344556677889900aabbccddeeff11223344556677889900aabbccddeeff1122";
        let w_hex = "3344556677889900aabbccddeeff11223344556677889900aabbccddeeff11223344556677889900aabbccddeeff1123";
        let sk = SigningKey::from_slice(&hex::decode(d_hex).unwrap()).unwrap();
        let wk = SigningKey::from_slice(&hex::decode(w_hex).unwrap()).unwrap();
        let comp = hex::encode(sk.verifying_key().to_encoded_point(true).as_bytes());
        let uncomp = hex::encode(sk.verifying_key().to_encoded_point(false).as_bytes());
        let wrong_comp = hex::encode(wk.verifying_key().to_encoded_point(true).as_bytes());
        let sig_hex = sign_with_scalar(CurveId::P384, round, handle, d_hex).unwrap();
        let mal_hex = malleate_ecdsa_high_s(
            &sig_hex,
            48,
            "ffffffffffffffffffffffffffffffffffffffffffffffffc7634d81f4372ddf581a0db248b0a77aecec196accc52973",
        );
        vectors.push(CurveTestVector {
            curve_id: "p384".to_string(),
            round,
            handle: handle.to_string(),
            message: canonical_message(CurveId::P384, round, handle),
            scalar_hex: d_hex.to_string(),
            public_key_compressed_hex: comp,
            public_key_uncompressed_hex: Some(uncomp),
            wrong_public_key_compressed_hex: wrong_comp,
            signature_hex: sig_hex,
            malleated_signature_hex: mal_hex,
        });
    }

    println!("{}", serde_json::to_string_pretty(&vectors).unwrap());
}
