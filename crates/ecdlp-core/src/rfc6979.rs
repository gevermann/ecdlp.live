//! Pure-Rust IETF RFC 6979 deterministic nonce generation (HMAC-SHA256 DRBG)
//! and canonical low-s anti-malleability helpers for arbitrary prime-order curves.

use num_bigint::BigUint;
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

/// RFC 6979 §2.3.2 & FIPS 186-4 `bits2int`:
/// Converts a big-endian bitstring `b` to an integer truncated to the leftmost `qlen` bits
/// when `blen > qlen`.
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
pub fn bits2octets(b: &[u8], q: &BigUint, qlen: usize) -> Vec<u8> {
    let z1 = bits2int(b, qlen);
    let z2 = z1 % q;
    int2octets(&z2, qlen)
}

/// Returns true iff `1 <= s <= floor(n / 2)` (canonical low-s anti-malleability rule).
pub fn is_low_s(s: &BigUint, n: &BigUint) -> bool {
    if s.is_zero() || s >= n {
        return false;
    }
    let half_n = n >> 1;
    *s <= half_n
}

/// Normalizes an ECDSA scalar `s` to its canonical low-s representative `min(s, n - s)`.
pub fn normalize_low_s(s: BigUint, n: &BigUint) -> BigUint {
    let half_n = n >> 1;
    if s > half_n {
        n - s
    } else {
        s
    }
}

/// Deterministic IETF RFC 6979 §3.2 nonce generator using HMAC-SHA256.
pub struct Rfc6979Sha256 {
    q: BigUint,
    qlen: usize,
    rlen: usize,
    k: [u8; SHA256_OUT_LEN],
    v: [u8; SHA256_OUT_LEN],
    first_round: bool,
}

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

#[cfg(test)]
mod tests {
    use super::*;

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
}
