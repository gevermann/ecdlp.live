#!/usr/bin/env python3
"""
Zero-dependency independent offline verifier for ecdlp.live proof bundles.

Shares ZERO code with Rust (`ecdlp-core`) or TypeScript (`worker/src/crypto.ts`).
Use this before publishing or amplifying any major milestone (BN-128, P-160, P-192,
or any production canary breach) to rule out verifier bugs in our own stack.

Usage:
  python3 scripts/independent-verify-bundle.py https://ecdlp.live/api/proof/2556/bundle
  python3 scripts/independent-verify-bundle.py path/to/ecdlp-proof-2556.json
  python3 scripts/independent-verify-bundle.py --no-drand path/to/bundle.json
  python3 scripts/independent-verify-bundle.py - < pending-bundle.json
  ECDLP_ADMIN_TOKEN="$ADMIN_TOKEN" python3 scripts/independent-verify-bundle.py https://ecdlp.live/api/admin/pending/curve/42/bundle
"""

from __future__ import annotations

import hashlib
import json
import math
import os
import re
import sys
import urllib.parse
import urllib.request
from typing import Any, Optional, Tuple

DRAND_GENESIS_SEC = 1692803367
DRAND_PERIOD_SEC = 3
DRAND_CHAIN_HASH = "52db9ba70e0cc0f6eaf7803dd07447a1f5477735fd3f661792ba94600c84e971"
BINDING_RE = re.compile(r"^[A-Za-z0-9_-]{1,256}$")


def extract_optional_binding(proof: dict[str, Any]) -> Optional[str]:
    raw = proof.get("binding")
    if raw is None or raw == "":
        return None
    if not isinstance(raw, str) or not BINDING_RE.match(raw):
        raise AssertionError(
            f"Invalid proof.binding (must match ^[A-Za-z0-9_-]{{1,256}}$): {raw!r}"
        )
    return raw

# Standard curve domain parameters for native curves not always embedded as hex in older bundles
STANDARD_CURVES: dict[str, dict[str, Any]] = {
    "secp256k1": {
        "p": 0xFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFEFFFFFC2F,
        "a": 0,
        "b": 7,
        "n": 0xFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFEBAAEDCE6AF48A03BBFD25E8CD0364141,
        "h": 1,
        "gx": 0x79BE667EF9DCBBAC55A06295CE870B07029BFCDB2DCE28D959F2815B16F81798,
        "gy": 0x483ADA7726A3C4655DA4FBFC0E1108A8FD17B448A68554199C47D08FFB10D4B8,
        "coord_bytes": 32,
        "scalar_bytes": 32,
    },
    "p256": {
        "p": 0xFFFFFFFF00000001000000000000000000000000FFFFFFFFFFFFFFFFFFFFFFFF,
        "a": 0xFFFFFFFF00000001000000000000000000000000FFFFFFFFFFFFFFFFFFFFFFFC,
        "b": 0x5AC635D8AA3A93E7B3EBBD55769886BC651D06B0CC53B0F63BCE3C3E27D2604B,
        "n": 0xFFFFFFFF00000000FFFFFFFFFFFFFFFFBCE6FAADA7179E84F3B9CAC2FC632551,
        "h": 1,
        "gx": 0x6B17D1F2E12C4247F8BCE6E563A440F277037D812DEB33A0F4A13945D898C296,
        "gy": 0x4FE342E2FE1A7F9B8EE7EB4A7C0F9E162BCE33576B315ECECBB6406837BF51F5,
        "coord_bytes": 32,
        "scalar_bytes": 32,
    },
    "brainpoolp256r1": {
        "p": 0xA9FB57DBA1EEA9BC3E660A909D838D726E3BF623D52620282013481D1F6E5377,
        "a": 0x7D5A0975FC2C3057EEF67530417AFFE7FB8055C126DC5C6CE94A4B44F330B5D9,
        "b": 0x26DC5C6CE94A4B44F330B5D9BBD77CBF958416295CF7E1CE6BCCDC18FF8C07B6,
        "n": 0xA9FB57DBA1EEA9BC3E660A909D838D718C397AA3B561A6F7901E0E82974856A7,
        "h": 1,
        "gx": 0x8BD2AEB9CB7E57CB2C4B482FFC81B7AFB9DE27E1E3BD23C23A4453BD9ACE3262,
        "gy": 0x547EF835C3DAC4FD97F8461A14611DC9C27745132DED8E545C1D54C72F046997,
        "coord_bytes": 32,
        "scalar_bytes": 32,
    },
    "p384": {
        "p": 0xFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFEFFFFFFFF0000000000000000FFFFFFFF,
        "a": 0xFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFEFFFFFFFF0000000000000000FFFFFFFC,
        "b": 0xB3312FA7E23EE7E4988E056BE3F82D19181D9C6EFE8141120314088F5013875AC656398D8A2ED19D2A85C8EDD3EC2AEF,
        "n": 0xFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFC7634D81F4372DDF581A0DB248B0A77AECEC196ACCC52973,
        "h": 1,
        "gx": 0xAA87CA22BE8B05378EB1C71EF320AD746E1D3B628BA79B9859F741E082542A385502F25DBF55296C3A545E3872760AB7,
        "gy": 0x3617DE4A96262C6F5D9E98BF9292DC29F8F41DBD289A147CE9DA3113B5F0B8C00A60B1CE1D7E819D7A431D7C90EA0E5F,
        "coord_bytes": 48,
        "scalar_bytes": 48,
    },
    "p521": {
        "p": 0x01FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF,
        "a": 0x01FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFC,
        "b": 0x0051953EB9618E1C9A1F929A21A0B68540EEA2DA725B99B315F3B8B489918EF109E156193951EC7E937B1652C0BD3BB1BF073573DF883D2C34F1EF451FD46B503F00,
        "n": 0x01FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFA51868783BF2F966B7FCC0148F709A5D03BB5C9B8899C47AEBB6FB71E91386409,
        "h": 1,
        "gx": 0x00C6858E06B70404E9CD9E3ECB662395B4429C648139053FB521F828AF606B4D3DBAA14B5E77EFE75928FE1DC127A2FFA8DE3348B3C1856A429BF97E7E31C2E5BD66,
        "gy": 0x011839296A789A3BC0045C8A5FB42C7D1BD998F54449579B446817AFBD17273E662C97EE72995EF42640C550B9013FAD0761353C7086A272C24088BE94769FD16650,
        "coord_bytes": 66,
        "scalar_bytes": 66,
    },
}

COFACTORS: dict[str, int] = {
    "curve125": 4,
    "ss-36": 4,
    "ss-52": 4,
    "ss-68": 216,
    "ss-128": 4,
    "ss-192": 4,
    "ss-224": 4,
    "ss-256": 4,
    "ss-320": 4,
    "cp3-240": 0x3EF543E4F5D9F4197DD10D3E3D2C218,
    "mnt6-159": 3,
    "ss-384": 4,
    "ss-512": 4,
    "bls12-184": 0x1147088D2B281F93,
    "bls12-256": 0x12A2659915788374EF9A0C,
    "bls12-381": 0x396C8C005555E1568C00AAAB0000AAAB,
    "bls24-509": 0x15B5152C000000000000000000,
}

# Independent canonical compressed public keys for all 12 Vault (Famous Public Key) targets
SPECIAL_KEY_EXPECTED_COMPRESSED_HEX: dict[str, str] = {
    "ppot-bn254-tau": "03163aecdcf5be147d51e37468e14ee9e017226cb5a4ad2a1e084e30dcbe31bb9b",
    "drand-loe-default": "02068f005eb8e6e4ca0a47c8a77ceaa5309a47978a7c71bc5cce96366b5d7a569937c529eeda66c7293784a9402801af31",
    "ethereum-kzg-tau": "030d3eb50121139aa34db1d545093ac9374ab7bca2c0f3bf28e27c8dcd8fc7cb42d25926fc0c97b336e9f0fb35e5a04c81",
    "github-ssh-ed25519": "e32aaa7915ceb9b449d1ba50ea2a28bb1a6e01f90bda245a2d1d87697d18a265",
    "satoshi-genesis": "03678afdb0fe5548271967f1a67130b7105cd6a828e03909a67962e0ea1f61deb6",
    "bitcoin-dormant-whale-31k": "03d6597d465408e6e11264c116dd98b539740e802dc756d7eb88741696e20dfe7d",
    "robinhood-cold-wallet": "03ef77c7307b52970194bb6ae0189b87d2b4811b59ad6203a5f0724f5df2f6c4a7",
    "dual-ec-p256": "02c97445f45cdef9f0d3e05e1e585fc297235b82b5be8ff3efca67c59852018192",
    "com-dnssec-ksk": "03b71f0465101ddbe2bf0c9455d12fa16c1cda44f4bf1ba2553418ad1f3aa9b069",
    "cloudflare-nimbus2027": "0362377f8c4d04a0084d05b7dc361ad36fb174c75d0a64af2bd920e3c7519d8c9e",
    "digicert-root-g3": "02dda7d9bb8ab80bfb0b7f21d2f0bebe73f3335d1abc34eadec69bbcd095f6f0ccd00bba615b51467e9e2d9fee8e630c17",
    "isrg-root-x2": "02cd9bd59f80830aec094af3164a3e5ccf77acde67050d1d07b6dc16fb5a8b14dbe27160c4ba459511898eea06dff72a16",
}


def is_probable_prime(n: int) -> bool:
    if n < 2:
        return False
    small = (2, 3, 5, 7, 11, 13, 17, 19, 23, 29, 31, 37, 41, 43, 47)
    for p in small:
        if n == p:
            return True
        if n % p == 0:
            return False
    s = 0
    d = n - 1
    while d % 2 == 0:
        s += 1
        d //= 2
    for a in (2, 3, 5, 7, 11, 13, 17, 19, 23, 29, 31, 37, 41, 43, 47, 53, 59):
        if a >= n:
            continue
        x = pow(a, d, n)
        if x == 1 or x == n - 1:
            continue
        for _ in range(s - 1):
            x = pow(x, 2, n)
            if x == n - 1:
                break
        else:
            return False
    return True


def ec_add(
    p: int, a: int, P: Optional[Tuple[int, int]], Q: Optional[Tuple[int, int]]
) -> Optional[Tuple[int, int]]:
    if P is None:
        return Q
    if Q is None:
        return P
    x1, y1 = P
    x2, y2 = Q
    if x1 == x2:
        if (y1 + y2) % p == 0:
            return None
        lam = ((3 * x1 * x1 + a) * pow(2 * y1, -1, p)) % p
    else:
        lam = ((y2 - y1) * pow(x2 - x1, -1, p)) % p
    x3 = (lam * lam - x1 - x2) % p
    y3 = (lam * (x1 - x3) - y1) % p
    return (x3, y3)


def ec_mul(p: int, a: int, k: int, P: Optional[Tuple[int, int]]) -> Optional[Tuple[int, int]]:
    acc: Optional[Tuple[int, int]] = None
    cur = P
    while k > 0:
        if k & 1:
            acc = ec_add(p, a, acc, cur)
        cur = ec_add(p, a, cur, cur)
        k >>= 1
    return acc


def sqrt_fp(x: int, p: int) -> Optional[int]:
    x %= p
    if x == 0:
        return 0
    if pow(x, (p - 1) // 2, p) != 1:
        return None
    if p % 4 == 3:
        return pow(x, (p + 1) // 4, p)
    # Tonelli-Shanks
    q = p - 1
    s = 0
    while q % 2 == 0:
        q //= 2
        s += 1
    z = 2
    while pow(z, (p - 1) // 2, p) != p - 1:
        z += 1
    m = s
    c = pow(z, q, p)
    t = pow(x, q, p)
    r = pow(x, (q + 1) // 2, p)
    while t != 1:
        i = 1
        t2 = pow(t, 2, p)
        while t2 != 1:
            t2 = pow(t2, 2, p)
            i += 1
        b = pow(c, 1 << (m - i - 1), p)
        m = i
        c = (b * b) % p
        t = (t * c) % p
        r = (r * b) % p
    return r


def parse_sec1_point(hex_str: str, p: int, a: int, b: int, coord_bytes: int) -> Tuple[int, int]:
    raw = bytes.fromhex(hex_str)
    if len(raw) == 1 + coord_bytes and raw[0] in (2, 3):
        x = int.from_bytes(raw[1:], "big")
        rhs = (pow(x, 3, p) + a * x + b) % p
        y = sqrt_fp(rhs, p)
        if y is None:
            raise ValueError("SEC1 compressed x has no square root mod p")
        if (y & 1) != (raw[0] & 1):
            y = (-y) % p
        return (x, y)
    if len(raw) == 1 + 2 * coord_bytes and raw[0] == 4:
        x = int.from_bytes(raw[1 : 1 + coord_bytes], "big")
        y = int.from_bytes(raw[1 + coord_bytes :], "big")
        if (y * y - (x * x * x + a * x + b)) % p != 0:
            raise ValueError("SEC1 uncompressed point not on curve")
        return (x, y)
    raise ValueError(f"Unsupported SEC1 point length {len(raw)} for coord_bytes={coord_bytes}")


def expand_message_xmd(msg: bytes, dst: bytes, len_in_bytes: int, hash_name: str) -> bytes:
    if hash_name == "SHA-256":
        H = hashlib.sha256
        b_in_bytes, s_in_bytes = 32, 64
    elif hash_name == "SHA-384":
        H = hashlib.sha384
        b_in_bytes, s_in_bytes = 48, 128
    elif hash_name == "SHA-512":
        H = hashlib.sha512
        b_in_bytes, s_in_bytes = 64, 128
    else:
        raise ValueError(f"Unsupported hash {hash_name}")

    ell = (len_in_bytes + b_in_bytes - 1) // b_in_bytes
    if ell > 255:
        raise ValueError("expand_message_xmd ell > 255")
    dst_prime = dst + bytes([len(dst)])
    z_pad = bytes(s_in_bytes)
    l_i_b_str = len_in_bytes.to_bytes(2, "big")
    msg_prime = z_pad + msg + l_i_b_str + b"\x00" + dst_prime
    b0 = H(msg_prime).digest()
    b1 = H(b0 + b"\x01" + dst_prime).digest()
    out = bytearray(b1)
    bi = b1
    for i in range(2, ell + 1):
        xored = bytes(x ^ y for x, y in zip(b0, bi))
        bi = H(xored + bytes([i]) + dst_prime).digest()
        out.extend(bi)
    return bytes(out[:len_in_bytes])


def map_sswu(p: int, a: int, b: int, z_signed: int, u: int) -> Tuple[int, int]:
    z = z_signed % p
    tv1 = (z * u * u) % p
    tv2 = (tv1 * tv1 + tv1) % p
    tv3 = (b * (tv2 + 1)) % p
    tv4 = (a * ((-tv2) % p if tv2 != 0 else z)) % p
    gx1_num = (((tv3 * tv3 + a * tv4 * tv4) % p) * tv3 + b * pow(tv4, 3, p)) % p
    x2_num = (tv1 * tv3) % p
    tv6_cu = pow(tv4, 3, p)
    ratio1 = (gx1_num * pow(tv6_cu, -1, p)) % p
    y1 = sqrt_fp(ratio1, p)
    if y1 is not None:
        x_num, y = tv3, y1
    else:
        ratio2 = (pow(tv1, 3, p) * ratio1) % p
        y2 = sqrt_fp(ratio2, p)
        assert y2 is not None, "SSWU invariant violated: neither gx1 nor gx2 is QR"
        x_num, y = x2_num, y2
    if (u & 1) != (y & 1):
        y = (-y) % p
    x = (x_num * pow(tv4, -1, p)) % p
    return (x, y)


def map_svdw(p: int, a: int, b: int, z_signed: int, u: int) -> Tuple[int, int]:
    z = z_signed % p
    g = lambda x: (x * x * x + a * x + b) % p
    inv0 = lambda x: 0 if x % p == 0 else pow(x % p, -1, p)
    c1 = g(z)
    c2 = ((-z) * pow(2, -1, p)) % p
    t = (3 * z * z + 4 * a) % p
    c3 = sqrt_fp((-c1 * t) % p, p)
    assert c3 is not None
    if (c3 & 1) == 1:
        c3 = (-c3) % p
    c4 = ((-4 * c1) * pow(t, -1, p)) % p
    tv1_init = (u * u * c1) % p
    tv2 = (1 + tv1_init) % p
    tv1 = (1 - tv1_init) % p
    tv3 = inv0(tv1 * tv2)
    tv4 = (u * tv1 * tv3 * c3) % p
    x1 = (c2 - tv4) % p
    y = sqrt_fp(g(x1), p)
    if y is not None:
        x = x1
    else:
        x2 = (c2 + tv4) % p
        y = sqrt_fp(g(x2), p)
        if y is not None:
            x = x2
        else:
            x3_base = (tv2 * tv2 * tv3) % p
            x = (x3_base * x3_base * c4 + z) % p
            y = sqrt_fp(g(x), p)
            assert y is not None
    if (u & 1) != (y & 1):
        y = (-y) % p
    return (x, y)


def verify_ed25519_pure(pub_hex: str, msg: bytes, sig_hex: str) -> Tuple[bool, str]:
    p = (1 << 255) - 19
    L = (1 << 252) + 27742317777372353535851937790883648493
    d = (-121665 * pow(121666, -1, p)) % p

    def ed_add(P: Tuple[int, int], Q: Tuple[int, int]) -> Tuple[int, int]:
        x1, y1 = P
        x2, y2 = Q
        t = (d * x1 * x2 * y1 * y2) % p
        x3 = ((x1 * y2 + x2 * y1) * pow(1 + t, -1, p)) % p
        y3 = ((y1 * y2 + x1 * x2) * pow(1 - t, -1, p)) % p
        return (x3, y3)

    def ed_mul(k: int, P: Tuple[int, int]) -> Tuple[int, int]:
        acc = (0, 1)
        cur = P
        while k > 0:
            if k & 1:
                acc = ed_add(acc, cur)
            cur = ed_add(cur, cur)
            k >>= 1
        return acc

    def ed_decode(raw: bytes) -> Tuple[int, int]:
        if len(raw) != 32:
            raise ValueError("Ed25519 point must be 32 bytes")
        y = int.from_bytes(raw, "little") & ((1 << 255) - 1)
        if y >= p:
            raise ValueError("Non-canonical Ed25519 y >= p")
        sign = raw[31] >> 7
        u = (y * y - 1) % p
        v = (d * y * y + 1) % p
        x2 = (u * pow(v, -1, p)) % p
        x = pow(x2, (p + 3) // 8, p)
        if (x * x - x2) % p != 0:
            x = (x * pow(2, (p - 1) // 4, p)) % p
        if (x * x - x2) % p != 0:
            raise ValueError("Ed25519 point not on curve")
        if x == 0 and sign == 1:
            raise ValueError("Non-canonical Ed25519 x == 0 with sign bit 1")
        if (x & 1) != sign:
            x = (-x) % p
        return (x, y)

    By = (4 * pow(5, -1, p)) % p
    Bx = ed_decode(By.to_bytes(32, "little"))[0]
    B = (Bx, By)

    pub_bytes = bytes.fromhex(pub_hex)
    sig_bytes = bytes.fromhex(sig_hex)
    if len(sig_bytes) != 64:
        return False, f"Expected 64-byte Ed25519 sig, got {len(sig_bytes)}"
    R_bytes, S_bytes = sig_bytes[:32], sig_bytes[32:]
    S = int.from_bytes(S_bytes, "little")
    if S >= L:
        return False, "Non-canonical Ed25519 S >= L"
    A = ed_decode(pub_bytes)
    if A == (0, 1):
        return False, "Ed25519 public key is identity point"
    if ed_mul(L, A) != (0, 1):
        return False, "Ed25519 public key is NOT in prime-order subgroup ([L]A != O)"
    R = ed_decode(R_bytes)
    k = int.from_bytes(hashlib.sha512(R_bytes + pub_bytes + msg).digest(), "little") % L
    lhs = ed_mul(S, B)
    rhs = ed_add(R, ed_mul(k, A))
    return (lhs == rhs, "Cofactorless RFC 8032 + prime-order subgroup check passed" if lhs == rhs else "Ed25519 equation failed")


def verify_ed448_pure(pub_hex: str, msg: bytes, sig_hex: str) -> Tuple[bool, str]:
    p = (1 << 448) - (1 << 224) - 1
    L = 0x3FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF7CCA23E9C44EDB49AED63690216CC2728DC58F552378C292AB5844F3
    d = (-39081) % p
    Bx = 0x4F1970C66BED0DED221D15A622BF36DA9E146570470F1767EA6DE324A3D3A46412AE1AF72AB66511433B80E18B00938E2626A82BC70CC05E
    By = 0x693F46716EB6BC248876203756C9C7624BEA73736CA3984087789C1E05A0C2D73AD3FF1CE67C39C4FDBD132C4ED7C8AD9808795BF230FA14
    B = (Bx, By)

    def ed448_add(P: Tuple[int, int], Q: Tuple[int, int]) -> Tuple[int, int]:
        x1, y1 = P
        x2, y2 = Q
        t = (d * x1 * x2 * y1 * y2) % p
        x3 = ((x1 * y2 + x2 * y1) * pow(1 + t, -1, p)) % p
        y3 = ((y1 * y2 - x1 * x2) * pow(1 - t, -1, p)) % p
        return (x3, y3)

    def ed448_mul(k: int, P: Tuple[int, int]) -> Tuple[int, int]:
        acc = (0, 1)
        cur = P
        while k > 0:
            if k & 1:
                acc = ed448_add(acc, cur)
            cur = ed448_add(cur, cur)
            k >>= 1
        return acc

    def ed448_decode(raw: bytes) -> Tuple[int, int]:
        if len(raw) != 57:
            raise ValueError("Ed448 point must be 57 bytes")
        if (raw[56] & 0x7F) != 0:
            raise ValueError("Non-canonical Ed448 top byte padding")
        sign = raw[56] >> 7
        y_arr = bytearray(raw)
        y_arr[56] &= 0x7F
        y = int.from_bytes(y_arr, "little")
        if y >= p:
            raise ValueError("Non-canonical Ed448 y >= p")
        y2 = (y * y) % p
        rhs = ((1 - y2) * pow((1 - d * y2) % p, -1, p)) % p
        x = pow(rhs, (p + 1) // 4, p)
        if (x * x - rhs) % p != 0:
            raise ValueError("Ed448 point not on curve")
        if x == 0 and sign == 1:
            raise ValueError("Non-canonical Ed448 x == 0 with sign bit 1")
        if (x & 1) != sign:
            x = (-x) % p
        return (x, y)

    pub_bytes = bytes.fromhex(pub_hex)
    sig_bytes = bytes.fromhex(sig_hex)
    if len(sig_bytes) != 114:
        return False, f"Expected 114-byte Ed448 sig, got {len(sig_bytes)}"
    R_bytes, S_bytes = sig_bytes[:57], sig_bytes[57:]
    S = int.from_bytes(S_bytes, "little")
    if S >= L:
        return False, "Non-canonical Ed448 S >= L"
    A = ed448_decode(pub_bytes)
    if A == (0, 1) or ed448_mul(4, A) == (0, 1) or ed448_mul(L, A) != (0, 1):
        return False, "Ed448 public key is NOT in prime-order subgroup"
    R = ed448_decode(R_bytes)
    if R == (0, 1) or ed448_mul(4, R) == (0, 1) or ed448_mul(L, R) != (0, 1):
        return False, "Ed448 R point is NOT in prime-order subgroup"
    dom4 = b"SigEd448\x00\x00"
    k = int.from_bytes(hashlib.shake_256(dom4 + R_bytes + pub_bytes + msg).digest(114), "little") % L
    lhs = ed448_mul(S, B)
    rhs = ed448_add(R, ed448_mul(k, A))
    return (lhs == rhs, "Cofactorless RFC 8032 §5.2 + prime-order subgroup check passed" if lhs == rhs else "Ed448 equation failed")


def verify_fourq_pure(
    pub_hex: str, msg: bytes, sig_hex: str, h2c_msg: Optional[bytes] = None, h2c_dst: Optional[bytes] = None
) -> Tuple[bool, str]:
    """
    Independent zero-dependency pure-Python verifier for FourQ (Costello & Longa 2015 / SchnorrQ):
    - GF(p^2) with p = 2^127 - 1, i^2 = -1; -x^2 + y^2 = 1 + d*x^2*y^2; #E = 392 * N
    - Verifies primality of p & N, basepoint G on curve and [N]G = O
    - Optionally recomputes RFC 9380 §6.7.1 FOURQ_XMD:SHA-512_ELL2_RO_ (L=32, Z=2+i, [392]P) byte-for-byte
    - Enforces strict canonical 32B encoding (bit 127 = 0, y0 < p, y1 < p, x=0 => sign=0),
      strict prime-order subgroup ([392]P != O, [N]P == O) on both A and R,
      strict canonical scalar 0 <= S < N (blocking FourQlib's N <= S < 2^246 malleability window),
      low-32B LE SHA-512 challenge h = LE(SHA-512(R || A || M)[0..32]) mod N,
      and strict cofactorless verification [S]G + [h]A == R.
    """
    p = (1 << 127) - 1
    N = 0x0029CBC14E5E0A72F05397829CBC14E5DFBD004DFE0F79992FB2540EC7768CE7
    H = 392
    d = (0x00000000000000E40000000000000142, 0x5E472F846657E0FCB3821488F1FC0C8D)
    G = (
        (0x1A3472237C2FB305286592AD7B3833AA, 0x1E1F553F2878AA9C96869FB360AC77F6),
        (0x0E3FEE9BA120785AB924A2462BCBB287, 0x6E1C4AF8630E024249A7C344844C8B5C),
    )
    ZERO, ONE = (0, 0), (1, 0)
    ID = (ZERO, ONE)

    def f2_add(a, b): return ((a[0] + b[0]) % p, (a[1] + b[1]) % p)
    def f2_sub(a, b): return ((a[0] - b[0]) % p, (a[1] - b[1]) % p)
    def f2_neg(a): return ((-a[0]) % p, (-a[1]) % p)
    def f2_mul(a, b): return ((a[0] * b[0] - a[1] * b[1]) % p, (a[0] * b[1] + a[1] * b[0]) % p)
    def f2_sq(a): return ((a[0] * a[0] - a[1] * a[1]) % p, (2 * a[0] * a[1]) % p)
    def f2_inv(a):
        norm = (a[0] * a[0] + a[1] * a[1]) % p
        if norm == 0:
            raise ValueError("GF(p^2) zero inverse")
        inv = pow(norm, -1, p)
        return ((a[0] * inv) % p, (-a[1] * inv) % p)
    def f2_sqrt(a):
        a0, a1 = a
        if a0 == 0 and a1 == 0:
            return ZERO
        exp = (p + 1) // 4
        if a1 == 0:
            r = pow(a0, exp, p)
            if (r * r) % p == a0:
                return (r, 0)
            r2 = pow((-a0) % p, exp, p)
            if (r2 * r2) % p == (-a0) % p:
                return (0, r2)
            return None
        norm = (a0 * a0 + a1 * a1) % p
        alpha = pow(norm, exp, p)
        if (alpha * alpha) % p != norm:
            return None
        inv2 = (p + 1) // 2
        delta = ((a0 + alpha) * inv2) % p
        x0 = pow(delta, exp, p)
        if (x0 * x0) % p != delta:
            delta = ((a0 - alpha) * inv2) % p
            x0 = pow(delta, exp, p)
            if (x0 * x0) % p != delta:
                return None
        x1 = (a1 * pow((2 * x0) % p, -1, p)) % p
        res = (x0, x1)
        return res if f2_sq(res) == a else None

    def on_curve(P):
        x, y = P
        x2, y2 = f2_sq(x), f2_sq(y)
        return f2_sub(y2, x2) == f2_add(ONE, f2_mul(d, f2_mul(x2, y2)))

    two_d = f2_add(d, d)
    def ext_add(P1, P2):
        X1, Y1, Z1, T1 = P1
        X2, Y2, Z2, T2 = P2
        A_ = f2_mul(f2_sub(Y1, X1), f2_sub(Y2, X2))
        B_ = f2_mul(f2_add(Y1, X1), f2_add(Y2, X2))
        C_ = f2_mul(two_d, f2_mul(T1, T2))
        D_ = f2_mul((2, 0), f2_mul(Z1, Z2))
        E_ = f2_sub(B_, A_)
        F_ = f2_sub(D_, C_)
        G_ = f2_add(D_, C_)
        H_ = f2_add(B_, A_)
        return (f2_mul(E_, F_), f2_mul(G_, H_), f2_mul(F_, G_), f2_mul(E_, H_))

    def to_ext(P): return (P[0], P[1], ONE, f2_mul(P[0], P[1]))
    def to_aff(P):
        iz = f2_inv(P[2])
        return (f2_mul(P[0], iz), f2_mul(P[1], iz))
    def fq_add(P, Q): return to_aff(ext_add(to_ext(P), to_ext(Q)))
    def fq_mul(k, P):
        acc, cur = (ZERO, ONE, ONE, ZERO), to_ext(P)
        while k > 0:
            if k & 1:
                acc = ext_add(acc, cur)
            cur = ext_add(cur, cur)
            k >>= 1
        return to_aff(acc)

    def sign_bit(x):
        v = x[1] if x[0] == 0 else x[0]
        return (v >> 126) & 1

    def fq_encode(P):
        (x0, x1), (y0, y1) = P
        b = bytearray(y0.to_bytes(16, "little") + y1.to_bytes(16, "little"))
        b[31] |= sign_bit((x0, x1)) << 7
        return bytes(b)

    def fq_decode(raw: bytes):
        if len(raw) != 32:
            raise ValueError("FourQ point must be 32 bytes")
        if raw[15] & 0x80:
            raise ValueError("Non-canonical FourQ point (bit 127 != 0)")
        sign = raw[31] >> 7
        y0 = int.from_bytes(raw[:16], "little")
        y1_arr = bytearray(raw[16:32])
        y1_arr[15] &= 0x7F
        y1 = int.from_bytes(y1_arr, "little")
        if y0 >= p or y1 >= p:
            raise ValueError("Non-canonical FourQ coordinate y >= p")
        y = (y0, y1)
        y2 = f2_sq(y)
        x2 = f2_mul(f2_sub(y2, ONE), f2_inv(f2_add(f2_mul(d, y2), ONE)))
        x = f2_sqrt(x2)
        if x is None:
            raise ValueError("FourQ point not on curve")
        if x == ZERO and sign == 1:
            raise ValueError("Non-canonical FourQ x == 0 with sign bit 1")
        if sign_bit(x) != sign:
            x = f2_neg(x)
        pt = (x, y)
        if not on_curve(pt):
            raise ValueError("Decoded FourQ point failed curve equation")
        return pt

    assert is_probable_prime(p) and is_probable_prime(N), "FourQ domain primes invalid!"
    assert on_curve(G) and fq_mul(N, G) == ID, "FourQ generator G invalid!"

    if h2c_msg is not None and h2c_dst is not None:
        J = f2_mul((2, 0), f2_mul(f2_sub(ONE, d), f2_inv(f2_add(ONE, d))))
        K = f2_mul((p - 4, 0), f2_inv(f2_add(ONE, d)))
        c1 = f2_mul(J, f2_inv(K))
        c2 = f2_inv(f2_sq(K))
        Z = (2, 1)
        sgn0 = lambda a: (a[0] & 1) if a[0] != 0 else (a[1] & 1)

        def map_ell2(u_in):
            x1 = f2_mul(f2_neg(c1), f2_inv(f2_add(ONE, f2_mul(Z, f2_sq(u_in)))))
            gx1 = f2_add(f2_mul(x1, f2_sq(x1)), f2_add(f2_mul(c1, f2_sq(x1)), f2_mul(c2, x1)))
            x2 = f2_sub(f2_neg(x1), c1)
            gx2 = f2_add(f2_mul(x2, f2_sq(x2)), f2_add(f2_mul(c1, f2_sq(x2)), f2_mul(c2, x2)))
            y1 = f2_sqrt(gx1)
            if y1 is not None:
                ux, vy = x1, (y1 if sgn0(y1) == 0 else f2_neg(y1))
            else:
                y2 = f2_sqrt(gx2)
                assert y2 is not None
                ux, vy = x2, (y2 if sgn0(y2) == 1 else f2_neg(y2))
            s = f2_mul(K, ux)
            t = f2_mul(K, vy)
            return (f2_mul(s, f2_inv(t)), f2_mul(f2_sub(s, ONE), f2_inv(f2_add(s, ONE))))

        uniform = expand_message_xmd(h2c_msg, h2c_dst, 128, "SHA-512")
        u0 = (int.from_bytes(uniform[0:32], "big") % p, int.from_bytes(uniform[32:64], "big") % p)
        u1 = (int.from_bytes(uniform[64:96], "big") % p, int.from_bytes(uniform[96:128], "big") % p)
        q_derived = fq_mul(H, fq_add(map_ell2(u0), map_ell2(u1)))
        derived_hex = fq_encode(q_derived).hex()
        if derived_hex != pub_hex.lower():
            return False, f"RFC 9380 FourQ H2C mismatch! derived={derived_hex}, bundle={pub_hex}"

    pub_bytes = bytes.fromhex(pub_hex)
    sig_bytes = bytes.fromhex(sig_hex)
    if len(sig_bytes) != 64:
        return False, f"Expected 64-byte SchnorrQ sig, got {len(sig_bytes)}"
    R_bytes, S_bytes = sig_bytes[:32], sig_bytes[32:]
    S = int.from_bytes(S_bytes, "little")
    if S >= N:
        return False, "Non-canonical SchnorrQ S >= N rejected"
    try:
        A = fq_decode(pub_bytes)
    except ValueError as err:
        return False, f"Invalid FourQ public key: {err}"
    if A == ID or fq_mul(H, A) == ID or fq_mul(N, A) != ID:
        return False, "FourQ public key is NOT in prime-order subgroup ([N]A != O)"
    try:
        R = fq_decode(R_bytes)
    except ValueError as err:
        return False, f"Invalid FourQ R point: {err}"
    if R == ID or fq_mul(H, R) == ID or fq_mul(N, R) != ID:
        return False, "FourQ R point is NOT in prime-order subgroup ([N]R != O)"
    h = int.from_bytes(hashlib.sha512(R_bytes + pub_bytes + msg).digest()[:32], "little") % N
    R_check = fq_add(fq_mul(S, G), fq_mul(h, A))
    ok = (R_check == R) and (fq_encode(R_check) == R_bytes)
    return (
        ok,
        "Cofactorless SchnorrQ (0<=S<N, low-32B SHA-512, [N]A=[N]R=O, RFC 9380 H2C) passed"
        if ok
        else "SchnorrQ equation ([S]G + [h]A == R) failed",
    )


FOURQ_N = 0x0029CBC14E5E0A72F05397829CBC14E5DFBD004DFE0F79992FB2540EC7768CE7


def load_bundle(source: str) -> dict[str, Any]:
    if source == "-":
        return json.load(sys.stdin)
    if source.startswith("http://") or source.startswith("https://"):
        parsed = urllib.parse.urlparse(source)
        headers = {"User-Agent": "ecdlp-independent-verifier/1.1"}
        admin_token = os.environ.get("ECDLP_ADMIN_TOKEN", "").strip()
        is_safe_admin_url = (
            parsed.path.startswith("/api/admin/")
            and (
                parsed.scheme == "https"
                or (parsed.scheme == "http" and parsed.hostname in ("localhost", "127.0.0.1"))
            )
        )
        if admin_token and is_safe_admin_url:
            headers["Authorization"] = f"Bearer {admin_token}"
        req = urllib.request.Request(source, headers=headers)
        with urllib.request.urlopen(req, timeout=15) as resp:
            return json.loads(resp.read().decode("utf-8"))
    with open(source, "r", encoding="utf-8") as f:
        return json.load(f)


def resolve_weierstrass_params(cid: str, curve: dict[str, Any]) -> Tuple[int, int, int, int, int, int, int, int, int]:
    params_hex = curve.get("parametersHex")
    if isinstance(params_hex, dict):
        p = int(params_hex["p"], 16)
        a = int(params_hex["a"], 16)
        b = int(params_hex["b"], 16)
        n = int(params_hex["n"], 16)
        gx = int(params_hex["gx"], 16)
        gy = int(params_hex["gy"], 16)
        h = int(params_hex["h"], 16) if "h" in params_hex else COFACTORS.get(cid, 1)
        coord_bytes = (p.bit_length() + 7) // 8
        scalar_bytes = (n.bit_length() + 7) // 8
        return p, a, b, n, h, gx, gy, coord_bytes, scalar_bytes
    if cid in STANDARD_CURVES:
        sc = STANDARD_CURVES[cid]
        return (
            sc["p"],
            sc["a"],
            sc["b"],
            sc["n"],
            sc["h"],
            sc["gx"],
            sc["gy"],
            sc["coord_bytes"],
            sc["scalar_bytes"],
        )
    raise ValueError(f"Missing curve parameters for {cid}")


def verify_ecdsa_p1363(
    p: int,
    a: int,
    n: int,
    gx: int,
    gy: int,
    Q: Tuple[int, int],
    scalar_bytes: int,
    sig_scheme: str,
    expected_msg: str,
    sig_hex: str,
) -> None:
    sig_raw = bytes.fromhex(sig_hex)
    assert len(sig_raw) == 2 * scalar_bytes, (
        f"Expected {2 * scalar_bytes}-byte P1363 signature, got {len(sig_raw)} bytes"
    )
    r = int.from_bytes(sig_raw[:scalar_bytes], "big")
    s = int.from_bytes(sig_raw[scalar_bytes:], "big")
    assert 1 <= r < n, "ECDSA r out of range"
    assert 1 <= s <= n // 2, "ECDSA s failed strict low-s anti-malleability rule!"

    if sig_scheme == "ECDSA-SHA512":
        digest = hashlib.sha512(expected_msg.encode("utf-8")).digest()
    elif sig_scheme == "ECDSA-SHA384":
        digest = hashlib.sha384(expected_msg.encode("utf-8")).digest()
    else:
        digest = hashlib.sha256(expected_msg.encode("utf-8")).digest()
    qlen = n.bit_length()
    blen = len(digest) * 8
    z_int = int.from_bytes(digest, "big")
    if blen > qlen:
        z_int >>= blen - qlen
    z_int %= n

    w = pow(s, -1, n)
    u1 = (z_int * w) % n
    u2 = (r * w) % n
    R_pt = ec_add(p, a, ec_mul(p, a, u1, (gx, gy)), ec_mul(p, a, u2, Q))
    assert R_pt is not None and (R_pt[0] % n) == r, "ECDSA verification equation FAILED!"


def print_pending_banner(bundle: dict[str, Any]) -> None:
    val = bundle.get("validation")
    if isinstance(val, dict):
        fp = str(val.get("signatureFingerprintSha256", ""))
        print(f"*** PENDING VALIDATION RECEIPT #{val.get('pendingId')} (status={val.get('status')}) ***")
        print(f"  Locked UTC       : {val.get('submittedAtUtc')}")
        print(f"  Fingerprint (16) : {fp[:16]}  (full: {fp})")


def verify_special_bundle(bundle: dict[str, Any]) -> int:
    special = bundle["specialKey"]
    curve = bundle["curve"]
    proof = bundle["proof"]
    slug = special["slug"]
    cid = curve["id"]
    handle = proof["handle"]
    binding = extract_optional_binding(proof)
    sig_hex = proof["signatureHex"]
    expected_msg = (
        f"ecdlp.live|v1|special|{slug}|{handle}|{binding}"
        if binding
        else f"ecdlp.live|v1|special|{slug}|{handle}"
    )

    print_pending_banner(bundle)
    print(f"=== Independent Vault Audit: {special['name']} ({curve['displayName']} / {handle}) ===")
    print(f"  Vault slug       : {slug} ({special.get('keyNature')})")
    if binding:
        print(f"  Identity binding : {binding}")
    print(f"  Interpretation   : {special.get('breachInterpretation')}")
    if special.get("verifyCommand"):
        print(f"  Upstream check   : {special['verifyCommand']}")

    assert proof["canonicalMessage"] == expected_msg, "Canonical Vault message mismatch!"
    print(
        "  [PASS] Canonical Vault message matches slug + handle + binding"
        if binding
        else "  [PASS] Canonical Vault message matches slug + handle"
    )

    pk_obj = curve["publicKey"]
    comp_hex = pk_obj["compressedHex"].lower()
    assert comp_hex == proof.get("publicKeyHex", comp_hex).lower(), "Bundle publicKeyHex mismatch!"
    if slug in SPECIAL_KEY_EXPECTED_COMPRESSED_HEX:
        expected_comp = SPECIAL_KEY_EXPECTED_COMPRESSED_HEX[slug]
        assert comp_hex == expected_comp, (
            f"Vault public key mismatch vs independent reference! got={comp_hex}, expected={expected_comp}"
        )
        print("  [PASS] Public key matches independent hardcoded Vault reference byte-for-byte")
    else:
        print(f"  [WARN] Unknown Vault slug '{slug}' not in independent reference table; verify upstream manually!")

    if cid == "ed25519":
        ok, note = verify_ed25519_pure(comp_hex, expected_msg.encode("utf-8"), sig_hex)
        assert ok, f"Ed25519 Vault verification FAILED: {note}"
        print(f"  [PASS] Pure-Python Ed25519 Vault signature VERIFIED ({note})")
        print("\nVERDICT: INDEPENDENT VAULT AUDIT PASSED.")
        return 0
    if cid == "ed448":
        ok, note = verify_ed448_pure(comp_hex, expected_msg.encode("utf-8"), sig_hex)
        assert ok, f"Ed448 Vault verification FAILED: {note}"
        print(f"  [PASS] Pure-Python Ed448 Vault signature VERIFIED ({note})")
        print("\nVERDICT: INDEPENDENT VAULT AUDIT PASSED.")
        return 0
    if cid == "fourq":
        ok, note = verify_fourq_pure(comp_hex, expected_msg.encode("utf-8"), sig_hex)
        assert ok, f"FourQ Vault verification FAILED: {note}"
        print(f"  [PASS] Pure-Python FourQ SchnorrQ Vault signature VERIFIED ({note})")
        print("\nVERDICT: INDEPENDENT VAULT AUDIT PASSED.")
        return 0

    p, a, b, n, h, gx, gy, coord_bytes, scalar_bytes = resolve_weierstrass_params(cid, curve)
    assert is_probable_prime(p), "Curve prime p failed primality check!"
    assert is_probable_prime(n), "Curve subgroup order n failed primality check!"
    assert (gy * gy - (gx * gx * gx + a * gx + b)) % p == 0, "Generator G not on curve!"
    assert ec_mul(p, a, n, (gx, gy)) is None, "[n]G != O!"
    print(f"  [PASS] Domain parameters valid (p={p.bit_length()}b prime, n={n.bit_length()}b prime, h={h}, [n]G=O)")

    Q = parse_sec1_point(comp_hex, p, a, b, coord_bytes)
    assert ec_mul(p, a, n, Q) is None, "Vault public key Q is NOT in the prime-order subgroup!"
    print("  [PASS] Vault public key Q lies on curve and in prime-order subgroup ([n]Q=O)")

    verify_ecdsa_p1363(p, a, n, gx, gy, Q, scalar_bytes, curve["sigScheme"], expected_msg, sig_hex)
    print(f"  [PASS] Independent {curve['sigScheme']} (P1363 low-s) Vault signature VERIFIED")
    print("\nVERDICT: INDEPENDENT VAULT AUDIT PASSED.")
    return 0


def main() -> int:
    args = [a for a in sys.argv[1:] if a != "--no-drand"]
    check_drand = "--no-drand" not in sys.argv[1:]
    if len(args) != 1:
        print("Usage: python3 scripts/independent-verify-bundle.py [--no-drand] <bundle.json | URL | ->", file=sys.stderr)
        return 2

    bundle = load_bundle(args[0])
    schema = bundle.get("schema", "")
    if schema == "ecdlp.live/special-verification-bundle/v1":
        return verify_special_bundle(bundle)

    curve = bundle["curve"]
    proof = bundle["proof"]
    drand = bundle["drand"]
    deriv = bundle["derivation"]

    cid = curve["id"]
    rnd = int(drand["round"])
    utc_date = drand["utcDate"]
    handle = proof["handle"]
    binding = extract_optional_binding(proof)
    sig_hex = proof["signatureHex"]
    expected_msg = (
        f"ecdlp.live|v1|{cid}|{rnd}|{handle}|{binding}"
        if binding
        else f"ecdlp.live|v1|{cid}|{rnd}|{handle}"
    )

    print_pending_banner(bundle)
    print(f"=== Independent Audit: Proof #{proof['id']} ({curve['displayName']} / {handle}) ===")
    print(f"  UTC Date / Round : {utc_date} / drand #{rnd}")
    print(f"  Elapsed / Compute: {proof['solveMs']} ms / {proof.get('computeMsSelfReported')} ms")
    if binding:
        print(f"  Identity binding : {binding}")

    assert proof["canonicalMessage"] == expected_msg, "Canonical message mismatch!"
    print(
        "  [PASS] Canonical message format matches handle + round + curve + binding"
        if binding
        else "  [PASS] Canonical message format matches handle + round + curve"
    )

    # 1. Cross-check drand anchor math and optionally live drand.sh endpoint
    y, m, d_day = map(int, utc_date.split("-"))
    import datetime

    midnight_sec = int(datetime.datetime(y, m, d_day, tzinfo=datetime.timezone.utc).timestamp())
    expected_round = math.ceil((midnight_sec - DRAND_GENESIS_SEC) / DRAND_PERIOD_SEC) + 1
    assert rnd == expected_round, f"drand round {rnd} != expected {expected_round} for {utc_date}"
    print(f"  [PASS] drand daily anchor formula verified (round {rnd} == {utc_date} 00:00 UTC)")

    if check_drand:
        drand_url = f"https://api.drand.sh/{DRAND_CHAIN_HASH}/public/{rnd}"
        req = urllib.request.Request(drand_url, headers={"User-Agent": "ecdlp-independent-verifier/1.1"})
        with urllib.request.urlopen(req, timeout=15) as resp:
            live_beacon = json.loads(resp.read().decode("utf-8"))
        assert live_beacon["randomness"].lower() == drand["randomnessHex"].lower(), "drand randomness mismatch!"
        assert live_beacon["signature"].lower() == drand["signatureHex"].lower(), "drand signature mismatch!"
        print("  [PASS] Live api.drand.sh beacon randomness & BLS12-381 signature match byte-for-byte")
    else:
        print("  [SKIP] Live api.drand.sh network cross-check (--no-drand)")

    # 2. Curve + Public Key + Signature audit
    if cid == "ed25519":
        pub_hex = curve["derivedPublicKey"]["compressedHex"]
        ok, note = verify_ed25519_pure(pub_hex, expected_msg.encode("utf-8"), sig_hex)
        assert ok, f"Ed25519 verification FAILED: {note}"
        print(f"  [PASS] Pure-Python Ed25519 signature verification ({note})")
        print("  [INFO] Note: cross-check RFC 9380 §8.5 Elligator 2 Q independently (e.g. reference RFC 9380 Sage script) before canary broadcast.")
        print("\nVERDICT: INDEPENDENT AUDIT PASSED.")
        return 0
    if cid == "ed448":
        pub_hex = curve["derivedPublicKey"]["compressedHex"]
        ok, note = verify_ed448_pure(pub_hex, expected_msg.encode("utf-8"), sig_hex)
        assert ok, f"Ed448 verification FAILED: {note}"
        print(f"  [PASS] Pure-Python Ed448 signature verification ({note})")
        print("  [INFO] Note: cross-check RFC 9380 §8.6 Elligator 2 Q independently before canary broadcast.")
        print("\nVERDICT: INDEPENDENT AUDIT PASSED.")
        return 0
    if cid == "fourq":
        pub_hex = curve["derivedPublicKey"]["compressedHex"]
        h2c_msg = f"ecdlp.live:v1:round:{rnd}:".encode("utf-8") + bytes.fromhex(drand["randomnessHex"])
        h2c_dst = deriv["dst"].encode("utf-8")
        ok, note = verify_fourq_pure(pub_hex, expected_msg.encode("utf-8"), sig_hex, h2c_msg, h2c_dst)
        assert ok, f"FourQ verification FAILED: {note}"
        print(f"  [PASS] Pure-Python FourQ RFC 9380 H2C + SchnorrQ verification ({note})")
        print("\nVERDICT: INDEPENDENT AUDIT PASSED.")
        return 0

    p, a, b, n, h, gx, gy, coord_bytes, scalar_bytes = resolve_weierstrass_params(cid, curve)

    assert is_probable_prime(p), "Curve prime p failed primality check!"
    assert is_probable_prime(n), "Curve subgroup order n failed primality check!"
    assert (gy * gy - (gx * gx * gx + a * gx + b)) % p == 0, "Generator G not on curve!"
    assert ec_mul(p, a, n, (gx, gy)) is None, "[n]G != O!"
    print(f"  [PASS] Domain parameters valid (p={p.bit_length()}b prime, n={n.bit_length()}b prime, h={h}, [n]G=O)")

    pk_obj = curve["derivedPublicKey"]
    Q = parse_sec1_point(pk_obj["compressedHex"], p, a, b, coord_bytes)
    assert ec_mul(p, a, n, Q) is None, "Public key Q is NOT in the prime-order subgroup!"
    print("  [PASS] Public key Q lies on curve and in prime-order subgroup ([n]Q=O)")

    # Independent RFC 9380 H2C recomputation for all direct SSWU / SVDW curves
    h2c_map = deriv.get("map")
    if h2c_map in ("SSWU", "SVDW"):
        h2c_msg = f"ecdlp.live:v1:round:{rnd}:".encode("utf-8") + bytes.fromhex(drand["randomnessHex"])
        dst_bytes = deriv["dst"].encode("utf-8")
        L_bytes = int(deriv["L"])
        z_signed = int(deriv["zSigned"])
        uniform = expand_message_xmd(h2c_msg, dst_bytes, 2 * L_bytes, deriv["hash"])
        u0 = int.from_bytes(uniform[:L_bytes], "big") % p
        u1 = int.from_bytes(uniform[L_bytes:], "big") % p
        mapper = map_sswu if h2c_map == "SSWU" else map_svdw
        q0 = mapper(p, a, b, z_signed, u0)
        q1 = mapper(p, a, b, z_signed, u1)
        q_sum = ec_add(p, a, q0, q1)
        q_derived = ec_mul(p, a, h, q_sum) if h > 1 else q_sum
        assert q_derived is not None
        dx, dy = q_derived
        derived_comp = (bytes([3 if (dy & 1) else 2]) + dx.to_bytes(coord_bytes, "big")).hex()
        assert derived_comp == pk_obj["compressedHex"].lower(), (
            f"RFC 9380 H2C mismatch! derived={derived_comp}, bundle={pk_obj['compressedHex']}"
        )
        print(f"  [PASS] Independent RFC 9380 {h2c_map} hash_to_curve matches Q byte-for-byte")
    else:
        print(f"  [INFO] {h2c_map} isogeny map: cross-check Q via reference RFC 9380 §8 library before canary broadcast")

    verify_ecdsa_p1363(p, a, n, gx, gy, Q, scalar_bytes, curve["sigScheme"], expected_msg, sig_hex)
    print(f"  [PASS] Independent {curve['sigScheme']} (P1363 low-s) signature VERIFIED")
    print("\nVERDICT: INDEPENDENT AUDIT PASSED.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
