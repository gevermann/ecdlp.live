import {
  BINDING_MAX_LEN,
  CLIENT_META_MAX_LEN,
  DRAND_QUICKNET,
  getActiveCurves,
  getActivePairingCurves,
  getActivePrimeCurves,
  getCurveMeta,
  getWeierstrassBigIntParams,
  H2C_DERIVATION_VERSION,
  isCurveActiveOnDate,
  OFFLINE_VALIDATION_MIN_SECURITY_BITS,
  RFC9380_SPECS,
  type CurveId,
} from "@worker/curves";
import { FOURQ_COFACTOR, FOURQ_D, FOURQ_G, FOURQ_N, FOURQ_P } from "@worker/fourq";
import { SPECIAL_KEYS } from "@worker/specialKeys";

export interface CurveDomainParamSpec {
  id: CurveId;
  displayName: string;
  track: "prime" | "pairing";
  form: "short-weierstrass" | "twisted-edwards" | "edwards" | "fourq-fp2";
  equation: string;
  coordBytes: number;
  scalarBytes: number;
  sigBytes: number;
  pubKeyCompressedBytes: number;
  sigScheme: string;
  p: string;
  a?: string;
  b?: string;
  d?: string;
  n: string;
  h: string;
  gx: string;
  gy: string;
  extraNotes?: string;
}

interface StandardCurveHexEntry {
  form: CurveDomainParamSpec["form"];
  equation: string;
  coordBytes: number;
  scalarBytes: number;
  pubKeyCompressedBytes: number;
  p: string;
  a?: string;
  b?: string;
  d?: string;
  n: string;
  h: string;
  gx: string;
  gy: string;
  extraNotes?: string;
}

/**
 * Exact verified domain parameters for the 6 standard named curves whose group arithmetic
 * is backed by @noble/curves / WebCrypto in worker/src/crypto.ts. Together with
 * SMALL_AND_112_PARAMS (33 curves) and FourQ (1 curve), this covers 100% of all 40 curves.
 */
export const STANDARD_CURVE_PARAMS: Record<
  "secp256k1" | "p256" | "p384" | "p521" | "ed25519" | "ed448",
  StandardCurveHexEntry
> = {
  secp256k1: {
    form: "short-weierstrass",
    equation: "y^2 = x^3 + 7 over F_p",
    coordBytes: 32,
    scalarBytes: 32,
    pubKeyCompressedBytes: 33,
    p: "0xfffffffffffffffffffffffffffffffffffffffffffffffffffffffefffffc2f",
    a: "0x0",
    b: "0x7",
    n: "0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141",
    h: "0x1",
    gx: "0x79be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798",
    gy: "0x483ada7726a3c4655da4fbfc0e1108a8fd17b448a68554199c47d08ffb10d4b8",
  },
  p256: {
    form: "short-weierstrass",
    equation: "y^2 = x^3 + a*x + b over F_p (a = p - 3)",
    coordBytes: 32,
    scalarBytes: 32,
    pubKeyCompressedBytes: 33,
    p: "0xffffffff00000001000000000000000000000000ffffffffffffffffffffffff",
    a: "0xffffffff00000001000000000000000000000000fffffffffffffffffffffffc",
    b: "0x5ac635d8aa3a93e7b3ebbd55769886bc651d06b0cc53b0f63bce3c3e27d2604b",
    n: "0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551",
    h: "0x1",
    gx: "0x6b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c296",
    gy: "0x4fe342e2fe1a7f9b8ee7eb4a7c0f9e162bce33576b315ececbb6406837bf51f5",
  },
  p384: {
    form: "short-weierstrass",
    equation: "y^2 = x^3 + a*x + b over F_p (a = p - 3)",
    coordBytes: 48,
    scalarBytes: 48,
    pubKeyCompressedBytes: 49,
    p: "0xfffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffeffffffff0000000000000000ffffffff",
    a: "0xfffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffeffffffff0000000000000000fffffffc",
    b: "0xb3312fa7e23ee7e4988e056be3f82d19181d9c6efe8141120314088f5013875ac656398d8a2ed19d2a85c8edd3ec2aef",
    n: "0xffffffffffffffffffffffffffffffffffffffffffffffffc7634d81f4372ddf581a0db248b0a77aecec196accc52973",
    h: "0x1",
    gx: "0xaa87ca22be8b05378eb1c71ef320ad746e1d3b628ba79b9859f741e082542a385502f25dbf55296c3a545e3872760ab7",
    gy: "0x3617de4a96262c6f5d9e98bf9292dc29f8f41dbd289a147ce9da3113b5f0b8c00a60b1ce1d7e819d7a431d7c90ea0e5f",
  },
  p521: {
    form: "short-weierstrass",
    equation: "y^2 = x^3 + a*x + b over F_p (p = 2^521 - 1, a = p - 3)",
    coordBytes: 66,
    scalarBytes: 66,
    pubKeyCompressedBytes: 67,
    p: "0x1ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff",
    a: "0x1fffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffc",
    b: "0x51953eb9618e1c9a1f929a21a0b68540eea2da725b99b315f3b8b489918ef109e156193951ec7e937b1652c0bd3bb1bf073573df883d2c34f1ef451fd46b503f00",
    n: "0x1fffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffa51868783bf2f966b7fcc0148f709a5d03bb5c9b8899c47aebb6fb71e91386409",
    h: "0x1",
    gx: "0xc6858e06b70404e9cd9e3ecb662395b4429c648139053fb521f828af606b4d3dbaa14b5e77efe75928fe1dc127a2ffa8de3348b3c1856a429bf97e7e31c2e5bd66",
    gy: "0x11839296a789a3bc0045c8a5fb42c7d1bd998f54449579b446817afbd17273e662c97ee72995ef42640c550b9013fad0761353c7086a272c24088be94769fd16650",
  },
  ed25519: {
    form: "twisted-edwards",
    equation: "-x^2 + y^2 = 1 + d*x^2*y^2 over F_p (p = 2^255 - 19, a = -1)",
    coordBytes: 32,
    scalarBytes: 32,
    pubKeyCompressedBytes: 32,
    p: "0x7fffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffed",
    a: "0x7fffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffec",
    d: "0x52036cee2b6ffe738cc740797779e89800700a4d4141d8ab75eb4dca135978a3",
    n: "0x1000000000000000000000000000000014def9dea2f79cd65812631a5cf5d3ed",
    h: "0x8",
    gx: "0x216936d3cd6e53fec0a4e231fdd6dc5c692cc7609525a7b2c9562d608f25d51a",
    gy: "0x6666666666666666666666666666666666666666666666666666666666666658",
    extraNotes: "Also publishes birational X25519 u = (1 + y) / (1 - y) mod p (32B LE, RFC 7748 §4.1).",
  },
  ed448: {
    form: "edwards",
    equation: "x^2 + y^2 = 1 + d*x^2*y^2 over F_p (p = 2^448 - 2^224 - 1, d = -39081)",
    coordBytes: 57,
    scalarBytes: 57,
    pubKeyCompressedBytes: 57,
    p: "0xfffffffffffffffffffffffffffffffffffffffffffffffffffffffeffffffffffffffffffffffffffffffffffffffffffffffffffffffff",
    a: "0x1",
    d: "0xfffffffffffffffffffffffffffffffffffffffffffffffffffffffeffffffffffffffffffffffffffffffffffffffffffffffffffff6756",
    n: "0x3fffffffffffffffffffffffffffffffffffffffffffffffffffffff7cca23e9c44edb49aed63690216cc2728dc58f552378c292ab5844f3",
    h: "0x4",
    gx: "0x4f1970c66bed0ded221d15a622bf36da9e146570470f1767ea6de324a3d3a46412ae1af72ab66511433b80e18b00938e2626a82bc70cc05e",
    gy: "0x693f46716eb6bc248876203756c9c7624bea73736ca3984087789c1e05a0c2d73ad3ff1ce67c39c4fdbd132c4ed7c8ad9808795bf230fa14",
    extraNotes: "Also publishes 4-isogenous X448 u = y^2 / x^2 mod p (56B LE, RFC 7748 §4.2).",
  },
};

/**
 * Returns complete, self-contained domain parameters (including generator G) for ANY
 * of the 40 curves in ALL_CURVES.
 */
export function getFullCurveDomainSpec(curveId: CurveId): CurveDomainParamSpec {
  const meta = getCurveMeta(curveId);
  if (curveId === "fourq") {
    return {
      id: curveId,
      displayName: meta.displayName,
      track: meta.track,
      form: "fourq-fp2",
      equation: "-x^2 + y^2 = 1 + d*x^2*y^2 over GF(p^2), i^2 = -1, p = 2^127 - 1",
      coordBytes: 32,
      scalarBytes: 32,
      sigBytes: 64,
      pubKeyCompressedBytes: 32,
      sigScheme: meta.sigScheme,
      p: "0x" + FOURQ_P.toString(16),
      d: `(0x${FOURQ_D[0].toString(16)}, 0x${FOURQ_D[1].toString(16)})`,
      n: "0x" + FOURQ_N.toString(16),
      h: "0x" + FOURQ_COFACTOR.toString(16),
      gx: `(0x${FOURQ_G.x[0].toString(16)}, 0x${FOURQ_G.x[1].toString(16)})`,
      gy: `(0x${FOURQ_G.y[0].toString(16)}, 0x${FOURQ_G.y[1].toString(16)})`,
      extraNotes: "h = 392 = 2^3 * 7^2. 32B FourQlib compressed encoding (LE16(y0) || LE16(y1) | sign<<255).",
    };
  }
  const big = getWeierstrassBigIntParams(curveId);
  if (big) {
    return {
      id: curveId,
      displayName: meta.displayName,
      track: meta.track,
      form: "short-weierstrass",
      equation:
        big.a === 0n
          ? `y^2 = x^3 + 0x${big.b.toString(16)} over F_p`
          : big.b === 0n
            ? `y^2 = x^3 + 0x${big.a.toString(16)}*x over F_p`
            : `y^2 = x^3 + a*x + b over F_p`,
      coordBytes: big.coordBytes,
      scalarBytes: big.scalarBytes,
      sigBytes: big.scalarBytes * 2,
      pubKeyCompressedBytes: 1 + big.coordBytes,
      sigScheme: meta.sigScheme,
      p: "0x" + big.p.toString(16),
      a: "0x" + big.a.toString(16),
      b: "0x" + big.b.toString(16),
      n: "0x" + big.n.toString(16),
      h: "0x" + big.h.toString(16),
      gx: "0x" + big.gx.toString(16),
      gy: "0x" + big.gy.toString(16),
      ...(curveId === "curve125"
        ? { extraNotes: "Also publishes birational Montgomery u = X - 163634/3 mod p (16B BE)." }
        : curveId === "bls12-381"
          ? {
              extraNotes:
                "Canonical wire format is 49B SEC 1 compressed; 48B IETF/Zcash compressed G1 input is also accepted and normalized.",
            }
          : {}),
    };
  }
  const std = STANDARD_CURVE_PARAMS[curveId as keyof typeof STANDARD_CURVE_PARAMS];
  return {
    id: curveId,
    displayName: meta.displayName,
    track: meta.track,
    form: std.form,
    equation: std.equation,
    coordBytes: std.coordBytes,
    scalarBytes: std.scalarBytes,
    sigBytes: meta.sigBytes,
    pubKeyCompressedBytes: std.pubKeyCompressedBytes,
    sigScheme: meta.sigScheme,
    p: std.p,
    ...(std.a !== undefined ? { a: std.a } : {}),
    ...(std.b !== undefined ? { b: std.b } : {}),
    ...(std.d !== undefined ? { d: std.d } : {}),
    n: std.n,
    h: std.h,
    gx: std.gx,
    gy: std.gy,
    ...(std.extraNotes ? { extraNotes: std.extraNotes } : {}),
  };
}

/**
 * Normative, machine-readable JSON export of ALL active curves' domain parameters,
 * RFC 9380 suites, and wire dimensions for independent solver/verifier authors.
 */
export function buildActiveCurveRegistryJson(
  utcDate: string,
  includeScheduled = false
): string {
  const active = getActiveCurves(utcDate, includeScheduled);
  const payload = {
    spec: "ecdlp.live-v1",
    derivationVersion: H2C_DERIVATION_VERSION,
    utcDate,
    drand: {
      network: "quicknet",
      scheme: "bls-unchained-g1-rfc9380",
      chainHash: DRAND_QUICKNET.chainHash,
      groupPublicKeyHex: DRAND_QUICKNET.publicKeyHex,
      genesisTimeSec: DRAND_QUICKNET.genesisTimeSec,
      periodSec: DRAND_QUICKNET.periodSec,
    },
    curves: active.map((meta) => ({
      ...getFullCurveDomainSpec(meta.id),
      bits: meta.bits,
      effectiveSecurityBits: meta.effectiveSecurityBits,
      belowProductionLine: meta.belowProductionLine,
      auxiliary: Boolean(meta.auxiliary),
      ...(meta.startDate ? { startDate: meta.startDate } : {}),
      rfc9380: RFC9380_SPECS[meta.id],
    })),
  };
  return JSON.stringify(payload, null, 2);
}

/** Normative algorithm blocks shared 1:1 between rendered /protocol UI and Markdown copy. */
export const SPEC_BEACON_ALGO = `1. Schedule for UTC calendar date YYYY-MM-DD (valid from ${DRAND_QUICKNET.minContestDate} onward):
   midnight_utc_sec = floor(Date.UTC(YYYY, MM - 1, DD) / 1000)
   round            = ceil((midnight_utc_sec - ${DRAND_QUICKNET.genesisTimeSec}) / ${DRAND_QUICKNET.periodSec}) + 1
   beacon_time_sec  = ${DRAND_QUICKNET.genesisTimeSec} + (round - 1) * ${DRAND_QUICKNET.periodSec}

   Reverse validation for a submitted integer round:
   utc_date = ISO8601_UTC_DATE(beacon_time_sec)
   REJECT unless utc_date >= "${DRAND_QUICKNET.minContestDate}" and round == dailyAnchorForDate(utc_date).round
   REJECT if beacon_time_sec > current_unix_time_sec (future round)

2. Beacon authenticity check for (round, randomness_32B, sig_48B):
   assert len(randomness_32B) == 32 and len(sig_48B) == 48
   assert randomness_32B == SHA-256(sig_48B)
   msg_32B = SHA-256(u64_be(round))
   H_G1    = RFC9380_BLS12381G1_XMD_SHA256_SSWU_RO(msg_32B,
               DST = "BLS_SIG_BLS12381G1_XMD:SHA-256_SSWU_RO_NUL_")
   assert e(decompress_G1(sig_48B), G2_gen) == e(H_G1, decompress_G2(group_public_key_96B))`;

export const SPEC_H2C_PIPELINE = `Inputs:  curve_id, round (integer), randomness_32B (raw 32 bytes, NOT ASCII hex)
Outputs: Q in E[n] \\ {O, G}, counter = 0

1. h2c_msg = ASCII("ecdlp.live:v1:round:") || ASCII(decimal(round)) || ASCII(":") || randomness_32B
2. DST     = ASCII("ECDLP.LIVE-V1-with-") || ASCII(suite.suiteId)
3. Expand uniform bytes per RFC 9380 §5.3:
   - XMD suites (39 curves): uniform = expand_message_xmd(h2c_msg, DST, m * 2 * L, H)
       where m = 2 for FourQ over GF(p^2) (len = 4*32 = 128B), m = 1 for all F_p curves (len = 2*L).
       H is SHA-256 (b_in = 64), SHA-384 (b_in = 128), or SHA-512 (b_in = 128) per curve table.
   - XOF suite (ed448):      uniform = expand_message_xof(h2c_msg, DST, 2 * 84 = 168, SHAKE256)
4. Hash to two field elements u0, u1 (RFC 9380 §5.2):
   - F_p curves:   u0 = OS2IP(uniform[0..L]) mod p,   u1 = OS2IP(uniform[L..2*L]) mod p
   - FourQ GF(p^2): u0 = (OS2IP(uniform[0..32]) mod p,  OS2IP(uniform[32..64]) mod p)
                    u1 = (OS2IP(uniform[64..96]) mod p, OS2IP(uniform[96..128]) mod p)
5. Map & combine (Random Oracle 2-point sum):
   P = map_to_curve(u0) + map_to_curve(u1)   # map selected by suite (Path A, B, C, or D below)
6. Cofactor clearing:
   Q = clear_cofactor(P)                     # [h]P when h > 1; no-op when h = 1
   # WARNING: Standard §8 libraries (ed25519, ed448, bls12-381) already clear the cofactor
   # inside hash_to_curve. Do NOT multiply by [h] a second time!
7. Domain assertions:
   assert Q != O (identity) and Q != G (curve generator)
   assert [n]Q == O (prime-order subgroup membership)`;

export const SPEC_H2C_SSWU_ALGO = `# Path A: Straight-line Simplified SWU (RFC 9380 §6.6.2 / Appendix F.2)
# Used by: ECDLP-36..96, ECCp-109, secp112r1, Curve125 (h=4), ECCp-131, P-160, P-192,
#          BrainpoolP256r1, MNT4-126, MNT6-124, CP3-240 (h>1), MNT6-159 (h=3), MNT4-298.
# Constants: A = a mod p, B = b mod p (both non-zero), Z = zSigned mod p (non-square mod p).

tv1 = Z * u^2 mod p
tv2 = (tv1^2 + tv1) mod p
tv3 = B * (tv2 + 1) mod p
tv4 = A * (-tv2 if tv2 != 0 else Z) mod p
gx1_num = ((tv3^2 + A * tv4^2) * tv3 + B * tv4^3) mod p
gx1_den = tv4^3 mod p
x2_num  = tv1 * tv3 mod p

# sqrt_ratio(u = gx1_num, v = gx1_den):
#   If p == 3 (mod 4): use RFC 9380 Appendix F.2.1.2 with c1 = (p-3)/4, c2 = (-Z)^((p+1)/4) mod p.
#   If p == 1 (mod 4): check sqrt(u / v mod p); if non-square, return (false, sqrt(Z * u / v mod p)).
(is_qr, y1) = sqrt_ratio(gx1_num, gx1_den)
y2 = tv1 * u * y1 mod p
x_num = tv3 if is_qr else x2_num
y     = y1  if is_qr else y2
if (u mod 2) != (y mod 2): y = (-y) mod p     # RFC 9380 §4.1 sgn0(u) == sgn0(y)
x = x_num * tv4^(-1) mod p
return (x, y)                                  # caller adds Q0 + Q1 then multiplies by [h]`;

export const SPEC_H2C_SVDW_ALGO = `# Path B: Shallue-van de Woestijne (RFC 9380 §6.6.1)
# Used by: secp144k1 (a=0, b=7), SS-36/52/128/192/224/256/320/384 (SHA-256, h=4),
#          SS-68 (SHA-256, h=216), SS-512 (SHA-512, h=4), BN-96/128/254 (h=1),
#          BLS12-184/256 (h>1), BLS24-509 (SHA-512, h>1).
# Precomputed per-curve constants from Z = zSigned mod p and g(x) = x^3 + A*x + B:
c1 = g(Z) mod p
c2 = (-Z) * 2^(-1) mod p
t  = (3 * Z^2 + 4 * A) mod p
c3 = sqrt(-c1 * t mod p);  if (c3 mod 2) == 1: c3 = (-c3) mod p   # sgn0(c3) == 0 REQUIRED
c4 = (-4 * c1) * t^(-1) mod p

# Per field element u in F_p (inv0(0) = 0, inv0(x) = x^(-1) mod p):
tv1 = u^2 * c1 mod p
tv2 = (1 + tv1) mod p
tv1 = (1 - tv1) mod p
tv3 = inv0(tv1 * tv2 mod p)
tv4 = u * tv1 * tv3 * c3 mod p
x1  = (c2 - tv4) mod p;                        e1 = is_square(g(x1))
x2  = (c2 + tv4) mod p;                        e2 = is_square(g(x2)) and not e1
x3  = (((tv2^2 * tv3)^2) * c4 + Z) mod p
x   = x1 if e1 else (x2 if e2 else x3)
y   = sqrt(g(x) mod p)
if (u mod 2) != (y mod 2): y = (-y) mod p      # RFC 9380 §4.1 sgn0(u) == sgn0(y)
return (x, y)                                  # caller adds Q0 + Q1 then multiplies by [h]`;

export const SPEC_H2C_FOURQ_ALGO = `# Path D: FourQ Elligator 2 over GF(p^2) (RFC 9380 §6.7.1, p = 2^127 - 1, i^2 = -1)
# Suite: FOURQ_XMD:SHA-512_ELL2_RO_, L = 32B per F_p component (128B total), Z = 2 + i.
# Birational constants from FourQ twisted Edwards (-x^2 + y^2 = 1 + d*x^2*y^2):
J  = 2 * (1 - d) / (1 + d)       in GF(p^2)
K  = (-4) / (1 + d)              in GF(p^2)
c1 = J / K,   c2 = 1 / K^2       in GF(p^2)    # Montgomery v^2 = u^3 + c1*u^2 + c2*u

# sgn0_Fp2(a0 + a1*i) = (a0 != 0 ? a0 : a1) mod 2   (RFC 9380 §4.1, m = 2)
# For each u_in in GF(p^2):
x1  = (-c1) / (1 + Z * u_in^2)
gx1 = x1^3 + c1*x1^2 + c2*x1
x2  = -x1 - c1
gx2 = x2^3 + c1*x2^2 + c2*x2
if is_square_Fp2(gx1):
  ux = x1;  vy = sqrt_Fp2(gx1);  if sgn0_Fp2(vy) != 0: vy = -vy
else:
  ux = x2;  vy = sqrt_Fp2(gx2);  if sgn0_Fp2(vy) != 1: vy = -vy
s = K * ux;  t = K * vy
if t == 0 or s + 1 == 0: return (0, 1)
return (x = s / t, y = (s - 1) / (s + 1))      # caller adds Q0 + Q1 then clears [392](Q0 + Q1)`;

export const SPEC_VERIFY_ECDSA_ALGO = `# 6.1 ECDSA Verification (37 Short-Weierstrass curves)
Inputs: curve (p, a, b, n, h, G, coordBytes, scalarBytes, hashAlg), Q, msg_bytes, sig_bytes

1. Signature length & range:
   assert len(sig_bytes) == 2 * scalarBytes             # IEEE P1363 r || s (BE); REJECT ASN.1 DER
   r = OS2IP(sig_bytes[0 .. scalarBytes])
   s = OS2IP(sig_bytes[scalarBytes .. 2*scalarBytes])
   assert 1 <= r < n
   assert 1 <= s <= floor(n / 2)                        # strict low-s; REJECT high-s (n - s)
2. Public key subgroup check:
   assert 0 <= Q.x < p and 0 <= Q.y < p and Q.y^2 == Q.x^3 + a*Q.x + b (mod p)
   if h > 1: assert [n]Q == O                           # prime-order subgroup check
3. Hash & FIPS 186-4 bits2int:
   digest = SHA-384(msg_bytes)  if curve == p384
          | SHA-512(msg_bytes)  if curve in {p521, bls24-509, ss-512}
          | SHA-256(msg_bytes)  otherwise
   qlen   = bitlen(n)
   blen   = 8 * len(digest)
   z_int  = OS2IP(digest) >> (blen - qlen)  if blen > qlen
          | OS2IP(digest)                   if blen <= qlen   # e.g. 512 <= 521 on P-521
   z      = z_int mod n
4. ECDSA equation:
   w  = s^(-1) mod n
   u1 = z * w mod n;   u2 = r * w mod n
   R  = [u1]G + [u2]Q
   assert R != O and (R.x mod n) == r`;

export const SPEC_VERIFY_EDDSA_ALGO = `# 6.2 Ed25519 (RFC 8032 §5.1.7) & PureEd448 (RFC 8032 §5.2.7)
# Ed25519: pk = 32B, sig = 64B (R_32B || S_32B), H = SHA-512, dom = "" (empty)
# Ed448:   pk = 57B, sig = 114B (R_57B || S_57B), H = SHAKE256(dkLen=114),
#          dom = ASCII("SigEd448") || 0x00 || 0x00  (PureEd448, empty context)

1. assert len(sig_bytes) == 2 * coordBytes
   R_bytes = sig_bytes[0 .. coordBytes];   S_bytes = sig_bytes[coordBytes .. 2*coordBytes]
2. S = LE_int(S_bytes)
   assert 0 <= S < L                                    # strict canonical scalar (no S >= L)
3. Strictly decode A = decode_RFC8032(Q_bytes) and R = decode_RFC8032(R_bytes):
   - REJECT non-canonical y >= p or x == 0 with sign bit == 1
   - REJECT small-order or mixed-order points: assert not is_small_order(P) and is_torsion_free(P)
     (i.e. [h]P != O and [L]P == O for BOTH A and R)
4. k = LE_int(H(dom || R_bytes || Q_bytes || msg_bytes)) mod L
5. Cofactorless check (MUST NOT multiply by cofactor h):
   assert [S]B == R + [k]A`;

export const SPEC_VERIFY_FOURQ_ALGO = `# 6.3 FourQ SchnorrQ Verification over GF(p^2), p = 2^127 - 1
# Encoding (32B): bytes[0..16] = LE16(y0) with bit 127 (bytes[15] & 0x80) == 0;
#                 bytes[16..32] = LE16(y1) | (sign(x) << 127), where
#                 sign(x) = bit 126 of x0 if x0 != 0 else bit 126 of x1.

1. assert len(sig_bytes) == 64
   R_bytes = sig_bytes[0..32];   S_bytes = sig_bytes[32..64]
2. S = LE_int(S_bytes)
   assert 0 <= S < N                                    # blocks FourQlib's N <= S < 2^246 window
3. Strictly decode Q = decode_FourQ(Q_bytes) and R = decode_FourQ(R_bytes):
   - assert (raw[15] & 0x80) == 0 and y0 < p and y1 < p
   - solve x^2 = (y^2 - 1) / (d*y^2 + 1) in GF(p^2); REJECT if x == 0 and sign == 1
   - assert P != (0, 1) and [392]P != (0, 1) and [N]P == (0, 1) for BOTH Q and R
4. Challenge scalar (exact FourQlib low-32B LE transcript reduction):
   h = LE_int(SHA-512(R_bytes || Q_bytes || msg_bytes)[0..32]) mod N
5. Cofactorless check & canonical re-encoding:
   R_check = [S]G + [h]Q
   assert R_check == R and encode_FourQ(R_check) == R_bytes`;

export const SPEC_TLOG_SEAL_ALGO = `# 10.1 Bucketized SEAL Public Snapshots (draft-sullivan-seal-concrete-01 §5.3, §5.3.1, §6.3)
# Protocol ID:  ecdlp.live/transparency-log/v1
# Inner Hash:   LH(x) = SHA-384(x)  (48B wide-chaining digest)
# Public KDF:   KDF_pub(label, info) = HKDF-SHA384(ikm="", salt=UTF8("ecdlp.live/transparency-log/v1:" || label), info, L=48)
# Bucket keys:  "curve:<YYYY-MM-DD>:<curve_id>" (40 canonical curve slots) | "vault:<slug>" (12 Vault slots)

1. Canonical proof digest input (UTF-8):
   curve:   "ecdlp.live:leaf:v1:curve|"   || curve_id || "|" || round || "|" || handle || "|" || binding || "|" || pk_hex || "|" || sig_hex
   vault:   "ecdlp.live:leaf:v1:special|" || slug     || "|" || handle || "|" || binding || "|" || pk_hex || "|" || sig_hex

2. Fixed 129-byte bucket leaves (assigned sequentially idx = 0, 1, ..., m_b - 1):
   Public leaf (0x01):
     0x01 || u64_be((idx << 1) | is_final) || u64_be(received_ms) || u64_be(solve_ms_or_0)
          || SHA-256(digest_input) || (binding ? SHA-256(binding) : 0x00^32)
          || (from_quarantine ? u64_be(q_idx) || q_commitment_32B : 0x00^40)

   Salted quarantine commitment leaf (0x02, logged inside curve/Vault bucket on HTTP 202):
     C = SHA-256("ecdlp.live:quarantine-commit:v1:" || rand_32B || UTF8(digest_input))
     0x02 || u64_be((idx << 1) | is_final) || u64_be(received_ms) || u64_be(solve_ms_or_0)
          || C || 0x00^72

3. Level 1 bucket head pd_b (48B, SEAL §5.3):
   if m_b == 0:      pd_b = KDF_pub("bucket", UTF8(bucket_key) || u64_be(0)   || SHA-384(""))
   if 1 <= m_b <= 256:
                     pd_b = KDF_pub("bucket", UTF8(bucket_key) || u64_be(m_b) || SHA-384(Leaf_0 || ... || Leaf_{m_b-1}))
   if m_b > 256:     split into 256-leaf sub-epochs e = 0..E-1:
                     sub_e = KDF_pub("subepoch", UTF8(bucket_key) || u64_be(e) || u64_be(len_e) || SHA-384(run_e))
                     pd_b  = KDF_pub("bucket_epochs", UTF8(bucket_key) || u64_be(m_b) || SHA-384(sub_0 || ... || sub_{E-1}))

4. Levels 2 & 3 (day_head, vault_head, pub_snapshot):
   day_head(d)  = KDF_pub("day",   UTF8(d) || u64_be(round_d) || u64_be(N_d) || SHA-384(pd_{c_0} || ... || pd_{c_{B-1}}))
   vault_head   = KDF_pub("vault", u64_be(N_v) || SHA-384(pd_{v_0} || ... || pd_{v_{V-1}}))
   pub_snapshot = KDF_pub("snapshot", u64_be(D) || u64_be(N_total) || SHA-384(vault_head || day_head(d_0) || ... || day_head(d_{D-1})))`;

export const SPEC_TLOG_MTL_ALGO = `# 10.2 MTL Mode Signed Ladders & Time Anchoring (Beta; draft-harvey-cfrg-mtl-mode-09)
# Suite:         ML-DSA-65-MTL-SHAKE-192  (n = 24B, SID = 48B, FIPS 204 ML-DSA-65 pk = 1,952B, sig = 3,309B)
# MTL Context:   MTL_CTX = UTF8("ecdlp.live:mtl-v1:ML-DSA-65-MTL-SHAKE-192")
# Leaf Context:  ctx_msg = UTF8("ecdlp.live:landmark:v1")  (OLEN = 22)
# Series ID:     SID = cSHAKE256(ml_dsa65_pk, dkLen=48, personalization="ecdlp.live:mtl-sid:v1")

1. Canonical 174-byte Checkpoint message (index k = 0, 1, 2, ...):
   LM_k = UTF8("ecdlp.live:landmark:v1") || u64_be(k) || u64_be(sealed_at_ms) || u64_be(drand_round)
          || drand_randomness_32B || pub_snapshot_48B || u64_be(total_leaves) || u64_be(day_count)
          || prev_external_anchor_sha256_32B

2. Tweakable MTL hashes (draft-harvey-cfrg-mtl-mode-09 §11.1, ADRS(L,R) = u64_be(L) || u64_be(R)):
   H_leaf(SID, k, Rand_24B, LM_k) = cSHAKE256(SID || ADRS(k, k) || Rand_24B || u8(22) || ctx_msg || LM_k, dkLen=24, S=MTL_CTX)
   H_int(SID, L, R, H_L, H_R)     = cSHAKE256(SID || ADRS(L, R) || H_L || H_R, dkLen=24, S=MTL_CTX)

3. Binary rung strategy (§6.6) & wire encodings (§7.1-§7.3, §9.1-§9.3):
   Decompose N = k + 1 = sum(2^{v_i}) into <= ceil(log2 N) left-to-right perfect binary rungs (L, R, H_24B).
   Ladder        = u16_be(0) || SID_48B || u16_be(rung_count) || concat(u64_be(L) || u64_be(R) || H_24B)
   SignedLadder  = Ladder || u32_be(3309) || ML-DSA-65.Sign(sk, Ladder, ctx=MTL_CTX)
   CondensedSig  = SID_48B || u16_be(0) || Rand_24B || u64_be(k) || u64_be(rung_L) || u64_be(rung_R)
                   || u16_be(sib_count) || concat(sibling_24B)    # <= 460B at 35,770 Checkpoints/yr (0B PQ sig)
   Backward compatibility (§6.8): auth_path for leaf k verifies against any cached Ladder N' with k < N' <= N.

4. Time anchoring:
   Not-before: verified drand quicknet round embedded inside LM_k.
   Not-after (optional): external signed timestamp attestation committing to
               SHA-512("ecdlp.live:rt:v1:" || SignedLadder)[0..32].`;

export const SPEC_BUNDLE_SCHEMA = `{
  "schema": "ecdlp.live/offline-verification-bundle/v1",
  "exportedAtUtc": "2026-12-10T00:05:12.000Z",
  "derivation": {
    "version": "${H2C_DERIVATION_VERSION}",
    "algorithm": "RFC 9380 hash_to_curve (random-oracle 2-point sum + cofactor clear)",
    "messageFormat": "ecdlp.live:v1:round:<round>:<randomness_32B>"
  },
  "publicKeyEncoding": { "standard": "...", "compressedBytes": 33, "uncompressedBytes": 65 },
  "drand": {
    "network": "quicknet",
    "scheme": "bls-unchained-g1-rfc9380",
    "chainHash": "${DRAND_QUICKNET.chainHash}",
    "groupPublicKeyHex": "${DRAND_QUICKNET.publicKeyHex}",
    "round": 34685812,
    "utcDate": "2026-12-10",
    "beaconTimeSec": 1796860800,
    "randomnessHex": "<64-hex-char SHA-256(sig)>",
    "signatureHex": "<96-hex-char BLS12-381 G1 sig>"
  },
  "curve": {
    "id": "<curve_id>",
    "displayName": "...",
    "sigScheme": "ECDSA-SHA256 | ECDSA-SHA384 | ECDSA-SHA512 | Ed25519 | Ed448 | SchnorrQ",
    "rfc9380": { "suiteId": "...", "dst": "ECDLP.LIVE-V1-with-...", "L": 48, "zSigned": -10 },
    "parametersHex": { "p": "0x...", "a": "0x...", "b": "0x...", "n": "0x...", "gx": "0x...", "gy": "0x..." }
  },
  "proof": {
    "id": 2407,
    "handle": "<handle>",
    "binding": "<optional 1..256 URL-safe ASCII commitment>",
    "canonicalMessage": "ecdlp.live|v1|<curve_id>|<round>|<handle>[|<binding>]",
    "publicKeyCompressedHex": "<canonical compressed Q>",
    "signatureHex": "<canonical low-s P1363 / RFC 8032 / SchnorrQ hex>",
    "solveMs": 854,
    "computeMsSelfReported": null,
    "verifiedAtMs": 1796860800854
  },
  "transparencyLog": {
    "protocol": "ecdlp.live/transparency-log/v1",
    "mtlSuite": "ML-DSA-65-MTL-SHAKE-192",
    "beta": true,
    "status": "sealed",
    "bucketKey": "curve:2026-12-10:ecdlp-36",
    "leafIndex": 0,
    "leafHex": "<258-hex-char 129B bucket leaf>",
    "bucketLeafRunHex": ["<258-hex-char leaf 0>"],
    "bucketHeadHex": "<96-hex-char 48B SEAL pd_b>",
    "dayContext": { "utcDate": "2026-12-10", "drandRound": 34685812, "dayLeafCount": 1, "dayHeadHex": "...", "bucketHeadsHex": ["..."] },
    "snapshot": { "pubSnapshotHex": "<96-hex-char 48B>", "vaultHeadHex": "...", "dayHeads": [], "totalLeafCount": 1, "dayCount": 1 },
    "landmark": {
      "landmarkIndex": 0,
      "windowLeafCount": 1,
      "mtlSidHex": "<96-hex-char 48B SID>",
      "mtlPublicKeyHex": "<3904-hex-char 1952B ML-DSA-65 pk>",
      "mlDsaSignatureHex": "<6618-hex-char 3309B ML-DSA-65 sig>",
      "condensedSignatureHex": "<MTL §9.2 Condensed auth_path>",
      "signedLadderHex": "<MTL §9.3 Signed Ladder with 3309B ML-DSA-65 sig>"
    }
  }
}`;

export interface GoldenDerivationVector {
  curveId: CurveId;
  pathLabel: string;
  compressedHex: string;
  secondaryLabel?: string;
  secondaryHex?: string;
}

export interface GoldenSigningVector {
  curveId: CurveId;
  schemeNote: string;
  scalarHex: string;
  publicKeyCompressedHex: string;
  canonicalMessage: string;
  signatureHex: string;
}

/**
 * Live-verified golden test vectors (asserted byte-for-byte in Vitest against
 * worker/src/crypto.ts and Rust ecdlp-core).
 */
export const PROTOCOL_GOLDEN_VECTORS = {
  beacon: {
    utcDate: "2026-12-05",
    round: 34541812,
    beaconTimeSec: 1796428800,
    randomnessHex:
      "19eea97251b48b310fa7895c4940c17507d52c0b3a5a03f99a0627fe9a10de1e",
    signatureHex:
      "b46ce4d926e628e81aba6772c633bf011ba6046e4bec609302141b8cd3906764b44ab0e212fa56e900baf021256b2e14",
  },
  derivationRound: {
    utcDate: "2026-12-06",
    round: 34570612,
    beaconTimeSec: 1796515200,
    randomnessHex:
      "d4d4d8ddd26e605073576945d3d7601fe0fd1030a640502b3d7f777345f6bfe1",
    curves: [
      {
        curveId: "ecdlp-36",
        pathLabel: "Path A: SSWU (SHA-256, h=1)",
        compressedHex: "030a32fd4c1f",
      },
      {
        curveId: "curve125",
        pathLabel: "Path A: SSWU (SHA-256, h=4)",
        compressedHex: "0210dc394ee9cb304a90fe192e93c14ea8",
        secondaryLabel: "Montgomery u (16B BE)",
        secondaryHex: "1b86e3f99475daf53ba8c3d93e6b243f",
      },
      {
        curveId: "ss-68",
        pathLabel: "Path B: SVDW (SHA-256, h=216)",
        compressedHex: "0309140acf68445d873b",
      },
      {
        curveId: "bn254",
        pathLabel: "Path B: SVDW (SHA-256, h=1)",
        compressedHex:
          "0311cd872ddb4999ef616aa06d35f8b2dfbf113f08a3726c665c4919fac1921264",
      },
      {
        curveId: "ss-512",
        pathLabel: "Path B: SVDW (SHA-512, h=4)",
        compressedHex:
          "038cc72b163d5cafb965a4a43865282206141a4664285d21aa1f477a3bbf734fd9ab786092dcf8c0c5777ff5dc429c6fe7e1b6192427c746c77203db9206ff618e",
      },
      {
        curveId: "p256",
        pathLabel: "Path C: RFC 9380 §8.2 SSWU",
        compressedHex:
          "026574c074f382f9bc43d7cb67ab1bd88bbe65bc274b9a662a4066749324a59fb1",
      },
      {
        curveId: "secp256k1",
        pathLabel: "Path C: RFC 9380 §8.7 SSWU + 3-isogeny",
        compressedHex:
          "0273073badb995935996bf649fc2995db1d744d205752a109eb8f708c97d324013",
      },
      {
        curveId: "bls12-381",
        pathLabel: "Path C: RFC 9380 §8.8.1 SSWU + 11-isogeny + [h]P",
        compressedHex:
          "0216b7cee86a6c3c2fdbbbcbd9cd3fa4951731495daee9fbd14286ccff57e50a190fb2606aeaeccda2085bc5652c2e88b6",
      },
      {
        curveId: "ed25519",
        pathLabel: "Path C: RFC 9380 §8.5 Elligator 2 + [8]P",
        compressedHex:
          "386556ab2f65021fcdd0c237250e973e455336541d52ff6687f13803021472cf",
        secondaryLabel: "X25519 u (32B LE)",
        secondaryHex:
          "d79dffb51dfe8e63ec5aefe8b524d57a9336f634cf5b2eec228f576f74e18511",
      },
      {
        curveId: "ed448",
        pathLabel: "Path C: RFC 9380 §8.6 XOF:SHAKE256 + [4]P",
        compressedHex:
          "a057ccbdf1d942b9e4645bb8be2060d0589db87f8a7bece05786b8299372b269bda4dab3a2df8ea5f653dbb61d0cea920f359195cad3840400",
        secondaryLabel: "X448 u (56B LE)",
        secondaryHex:
          "342de9ac33c20f944616f9cf593ad2f87ae953ff8ea846a8210ca423b833dfba62e9962adc240a6280547f736cdfeb9955fbb723fd77e09c",
      },
      {
        curveId: "fourq",
        pathLabel: "Path D: RFC 9380 §6.7.1 GF(p^2) Elligator 2 + [392]P",
        compressedHex:
          "d817795b7fe91400b4680ee31b0ddf6f5ae7ba455c67977ca499524ca7c65f55",
      },
      {
        curveId: "bls24-509",
        pathLabel: "Path B: SVDW (SHA-512, h>1)",
        compressedHex:
          "0212f0ae95b5e971b7ecf20419fb03b55eedc3624f885e1c1b727bebd98ab60d516deafb794e7def5e9893601da82724c2016e0333751a2c8394418b4437ca2433",
      },
    ] as readonly GoldenDerivationVector[],
  },
  signing: [
    {
      curveId: "ecdlp-36",
      schemeNote: "ECDSA-SHA256, bits2int truncation 256 -> 36 bits, 10B P1363 low-s",
      scalarHex: "05a7b3c91d",
      publicKeyCompressedHex: "020ea62e5385",
      canonicalMessage: "ecdlp.live|v1|ecdlp-36|34570612|spec_vector",
      signatureHex: "0147a6fc4d039518ee6b",
    },
    {
      curveId: "p521",
      schemeNote: "ECDSA-SHA512, blen (512) <= qlen (521) without truncation, 132B P1363 low-s",
      scalarHex:
        "00aabbccddeeff00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff00112233445566778899aa",
      publicKeyCompressedHex:
        "0301fdba706d95b56da8b0c6bcb255cd491860bfccdbb2f4db2e8922f35a962d33b18e5a342f248f5c336f7c30f06abe9a2056ce6b12061281aa80d7ef6512205c4293",
      canonicalMessage: "ecdlp.live|v1|p521|34570612|spec_vector",
      signatureHex:
        "01da4abad0ace43c9e8e32ed61301a35e5c3efb5b6242a75ddf0bfbb1527ba6077da8be64f17b24555d9ec6cf99f716aa5ec5d5a7c0355d5a08d433ae60c25600e130057a3c9d03e904354c7f0f1b0dc9f8c6445bf4ff0f99826635935b8f67f285c1fd35ad236df06887cbc81f67d75c7ef3d9ee2125006c34e847b717bf5a3e3ddb33d",
    },
    {
      curveId: "ed25519",
      schemeNote: "Ed25519 strict RFC 8032 §5.1.7 cofactorless 64B R || S",
      scalarHex: "0c1d2e3f4a5b6c7d8e9f0123456789abcdef0123456789abcdef0123456789ab",
      publicKeyCompressedHex:
        "a53df527bb6d33e02f1abdbae867791af577713106bbb1d756288cfd0db48e4f",
      canonicalMessage: "ecdlp.live|v1|ed25519|34570612|spec_vector",
      signatureHex:
        "748a15bf825fa5d35fd9fc72f3d6b3581b923594ea6372973c3593af9a07122719721491b40f1e7184a1b5fbe66c5c1f049e51451eb6fe7298e08fc2b884a803",
    },
    {
      curveId: "fourq",
      schemeNote: "FourQ SchnorrQ 64B R || S over GF((2^127 - 1)^2)",
      scalarHex: "00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff",
      publicKeyCompressedHex:
        "7d9f8030bbe56472ed8f7dd0891b061cea195bf4211b6ece5c1fcaf0aa423b38",
      canonicalMessage: "ecdlp.live|v1|fourq|34570612|spec_vector",
      signatureHex:
        "54bae2886d050208e51d091b18d90425555f0482846f9dd0162836af67bada2469710b786fbbcea9c3c7510a6efbc1655aa71f6a8867dc7d5b8511c7b00f0a00",
    },
  ] as readonly GoldenSigningVector[],
  binding: {
    xAscii: "alice@example.org",
    xLenU32BeHex: "00000011",
    saltHex:
      "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f202122232425262728292a2b2c2d2e2f303132333435363738393a3b3c3d3e3f",
    bindingHex:
      "328c32d7267d085c3f1958178f98d7b90ba204ba8f3056d8dfda0ba1454d8412bf4fd6378e9cfd6e5b027c72d07c337752d4677288ceffd2882726e0db386243",
  },
  transparencyLog: {
    emptyBucketKey: "curve:2026-12-06:secp256k1",
    emptyBucketHeadHex:
      "58a166704b39e448fd9df97d25e8cac672ca7af902d03fa4a57fc2c9d209ab52fee17363705680b288b6920445fc1baa",
    publicBucketKey: "curve:2026-12-06:ecdlp-36",
    publicLeafReceivedAtMs: 1796515200850,
    publicLeafSolveMs: 850,
    publicContentHashHex:
      "200ed04ddb8944cde25924d8258192aa7d2061fa8312728b3327d851bce2167f",
    publicLeaf0Hex:
      "010000000000000000000001a248a67f520000000000000352200ed04ddb8944cde25924d8258192aa7d2061fa8312728b3327d851bce2167f000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000",
    publicBucketHeadHex:
      "f147afc4e254ff7eccaa37bbe95a24d857ec472300d490045f6efbbd8cf60872ba71002de3e6ff2bf8e9a8b5d8b1932e",
    quarantineRandomizerHex:
      "a0a1a2a3a4a5a6a7a8a9aaabacadaeafb0b1b2b3b4b5b6b7b8b9babbbcbdbebf",
    quarantineCommitmentHex:
      "0e16af6c262299a1ffb183e0130a230a66aff970fa9f3b17266a177b820fdc77",
    mtlTestSeedHex:
      "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f",
    mtlSidHex:
      "cd37cab0ebcab8b138c42b2429c7662362927cfe9371fffb38e0b529e455a4e5d7df7090545b80b9813a0808333c494e",
    mtlRand0Hex: "101112131415161718191a1b1c1d1e1f2021222324252627",
    mtlRand1Hex: "303132333435363738393a3b3c3d3e3f4041424344454647",
    mtlMsg0Ascii: "ecdlp.live:landmark:v1:vector0",
    mtlMsg1Ascii: "ecdlp.live:landmark:v1:vector1",
    mtlLeaf0HashHex: "7d5dadb92d44c1e834fb1030ef6055eaf308ae3ec0b11cc7",
    mtlLeaf1HashHex: "77bb700bddc28184bd007754185e4916b04b775fede1da44",
    mtlInt01HashHex: "23e5d41a184c7a8b64279407256d41b1ea1e9f7e17f15dec",
  },
} as const;

/**
 * Generates a complete, self-contained RFC-style Markdown copy of the formal
 * `ecdlp.live-v1` cryptographic protocol specification for all curves active on `utcDate`.
 */
export function buildPlainTextProtocolSpec(
  utcDate: string,
  includeScheduled = false
): string {
  const activeCurves = getActiveCurves(utcDate, includeScheduled);
  const activePrime = getActivePrimeCurves(utcDate, includeScheduled);
  const activePairing = getActivePairingCurves(utcDate, includeScheduled);
  const hasFourQ = isCurveActiveOnDate("fourq", utcDate, includeScheduled);
  const hasEd448 = isCurveActiveOnDate("ed448", utcDate, includeScheduled);
  const hasP521 = isCurveActiveOnDate("p521", utcDate, includeScheduled);
  const hasBls24509 = isCurveActiveOnDate("bls24-509", utcDate, includeScheduled);
  const hasSs512 = isCurveActiveOnDate("ss-512", utcDate, includeScheduled);
  const sha512EcdsaCurves = [
    ...(hasP521 ? ["P-521"] : []),
    ...(hasBls24509 ? ["BLS24-509"] : []),
    ...(hasSs512 ? ["SS-512"] : []),
  ];

  const suiteLines = activeCurves.map((c) => {
    const s = RFC9380_SPECS[c.id];
    const dom = getFullCurveDomainSpec(c.id);
    return `| ${c.id} | ${c.displayName} | ${c.sigScheme} | ${dom.pubKeyCompressedBytes}B | ${dom.scalarBytes}B | ${dom.sigBytes}B | ${s.suiteId} | ${s.rfcSection} | ${s.L} | ${s.zSigned} |`;
  });

  const fullDomainLines = activeCurves.map((c) => {
    const d = getFullCurveDomainSpec(c.id);
    const coeffs =
      d.form === "fourq-fp2"
        ? `d=${d.d}`
        : d.d !== undefined
          ? `a=${d.a}, d=${d.d}`
          : `a=${d.a}, b=${d.b}`;
    const hSuffix = d.h !== "0x1" ? `, h=${d.h}` : ", h=0x1";
    const extra = d.extraNotes ? ` (${d.extraNotes})` : "";
    return `- \`${d.id}\` [${d.equation}]: p=${d.p}, ${coeffs}, n=${d.n}${hSuffix}, G=(${d.gx}, ${d.gy})${extra}`;
  });

  const activeDerivationVectors = PROTOCOL_GOLDEN_VECTORS.derivationRound.curves.filter((v) =>
    isCurveActiveOnDate(v.curveId, utcDate, includeScheduled)
  );
  const activeSigningVectors = PROTOCOL_GOLDEN_VECTORS.signing.filter((v) =>
    isCurveActiveOnDate(v.curveId, utcDate, includeScheduled)
  );

  return [
    "# ecdlp.live Protocol Specification (ecdlp.live-v1)",
    "",
    `- Specification ID: ecdlp.live-v1`,
    `- Derivation Version: ${H2C_DERIVATION_VERSION}`,
    `- Entropy Anchor: League of Entropy drand quicknet (bls-unchained-g1-rfc9380)`,
    `- Bundle Schema: ecdlp.live/offline-verification-bundle/v1`,
    `- Active Curves (${utcDate} UTC): ${activeCurves.length} (${activePrime.length} prime/extension, ${activePairing.length} pairing-friendly) + ${SPECIAL_KEYS.length} Vault keys`,
    "",
    "This specification is self-contained: an independent engineer can implement a conforming",
    "drand verifier, public-key deriver, solver signer, and offline bundle auditor for every",
    "active curve directly from this document.",
    "",
    "## 1. Scope, Notation, and Identifiers",
    "",
    "The key words MUST, MUST NOT, SHOULD, and MAY are interpreted as in RFC 2119.",
    "- `||`: byte-string concatenation.",
    "- `I2OSP(x, len)` / `OS2IP(B)`: big-endian unsigned integer encoding and decoding (RFC 8017).",
    "- `LE_int(B)` / `LE(x, len)`: little-endian unsigned integer decoding and encoding.",
    "- `u64_be(n)` / `u32_be(n)`: fixed-width 8-byte / 4-byte unsigned big-endian integer.",
    "- `bitlen(n)`: exact bit length `floor(log2(n)) + 1` of positive integer `n`.",
    "- Byte order: Big-endian (I2OSP) for SEC 1 Weierstrass points, IEEE P1363 ECDSA (`r || s`), and `u64_be(round)`; little-endian for RFC 8032 Ed25519/Ed448 and FourQlib encodings and scalars.",
    "- Handle grammar: `^[A-Za-z0-9_]{1,15}$` (ASCII, trimmed, case-preserving; public write endpoints also reject severe slurs with HTTP 400).",
    `- Optional identity binding (\`binding\`): \`^[A-Za-z0-9_-]{1,${BINDING_MAX_LEN}}$\` (ASCII, trimmed, case-preserving; up to 1,024 bits in hex or 1,536 bits in base64url). When omitted or empty, canonical messages stay 5-field and 100% backwards-compatible.`,
    `- Client metadata (\`client_meta\`): optional printable ASCII allowlist \`[A-Za-z0-9 ._/+()\\-:,;@]\`, max ${CLIENT_META_MAX_LEN} chars after trimming and control/BiDi stripping.`,
    "- Hex inputs (`signature_hex`, `public_key_hex`): even-length ASCII hex matching `^(?:0x)?[0-9a-fA-F\\s:]+$`, max 512 chars before whitespace/colon/`0x` stripping; stored lowercase.",
    "- Activation gate: curves with an inclusive UTC `startDate` MUST reject any round whose UTC anchor date precedes `startDate` (HTTP 400).",
    "",
    "## 2. Daily drand Beacon Schedule and Verification",
    "",
    `- Chain hash: ${DRAND_QUICKNET.chainHash}`,
    `- Group public key (G2, 96B compressed): ${DRAND_QUICKNET.publicKeyHex}`,
    `- Genesis time: ${DRAND_QUICKNET.genesisTimeSec} (2023-08-23T15:09:27Z), period: ${DRAND_QUICKNET.periodSec}s`,
    `- Earliest contest date: ${DRAND_QUICKNET.minContestDate} (Challenge #1 launch: ${DRAND_QUICKNET.announcementDate})`,
    "",
    "```text",
    SPEC_BEACON_ALGO,
    "```",
    "",
    "Trust model note: zero-network verification pins the drand quicknet G2 group key above and assumes it has not been compromised. Optional live relay cross-checking additionally witnesses the round against independent League of Entropy relays.",
    "",
    "## 3. Deterministic NUMS Public Key Derivation (rfc9380-v1)",
    "",
    "### 3.1 Common Pipeline",
    "```text",
    SPEC_H2C_PIPELINE,
    "```",
    "",
    "### 3.2 Path A: Straight-Line SSWU (RFC 9380 §6.6.2)",
    "```text",
    SPEC_H2C_SSWU_ALGO,
    "```",
    "",
    "### 3.3 Path B: Shallue-van de Woestijne SVDW (RFC 9380 §6.6.1)",
    "```text",
    SPEC_H2C_SVDW_ALGO,
    "```",
    "",
    "### 3.4 Path C: Standard RFC 9380 §8 Suites",
    "- `p256` (§8.2), `p384` (§8.3), `p521` (§8.4): direct SSWU with `h = 1`.",
    "- `secp256k1` (§8.7): SSWU on the isogenous curve `E'` followed by the RFC 9380 Appendix E.1 3-isogeny map.",
    "- `ed25519` (§8.5): Elligator 2 on Curve25519, birational map to twisted Edwards, and cofactor clear `[8]P`.",
    ...(hasEd448
      ? ["- `ed448` (§8.6): `expand_message_xof` with `SHAKE256` (168B), Elligator 2 on Curve448, 4-isogeny to Edwards448, and cofactor clear `[4]P`."]
      : []),
    "- `bls12-381` (§8.8.1): SSWU on the 11-isogenous curve `E'`, RFC 9380 Appendix E.2 11-isogeny map, and cofactor clear `[0x396c8c005555e1568c00aaab0000aaab]P`.",
    "- CRITICAL: Pass the custom DST `ECDLP.LIVE-V1-with-<SUITE_ID>` (library default DSTs yield a different point) and do NOT clear the cofactor a second time if your library's `hash_to_curve` already clears it.",
    "",
    ...(hasFourQ
      ? [
          "### 3.5 Path D: FourQ Elligator 2 over GF(p^2) (RFC 9380 §6.7.1)",
          "```text",
          SPEC_H2C_FOURQ_ALGO,
          "```",
          "",
        ]
      : []),
    `### 3.${hasFourQ ? "6" : "5"} Complete Active Curve Registry (${activeCurves.length} Curves: Wire Sizes & RFC 9380 Suites)`,
    "",
    "| Curve ID | Name | Scheme | PubKey | Scalar | Sig | Suite ID | RFC Section | L | Z |",
    "|---|---|---|---:|---:|---:|---|---|---:|---:|",
    ...suiteLines,
    "",
    `### 3.${hasFourQ ? "7" : "6"} Complete Domain Parameters (All ${activeCurves.length} Active Curves, Including Generator G)`,
    "",
    ...fullDomainLines,
    "",
    "## 4. Canonical Signing Messages",
    "",
    "- Daily curve challenge (UTF-8): `ecdlp.live|v1|<curve_id>|<round>|<handle>` when `binding` is omitted/empty, or `ecdlp.live|v1|<curve_id>|<round>|<handle>|<binding>` when `binding` is present.",
    "- The Vault (UTF-8): `ecdlp.live|v1|special|<slug>|<handle>` when `binding` is omitted/empty, or `ecdlp.live|v1|special|<slug>|<handle>|<binding>` when `binding` is present.",
    "- Injectivity: because neither `<handle>` nor `<binding>` may contain `|`, the 5-field and 6-field encodings are strictly injective and 100% backwards-compatible with existing proofs.",
    `- Digest assignment: SHA-256 on all ECDSA curves except P-384 (SHA-384)${sha512EcdsaCurves.length > 0 ? `, plus ${sha512EcdsaCurves.join(", ")} (SHA-512)` : ""}; SHA-512 inside Ed25519${hasFourQ ? " and FourQ SchnorrQ" : ""}${hasEd448 ? "; SHAKE256 (114B output with dom4 = \"SigEd448\" || 0x00 || 0x00) inside PureEd448" : ""}. Per FIPS 186-4 / SEC 1, when \`digest_bits > bitlen(n)\` take the leftmost \`bitlen(n)\` bits; when \`digest_bits <= bitlen(n)\` (such as SHA-512 on 521-bit P-521), use the full digest integer \`z = OS2IP(H(msg)) mod n\` without truncation.`,
    "",
    "## 5. Public Key and Signature Wire Encodings",
    "",
    "- Short-Weierstrass public keys: canonical SEC 1 v2.0 compressed `02 || I2OSP(x, coordBytes)` (even `y`) or `03 || I2OSP(x, coordBytes)` (odd `y`), length `1 + coordBytes`. Uncompressed `04 || X || Y` (`1 + 2*coordBytes`) is accepted on input. `bls12-381` additionally accepts 48-byte IETF/Zcash compressed G1 points on input and normalizes canonically to 49-byte SEC 1.",
    `- Edwards & Q-curve public keys: Ed25519 32B RFC 8032 §5.1.2 (also displays birational X25519 \`u\` 32B LE)${hasEd448 ? "; Ed448 57B RFC 8032 §5.2.2 (also displays 4-isogenous X448 `u` 56B LE)" : ""}${hasFourQ ? "; FourQ 32B canonical FourQlib `LE16(y0) || LE16(y1)` (`y0, y1 < 2^127 - 1`, bit 127 = 0, bit 255 = bit 126 of `x0` else `x1`)" : ""}.`,
    "- ECDSA signatures: fixed-width IEEE P1363 `I2OSP(r, scalarBytes) || I2OSP(s, scalarBytes)` (`2 * scalarBytes`). Note that `scalarBytes` differs from `coordBytes` on `p160` (21 vs 20), `cp3-240` (15 vs 30), `bls12-184` (16 vs 23), `bls12-256` (22 vs 32), `bls12-381` (32 vs 48), and `bls24-509` (52 vs 64). ASN.1 DER MUST be rejected.",
    `- EdDSA${hasFourQ ? " & SchnorrQ" : ""} signatures: 64B Ed25519${hasEd448 ? ", 114B PureEd448" : ""}${hasFourQ ? ", 64B FourQ SchnorrQ (`R_32B || LE32(S)`)" : ""}.`,
    "",
    "## 6. Verification, Anti-Malleability, and Nonce-Reuse Rules",
    "",
    "### 6.1 ECDSA Verification",
    "```text",
    SPEC_VERIFY_ECDSA_ALGO,
    "```",
    "",
    "### 6.2 Ed25519 & PureEd448 Verification",
    "```text",
    SPEC_VERIFY_EDDSA_ALGO,
    "```",
    "",
    ...(hasFourQ
      ? [
          "### 6.3 FourQ SchnorrQ Verification",
          "```text",
          SPEC_VERIFY_FOURQ_ALGO,
          "```",
          "",
        ]
      : []),
    `### 6.${hasFourQ ? "4" : "3"} Nonce-Reuse Guard (HTTP 409 \`reused_nonce\`)`,
    "`nonce_r_hex` (the first half of the normalized lowercase signature hex: `r` for ECDSA, `R` for EdDSA/SchnorrQ) MUST be unique per `(curve_id, round)` or Vault `slug` across all published and pending submissions. Reusing a nonce across distinct handles on the same key allows anyone to algebraically recover the private scalar `d`, so duplicates are rejected with HTTP 409 (`code: \"reused_nonce\"`).",
    "",
    "## 7. Scoring, Deduplication, Quarantine, and Breach Alerting",
    "",
    "- Authoritative elapsed time: `solve_ms = received_at_ms - beacon_time_sec * 1000`, where `received_at_ms` is stamped immediately once the complete `POST /api/submissions` JSON body (including `signature_hex`) arrives, before D1 reads, parallel hedged drand beacon fetch, key derivation, and signature verification. Stamping at body completion prevents open-early streaming backdating; arrivals predating `beacon_time_sec * 1000` are rejected with HTTP 422 (`pre_beacon_arrival`), never clamped to `0`. `verified_at_ms` remains the truthful post-verification timestamp (used as tie-breaker on equal `solve_ms`). Optional `compute_ms` (`0 <= compute_ms <= 31_536_000_000`, integer) is self-reported and never overrides ranking.",
    "- Transport limits: max POST body 4,096 bytes (HTTP 413); write/verify rate limit 20 requests per 60 seconds (HTTP 429, `Retry-After: 60`).",
    "- Uniqueness: at most one accepted proof per `(curve_id, round, handle)` (exact handle string), per `(curve_id, round, signature_hex)`, and per `(curve_id, round, nonce_r_hex)`.",
    "- Default ledger tiers: curves at `<= 32`-bit effective work (`ECDLP-36`, `ECDLP-52`, `ECDLP-64`, `SS-36`, `SS-52`) surface only the fastest verified proof per day in cross-curve views; curves `> 32`-bit retain all proofs.",
    `- Offline validation quarantine (HTTP 202 \`pending_validation\`): mandatory for all curves with \`effectiveSecurityBits >= ${OFFLINE_VALIDATION_MIN_SECURITY_BITS}\`, all curves below the Production Use Line, and all ${SPECIAL_KEYS.length} Vault keys. Locks \`verifiedAtMs\` and \`solveMs\` on receipt, issues an opaque \`receiptToken\`, keeps handle/signature/bundle private, and leaves the global canary upright until independent offline verification and operator approval.`,
    "",
    "## 8. Offline Verification Bundle (ecdlp.live/offline-verification-bundle/v1)",
    "",
    "Published proofs expose `GET /api/proof/<id>/bundle` (daily) and `GET /api/special/proof/<id>/bundle` (Vault):",
    "```json",
    SPEC_BUNDLE_SCHEMA,
    "```",
    "Independent 6-step offline audit (zero network requests required):",
    "1. Verify `round` matches `dailyAnchorForDate(utcDate)`.",
    "2. Verify `randomnessHex == SHA-256(drand.signatureHex)` and the BLS12-381 pairing against the pinned `DRAND_QUICKNET.publicKeyHex`.",
    "3. Re-derive `Q` via Section 3 (`rfc9380-v1`) and assert `Q == proof.publicKeyCompressedHex`.",
    "4. Reconstruct `canonicalMessage` per Section 4 (`5`-field or `6`-field with `binding`).",
    "5. Verify `proof.signatureHex` under Section 6 (strict low-s / RFC 8032 / SchnorrQ).",
    "6. Optionally cross-check `drand.round` against live League of Entropy relays to confirm the beacon was publicly witnessed.",
    "",
    "CLI & standalone tools:",
    "- In-browser zero-network verifier: `https://ecdlp.live/protocol#verify-bundle`",
    "- Rust CLI: `ecdlp-solver verify --bundle ecdlp-proof-<id>.json`",
    "- Zero-dependency Python: `python3 scripts/independent-verify-bundle.py https://ecdlp.live/api/proof/<id>/bundle`",
    "",
    "## 9. Disclosure and Privacy Properties",
    "",
    "The protocol provides four independent mechanisms controlling what a proof reveals, whether it publishes on receipt, and whether verification touches `ecdlp.live` at all:",
    "",
    "### 9.1 Proof Without Method Disclosure",
    "Every proof is a standard digital signature under a derived public key `Q`. Submissions never include the recovered private scalar `d`, source code, precomputation tables, or hardware details. Curves below `2^60` effective work publish immediately on receipt (`201 Created`). Curves at or above `2^60`, production curves, and Vault keys do not publish immediately.",
    "",
    "### 9.2 Server-Side Quarantine (HTTP 202)",
    `Submitting a curve with \`effectiveSecurityBits >= ${OFFLINE_VALIDATION_MIN_SECURITY_BITS}\`, any curve below the Production Use Line, or any of the ${SPECIAL_KEYS.length} Vault keys to \`POST /api/submissions\` (or \`/api/special/<slug>/submissions\`) places the proof in offline-validation quarantine (\`HTTP 202 Accepted\`, \`status: "pending_validation"\`). The server locks \`verifiedAtMs\` and \`solveMs\`, returns an opaque \`receiptToken\` for private status polling, and exposes only an anonymous pending count publicly. Handle, signature, and proof bundle remain withheld until independent offline verification completes.`,
    "",
    "### 9.3 Direct Offline Verification (Zero Server Contact)",
    "Because every daily key `Q` is determined purely from the public `drand quicknet` beacon and Section 3 of this specification, no contact with `ecdlp.live` is required. A signer can sign `ecdlp.live|v1|<curve_id>|<round>|<handle>` (with optional `|<binding>`) offline against any `drand` round and pass a minimal JSON bundle (`schema`, `drand.{round,randomnessHex,signatureHex}`, `curve.id`, `proof.{handle,binding?,signatureHex}`) directly to any verifier. That verifier checks the `drand` BLS12-381 signature, re-derives `Q`, and checks the curve signature locally with zero network traffic.",
    "",
    "### 9.4 Optional `binding` Field",
    "Any submission MAY include an optional `binding` token (1 to 256 URL-safe ASCII chars `[A-Za-z0-9_-]`), appended as a sixth field `|<binding>` inside the signed message. This lets a pseudonymous submission commit to external authorship data that remains verifiable even if elliptic curve signatures are later forgeable.",
    "",
    "A domain-separated, length-prefixed commitment format is `binding = SHA-512(\"ecdlp.live:binding:v1:\" || u32_be(len(x)) || x || salt)` (128 hex chars = 512 bits):",
    "- **Post-quantum public-key commitment:** Set `x = pq_pk` (for example, an ML-DSA or SLH-DSA public key) with a 512-bit random salt. Revealing `(pq_pk, salt)` and signing a statement or challenge nonce with `pq_sk` ties the claim back to the original signed proof.",
    "- **Salted identity commitment:** Set `x = identity` with a 512-bit random salt (256-bit quantum preimage bound under Grover's algorithm; a 256-bit salt gives ~2^128 quantum queries), opening `(identity, salt)` later.",
    "- **Pre-computed PQ signature hash:** Set `x = pq_sig` with a random salt over a fixed claim statement signed prior to submission.",
    "",
    "## 10. Ordered Transparency Log (Beta)",
    "",
    "Status: **Beta.** Bucket cadence, wire fields, and log signing keys may evolve during beta; downloaded proof bundles remain self-contained and verifiable offline.",
    "",
    "Every accepted submission (`201 Created` or `202 Accepted` quarantine) and every quarantine approval appends a fixed `129`-byte record to an ordered per-contest bucket (`curve:<YYYY-MM-DD>:<curve_id>` or `vault:<slug>`). The full ledger state folds into a Specialized Bucketized SEAL Public Snapshot (`draft-sullivan-seal-concrete-01` §5.3 & §5.3.1, `SHA-384` wide-chaining inner hash per §6.3) and seals on an adaptive tapered schedule into an append-only **Merkle Tree Ladder (MTL) Mode** log (`draft-harvey-cfrg-mtl-mode-09`, `ML-DSA-65-MTL-SHAKE-192`).",
    "",
    "### 10.1 Segmented & Bucketized Linear Trees",
    "```text",
    SPEC_TLOG_SEAL_ALGO,
    "```",
    "- Contiguous two-read verification: proving `#1` rank on a curve reads only the UTC day's `40`-slot bucket-head vector (`1,920 B`) and the target bucket's contiguous leaf run (`m_b * 129 B`). Proving a curve is `Unbroken` reads zero leaves and verifies `pd_b == KDF_pub(\"bucket\", UTF8(bucket_key) || u64_be(0) || SHA-384(\"\"))` directly against the signed `pub_snapshot`.",
    "- High-volume buckets (`m_b > 256`) automatically fold through `2^8`-leaf sub-epochs (`subepoch` -> `bucket_epochs`), capping single-bucket read size regardless of warm-up traffic.",
    "- Intermediate open-contest snapshots keep `is_final = 0` (`draft-sullivan-cfrg-raae-04` §4.7.1) so historical dates can accept late solves without replaying intermediate states as closed contests.",
    "",
    "### 10.2 Curve-Bucket Salted Quarantine Commitments (Private Until Revealed)",
    "- Because ECDSA (`RFC 6979`) and `Ed25519` signatures are deterministic functions of `(d, msg)`, an unsalted hash of a withheld submission leaks an offline equality-testing oracle (`draft-sullivan-cfrg-raae-04` §4.7.3).",
    "- On `HTTP 202`, the server samples a fresh `32`-byte randomizer `rand_32B` (kept off-log in isolated storage and returned privately in `receipt.quarantineLog.openingRandomizerHex` and authenticated `GET /api/pending-status/<token>`), logs only `leaf_type = 0x02` containing `C = SHA-256(\"ecdlp.live:quarantine-commit:v1:\" || rand_32B || UTF8(digest_input))` inside the target curve's or Vault key's bucket, and locks `received_ms` and `solve_ms` immediately.",
    "- Public bucket endpoints (`/api/tlog/bucket/curve/<date>/<curve_id>`, `/api/tlog/bucket/vault/<slug>`) expose only `(0x02, idx, received_ms, solve_ms, C)` while matching the per-curve `pendingValidationCount` badge. The submitter holds `(rand_32B, digest_input)` and can prove arrival priority independently against the sealed checkpoint even without server cooperation.",
    "- Upon approval, the disclosed `0x01` public leaf appends to the same bucket with `quarantine_origin = (q_idx, C)` permanently linking back to its original `HTTP 202` commitment.",
    "",
    "### 10.3 Adaptive Tapered Time Buckets & MTL Mode Signed Ladders (`ML-DSA-65-MTL-SHAKE-192`)",
    "Checkpoints seal time buckets on a `98`-slot/day UTC schedule (empty windows emit no checkpoint, preserving strict monotonic index growth):",
    "- `00:00:00-00:02:00 UTC`: every `3s` (`40` slots, opening sprint)",
    "- `00:02:00-00:15:00 UTC`: every `30s` (`26` slots, active race)",
    "- `00:15:00-01:00:00 UTC`: every `5m` (`9` slots, first-hour settle)",
    "- `01:00:00-24:00:00 UTC`: every `1h` (`23` slots, quiet tail)",
    "",
    "```text",
    SPEC_TLOG_MTL_ALGO,
    "```",
    "- Amortized post-quantum signatures: each checkpoint signs only the compact binary-rung Ladder (`<= 16` rungs over `35,770` checkpoints/year) with one `3,309 B` `ML-DSA-65` signature (`<= 4,053 B` Signed Ladder). Individual proofs carry `0 B` of post-quantum signature (`<= 460 B` Condensed authentication path) or embed the Signed Ladder for standalone offline verification inside `GET /api/proof/<id>/bundle`.",
    "- Backward compatibility (`draft-harvey-cfrg-mtl-mode-09` §6.8): an authentication path computed against ladder `N` verifies against any older cached ladder `N'` satisfying `landmark_index < N' <= N`.",
    "- Time anchoring & scope boundaries: `drand_round` inside `LM_k` proves `not-before`, and optional externally signed timestamp attestations (`POST /api/tlog/landmark/<index>/timestamp`) provide `not-after` witnesses. `ML-DSA-65` protects the Signed Ladder post-quantum; intra-slot ordering within a `3s` Phase-1 slice remains server-sequenced.",
    "",
    "## 11. Golden Test Vectors",
    "",
    "Independent implementations MUST reproduce every byte below.",
    "",
    "### 11.1 drand Quicknet Beacon Vector (2026-12-05)",
    `- \`utcDate\`: \`${PROTOCOL_GOLDEN_VECTORS.beacon.utcDate}\`, \`round\`: \`${PROTOCOL_GOLDEN_VECTORS.beacon.round}\`, \`beacon_time_sec\`: \`${PROTOCOL_GOLDEN_VECTORS.beacon.beaconTimeSec}\``,
    `- \`randomnessHex\`: \`${PROTOCOL_GOLDEN_VECTORS.beacon.randomnessHex}\``,
    `- \`signatureHex\`: \`${PROTOCOL_GOLDEN_VECTORS.beacon.signatureHex}\``,
    "",
    `### 11.2 RFC 9380 Public Key Derivation Vectors (${PROTOCOL_GOLDEN_VECTORS.derivationRound.utcDate}, round ${PROTOCOL_GOLDEN_VECTORS.derivationRound.round})`,
    `- \`randomnessHex\`: \`${PROTOCOL_GOLDEN_VECTORS.derivationRound.randomnessHex}\``,
    ...activeDerivationVectors.map(
      (v) =>
        `- \`${v.curveId}\` (${v.pathLabel}): \`Q = ${v.compressedHex}\`${v.secondaryHex ? `, ${v.secondaryLabel} = \`${v.secondaryHex}\`` : ""}`
    ),
    "",
    "### 11.3 Signature Verification & Binding Vectors (Known Test Scalars)",
    ...activeSigningVectors.map(
      (v) =>
        `- \`${v.curveId}\` (${v.schemeNote}): \`d = ${v.scalarHex}\`, \`Q = ${v.publicKeyCompressedHex}\`, \`msg = "${v.canonicalMessage}"\`, \`sig = ${v.signatureHex}\``
    ),
    `- \`binding\` commitment: \`x = "${PROTOCOL_GOLDEN_VECTORS.binding.xAscii}"\` (\`u32_be(len) = ${PROTOCOL_GOLDEN_VECTORS.binding.xLenU32BeHex}\`), \`salt = ${PROTOCOL_GOLDEN_VECTORS.binding.saltHex}\` -> \`binding = ${PROTOCOL_GOLDEN_VECTORS.binding.bindingHex}\``,
    "",
    "### 11.4 Ordered Transparency Log & MTL Mode Vectors (Clause 10)",
    `- Empty SEAL bucket (\`${PROTOCOL_GOLDEN_VECTORS.transparencyLog.emptyBucketKey}\`, \`m_b = 0\`): \`pd_b = ${PROTOCOL_GOLDEN_VECTORS.transparencyLog.emptyBucketHeadHex}\``,
    `- 1-leaf SEAL bucket (\`${PROTOCOL_GOLDEN_VECTORS.transparencyLog.publicBucketKey}\`, \`ecdlp-36\` signing vector, \`receivedAtMs = ${PROTOCOL_GOLDEN_VECTORS.transparencyLog.publicLeafReceivedAtMs}\`, \`solveMs = ${PROTOCOL_GOLDEN_VECTORS.transparencyLog.publicLeafSolveMs}\`): \`contentHash = ${PROTOCOL_GOLDEN_VECTORS.transparencyLog.publicContentHashHex}\`, \`pd_b = ${PROTOCOL_GOLDEN_VECTORS.transparencyLog.publicBucketHeadHex}\``,
    `- Salted quarantine commitment (\`rand_32B = ${PROTOCOL_GOLDEN_VECTORS.transparencyLog.quarantineRandomizerHex}\`): \`C = ${PROTOCOL_GOLDEN_VECTORS.transparencyLog.quarantineCommitmentHex}\``,
    `- MTL Mode (\`ML-DSA-65-MTL-SHAKE-192\`, test seed \`${PROTOCOL_GOLDEN_VECTORS.transparencyLog.mtlTestSeedHex}\`): \`SID = ${PROTOCOL_GOLDEN_VECTORS.transparencyLog.mtlSidHex}\`, \`H_leaf(0) = ${PROTOCOL_GOLDEN_VECTORS.transparencyLog.mtlLeaf0HashHex}\`, \`H_leaf(1) = ${PROTOCOL_GOLDEN_VECTORS.transparencyLog.mtlLeaf1HashHex}\`, \`H_int(0, 1) = ${PROTOCOL_GOLDEN_VECTORS.transparencyLog.mtlInt01HashHex}\``,
    "",
  ].join("\n");
}
