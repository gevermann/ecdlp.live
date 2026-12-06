use crate::curves::CurveId;
use crate::rfc6979::{bits2int_u64, Rfc6979Sha256U64};
use sha2::{Digest, Sha256};

/// Verified NUMS short Weierstrass curves (y^2 = x^3 + a*x + b mod p)
/// with Crandall primes p = 2^K - C ≡ 3 (mod 4) and prime subgroup order n.
#[derive(Debug, Clone, Copy)]
pub struct SmallCurve {
    pub id: CurveId,
    /// Subgroup order bit length (36, 52, 64).
    pub bits: u32,
    pub coord_bytes: usize,
    pub p: u64,
    pub a: u64,
    pub b: u64,
    pub n: u64,
    /// Subgroup cofactor h such that #E(Fp) = h * n (1 for prime curves, 4 for supersingular k=2).
    pub cofactor: u64,
    pub gx: u64,
    pub gy: u64,
    /// Crandall exponent K such that p = 2^K - crandall_c.
    pub crandall_k: u32,
    /// Crandall offset C such that p = 2^K - C.
    pub crandall_c: u64,
}

pub const CURVE_36: SmallCurve = {
    let p = 0x0000_000f_ffff_fffbu64;
    SmallCurve {
        id: CurveId::Ecdlp36,
        bits: 36,
        coord_bytes: 5,
        p,
        a: p - 3,
        b: 33,
        n: 0x0000_000f_fff9_11cbu64,
        cofactor: 1,
        gx: 0x2,
        gy: 0x0000_0003_f3f2_025cu64,
        crandall_k: 36,
        crandall_c: 5,
    }
};

pub const CURVE_52: SmallCurve = {
    let p = 0x000f_ffff_ffff_ff53u64;
    SmallCurve {
        id: CurveId::Ecdlp52,
        bits: 52,
        coord_bytes: 7,
        p,
        a: p - 3,
        b: 124,
        n: 0x000f_ffff_f93b_7551u64,
        cofactor: 1,
        gx: 0x2,
        gy: 0x000b_aa6a_51ea_47aeu64,
        crandall_k: 52,
        crandall_c: 173,
    }
};

pub const CURVE_64: SmallCurve = {
    let p = 0xffff_ffff_ffff_ff43u64;
    SmallCurve {
        id: CurveId::Ecdlp64,
        bits: 64,
        coord_bytes: 8,
        p,
        a: p - 3,
        b: 147,
        n: 0xffff_ffff_f411_0c1du64,
        cofactor: 1,
        gx: 0x4,
        gy: 0xc8ff_9798_44ad_4580u64,
        crandall_k: 64,
        crandall_c: 189,
    }
};

/// Supersingular k=2 pairing curve E/Fp: y^2 = x^3 + x over Crandall prime p = 2^38 - 3213 ≡ 3 (mod 4),
/// #E(Fp) = p + 1 = 4 * r with 36-bit prime r = 0xffffffcdd.
pub const CURVE_SS36: SmallCurve = {
    let p = 0x0000_003f_ffff_f373u64;
    SmallCurve {
        id: CurveId::Ss36,
        bits: 36,
        coord_bytes: 5,
        p,
        a: 1,
        b: 0,
        n: 0x0000_000f_ffff_fcddu64,
        cofactor: 4,
        gx: 0x5,
        gy: 0x0000_0012_ef4e_02f8u64,
        crandall_k: 38,
        crandall_c: 3213,
    }
};

/// Supersingular k=2 pairing curve E/Fp: y^2 = x^3 + x over Crandall prime p = 2^54 - 1341 ≡ 3 (mod 4),
/// #E(Fp) = p + 1 = 4 * r with 52-bit prime r = 0xffffffffffeb1.
pub const CURVE_SS52: SmallCurve = {
    let p = 0x003f_ffff_ffff_fac3u64;
    SmallCurve {
        id: CurveId::Ss52,
        bits: 52,
        coord_bytes: 7,
        p,
        a: 1,
        b: 0,
        n: 0x000f_ffff_ffff_feb1u64,
        cofactor: 4,
        gx: 0x6,
        gy: 0x0012_bd3a_d70c_8a42u64,
        crandall_k: 54,
        crandall_c: 1341,
    }
};

pub fn get_small_curve(id: CurveId) -> Option<&'static SmallCurve> {
    match id {
        CurveId::Ecdlp36 => Some(&CURVE_36),
        CurveId::Ecdlp52 => Some(&CURVE_52),
        CurveId::Ecdlp64 => Some(&CURVE_64),
        CurveId::Ss36 => Some(&CURVE_SS36),
        CurveId::Ss52 => Some(&CURVE_SS52),
        _ => None,
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SmallPoint {
    Inf,
    Affine(u64, u64),
}

#[inline(always)]
pub fn add_mod(a: u64, b: u64, m: u64) -> u64 {
    let (s, carry) = a.overflowing_add(b);
    if carry || s >= m {
        s.wrapping_sub(m)
    } else {
        s
    }
}

#[inline(always)]
pub fn sub_mod(a: u64, b: u64, m: u64) -> u64 {
    if a >= b {
        a - b
    } else {
        a.wrapping_sub(b).wrapping_add(m)
    }
}

#[inline(always)]
pub fn neg_mod(a: u64, m: u64) -> u64 {
    if a == 0 {
        0
    } else {
        m - a
    }
}

#[inline(always)]
pub fn mul_mod(a: u64, b: u64, m: u64) -> u64 {
    ((a as u128 * b as u128) % (m as u128)) as u64
}

/// Exact division-free modular multiplication for Crandall primes `p = 2^K - C`
/// where `a, b < p` and `C^2 < p` (exact for CURVE_36, CURVE_52, CURVE_64).
#[inline(always)]
pub fn crandall_mul<const K: u32, const C: u64>(a: u64, b: u64, p: u64) -> u64 {
    let prod = (a as u128) * (b as u128);
    if K == 64 {
        let lo = prod as u64;
        let hi = (prod >> 64) as u64;
        let t = (lo as u128) + (hi as u128) * (C as u128);
        let lo2 = t as u64;
        let hi2 = (t >> 64) as u64;
        let (res, carry) = lo2.overflowing_add(hi2 * C);
        if carry {
            // 2^64 + res ≡ C + res (mod 2^64 - C), and res < hi2 * C <= C^2 << p
            res + C
        } else if res >= p {
            res - p
        } else {
            res
        }
    } else {
        let mask = (1u128 << K) - 1;
        let lo = prod & mask;
        let hi = prod >> K;
        let t = lo + hi * (C as u128);
        let lo2 = (t & mask) as u64;
        let hi2 = (t >> K) as u64;
        let res = lo2 + hi2 * C;
        if res >= p {
            res - p
        } else {
            res
        }
    }
}

pub fn pow_mod(mut base: u64, mut exp: u64, m: u64) -> u64 {
    let mut res = 1u64;
    base %= m;
    while exp > 0 {
        if exp & 1 == 1 {
            res = mul_mod(res, base, m);
        }
        base = mul_mod(base, base, m);
        exp >>= 1;
    }
    res
}

/// Division-free `u64` Stein's binary extended GCD modular inverse for any odd modulus `m > 1`
/// (with safe extended-Euclidean fallback for even moduli). Overflow-safe across full 64-bit primes.
#[inline]
pub fn inv_mod(a: u64, m: u64) -> Option<u64> {
    if m <= 1 {
        return None;
    }
    let a = if a >= m { a % m } else { a };
    if a == 0 {
        return None;
    }
    if (m & 1) == 0 {
        let (mut t, mut newt) = (0i128, 1i128);
        let (mut r, mut newr) = (m as i128, a as i128);
        while newr != 0 {
            let q = r / newr;
            let tmp_t = t - q * newt;
            t = newt;
            newt = tmp_t;
            let tmp_r = r - q * newr;
            r = newr;
            newr = tmp_r;
        }
        if r != 1 {
            return None;
        }
        if t < 0 {
            t += m as i128;
        }
        return Some(t as u64);
    }

    let half_m_plus_1 = (m >> 1) + 1;
    let mut u = a;
    let mut v = m;
    let mut x1 = 1u64;
    let mut x2 = 0u64;

    while u != 1 && v != 1 {
        while (u & 1) == 0 {
            u >>= 1;
            if (x1 & 1) == 0 {
                x1 >>= 1;
            } else {
                x1 = (x1 >> 1) + half_m_plus_1;
            }
        }
        while (v & 1) == 0 {
            v >>= 1;
            if (x2 & 1) == 0 {
                x2 >>= 1;
            } else {
                x2 = (x2 >> 1) + half_m_plus_1;
            }
        }
        if u == v {
            break;
        }
        if u > v {
            u -= v;
            x1 = sub_mod(x1, x2, m);
        } else {
            v -= u;
            x2 = sub_mod(x2, x1, m);
        }
    }

    if u == 1 {
        Some(x1)
    } else if v == 1 {
        Some(x2)
    } else {
        None
    }
}

impl SmallCurve {
    pub fn is_on_curve(&self, x: u64, y: u64) -> bool {
        if x >= self.p || y >= self.p {
            return false;
        }
        let lhs = mul_mod(y, y, self.p);
        let x2 = mul_mod(x, x, self.p);
        let x3 = mul_mod(x2, x, self.p);
        let ax = mul_mod(self.a, x, self.p);
        let rhs = add_mod(add_mod(x3, ax, self.p), self.b, self.p);
        lhs == rhs
    }

    pub fn sqrt_mod_p(&self, v: u64) -> Option<u64> {
        if v == 0 {
            return Some(0);
        }
        // p ≡ 3 (mod 4), so (p + 1) / 4 = (p >> 2) + 1 without u64 overflow!
        let exp = (self.p >> 2) + 1;
        let r = pow_mod(v, exp, self.p);
        if mul_mod(r, r, self.p) == v {
            Some(r)
        } else {
            None
        }
    }

    pub fn add(&self, p1: SmallPoint, p2: SmallPoint) -> SmallPoint {
        match (p1, p2) {
            (SmallPoint::Inf, q) | (q, SmallPoint::Inf) => q,
            (SmallPoint::Affine(x1, y1), SmallPoint::Affine(x2, y2)) => {
                if x1 == x2 {
                    if add_mod(y1, y2, self.p) == 0 {
                        return SmallPoint::Inf;
                    }
                    let num = add_mod(mul_mod(3, mul_mod(x1, x1, self.p), self.p), self.a, self.p);
                    let den = add_mod(y1, y1, self.p);
                    let inv = match inv_mod(den, self.p) {
                        Some(v) => v,
                        None => return SmallPoint::Inf,
                    };
                    let lam = mul_mod(num, inv, self.p);
                    let x3 = sub_mod(sub_mod(mul_mod(lam, lam, self.p), x1, self.p), x2, self.p);
                    let y3 = sub_mod(mul_mod(lam, sub_mod(x1, x3, self.p), self.p), y1, self.p);
                    SmallPoint::Affine(x3, y3)
                } else {
                    let num = sub_mod(y2, y1, self.p);
                    let den = sub_mod(x2, x1, self.p);
                    let inv = match inv_mod(den, self.p) {
                        Some(v) => v,
                        None => return SmallPoint::Inf,
                    };
                    let lam = mul_mod(num, inv, self.p);
                    let x3 = sub_mod(sub_mod(mul_mod(lam, lam, self.p), x1, self.p), x2, self.p);
                    let y3 = sub_mod(mul_mod(lam, sub_mod(x1, x3, self.p), self.p), y1, self.p);
                    SmallPoint::Affine(x3, y3)
                }
            }
        }
    }

    /// Unreduced scalar multiplication (does NOT reduce k mod n) — mandatory for
    /// cofactor clearing `[h]P` and strict prime-order subgroup checks `[n]Q == Inf`.
    pub fn scalar_mul_raw(&self, mut pt: SmallPoint, mut k: u64) -> SmallPoint {
        let mut acc = SmallPoint::Inf;
        while k > 0 {
            if k & 1 == 1 {
                acc = self.add(acc, pt);
            }
            pt = self.add(pt, pt);
            k >>= 1;
        }
        acc
    }

    pub fn scalar_mul(&self, pt: SmallPoint, k: u64) -> SmallPoint {
        self.scalar_mul_raw(pt, k % self.n)
    }

    /// Verifies (x, y) lies on E(Fp) AND belongs to the prime-order subgroup E(Fp)[n] (non-identity).
    pub fn is_in_subgroup(&self, x: u64, y: u64) -> bool {
        if !self.is_on_curve(x, y) {
            return false;
        }
        if self.cofactor == 1 {
            return true;
        }
        self.scalar_mul_raw(SmallPoint::Affine(x, y), self.n) == SmallPoint::Inf
    }

    pub fn generator(&self) -> SmallPoint {
        SmallPoint::Affine(self.gx, self.gy)
    }

    /// FIPS 186-4 / RFC 6979 §2.3.2 `bits2int(SHA-256(msg), qlen) mod n`
    pub fn hash_to_scalar(&self, msg: &[u8]) -> u64 {
        let digest = Sha256::digest(msg);
        let qlen = (64 - self.n.leading_zeros()) as usize;
        bits2int_u64(&digest, qlen) % self.n
    }

    /// Deterministic IETF RFC 6979 (HMAC-SHA256) ECDSA signing with canonical low-s (`1 <= s <= floor(n/2)`)
    pub fn sign(&self, d: u64, msg: &[u8]) -> Result<(u64, u64), String> {
        if d == 0 || d >= self.n {
            return Err("private scalar out of range [1, n-1]".to_string());
        }
        let h1: [u8; 32] = Sha256::digest(msg).into();
        let z = self.hash_to_scalar(msg);
        let mut drbg = Rfc6979Sha256U64::new(self.n, d, &h1);

        for _ in 0..1024 {
            let k = drbg.next_k();
            if k == 0 || k >= self.n {
                continue;
            }
            let r_pt = self.scalar_mul(self.generator(), k);
            let rx = match r_pt {
                SmallPoint::Inf => continue,
                SmallPoint::Affine(x, _) => x % self.n,
            };
            if rx == 0 {
                continue;
            }
            let k_inv = match inv_mod(k, self.n) {
                Some(v) => v,
                None => continue,
            };
            let rd = mul_mod(rx, d, self.n);
            let mut s = mul_mod(k_inv, add_mod(z, rd, self.n), self.n);
            if s == 0 {
                continue;
            }
            // Enforce canonical low-s to prevent (r, s) <-> (r, n - s) malleability
            if s > self.n / 2 {
                s = self.n - s;
            }
            return Ok((rx, s));
        }
        Err("failed to find valid RFC 6979 ECDSA nonce".to_string())
    }

    /// Strict canonical low-s ECDSA-SHA256 verification against public key Q = (qx, qy)
    pub fn verify(&self, qx: u64, qy: u64, msg: &[u8], r: u64, s: u64) -> bool {
        if !self.is_in_subgroup(qx, qy) {
            return false;
        }
        if r == 0 || r >= self.n || s == 0 || s > self.n / 2 {
            return false;
        }
        let z = self.hash_to_scalar(msg);
        let w = match inv_mod(s, self.n) {
            Some(v) => v,
            None => return false,
        };
        let u1 = mul_mod(z, w, self.n);
        let u2 = mul_mod(r, w, self.n);
        let p1 = self.scalar_mul(self.generator(), u1);
        let p2 = self.scalar_mul(SmallPoint::Affine(qx, qy), u2);
        match self.add(p1, p2) {
            SmallPoint::Inf => false,
            SmallPoint::Affine(x, _) => (x % self.n) == r,
        }
    }

    pub fn encode_coord(&self, v: u64) -> Vec<u8> {
        let be = v.to_be_bytes();
        be[(8 - self.coord_bytes)..].to_vec()
    }

    pub fn decode_coord(&self, bytes: &[u8]) -> Result<u64, String> {
        if bytes.len() != self.coord_bytes {
            return Err(format!("expected {} bytes, got {}", self.coord_bytes, bytes.len()));
        }
        let mut buf = [0u8; 8];
        buf[(8 - self.coord_bytes)..].copy_from_slice(bytes);
        Ok(u64::from_be_bytes(buf))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_all_small_curve_invariants() {
        for c in [&CURVE_36, &CURVE_52, &CURVE_64, &CURVE_SS36, &CURVE_SS52] {
            assert!(c.is_on_curve(c.gx, c.gy), "{} G not on curve", c.id.as_str());
            assert!(c.is_in_subgroup(c.gx, c.gy), "{} G not in subgroup", c.id.as_str());
            let inf = c.scalar_mul_raw(c.generator(), c.n);
            assert_eq!(inf, SmallPoint::Inf, "{} n*G != Inf", c.id.as_str());
            let neg_g = c.scalar_mul(c.generator(), c.n - 1);
            assert_eq!(neg_g, SmallPoint::Affine(c.gx, c.p - c.gy));
            // For h=4 supersingular curves, (0, 0) is an order-2 torsion point and MUST fail subgroup check
            if c.cofactor > 1 {
                assert!(c.is_on_curve(0, 0));
                assert!(!c.is_in_subgroup(0, 0), "{} must reject order-2 torsion point (0,0)", c.id.as_str());
            }
        }
    }

    #[test]
    fn test_crandall_mul_exactness() {
        fn check<const K: u32, const C: u64>(c: &SmallCurve) {
            let mut vals = vec![
                0u64,
                1,
                2,
                3,
                C,
                C + 1,
                c.p - 1,
                c.p - 2,
                c.p - C,
                c.p / 2,
                c.p / 2 + 1,
                c.gx,
                c.gy,
            ];
            let mut x = 0xdead_beef_cafe_babeu64;
            for _ in 0..64 {
                x = x.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
                vals.push(x % c.p);
            }
            for &a in &vals {
                for &b in &vals {
                    let expected = mul_mod(a, b, c.p);
                    let got = crandall_mul::<K, C>(a, b, c.p);
                    assert_eq!(got, expected, "crandall_mul mismatch on {} for {}, {}", c.id.as_str(), a, b);
                }
            }
        }
        check::<36, 5>(&CURVE_36);
        check::<52, 173>(&CURVE_52);
        check::<64, 189>(&CURVE_64);
        check::<38, 3213>(&CURVE_SS36);
        check::<54, 1341>(&CURVE_SS52);
    }

    #[test]
    fn test_binary_gcd_inv_mod_exactness() {
        for c in [&CURVE_36, &CURVE_52, &CURVE_64] {
            for &m in &[c.p, c.n] {
                assert_eq!(inv_mod(0, m), None);
                let edge = [1u64, 2, 3, 5, 7, m - 1, m - 2, m / 2, (m / 2) + 1, c.gx, c.gy];
                for &a in &edge {
                    let a_mod = a % m;
                    if a_mod == 0 {
                        continue;
                    }
                    let inv = inv_mod(a_mod, m).expect("prime modulus inverse exists");
                    assert!(inv > 0 && inv < m);
                    assert_eq!(mul_mod(a_mod, inv, m), 1, "inv_mod failed for a={} m={}", a_mod, m);
                }
            }
        }
        assert_eq!(inv_mod(6, 15), None);
        assert_eq!(inv_mod(7, 15), Some(13));
        assert_eq!(inv_mod(3, 10), Some(7));
    }

    #[test]
    fn test_ecdsa_roundtrip() {
        for c in [&CURVE_36, &CURVE_52, &CURVE_64, &CURVE_SS36, &CURVE_SS52] {
            let d = (c.n / 3) | 1;
            let SmallPoint::Affine(qx, qy) = c.scalar_mul(c.generator(), d) else {
                panic!("Q is inf");
            };
            let msg = b"ecdlp.live|v1|test|34541812|alice";
            let (r, s) = c.sign(d, msg).unwrap();
            assert!(s <= c.n / 2, "must emit canonical low-s");
            assert!(c.verify(qx, qy, msg, r, s));
            // Malleated high-s counterpart (r, n - s) must be rejected
            assert!(!c.verify(qx, qy, msg, r, c.n - s));
            assert!(!c.verify(qx, qy, b"ecdlp.live|v1|test|34541812|bob", r, s));
        }
    }
}
