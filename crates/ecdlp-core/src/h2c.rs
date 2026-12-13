//! Full IETF RFC 9380 hash-to-curve across all 32 ecdlp.live curves (19 Prime + 13 Pairing-friendly):
//! - Production Prime curves: official RFC 9380 §8 suites (P-256, P-384, P-521, secp256k1, Ed25519, Ed448) + §6.6.2 SSWU (BrainpoolP256r1)
//! - Daily & stepping Prime curves: RFC 9380 §6.6.2 SSWU (XMD:SHA-256) + §6.6.1 SVDW on secp144k1
//! - Pairing-friendly curves (G1 prime-order r subgroup):
//!   - SS-36, SS-52, SS-128, SS-192, SS-256, SS-320, SS-384 (y^2 = x^3 + x, h = 4): RFC 9380 §6.6.1 SVDW (XMD:SHA-256) + [4]P cofactor clear
//!   - MNT4-126 (ordinary k = 4, h = 1), CP3-240 (ordinary k = 3, h = 122b), MNT6-159 (ordinary k = 6, h = 3): RFC 9380 §6.6.2 SSWU (XMD:SHA-256)
//!   - BN-128, BN254 (y^2 = x^3 + 3, h = 1): RFC 9380 §6.6.1 SVDW (XMD:SHA-256)
//!   - BLS12-381 G1 (y^2 = x^3 + 4, h = 126b): official RFC 9380 §8.8.1 BLS12381G1_XMD:SHA-256_SSWU_RO_

use crate::curves::CurveId;
use crate::small_curve::{add_mod, inv_mod, mul_mod, neg_mod, sub_mod, SmallCurve, SmallPoint};
#[cfg(feature = "full-curves")]
use curve25519_dalek::edwards::{CompressedEdwardsY, EdwardsPoint};
#[cfg(feature = "full-curves")]
use num_bigint::BigUint;
#[cfg(feature = "full-curves")]
use num_traits::{One, Zero};
use sha2::{Digest, Sha256};
#[cfg(feature = "full-curves")]
use sha2::Sha512;

/// Explicit version identifier for the deterministic seed-to-public-key RFC 9380 map.
pub const H2C_DERIVATION_VERSION: &str = "rfc9380-v1";

/// Canonical RFC 9380 §3.1 Domain Separation Tag (DST) for each curve.
pub fn rfc9380_dst(curve_id: CurveId) -> &'static [u8] {
    match curve_id {
        CurveId::Ecdlp36 => b"ECDLP.LIVE-V1-with-ECDLP36_XMD:SHA-256_SSWU_RO_",
        CurveId::Ecdlp52 => b"ECDLP.LIVE-V1-with-ECDLP52_XMD:SHA-256_SSWU_RO_",
        CurveId::Ecdlp64 => b"ECDLP.LIVE-V1-with-ECDLP64_XMD:SHA-256_SSWU_RO_",
        CurveId::Ecdlp80 => b"ECDLP.LIVE-V1-with-ECDLP80_XMD:SHA-256_SSWU_RO_",
        CurveId::Ecdlp96 => b"ECDLP.LIVE-V1-with-ECDLP96_XMD:SHA-256_SSWU_RO_",
        CurveId::Eccp109 => b"ECDLP.LIVE-V1-with-ECCp109_XMD:SHA-256_SSWU_RO_",
        CurveId::Secp112r1 => b"ECDLP.LIVE-V1-with-secp112r1_XMD:SHA-256_SSWU_RO_",
        CurveId::Curve125 => b"ECDLP.LIVE-V1-with-CURVE125_XMD:SHA-256_SSWU_RO_",
        CurveId::Eccp131 => b"ECDLP.LIVE-V1-with-ECCp131_XMD:SHA-256_SSWU_RO_",
        CurveId::Secp144k1 => b"ECDLP.LIVE-V1-with-secp144k1_XMD:SHA-256_SVDW_RO_",
        CurveId::P160 => b"ECDLP.LIVE-V1-with-secp160r1_XMD:SHA-256_SSWU_RO_",
        CurveId::P192 => b"ECDLP.LIVE-V1-with-P192_XMD:SHA-256_SSWU_RO_",
        CurveId::FourQ => b"ECDLP.LIVE-V1-with-FOURQ_XMD:SHA-512_ELL2_RO_",
        CurveId::Ed25519 => b"ECDLP.LIVE-V1-with-edwards25519_XMD:SHA-512_ELL2_RO_",
        CurveId::Secp256k1 => b"ECDLP.LIVE-V1-with-secp256k1_XMD:SHA-256_SSWU_RO_",
        CurveId::P256 => b"ECDLP.LIVE-V1-with-P256_XMD:SHA-256_SSWU_RO_",
        CurveId::BrainpoolP256r1 => b"ECDLP.LIVE-V1-with-BRAINPOOLP256R1_XMD:SHA-256_SSWU_RO_",
        CurveId::P384 => b"ECDLP.LIVE-V1-with-P384_XMD:SHA-384_SSWU_RO_",
        CurveId::Ed448 => b"ECDLP.LIVE-V1-with-edwards448_XOF:SHAKE256_ELL2_RO_",
        CurveId::P521 => b"ECDLP.LIVE-V1-with-P521_XMD:SHA-512_SSWU_RO_",
        CurveId::Ss36 => b"ECDLP.LIVE-V1-with-SS36_XMD:SHA-256_SVDW_RO_",
        CurveId::Ss52 => b"ECDLP.LIVE-V1-with-SS52_XMD:SHA-256_SVDW_RO_",
        CurveId::Ss68 => b"ECDLP.LIVE-V1-with-SS68_XMD:SHA-256_SVDW_RO_",
        CurveId::Ss128 => b"ECDLP.LIVE-V1-with-SS128_XMD:SHA-256_SVDW_RO_",
        CurveId::Ss192 => b"ECDLP.LIVE-V1-with-SS192_XMD:SHA-256_SVDW_RO_",
        CurveId::Ss224 => b"ECDLP.LIVE-V1-with-SS224_XMD:SHA-256_SVDW_RO_",
        CurveId::Bn96 => b"ECDLP.LIVE-V1-with-BN96G1_XMD:SHA-256_SVDW_RO_",
        CurveId::Ss256 => b"ECDLP.LIVE-V1-with-SS256_XMD:SHA-256_SVDW_RO_",
        CurveId::Mnt4126 => b"ECDLP.LIVE-V1-with-MNT4126G1_XMD:SHA-256_SSWU_RO_",
        CurveId::Mnt6124 => b"ECDLP.LIVE-V1-with-MNT6124G1_XMD:SHA-256_SSWU_RO_",
        CurveId::Ss320 => b"ECDLP.LIVE-V1-with-SS320_XMD:SHA-256_SVDW_RO_",
        CurveId::Cp3240 => b"ECDLP.LIVE-V1-with-CP3240G1_XMD:SHA-256_SSWU_RO_",
        CurveId::Mnt6159 => b"ECDLP.LIVE-V1-with-MNT6159G1_XMD:SHA-256_SSWU_RO_",
        CurveId::Ss384 => b"ECDLP.LIVE-V1-with-SS384_XMD:SHA-256_SVDW_RO_",
        CurveId::Bls12184 => b"ECDLP.LIVE-V1-with-BLS12184G1_XMD:SHA-256_SVDW_RO_",
        CurveId::Bn128 => b"ECDLP.LIVE-V1-with-BN128G1_XMD:SHA-256_SVDW_RO_",
        CurveId::Ss512 => b"ECDLP.LIVE-V1-with-SS512_XMD:SHA-512_SVDW_RO_",
        CurveId::Mnt4298 => b"ECDLP.LIVE-V1-with-MNT4298G1_XMD:SHA-256_SSWU_RO_",
        CurveId::Bls12256 => b"ECDLP.LIVE-V1-with-BLS12256G1_XMD:SHA-256_SVDW_RO_",
        CurveId::Bn254 => b"ECDLP.LIVE-V1-with-BN254G1_XMD:SHA-256_SVDW_RO_",
        CurveId::Bls12381 => b"ECDLP.LIVE-V1-with-BLS12381G1_XMD:SHA-256_SSWU_RO_",
        CurveId::Bls24509 => b"ECDLP.LIVE-V1-with-BLS24509G1_XMD:SHA-512_SVDW_RO_",
    }
}

/// Canonical RFC 9380 message input for a daily drand quicknet round.
pub fn rfc9380_message(round: u64, randomness: &[u8; 32]) -> Vec<u8> {
    let prefix = format!("ecdlp.live:v1:round:{}:", round);
    let mut msg = Vec::with_capacity(prefix.len() + 32);
    msg.extend_from_slice(prefix.as_bytes());
    msg.extend_from_slice(randomness);
    msg
}

/// RFC 9380 §5.3.1 `expand_message_xmd` with SHA-256 (b_in_bytes = 32, s_in_bytes = 64).
/// Supports oversize DST (> 255 bytes) per §5.3.3.
pub fn expand_message_xmd_sha256(msg: &[u8], dst: &[u8], len_in_bytes: usize) -> Vec<u8> {
    const B: usize = 32;
    const S: usize = 64;

    let dst_buf: Vec<u8> = if dst.len() > 255 {
        let mut h = Sha256::new();
        h.update(b"H2C-OVERSIZE-DST-");
        h.update(dst);
        h.finalize().to_vec()
    } else {
        dst.to_vec()
    };
    let mut dst_prime = Vec::with_capacity(dst_buf.len() + 1);
    dst_prime.extend_from_slice(&dst_buf);
    dst_prime.push(dst_buf.len() as u8);

    let ell = len_in_bytes.div_ceil(B);
    assert!(ell <= 255 && len_in_bytes <= 65535);

    let mut h0 = Sha256::new();
    h0.update([0u8; S]);
    h0.update(msg);
    h0.update((len_in_bytes as u16).to_be_bytes());
    h0.update([0u8]);
    h0.update(&dst_prime);
    let b_0: [u8; B] = h0.finalize().into();

    let mut out = Vec::with_capacity(ell * B);
    let mut h1 = Sha256::new();
    h1.update(b_0);
    h1.update([1u8]);
    h1.update(&dst_prime);
    let mut b_prev: [u8; B] = h1.finalize().into();
    out.extend_from_slice(&b_prev);

    for i in 2..=ell {
        let mut xored = [0u8; B];
        for j in 0..B {
            xored[j] = b_0[j] ^ b_prev[j];
        }
        let mut hi = Sha256::new();
        hi.update(xored);
        hi.update([i as u8]);
        hi.update(&dst_prime);
        b_prev = hi.finalize().into();
        out.extend_from_slice(&b_prev);
    }

    out.truncate(len_in_bytes);
    out
}

#[cfg(feature = "full-curves")]
/// RFC 9380 §5.3.1 `expand_message_xmd` with SHA-512 (b_in_bytes = 64, s_in_bytes = 128).
pub fn expand_message_xmd_sha512(msg: &[u8], dst: &[u8], len_in_bytes: usize) -> Vec<u8> {
    const B: usize = 64;
    const S: usize = 128;

    let dst_buf: Vec<u8> = if dst.len() > 255 {
        let mut h = Sha512::new();
        h.update(b"H2C-OVERSIZE-DST-");
        h.update(dst);
        h.finalize().to_vec()
    } else {
        dst.to_vec()
    };
    let mut dst_prime = Vec::with_capacity(dst_buf.len() + 1);
    dst_prime.extend_from_slice(&dst_buf);
    dst_prime.push(dst_buf.len() as u8);

    let ell = len_in_bytes.div_ceil(B);
    assert!(ell <= 255 && len_in_bytes <= 65535);

    let mut h0 = Sha512::new();
    h0.update([0u8; S]);
    h0.update(msg);
    h0.update((len_in_bytes as u16).to_be_bytes());
    h0.update([0u8]);
    h0.update(&dst_prime);
    let b_0: [u8; B] = h0.finalize().into();

    let mut out = Vec::with_capacity(ell * B);
    let mut h1 = Sha512::new();
    h1.update(b_0);
    h1.update([1u8]);
    h1.update(&dst_prime);
    let mut b_prev: [u8; B] = h1.finalize().into();
    out.extend_from_slice(&b_prev);

    for i in 2..=ell {
        let mut xored = [0u8; B];
        for j in 0..B {
            xored[j] = b_0[j] ^ b_prev[j];
        }
        let mut hi = Sha512::new();
        hi.update(xored);
        hi.update([i as u8]);
        hi.update(&dst_prime);
        b_prev = hi.finalize().into();
        out.extend_from_slice(&b_prev);
    }

    out.truncate(len_in_bytes);
    out
}

fn pow_mod_u64(mut base: u64, mut exp: u64, m: u64) -> u64 {
    let mut acc: u64 = 1;
    base %= m;
    while exp > 0 {
        if exp & 1 == 1 {
            acc = mul_mod(acc, base, m);
        }
        base = mul_mod(base, base, m);
        exp >>= 1;
    }
    acc
}

fn bytes_mod_u64(bytes: &[u8], m: u64) -> u64 {
    let m128 = m as u128;
    let mut acc: u128 = 0;
    for &b in bytes {
        acc = ((acc << 8) | (b as u128)) % m128;
    }
    acc as u64
}

/// RFC 9380 Appendix F.2.1.2 `sqrt_ratio_3mod4(u, v)` for p ≡ 3 (mod 4).
fn sqrt_ratio_3mod4_u64(u: u64, v: u64, p: u64, c1: u64, c2: u64) -> (bool, u64) {
    let tv1 = mul_mod(v, v, p);
    let tv2 = mul_mod(u, v, p);
    let tv1 = mul_mod(tv1, tv2, p);
    let mut y1 = pow_mod_u64(tv1, c1, p);
    y1 = mul_mod(y1, tv2, p);
    let y2 = mul_mod(y1, c2, p);
    let tv3 = mul_mod(mul_mod(y1, y1, p), v, p);
    let is_qr = tv3 == u;
    let y = if is_qr { y1 } else { y2 };
    (is_qr, y)
}

/// RFC 9380 §6.6.2 / Appendix F.2 straight-line `map_to_curve_simple_swu(u)` for SmallCurve (p ≡ 3 mod 4).
fn map_to_curve_sswu_small(sc: &SmallCurve, z: u64, u: u64) -> (u64, u64) {
    let p = sc.p;
    let a = sc.a;
    let b = sc.b;
    let c1 = (p - 3) >> 2;
    let neg_z = neg_mod(z, p);
    let c2 = pow_mod_u64(neg_z, (p >> 2) + 1, p); // sqrt(-Z) mod p

    let tv1 = mul_mod(z, mul_mod(u, u, p), p);
    let tv2 = add_mod(mul_mod(tv1, tv1, p), tv1, p);
    let tv3 = mul_mod(b, add_mod(tv2, 1, p), p);
    let tv4 = mul_mod(a, if tv2 != 0 { neg_mod(tv2, p) } else { z }, p);
    let tv2_sq = mul_mod(tv3, tv3, p);
    let tv6_sq = mul_mod(tv4, tv4, p);
    let tv5 = mul_mod(a, tv6_sq, p);
    let tv2_g = mul_mod(add_mod(tv2_sq, tv5, p), tv3, p);
    let tv6_cu = mul_mod(tv6_sq, tv4, p);
    let tv5_b = mul_mod(b, tv6_cu, p);
    let gx1_num = add_mod(tv2_g, tv5_b, p);
    let x2_num = mul_mod(tv1, tv3, p);
    let (is_gx1_square, y1) = sqrt_ratio_3mod4_u64(gx1_num, tv6_cu, p, c1, c2);
    let y2 = mul_mod(mul_mod(tv1, u, p), y1, p);
    let x_num = if is_gx1_square { tv3 } else { x2_num };
    let mut y = if is_gx1_square { y1 } else { y2 };
    // RFC 9380 §4.1: sgn0(v) = v mod 2 for prime fields
    if (u & 1) != (y & 1) {
        y = neg_mod(y, p);
    }
    let x = mul_mod(x_num, inv_mod(tv4, p).expect("non-zero SSWU denominator"), p);
    (x, y)
}

/// RFC 9380 §6.6.1 Shallue-van de Woestijne `map_to_curve_svdw(u)` for SmallCurve (p ≡ 3 mod 4).
fn map_to_curve_svdw_small(sc: &SmallCurve, z: u64, u: u64) -> (u64, u64) {
    let p = sc.p;
    let a = sc.a;
    let b = sc.b;
    let g = |x: u64| -> u64 {
        let x2 = mul_mod(x, x, p);
        add_mod(add_mod(mul_mod(x2, x, p), mul_mod(a, x, p), p), b, p)
    };
    let inv0 = |x: u64| -> u64 {
        if x == 0 {
            0
        } else {
            inv_mod(x, p).expect("nonzero mod p")
        }
    };
    let is_sq = |x: u64| -> bool { x == 0 || pow_mod_u64(x, (p - 1) >> 1, p) == 1 };
    let sqrt_p = |x: u64| -> u64 { pow_mod_u64(x, (p >> 2) + 1, p) };

    let c1 = g(z);
    let inv2 = inv_mod(2, p).unwrap();
    let c2 = mul_mod(neg_mod(z, p), inv2, p);
    let t = add_mod(mul_mod(3, mul_mod(z, z, p), p), mul_mod(4, a, p), p);
    let mut c3 = sqrt_p(mul_mod(neg_mod(c1, p), t, p));
    if (c3 & 1) == 1 {
        c3 = neg_mod(c3, p);
    }
    let c4 = mul_mod(neg_mod(mul_mod(4, c1, p), p), inv_mod(t, p).unwrap(), p);

    let tv1 = mul_mod(mul_mod(u, u, p), c1, p);
    let tv2 = add_mod(1, tv1, p);
    let tv1 = sub_mod(1, tv1, p);
    let tv3 = inv0(mul_mod(tv1, tv2, p));
    let tv4 = mul_mod(mul_mod(mul_mod(u, tv1, p), tv3, p), c3, p);

    let x1 = sub_mod(c2, tv4, p);
    let gx1 = g(x1);
    let e1 = is_sq(gx1);

    let x2 = add_mod(c2, tv4, p);
    let gx2 = g(x2);
    let e2 = is_sq(gx2) && !e1;

    let x3_base = mul_mod(mul_mod(tv2, tv2, p), tv3, p);
    let x3 = add_mod(mul_mod(mul_mod(x3_base, x3_base, p), c4, p), z, p);

    let x = if e1 {
        x1
    } else if e2 {
        x2
    } else {
        x3
    };
    let mut y = sqrt_p(g(x));
    if (u & 1) != (y & 1) {
        y = neg_mod(y, p);
    }
    (x, y)
}

/// Full RFC 9380 `hash_to_curve` (XMD:SHA-256 + SVDW + RO 2-point sum + `[cofactor]P`) for `ss-36`, `ss-52`.
pub fn hash_to_curve_small_svdw(
    sc: &SmallCurve,
    z_signed: i64,
    l_bytes: usize,
    msg: &[u8],
    dst: &[u8],
) -> Result<(u64, u64), String> {
    let z = if z_signed >= 0 {
        (z_signed as u64) % sc.p
    } else {
        sub_mod(0, (-z_signed) as u64 % sc.p, sc.p)
    };
    let uniform = expand_message_xmd_sha256(msg, dst, 2 * l_bytes);
    let u0 = bytes_mod_u64(&uniform[..l_bytes], sc.p);
    let u1 = bytes_mod_u64(&uniform[l_bytes..2 * l_bytes], sc.p);

    let (x0, y0) = map_to_curve_svdw_small(sc, z, u0);
    let (x1, y1) = map_to_curve_svdw_small(sc, z, u1);
    let sum = sc.add(SmallPoint::Affine(x0, y0), SmallPoint::Affine(x1, y1));
    let cleared = if sc.cofactor > 1 {
        sc.scalar_mul_raw(sum, sc.cofactor)
    } else {
        sum
    };
    match cleared {
        SmallPoint::Affine(x, y) => Ok((x, y)),
        SmallPoint::Inf => Err("RFC 9380 SVDW hash_to_curve produced point at infinity".to_string()),
    }
}

/// Full RFC 9380 `hash_to_curve` (XMD:SHA-256 + SSWU + RO 2-point sum) for `ecdlp-36`, `ecdlp-52`, `ecdlp-64`.
pub fn hash_to_curve_small_sswu(
    sc: &SmallCurve,
    z_signed: i64,
    l_bytes: usize,
    msg: &[u8],
    dst: &[u8],
) -> Result<(u64, u64), String> {
    let z = if z_signed >= 0 {
        (z_signed as u64) % sc.p
    } else {
        sub_mod(0, (-z_signed) as u64 % sc.p, sc.p)
    };
    let uniform = expand_message_xmd_sha256(msg, dst, 2 * l_bytes);
    let u0 = bytes_mod_u64(&uniform[..l_bytes], sc.p);
    let u1 = bytes_mod_u64(&uniform[l_bytes..2 * l_bytes], sc.p);

    let (x0, y0) = map_to_curve_sswu_small(sc, z, u0);
    let (x1, y1) = map_to_curve_sswu_small(sc, z, u1);
    match sc.add(SmallPoint::Affine(x0, y0), SmallPoint::Affine(x1, y1)) {
        SmallPoint::Affine(x, y) => Ok((x, y)),
        SmallPoint::Inf => Err("RFC 9380 hash_to_curve produced point at infinity".to_string()),
    }
}

#[cfg(feature = "full-curves")]
mod full_curves_h2c {
    use super::*;

    fn add_m(a: &BigUint, b: &BigUint, p: &BigUint) -> BigUint {
        (a + b) % p
    }
    fn sub_m(a: &BigUint, b: &BigUint, p: &BigUint) -> BigUint {
        let a = a % p;
        let b = b % p;
        if a >= b { a - b } else { p + a - b }
    }
    fn neg_m(a: &BigUint, p: &BigUint) -> BigUint {
        let a = a % p;
        if a.is_zero() { BigUint::zero() } else { p - a }
    }
    fn mul_m(a: &BigUint, b: &BigUint, p: &BigUint) -> BigUint {
        (a * b) % p
    }
    fn inv_m(a: &BigUint, p: &BigUint) -> BigUint {
        let a = a % p;
        assert!(!a.is_zero(), "division by zero mod p");
        a.modpow(&(p - BigUint::from(2u32)), p)
    }

    fn ec_add_big(
        p: &BigUint,
        a: &BigUint,
        p1: Option<(BigUint, BigUint)>,
        p2: Option<(BigUint, BigUint)>,
    ) -> Option<(BigUint, BigUint)> {
        let Some((x1, y1)) = p1 else { return p2; };
        let Some((x2, y2)) = p2 else { return Some((x1, y1)); };
        if x1 == x2 {
            if add_m(&y1, &y2, p).is_zero() {
                return None;
            }
            let num = add_m(&mul_m(&BigUint::from(3u32), &mul_m(&x1, &x1, p), p), a, p);
            let den = mul_m(&BigUint::from(2u32), &y1, p);
            let lam = mul_m(&num, &inv_m(&den, p), p);
            let x3 = sub_m(&sub_m(&mul_m(&lam, &lam, p), &x1, p), &x2, p);
            let y3 = sub_m(&mul_m(&lam, &sub_m(&x1, &x3, p), p), &y1, p);
            return Some((x3, y3));
        }
        let lam = mul_m(&sub_m(&y2, &y1, p), &inv_m(&sub_m(&x2, &x1, p), p), p);
        let x3 = sub_m(&sub_m(&mul_m(&lam, &lam, p), &x1, p), &x2, p);
        let y3 = sub_m(&mul_m(&lam, &sub_m(&x1, &x3, p), p), &y1, p);
        Some((x3, y3))
    }

    /// General modular square root mod odd prime p (direct p ≡ 3 mod 4 or Tonelli-Shanks for p ≡ 1 mod 4).
    fn sqrt_mod_generic(val: &BigUint, p: &BigUint, z_non_sq: &BigUint) -> Option<BigUint> {
        let a = val % p;
        if a.is_zero() {
            return Some(BigUint::zero());
        }
        let one = BigUint::one();
        let four = BigUint::from(4u32);
        if (p % &four) == BigUint::from(3u32) {
            let r = a.modpow(&((p + &one) >> 2), p);
            return if mul_m(&r, &r, p) == a { Some(r) } else { None };
        }
        let half = (p - &one) >> 1;
        if a.modpow(&half, p) != one {
            return None;
        }
        let mut q = p - &one;
        let mut s: u32 = 0;
        while !q.bit(0) {
            q >>= 1;
            s += 1;
        }
        let mut m = s;
        let mut c = z_non_sq.modpow(&q, p);
        let mut t = a.modpow(&q, p);
        let mut r = a.modpow(&((&q + &one) >> 1), p);
        while t != one {
            let mut i = 1u32;
            let mut t2i = mul_m(&t, &t, p);
            while t2i != one {
                t2i = mul_m(&t2i, &t2i, p);
                i += 1;
            }
            let shift_exp = BigUint::one() << (m - i - 1);
            let b = c.modpow(&shift_exp, p);
            r = mul_m(&r, &b, p);
            c = mul_m(&b, &b, p);
            t = mul_m(&t, &c, p);
            m = i;
        }
        if mul_m(&r, &r, p) == a {
            Some(r)
        } else {
            None
        }
    }

    /// RFC 9380 Appendix F.2.1.1 generic `sqrt_ratio(u, v)` for primes p ≡ 1 (mod 4) using known non-square Z.
    fn sqrt_ratio_generic_big(u: &BigUint, v: &BigUint, p: &BigUint, z: &BigUint) -> (bool, BigUint) {
        let ratio = mul_m(u, &inv_m(v, p), p);
        if ratio.is_zero() {
            return (true, BigUint::zero());
        }
        if let Some(y1) = sqrt_mod_generic(&ratio, p, z) {
            return (true, y1);
        }
        let y2 = sqrt_mod_generic(&mul_m(z, &ratio, p), p, z)
            .expect("Z must be a non-square mod p for RFC 9380 SSWU");
        (false, y2)
    }

    /// RFC 9380 Appendix F.2.1.2 `sqrt_ratio_3mod4(u, v)` over arbitrary prime p ≡ 3 (mod 4).
    fn sqrt_ratio_3mod4_big(
        u: &BigUint,
        v: &BigUint,
        p: &BigUint,
        c1: &BigUint,
        c2: &BigUint,
    ) -> (bool, BigUint) {
        let tv1 = mul_m(v, v, p);
        let tv2 = mul_m(u, v, p);
        let tv1 = mul_m(&tv1, &tv2, p);
        let y1 = mul_m(&tv1.modpow(c1, p), &tv2, p);
        let y2 = mul_m(&y1, c2, p);
        let tv3 = mul_m(&mul_m(&y1, &y1, p), v, p);
        let is_qr = &tv3 == u;
        let y = if is_qr { y1 } else { y2 };
        (is_qr, y)
    }

    /// RFC 9380 §6.6.2 / Appendix F.2 straight-line `map_to_curve_simple_swu(u)` for any odd prime p.
    fn map_to_curve_sswu_big(
        p: &BigUint,
        a: &BigUint,
        b: &BigUint,
        z: &BigUint,
        u: &BigUint,
    ) -> (BigUint, BigUint) {
        let tv1 = mul_m(z, &mul_m(u, u, p), p);
        let tv2 = add_m(&mul_m(&tv1, &tv1, p), &tv1, p);
        let tv3 = mul_m(b, &add_m(&tv2, &BigUint::one(), p), p);
        let tv4_base = if !tv2.is_zero() { neg_m(&tv2, p) } else { z.clone() };
        let tv4 = mul_m(a, &tv4_base, p);
        let tv2_sq = mul_m(&tv3, &tv3, p);
        let tv6_sq = mul_m(&tv4, &tv4, p);
        let tv5 = mul_m(a, &tv6_sq, p);
        let tv2_g = mul_m(&add_m(&tv2_sq, &tv5, p), &tv3, p);
        let tv6_cu = mul_m(&tv6_sq, &tv4, p);
        let tv5_b = mul_m(b, &tv6_cu, p);
        let gx1_num = add_m(&tv2_g, &tv5_b, p);
        let x2_num = mul_m(&tv1, &tv3, p);
        let (is_gx1_square, y1) = if (p % BigUint::from(4u32)) == BigUint::from(3u32) {
            let c1 = (p - BigUint::from(3u32)) >> 2;
            let c2_exp = (p + BigUint::one()) >> 2;
            let c2 = neg_m(z, p).modpow(&c2_exp, p); // sqrt(-Z) mod p
            sqrt_ratio_3mod4_big(&gx1_num, &tv6_cu, p, &c1, &c2)
        } else {
            sqrt_ratio_generic_big(&gx1_num, &tv6_cu, p, z)
        };
        let y2 = mul_m(&mul_m(&tv1, u, p), &y1, p);
        let x_num = if is_gx1_square { tv3 } else { x2_num };
        let mut y = if is_gx1_square { y1 } else { y2 };
        if u.bit(0) != y.bit(0) {
            y = neg_m(&y, p);
        }
        let x = mul_m(&x_num, &inv_m(&tv4, p), p);
        (x, y)
    }

    fn ec_mul_big_raw(
        p: &BigUint,
        a: &BigUint,
        pt: Option<(BigUint, BigUint)>,
        k: &BigUint,
    ) -> Option<(BigUint, BigUint)> {
        let mut k = k.clone();
        let mut acc: Option<(BigUint, BigUint)> = None;
        let mut cur = pt;
        while !k.is_zero() {
            if k.bit(0) {
                acc = ec_add_big(p, a, acc, cur.clone());
            }
            cur = ec_add_big(p, a, cur.clone(), cur);
            k >>= 1;
        }
        acc
    }

    /// Full RFC 9380 `hash_to_curve` (XMD:SHA-256 + SSWU + RO 2-point sum + optional `[h]P`)
    /// for short-Weierstrass curves with a != 0, b != 0.
    pub fn hash_to_curve_big_sswu_with_cofactor(
        p: &BigUint,
        a: &BigUint,
        b: &BigUint,
        h: &BigUint,
        z_signed: i64,
        l_bytes: usize,
        msg: &[u8],
        dst: &[u8],
    ) -> Result<(BigUint, BigUint), String> {
        let z = if z_signed >= 0 {
            BigUint::from(z_signed as u64) % p
        } else {
            sub_m(&BigUint::zero(), &BigUint::from((-z_signed) as u64), p)
        };
        let uniform = expand_message_xmd_sha256(msg, dst, 2 * l_bytes);
        let u0 = BigUint::from_bytes_be(&uniform[..l_bytes]) % p;
        let u1 = BigUint::from_bytes_be(&uniform[l_bytes..2 * l_bytes]) % p;

        let q0 = map_to_curve_sswu_big(p, a, b, &z, &u0);
        let q1 = map_to_curve_sswu_big(p, a, b, &z, &u1);
        let sum = ec_add_big(p, a, Some(q0), Some(q1));
        let cleared = if *h > BigUint::one() {
            ec_mul_big_raw(p, a, sum, h)
        } else {
            sum
        };
        cleared.ok_or_else(|| "RFC 9380 hash_to_curve produced point at infinity".to_string())
    }

    /// Full RFC 9380 `hash_to_curve` (XMD:SHA-256 + SSWU + RO 2-point sum, h = 1).
    pub fn hash_to_curve_big_sswu(
        p: &BigUint,
        a: &BigUint,
        b: &BigUint,
        z_signed: i64,
        l_bytes: usize,
        msg: &[u8],
        dst: &[u8],
    ) -> Result<(BigUint, BigUint), String> {
        hash_to_curve_big_sswu_with_cofactor(p, a, b, &BigUint::one(), z_signed, l_bytes, msg, dst)
    }

    /// Full RFC 9380 §8.4 `hash_to_curve` (XMD:SHA-512 + SSWU + RO 2-point sum) for NIST P-521.
    pub fn hash_to_curve_big_sswu_sha512(
        p: &BigUint,
        a: &BigUint,
        b: &BigUint,
        z_signed: i64,
        l_bytes: usize,
        msg: &[u8],
        dst: &[u8],
    ) -> Result<(BigUint, BigUint), String> {
        let z = if z_signed >= 0 {
            BigUint::from(z_signed as u64) % p
        } else {
            sub_m(&BigUint::zero(), &BigUint::from((-z_signed) as u64), p)
        };
        let uniform = expand_message_xmd_sha512(msg, dst, 2 * l_bytes);
        let u0 = BigUint::from_bytes_be(&uniform[..l_bytes]) % p;
        let u1 = BigUint::from_bytes_be(&uniform[l_bytes..2 * l_bytes]) % p;

        let q0 = map_to_curve_sswu_big(p, a, b, &z, &u0);
        let q1 = map_to_curve_sswu_big(p, a, b, &z, &u1);
        ec_add_big(p, a, Some(q0), Some(q1))
            .ok_or_else(|| "RFC 9380 SHA-512 SSWU hash_to_curve produced point at infinity".to_string())
    }

    /// RFC 9380 §6.6.1 Shallue-van de Woestijne `map_to_curve_svdw(u)` for any odd prime p.
    fn map_to_curve_svdw_big(
        p: &BigUint,
        a: &BigUint,
        b: &BigUint,
        z: &BigUint,
        u: &BigUint,
    ) -> (BigUint, BigUint) {
        let one = BigUint::one();
        let two = BigUint::from(2u32);
        let three = BigUint::from(3u32);
        let four = BigUint::from(4u32);
        let leg_exp = (p - &one) >> 1;

        let non_sq: Option<BigUint> = if (p % &four) == three {
            None
        } else {
            let p_minus_one = p - &one;
            let mut ns = two.clone();
            while ns.modpow(&leg_exp, p) != p_minus_one {
                ns += &one;
            }
            Some(ns)
        };

        let g = |x: &BigUint| -> BigUint {
            let x2 = mul_m(x, x, p);
            add_m(&add_m(&mul_m(&x2, x, p), &mul_m(a, x, p), p), b, p)
        };
        let inv0 = |x: &BigUint| -> BigUint {
            let x = x % p;
            if x.is_zero() {
                BigUint::zero()
            } else {
                inv_m(&x, p)
            }
        };
        let is_sq = |x: &BigUint| -> bool {
            let x = x % p;
            x.is_zero() || x.modpow(&leg_exp, p) == one
        };
        let sqrt_p = |x: &BigUint| -> BigUint {
            if let Some(ref ns) = non_sq {
                sqrt_mod_generic(x, p, ns).expect("RFC 9380 SVDW expected quadratic residue")
            } else {
                let sqrt_exp = (p + &one) >> 2;
                (x % p).modpow(&sqrt_exp, p)
            }
        };

        let c1 = g(z);
        let c2 = mul_m(&neg_m(z, p), &inv_m(&two, p), p);
        let t = add_m(&mul_m(&three, &mul_m(z, z, p), p), &mul_m(&four, a, p), p);
        let mut c3 = sqrt_p(&mul_m(&neg_m(&c1, p), &t, p));
        if c3.bit(0) {
            c3 = neg_m(&c3, p);
        }
        let c4 = mul_m(&neg_m(&mul_m(&four, &c1, p), p), &inv_m(&t, p), p);

        let tv1 = mul_m(&mul_m(u, u, p), &c1, p);
        let tv2 = add_m(&one, &tv1, p);
        let tv1 = sub_m(&one, &tv1, p);
        let tv3 = inv0(&mul_m(&tv1, &tv2, p));
        let tv4 = mul_m(&mul_m(&mul_m(u, &tv1, p), &tv3, p), &c3, p);

        let x1 = sub_m(&c2, &tv4, p);
        let e1 = is_sq(&g(&x1));

        let x2 = add_m(&c2, &tv4, p);
        let e2 = is_sq(&g(&x2)) && !e1;

        let x3_base = mul_m(&mul_m(&tv2, &tv2, p), &tv3, p);
        let x3 = add_m(&mul_m(&mul_m(&x3_base, &x3_base, p), &c4, p), z, p);

        let x = if e1 {
            x1
        } else if e2 {
            x2
        } else {
            x3
        };
        let mut y = sqrt_p(&g(&x));
        if u.bit(0) != y.bit(0) {
            y = neg_m(&y, p);
        }
        (x, y)
    }

    /// Full RFC 9380 `hash_to_curve` (XMD:SHA-256 or SHA-512 + SVDW + RO 2-point sum + `[h]P`).
    pub fn hash_to_curve_big_svdw_with_hash(
        c: &crate::big_weierstrass::BigWeierstrassCurve,
        msg: &[u8],
        dst: &[u8],
        use_sha512: bool,
    ) -> Result<(BigUint, BigUint), String> {
        let z = if c.z_signed >= 0 {
            BigUint::from(c.z_signed as u64) % &c.p
        } else {
            sub_m(&BigUint::zero(), &BigUint::from((-c.z_signed) as u64), &c.p)
        };
        let uniform = if use_sha512 {
            expand_message_xmd_sha512(msg, dst, 2 * c.h2c_l_bytes)
        } else {
            expand_message_xmd_sha256(msg, dst, 2 * c.h2c_l_bytes)
        };
        let u0 = BigUint::from_bytes_be(&uniform[..c.h2c_l_bytes]) % &c.p;
        let u1 = BigUint::from_bytes_be(&uniform[c.h2c_l_bytes..2 * c.h2c_l_bytes]) % &c.p;

        let q0 = map_to_curve_svdw_big(&c.p, &c.a, &c.b, &z, &u0);
        let q1 = map_to_curve_svdw_big(&c.p, &c.a, &c.b, &z, &u1);
        let sum = c.add(
            &crate::big_weierstrass::BigPoint::Affine(q0.0, q0.1),
            &crate::big_weierstrass::BigPoint::Affine(q1.0, q1.1),
        );
        let cleared = if c.h > BigUint::one() {
            c.scalar_mul_raw(&sum, &c.h)
        } else {
            sum
        };
        match cleared {
            crate::big_weierstrass::BigPoint::Affine(x, y) => Ok((x, y)),
            crate::big_weierstrass::BigPoint::Inf => {
                Err("RFC 9380 SVDW hash_to_curve produced point at infinity".to_string())
            }
        }
    }

    /// Full RFC 9380 `hash_to_curve` (XMD:SHA-256 + SVDW + RO 2-point sum + `[h]P`) for `ss-128`, `bn-128`, `bn254`.
    pub fn hash_to_curve_big_svdw(
        c: &crate::big_weierstrass::BigWeierstrassCurve,
        msg: &[u8],
        dst: &[u8],
    ) -> Result<(BigUint, BigUint), String> {
        hash_to_curve_big_svdw_with_hash(c, msg, dst, false)
    }

    /// Official RFC 9380 §8.8.1 `BLS12381G1_XMD:SHA-256_SSWU_RO_` returning affine `(48B X, 48B Y)`.
    pub fn hash_to_curve_bls12381_g1(msg: &[u8], dst: &[u8]) -> Result<([u8; 48], [u8; 48]), String> {
        use bls12_381::hash_to_curve::{ExpandMsgXmd, HashToCurve};
        use bls12_381::{G1Affine, G1Projective};
        let proj = <G1Projective as HashToCurve<ExpandMsgXmd<Sha256>>>::hash_to_curve([msg], dst);
        let aff = G1Affine::from(proj);
        if bool::from(aff.is_identity()) {
            return Err("BLS12-381 G1 RFC 9380 hash_to_curve produced identity".to_string());
        }
        let uncomp = aff.to_uncompressed();
        let bytes = uncomp.as_ref();
        // Top 3 flag bits are 0 for non-infinity uncompressed G1Affine (96B: 48B X || 48B Y)
        let mut xb = [0u8; 48];
        let mut yb = [0u8; 48];
        xb.copy_from_slice(&bytes[0..48]);
        yb.copy_from_slice(&bytes[48..96]);
        Ok((xb, yb))
    }

    /// Exact RFC 9380 §8.5 `edwards25519_XMD:SHA-512_ELL2_RO_` (Elligator 2 on Curve25519 +
    /// rational map to twisted Edwards + cofactor clearing [8]P).
    pub fn hash_to_curve_edwards25519(msg: &[u8], dst: &[u8]) -> Result<EdwardsPoint, String> {
        // p = 2^255 - 19
        let p = BigUint::parse_bytes(
            b"7fffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffed",
            16,
        )
        .unwrap();
        let one = BigUint::one();
        let two = BigUint::from(2u32);
        let j = BigUint::from(486662u32);

        // RFC 9380 Appendix F.3 constants for curve25519 / edwards25519:
        let c1 = (&p + BigUint::from(3u32)) >> 3; // (p + 3) / 8
        let c2 = two.modpow(&c1, &p); // 2^((p+3)/8)
        let c3 = two.modpow(&((&p - &one) >> 2), &p); // sqrt(-1) = 2^((p-1)/4) mod p
        let c4 = (&p - BigUint::from(5u32)) >> 3; // (p - 5) / 8
        // Even square root of -486664 mod p (RFC 9380 §4.1 / Appendix F.3)
        let neg_486664 = &p - BigUint::from(486664u32);
        let mut c1_ed = {
            let r = neg_486664.modpow(&c1, &p);
            if mul_m(&r, &r, &p) == neg_486664 {
                r
            } else {
                mul_m(&r, &c3, &p)
            }
        };
        if c1_ed.bit(0) {
            c1_ed = &p - &c1_ed;
        }

        let map_one = |u: &BigUint| -> Result<EdwardsPoint, String> {
            // map_to_curve_elligator2_curve25519 (RFC 9380 Appendix F.3)
            let tv1 = mul_m(&two, &mul_m(u, u, &p), &p);
            let xd = add_m(&tv1, &one, &p);
            let x1n = neg_m(&j, &p);
            let tv2 = mul_m(&xd, &xd, &p);
            let gxd = mul_m(&tv2, &xd, &p);
            let gx1 = mul_m(
                &add_m(&mul_m(&mul_m(&tv1, &j, &p), &x1n, &p), &tv2, &p),
                &x1n,
                &p,
            );
            let tv3_sq = mul_m(&gxd, &gxd, &p);
            let tv2_4 = mul_m(&tv3_sq, &tv3_sq, &p);
            let tv3 = mul_m(&mul_m(&tv3_sq, &gxd, &p), &gx1, &p);
            let tv2_7 = mul_m(&tv2_4, &tv3, &p);
            let y11 = mul_m(&tv2_7.modpow(&c4, &p), &tv3, &p);
            let y12 = mul_m(&y11, &c3, &p);
            let e1 = mul_m(&mul_m(&y11, &y11, &p), &gxd, &p) == gx1;
            let y1 = if e1 { y11.clone() } else { y12 };
            let x2n = mul_m(&x1n, &tv1, &p);
            let y21 = mul_m(&mul_m(&y11, u, &p), &c2, &p);
            let y22 = mul_m(&y21, &c3, &p);
            let gx2 = mul_m(&gx1, &tv1, &p);
            let e2 = mul_m(&mul_m(&y21, &y21, &p), &gxd, &p) == gx2;
            let y2 = if e2 { y21 } else { y22 };
            let e3 = mul_m(&mul_m(&y1, &y1, &p), &gxd, &p) == gx1;
            let x_mn = if e3 { x1n } else { x2n };
            let mut y_mn = if e3 { y1 } else { y2 };
            let e4 = y_mn.bit(0);
            if e3 ^ e4 {
                y_mn = neg_m(&y_mn, &p);
            }

            // Rational map Curve25519 -> Edwards25519 (RFC 9380 §8.5)
            // y_md = 1
            let mut xn = mul_m(&x_mn, &c1_ed, &p);
            let mut xd_ed = mul_m(&xd, &y_mn, &p);
            let mut yn = sub_m(&x_mn, &xd, &p);
            let mut yd = add_m(&x_mn, &xd, &p);
            if mul_m(&xd_ed, &yd, &p).is_zero() {
                xn = BigUint::zero();
                xd_ed = one.clone();
                yn = one.clone();
                yd = one.clone();
            }
            let x_ed = mul_m(&xn, &inv_m(&xd_ed, &p), &p);
            let y_ed = mul_m(&yn, &inv_m(&yd, &p), &p);

            // Encode Edwards compressed point (little-endian y with x's parity in bit 255)
            let y_le = y_ed.to_bytes_le();
            let mut comp = [0u8; 32];
            comp[..y_le.len()].copy_from_slice(&y_le);
            if x_ed.bit(0) {
                comp[31] |= 0x80;
            }
            CompressedEdwardsY(comp)
                .decompress()
                .ok_or_else(|| "RFC 9380 edwards25519 mapped point failed decompression".to_string())
        };

        // hash_to_field with L = 48, count = 2, SHA-512
        let uniform = expand_message_xmd_sha512(msg, dst, 96);
        let u0 = BigUint::from_bytes_be(&uniform[..48]) % &p;
        let u1 = BigUint::from_bytes_be(&uniform[48..96]) % &p;
        let q0 = map_one(&u0)?;
        let q1 = map_one(&u1)?;
        Ok((q0 + q1).mul_by_cofactor())
    }
}

#[cfg(feature = "full-curves")]
pub use full_curves_h2c::{
    hash_to_curve_big_sswu, hash_to_curve_big_sswu_sha512, hash_to_curve_big_sswu_with_cofactor,
    hash_to_curve_big_svdw, hash_to_curve_big_svdw_with_hash, hash_to_curve_bls12381_g1,
    hash_to_curve_edwards25519,
};

#[cfg(all(test, feature = "full-curves"))]
mod tests {
    use super::*;
    use k256::elliptic_curve::hash2curve::{ExpandMsgXmd, GroupDigest};
    use k256::elliptic_curve::sec1::ToEncodedPoint as _;

    #[test]
    fn test_official_rfc9380_appendix_j_vectors_all_4_production_suites() {
        // 1. P256_XMD:SHA-256_SSWU_RO_ ("abc") — verify BOTH RustCrypto NistP256 AND our generic hash_to_curve_big_sswu!
        let p256_dst = b"QUUX-V01-CS02-with-P256_XMD:SHA-256_SSWU_RO_";
        let expected_p256 = "020bb8b87485551aa43ed54f009230450b492fead5f1cc91658775dac4a3388a0f";
        let pt_p256 = p256::NistP256::hash_from_bytes::<ExpandMsgXmd<Sha256>>(&[b"abc"], &[p256_dst])
            .unwrap()
            .to_affine();
        assert_eq!(hex::encode(pt_p256.to_encoded_point(true).as_bytes()), expected_p256);

        // Verify our generic BigUint SSWU matches official RFC 9380 P-256 bit-for-bit!
        let p256_p = BigUint::parse_bytes(
            b"ffffffff00000001000000000000000000000000ffffffffffffffffffffffff",
            16,
        )
        .unwrap();
        let p256_a = &p256_p - BigUint::from(3u32);
        let p256_b = BigUint::parse_bytes(
            b"5ac635d8aa3a93e7b3ebbd55769886bc651d06b0cc53b0f63bce3c3e27d2604b",
            16,
        )
        .unwrap();
        let (gx, gy) = hash_to_curve_big_sswu(&p256_p, &p256_a, &p256_b, -10, 48, b"abc", p256_dst).unwrap();
        let mut comp = vec![if gy.bit(0) { 0x03u8 } else { 0x02u8 }];
        let xb = gx.to_bytes_be();
        comp.extend(std::iter::repeat_n(0u8, 32 - xb.len()));
        comp.extend_from_slice(&xb);
        assert_eq!(hex::encode(comp), expected_p256);

        // 2. P384_XMD:SHA-384_SSWU_RO_ ("abc")
        let p384_dst = b"QUUX-V01-CS02-with-P384_XMD:SHA-384_SSWU_RO_";
        let expected_p384 = "02e02fc1a5f44a7519419dd314e29863f30df55a514da2d655775a81d413003c4d4e7fd59af0826dfaad4200ac6f60abe1";
        let pt_p384 = p384::NistP384::hash_from_bytes::<ExpandMsgXmd<sha2::Sha384>>(&[b"abc"], &[p384_dst])
            .unwrap()
            .to_affine();
        assert_eq!(hex::encode(pt_p384.to_encoded_point(true).as_bytes()), expected_p384);

        // 3. secp256k1_XMD:SHA-256_SSWU_RO_ ("abc")
        let k256_dst = b"QUUX-V01-CS02-with-secp256k1_XMD:SHA-256_SSWU_RO_";
        let expected_k256 = "023377e01eab42db296b512293120c6cee72b6ecf9f9205760bd9ff11fb3cb2c4b";
        let pt_k256 = k256::Secp256k1::hash_from_bytes::<ExpandMsgXmd<Sha256>>(&[b"abc"], &[k256_dst])
            .unwrap()
            .to_affine();
        assert_eq!(hex::encode(pt_k256.to_encoded_point(true).as_bytes()), expected_k256);

        // 4. edwards25519_XMD:SHA-512_ELL2_RO_ ("abc")
        let ed_dst = b"QUUX-V01-CS02-with-edwards25519_XMD:SHA-512_ELL2_RO_";
        let expected_ed = "31558a26887f23fb8218f143e69d5f0af2e7831130bd5b432ef23883b895839a";
        let pt_ed = hash_to_curve_edwards25519(b"abc", ed_dst).unwrap();
        assert_eq!(hex::encode(pt_ed.compress().to_bytes()), expected_ed);

        // 5. P521_XMD:SHA-512_SSWU_RO_ ("abc")
        let p521_c = crate::big_weierstrass::BigWeierstrassCurve::for_curve(CurveId::P521).unwrap();
        let p521_dst = b"QUUX-V01-CS02-with-P521_XMD:SHA-512_SSWU_RO_";
        let (x521, y521) =
            hash_to_curve_big_sswu_sha512(&p521_c.p, &p521_c.a, &p521_c.b, -4, 98, b"abc", p521_dst)
                .unwrap();
        let mut comp521 = vec![if y521.bit(0) { 0x03u8 } else { 0x02u8 }];
        comp521.extend_from_slice(&p521_c.encode_coord(&x521));
        assert_eq!(
            hex::encode(comp521),
            "03002f89a1677b28054b50d15e1f81ed6669b5a2158211118ebdef8a6efc77f8ccaa528f698214e4340155abc1fa08f8f613ef14a043717503d57e267d57155cf784a4"
        );
    }
}
