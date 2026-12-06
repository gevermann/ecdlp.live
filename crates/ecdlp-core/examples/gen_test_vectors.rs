use curve25519_dalek::constants::ED25519_BASEPOINT_POINT;
use curve25519_dalek::scalar::Scalar as EdScalar;
use ecdlp_core::curves::{canonical_message, CurveId};
use ecdlp_core::p160::{Point160, Secp160r1};
use ecdlp_core::p192::{Point192, Secp192r1};
use ecdlp_core::secp112::{Point112, Secp112r1};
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

    // 1..3: ecdlp-36, ecdlp-52, ecdlp-64
    let small_cases: &[(CurveId, u64)] = &[
        (CurveId::Ecdlp36, 0x0000_000a_1b2c_3d4eu64),
        (CurveId::Ecdlp52, 0x0009_8765_4321_fedcu64),
        (CurveId::Ecdlp64, 0xcafe_babe_dead_beefu64),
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

    // 4: secp112r1
    {
        let c = Secp112r1::params();
        let d_hex = "7a1b2c3d4e5f60718293a4b5c6d7";
        let d = BigUint::parse_bytes(d_hex.as_bytes(), 16).unwrap();
        let Point112::Affine(qx, qy) = c.scalar_mul(&c.generator(), &d) else {
            panic!("secp112r1 inf");
        };
        let Point112::Affine(wx, wy) = c.scalar_mul(&c.generator(), &(&d + 1u32)) else {
            panic!("secp112r1 wrong inf");
        };
        let (comp, uncomp) = sec1_from_xy(&Secp112r1::encode_coord(&qx), &Secp112r1::encode_coord(&qy));
        let (wrong_comp, _) = sec1_from_xy(&Secp112r1::encode_coord(&wx), &Secp112r1::encode_coord(&wy));
        let sig_hex = sign_with_scalar(CurveId::Secp112r1, round, handle, d_hex).unwrap();
        let mal_hex = malleate_ecdsa_high_s(&sig_hex, 14, &c.n.to_str_radix(16));
        vectors.push(CurveTestVector {
            curve_id: "secp112r1".to_string(),
            round,
            handle: handle.to_string(),
            message: canonical_message(CurveId::Secp112r1, round, handle),
            scalar_hex: d_hex.to_string(),
            public_key_compressed_hex: comp,
            public_key_uncompressed_hex: Some(uncomp),
            wrong_public_key_compressed_hex: wrong_comp,
            signature_hex: sig_hex,
            malleated_signature_hex: mal_hex,
        });
    }

    // 5: p160 (secp160r1 — 161-bit order n, 42-byte signature)
    {
        let c = Secp160r1::params();
        let d_hex = "00a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4";
        let d = BigUint::parse_bytes(d_hex.as_bytes(), 16).unwrap();
        let Point160::Affine(qx, qy) = c.scalar_mul(&c.generator(), &d) else {
            panic!("p160 inf");
        };
        let Point160::Affine(wx, wy) = c.scalar_mul(&c.generator(), &(&d + 1u32)) else {
            panic!("p160 wrong inf");
        };
        let (comp, uncomp) = sec1_from_xy(&Secp160r1::encode_coord(&qx), &Secp160r1::encode_coord(&qy));
        let (wrong_comp, _) = sec1_from_xy(&Secp160r1::encode_coord(&wx), &Secp160r1::encode_coord(&wy));
        let sig_hex = sign_with_scalar(CurveId::P160, round, handle, d_hex).unwrap();
        let mal_hex = malleate_ecdsa_high_s(&sig_hex, 21, &c.n.to_str_radix(16));
        vectors.push(CurveTestVector {
            curve_id: "p160".to_string(),
            round,
            handle: handle.to_string(),
            message: canonical_message(CurveId::P160, round, handle),
            scalar_hex: d_hex.to_string(),
            public_key_compressed_hex: comp,
            public_key_uncompressed_hex: Some(uncomp),
            wrong_public_key_compressed_hex: wrong_comp,
            signature_hex: sig_hex,
            malleated_signature_hex: mal_hex,
        });
    }

    // 6: p192
    {
        let c = Secp192r1::params();
        let d_hex = "5566778899aabbccddeeff00112233445566778899aabbcc";
        let d = BigUint::parse_bytes(d_hex.as_bytes(), 16).unwrap();
        let Point192::Affine(qx, qy) = c.scalar_mul(&c.generator(), &d) else {
            panic!("p192 inf");
        };
        let Point192::Affine(wx, wy) = c.scalar_mul(&c.generator(), &(&d + 1u32)) else {
            panic!("p192 wrong inf");
        };
        let (comp, uncomp) = sec1_from_xy(&Secp192r1::encode_coord(&qx), &Secp192r1::encode_coord(&qy));
        let (wrong_comp, _) = sec1_from_xy(&Secp192r1::encode_coord(&wx), &Secp192r1::encode_coord(&wy));
        let sig_hex = sign_with_scalar(CurveId::P192, round, handle, d_hex).unwrap();
        let mal_hex = malleate_ecdsa_high_s(&sig_hex, 24, &c.n.to_str_radix(16));
        vectors.push(CurveTestVector {
            curve_id: "p192".to_string(),
            round,
            handle: handle.to_string(),
            message: canonical_message(CurveId::P192, round, handle),
            scalar_hex: d_hex.to_string(),
            public_key_compressed_hex: comp,
            public_key_uncompressed_hex: Some(uncomp),
            wrong_public_key_compressed_hex: wrong_comp,
            signature_hex: sig_hex,
            malleated_signature_hex: mal_hex,
        });
    }

    // 7: ed25519 (strict RFC 8032 prime-order subgroup scalar)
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

    // 8: secp256k1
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

    // 9: p256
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

    // 10: p384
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
