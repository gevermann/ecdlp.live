use crate::curves::CurveId;
use sha2::{Digest, Sha256};

/// Verified NUMS prime-order short Weierstrass curves (y^2 = x^3 + a*x + b mod p)
/// with p ≡ 3 (mod 4), a = p - 3, cofactor = 1, prime order n != p.
#[derive(Debug, Clone, Copy)]
pub struct SmallCurve {
    pub id: CurveId,
    pub bits: u32,
    pub coord_bytes: usize,
    pub p: u64,
    pub a: u64,
    pub b: u64,
    pub n: u64,
    pub gx: u64,
    pub gy: u64,
    /// Montgomery constants for fast modular multiplication mod p:
    /// p_inv = -p^{-1} mod 2^64
    /// r2 = 2^128 mod p
    /// one_mont = 2^64 mod p
    pub p_inv: u64,
    pub r2: u64,
    pub one_mont: u64,
}

const fn compute_p_inv(p: u64) -> u64 {
    // Newton-Raphson for p^{-1} mod 2^64, then negate
    let mut inv = 1u64;
    let mut i = 0;
    while i < 6 {
        inv = inv.wrapping_mul(2u64.wrapping_sub(p.wrapping_mul(inv)));
        i += 1;
    }
    inv.wrapping_neg()
}

const fn compute_r2(p: u64) -> u64 {
    let r = ((1u128 << 64) % (p as u128)) as u128;
    ((r * r) % (p as u128)) as u64
}

const fn compute_one_mont(p: u64) -> u64 {
    ((1u128 << 64) % (p as u128)) as u64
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
        gx: 0x2,
        gy: 0x0000_0003_f3f2_025cu64,
        p_inv: compute_p_inv(p),
        r2: compute_r2(p),
        one_mont: compute_one_mont(p),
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
        gx: 0x2,
        gy: 0x000b_aa6a_51ea_47aeu64,
        p_inv: compute_p_inv(p),
        r2: compute_r2(p),
        one_mont: compute_one_mont(p),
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
        gx: 0x4,
        gy: 0xc8ff_9798_44ad_4580u64,
        p_inv: compute_p_inv(p),
        r2: compute_r2(p),
        one_mont: compute_one_mont(p),
    }
};

pub fn get_small_curve(id: CurveId) -> Option<&'static SmallCurve> {
    match id {
        CurveId::Ecdlp36 => Some(&CURVE_36),
        CurveId::Ecdlp52 => Some(&CURVE_52),
        CurveId::Ecdlp64 => Some(&CURVE_64),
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
pub fn mul_mod(a: u64, b: u64, m: u64) -> u64 {
    ((a as u128 * b as u128) % (m as u128)) as u64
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

pub fn inv_mod(a: u64, m: u64) -> Option<u64> {
    if a == 0 {
        return None;
    }
    let (mut t, mut newt) = (0i128, 1i128);
    let (mut r, mut newr) = (m as i128, (a % m) as i128);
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
    Some(t as u64)
}

impl SmallCurve {
    /// Exact 64-bit Montgomery multiplication: returns (a * b * 2^{-64}) mod p.
    /// Valid for all odd 64-bit primes p and all a, b < p.
    #[inline(always)]
    pub fn mont_mul(&self, a: u64, b: u64) -> u64 {
        let prod = (a as u128) * (b as u128);
        let m = (prod as u64).wrapping_mul(self.p_inv);
        let mp = (m as u128) * (self.p as u128);
        let (sum, carry) = prod.overflowing_add(mp);
        let res = (sum >> 64) as u64;
        if carry || res >= self.p {
            res.wrapping_sub(self.p)
        } else {
            res
        }
    }

    #[inline(always)]
    pub fn to_mont(&self, a: u64) -> u64 {
        self.mont_mul(a % self.p, self.r2)
    }

    #[inline(always)]
    pub fn from_mont(&self, a: u64) -> u64 {
        self.mont_mul(a, 1)
    }

    #[inline(always)]
    pub fn mont_inv(&self, a_mont: u64) -> Option<u64> {
        let a = self.from_mont(a_mont);
        let inv = inv_mod(a, self.p)?;
        Some(self.to_mont(inv))
    }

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

    pub fn scalar_mul(&self, mut pt: SmallPoint, mut k: u64) -> SmallPoint {
        k %= self.n;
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

    pub fn generator(&self) -> SmallPoint {
        SmallPoint::Affine(self.gx, self.gy)
    }

    /// z = int_from_be_bytes(SHA-256(msg)) mod n
    pub fn hash_to_scalar(&self, msg: &[u8]) -> u64 {
        let digest = Sha256::digest(msg);
        // Reduce 256-bit big-endian integer mod n cleanly via Horner's method in u128
        let mut acc = 0u128;
        let n128 = self.n as u128;
        for chunk in digest.chunks(8) {
            let word = u64::from_be_bytes(chunk.try_into().unwrap()) as u128;
            // Multiply acc by 2^64 mod n cleanly using 32-bit shifts to avoid u128 overflow
            acc = ((acc << 32) % n128) << 32;
            acc = (acc + word) % n128;
        }
        acc as u64
    }

    /// Deterministic ECDSA-SHA256 signing using private scalar d (1 <= d < n)
    pub fn sign(&self, d: u64, msg: &[u8]) -> Result<(u64, u64), String> {
        if d == 0 || d >= self.n {
            return Err("private scalar out of range [1, n-1]".to_string());
        }
        let z = self.hash_to_scalar(msg);
        for nonce_ctr in 0u32..1024 {
            let mut hasher = Sha256::new();
            hasher.update(b"ecdlp.live:v1:nonce:");
            hasher.update(self.id.as_str().as_bytes());
            hasher.update(d.to_be_bytes());
            hasher.update(msg);
            hasher.update(nonce_ctr.to_be_bytes());
            let h = hasher.finalize();
            let mut k = 0u128;
            let n128 = self.n as u128;
            for chunk in h.chunks(8) {
                let word = u64::from_be_bytes(chunk.try_into().unwrap()) as u128;
                k = ((k << 32) % n128) << 32;
                k = (k + word) % n128;
            }
            let k = k as u64;
            if k == 0 {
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
            let s = mul_mod(k_inv, add_mod(z, rd, self.n), self.n);
            if s == 0 {
                continue;
            }
            return Ok((rx, s));
        }
        Err("failed to find valid ECDSA nonce".to_string())
    }

    /// Standard ECDSA-SHA256 verification against public key Q = (qx, qy)
    pub fn verify(&self, qx: u64, qy: u64, msg: &[u8], r: u64, s: u64) -> bool {
        if !self.is_on_curve(qx, qy) {
            return false;
        }
        if r == 0 || r >= self.n || s == 0 || s >= self.n {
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
        for c in [&CURVE_36, &CURVE_52, &CURVE_64] {
            assert!(c.is_on_curve(c.gx, c.gy), "{} G not on curve", c.id.as_str());
            let inf = c.scalar_mul(c.generator(), c.n);
            assert_eq!(inf, SmallPoint::Inf, "{} n*G != Inf", c.id.as_str());
            let neg_g = c.scalar_mul(c.generator(), c.n - 1);
            assert_eq!(neg_g, SmallPoint::Affine(c.gx, c.p - c.gy));
        }
    }

    #[test]
    fn test_montgomery_exactness() {
        for c in [&CURVE_36, &CURVE_52, &CURVE_64] {
            let edge = [0u64, 1, 2, 3, c.p - 1, c.p - 2, c.p / 2, c.gx, c.gy];
            for &a in &edge {
                for &b in &edge {
                    let expected = mul_mod(a, b, c.p);
                    let got = c.from_mont(c.mont_mul(c.to_mont(a), c.to_mont(b)));
                    assert_eq!(got, expected, "mont mismatch on {} for {}, {}", c.id.as_str(), a, b);
                }
            }
        }
    }

    #[test]
    fn test_ecdsa_roundtrip() {
        for c in [&CURVE_36, &CURVE_52, &CURVE_64] {
            let d = (c.n / 3) | 1;
            let SmallPoint::Affine(qx, qy) = c.scalar_mul(c.generator(), d) else {
                panic!("Q is inf");
            };
            let msg = b"ecdlp.live|v1|test|34541812|alice";
            let (r, s) = c.sign(d, msg).unwrap();
            assert!(c.verify(qx, qy, msg, r, s));
            assert!(!c.verify(qx, qy, b"ecdlp.live|v1|test|34541812|bob", r, s));
        }
    }
}
