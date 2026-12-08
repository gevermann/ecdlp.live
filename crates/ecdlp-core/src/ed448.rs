//! Pure-BigUint Ed448 / Curve448 Goldilocks implementation (feature = "full-curves"):
//! - IETF RFC 8032 §5.2 PureEd448 (57B canonical pubkey, 114B sig, SHAKE256, strict cofactorless verify)
//! - IETF RFC 7748 §4.2 4-isogeny to X448 Montgomery u-coordinate: u = y^2 / x^2 mod p (56B LE)
//! - IETF RFC 9380 §8.6 `edwards448_XOF:SHAKE256_ELL2_RO_` (Elligator 2 on Curve448 + rational map + [4]P)

use num_bigint::BigUint;
use num_traits::{One, Zero};
use sha3::digest::{ExtendableOutput, Update, XofReader};
use sha3::Shake256;

const DOM4_PURE_EMPTY_CTX: &[u8] = b"SigEd448\x00\x00";

fn from_hex(h: &str) -> BigUint {
    BigUint::parse_bytes(h.as_bytes(), 16).expect("valid hex")
}

/// Goldilocks prime p = 2^448 - 2^224 - 1
pub fn field_p() -> BigUint {
    from_hex("fffffffffffffffffffffffffffffffffffffffffffffffffffffffeffffffffffffffffffffffffffffffffffffffffffffffffffffffff")
}

/// Prime subgroup order L (446 bits, cofactor h = 4)
pub fn order_l() -> BigUint {
    from_hex("3fffffffffffffffffffffffffffffffffffffffffffffffffffffff7cca23e9c44edb49aed63690216cc2728dc58f552378c292ab5844f3")
}

/// Untwisted Edwards parameter d = -39081 mod p
fn param_d(p: &BigUint) -> BigUint {
    p - BigUint::from(39081u32)
}

/// Canonical RFC 8032 §5.2 basepoint B = (Bx, By)
pub fn basepoint() -> (BigUint, BigUint) {
    (
        from_hex("4f1970c66bed0ded221d15a622bf36da9e146570470f1767ea6de324a3d3a46412ae1af72ab66511433b80e18b00938e2626a82bc70cc05e"),
        from_hex("693f46716eb6bc248876203756c9c7624bea73736ca3984087789c1e05a0c2d73ad3ff1ce67c39c4fdbd132c4ed7c8ad9808795bf230fa14"),
    )
}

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

fn inv_m(a: &BigUint, p: &BigUint) -> Option<BigUint> {
    let a = a % p;
    if a.is_zero() {
        return None;
    }
    Some(a.modpow(&(p - BigUint::from(2u32)), p))
}

fn shake256_bytes(parts: &[&[u8]], out_len: usize) -> Vec<u8> {
    let mut h = Shake256::default();
    for part in parts {
        h.update(part);
    }
    let mut out = vec![0u8; out_len];
    let mut reader = h.finalize_xof();
    reader.read(&mut out);
    out
}

/// Complete affine Edwards addition on x^2 + y^2 = 1 + d*x^2*y^2 mod p (d = -39081 is non-square).
pub fn ed448_add(
    p1: &(BigUint, BigUint),
    p2: &(BigUint, BigUint),
    p: &BigUint,
    d: &BigUint,
) -> (BigUint, BigUint) {
    let one = BigUint::one();
    let (x1, y1) = p1;
    let (x2, y2) = p2;
    let x1x2 = mul_m(x1, x2, p);
    let y1y2 = mul_m(y1, y2, p);
    let x1y2 = mul_m(x1, y2, p);
    let y1x2 = mul_m(y1, x2, p);
    let dxxyy = mul_m(d, &mul_m(&x1x2, &y1y2, p), p);

    let x_num = add_m(&x1y2, &y1x2, p);
    let x_den = add_m(&one, &dxxyy, p);
    let y_num = sub_m(&y1y2, &x1x2, p);
    let y_den = sub_m(&one, &dxxyy, p);

    let x3 = mul_m(&x_num, &inv_m(&x_den, p).expect("complete Edwards x_den != 0"), p);
    let y3 = mul_m(&y_num, &inv_m(&y_den, p).expect("complete Edwards y_den != 0"), p);
    (x3, y3)
}

/// Scalar multiplication `[k]P` on Edwards448 (unreduced scalar `k`).
pub fn ed448_scalar_mul(
    pt: &(BigUint, BigUint),
    k: &BigUint,
    p: &BigUint,
    d: &BigUint,
) -> (BigUint, BigUint) {
    let mut k = k.clone();
    let mut acc = (BigUint::zero(), BigUint::one());
    let mut cur = pt.clone();
    while !k.is_zero() {
        if k.bit(0) {
            acc = ed448_add(&acc, &cur, p, d);
        }
        cur = ed448_add(&cur, &cur, p, d);
        k >>= 1;
    }
    acc
}

pub fn is_identity(pt: &(BigUint, BigUint)) -> bool {
    pt.0.is_zero() && pt.1 == BigUint::one()
}

pub fn is_on_curve(pt: &(BigUint, BigUint), p: &BigUint, d: &BigUint) -> bool {
    if pt.0 >= *p || pt.1 >= *p {
        return false;
    }
    let x2 = mul_m(&pt.0, &pt.0, p);
    let y2 = mul_m(&pt.1, &pt.1, p);
    let lhs = add_m(&x2, &y2, p);
    let rhs = add_m(&BigUint::one(), &mul_m(d, &mul_m(&x2, &y2, p), p), p);
    lhs == rhs
}

/// Strict prime-order subgroup check: on curve, non-identity, not small-order, and [L]P == (0, 1).
pub fn is_prime_order_point(pt: &(BigUint, BigUint)) -> bool {
    let p = field_p();
    let d = param_d(&p);
    let l = order_l();
    if !is_on_curve(pt, &p, &d) || is_identity(pt) {
        return false;
    }
    let p4 = ed448_scalar_mul(pt, &BigUint::from(4u32), &p, &d);
    if is_identity(&p4) {
        return false;
    }
    is_identity(&ed448_scalar_mul(pt, &l, &p, &d))
}

/// Encode Edwards448 point to canonical 57-byte RFC 8032 §5.2.2 little-endian format.
pub fn encode_point(pt: &(BigUint, BigUint)) -> [u8; 57] {
    let mut out = [0u8; 57];
    let y_le = pt.1.to_bytes_le();
    out[..y_le.len()].copy_from_slice(&y_le);
    if pt.0.bit(0) {
        out[56] |= 0x80;
    }
    out
}

/// Strictly decode a 57-byte RFC 8032 §5.2.3 Ed448 point (rejects non-canonical y >= p or -0).
pub fn decode_point(bytes: &[u8]) -> Result<(BigUint, BigUint), String> {
    if bytes.len() != 57 {
        return Err(format!("expected 57-byte Ed448 point, got {} bytes", bytes.len()));
    }
    if (bytes[56] & 0x7f) != 0 {
        return Err("non-canonical Ed448 top padding bits".to_string());
    }
    let sign = (bytes[56] & 0x80) != 0;
    let mut y_bytes = [0u8; 57];
    y_bytes.copy_from_slice(bytes);
    y_bytes[56] &= 0x7f;
    let p = field_p();
    let d = param_d(&p);
    let y = BigUint::from_bytes_le(&y_bytes);
    if y >= p {
        return Err("non-canonical Ed448 y >= p".to_string());
    }
    let one = BigUint::one();
    let y2 = mul_m(&y, &y, &p);
    let u = sub_m(&one, &y2, &p);
    let v = sub_m(&one, &mul_m(&d, &y2, &p), &p);
    let inv_v = inv_m(&v, &p).ok_or_else(|| "invalid Ed448 point denominator".to_string())?;
    let rhs = mul_m(&u, &inv_v, &p);
    // p ≡ 3 (mod 4) => sqrt(rhs) = rhs^((p + 1) / 4) mod p
    let mut x = rhs.modpow(&((&p + &one) >> 2), &p);
    if mul_m(&x, &x, &p) != rhs {
        return Err("Ed448 point is not on the curve".to_string());
    }
    if x.is_zero() && sign {
        return Err("non-canonical negative zero x in Ed448 point".to_string());
    }
    if x.bit(0) != sign {
        x = neg_m(&x, &p);
    }
    Ok((x, y))
}

/// RFC 7748 §4.2 4-isogeny from Edwards448 (x, y) to X448 Montgomery u = y^2 / x^2 mod p (56B LE).
pub fn to_x448_u_bytes(pt: &(BigUint, BigUint)) -> [u8; 56] {
    let p = field_p();
    let x2 = mul_m(&pt.0, &pt.0, &p);
    let y2 = mul_m(&pt.1, &pt.1, &p);
    let u = match inv_m(&x2, &p) {
        Some(inv) => mul_m(&y2, &inv, &p),
        None => BigUint::zero(),
    };
    let mut out = [0u8; 56];
    let le = u.to_bytes_le();
    let n = le.len().min(56);
    out[..n].copy_from_slice(&le[..n]);
    out
}

/// RFC 9380 §5.3.2 `expand_message_xof` with SHAKE256 (k = 224).
pub fn expand_message_xof_shake256(msg: &[u8], dst: &[u8], len_in_bytes: usize) -> Vec<u8> {
    assert!(len_in_bytes <= 65535);
    let dst_buf: Vec<u8> = if dst.len() > 255 {
        shake256_bytes(&[b"H2C-OVERSIZE-DST-", dst], 56)
    } else {
        dst.to_vec()
    };
    let len_be = (len_in_bytes as u16).to_be_bytes();
    let dst_len = [dst_buf.len() as u8];
    shake256_bytes(&[msg, &len_be, &dst_buf, &dst_len], len_in_bytes)
}

/// RFC 9380 §8.6 `edwards448_XOF:SHAKE256_ELL2_RO_` (Appendix F.3 straight-line Elligator 2 + [4]P).
pub fn hash_to_curve_edwards448(msg: &[u8], dst: &[u8]) -> Result<(BigUint, BigUint), String> {
    let p = field_p();
    let d = param_d(&p);
    let one = BigUint::one();
    let two = BigUint::from(2u32);
    let four = BigUint::from(4u32);
    let c1 = (&p - BigUint::from(3u32)) >> 2;
    let j = BigUint::from(156326u32);
    let neg_j = neg_m(&j, &p);

    let map_one = |u: &BigUint| -> (BigUint, BigUint) {
        // 1. map_to_curve_elligator2_curve448 (RFC 9380 Appendix F.3 / Noble ed448.js)
        let mut tv1 = mul_m(u, u, &p);
        let e1 = tv1 == one;
        if e1 {
            tv1 = BigUint::zero();
        }
        let xd = sub_m(&one, &tv1, &p);
        let x1n = neg_j.clone();
        let tv2_sq = mul_m(&xd, &xd, &p);
        let gxd = mul_m(&tv2_sq, &xd, &p);
        let mut gx1 = mul_m(&tv1, &neg_j, &p);
        gx1 = mul_m(&gx1, &x1n, &p);
        gx1 = add_m(&gx1, &tv2_sq, &p);
        gx1 = mul_m(&gx1, &x1n, &p);
        let mut tv3 = mul_m(&gxd, &gxd, &p);
        let tv2 = mul_m(&gx1, &gxd, &p);
        tv3 = mul_m(&tv3, &tv2, &p);
        let mut y1 = tv3.modpow(&c1, &p);
        y1 = mul_m(&y1, &tv2, &p);
        let x2n = mul_m(&x1n, &neg_m(&tv1, &p), &p);
        let y2 = if e1 { BigUint::zero() } else { mul_m(&y1, u, &p) };
        let e2 = mul_m(&mul_m(&y1, &y1, &p), &gxd, &p) == gx1;
        let xn = if e2 { x1n } else { x2n };
        let mut yn = if e2 { y1 } else { y2 };
        let e3 = yn.bit(0);
        if e2 != e3 {
            yn = neg_m(&yn, &p);
        }
        let yd = one.clone();

        // 2. map_to_curve_elligator2_edwards448 (4-isogeny Curve448 -> edwards448)
        let xn2 = mul_m(&xn, &xn, &p);
        let xd2 = mul_m(&xd, &xd, &p);
        let xd4 = mul_m(&xd2, &xd2, &p);
        let yn2 = mul_m(&yn, &yn, &p);
        let yd2 = mul_m(&yd, &yd, &p);
        let mut x_en = sub_m(&xn2, &xd2, &p);
        let mut tv2_m = sub_m(&x_en, &xd2, &p);
        x_en = mul_m(&x_en, &xd2, &p);
        x_en = mul_m(&x_en, &yd, &p);
        x_en = mul_m(&x_en, &yn, &p);
        x_en = mul_m(&x_en, &four, &p);
        tv2_m = mul_m(&tv2_m, &xn2, &p);
        tv2_m = mul_m(&tv2_m, &yd2, &p);
        let tv3_m = mul_m(&yn2, &four, &p);
        let mut tv1_m = add_m(&tv3_m, &yd2, &p);
        tv1_m = mul_m(&tv1_m, &xd4, &p);
        let mut x_ed = add_m(&tv1_m, &tv2_m, &p);
        tv2_m = mul_m(&tv2_m, &xn, &p);
        let mut tv4_m = mul_m(&xn, &xd4, &p);
        let mut y_en = sub_m(&tv3_m, &yd2, &p);
        y_en = mul_m(&y_en, &tv4_m, &p);
        y_en = sub_m(&y_en, &tv2_m, &p);
        let mut tv1_y = add_m(&xn2, &xd2, &p);
        tv1_y = mul_m(&tv1_y, &xd2, &p);
        tv1_y = mul_m(&tv1_y, &xd, &p);
        tv1_y = mul_m(&tv1_y, &yn2, &p);
        tv1_y = neg_m(&mul_m(&tv1_y, &two, &p), &p);
        let mut y_ed = add_m(&tv2_m, &tv1_y, &p);
        tv4_m = mul_m(&tv4_m, &yd2, &p);
        y_ed = add_m(&y_ed, &tv4_m, &p);

        if mul_m(&x_ed, &y_ed, &p).is_zero() {
            x_en = BigUint::zero();
            x_ed = one.clone();
            y_en = one.clone();
            y_ed = one.clone();
        }
        let x_out = mul_m(&x_en, &inv_m(&x_ed, &p).unwrap(), &p);
        let y_out = mul_m(&y_en, &inv_m(&y_ed, &p).unwrap(), &p);
        (x_out, y_out)
    };

    // L = 84 bytes, count = 2 => 168 bytes via SHAKE256 XOF
    let uniform = expand_message_xof_shake256(msg, dst, 168);
    let u0 = BigUint::from_bytes_be(&uniform[..84]) % &p;
    let u1 = BigUint::from_bytes_be(&uniform[84..168]) % &p;
    let q0 = map_one(&u0);
    let q1 = map_one(&u1);
    let sum = ed448_add(&q0, &q1, &p, &d);
    let cleared = ed448_scalar_mul(&sum, &four, &p, &d);
    if is_identity(&cleared) {
        return Err("RFC 9380 edwards448 hash_to_curve produced identity".to_string());
    }
    Ok(cleared)
}

/// PureEd448 deterministic signing from recovered prime-subgroup scalar `a` (1 <= a < L).
pub fn sign_scalar_ed448(a_scalar_be: &[u8], msg: &[u8]) -> Result<[u8; 114], String> {
    let p = field_p();
    let d = param_d(&p);
    let l = order_l();
    let b = basepoint();
    let a = BigUint::from_bytes_be(a_scalar_be) % &l;
    if a.is_zero() {
        return Err("Ed448 scalar must be non-zero mod L".to_string());
    }
    let a_pt = ed448_scalar_mul(&b, &a, &p, &d);
    let a_pub = encode_point(&a_pt);

    let a_le = {
        let mut buf = [0u8; 57];
        let raw = a.to_bytes_le();
        buf[..raw.len()].copy_from_slice(&raw);
        buf
    };
    let prefix = shake256_bytes(&[b"ecdlp.live:v1:ed448-rfc8032-prefix:", &a_le], 57);
    let r_hash = shake256_bytes(&[DOM4_PURE_EMPTY_CTX, &prefix, msg], 114);
    let r = BigUint::from_bytes_le(&r_hash) % &l;
    let r_pt = ed448_scalar_mul(&b, &r, &p, &d);
    let r_bytes = encode_point(&r_pt);

    let k_hash = shake256_bytes(&[DOM4_PURE_EMPTY_CTX, &r_bytes, &a_pub, msg], 114);
    let k = BigUint::from_bytes_le(&k_hash) % &l;
    let s = (&r + &k * &a) % &l;
    let s_le = s.to_bytes_le();

    let mut out = [0u8; 114];
    out[..57].copy_from_slice(&r_bytes);
    out[57..57 + s_le.len()].copy_from_slice(&s_le);
    Ok(out)
}

/// Strict RFC 8032 §5.2.7 cofactorless PureEd448 verification (`[S]B == R + [k]A`, `S < L`, torsion-free R & A).
pub fn verify_strict_ed448(pub_bytes: &[u8], msg: &[u8], sig_bytes: &[u8]) -> Result<bool, String> {
    if sig_bytes.len() != 114 {
        return Err(format!("expected canonical 114-byte RFC 8032 Ed448 signature, got {} bytes", sig_bytes.len()));
    }
    let p = field_p();
    let d = param_d(&p);
    let l = order_l();
    let s = BigUint::from_bytes_le(&sig_bytes[57..114]);
    if s >= l {
        return Err("Non-canonical Ed448 scalar S >= L rejected (RFC 8032 §5.2.7 malleability protection)".to_string());
    }
    let r_pt = decode_point(&sig_bytes[..57])?;
    if !is_prime_order_point(&r_pt) {
        return Err("Non-prime-order Ed448 R point rejected (torsion malleability protection)".to_string());
    }
    let a_pt = decode_point(pub_bytes)?;
    if !is_prime_order_point(&a_pt) {
        return Err("Non-prime-order Ed448 public key rejected".to_string());
    }
    let k_hash = shake256_bytes(&[DOM4_PURE_EMPTY_CTX, &sig_bytes[..57], pub_bytes, msg], 114);
    let k = BigUint::from_bytes_le(&k_hash) % &l;
    let lhs = ed448_scalar_mul(&basepoint(), &s, &p, &d);
    let rhs = if k.is_zero() {
        r_pt
    } else {
        let ka = ed448_scalar_mul(&a_pt, &k, &p, &d);
        ed448_add(&r_pt, &ka, &p, &d)
    };
    Ok(lhs == rhs)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_ed448_rfc9380_appendix_j_and_rfc8032_roundtrip() {
        // Official RFC 9380 Appendix J vector for edwards448_XOF:SHAKE256_ELL2_RO_ ("abc")
        let dst = b"QUUX-V01-CS02-with-edwards448_XOF:SHAKE256_ELL2_RO_";
        let pt = hash_to_curve_edwards448(b"abc", dst).unwrap();
        assert!(is_prime_order_point(&pt));
        assert_eq!(
            hex::encode(encode_point(&pt)),
            "9aaf94e238bfd651c8def62da126ab973eb683ad9c7126ff10626d6fda01556b406b9b23c50e350f4335e0adfa3bdc8ce2d2b237a43f4d8900"
        );
        // Verify basepoint maps to X448 u = 5 via 4-isogeny!
        let u_b = to_x448_u_bytes(&basepoint());
        assert_eq!(u_b[0], 5);
        assert!(u_b[1..].iter().all(|&b| b == 0));

        // PureEd448 sign/verify roundtrip
        let sk = hex::decode("0a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f6071").unwrap();
        let a = BigUint::from_bytes_be(&sk) % order_l();
        let pub_pt = ed448_scalar_mul(&basepoint(), &a, &field_p(), &param_d(&field_p()));
        let pub_bytes = encode_point(&pub_pt);
        let sig = sign_scalar_ed448(&sk, b"ecdlp.live|v1|ed448|34570612|alice").unwrap();
        assert!(verify_strict_ed448(&pub_bytes, b"ecdlp.live|v1|ed448|34570612|alice", &sig).unwrap());
        assert!(!verify_strict_ed448(&pub_bytes, b"wrong", &sig).unwrap());
        // High S >= L rejected
        let mut bad_sig = sig;
        bad_sig[113] = 0xff;
        assert!(verify_strict_ed448(&pub_bytes, b"ecdlp.live|v1|ed448|34570612|alice", &bad_sig).is_err());
    }
}
