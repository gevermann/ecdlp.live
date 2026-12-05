use num_bigint::BigUint;
use num_traits::{One, Zero};
use sha2::{Digest, Sha256};

/// FIPS 186-4 / SEC 2 standardized NIST P-192 (secp192r1):
/// p  = 2^192 - 2^64 - 1 = 0xfffffffffffffffffffffffffffffffeffffffffffffffff (p ≡ 3 mod 4)
/// a  = p - 3            = 0xfffffffffffffffffffffffffffffffefffffffffffffffc
/// b  = 0x64210519e59c80e70fa7e9ab72243049feb8deecc146b9b1
/// n  = 0xffffffffffffffffffffffff99def836146bc9b1b4d22831 (prime, cofactor = 1)
/// Gx = 0x188da80eb03090f67cbf20eb43a18800f4ff0afd82ff1012
/// Gy = 0x07192b95ffc8da78631011ed6b24cdd573f977a11e794811
pub struct Secp192r1 {
    pub p: BigUint,
    pub a: BigUint,
    pub b: BigUint,
    pub n: BigUint,
    pub gx: BigUint,
    pub gy: BigUint,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Point192 {
    Inf,
    Affine(BigUint, BigUint),
}

fn from_hex(h: &str) -> BigUint {
    BigUint::parse_bytes(h.as_bytes(), 16).expect("valid hex constant")
}

impl Secp192r1 {
    pub fn params() -> Self {
        Self {
            p: from_hex("fffffffffffffffffffffffffffffffeffffffffffffffff"),
            a: from_hex("fffffffffffffffffffffffffffffffefffffffffffffffc"),
            b: from_hex("64210519e59c80e70fa7e9ab72243049feb8deecc146b9b1"),
            n: from_hex("ffffffffffffffffffffffff99def836146bc9b1b4d22831"),
            gx: from_hex("188da80eb03090f67cbf20eb43a18800f4ff0afd82ff1012"),
            gy: from_hex("07192b95ffc8da78631011ed6b24cdd573f977a11e794811"),
        }
    }

    pub fn generator(&self) -> Point192 {
        Point192::Affine(self.gx.clone(), self.gy.clone())
    }

    pub fn add_mod(a: &BigUint, b: &BigUint, m: &BigUint) -> BigUint {
        (a + b) % m
    }

    pub fn sub_mod(a: &BigUint, b: &BigUint, m: &BigUint) -> BigUint {
        let a = a % m;
        let b = b % m;
        if a >= b {
            a - b
        } else {
            m + a - b
        }
    }

    pub fn mul_mod(a: &BigUint, b: &BigUint, m: &BigUint) -> BigUint {
        (a * b) % m
    }

    pub fn inv_mod(a: &BigUint, m: &BigUint) -> Option<BigUint> {
        let a = a % m;
        if a.is_zero() {
            return None;
        }
        let exp = m - BigUint::from(2u32);
        Some(a.modpow(&exp, m))
    }

    pub fn sqrt_mod_p(&self, v: &BigUint) -> Option<BigUint> {
        let v = v % &self.p;
        if v.is_zero() {
            return Some(BigUint::zero());
        }
        // p ≡ 3 (mod 4)
        let exp = (&self.p + BigUint::one()) >> 2;
        let r = v.modpow(&exp, &self.p);
        if Self::mul_mod(&r, &r, &self.p) == v {
            Some(r)
        } else {
            None
        }
    }

    pub fn is_on_curve(&self, x: &BigUint, y: &BigUint) -> bool {
        if x >= &self.p || y >= &self.p {
            return false;
        }
        let lhs = Self::mul_mod(y, y, &self.p);
        let x2 = Self::mul_mod(x, x, &self.p);
        let x3 = Self::mul_mod(&x2, x, &self.p);
        let ax = Self::mul_mod(&self.a, x, &self.p);
        let rhs = Self::add_mod(&Self::add_mod(&x3, &ax, &self.p), &self.b, &self.p);
        lhs == rhs
    }

    pub fn add(&self, p1: &Point192, p2: &Point192) -> Point192 {
        match (p1, p2) {
            (Point192::Inf, q) | (q, Point192::Inf) => q.clone(),
            (Point192::Affine(x1, y1), Point192::Affine(x2, y2)) => {
                if x1 == x2 {
                    if Self::add_mod(y1, y2, &self.p).is_zero() {
                        return Point192::Inf;
                    }
                    let x1_sq = Self::mul_mod(x1, x1, &self.p);
                    let num = Self::add_mod(
                        &Self::mul_mod(&BigUint::from(3u32), &x1_sq, &self.p),
                        &self.a,
                        &self.p,
                    );
                    let den = Self::add_mod(y1, y1, &self.p);
                    let Some(inv) = Self::inv_mod(&den, &self.p) else {
                        return Point192::Inf;
                    };
                    let lam = Self::mul_mod(&num, &inv, &self.p);
                    let lam2 = Self::mul_mod(&lam, &lam, &self.p);
                    let x3 = Self::sub_mod(&Self::sub_mod(&lam2, x1, &self.p), x2, &self.p);
                    let dx = Self::sub_mod(x1, &x3, &self.p);
                    let y3 = Self::sub_mod(&Self::mul_mod(&lam, &dx, &self.p), y1, &self.p);
                    Point192::Affine(x3, y3)
                } else {
                    let num = Self::sub_mod(y2, y1, &self.p);
                    let den = Self::sub_mod(x2, x1, &self.p);
                    let Some(inv) = Self::inv_mod(&den, &self.p) else {
                        return Point192::Inf;
                    };
                    let lam = Self::mul_mod(&num, &inv, &self.p);
                    let lam2 = Self::mul_mod(&lam, &lam, &self.p);
                    let x3 = Self::sub_mod(&Self::sub_mod(&lam2, x1, &self.p), x2, &self.p);
                    let dx = Self::sub_mod(x1, &x3, &self.p);
                    let y3 = Self::sub_mod(&Self::mul_mod(&lam, &dx, &self.p), y1, &self.p);
                    Point192::Affine(x3, y3)
                }
            }
        }
    }

    pub fn scalar_mul(&self, pt: &Point192, k: &BigUint) -> Point192 {
        let mut k = k % &self.n;
        let mut acc = Point192::Inf;
        let mut cur = pt.clone();
        while !k.is_zero() {
            if k.bit(0) {
                acc = self.add(&acc, &cur);
            }
            cur = self.add(&cur, &cur);
            k >>= 1;
        }
        acc
    }

    pub fn hash_to_scalar(&self, msg: &[u8]) -> BigUint {
        let digest = Sha256::digest(msg);
        BigUint::from_bytes_be(&digest) % &self.n
    }

    pub fn sign(&self, d: &BigUint, msg: &[u8]) -> Result<(BigUint, BigUint), String> {
        if d.is_zero() || d >= &self.n {
            return Err("private scalar out of range".to_string());
        }
        let z = self.hash_to_scalar(msg);
        for ctr in 0u32..1024 {
            let mut hasher = Sha256::new();
            hasher.update(b"ecdlp.live:v1:nonce:p192:");
            hasher.update(d.to_bytes_be());
            hasher.update(msg);
            hasher.update(ctr.to_be_bytes());
            let k = BigUint::from_bytes_be(&hasher.finalize()) % &self.n;
            if k.is_zero() {
                continue;
            }
            let Point192::Affine(rx, _) = self.scalar_mul(&self.generator(), &k) else {
                continue;
            };
            let r = rx % &self.n;
            if r.is_zero() {
                continue;
            }
            let Some(k_inv) = Self::inv_mod(&k, &self.n) else {
                continue;
            };
            let rd = Self::mul_mod(&r, d, &self.n);
            let s = Self::mul_mod(&k_inv, &Self::add_mod(&z, &rd, &self.n), &self.n);
            if s.is_zero() {
                continue;
            }
            return Ok((r, s));
        }
        Err("nonce search exhausted".to_string())
    }

    pub fn verify(&self, qx: &BigUint, qy: &BigUint, msg: &[u8], r: &BigUint, s: &BigUint) -> bool {
        if !self.is_on_curve(qx, qy) {
            return false;
        }
        if r.is_zero() || r >= &self.n || s.is_zero() || s >= &self.n {
            return false;
        }
        let z = self.hash_to_scalar(msg);
        let Some(w) = Self::inv_mod(s, &self.n) else {
            return false;
        };
        let u1 = Self::mul_mod(&z, &w, &self.n);
        let u2 = Self::mul_mod(r, &w, &self.n);
        let p1 = self.scalar_mul(&self.generator(), &u1);
        let p2 = self.scalar_mul(&Point192::Affine(qx.clone(), qy.clone()), &u2);
        match self.add(&p1, &p2) {
            Point192::Inf => false,
            Point192::Affine(x, _) => (x % &self.n) == *r,
        }
    }

    pub fn encode_coord(v: &BigUint) -> [u8; 24] {
        let raw = v.to_bytes_be();
        let mut out = [0u8; 24];
        let start = 24usize.saturating_sub(raw.len());
        let src_start = raw.len().saturating_sub(24);
        out[start..].copy_from_slice(&raw[src_start..]);
        out
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_p192_order_and_ecdsa() {
        let c = Secp192r1::params();
        assert!(c.is_on_curve(&c.gx, &c.gy));
        assert_eq!(c.scalar_mul(&c.generator(), &c.n), Point192::Inf);
        let d = BigUint::parse_bytes(b"1234567890abcdef1234567890abcdef", 16).unwrap();
        let Point192::Affine(qx, qy) = c.scalar_mul(&c.generator(), &d) else {
            panic!("inf");
        };
        let msg = b"ecdlp.live|v1|p192|34541812|alice";
        let (r, s) = c.sign(&d, msg).unwrap();
        assert!(c.verify(&qx, &qy, msg, &r, &s));
        assert!(!c.verify(&qx, &qy, b"wrong", &r, &s));
    }
}
