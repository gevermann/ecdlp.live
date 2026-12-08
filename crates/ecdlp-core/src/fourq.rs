//! Pure-BigUint FourQ (Costello & Longa, ASIACRYPT 2015) implementation (feature = "full-curves"):
//! - Base field GF(p^2) with Mersenne prime p = 2^127 - 1, i^2 = -1
//! - Twisted Edwards curve -x^2 + y^2 = 1 + d*x^2*y^2 (#E = 392 * N, 246-bit prime N)
//! - Complete extended projective addition (HWCD 2008, a = -1, d non-square)
//! - Exact Microsoft FourQlib 32-byte canonical point encoding & hardened strict decoding
//! - IETF RFC 9380 §6.7.1 `FOURQ_XMD:SHA-512_ELL2_RO_` (L = 32, Z = 2 + i, [392]P cofactor clear)
//! - Strict anti-malleable SchnorrQ signing & cofactorless verification (0 <= S < N, [S]G + [h]A == R)

use crate::h2c::expand_message_xmd_sha512;
use num_bigint::BigUint;
use num_traits::{One, Zero};
use sha2::{Digest, Sha512};

pub type Fp2 = (BigUint, BigUint);
pub type FourQPoint = (Fp2, Fp2);

#[derive(Clone)]
struct FourQExt {
    x: Fp2,
    y: Fp2,
    z: Fp2,
    t: Fp2,
}

fn from_hex(h: &str) -> BigUint {
    BigUint::parse_bytes(h.as_bytes(), 16).expect("valid hex")
}

/// Mersenne prime p = 2^127 - 1
pub fn field_p() -> BigUint {
    from_hex("7fffffffffffffffffffffffffffffff")
}

/// 246-bit prime subgroup order N (#E(GF(p^2)) = 392 * N)
pub fn order_n() -> BigUint {
    from_hex("0029cbc14e5e0a72f05397829cbc14e5dfbd004dfe0f79992fb2540ec7768ce7")
}

/// Twisted Edwards non-square parameter d = d0 + d1*i over GF(p^2)
pub fn param_d() -> Fp2 {
    (
        from_hex("00000000000000e40000000000000142"),
        from_hex("5e472f846657e0fcb3821488f1fc0c8d"),
    )
}

/// Canonical Microsoft FourQlib basepoint G = (Gx, Gy) in E(GF(p^2))[N]
pub fn basepoint() -> FourQPoint {
    (
        (
            from_hex("1a3472237c2fb305286592ad7b3833aa"),
            from_hex("1e1f553f2878aa9c96869fb360ac77f6"),
        ),
        (
            from_hex("0e3fee9ba120785ab924a2462bcbb287"),
            from_hex("6e1c4af8630e024249a7c344844c8b5c"),
        ),
    )
}

fn add_p(a: &BigUint, b: &BigUint, p: &BigUint) -> BigUint {
    (a + b) % p
}

fn sub_p(a: &BigUint, b: &BigUint, p: &BigUint) -> BigUint {
    let a = a % p;
    let b = b % p;
    if a >= b { a - b } else { p + a - b }
}

fn neg_p(a: &BigUint, p: &BigUint) -> BigUint {
    let a = a % p;
    if a.is_zero() { BigUint::zero() } else { p - a }
}

fn mul_p(a: &BigUint, b: &BigUint, p: &BigUint) -> BigUint {
    (a * b) % p
}

fn inv_p(a: &BigUint, p: &BigUint) -> Option<BigUint> {
    let a = a % p;
    if a.is_zero() {
        return None;
    }
    Some(a.modpow(&(p - BigUint::from(2u32)), p))
}

fn f2_zero() -> Fp2 {
    (BigUint::zero(), BigUint::zero())
}

fn f2_one() -> Fp2 {
    (BigUint::one(), BigUint::zero())
}

fn f2_is_zero(a: &Fp2) -> bool {
    a.0.is_zero() && a.1.is_zero()
}

fn f2_add(a: &Fp2, b: &Fp2, p: &BigUint) -> Fp2 {
    (add_p(&a.0, &b.0, p), add_p(&a.1, &b.1, p))
}

fn f2_sub(a: &Fp2, b: &Fp2, p: &BigUint) -> Fp2 {
    (sub_p(&a.0, &b.0, p), sub_p(&a.1, &b.1, p))
}

fn f2_neg(a: &Fp2, p: &BigUint) -> Fp2 {
    (neg_p(&a.0, p), neg_p(&a.1, p))
}

fn f2_mul(a: &Fp2, b: &Fp2, p: &BigUint) -> Fp2 {
    let t0 = sub_p(&mul_p(&a.0, &b.0, p), &mul_p(&a.1, &b.1, p), p);
    let t1 = add_p(&mul_p(&a.0, &b.1, p), &mul_p(&a.1, &b.0, p), p);
    (t0, t1)
}

fn f2_sq(a: &Fp2, p: &BigUint) -> Fp2 {
    let t0 = sub_p(&mul_p(&a.0, &a.0, p), &mul_p(&a.1, &a.1, p), p);
    let t1 = mul_p(&BigUint::from(2u32), &mul_p(&a.0, &a.1, p), p);
    (t0, t1)
}

fn f2_inv(a: &Fp2, p: &BigUint) -> Option<Fp2> {
    let norm = add_p(&mul_p(&a.0, &a.0, p), &mul_p(&a.1, &a.1, p), p);
    let inv = inv_p(&norm, p)?;
    Some((mul_p(&a.0, &inv, p), mul_p(&neg_p(&a.1, p), &inv, p)))
}

fn f2_sqrt(a: &Fp2, p: &BigUint) -> Option<Fp2> {
    if f2_is_zero(a) {
        return Some(f2_zero());
    }
    let exp = (p + BigUint::one()) >> 2; // 2^125
    if a.1.is_zero() {
        let r = a.0.modpow(&exp, p);
        if mul_p(&r, &r, p) == a.0 {
            return Some((r, BigUint::zero()));
        }
        let neg_a0 = neg_p(&a.0, p);
        let r2 = neg_a0.modpow(&exp, p);
        if mul_p(&r2, &r2, p) == neg_a0 {
            return Some((BigUint::zero(), r2));
        }
        return None;
    }
    let norm = add_p(&mul_p(&a.0, &a.0, p), &mul_p(&a.1, &a.1, p), p);
    let alpha = norm.modpow(&exp, p);
    if mul_p(&alpha, &alpha, p) != norm {
        return None;
    }
    let inv2 = (p + BigUint::one()) >> 1;
    let mut delta = mul_p(&add_p(&a.0, &alpha, p), &inv2, p);
    let mut x0 = delta.modpow(&exp, p);
    if mul_p(&x0, &x0, p) != delta {
        delta = mul_p(&sub_p(&a.0, &alpha, p), &inv2, p);
        x0 = delta.modpow(&exp, p);
        if mul_p(&x0, &x0, p) != delta {
            return None;
        }
    }
    let two_x0 = add_p(&x0, &x0, p);
    let inv_2x0 = inv_p(&two_x0, p)?;
    let x1 = mul_p(&a.1, &inv_2x0, p);
    let res = (x0, x1);
    if f2_sq(&res, p) == *a {
        Some(res)
    } else {
        None
    }
}

fn to_ext(pt: &FourQPoint, p: &BigUint) -> FourQExt {
    FourQExt {
        x: pt.0.clone(),
        y: pt.1.clone(),
        z: f2_one(),
        t: f2_mul(&pt.0, &pt.1, p),
    }
}

fn to_aff(pt: &FourQExt, p: &BigUint) -> FourQPoint {
    let iz = f2_inv(&pt.z, p).expect("complete FourQ Z != 0");
    (f2_mul(&pt.x, &iz, p), f2_mul(&pt.y, &iz, p))
}

fn ext_id() -> FourQExt {
    FourQExt {
        x: f2_zero(),
        y: f2_one(),
        z: f2_one(),
        t: f2_zero(),
    }
}

fn ext_add(p1: &FourQExt, p2: &FourQExt, two_d: &Fp2, p: &BigUint) -> FourQExt {
    let two = (BigUint::from(2u32), BigUint::zero());
    let a = f2_mul(&f2_sub(&p1.y, &p1.x, p), &f2_sub(&p2.y, &p2.x, p), p);
    let b = f2_mul(&f2_add(&p1.y, &p1.x, p), &f2_add(&p2.y, &p2.x, p), p);
    let c = f2_mul(two_d, &f2_mul(&p1.t, &p2.t, p), p);
    let d = f2_mul(&two, &f2_mul(&p1.z, &p2.z, p), p);
    let e = f2_sub(&b, &a, p);
    let f = f2_sub(&d, &c, p);
    let g = f2_add(&d, &c, p);
    let h = f2_add(&b, &a, p);
    FourQExt {
        x: f2_mul(&e, &f, p),
        y: f2_mul(&g, &h, p),
        z: f2_mul(&f, &g, p),
        t: f2_mul(&e, &h, p),
    }
}

pub fn fourq_add(p1: &FourQPoint, p2: &FourQPoint) -> FourQPoint {
    let p = field_p();
    let d = param_d();
    let two_d = f2_add(&d, &d, &p);
    let sum = ext_add(&to_ext(p1, &p), &to_ext(p2, &p), &two_d, &p);
    to_aff(&sum, &p)
}

pub fn fourq_scalar_mul(pt: &FourQPoint, scalar: &BigUint) -> FourQPoint {
    let p = field_p();
    let d = param_d();
    let two_d = f2_add(&d, &d, &p);
    let mut k = scalar.clone();
    let mut acc = ext_id();
    let mut cur = to_ext(pt, &p);
    while !k.is_zero() {
        if k.bit(0) {
            acc = ext_add(&acc, &cur, &two_d, &p);
        }
        cur = ext_add(&cur, &cur, &two_d, &p);
        k >>= 1;
    }
    to_aff(&acc, &p)
}

pub fn is_identity(pt: &FourQPoint) -> bool {
    f2_is_zero(&pt.0) && pt.1 == f2_one()
}

pub fn is_on_curve(pt: &FourQPoint) -> bool {
    let p = field_p();
    if pt.0 .0 >= p || pt.0 .1 >= p || pt.1 .0 >= p || pt.1 .1 >= p {
        return false;
    }
    let d = param_d();
    let x2 = f2_sq(&pt.0, &p);
    let y2 = f2_sq(&pt.1, &p);
    let lhs = f2_sub(&y2, &x2, &p);
    let rhs = f2_add(&f2_one(), &f2_mul(&d, &f2_mul(&x2, &y2, &p), &p), &p);
    lhs == rhs
}

pub fn is_prime_order_point(pt: &FourQPoint) -> bool {
    if !is_on_curve(pt) || is_identity(pt) {
        return false;
    }
    if is_identity(&fourq_scalar_mul(pt, &BigUint::from(392u32))) {
        return false;
    }
    is_identity(&fourq_scalar_mul(pt, &order_n()))
}

fn to_le_fixed<const N: usize>(v: &BigUint) -> [u8; N] {
    let raw = v.to_bytes_le();
    assert!(raw.len() <= N);
    let mut out = [0u8; N];
    out[..raw.len()].copy_from_slice(&raw);
    out
}

pub fn encode_field_elem(el: &Fp2) -> [u8; 32] {
    let mut out = [0u8; 32];
    out[..16].copy_from_slice(&to_le_fixed::<16>(&el.0));
    out[16..32].copy_from_slice(&to_le_fixed::<16>(&el.1));
    out
}

fn sign_bit(x: &Fp2) -> u8 {
    let v = if x.0.is_zero() { &x.1 } else { &x.0 };
    if v.bit(126) { 1 } else { 0 }
}

pub fn encode_point(pt: &FourQPoint) -> [u8; 32] {
    let mut out = encode_field_elem(&pt.1);
    if sign_bit(&pt.0) == 1 {
        out[31] |= 0x80;
    }
    out
}

pub fn decode_point_strict(bytes: &[u8]) -> Result<FourQPoint, String> {
    if bytes.len() != 32 {
        return Err(format!("Expected 32-byte canonical FourQ point, got {} bytes", bytes.len()));
    }
    if (bytes[15] & 0x80) != 0 {
        return Err("Non-canonical FourQ point rejected (bit 127 must be 0)".to_string());
    }
    let p = field_p();
    let d = param_d();
    let sign = bytes[31] >> 7;
    let y0 = BigUint::from_bytes_le(&bytes[..16]);
    let mut y1_arr = [0u8; 16];
    y1_arr.copy_from_slice(&bytes[16..32]);
    y1_arr[15] &= 0x7f;
    let y1 = BigUint::from_bytes_le(&y1_arr);
    if y0 >= p || y1 >= p {
        return Err("Non-canonical FourQ coordinate rejected (y0 or y1 >= 2^127 - 1)".to_string());
    }
    let y = (y0, y1);
    let y2 = f2_sq(&y, &p);
    let u = f2_sub(&y2, &f2_one(), &p);
    let v = f2_add(&f2_mul(&d, &y2, &p), &f2_one(), &p);
    let inv_v = f2_inv(&v, &p).ok_or_else(|| "Invalid FourQ point denominator".to_string())?;
    let x2 = f2_mul(&u, &inv_v, &p);
    let x_root = f2_sqrt(&x2, &p).ok_or_else(|| "FourQ compressed point is not on the curve".to_string())?;
    if f2_is_zero(&x_root) && sign == 1 {
        return Err("Non-canonical FourQ point rejected (x == 0 with sign bit 1)".to_string());
    }
    let x = if sign_bit(&x_root) == sign {
        x_root
    } else {
        f2_neg(&x_root, &p)
    };
    let pt = (x, y);
    if !is_on_curve(&pt) {
        return Err("Decoded FourQ point failed curve equation".to_string());
    }
    Ok(pt)
}

fn sgn0_f2(a: &Fp2) -> u8 {
    let v = if !a.0.is_zero() { &a.0 } else { &a.1 };
    if v.bit(0) { 1 } else { 0 }
}

fn map_to_curve_elligator2_fourq(u_in: &Fp2, p: &BigUint) -> Result<FourQPoint, String> {
    let d = param_d();
    let two = (BigUint::from(2u32), BigUint::zero());
    let neg_four = (p - BigUint::from(4u32), BigUint::zero());
    let inv_one_plus_d = f2_inv(&f2_add(&f2_one(), &d, p), p).unwrap();
    let j = f2_mul(&two, &f2_mul(&f2_sub(&f2_one(), &d, p), &inv_one_plus_d, p), p);
    let k = f2_mul(&neg_four, &inv_one_plus_d, p);
    let inv_k = f2_inv(&k, p).unwrap();
    let c1 = f2_mul(&j, &inv_k, p);
    let c2 = f2_sq(&inv_k, p);
    let z: Fp2 = (BigUint::from(2u32), BigUint::one());

    let tv1 = f2_mul(&z, &f2_sq(u_in, p), p);
    let denom = f2_add(&f2_one(), &tv1, p);
    let Some(inv_denom) = f2_inv(&denom, p) else {
        return Ok((f2_zero(), f2_one()));
    };
    let x1 = f2_mul(&f2_neg(&c1, p), &inv_denom, p);
    let x1_sq = f2_sq(&x1, p);
    let gx1 = f2_add(
        &f2_mul(&x1, &x1_sq, p),
        &f2_add(&f2_mul(&c1, &x1_sq, p), &f2_mul(&c2, &x1, p), p),
        p,
    );
    let x2 = f2_sub(&f2_neg(&x1, p), &c1, p);
    let x2_sq = f2_sq(&x2, p);
    let gx2 = f2_add(
        &f2_mul(&x2, &x2_sq, p),
        &f2_add(&f2_mul(&c1, &x2_sq, p), &f2_mul(&c2, &x2, p), p),
        p,
    );

    let (ux, vy) = if let Some(y1) = f2_sqrt(&gx1, p) {
        let vy = if sgn0_f2(&y1) == 0 { y1 } else { f2_neg(&y1, p) };
        (x1, vy)
    } else if let Some(y2) = f2_sqrt(&gx2, p) {
        let vy = if sgn0_f2(&y2) == 1 { y2 } else { f2_neg(&y2, p) };
        (x2, vy)
    } else {
        return Err("RFC 9380 Elligator 2 invariant violated on FourQ".to_string());
    };

    let s = f2_mul(&k, &ux, p);
    let t = f2_mul(&k, &vy, p);
    let s_plus_1 = f2_add(&s, &f2_one(), p);
    let (Some(inv_t), Some(inv_s1)) = (f2_inv(&t, p), f2_inv(&s_plus_1, p)) else {
        return Ok((f2_zero(), f2_one()));
    };
    Ok((f2_mul(&s, &inv_t, p), f2_mul(&f2_sub(&s, &f2_one(), p), &inv_s1, p)))
}

/// RFC 9380 §6.7.1 `FOURQ_XMD:SHA-512_ELL2_RO_` with [392]P cofactor clearing.
pub fn hash_to_curve_fourq(msg: &[u8], dst: &[u8]) -> Result<FourQPoint, String> {
    let p = field_p();
    let uniform = expand_message_xmd_sha512(msg, dst, 128);
    let u0 = (
        BigUint::from_bytes_be(&uniform[0..32]) % &p,
        BigUint::from_bytes_be(&uniform[32..64]) % &p,
    );
    let u1 = (
        BigUint::from_bytes_be(&uniform[64..96]) % &p,
        BigUint::from_bytes_be(&uniform[96..128]) % &p,
    );
    let q0 = map_to_curve_elligator2_fourq(&u0, &p)?;
    let q1 = map_to_curve_elligator2_fourq(&u1, &p)?;
    let q_sum = fourq_add(&q0, &q1);
    let q_cleared = fourq_scalar_mul(&q_sum, &BigUint::from(392u32));
    if is_identity(&q_cleared) || q_cleared == basepoint() {
        return Err("derived FourQ point is identity or generator".to_string());
    }
    if !is_prime_order_point(&q_cleared) {
        return Err("derived FourQ point failed prime-order subgroup check".to_string());
    }
    Ok(q_cleared)
}

fn schnorrq_challenge_scalar(r_bytes: &[u8], pub_bytes: &[u8], msg: &[u8]) -> BigUint {
    let mut h = Sha512::new();
    h.update(r_bytes);
    h.update(pub_bytes);
    h.update(msg);
    let digest = h.finalize();
    // Exact FourQlib low-32B LE transcript reduction mod N
    BigUint::from_bytes_le(&digest[..32]) % order_n()
}

/// Deterministic FourQlib-compatible SchnorrQ signing from recovered scalar `a` (1 <= a < N).
pub fn sign_scalar_fourq(scalar_be_bytes: &[u8], msg: &[u8]) -> Result<[u8; 64], String> {
    let n = order_n();
    let a = BigUint::from_bytes_be(scalar_be_bytes) % &n;
    if a.is_zero() {
        return Err("FourQ scalar must be non-zero mod N".to_string());
    }
    let g = basepoint();
    let pub_pt = fourq_scalar_mul(&g, &a);
    let pub_bytes = encode_point(&pub_pt);

    let mut nh = Sha512::new();
    nh.update(b"ecdlp.live:v1:fourq-schnorrq-nonce:");
    nh.update(to_le_fixed::<32>(&a));
    nh.update(msg);
    let nonce_digest = nh.finalize();
    let r = BigUint::from_bytes_le(&nonce_digest) % &n;
    if r.is_zero() {
        return Err("FourQ nonce scalar must be non-zero mod N".to_string());
    }
    let r_pt = fourq_scalar_mul(&g, &r);
    let r_bytes = encode_point(&r_pt);

    let h = schnorrq_challenge_scalar(&r_bytes, &pub_bytes, msg);
    let ha = (&h * &a) % &n;
    let s = if r >= ha { &r - &ha } else { &n + &r - &ha };

    let mut sig = [0u8; 64];
    sig[..32].copy_from_slice(&r_bytes);
    sig[32..64].copy_from_slice(&to_le_fixed::<32>(&s));
    Ok(sig)
}

/// Strict anti-malleable cofactorless SchnorrQ verification: [S]G + [h]A == R, 0 <= S < N, torsion-free A & R.
pub fn verify_strict_schnorrq(pub_bytes: &[u8], msg: &[u8], sig_bytes: &[u8]) -> Result<bool, String> {
    if sig_bytes.len() != 64 {
        return Err(format!(
            "Expected canonical 64-byte SchnorrQ R||S signature, got {} bytes",
            sig_bytes.len()
        ));
    }
    let n = order_n();
    let r_bytes = &sig_bytes[..32];
    let s_bytes = &sig_bytes[32..64];
    let s = BigUint::from_bytes_le(s_bytes);
    if s >= n {
        return Err("Non-canonical SchnorrQ scalar S >= N rejected (malleability protection requires 0 <= S < N)".to_string());
    }
    let a_pt = decode_point_strict(pub_bytes)?;
    if !is_prime_order_point(&a_pt) {
        return Err("Non-prime-order FourQ public key rejected (cofactor 392 torsion protection)".to_string());
    }
    let r_pt = decode_point_strict(r_bytes)?;
    if !is_prime_order_point(&r_pt) {
        return Err("Non-prime-order SchnorrQ R point rejected (torsion malleability protection)".to_string());
    }
    let h = schnorrq_challenge_scalar(r_bytes, pub_bytes, msg);
    let r_check = fourq_add(&fourq_scalar_mul(&basepoint(), &s), &fourq_scalar_mul(&a_pt, &h));
    Ok(r_check == r_pt && encode_point(&r_check) == r_bytes)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_fourq_golden_h2c_and_schnorrq_strict_verification() {
        let g = basepoint();
        assert!(is_on_curve(&g));
        assert!(is_prime_order_point(&g));
        let g_enc = encode_point(&g);
        assert_eq!(
            hex::encode(g_enc),
            "87b2cb2b46a224b95a7820a19bee3f0e5c8b4c8444c3a74942020e63f84a1c6e"
        );
        assert_eq!(decode_point_strict(&g_enc).unwrap(), g);

        // Golden RFC 9380 H2C parity check against Python/TS
        let rand = hex::decode("d4d4d8ddd26e605073576945d3d7601fe0fd1030a640502b3d7f777345f6bfe1").unwrap();
        let mut msg = b"ecdlp.live:v1:round:34570612:".to_vec();
        msg.extend_from_slice(&rand);
        let q = hash_to_curve_fourq(&msg, b"ECDLP.LIVE-V1-with-FOURQ_XMD:SHA-512_ELL2_RO_").unwrap();
        assert_eq!(
            hex::encode(encode_point(&q)),
            "d817795b7fe91400b4680ee31b0ddf6f5ae7ba455c67977ca499524ca7c65f55"
        );

        // Sign & strict verify roundtrip
        let sk_bytes = hex::decode("00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff").unwrap();
        let a = BigUint::from_bytes_be(&sk_bytes) % order_n();
        let pub_bytes = encode_point(&fourq_scalar_mul(&g, &a));
        let canon_msg = b"ecdlp.live|v1|fourq|34570612|alice";
        let sig = sign_scalar_fourq(&sk_bytes, canon_msg).unwrap();
        assert!(verify_strict_schnorrq(&pub_bytes, canon_msg, &sig).unwrap());

        // Reject S + N malleability (even though S + N < 2^246!)
        let s_orig = BigUint::from_bytes_le(&sig[32..64]);
        let s_plus_n = &s_orig + order_n();
        if s_plus_n.bits() <= 246 {
            let mut malleable = sig;
            malleable[32..64].copy_from_slice(&to_le_fixed::<32>(&s_plus_n));
            assert!(verify_strict_schnorrq(&pub_bytes, canon_msg, &malleable).is_err());
        }

        // Reject bit 127 set on R
        let mut bad_bit127 = sig;
        bad_bit127[15] |= 0x80;
        assert!(verify_strict_schnorrq(&pub_bytes, canon_msg, &bad_bit127).is_err());
    }
}
