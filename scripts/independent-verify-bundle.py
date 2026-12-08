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
"""

from __future__ import annotations

import hashlib
import json
import math
import sys
import urllib.request
from typing import Any, Optional, Tuple

DRAND_GENESIS_SEC = 1692803367
DRAND_PERIOD_SEC = 3
DRAND_CHAIN_HASH = "52db9ba70e0cc0f6eaf7803dd07447a1f5477735fd3f661792ba94600c84e971"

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
}

COFACTORS: dict[str, int] = {
    "ss-36": 4,
    "ss-52": 4,
    "ss-128": 4,
    "ss-192": 4,
    "ss-256": 4,
    "ss-320": 4,
    "ss-384": 4,
    "bls12-381": 0x396C8C005555E1568C00AAAB0000AAAB,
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
    R = ed_decode(R_bytes)
    k = int.from_bytes(hashlib.sha512(R_bytes + pub_bytes + msg).digest(), "little") % L
    lhs = ed_mul(S, B)
    rhs = ed_add(R, ed_mul(k, A))
    return (lhs == rhs, "Cofactorless RFC 8032 check passed" if lhs == rhs else "Ed25519 equation failed")


def load_bundle(source: str) -> dict[str, Any]:
    if source.startswith("http://") or source.startswith("https://"):
        req = urllib.request.Request(source, headers={"User-Agent": "ecdlp-independent-verifier/1.0"})
        with urllib.request.urlopen(req, timeout=15) as resp:
            return json.loads(resp.read().decode("utf-8"))
    with open(source, "r", encoding="utf-8") as f:
        return json.load(f)


def main() -> int:
    args = [a for a in sys.argv[1:] if a != "--no-drand"]
    check_drand = "--no-drand" not in sys.argv[1:]
    if len(args) != 1:
        print("Usage: python3 scripts/independent-verify-bundle.py [--no-drand] <bundle.json | URL>", file=sys.stderr)
        return 2

    bundle = load_bundle(args[0])
    curve = bundle["curve"]
    proof = bundle["proof"]
    drand = bundle["drand"]
    deriv = bundle["derivation"]

    cid = curve["id"]
    rnd = int(drand["round"])
    utc_date = drand["utcDate"]
    handle = proof["handle"]
    sig_hex = proof["signatureHex"]
    expected_msg = f"ecdlp.live|v1|{cid}|{rnd}|{handle}"

    print(f"=== Independent Audit: Proof #{proof['id']} ({curve['displayName']} / {handle}) ===")
    print(f"  UTC Date / Round : {utc_date} / drand #{rnd}")
    print(f"  Elapsed / Compute: {proof['solveMs']} ms / {proof.get('computeMsSelfReported')} ms")

    assert proof["canonicalMessage"] == expected_msg, "Canonical message mismatch!"
    print("  [PASS] Canonical message format matches handle + round + curve")

    # 1. Cross-check drand anchor math and optionally live drand.sh endpoint
    y, m, d_day = map(int, utc_date.split("-"))
    import datetime

    midnight_sec = int(datetime.datetime(y, m, d_day, tzinfo=datetime.timezone.utc).timestamp())
    expected_round = math.ceil((midnight_sec - DRAND_GENESIS_SEC) / DRAND_PERIOD_SEC) + 1
    assert rnd == expected_round, f"drand round {rnd} != expected {expected_round} for {utc_date}"
    print(f"  [PASS] drand daily anchor formula verified (round {rnd} == {utc_date} 00:00 UTC)")

    if check_drand:
        drand_url = f"https://api.drand.sh/{DRAND_CHAIN_HASH}/public/{rnd}"
        req = urllib.request.Request(drand_url, headers={"User-Agent": "ecdlp-independent-verifier/1.0"})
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
        return 0

    params_hex = curve.get("parametersHex")
    if params_hex:
        p = int(params_hex["p"], 16)
        a = int(params_hex["a"], 16)
        b = int(params_hex["b"], 16)
        n = int(params_hex["n"], 16)
        gx = int(params_hex["gx"], 16)
        gy = int(params_hex["gy"], 16)
        h = COFACTORS.get(cid, 1)
        coord_bytes = (p.bit_length() + 7) // 8
        scalar_bytes = (n.bit_length() + 7) // 8
    elif cid in STANDARD_CURVES:
        sc = STANDARD_CURVES[cid]
        p, a, b, n, h = sc["p"], sc["a"], sc["b"], sc["n"], sc["h"]
        gx, gy = sc["gx"], sc["gy"]
        coord_bytes, scalar_bytes = sc["coord_bytes"], sc["scalar_bytes"]
    else:
        raise ValueError(f"Missing curve parameters for {cid}")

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

    # Independent ECDSA verification (strict fixed-width P1363 + strict low-s)
    sig_raw = bytes.fromhex(sig_hex)
    assert len(sig_raw) == 2 * scalar_bytes, (
        f"Expected {2 * scalar_bytes}-byte P1363 signature, got {len(sig_raw)} bytes"
    )
    r = int.from_bytes(sig_raw[:scalar_bytes], "big")
    s = int.from_bytes(sig_raw[scalar_bytes:], "big")
    assert 1 <= r < n, "ECDSA r out of range"
    assert 1 <= s <= n // 2, "ECDSA s failed strict low-s anti-malleability rule!"

    digest = (
        hashlib.sha384(expected_msg.encode("utf-8")).digest()
        if curve["sigScheme"] == "ECDSA-SHA384"
        else hashlib.sha256(expected_msg.encode("utf-8")).digest()
    )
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
    print(f"  [PASS] Independent {curve['sigScheme']} (P1363 low-s) signature VERIFIED")
    print("\nVERDICT: INDEPENDENT AUDIT PASSED.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
