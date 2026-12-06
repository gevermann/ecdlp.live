//! Pure-Rust IETF RFC 6979 deterministic nonce generation (HMAC-SHA256 DRBG)
//! and canonical low-s anti-malleability helpers for arbitrary prime-order curves.

#[cfg(feature = "full-curves")]
use num_bigint::BigUint;
#[cfg(feature = "full-curves")]
use num_traits::Zero;
use sha2::{Digest, Sha256};

const SHA256_BLOCK_LEN: usize = 64;
const SHA256_OUT_LEN: usize = 32;

/// RFC 2104 HMAC-SHA256 supporting multi-slice messages with zero extra crate dependencies.
pub fn hmac_sha256(key: &[u8], parts: &[&[u8]]) -> [u8; SHA256_OUT_LEN] {
    let mut k_block = [0u8; SHA256_BLOCK_LEN];
    if key.len() > SHA256_BLOCK_LEN {
        let digest = Sha256::digest(key);
        k_block[..SHA256_OUT_LEN].copy_from_slice(&digest);
    } else {
        k_block[..key.len()].copy_from_slice(key);
    }

    let mut ipad = [0x36u8; SHA256_BLOCK_LEN];
    let mut opad = [0x5cu8; SHA256_BLOCK_LEN];
    for i in 0..SHA256_BLOCK_LEN {
        ipad[i] ^= k_block[i];
        opad[i] ^= k_block[i];
    }

    let mut inner = Sha256::new();
    inner.update(ipad);
    for p in parts {
        inner.update(p);
    }
    let inner_hash = inner.finalize();

    let mut outer = Sha256::new();
    outer.update(opad);
    outer.update(inner_hash);
    let out = outer.finalize();
    let mut arr = [0u8; SHA256_OUT_LEN];
    arr.copy_from_slice(&out);
    arr
}

/// Zero-allocation RFC 6979 §2.3.2 & FIPS 186-4 `bits2int` for curve orders `qlen <= 64`.
/// Returns the leftmost `qlen` bits of big-endian bitstring `b` when `b.len() * 8 > qlen`.
#[inline]
pub fn bits2int_u64(b: &[u8], qlen: usize) -> u64 {
    debug_assert!(qlen > 0 && qlen <= 64);
    let blen = b.len() * 8;
    if blen > qlen {
        let rlen = qlen.div_ceil(8);
        let mut buf = [0u8; 8];
        buf[8 - rlen..].copy_from_slice(&b[..rlen]);
        u64::from_be_bytes(buf) >> (rlen * 8 - qlen)
    } else {
        let mut buf = [0u8; 8];
        buf[8 - b.len()..].copy_from_slice(b);
        u64::from_be_bytes(buf)
    }
}

/// Zero-allocation RFC 6979 §2.3.3 `int2octets` for `qlen <= 64`.
/// Returns `(buf, rlen)` where the active big-endian bytes are `&buf[8 - rlen..8]`.
#[inline]
pub fn int2octets_u64(v: u64, qlen: usize) -> ([u8; 8], usize) {
    debug_assert!(qlen > 0 && qlen <= 64);
    (v.to_be_bytes(), qlen.div_ceil(8))
}

/// Zero-allocation RFC 6979 §2.3.4 `bits2octets` for `qlen <= 64`.
#[inline]
pub fn bits2octets_u64(b: &[u8], q: u64, qlen: usize) -> ([u8; 8], usize) {
    let z1 = bits2int_u64(b, qlen);
    let z2 = z1 % q;
    int2octets_u64(z2, qlen)
}

/// Zero-BigUint deterministic IETF RFC 6979 §3.2 nonce generator (HMAC-SHA256)
/// for small prime-order curves (`q < 2^64`). Bit-for-bit identical to `Rfc6979Sha256`.
pub struct Rfc6979Sha256U64 {
    q: u64,
    qlen: usize,
    k: [u8; SHA256_OUT_LEN],
    v: [u8; SHA256_OUT_LEN],
    first_round: bool,
}

impl Rfc6979Sha256U64 {
    /// Initialize HMAC_DRBG from group order `q` (1 < q < 2^64), private scalar `x` (1 <= x < q),
    /// and precomputed message digest `h1 = SHA-256(msg)`.
    pub fn new(q: u64, x: u64, h1: &[u8; SHA256_OUT_LEN]) -> Self {
        let qlen = (64 - q.leading_zeros()) as usize;
        let (x_buf, rlen) = int2octets_u64(x, qlen);
        let (h_buf, _) = bits2octets_u64(h1, q, qlen);
        let x_octets = &x_buf[8 - rlen..];
        let h_octets = &h_buf[8 - rlen..];

        // Step b & c
        let mut v = [0x01u8; SHA256_OUT_LEN];
        let mut k = [0x00u8; SHA256_OUT_LEN];

        // Step d & e
        k = hmac_sha256(&k, &[&v, &[0x00], x_octets, h_octets]);
        v = hmac_sha256(&k, &[&v]);

        // Step f & g
        k = hmac_sha256(&k, &[&v, &[0x01], x_octets, h_octets]);
        v = hmac_sha256(&k, &[&v]);

        Self {
            q,
            qlen,
            k,
            v,
            first_round: true,
        }
    }

    /// Generate the next RFC 6979 §3.2 step h candidate `k` in `[1, q - 1]`.
    /// Since `rlen <= 8 < 32 == SHA256_OUT_LEN`, a single HMAC step always produces enough octets.
    pub fn next_k(&mut self) -> u64 {
        loop {
            if !self.first_round {
                self.k = hmac_sha256(&self.k, &[&self.v, &[0x00]]);
                self.v = hmac_sha256(&self.k, &[&self.v]);
            }
            self.first_round = false;

            self.v = hmac_sha256(&self.k, &[&self.v]);
            let cand = bits2int_u64(&self.v, self.qlen);
            if cand != 0 && cand < self.q {
                return cand;
            }
        }
    }
}

/// RFC 6979 §2.3.2 & FIPS 186-4 `bits2int`:
/// Converts a big-endian bitstring `b` to an integer truncated to the leftmost `qlen` bits
/// when `blen > qlen`.
#[cfg(feature = "full-curves")]
pub fn bits2int(b: &[u8], qlen: usize) -> BigUint {
    let blen = b.len() * 8;
    let v = BigUint::from_bytes_be(b);
    if blen > qlen {
        v >> (blen - qlen)
    } else {
        v
    }
}

/// RFC 6979 §2.3.3 `int2octets`:
/// Encodes `v` (0 <= v < q) as big-endian bytes zero-padded to `rlen = ceil(qlen / 8)`.
#[cfg(feature = "full-curves")]
pub fn int2octets(v: &BigUint, qlen: usize) -> Vec<u8> {
    let rlen = qlen.div_ceil(8);
    let raw = v.to_bytes_be();
    let mut out = vec![0u8; rlen];
    if raw.len() >= rlen {
        out.copy_from_slice(&raw[raw.len() - rlen..]);
    } else {
        out[rlen - raw.len()..].copy_from_slice(&raw);
    }
    out
}

/// RFC 6979 §2.3.4 `bits2octets`:
/// `int2octets(bits2int(b, qlen) mod q, qlen)`
#[cfg(feature = "full-curves")]
pub fn bits2octets(b: &[u8], q: &BigUint, qlen: usize) -> Vec<u8> {
    let z1 = bits2int(b, qlen);
    let z2 = z1 % q;
    int2octets(&z2, qlen)
}

/// Returns true iff `1 <= s <= floor(n / 2)` (canonical low-s anti-malleability rule).
#[cfg(feature = "full-curves")]
pub fn is_low_s(s: &BigUint, n: &BigUint) -> bool {
    if s.is_zero() || s >= n {
        return false;
    }
    let half_n = n >> 1;
    *s <= half_n
}

/// Normalizes an ECDSA scalar `s` to its canonical low-s representative `min(s, n - s)`.
#[cfg(feature = "full-curves")]
pub fn normalize_low_s(s: BigUint, n: &BigUint) -> BigUint {
    let half_n = n >> 1;
    if s > half_n {
        n - s
    } else {
        s
    }
}

/// Deterministic IETF RFC 6979 §3.2 nonce generator using HMAC-SHA256.
#[cfg(feature = "full-curves")]
pub struct Rfc6979Sha256 {
    q: BigUint,
    qlen: usize,
    rlen: usize,
    k: [u8; SHA256_OUT_LEN],
    v: [u8; SHA256_OUT_LEN],
    first_round: bool,
}

#[cfg(feature = "full-curves")]
impl Rfc6979Sha256 {
    /// Initialize HMAC_DRBG from group order `q`, private scalar `x` (1 <= x < q),
    /// and precomputed message digest `h1 = SHA-256(msg)`.
    pub fn new(q: &BigUint, x: &BigUint, h1: &[u8; SHA256_OUT_LEN]) -> Self {
        let qlen = q.bits() as usize;
        let rlen = qlen.div_ceil(8);
        let x_octets = int2octets(x, qlen);
        let h_octets = bits2octets(h1, q, qlen);

        // Step b & c
        let mut v = [0x01u8; SHA256_OUT_LEN];
        let mut k = [0x00u8; SHA256_OUT_LEN];

        // Step d & e
        k = hmac_sha256(&k, &[&v, &[0x00], &x_octets, &h_octets]);
        v = hmac_sha256(&k, &[&v]);

        // Step f & g
        k = hmac_sha256(&k, &[&v, &[0x01], &x_octets, &h_octets]);
        v = hmac_sha256(&k, &[&v]);

        Self {
            q: q.clone(),
            qlen,
            rlen,
            k,
            v,
            first_round: true,
        }
    }

    /// Generate the next RFC 6979 §3.2 step h candidate `k` in `[1, q - 1]`.
    pub fn next_k(&mut self) -> BigUint {
        loop {
            if !self.first_round {
                self.k = hmac_sha256(&self.k, &[&self.v, &[0x00]]);
                self.v = hmac_sha256(&self.k, &[&self.v]);
            }
            self.first_round = false;

            let mut t = Vec::with_capacity(self.rlen + SHA256_OUT_LEN);
            while t.len() < self.rlen {
                self.v = hmac_sha256(&self.k, &[&self.v]);
                t.extend_from_slice(&self.v);
            }
            let cand = bits2int(&t, self.qlen);
            if !cand.is_zero() && cand < self.q {
                return cand;
            }
        }
    }
}

#[cfg(all(test, feature = "full-curves"))]
mod tests {
    use super::*;
    use crate::small_curve::{CURVE_36, CURVE_52, CURVE_64};
    use num_traits::ToPrimitive;

    #[test]
    fn test_rfc6979_appendix_a25_p256_sha256_sample() {
        // Official IETF RFC 6979 Appendix A.2.5 (NIST P-256, SHA-256, message = "sample")
        let q = BigUint::parse_bytes(
            b"FFFFFFFF00000000FFFFFFFFFFFFFFFFBCE6FAADA7179E84F3B9CAC2FC632551",
            16,
        )
        .unwrap();
        let x = BigUint::parse_bytes(
            b"C9AFA9D845BA75166B5C215767B1D6934E50C3DB36E89B127B8A622B120F6721",
            16,
        )
        .unwrap();
        let h1: [u8; 32] = Sha256::digest(b"sample").into();
        let mut drbg = Rfc6979Sha256::new(&q, &x, &h1);
        let k = drbg.next_k();
        let expected_k = BigUint::parse_bytes(
            b"A6E3C57DD01ABE90086538398355DD4C3B17AA873382B0F24D6129493D8AAD60",
            16,
        )
        .unwrap();
        assert_eq!(k, expected_k);
    }

    #[test]
    fn test_rfc6979_matches_rustcrypto_p256_signer() {
        use p256::ecdsa::signature::Signer;
        use p256::ecdsa::{Signature, SigningKey};

        let x_bytes =
            hex::decode("C9AFA9D845BA75166B5C215767B1D6934E50C3DB36E89B127B8A622B120F6721")
                .unwrap();
        let sk = SigningKey::from_slice(&x_bytes).unwrap();
        let sig: Signature = sk.sign(b"sample");
        let sig_hex = hex::encode(sig.to_bytes());
        // RFC 6979 Appendix A.2.5 exact r and s (before low-s normalization)
        assert_eq!(
            sig_hex,
            "efd48b2aacb6a8fd1140dd9cd45e81d69d2c877b56aaf991c34d0ea84eaf3716\
             f7cb1c942d657c41d436c7a1b6e29f65f3e900dbb9aff4064dc4ab2f843acda8"
        );
    }

    #[test]
    fn test_rfc6979_u64_matches_biguint_all_small_curves() {
        let h1: [u8; 32] = Sha256::digest(b"ecdlp.live|v1|ecdlp-64|34541812|parity_check").into();
        for c in [&CURVE_36, &CURVE_52, &CURVE_64] {
            let qlen = (64 - c.n.leading_zeros()) as usize;
            let z_u64 = bits2int_u64(&h1, qlen) % c.n;
            let z_big = (bits2int(&h1, qlen) % BigUint::from(c.n)).to_u64().unwrap();
            assert_eq!(z_u64, z_big, "bits2int mismatch on {}", c.id.as_str());

            for d in [1u64, 7, c.n / 3, c.n - 1] {
                let mut d_u64 = Rfc6979Sha256U64::new(c.n, d, &h1);
                let mut d_big = Rfc6979Sha256::new(&BigUint::from(c.n), &BigUint::from(d), &h1);
                for step in 0..8 {
                    let k1 = d_u64.next_k();
                    let k2 = d_big.next_k().to_u64().unwrap();
                    assert_eq!(k1, k2, "nonce mismatch on {} d={} step={}", c.id.as_str(), d, step);
                }
            }
        }
    }
}
