use crate::curves::CurveId;
use crate::rfc6979::{bits2int, is_low_s, normalize_low_s, Rfc6979Sha256};
use num_bigint::BigUint;
use num_traits::{One, Zero};
use sha2::{Digest, Sha256};

/// Unified BigUint prime-order short Weierstrass curve arithmetic (p ≡ 3 mod 4, a = p - 3, h = 1)
/// covering all 5 mid-tier / stepping curves:
///   - ECDLP-80  (p = 2^80 - 65, b = 5, prime n < 2^80, Z = -4, L = 26)
///   - ECDLP-96  (p = 2^96 - 17, b = 73, prime n < 2^96, Z = -4, L = 28)
///   - secp112r1 (SEC 2 v2, Z = +14, L = 30)
///   - P-160     (SEC 2 secp160r1, 161-bit order n => scalar_bytes = 21, Z = +3, L = 36)
///   - P-192     (FIPS 186-4 secp192r1, Z = -5, L = 40)
#[derive(Debug, Clone)]
pub struct BigWeierstrassCurve {
    pub id: CurveId,
    pub coord_bytes: usize,
    pub scalar_bytes: usize,
    pub z_signed: i64,
    pub h2c_l_bytes: usize,
    pub p: BigUint,
    pub a: BigUint,
    pub b: BigUint,
    pub n: BigUint,
    pub gx: BigUint,
    pub gy: BigUint,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum BigPoint {
    Inf,
    Affine(BigUint, BigUint),
}

fn from_hex(h: &str) -> BigUint {
    BigUint::parse_bytes(h.as_bytes(), 16).expect("valid hex constant")
}

fn encode_fixed_be(v: &BigUint, len: usize) -> Vec<u8> {
    let raw = v.to_bytes_be();
    let mut out = vec![0u8; len];
    let start = len.saturating_sub(raw.len());
    let src_start = raw.len().saturating_sub(len);
    out[start..].copy_from_slice(&raw[src_start..]);
    out
}

impl BigWeierstrassCurve {
    pub fn for_curve(id: CurveId) -> Option<Self> {
        match id {
            // Deterministic NUMS 80-bit Crandall prime:
            // p = 2^80 - 65 ≡ 3 (mod 4), a = p - 3, smallest b >= 1 with prime n < 2^80 (b = 5),
            // smallest gx >= 2 with even gy (gx = 7), RFC 9380 Appendix H.2 Z = -4, L = 26.
            CurveId::Ecdlp80 => Some(Self {
                id,
                coord_bytes: 10,
                scalar_bytes: 10,
                z_signed: -4,
                h2c_l_bytes: 26,
                p: from_hex("ffffffffffffffffffbf"),
                a: from_hex("ffffffffffffffffffbc"),
                b: from_hex("05"),
                n: from_hex("fffffffffe820ef79bab"),
                gx: from_hex("07"),
                gy: from_hex("1112b53010172edf2664"),
            }),
            // Deterministic NUMS 96-bit Crandall prime:
            // p = 2^96 - 17 ≡ 3 (mod 4), a = p - 3, smallest b >= 1 with prime n < 2^96 (b = 73),
            // smallest gx >= 2 with even gy (gx = 2), RFC 9380 Appendix H.2 Z = -4, L = 28.
            CurveId::Ecdlp96 => Some(Self {
                id,
                coord_bytes: 12,
                scalar_bytes: 12,
                z_signed: -4,
                h2c_l_bytes: 28,
                p: from_hex("ffffffffffffffffffffffef"),
                a: from_hex("ffffffffffffffffffffffec"),
                b: from_hex("49"),
                n: from_hex("ffffffffffffc9e15e67db59"),
                gx: from_hex("02"),
                gy: from_hex("6eaad194bd901851b2f6cfaa"),
            }),
            CurveId::Secp112r1 => Some(Self {
                id,
                coord_bytes: 14,
                scalar_bytes: 14,
                z_signed: 14,
                h2c_l_bytes: 30,
                p: from_hex("db7c2abf62e35e668076bead208b"),
                a: from_hex("db7c2abf62e35e668076bead2088"),
                b: from_hex("659ef8ba043916eede8911702b22"),
                n: from_hex("db7c2abf62e35e7628dfac6561c5"),
                gx: from_hex("09487239995a5ee76b55f9c2f098"),
                gy: from_hex("a89ce5af8724c0a23e0e0ff77500"),
            }),
            CurveId::P160 => Some(Self {
                id,
                coord_bytes: 20,
                scalar_bytes: 21,
                z_signed: 3,
                h2c_l_bytes: 36,
                p: from_hex("ffffffffffffffffffffffffffffffff7fffffff"),
                a: from_hex("ffffffffffffffffffffffffffffffff7ffffffc"),
                b: from_hex("1c97befc54bd7a8b65acf89f81d4d4adc565fa45"),
                n: from_hex("0100000000000000000001f4c8f927aed3ca752257"),
                gx: from_hex("4a96b5688ef573284664698968c38bb913cbfc82"),
                gy: from_hex("23a628553168947d59dcc912042351377ac5fb32"),
            }),
            CurveId::P192 => Some(Self {
                id,
                coord_bytes: 24,
                scalar_bytes: 24,
                z_signed: -5,
                h2c_l_bytes: 40,
                p: from_hex("fffffffffffffffffffffffffffffffeffffffffffffffff"),
                a: from_hex("fffffffffffffffffffffffffffffffefffffffffffffffc"),
                b: from_hex("64210519e59c80e70fa7e9ab72243049feb8deecc146b9b1"),
                n: from_hex("ffffffffffffffffffffffff99def836146bc9b1b4d22831"),
                gx: from_hex("188da80eb03090f67cbf20eb43a18800f4ff0afd82ff1012"),
                gy: from_hex("07192b95ffc8da78631011ed6b24cdd573f977a11e794811"),
            }),
            _ => None,
        }
    }

    pub fn generator(&self) -> BigPoint {
        BigPoint::Affine(self.gx.clone(), self.gy.clone())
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
        // All 5 curves satisfy p ≡ 3 (mod 4)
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

    pub fn add(&self, p1: &BigPoint, p2: &BigPoint) -> BigPoint {
        match (p1, p2) {
            (BigPoint::Inf, q) | (q, BigPoint::Inf) => q.clone(),
            (BigPoint::Affine(x1, y1), BigPoint::Affine(x2, y2)) => {
                if x1 == x2 {
                    if Self::add_mod(y1, y2, &self.p).is_zero() {
                        return BigPoint::Inf;
                    }
                    let x1_sq = Self::mul_mod(x1, x1, &self.p);
                    let num = Self::add_mod(
                        &Self::mul_mod(&BigUint::from(3u32), &x1_sq, &self.p),
                        &self.a,
                        &self.p,
                    );
                    let den = Self::add_mod(y1, y1, &self.p);
                    let Some(inv) = Self::inv_mod(&den, &self.p) else {
                        return BigPoint::Inf;
                    };
                    let lam = Self::mul_mod(&num, &inv, &self.p);
                    let lam2 = Self::mul_mod(&lam, &lam, &self.p);
                    let x3 = Self::sub_mod(&Self::sub_mod(&lam2, x1, &self.p), x2, &self.p);
                    let dx = Self::sub_mod(x1, &x3, &self.p);
                    let y3 = Self::sub_mod(&Self::mul_mod(&lam, &dx, &self.p), y1, &self.p);
                    BigPoint::Affine(x3, y3)
                } else {
                    let num = Self::sub_mod(y2, y1, &self.p);
                    let den = Self::sub_mod(x2, x1, &self.p);
                    let Some(inv) = Self::inv_mod(&den, &self.p) else {
                        return BigPoint::Inf;
                    };
                    let lam = Self::mul_mod(&num, &inv, &self.p);
                    let lam2 = Self::mul_mod(&lam, &lam, &self.p);
                    let x3 = Self::sub_mod(&Self::sub_mod(&lam2, x1, &self.p), x2, &self.p);
                    let dx = Self::sub_mod(x1, &x3, &self.p);
                    let y3 = Self::sub_mod(&Self::mul_mod(&lam, &dx, &self.p), y1, &self.p);
                    BigPoint::Affine(x3, y3)
                }
            }
        }
    }

    pub fn scalar_mul(&self, pt: &BigPoint, k: &BigUint) -> BigPoint {
        let mut k = k % &self.n;
        let mut acc = BigPoint::Inf;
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
            let BigPoint::Affine(rx, _) = self.scalar_mul(&self.generator(), &k) else {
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
        let p2 = self.scalar_mul(&BigPoint::Affine(qx.clone(), qy.clone()), &u2);
        match self.add(&p1, &p2) {
            BigPoint::Inf => false,
            BigPoint::Affine(x, _) => (x % &self.n) == *r,
        }
    }

    pub fn encode_coord(&self, v: &BigUint) -> Vec<u8> {
        encode_fixed_be(v, self.coord_bytes)
    }

    pub fn encode_scalar(&self, v: &BigUint) -> Vec<u8> {
        encode_fixed_be(v, self.scalar_bytes)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_all_big_weierstrass_curves_order_and_ecdsa() {
        let cases = [
            (CurveId::Ecdlp80, 0xdeadbeef12345678u64),
            (CurveId::Ecdlp96, 0xcafebabe87654321u64),
            (CurveId::Secp112r1, 0xdeadbeef12345678u64),
            (CurveId::P160, 0x1122334455667788u64),
            (CurveId::P192, 0x5566778899aabbccu64),
        ];
        for (cid, d_u64) in cases {
            let c = BigWeierstrassCurve::for_curve(cid).expect("curve params");
            assert!(c.is_on_curve(&c.gx, &c.gy), "{} G not on curve", cid.as_str());
            assert_eq!(c.scalar_mul(&c.generator(), &c.n), BigPoint::Inf, "{} n*G != Inf", cid.as_str());
            let d = BigUint::from(d_u64);
            let BigPoint::Affine(qx, qy) = c.scalar_mul(&c.generator(), &d) else {
                panic!("inf");
            };
            let msg = format!("ecdlp.live|v1|{}|34570612|alice", cid.as_str());
            let (r, s) = c.sign(&d, msg.as_bytes()).unwrap();
            assert!(is_low_s(&s, &c.n));
            assert!(c.verify(&qx, &qy, msg.as_bytes(), &r, &s));
            assert!(!c.verify(&qx, &qy, msg.as_bytes(), &r, &(&c.n - &s)));
            assert!(!c.verify(&qx, &qy, b"wrong", &r, &s));
        }
    }
}
