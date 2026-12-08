/**
 * FourQ (Costello & Longa, ASIACRYPT 2015) over GF(p^2), p = 2^127 - 1, i^2 = -1:
 *   E / GF(p^2) : -x^2 + y^2 = 1 + d * x^2 * y^2
 *   #E(GF(p^2)) = 392 * N  (h = 2^3 * 7^2 = 392, 246-bit prime subgroup order N)
 *
 * Implements:
 * - Complete extended projective twisted Edwards arithmetic (HWCD 2008, a = -1, d non-square)
 * - Exact Microsoft FourQlib 32-byte canonical point encoding & hardened decoding:
 *     - enforces bit 127 == 0, y0 < p, y1 < p (rejects 2^127 - 1 == p == 0 mod p)
 *     - enforces canonical sign bit (bit 126 of x0 if x0 != 0 else x1; x == 0 => sign == 0)
 *     - enforces non-identity and strict prime-order subgroup membership ([392]P != O and [N]P == O)
 * - IETF RFC 9380 §6.7.1 Elligator 2 over GF(p^2) (`FOURQ_XMD:SHA-512_ELL2_RO_`, L = 32, Z = 2 + i)
 *   birationally mapped from Montgomery to FourQ with [392] cofactor clearing
 * - Strict anti-malleable SchnorrQ verification (Costello & Longa 2016 / FourQlib schnorrq.c):
 *     - 64-byte signature R (32B compressed) || S (32B LE)
 *     - strict canonical scalar 0 <= S < N (blocks FourQlib's N <= S < 2^246 malleability window)
 *     - h = LE_int(SHA-512(R || A || M)[0..32]) mod N  (exact low-32B FourQlib transcript reduction)
 *     - strict cofactorless prime-subgroup verification [S]G + [h]A == R and encode([S]G + [h]A) == R
 */
import { expand_message_xmd } from "@noble/curves/abstract/hash-to-curve";
import { sha512 } from "@noble/hashes/sha512";

export type Fp2 = readonly [bigint, bigint];
export interface FourQPoint {
  readonly x: Fp2;
  readonly y: Fp2;
}
interface FourQExtPoint {
  readonly X: Fp2;
  readonly Y: Fp2;
  readonly Z: Fp2;
  readonly T: Fp2;
}

/** Mersenne prime p = 2^127 - 1 */
export const FOURQ_P = (1n << 127n) - 1n;
/** Prime subgroup order N (246 bits, #E(GF(p^2)) = 392 * N) */
export const FOURQ_N =
  0x0029cbc14e5e0a72f05397829cbc14e5dfbd004dfe0f79992fb2540ec7768ce7n;
/** Cofactor h = 2^3 * 7^2 = 392 */
export const FOURQ_COFACTOR = 392n;

/** Twisted Edwards non-square parameter d = d0 + d1 * i over GF(p^2) */
export const FOURQ_D: Fp2 = [
  0x00000000000000e40000000000000142n,
  0x5e472f846657e0fcb3821488f1fc0c8dn,
];

/** Canonical FourQlib generator G = (Gx, Gy) in E(GF(p^2))[N] */
export const FOURQ_G: FourQPoint = {
  x: [
    0x1a3472237c2fb305286592ad7b3833aan,
    0x1e1f553f2878aa9c96869fb360ac77f6n,
  ],
  y: [
    0x0e3fee9ba120785ab924a2462bcbb287n,
    0x6e1c4af8630e024249a7c344844c8b5cn,
  ],
};

const F2_ZERO: Fp2 = [0n, 0n];
const F2_ONE: Fp2 = [1n, 0n];
const F2_TWO: Fp2 = [2n, 0n];
const FOURQ_IDENTITY: FourQPoint = { x: F2_ZERO, y: F2_ONE };
const FOURQ_EXT_IDENTITY: FourQExtPoint = {
  X: F2_ZERO,
  Y: F2_ONE,
  Z: F2_ONE,
  T: F2_ZERO,
};

function modP(a: bigint): bigint {
  const r = a % FOURQ_P;
  return r >= 0n ? r : r + FOURQ_P;
}

function modPowP(base: bigint, exp: bigint): bigint {
  let res = 1n;
  let b = modP(base);
  let e = exp;
  while (e > 0n) {
    if ((e & 1n) === 1n) res = (res * b) % FOURQ_P;
    b = (b * b) % FOURQ_P;
    e >>= 1n;
  }
  return res;
}

function modInvP(a: bigint): bigint | null {
  const v = modP(a);
  if (v === 0n) return null;
  let t = 0n;
  let newt = 1n;
  let r = FOURQ_P;
  let newr = v;
  while (newr !== 0n) {
    const q = r / newr;
    [t, newt] = [newt, t - q * newt];
    [r, newr] = [newr, r - q * newr];
  }
  if (r !== 1n) return null;
  return t < 0n ? t + FOURQ_P : t;
}

function f2Eq(a: Fp2, b: Fp2): boolean {
  return a[0] === b[0] && a[1] === b[1];
}

function f2IsZero(a: Fp2): boolean {
  return a[0] === 0n && a[1] === 0n;
}

function f2Add(a: Fp2, b: Fp2): Fp2 {
  return [modP(a[0] + b[0]), modP(a[1] + b[1])];
}

function f2Sub(a: Fp2, b: Fp2): Fp2 {
  return [modP(a[0] - b[0]), modP(a[1] - b[1])];
}

function f2Neg(a: Fp2): Fp2 {
  return [a[0] === 0n ? 0n : FOURQ_P - a[0], a[1] === 0n ? 0n : FOURQ_P - a[1]];
}

function f2Mul(a: Fp2, b: Fp2): Fp2 {
  return [
    modP(a[0] * b[0] - a[1] * b[1]),
    modP(a[0] * b[1] + a[1] * b[0]),
  ];
}

function f2Sq(a: Fp2): Fp2 {
  return [
    modP(a[0] * a[0] - a[1] * a[1]),
    modP(2n * a[0] * a[1]),
  ];
}

function f2Inv(a: Fp2): Fp2 | null {
  const norm = modP(a[0] * a[0] + a[1] * a[1]);
  const inv = modInvP(norm);
  if (inv === null) return null;
  return [modP(a[0] * inv), modP(-a[1] * inv)];
}

/** Square root in GF(p^2) for p = 2^127 - 1 ≡ 3 (mod 4), i^2 = -1. */
function f2Sqrt(a: Fp2): Fp2 | null {
  const [a0, a1] = a;
  if (a0 === 0n && a1 === 0n) return F2_ZERO;
  const exp = (FOURQ_P + 1n) >> 2n; // 2^125
  if (a1 === 0n) {
    const r = modPowP(a0, exp);
    if ((r * r) % FOURQ_P === a0) return [r, 0n];
    const negA0 = FOURQ_P - a0;
    const r2 = modPowP(negA0, exp);
    if ((r2 * r2) % FOURQ_P === negA0) return [0n, r2];
    return null;
  }
  const norm = modP(a0 * a0 + a1 * a1);
  const alpha = modPowP(norm, exp);
  if ((alpha * alpha) % FOURQ_P !== norm) return null;
  const inv2 = (FOURQ_P + 1n) >> 1n;
  let delta = modP((a0 + alpha) * inv2);
  let x0 = modPowP(delta, exp);
  if ((x0 * x0) % FOURQ_P !== delta) {
    delta = modP((a0 - alpha) * inv2);
    x0 = modPowP(delta, exp);
    if ((x0 * x0) % FOURQ_P !== delta) return null;
  }
  const inv2x0 = modInvP(2n * x0);
  if (inv2x0 === null) return null;
  const x1 = modP(a1 * inv2x0);
  const res: Fp2 = [x0, x1];
  return f2Eq(f2Sq(res), a) ? res : null;
}

const FOURQ_TWO_D: Fp2 = f2Mul(F2_TWO, FOURQ_D);

function toExt(p: FourQPoint): FourQExtPoint {
  return { X: p.x, Y: p.y, Z: F2_ONE, T: f2Mul(p.x, p.y) };
}

function toAffine(p: FourQExtPoint): FourQPoint {
  const invZ = f2Inv(p.Z);
  if (invZ === null) {
    throw new Error("FourQ projective point has zero Z coordinate");
  }
  return { x: f2Mul(p.X, invZ), y: f2Mul(p.Y, invZ) };
}

/** Complete unified extended twisted Edwards addition (HWCD 2008, a = -1, d non-square in GF(p^2)). */
function extAdd(p1: FourQExtPoint, p2: FourQExtPoint): FourQExtPoint {
  const A = f2Mul(f2Sub(p1.Y, p1.X), f2Sub(p2.Y, p2.X));
  const B = f2Mul(f2Add(p1.Y, p1.X), f2Add(p2.Y, p2.X));
  const C = f2Mul(FOURQ_TWO_D, f2Mul(p1.T, p2.T));
  const D = f2Mul(F2_TWO, f2Mul(p1.Z, p2.Z));
  const E = f2Sub(B, A);
  const F = f2Sub(D, C);
  const G = f2Add(D, C);
  const H = f2Add(B, A);
  return {
    X: f2Mul(E, F),
    Y: f2Mul(G, H),
    Z: f2Mul(F, G),
    T: f2Mul(E, H),
  };
}

/** Unreduced scalar multiplication `[k]P` on FourQ (supports cofactor clearing and `[N]P == O` checks). */
export function fourQScalarMulRaw(pt: FourQPoint, scalar: bigint): FourQPoint {
  if (scalar < 0n) {
    throw new Error("FourQ scalar must be non-negative");
  }
  let k = scalar;
  let acc = FOURQ_EXT_IDENTITY;
  let cur = toExt(pt);
  while (k > 0n) {
    if ((k & 1n) === 1n) {
      acc = extAdd(acc, cur);
    }
    cur = extAdd(cur, cur);
    k >>= 1n;
  }
  return toAffine(acc);
}

export function fourQAdd(p1: FourQPoint, p2: FourQPoint): FourQPoint {
  return toAffine(extAdd(toExt(p1), toExt(p2)));
}

export function fourQPointsEqual(a: FourQPoint, b: FourQPoint): boolean {
  return f2Eq(a.x, b.x) && f2Eq(a.y, b.y);
}

export function isFourQIdentity(p: FourQPoint): boolean {
  return f2IsZero(p.x) && f2Eq(p.y, F2_ONE);
}

export function isOnFourQCurve(p: FourQPoint): boolean {
  const [x0, x1] = p.x;
  const [y0, y1] = p.y;
  if (
    x0 < 0n || x0 >= FOURQ_P ||
    x1 < 0n || x1 >= FOURQ_P ||
    y0 < 0n || y0 >= FOURQ_P ||
    y1 < 0n || y1 >= FOURQ_P
  ) {
    return false;
  }
  const x2 = f2Sq(p.x);
  const y2 = f2Sq(p.y);
  const lhs = f2Sub(y2, x2);
  const rhs = f2Add(F2_ONE, f2Mul(FOURQ_D, f2Mul(x2, y2)));
  return f2Eq(lhs, rhs);
}

/** Strict prime-order subgroup membership check: on curve, non-identity, non-torsion, and [N]P == (0, 1). */
export function isInFourQPrimeSubgroup(p: FourQPoint): boolean {
  if (!isOnFourQCurve(p) || isFourQIdentity(p)) return false;
  if (isFourQIdentity(fourQScalarMulRaw(p, FOURQ_COFACTOR))) return false;
  return isFourQIdentity(fourQScalarMulRaw(p, FOURQ_N));
}

function bigIntToBytesLE(v: bigint, len: number): Uint8Array {
  const out = new Uint8Array(len);
  let cur = v;
  for (let i = 0; i < len; i++) {
    out[i] = Number(cur & 0xffn);
    cur >>= 8n;
  }
  return out;
}

function bytesToBigIntLE(bytes: Uint8Array): bigint {
  let acc = 0n;
  for (let i = bytes.length - 1; i >= 0; i--) {
    acc = (acc << 8n) | BigInt(bytes[i]);
  }
  return acc;
}

function bytesToBigIntBE(bytes: Uint8Array): bigint {
  let acc = 0n;
  for (const b of bytes) {
    acc = (acc << 8n) | BigInt(b);
  }
  return acc;
}

/** Encode a GF(p^2) element a0 + a1*i as 32 bytes: LE(a0, 16) || LE(a1, 16). */
export function encodeFourQFieldElem(el: Fp2): Uint8Array {
  const out = new Uint8Array(32);
  out.set(bigIntToBytesLE(el[0], 16), 0);
  out.set(bigIntToBytesLE(el[1], 16), 16);
  return out;
}

/**
 * Exact Microsoft FourQlib sign bit rule (crypto_util.c lines 34-42 & 107-115):
 * bit 126 (MSB of 127-bit canonical GF(p) element) of x0 if x0 != 0, else bit 126 of x1.
 */
function fourQSignBit(x: Fp2): 0 | 1 {
  const v = x[0] === 0n ? x[1] : x[0];
  return ((v >> 126n) & 1n) === 1n ? 1 : 0;
}

/**
 * Canonical 32-byte FourQ point encoding (matches Microsoft FourQlib `encode`):
 * bytes[0..15] = LE(y0) (bit 127 = 0), bytes[16..31] = LE(y1) | (sign(x) << 127).
 */
export function encodeFourQPoint(p: FourQPoint): Uint8Array {
  const out = encodeFourQFieldElem(p.y);
  const sign = fourQSignBit(p.x);
  if (sign === 1) {
    out[31] |= 0x80;
  }
  return out;
}

/**
 * Strictly canonical 32-byte FourQ point decoder.
 * Rejects:
 * - non-32-byte inputs
 * - non-zero bit 127 (byte 15 MSB)
 * - non-canonical y0 >= p or y1 >= p (blocks y == 2^127 - 1 == 0 mod p)
 * - off-curve coordinates (no GF(p^2) square root for x^2 = (y^2 - 1)/(d*y^2 + 1))
 * - non-canonical x == 0 with sign bit 1
 */
export function decodeFourQPointStrict(raw: Uint8Array): FourQPoint {
  if (raw.length !== 32) {
    throw new Error(`Expected 32-byte canonical FourQ point, got ${raw.length} bytes`);
  }
  if ((raw[15] & 0x80) !== 0) {
    throw new Error("Non-canonical FourQ point rejected (bit 127 must be 0)");
  }
  const sign: 0 | 1 = (raw[31] & 0x80) !== 0 ? 1 : 0;
  const y0 = bytesToBigIntLE(raw.slice(0, 16));
  const y1Bytes = new Uint8Array(raw.slice(16, 32));
  y1Bytes[15] &= 0x7f;
  const y1 = bytesToBigIntLE(y1Bytes);
  if (y0 >= FOURQ_P || y1 >= FOURQ_P) {
    throw new Error("Non-canonical FourQ coordinate rejected (y0 or y1 >= 2^127 - 1)");
  }
  const y: Fp2 = [y0, y1];
  const y2 = f2Sq(y);
  const u = f2Sub(y2, F2_ONE);
  const v = f2Add(f2Mul(FOURQ_D, y2), F2_ONE);
  const invV = f2Inv(v);
  if (invV === null) {
    throw new Error("Invalid FourQ point (zero denominator)");
  }
  const x2 = f2Mul(u, invV);
  const xRoot = f2Sqrt(x2);
  if (xRoot === null) {
    throw new Error("FourQ compressed point is not on the curve");
  }
  if (f2IsZero(xRoot) && sign === 1) {
    throw new Error("Non-canonical FourQ point rejected (x == 0 with sign bit 1)");
  }
  const x = fourQSignBit(xRoot) === sign ? xRoot : f2Neg(xRoot);
  const pt: FourQPoint = { x, y };
  if (!isOnFourQCurve(pt)) {
    throw new Error("Decoded FourQ point failed curve equation");
  }
  return pt;
}

// Birational equivalence constants:
// FourQ twisted Edwards (-x^2 + y^2 = 1 + d*x^2*y^2) <-> Montgomery K*t^2 = s^3 + J*s^2 + s
// <-> Weierstrass-Montgomery v^2 = u^3 + c1*u^2 + c2*u where u = s/K, v = t/K
const FOURQ_ONE_PLUS_D_INV = f2Inv(f2Add(F2_ONE, FOURQ_D))!;
const FOURQ_MONT_J: Fp2 = f2Mul(F2_TWO, f2Mul(f2Sub(F2_ONE, FOURQ_D), FOURQ_ONE_PLUS_D_INV));
const FOURQ_MONT_K: Fp2 = f2Mul([FOURQ_P - 4n, 0n], FOURQ_ONE_PLUS_D_INV);
const FOURQ_MONT_K_INV: Fp2 = f2Inv(FOURQ_MONT_K)!;
const FOURQ_ELL2_C1: Fp2 = f2Mul(FOURQ_MONT_J, FOURQ_MONT_K_INV);
const FOURQ_ELL2_C2: Fp2 = f2Sq(FOURQ_MONT_K_INV);
/** Canonical smallest non-square Z = 2 + i in GF(p^2) (RFC 9380 Appendix H.1; -1/Z is also non-square). */
const FOURQ_ELL2_Z: Fp2 = [2n, 1n];

/** RFC 9380 §4.1 `sgn0` for GF(p^2) (extension degree m = 2). */
function sgn0Fp2(a: Fp2): 0 | 1 {
  const v = a[0] !== 0n ? a[0] : a[1];
  return (v & 1n) === 1n ? 1 : 0;
}

/**
 * RFC 9380 §6.7.1 Elligator 2 map from u_in in GF(p^2) to Montgomery v^2 = u^3 + c1*u^2 + c2*u,
 * then birationally onto FourQ twisted Edwards (-x^2 + y^2 = 1 + d*x^2*y^2).
 */
function mapToCurveElligator2FourQ(uIn: Fp2): FourQPoint {
  const tv1 = f2Mul(FOURQ_ELL2_Z, f2Sq(uIn));
  const denom = f2Add(F2_ONE, tv1);
  const invDenom = f2Inv(denom);
  if (invDenom === null) {
    // Impossible since -1/Z is non-square in GF(p^2)
    return FOURQ_IDENTITY;
  }
  const x1 = f2Mul(f2Neg(FOURQ_ELL2_C1), invDenom);
  const x1Sq = f2Sq(x1);
  const gx1 = f2Add(
    f2Mul(x1, x1Sq),
    f2Add(f2Mul(FOURQ_ELL2_C1, x1Sq), f2Mul(FOURQ_ELL2_C2, x1))
  );
  const x2 = f2Sub(f2Neg(x1), FOURQ_ELL2_C1);
  const x2Sq = f2Sq(x2);
  const gx2 = f2Add(
    f2Mul(x2, x2Sq),
    f2Add(f2Mul(FOURQ_ELL2_C1, x2Sq), f2Mul(FOURQ_ELL2_C2, x2))
  );
  const y1 = f2Sqrt(gx1);
  let ux: Fp2;
  let vy: Fp2;
  if (y1 !== null) {
    ux = x1;
    vy = sgn0Fp2(y1) === 0 ? y1 : f2Neg(y1);
  } else {
    const y2 = f2Sqrt(gx2);
    if (y2 === null) {
      throw new Error("RFC 9380 Elligator 2 invariant violated on FourQ");
    }
    ux = x2;
    vy = sgn0Fp2(y2) === 1 ? y2 : f2Neg(y2);
  }
  const s = f2Mul(FOURQ_MONT_K, ux);
  const t = f2Mul(FOURQ_MONT_K, vy);
  const sPlus1 = f2Add(s, F2_ONE);
  const invT = f2Inv(t);
  const invSPlus1 = f2Inv(sPlus1);
  if (invT === null || invSPlus1 === null) {
    return FOURQ_IDENTITY;
  }
  return {
    x: f2Mul(s, invT),
    y: f2Mul(f2Sub(s, F2_ONE), invSPlus1),
  };
}

/**
 * Full IETF RFC 9380 `hash_to_curve` for FourQ (`FOURQ_XMD:SHA-512_ELL2_RO_`):
 * expand_message_xmd(SHA-512, 128B) -> two uniform GF(p^2) elements (L = 32B per GF(p) coord)
 * -> Elligator 2 sum -> cofactor clearing [392]P -> strict E(GF(p^2))[N] check.
 */
export function hashToCurveFourQ(msg: Uint8Array, dst: string | Uint8Array): FourQPoint {
  const L = 32;
  const uniform = expand_message_xmd(msg, dst, 4 * L, sha512);
  const u0: Fp2 = [
    bytesToBigIntBE(uniform.slice(0, 32)) % FOURQ_P,
    bytesToBigIntBE(uniform.slice(32, 64)) % FOURQ_P,
  ];
  const u1: Fp2 = [
    bytesToBigIntBE(uniform.slice(64, 96)) % FOURQ_P,
    bytesToBigIntBE(uniform.slice(96, 128)) % FOURQ_P,
  ];
  const q0 = mapToCurveElligator2FourQ(u0);
  const q1 = mapToCurveElligator2FourQ(u1);
  const qSum = fourQAdd(q0, q1);
  const qCleared = fourQScalarMulRaw(qSum, FOURQ_COFACTOR);
  if (isFourQIdentity(qCleared) || fourQPointsEqual(qCleared, FOURQ_G)) {
    throw new Error("RFC 9380 FourQ hash_to_curve produced identity or generator");
  }
  if (!isInFourQPrimeSubgroup(qCleared)) {
    throw new Error("RFC 9380 FourQ hash_to_curve point failed prime-order subgroup check");
  }
  return qCleared;
}

/**
 * SchnorrQ challenge scalar matching Microsoft FourQlib `schnorrq.c`:
 * h = LE_int(SHA-512(R_encoded || A_encoded || msg)[0..32]) mod N.
 */
export function schnorrQChallengeScalar(
  rBytes: Uint8Array,
  pubBytes: Uint8Array,
  msgBytes: Uint8Array
): bigint {
  const input = new Uint8Array(rBytes.length + pubBytes.length + msgBytes.length);
  input.set(rBytes, 0);
  input.set(pubBytes, rBytes.length);
  input.set(msgBytes, rBytes.length + pubBytes.length);
  const digest = sha512(input);
  // Exact FourQlib modulo_order(H, H) width: low 32 bytes (256-bit LE) reduced mod N
  return bytesToBigIntLE(digest.slice(0, 32)) % FOURQ_N;
}

/**
 * Strict anti-malleable SchnorrQ verification:
 * - Public key A: canonical 32B encoding, on-curve, non-identity, prime-order subgroup ([N]A == O)
 * - Signature: 64B = R (32B canonical prime-order point) || S (32B LE scalar with 0 <= S < N)
 * - Strict cofactorless check: R_check = [S]G + [h]A == R and encode(R_check) === R_bytes
 */
export function verifySchnorrQStrict(
  pubBytes: Uint8Array,
  msgBytes: Uint8Array,
  sigBytes: Uint8Array
): { valid: boolean; error?: string } {
  if (sigBytes.length !== 64) {
    return {
      valid: false,
      error: `Expected canonical 64-byte SchnorrQ R||S signature, got ${sigBytes.length} bytes`,
    };
  }
  const rBytes = sigBytes.slice(0, 32);
  const sBytes = sigBytes.slice(32, 64);

  const sScalar = bytesToBigIntLE(sBytes);
  if (sScalar >= FOURQ_N) {
    return {
      valid: false,
      error: "Non-canonical SchnorrQ scalar S >= N rejected (malleability protection requires 0 <= S < N)",
    };
  }

  let aPoint: FourQPoint;
  try {
    aPoint = decodeFourQPointStrict(pubBytes);
  } catch (err) {
    return {
      valid: false,
      error: err instanceof Error ? err.message : "Invalid FourQ public key",
    };
  }
  if (!isInFourQPrimeSubgroup(aPoint)) {
    return {
      valid: false,
      error: "Non-prime-order FourQ public key rejected (cofactor 392 torsion protection)",
    };
  }

  let rPoint: FourQPoint;
  try {
    rPoint = decodeFourQPointStrict(rBytes);
  } catch (err) {
    return {
      valid: false,
      error: `Non-canonical SchnorrQ R point rejected: ${err instanceof Error ? err.message : "invalid encoding"}`,
    };
  }
  if (!isInFourQPrimeSubgroup(rPoint)) {
    return {
      valid: false,
      error: "Non-prime-order SchnorrQ R point rejected (torsion malleability protection)",
    };
  }

  const h = schnorrQChallengeScalar(rBytes, pubBytes, msgBytes);
  const sG = fourQScalarMulRaw(FOURQ_G, sScalar);
  const hA = fourQScalarMulRaw(aPoint, h);
  const rCheck = fourQAdd(sG, hA);
  if (!fourQPointsEqual(rCheck, rPoint)) {
    return {
      valid: false,
      error: "Strict cofactorless SchnorrQ verification ([S]G + [h]A == R) failed",
    };
  }
  const rCheckEncoded = encodeFourQPoint(rCheck);
  for (let i = 0; i < 32; i++) {
    if (rCheckEncoded[i] !== rBytes[i]) {
      return {
        valid: false,
        error: "SchnorrQ R encoding canonicality mismatch",
      };
    }
  }
  return { valid: true };
}

/**
 * Deterministic SchnorrQ signing from a recovered prime-subgroup scalar `a` (1 <= a < N).
 * Produces a canonical 64-byte FourQlib-compatible signature: R = [r]G, S = (r - h*a) mod N.
 */
export function signSchnorrQWithScalar(
  scalarA: bigint,
  msgBytes: Uint8Array,
  nonceOverride?: bigint
): { publicKeyBytes: Uint8Array; signatureBytes: Uint8Array } {
  const a = ((scalarA % FOURQ_N) + FOURQ_N) % FOURQ_N;
  if (a === 0n) {
    throw new Error("FourQ private scalar must be non-zero mod N");
  }
  const pubPoint = fourQScalarMulRaw(FOURQ_G, a);
  const pubBytes = encodeFourQPoint(pubPoint);

  let r: bigint;
  if (nonceOverride !== undefined) {
    r = ((nonceOverride % FOURQ_N) + FOURQ_N) % FOURQ_N;
  } else {
    const aBytes = bigIntToBytesLE(a, 32);
    const prefixTag = new TextEncoder().encode("ecdlp.live:v1:fourq-schnorrq-nonce:");
    const nonceIn = new Uint8Array(prefixTag.length + aBytes.length + msgBytes.length);
    nonceIn.set(prefixTag, 0);
    nonceIn.set(aBytes, prefixTag.length);
    nonceIn.set(msgBytes, prefixTag.length + aBytes.length);
    const digest = sha512(nonceIn);
    r = bytesToBigIntLE(digest) % FOURQ_N;
  }
  if (r === 0n) {
    throw new Error("FourQ nonce scalar must be non-zero mod N");
  }

  const rPoint = fourQScalarMulRaw(FOURQ_G, r);
  const rBytes = encodeFourQPoint(rPoint);
  const h = schnorrQChallengeScalar(rBytes, pubBytes, msgBytes);
  const s = (((r - ((h * a) % FOURQ_N)) % FOURQ_N) + FOURQ_N) % FOURQ_N;
  const sBytes = bigIntToBytesLE(s, 32);

  const signatureBytes = new Uint8Array(64);
  signatureBytes.set(rBytes, 0);
  signatureBytes.set(sBytes, 32);
  return { publicKeyBytes: pubBytes, signatureBytes };
}
