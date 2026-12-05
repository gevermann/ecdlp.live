use crate::rfc6979::{bits2int, is_low_s, normalize_low_s, Rfc6979Sha256};
use num_bigint::BigUint;
use num_traits::{One, Zero};
use sha2::{Digest, Sha256};

/// SEC 2 v2 standardized 160-bit prime curve secp160r1 ("P-160"):
/// p  = 2^160 - 2^31 - 1 = 0xffffffffffffffffffffffffffffffff7fffffff (p ≡ 3 mod 4)
/// a  = p - 3            = 0xffffffffffffffffffffffffffffffff7ffffffc
/// b  = 0x1c97befc54bd7a8b65acf89f81d4d4adc565fa45
/// n  = 0x0100000000000000000001f4c8f927aed3ca752257 (161-bit prime, cofactor = 1)
/// Gx = 0x4a96b5688ef573284664698968c38bb913cbfc82
/// Gy = 0x23a628553168947d59dcc912042351377ac5fb32
pub struct Secp160r1 {
    pub p: BigUint,
    pub a: BigUint,
    pub b: BigUint,
    pub n: BigUint,
    pub gx: BigUint,
    pub gy: BigUint,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Point160 {
    Inf,
    Affine(BigUint, BigUint),
}

impl Secp160r1 {
    pub fn params() -> Self {
        let h = |s: &str| BigUint::parse_bytes(s.as_bytes(), 16).unwrap();
        Self {
            p: h("ffffffffffffffffffffffffffffffff7fffffff"),
            a: h("ffffffffffffffffffffffffffffffff7ffffffc"),
            b: h("1c97befc54bd7a8b65acf89f81d4d4adc565fa45"),
            n: h("0100000000000000000001f4c8f927aed3ca752257"),
            gx: h("4a96b5688ef573284664698968c38bb913cbfc82"),
            gy: h("23a628553168947d59dcc912042351377ac5fb32"),
        }
    }

    pub fn generator(&self) -> Point160 {
        Point160::Affine(self.gx.clone(), self.gy.clone())
    }

    pub fn add_mod(a: &BigUint, b: &BigUint, m: &BigUint) -> BigUint {
        (a + b) % m
    }

    pub fn sub_mod(a: &BigUint, b: &BigUint, m: &BigUint) -> BigUint {
        let a_m = a % m;
        let b_m = b % m;
        if a_m >= b_m {
            a_m - b_m
        } else {
            m - (b_m - a_m)
        }
    }

    pub fn mul_mod(a: &BigUint, b: &BigUint, m: &BigUint) -> BigUint {
        (a * b) % m
    }

    /// Modular inverse for prime modulus m via Fermat's little theorem a^(m-2) mod m
    fn inv_mod(a: &BigUint, m: &BigUint) -> Option<BigUint> {
        let a_m = a % m;
        if a_m.is_zero() {
            return None;
        }
        let exp = m - BigUint::from(2u32);
        Some(a_m.modpow(&exp, m))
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

    pub fn sqrt_mod_p(&self, v: &BigUint) -> Option<BigUint> {
        let v_m = v % &self.p;
        if v_m.is_zero() {
            return Some(BigUint::zero());
        }
        // p ≡ 3 (mod 4) => sqrt(v) = v^((p+1)/4) mod p
        let exp: BigUint = (&self.p + BigUint::one()) >> 2;
        let r = v_m.modpow(&exp, &self.p);
        if Self::mul_mod(&r, &r, &self.p) == v_m {
            Some(r)
        } else {
            None
        }
    }

    pub fn add(&self, p1: &Point160, p2: &Point160) -> Point160 {
        match (p1, p2) {
            (Point160::Inf, q) | (q, Point160::Inf) => q.clone(),
            (Point160::Affine(x1, y1), Point160::Affine(x2, y2)) => {
                if x1 == x2 {
                    if Self::add_mod(y1, y2, &self.p).is_zero() {
                        return Point160::Inf;
                    }
                    let x1_sq = Self::mul_mod(x1, x1, &self.p);
                    let num = Self::add_mod(
                        &Self::mul_mod(&BigUint::from(3u32), &x1_sq, &self.p),
                        &self.a,
                        &self.p,
                    );
                    let den = Self::add_mod(y1, y1, &self.p);
                    let Some(inv) = Self::inv_mod(&den, &self.p) else {
                        return Point160::Inf;
                    };
                    let lam = Self::mul_mod(&num, &inv, &self.p);
                    let x3 = Self::sub_mod(
                        &Self::sub_mod(&Self::mul_mod(&lam, &lam, &self.p), x1, &self.p),
                        x2,
                        &self.p,
                    );
                    let y3 = Self::sub_mod(
                        &Self::mul_mod(&lam, &Self::sub_mod(x1, &x3, &self.p), &self.p),
                        y1,
                        &self.p,
                    );
                    Point160::Affine(x3, y3)
                } else {
                    let num = Self::sub_mod(y2, y1, &self.p);
                    let den = Self::sub_mod(x2, x1, &self.p);
                    let Some(inv) = Self::inv_mod(&den, &self.p) else {
                        return Point160::Inf;
                    };
                    let lam = Self::mul_mod(&num, &inv, &self.p);
                    let x3 = Self::sub_mod(
                        &Self::sub_mod(&Self::mul_mod(&lam, &lam, &self.p), x1, &self.p),
                        x2,
                        &self.p,
                    );
                    let y3 = Self::sub_mod(
                        &Self::mul_mod(&lam, &Self::sub_mod(x1, &x3, &self.p), &self.p),
                        y1,
                        &self.p,
                    );
                    Point160::Affine(x3, y3)
                }
            }
        }
    }

    pub fn scalar_mul(&self, pt: &Point160, k: &BigUint) -> Point160 {
        let mut k = k % &self.n;
        let mut acc = Point160::Inf;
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
        bits2int(&digest, self.n.bits() as usize) % &self.n
    }

    pub fn sign(&self, d: &BigUint, msg: &[u8]) -> Result<(BigUint, BigUint), String> {
        if d.is_zero() || d >= &self.n {
            return Err("private scalar out of range".to_string());
        }
        let h1: [u8; 32] = Sha256::digest(msg).into();
        let z = self.hash_to_scalar(msg);
        let mut drbg = Rfc6979Sha256::new(&self.n, d, &h1);
        for _ in 0..1024 {
            let k = drbg.next_k();
            let Point160::Affine(rx, _) = self.scalar_mul(&self.generator(), &k) else {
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
            return Ok((r, normalize_low_s(s, &self.n)));
        }
        Err("RFC 6979 nonce search exhausted".to_string())
    }

    pub fn verify(&self, qx: &BigUint, qy: &BigUint, msg: &[u8], r: &BigUint, s: &BigUint) -> bool {
        if !self.is_on_curve(qx, qy) {
            return false;
        }
        if r.is_zero() || r >= &self.n || !is_low_s(s, &self.n) {
            return false;
        }
        let z = self.hash_to_scalar(msg);
        let Some(w) = Self::inv_mod(s, &self.n) else {
            return false;
        };
        let u1 = Self::mul_mod(&z, &w, &self.n);
        let u2 = Self::mul_mod(r, &w, &self.n);
        let p1 = self.scalar_mul(&self.generator(), &u1);
        let p2 = self.scalar_mul(&Point160::Affine(qx.clone(), qy.clone()), &u2);
        match self.add(&p1, &p2) {
            Point160::Inf => false,
            Point160::Affine(x, _) => (x % &self.n) == *r,
        }
    }

    /// Encode field coordinate (20 bytes for 160-bit p)
    pub fn encode_coord(v: &BigUint) -> [u8; 20] {
        let raw = v.to_bytes_be();
        let mut out = [0u8; 20];
        let start = 20usize.saturating_sub(raw.len());
        let src_start = raw.len().saturating_sub(20);
        out[start..].copy_from_slice(&raw[src_start..]);
        out
    }

    /// Encode scalar component (21 bytes for 161-bit n per IEEE P1363)
    pub fn encode_scalar(v: &BigUint) -> [u8; 21] {
        let raw = v.to_bytes_be();
        let mut out = [0u8; 21];
        let start = 21usize.saturating_sub(raw.len());
        let src_start = raw.len().saturating_sub(21);
        out[start..].copy_from_slice(&raw[src_start..]);
        out
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_p160_order_and_ecdsa() {
        let c = Secp160r1::params();
        assert_eq!(c.n.bits(), 161);
        assert!(c.is_on_curve(&c.gx, &c.gy));
        assert_eq!(c.scalar_mul(&c.generator(), &c.n), Point160::Inf);
        let d = BigUint::parse_bytes(b"aa374ffc3ce144e6b073307972cb6d57b2a4e982", 16).unwrap();
        let Point160::Affine(qx, qy) = c.scalar_mul(&c.generator(), &d) else {
            panic!("inf");
        };
        let msg = b"ecdlp.live|v1|p160|34541812|alice";
        let (r, s) = c.sign(&d, msg).unwrap();
        assert!(is_low_s(&s, &c.n));
        assert!(c.verify(&qx, &qy, msg, &r, &s));
        assert!(!c.verify(&qx, &qy, msg, &r, &(&c.n - &s)));
        assert!(!c.verify(&qx, &qy, b"wrong", &r, &s));
    }
}
