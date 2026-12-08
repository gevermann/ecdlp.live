import { bls12_381 } from "@noble/curves/bls12-381";
import { bn254 } from "@noble/curves/bn254";
import { ed25519, ed25519_hasher } from "@noble/curves/ed25519";
import { ed448, ed448_hasher } from "@noble/curves/ed448";
import { p256, p256_hasher, p384, p384_hasher, p521, p521_hasher } from "@noble/curves/nist";
import { secp256k1, secp256k1_hasher } from "@noble/curves/secp256k1";
import { expand_message_xmd } from "@noble/curves/abstract/hash-to-curve";
import { sha256 } from "@noble/hashes/sha256";
import { shake256 } from "@noble/hashes/sha3";
import { sha384, sha512 } from "@noble/hashes/sha512";
import { bytesToHex, hexToBytes } from "@noble/hashes/utils";
import {
  canonicalMessage,
  CurveId,
  getWeierstrassBigIntParams,
  H2C_DERIVATION_VERSION,
  RFC9380_SPECS,
  validateHandle,
  WeierstrassBigIntParams,
} from "./curves";
import {
  decodeFourQPointStrict,
  encodeFourQFieldElem,
  encodeFourQPoint,
  hashToCurveFourQ,
  isInFourQPrimeSubgroup,
  verifySchnorrQStrict,
} from "./fourq";
export { verifyDrandQuicknetBeacon } from "./drandVerify";

export interface VerifiedBeacon {
  round: number;
  utcDate: string;
  beaconTimeSec: number;
  randomnessHex: string;
  signatureHex: string;
  blsVerified: boolean;
}

export interface DerivedPublicKey {
  curveId: CurveId;
  round: number;
  derivationVersion?: string;
  counter: number;
  compressedHex: string;
  uncompressedHex: string | null;
  xHex: string;
  yHex: string | null;
  x25519UHex: string | null;
}

export interface VerificationResult {
  valid: boolean;
  curveId: CurveId;
  round: number;
  handle: string;
  message: string;
  normalizedSignatureHex: string;
  publicKey: DerivedPublicKey;
  verifiedBy:
    | "webcrypto"
    | "noble-nist"
    | "noble-secp256k1"
    | "bigint-weierstrass"
    | "bigint-fourq"
    | "noble-ed25519"
    | "noble-ed448";
  error?: string;
}

const textEncoder = new TextEncoder();

function concatBytes(...arrays: Uint8Array[]): Uint8Array {
  let len = 0;
  for (const a of arrays) len += a.length;
  const out = new Uint8Array(len);
  let offset = 0;
  for (const a of arrays) {
    out.set(a, offset);
    offset += a.length;
  }
  return out;
}

export function bytesToBigInt(bytes: Uint8Array): bigint {
  let acc = 0n;
  for (const b of bytes) {
    acc = (acc << 8n) | BigInt(b);
  }
  return acc;
}

export function bigIntToBytes(v: bigint, len: number): Uint8Array {
  const out = new Uint8Array(len);
  let cur = v;
  for (let i = len - 1; i >= 0; i--) {
    out[i] = Number(cur & 0xffn);
    cur >>= 8n;
  }
  return out;
}

function mod(a: bigint, m: bigint): bigint {
  const r = a % m;
  return r >= 0n ? r : r + m;
}

function modPow(base: bigint, exp: bigint, m: bigint): bigint {
  let res = 1n;
  let b = mod(base, m);
  let e = exp;
  while (e > 0n) {
    if ((e & 1n) === 1n) res = (res * b) % m;
    b = (b * b) % m;
    e >>= 1n;
  }
  return res;
}

function modInv(a: bigint, m: bigint): bigint | null {
  let t = 0n;
  let newt = 1n;
  let r = m;
  let newr = mod(a, m);
  if (newr === 0n) return null;
  while (newr !== 0n) {
    const q = r / newr;
    [t, newt] = [newt, t - q * newt];
    [r, newr] = [newr, r - q * newr];
  }
  if (r !== 1n) return null;
  return t < 0n ? t + m : t;
}

/** General modular square root mod odd prime p (direct p ≡ 3 mod 4 or Tonelli-Shanks for p ≡ 1 mod 4). */
function sqrtModBig(val: bigint, p: bigint, nonSquareHint?: bigint): bigint | null {
  const a = mod(val, p);
  if (a === 0n) return 0n;
  if ((p & 3n) === 3n) {
    const r = modPow(a, (p + 1n) >> 2n, p);
    return (r * r) % p === a ? r : null;
  }
  const half = (p - 1n) >> 1n;
  if (modPow(a, half, p) !== 1n) return null;
  let q = p - 1n;
  let s = 0;
  while ((q & 1n) === 0n) {
    q >>= 1n;
    s += 1;
  }
  let z =
    nonSquareHint !== undefined && modPow(mod(nonSquareHint, p), half, p) === p - 1n
      ? mod(nonSquareHint, p)
      : 2n;
  while (modPow(z, half, p) !== p - 1n) {
    z += 1n;
  }
  let m = s;
  let c = modPow(z, q, p);
  let t = modPow(a, q, p);
  let r = modPow(a, (q + 1n) >> 1n, p);
  while (t !== 1n) {
    let i = 1;
    let t2i = (t * t) % p;
    while (t2i !== 1n) {
      t2i = (t2i * t2i) % p;
      i += 1;
    }
    const b = modPow(c, 1n << BigInt(m - i - 1), p);
    r = (r * b) % p;
    c = (b * b) % p;
    t = (t * c) % p;
    m = i;
  }
  return (r * r) % p === a ? r : null;
}

/** RFC 9380 Appendix F.2.1.1 generic `sqrt_ratio(u, v)` for primes p ≡ 1 (mod 4) using known non-square Z. */
function sqrtRatioGenericBig(
  u: bigint,
  v: bigint,
  p: bigint,
  z: bigint
): { isQr: boolean; y: bigint } {
  const invV = modInv(v, p);
  if (invV === null) {
    throw new Error("RFC 9380 sqrt_ratio encountered zero denominator");
  }
  const ratio = mod(u * invV, p);
  if (ratio === 0n) {
    return { isQr: true, y: 0n };
  }
  const y1 = sqrtModBig(ratio, p, z);
  if (y1 !== null) {
    return { isQr: true, y: y1 };
  }
  const y2 = sqrtModBig(mod(z * ratio, p), p, z);
  if (y2 === null) {
    throw new Error("RFC 9380 sqrt_ratio failed: Z must be non-square mod p");
  }
  return { isQr: false, y: y2 };
}

/** RFC 9380 Appendix F.2.1.2 `sqrt_ratio_3mod4(u, v)` for primes p ≡ 3 (mod 4). */
function sqrtRatio3Mod4Big(
  u: bigint,
  v: bigint,
  p: bigint,
  c1: bigint,
  c2: bigint
): { isQr: boolean; y: bigint } {
  const tv1 = mod(v * v, p);
  const tv2 = mod(u * v, p);
  const tv1b = mod(tv1 * tv2, p);
  const y1 = mod(modPow(tv1b, c1, p) * tv2, p);
  const y2 = mod(y1 * c2, p);
  const tv3 = mod(mod(y1 * y1, p) * v, p);
  const isQr = tv3 === u;
  return { isQr, y: isQr ? y1 : y2 };
}

/** RFC 9380 §6.6.2 / Appendix F.2 straight-line `map_to_curve_simple_swu(u)` for any odd prime p. */
function mapToCurveSswuBig(
  p: bigint,
  a: bigint,
  b: bigint,
  z: bigint,
  u: bigint
): { x: bigint; y: bigint } {
  const tv1 = mod(z * mod(u * u, p), p);
  const tv2 = mod(tv1 * tv1 + tv1, p);
  const tv3 = mod(b * mod(tv2 + 1n, p), p);
  const tv4Base = tv2 !== 0n ? mod(-tv2, p) : z;
  const tv4 = mod(a * tv4Base, p);
  const tv2Sq = mod(tv3 * tv3, p);
  const tv6Sq = mod(tv4 * tv4, p);
  const tv5 = mod(a * tv6Sq, p);
  const tv2G = mod(mod(tv2Sq + tv5, p) * tv3, p);
  const tv6Cu = mod(tv6Sq * tv4, p);
  const tv5B = mod(b * tv6Cu, p);
  const gx1Num = mod(tv2G + tv5B, p);
  const x2Num = mod(tv1 * tv3, p);
  const { isQr, y: y1 } =
    (p & 3n) === 3n
      ? sqrtRatio3Mod4Big(
          gx1Num,
          tv6Cu,
          p,
          (p - 3n) >> 2n,
          modPow(mod(-z, p), (p + 1n) >> 2n, p)
        )
      : sqrtRatioGenericBig(gx1Num, tv6Cu, p, z);
  const y2 = mod(mod(tv1 * u, p) * y1, p);
  const xNum = isQr ? tv3 : x2Num;
  let y = isQr ? y1 : y2;
  // RFC 9380 §4.1: sgn0(v) = v mod 2 for prime fields
  if ((u & 1n) !== (y & 1n)) {
    y = mod(-y, p);
  }
  const invTv4 = modInv(tv4, p);
  if (invTv4 === null) {
    throw new Error("RFC 9380 SSWU encountered zero denominator");
  }
  const x = mod(xNum * invTv4, p);
  return { x, y };
}

/**
 * Full IETF RFC 9380 `hash_to_curve` (expand_message_xmd SHA-256 + SSWU + RO 2-point sum + `[h]P`)
 * for short-Weierstrass curves with a != 0, b != 0. Clears cofactor when h > 1 (e.g. Curve125 h = 4).
 */
export function hashToCurveBigSswu(
  p: bigint,
  a: bigint,
  b: bigint,
  zSigned: number,
  lBytes: number,
  msg: Uint8Array,
  dst: string | Uint8Array,
  h: bigint = 1n
): { x: bigint; y: bigint } {
  const z = mod(BigInt(zSigned), p);
  const uniform = expand_message_xmd(msg, dst, 2 * lBytes, sha256);
  const u0 = bytesToBigInt(uniform.slice(0, lBytes)) % p;
  const u1 = bytesToBigInt(uniform.slice(lBytes, 2 * lBytes)) % p;
  const q0 = mapToCurveSswuBig(p, a, b, z, u0);
  const q1 = mapToCurveSswuBig(p, a, b, z, u1);
  const curveStub: WeierstrassBigIntParams = {
    id: "p192",
    bits: 0,
    coordBytes: 0,
    scalarBytes: 0,
    p,
    a,
    b,
    n: 0n,
    h,
    gx: 0n,
    gy: 0n,
    h2cMap: "sswu",
  };
  const sum = ecAddBig(
    curveStub,
    { inf: false, x: q0.x, y: q0.y },
    { inf: false, x: q1.x, y: q1.y }
  );
  const cleared = h > 1n ? ecMulBigRaw(curveStub, sum, h) : sum;
  if (cleared.inf) {
    throw new Error("RFC 9380 hash_to_curve produced point at infinity");
  }
  return { x: cleared.x, y: cleared.y };
}

/** RFC 9380 §6.6.1 Shallue-van de Woestijne `map_to_curve_svdw(u)` for p ≡ 3 (mod 4). */
function mapToCurveSvdwBig(
  p: bigint,
  a: bigint,
  b: bigint,
  z: bigint,
  u: bigint
): { x: bigint; y: bigint } {
  const sqrtExp = (p + 1n) >> 2n;
  const legExp = (p - 1n) >> 1n;
  const g = (x: bigint) => mod(mod(x * x, p) * x + a * x + b, p);
  const inv0 = (x: bigint) => {
    const xm = mod(x, p);
    return xm === 0n ? 0n : (modInv(xm, p) ?? 0n);
  };
  const isSq = (x: bigint) => {
    const xm = mod(x, p);
    return xm === 0n || modPow(xm, legExp, p) === 1n;
  };
  const sqrtFp = (x: bigint) => modPow(mod(x, p), sqrtExp, p);

  const c1 = g(z);
  const inv2 = modInv(2n, p)!;
  const c2 = mod(mod(-z, p) * inv2, p);
  const t = mod(3n * mod(z * z, p) + 4n * a, p);
  let c3 = sqrtFp(mod(-c1 * t, p));
  if ((c3 & 1n) === 1n) {
    c3 = mod(-c3, p);
  }
  const c4 = mod(mod(-4n * c1, p) * modInv(t, p)!, p);

  const tv1Init = mod(mod(u * u, p) * c1, p);
  const tv2 = mod(1n + tv1Init, p);
  const tv1 = mod(1n - tv1Init, p);
  const tv3 = inv0(mod(tv1 * tv2, p));
  const tv4 = mod(mod(mod(u * tv1, p) * tv3, p) * c3, p);

  const x1 = mod(c2 - tv4, p);
  const e1 = isSq(g(x1));
  const x2 = mod(c2 + tv4, p);
  const e2 = isSq(g(x2)) && !e1;
  const x3Base = mod(mod(tv2 * tv2, p) * tv3, p);
  const x3 = mod(mod(mod(x3Base * x3Base, p) * c4, p) + z, p);

  const x = e1 ? x1 : e2 ? x2 : x3;
  let y = sqrtFp(g(x));
  if ((u & 1n) !== (y & 1n)) {
    y = mod(-y, p);
  }
  return { x, y };
}

/**
 * Full IETF RFC 9380 `hash_to_curve` (expand_message_xmd SHA-256 + SVDW + RO 2-point sum + `[h]P`)
 * for pairing-friendly Weierstrass curves with a = 0 or b = 0 (ss-36, ss-52, ss-128, bn-128, bn254).
 */
export function hashToCurveBigSvdw(
  c: WeierstrassBigIntParams,
  zSigned: number,
  lBytes: number,
  msg: Uint8Array,
  dst: string | Uint8Array
): { x: bigint; y: bigint } {
  const z = mod(BigInt(zSigned), c.p);
  const uniform = expand_message_xmd(msg, dst, 2 * lBytes, sha256);
  const u0 = bytesToBigInt(uniform.slice(0, lBytes)) % c.p;
  const u1 = bytesToBigInt(uniform.slice(lBytes, 2 * lBytes)) % c.p;
  const q0 = mapToCurveSvdwBig(c.p, c.a, c.b, z, u0);
  const q1 = mapToCurveSvdwBig(c.p, c.a, c.b, z, u1);
  const sum = ecAddBig(
    c,
    { inf: false, x: q0.x, y: q0.y },
    { inf: false, x: q1.x, y: q1.y }
  );
  const cleared = c.h > 1n ? ecMulBigRaw(c, sum, c.h) : sum;
  if (cleared.inf) {
    throw new Error("RFC 9380 SVDW hash_to_curve produced point at infinity");
  }
  return { x: cleared.x, y: cleared.y };
}

/**
 * Deterministic IETF RFC 9380 Nothing-Up-My-Sleeve (NUMS) public key derivation across all 18 curves —
 * byte-for-byte identical to Rust `ecdlp-core`. Zero try-and-increment loops; no private key is generated or known.
 */
export function derivePublicKey(
  curveId: CurveId,
  round: number,
  randomnessHex: string
): DerivedPublicKey {
  const randBytes = hexToBytes(randomnessHex.trim().toLowerCase());
  if (randBytes.length !== 32) {
    throw new Error("drand randomness must be 32 bytes (64 hex chars)");
  }

  const msg = concatBytes(textEncoder.encode(`ecdlp.live:v1:round:${round}:`), randBytes);
  const spec = RFC9380_SPECS[curveId];

  const bigParams = getWeierstrassBigIntParams(curveId);
  if (bigParams) {
    const c = bigParams;
    let x: bigint;
    let y: bigint;
    if (c.h2cMap === "bls12-381-g1") {
      const h2cPt = bls12_381.G1.hashToCurve(msg, { DST: spec.dst });
      if (h2cPt.equals(bls12_381.G1.ProjectivePoint.ZERO)) {
        throw new Error("RFC 9380 derived bls12-381 G1 point is identity");
      }
      const aff = h2cPt.toAffine();
      x = aff.x;
      y = aff.y;
    } else if (c.h2cMap === "svdw") {
      if (typeof spec.zSigned !== "number") {
        throw new Error(`Expected integer Z parameter for SVDW curve ${curveId}`);
      }
      ({ x, y } = hashToCurveBigSvdw(c, spec.zSigned, spec.L, msg, spec.dst));
    } else {
      if (typeof spec.zSigned !== "number") {
        throw new Error(`Expected integer Z parameter for SSWU curve ${curveId}`);
      }
      ({ x, y } = hashToCurveBigSswu(c.p, c.a, c.b, spec.zSigned, spec.L, msg, spec.dst, c.h));
    }
    if (x === c.gx && y === c.gy) {
      throw new Error(`RFC 9380 derived ${curveId} point equals generator`);
    }
    const xb = bigIntToBytes(x, c.coordBytes);
    const yb = bigIntToBytes(y, c.coordBytes);
    const prefix = (y & 1n) === 1n ? 0x03 : 0x02;
    const comp = concatBytes(new Uint8Array([prefix]), xb);
    const uncomp = concatBytes(new Uint8Array([0x04]), xb, yb);
    let montgomeryUHex: string | null = null;
    if (curveId === "curve125") {
      // Birational inverse shift u = X - A/3 mod p on v^2 = u^3 + 163634 u^2 + u
      const inv3 = modInv(3n, c.p)!;
      const uVal = mod(x - 163634n * inv3, c.p);
      montgomeryUHex = bytesToHex(bigIntToBytes(uVal, c.coordBytes));
    }
    return {
      curveId,
      round,
      derivationVersion: H2C_DERIVATION_VERSION,
      counter: 0,
      compressedHex: bytesToHex(comp),
      uncompressedHex: bytesToHex(uncomp),
      xHex: bytesToHex(xb),
      yHex: bytesToHex(yb),
      x25519UHex: montgomeryUHex,
    };
  }

  if (curveId === "secp256k1") {
    const h2cPt = secp256k1_hasher.hashToCurve(msg, { DST: spec.dst });
    if (h2cPt.equals(secp256k1.ProjectivePoint.ZERO)) {
      throw new Error("RFC 9380 derived secp256k1 point is identity");
    }
    const pt = secp256k1.ProjectivePoint.fromAffine(h2cPt.toAffine());
    pt.assertValidity();
    const compHex = pt.toHex(true);
    if (compHex === secp256k1.ProjectivePoint.BASE.toHex(true)) {
      throw new Error("RFC 9380 derived secp256k1 point equals generator");
    }
    const uncompHex = pt.toHex(false);
    return {
      curveId,
      round,
      derivationVersion: H2C_DERIVATION_VERSION,
      counter: 0,
      compressedHex: compHex,
      uncompressedHex: uncompHex,
      xHex: uncompHex.slice(2, 66),
      yHex: uncompHex.slice(66, 130),
      x25519UHex: null,
    };
  }

  if (curveId === "p256") {
    const h2cPt = p256_hasher.hashToCurve(msg, { DST: spec.dst });
    if (h2cPt.equals(p256.ProjectivePoint.ZERO)) {
      throw new Error("RFC 9380 derived P-256 point is identity");
    }
    const pt = p256.ProjectivePoint.fromAffine(h2cPt.toAffine());
    pt.assertValidity();
    const compHex = pt.toHex(true);
    if (compHex === p256.ProjectivePoint.BASE.toHex(true)) {
      throw new Error("RFC 9380 derived P-256 point equals generator");
    }
    const uncompHex = pt.toHex(false);
    return {
      curveId,
      round,
      derivationVersion: H2C_DERIVATION_VERSION,
      counter: 0,
      compressedHex: compHex,
      uncompressedHex: uncompHex,
      xHex: uncompHex.slice(2, 66),
      yHex: uncompHex.slice(66, 130),
      x25519UHex: null,
    };
  }

  if (curveId === "p384") {
    const h2cPt = p384_hasher.hashToCurve(msg, { DST: spec.dst });
    if (h2cPt.equals(p384.ProjectivePoint.ZERO)) {
      throw new Error("RFC 9380 derived P-384 point is identity");
    }
    const pt = p384.ProjectivePoint.fromAffine(h2cPt.toAffine());
    pt.assertValidity();
    const compHex = pt.toHex(true);
    if (compHex === p384.ProjectivePoint.BASE.toHex(true)) {
      throw new Error("RFC 9380 derived P-384 point equals generator");
    }
    const uncompHex = pt.toHex(false);
    return {
      curveId,
      round,
      derivationVersion: H2C_DERIVATION_VERSION,
      counter: 0,
      compressedHex: compHex,
      uncompressedHex: uncompHex,
      xHex: uncompHex.slice(2, 98),
      yHex: uncompHex.slice(98, 194),
      x25519UHex: null,
    };
  }

  if (curveId === "p521") {
    const h2cPt = p521_hasher.hashToCurve(msg, { DST: spec.dst });
    if (h2cPt.equals(p521.ProjectivePoint.ZERO)) {
      throw new Error("RFC 9380 derived P-521 point is identity");
    }
    const pt = p521.ProjectivePoint.fromAffine(h2cPt.toAffine());
    pt.assertValidity();
    const compHex = pt.toHex(true);
    if (compHex === p521.ProjectivePoint.BASE.toHex(true)) {
      throw new Error("RFC 9380 derived P-521 point equals generator");
    }
    const uncompHex = pt.toHex(false);
    return {
      curveId,
      round,
      derivationVersion: H2C_DERIVATION_VERSION,
      counter: 0,
      compressedHex: compHex,
      uncompressedHex: uncompHex,
      xHex: uncompHex.slice(2, 134),
      yHex: uncompHex.slice(134, 266),
      x25519UHex: null,
    };
  }

  if (curveId === "fourq") {
    // RFC 9380 §6.7.1 FOURQ_XMD:SHA-512_ELL2_RO_ over GF(p^2) with [392]P cofactor clearing
    const q = hashToCurveFourQ(msg, spec.dst);
    const compHex = bytesToHex(encodeFourQPoint(q));
    return {
      curveId,
      round,
      derivationVersion: H2C_DERIVATION_VERSION,
      counter: 0,
      compressedHex: compHex,
      uncompressedHex: null,
      xHex: bytesToHex(encodeFourQFieldElem(q.x)),
      yHex: bytesToHex(encodeFourQFieldElem(q.y)),
      x25519UHex: null,
    };
  }

  if (curveId === "ed448") {
    // RFC 9380 §8.6 edwards448_XOF:SHAKE256_ELL2_RO_ (includes [4]P cofactor clearing)
    const P448 = (1n << 448n) - (1n << 224n) - 1n;
    const h2cPt = ed448_hasher.hashToCurve(msg, { DST: spec.dst });
    if (h2cPt.equals(ed448.ExtendedPoint.ZERO)) {
      throw new Error("RFC 9380 derived Ed448 point is identity");
    }
    const q = ed448.ExtendedPoint.fromAffine(h2cPt.toAffine());
    if (q.isSmallOrder() || !q.isTorsionFree()) {
      throw new Error("RFC 9380 derived Ed448 point failed prime-order subgroup check");
    }
    const compHex = q.toHex();
    if (compHex === ed448.ExtendedPoint.BASE.toHex()) {
      throw new Error("RFC 9380 derived Ed448 point equals generator");
    }
    const { x, y } = q.toAffine();
    // RFC 7748 §4.2 4-isogeny from edwards448 to Curve448 X448: u = y^2 / x^2 mod p (56B LE)
    const invX2 = modInv(mod(x * x, P448), P448);
    const u = invX2 === null ? 0n : mod(mod(y * y, P448) * invX2, P448);
    const uLe = new Uint8Array(56);
    let tmp = u;
    for (let i = 0; i < 56; i++) {
      uLe[i] = Number(tmp & 0xffn);
      tmp >>= 8n;
    }
    const x448UHex = bytesToHex(uLe);
    return {
      curveId,
      round,
      derivationVersion: H2C_DERIVATION_VERSION,
      counter: 0,
      compressedHex: compHex,
      uncompressedHex: null,
      xHex: x448UHex,
      yHex: compHex,
      x25519UHex: x448UHex,
    };
  }

  // ed25519: RFC 9380 §8.5 edwards25519_XMD:SHA-512_ELL2_RO_ (includes [8]P cofactor clearing)
  const P25519 = (1n << 255n) - 19n;
  const h2cPt = ed25519_hasher.hashToCurve(msg, { DST: spec.dst });
  if (h2cPt.equals(ed25519.ExtendedPoint.ZERO)) {
    throw new Error("RFC 9380 derived Ed25519 point is identity");
  }
  const q = ed25519.ExtendedPoint.fromAffine(h2cPt.toAffine());
  if (q.isSmallOrder() || !q.isTorsionFree()) {
    throw new Error("RFC 9380 derived Ed25519 point failed prime-order subgroup check");
  }
  const compHex = q.toHex();
  if (compHex === ed25519.ExtendedPoint.BASE.toHex()) {
    throw new Error("RFC 9380 derived Ed25519 point equals generator");
  }
  const { y } = q.toAffine();
  // RFC 7748 §4.1 birational map to Montgomery X25519 u = (1 + y) / (1 - y) mod (2^255 - 19), LE 32B
  const invDen = modInv(mod(1n - y, P25519), P25519);
  const u = invDen === null ? 0n : mod((1n + y) * invDen, P25519);
  const uLe = new Uint8Array(32);
  let tmp = u;
  for (let i = 0; i < 32; i++) {
    uLe[i] = Number(tmp & 0xffn);
    tmp >>= 8n;
  }
  const x25519UHex = bytesToHex(uLe);
  return {
    curveId,
    round,
    derivationVersion: H2C_DERIVATION_VERSION,
    counter: 0,
    compressedHex: compHex,
    uncompressedHex: null,
    xHex: x25519UHex,
    yHex: compHex,
    x25519UHex,
  };
}

/**
 * Strictly parse and validate a caller-supplied SEC 1 v2.0 (compressed 02/03 or
 * uncompressed 04) or RFC 8032 Ed25519 public key hex string for any of the 10 curves.
 * Enforces on-curve validation and prime-order subgroup membership (cofactorless / torsion-free).
 */
export function parsePublicKeyHex(
  curveId: CurveId,
  publicKeyHex: string,
  round = 0
): DerivedPublicKey {
  const bytes = cleanHexBytes(publicKeyHex);

  const bigParams = getWeierstrassBigIntParams(curveId);
  if (bigParams) {
    const c = bigParams;
    let x: bigint;
    let y: bigint;
    if (curveId === "bls12-381" && bytes.length === 48) {
      // Also accept 48-byte IETF/Zcash compressed BLS12-381 G1 points and normalize canonically to 49-byte SEC 1
      const pt = bls12_381.G1.ProjectivePoint.fromHex(bytes);
      if (pt.equals(bls12_381.G1.ProjectivePoint.ZERO) || !pt.isTorsionFree()) {
        throw new Error("bls12-381 public key must be a non-identity prime-order G1 subgroup point");
      }
      const aff = pt.toAffine();
      x = aff.x;
      y = aff.y;
    } else if (bytes.length === 1 + c.coordBytes && (bytes[0] === 0x02 || bytes[0] === 0x03)) {
      x = bytesToBigInt(bytes.slice(1));
      if (x >= c.p) {
        throw new Error(`${curveId} public key x-coordinate out of field range`);
      }
      const rhs = mod(x * x * x + c.a * x + c.b, c.p);
      const yRoot = sqrtModBig(rhs, c.p);
      if (yRoot === null) {
        throw new Error(`${curveId} compressed public key is not on the curve`);
      }
      y = yRoot;
      const wantOdd = bytes[0] === 0x03;
      if (((y & 1n) === 1n) !== wantOdd) {
        y = mod(c.p - y, c.p);
      }
    } else if (bytes.length === 1 + 2 * c.coordBytes && bytes[0] === 0x04) {
      x = bytesToBigInt(bytes.slice(1, 1 + c.coordBytes));
      y = bytesToBigInt(bytes.slice(1 + c.coordBytes));
    } else {
      throw new Error(
        `Expected ${1 + c.coordBytes}-byte compressed (02/03) or ${1 + 2 * c.coordBytes}-byte uncompressed (04) SEC 1 public key for ${curveId}`
      );
    }
    if (!isInWeierstrassSubgroup(c, x, y)) {
      throw new Error(`${curveId} public key point is not in the prime-order subgroup`);
    }
    const xb = bigIntToBytes(x, c.coordBytes);
    const yb = bigIntToBytes(y, c.coordBytes);
    const prefix = (y & 1n) === 1n ? 0x03 : 0x02;
    const comp = concatBytes(new Uint8Array([prefix]), xb);
    const uncomp = concatBytes(new Uint8Array([0x04]), xb, yb);
    let montgomeryUHex: string | null = null;
    if (curveId === "curve125") {
      const inv3 = modInv(3n, c.p)!;
      const uVal = mod(x - 163634n * inv3, c.p);
      montgomeryUHex = bytesToHex(bigIntToBytes(uVal, c.coordBytes));
    }
    return {
      curveId,
      round,
      counter: 0,
      compressedHex: bytesToHex(comp),
      uncompressedHex: bytesToHex(uncomp),
      xHex: bytesToHex(xb),
      yHex: bytesToHex(yb),
      x25519UHex: montgomeryUHex,
    };
  }

  if (curveId === "secp256k1" || curveId === "p256" || curveId === "p384" || curveId === "p521") {
    const coordBytes = curveId === "p521" ? 66 : curveId === "p384" ? 48 : 32;
    if (
      !(
        (bytes.length === 1 + coordBytes && (bytes[0] === 0x02 || bytes[0] === 0x03)) ||
        (bytes.length === 1 + 2 * coordBytes && bytes[0] === 0x04)
      )
    ) {
      throw new Error(
        `Expected ${1 + coordBytes}-byte compressed (02/03) or ${1 + 2 * coordBytes}-byte uncompressed (04) SEC 1 public key for ${curveId}`
      );
    }
    const pt =
      curveId === "secp256k1"
        ? secp256k1.ProjectivePoint.fromHex(bytes)
        : curveId === "p256"
          ? p256.ProjectivePoint.fromHex(bytes)
          : curveId === "p384"
            ? p384.ProjectivePoint.fromHex(bytes)
            : p521.ProjectivePoint.fromHex(bytes);
    pt.assertValidity();
    const compHex = pt.toHex(true);
    const uncompHex = pt.toHex(false);
    const coordHexLen = coordBytes * 2;
    return {
      curveId,
      round,
      counter: 0,
      compressedHex: compHex,
      uncompressedHex: uncompHex,
      xHex: uncompHex.slice(2, 2 + coordHexLen),
      yHex: uncompHex.slice(2 + coordHexLen, 2 + coordHexLen * 2),
      x25519UHex: null,
    };
  }

  if (curveId === "fourq") {
    const pt = decodeFourQPointStrict(bytes);
    if (!isInFourQPrimeSubgroup(pt)) {
      throw new Error("FourQ public key must be a non-identity prime-order subgroup point ([N]Q == O)");
    }
    return {
      curveId,
      round,
      counter: 0,
      compressedHex: bytesToHex(encodeFourQPoint(pt)),
      uncompressedHex: null,
      xHex: bytesToHex(encodeFourQFieldElem(pt.x)),
      yHex: bytesToHex(encodeFourQFieldElem(pt.y)),
      x25519UHex: null,
    };
  }

  if (curveId === "ed448") {
    if (bytes.length !== 57) {
      throw new Error(`Expected 57-byte canonical RFC 8032 Ed448 public key, got ${bytes.length} bytes`);
    }
    const pt = ed448.ExtendedPoint.fromHex(bytes);
    if (pt.equals(ed448.ExtendedPoint.ZERO) || pt.isSmallOrder() || !pt.isTorsionFree()) {
      throw new Error("Ed448 public key must be a non-identity prime-order subgroup point");
    }
    const compHex = pt.toHex();
    const P448 = (1n << 448n) - (1n << 224n) - 1n;
    const { x, y } = pt.toAffine();
    const invX2 = modInv(mod(x * x, P448), P448);
    const u = invX2 === null ? 0n : mod(mod(y * y, P448) * invX2, P448);
    const uLe = new Uint8Array(56);
    let tmp = u;
    for (let i = 0; i < 56; i++) {
      uLe[i] = Number(tmp & 0xffn);
      tmp >>= 8n;
    }
    const x448UHex = bytesToHex(uLe);
    return {
      curveId,
      round,
      counter: 0,
      compressedHex: compHex,
      uncompressedHex: null,
      xHex: x448UHex,
      yHex: compHex,
      x25519UHex: x448UHex,
    };
  }

  // ed25519 (strict canonical 32-byte RFC 8032 prime-order subgroup point)
  if (bytes.length !== 32) {
    throw new Error(`Expected 32-byte canonical RFC 8032 Ed25519 public key, got ${bytes.length} bytes`);
  }
  const pt = ed25519.ExtendedPoint.fromHex(bytes);
  if (pt.equals(ed25519.ExtendedPoint.ZERO) || pt.isSmallOrder() || !pt.isTorsionFree()) {
    throw new Error("Ed25519 public key must be a non-identity prime-order subgroup point");
  }
  const compHex = pt.toHex();
  const P25519 = (1n << 255n) - 19n;
  const { y } = pt.toAffine();
  const invDen = modInv(mod(1n - y, P25519), P25519);
  const u = invDen === null ? 0n : mod((1n + y) * invDen, P25519);
  const uLe = new Uint8Array(32);
  let tmp = u;
  for (let i = 0; i < 32; i++) {
    uLe[i] = Number(tmp & 0xffn);
    tmp >>= 8n;
  }
  const x25519UHex = bytesToHex(uLe);
  return {
    curveId,
    round,
    counter: 0,
    compressedHex: compHex,
    uncompressedHex: null,
    xHex: x25519UHex,
    yHex: compHex,
    x25519UHex,
  };
}

function cleanHexBytes(rawHex: string): Uint8Array {
  const cleaned = rawHex
    .trim()
    .replace(/^0x/i, "")
    .replace(/\s+/g, "")
    .toLowerCase();
  if (cleaned.length === 0 || cleaned.length % 2 !== 0 || !/^[0-9a-f]+$/.test(cleaned)) {
    throw new Error("Signature must be valid even-length hexadecimal");
  }
  return hexToBytes(cleaned);
}

const SECP256K1_N =
  0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141n;
const P256_N =
  0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551n;
const P384_N =
  0xffffffffffffffffffffffffffffffffffffffffffffffffc7634d81f4372ddf581a0db248b0a77aecec196accc52973n;
const P521_N =
  0x01fffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffa51868783bf2f966b7fcc0148f709a5d03bb5c9b8899c47aebb6fb71e91386409n;
const ED25519_L =
  0x1000000000000000000000000000000014def9dea2f79cd65812631a5cf5d3edn;
const ED448_L =
  0x3fffffffffffffffffffffffffffffffffffffffffffffffffffffff7cca23e9c44edb49aed63690216cc2728dc58f552378c292ab5844f3n;
const ED448_DOM4_PREFIX = new Uint8Array([
  0x53, 0x69, 0x67, 0x45, 0x64, 0x34, 0x34, 0x38, 0x00, 0x00,
]); // "SigEd448" || 0x00 (PureEd448) || 0x00 (empty context)

const HIGH_S_ERROR =
  "Non-canonical high-s signature rejected (malleability protection requires low-s: s <= floor(n/2))";

/** RFC 6979 §2.3.2 & FIPS 186-4 bits2int: leftmost qlen bits of digest */
function bits2intBigInt(digest: Uint8Array, qlen: number): bigint {
  const blen = digest.length * 8;
  const v = bytesToBigInt(digest);
  return blen > qlen ? v >> BigInt(blen - qlen) : v;
}

function bytesToBigIntLE(bytes: Uint8Array): bigint {
  let v = 0n;
  for (let i = bytes.length - 1; i >= 0; i--) {
    v = (v << 8n) | BigInt(bytes[i]);
  }
  return v;
}

function checkCanonicalEcdsaRS(
  rawSig: Uint8Array,
  coordBytes: number,
  n: bigint
): { ok: true; r: bigint; s: bigint } | { ok: false; error: string } {
  const r = bytesToBigInt(rawSig.slice(0, coordBytes));
  const s = bytesToBigInt(rawSig.slice(coordBytes, coordBytes * 2));
  if (r <= 0n || r >= n) {
    return { ok: false, error: "Signature component r out of range [1, n-1]" };
  }
  if (s <= 0n || s >= n) {
    return { ok: false, error: "Signature component s out of range [1, n-1]" };
  }
  if (s > (n >> 1n)) {
    return { ok: false, error: HIGH_S_ERROR };
  }
  return { ok: true, r, s };
}

type BigPoint = { inf: true } | { inf: false; x: bigint; y: bigint };

function ecAddBig(c: WeierstrassBigIntParams, p1: BigPoint, p2: BigPoint): BigPoint {
  if (p1.inf) return p2;
  if (p2.inf) return p1;
  if (p1.x === p2.x) {
    if (mod(p1.y + p2.y, c.p) === 0n) return { inf: true };
    const inv = modInv(mod(2n * p1.y, c.p), c.p);
    if (inv === null) return { inf: true };
    const lam = mod((3n * p1.x * p1.x + c.a) * inv, c.p);
    const x3 = mod(lam * lam - p1.x - p2.x, c.p);
    const y3 = mod(lam * (p1.x - x3) - p1.y, c.p);
    return { inf: false, x: x3, y: y3 };
  }
  const inv = modInv(mod(p2.x - p1.x, c.p), c.p);
  if (inv === null) return { inf: true };
  const lam = mod((p2.y - p1.y) * inv, c.p);
  const x3 = mod(lam * lam - p1.x - p2.x, c.p);
  const y3 = mod(lam * (p1.x - x3) - p1.y, c.p);
  return { inf: false, x: x3, y: y3 };
}

/** Unreduced scalar multiplication (no mod n) for cofactor clearing [h]P and strict [n]Q == Inf checks. */
function ecMulBigRaw(c: WeierstrassBigIntParams, pt: BigPoint, scalar: bigint): BigPoint {
  let k = scalar;
  let acc: BigPoint = { inf: true };
  let cur = pt;
  while (k > 0n) {
    if ((k & 1n) === 1n) acc = ecAddBig(c, acc, cur);
    cur = ecAddBig(c, cur, cur);
    k >>= 1n;
  }
  return acc;
}

function ecMulBig(c: WeierstrassBigIntParams, pt: BigPoint, scalar: bigint): BigPoint {
  return ecMulBigRaw(c, pt, mod(scalar, c.n));
}

function isOnWeierstrassCurve(c: WeierstrassBigIntParams, x: bigint, y: bigint): boolean {
  if (x < 0n || x >= c.p || y < 0n || y >= c.p) return false;
  const lhs = mod(y * y, c.p);
  const rhs = mod(x * x * x + c.a * x + c.b, c.p);
  return lhs === rhs;
}

function isInWeierstrassSubgroup(c: WeierstrassBigIntParams, x: bigint, y: bigint): boolean {
  if (!isOnWeierstrassCurve(c, x, y)) return false;
  if (c.h === 1n) return true;
  if (c.id === "bls12-381") {
    try {
      const pt = bls12_381.G1.ProjectivePoint.fromAffine({ x, y });
      return !pt.equals(bls12_381.G1.ProjectivePoint.ZERO) && pt.isTorsionFree();
    } catch {
      return false;
    }
  }
  return ecMulBigRaw(c, { inf: false, x, y }, c.n).inf;
}

function verifySmallOr112(
  c: WeierstrassBigIntParams,
  qx: bigint,
  qy: bigint,
  msgBytes: Uint8Array,
  r: bigint,
  s: bigint
): boolean {
  if (!isInWeierstrassSubgroup(c, qx, qy)) return false;
  if (r <= 0n || r >= c.n || s <= 0n || s > (c.n >> 1n)) return false;
  const qlen = c.n.toString(2).length;
  const z = bits2intBigInt(sha256(msgBytes), qlen) % c.n;
  const w = modInv(s, c.n);
  if (w === null) return false;
  const u1 = (z * w) % c.n;
  const u2 = (r * w) % c.n;

  // Fast projective path via @noble/curves for 254b BN254 and 381b BLS12-381 G1 (~6-7ms vs ~80ms affine BigInt)
  if (c.id === "bls12-381") {
    const G = bls12_381.G1.ProjectivePoint.BASE;
    const Q = bls12_381.G1.ProjectivePoint.fromAffine({ x: qx, y: qy });
    const p1 = u1 === 0n ? bls12_381.G1.ProjectivePoint.ZERO : G.multiplyUnsafe(u1);
    const p2 = u2 === 0n ? bls12_381.G1.ProjectivePoint.ZERO : Q.multiplyUnsafe(u2);
    const sum = p1.add(p2);
    if (sum.equals(bls12_381.G1.ProjectivePoint.ZERO)) return false;
    return sum.toAffine().x % c.n === r;
  }
  if (c.id === "bn254") {
    const G = bn254.G1.ProjectivePoint.BASE;
    const Q = bn254.G1.ProjectivePoint.fromAffine({ x: qx, y: qy });
    const p1 = u1 === 0n ? bn254.G1.ProjectivePoint.ZERO : G.multiplyUnsafe(u1);
    const p2 = u2 === 0n ? bn254.G1.ProjectivePoint.ZERO : Q.multiplyUnsafe(u2);
    const sum = p1.add(p2);
    if (sum.equals(bn254.G1.ProjectivePoint.ZERO)) return false;
    return sum.toAffine().x % c.n === r;
  }

  const p1 = ecMulBig(c, { inf: false, x: c.gx, y: c.gy }, u1);
  const p2 = ecMulBig(c, { inf: false, x: qx, y: qy }, u2);
  const sum = ecAddBig(c, p1, p2);
  if (sum.inf) return false;
  return sum.x % c.n === r;
}

/**
 * Authoritative 10-curve non-malleable signature verification against a supplied public key:
 * - ECDSA (all 9 curves): strict canonical fixed-width P1363 r||s, strict low-s (1 <= s <= floor(n/2)),
 *   and FIPS 186-4 / RFC 6979 bits2int hash truncation.
 * - Ed25519: strict RFC 8032 §5.1.7 canonical encoding (S < L, canonical R, cofactorless verification).
 */
export async function verifySignatureWithPublicKey(
  curveId: CurveId,
  round: number,
  pk: DerivedPublicKey,
  handle: string,
  signatureHex: string,
  messageOverride?: string
): Promise<VerificationResult> {
  if (!validateHandle(handle)) {
    throw new Error("Handle must match ^[A-Za-z0-9_]{1,15}$");
  }
  const message = messageOverride ?? canonicalMessage(curveId, round, handle);
  const msgBytes = textEncoder.encode(message);

  let sigBytes: Uint8Array;
  try {
    sigBytes = cleanHexBytes(signatureHex);
  } catch (err) {
    return {
      valid: false,
      curveId,
      round,
      handle,
      message,
      normalizedSignatureHex: signatureHex.trim(),
      publicKey: pk,
      verifiedBy: "bigint-weierstrass",
      error: err instanceof Error ? err.message : "Invalid hex signature",
    };
  }

  const bigParams = getWeierstrassBigIntParams(curveId);
  if (bigParams) {
    const c = bigParams;
    const expected = c.scalarBytes * 2;
    if (sigBytes.length !== expected) {
      return {
        valid: false,
        curveId,
        round,
        handle,
        message,
        normalizedSignatureHex: bytesToHex(sigBytes),
        publicKey: pk,
        verifiedBy: "bigint-weierstrass",
        error: `Expected canonical ${expected}-byte P1363 r||s signature (${expected * 2} hex chars), got ${sigBytes.length} bytes`,
      };
    }
    const rsCheck = checkCanonicalEcdsaRS(sigBytes, c.scalarBytes, c.n);
    if (!rsCheck.ok) {
      return {
        valid: false,
        curveId,
        round,
        handle,
        message,
        normalizedSignatureHex: bytesToHex(sigBytes),
        publicKey: pk,
        verifiedBy: "bigint-weierstrass",
        error: rsCheck.error,
      };
    }
    const qx = bytesToBigInt(hexToBytes(pk.xHex));
    const qy = bytesToBigInt(hexToBytes(pk.yHex!));
    const valid = verifySmallOr112(c, qx, qy, msgBytes, rsCheck.r, rsCheck.s);
    return {
      valid,
      curveId,
      round,
      handle,
      message,
      normalizedSignatureHex: bytesToHex(sigBytes),
      publicKey: pk,
      verifiedBy: "bigint-weierstrass",
      error: valid ? undefined : `${curveId} ECDSA-SHA256 verification failed`,
    };
  }

  if (curveId === "secp256k1") {
    if (sigBytes.length !== 64) {
      return {
        valid: false,
        curveId,
        round,
        handle,
        message,
        normalizedSignatureHex: bytesToHex(sigBytes),
        publicKey: pk,
        verifiedBy: "noble-secp256k1",
        error: `Expected canonical 64-byte P1363 r||s secp256k1 signature (DER disallowed for malleability resistance), got ${sigBytes.length} bytes`,
      };
    }
    const rsCheck = checkCanonicalEcdsaRS(sigBytes, 32, SECP256K1_N);
    if (!rsCheck.ok) {
      return {
        valid: false,
        curveId,
        round,
        handle,
        message,
        normalizedSignatureHex: bytesToHex(sigBytes),
        publicKey: pk,
        verifiedBy: "noble-secp256k1",
        error: rsCheck.error,
      };
    }
    const msgHash = sha256(msgBytes);
    const valid = secp256k1.verify(sigBytes, msgHash, hexToBytes(pk.compressedHex), {
      lowS: true,
    });
    return {
      valid,
      curveId,
      round,
      handle,
      message,
      normalizedSignatureHex: bytesToHex(sigBytes),
      publicKey: pk,
      verifiedBy: "noble-secp256k1",
      error: valid ? undefined : "secp256k1 ECDSA-SHA256 verification failed",
    };
  }

  if (curveId === "p256" || curveId === "p384" || curveId === "p521") {
    const coordBytes = curveId === "p521" ? 66 : curveId === "p384" ? 48 : 32;
    const namedCurve = curveId === "p521" ? "P-521" : curveId === "p384" ? "P-384" : "P-256";
    const hashName = curveId === "p521" ? "SHA-512" : curveId === "p384" ? "SHA-384" : "SHA-256";
    const curveOrder = curveId === "p521" ? P521_N : curveId === "p384" ? P384_N : P256_N;
    if (sigBytes.length !== coordBytes * 2) {
      return {
        valid: false,
        curveId,
        round,
        handle,
        message,
        normalizedSignatureHex: bytesToHex(sigBytes),
        publicKey: pk,
        verifiedBy: "webcrypto",
        error: `Expected canonical ${coordBytes * 2}-byte P1363 r||s ${namedCurve} signature (DER disallowed for malleability resistance), got ${sigBytes.length} bytes`,
      };
    }
    const rsCheck = checkCanonicalEcdsaRS(sigBytes, coordBytes, curveOrder);
    if (!rsCheck.ok) {
      return {
        valid: false,
        curveId,
        round,
        handle,
        message,
        normalizedSignatureHex: bytesToHex(sigBytes),
        publicKey: pk,
        verifiedBy: "webcrypto",
        error: rsCheck.error,
      };
    }
    try {
      const pubRaw = new Uint8Array(hexToBytes(pk.uncompressedHex!));
      const p1363Buf = new Uint8Array(sigBytes);
      const msgBuf = new Uint8Array(msgBytes);
      const key = await crypto.subtle.importKey(
        "raw",
        pubRaw,
        { name: "ECDSA", namedCurve },
        false,
        ["verify"]
      );
      const valid = await crypto.subtle.verify(
        { name: "ECDSA", hash: hashName },
        key,
        p1363Buf,
        msgBuf
      );
      return {
        valid,
        curveId,
        round,
        handle,
        message,
        normalizedSignatureHex: bytesToHex(sigBytes),
        publicKey: pk,
        verifiedBy: "webcrypto",
        error: valid ? undefined : `${namedCurve} WebCrypto ECDSA verification failed`,
      };
    } catch {
      const valid =
        curveId === "p256"
          ? p256.verify(sigBytes, sha256(msgBytes), hexToBytes(pk.compressedHex), { lowS: true })
          : curveId === "p384"
            ? p384.verify(sigBytes, sha384(msgBytes), hexToBytes(pk.compressedHex), { lowS: true })
            : p521.verify(sigBytes, sha512(msgBytes), hexToBytes(pk.compressedHex), { lowS: true });
      return {
        valid,
        curveId,
        round,
        handle,
        message,
        normalizedSignatureHex: bytesToHex(sigBytes),
        publicKey: pk,
        verifiedBy: "noble-nist",
        error: valid ? undefined : `${namedCurve} ECDSA verification failed`,
      };
    }
  }

  if (curveId === "fourq") {
    // Strict cofactorless SchnorrQ verification over GF(p^2):
    // 64B = R (32B canonical prime-order point) || S (32B LE scalar, 0 <= S < N),
    // h = LE_int(SHA-512(R || A || M)[0..32]) mod N, [S]G + [h]A == R.
    const pubBytes = new Uint8Array(hexToBytes(pk.compressedHex));
    const check = verifySchnorrQStrict(pubBytes, msgBytes, sigBytes);
    return {
      valid: check.valid,
      curveId,
      round,
      handle,
      message,
      normalizedSignatureHex: bytesToHex(sigBytes),
      publicKey: pk,
      verifiedBy: "bigint-fourq",
      error: check.valid ? undefined : check.error,
    };
  }

  if (curveId === "ed448") {
    // PureEd448 strict RFC 8032 §5.2.7 cofactorless verification: [S]B == R + [k]A
    if (sigBytes.length !== 114) {
      return {
        valid: false,
        curveId,
        round,
        handle,
        message,
        normalizedSignatureHex: bytesToHex(sigBytes),
        publicKey: pk,
        verifiedBy: "noble-ed448",
        error: `Expected canonical 114-byte RFC 8032 Ed448 signature, got ${sigBytes.length} bytes`,
      };
    }
    const sScalar = bytesToBigIntLE(sigBytes.slice(57, 114));
    if (sScalar >= ED448_L) {
      return {
        valid: false,
        curveId,
        round,
        handle,
        message,
        normalizedSignatureHex: bytesToHex(sigBytes),
        publicKey: pk,
        verifiedBy: "noble-ed448",
        error: "Non-canonical Ed448 scalar S >= L rejected (RFC 8032 §5.2.7 malleability protection)",
      };
    }
    const pubBytes = new Uint8Array(hexToBytes(pk.compressedHex));
    const rBytes = sigBytes.slice(0, 57);
    let rPoint;
    try {
      rPoint = ed448.ExtendedPoint.fromHex(rBytes);
    } catch {
      return {
        valid: false,
        curveId,
        round,
        handle,
        message,
        normalizedSignatureHex: bytesToHex(sigBytes),
        publicKey: pk,
        verifiedBy: "noble-ed448",
        error: "Non-canonical Ed448 R point encoding rejected (RFC 8032)",
      };
    }
    if (rPoint.isSmallOrder() || !rPoint.isTorsionFree()) {
      return {
        valid: false,
        curveId,
        round,
        handle,
        message,
        normalizedSignatureHex: bytesToHex(sigBytes),
        publicKey: pk,
        verifiedBy: "noble-ed448",
        error: "Non-prime-order Ed448 R point rejected (torsion malleability protection)",
      };
    }
    let aPoint;
    try {
      aPoint = ed448.ExtendedPoint.fromHex(pubBytes);
    } catch {
      return {
        valid: false,
        curveId,
        round,
        handle,
        message,
        normalizedSignatureHex: bytesToHex(sigBytes),
        publicKey: pk,
        verifiedBy: "noble-ed448",
        error: "Invalid Ed448 public key",
      };
    }
    if (aPoint.isSmallOrder() || !aPoint.isTorsionFree()) {
      return {
        valid: false,
        curveId,
        round,
        handle,
        message,
        normalizedSignatureHex: bytesToHex(sigBytes),
        publicKey: pk,
        verifiedBy: "noble-ed448",
        error: "Non-prime-order Ed448 public key rejected",
      };
    }
    const hDigest = shake256(concatBytes(ED448_DOM4_PREFIX, rBytes, pubBytes, msgBytes), {
      dkLen: 114,
    });
    const h = mod(bytesToBigIntLE(hDigest), ED448_L);
    const lhs = ed448.ExtendedPoint.BASE.multiply(sScalar);
    const rhs = h === 0n ? rPoint : rPoint.add(aPoint.multiply(h));
    const strictValid = lhs.equals(rhs);
    return {
      valid: strictValid,
      curveId,
      round,
      handle,
      message,
      normalizedSignatureHex: bytesToHex(sigBytes),
      publicKey: pk,
      verifiedBy: "noble-ed448",
      error: strictValid ? undefined : "Strict cofactorless RFC 8032 Ed448 verification failed",
    };
  }

  // ed25519 (strict RFC 8032 §5.1.7 canonical anti-malleability enforcement)
  if (sigBytes.length !== 64) {
    return {
      valid: false,
      curveId,
      round,
      handle,
      message,
      normalizedSignatureHex: bytesToHex(sigBytes),
      publicKey: pk,
      verifiedBy: "webcrypto",
      error: `Expected canonical 64-byte RFC 8032 Ed25519 signature, got ${sigBytes.length} bytes`,
    };
  }
  const sScalar = bytesToBigIntLE(sigBytes.slice(32, 64));
  if (sScalar >= ED25519_L) {
    return {
      valid: false,
      curveId,
      round,
      handle,
      message,
      normalizedSignatureHex: bytesToHex(sigBytes),
      publicKey: pk,
      verifiedBy: "noble-ed25519",
      error: "Non-canonical Ed25519 scalar S >= L rejected (RFC 8032 §5.1.7 malleability protection)",
    };
  }
  const pubBytes = new Uint8Array(hexToBytes(pk.compressedHex));
  const rBytes = sigBytes.slice(0, 32);
  // Strict canonical R decoding + full torsion-free enforcement (rejects small-order AND mixed-order R + T)
  let rPoint;
  try {
    rPoint = ed25519.ExtendedPoint.fromHex(rBytes);
  } catch {
    return {
      valid: false,
      curveId,
      round,
      handle,
      message,
      normalizedSignatureHex: bytesToHex(sigBytes),
      publicKey: pk,
      verifiedBy: "noble-ed25519",
      error: "Non-canonical Ed25519 R point encoding rejected (RFC 8032)",
    };
  }
  if (rPoint.isSmallOrder() || !rPoint.isTorsionFree()) {
    return {
      valid: false,
      curveId,
      round,
      handle,
      message,
      normalizedSignatureHex: bytesToHex(sigBytes),
      publicKey: pk,
      verifiedBy: "noble-ed25519",
      error: "Non-prime-order Ed25519 R point rejected (torsion malleability protection)",
    };
  }

  // Prefer native BoringSSL WebCrypto Ed25519 first (fast & strict RFC 8032 cofactorless)
  try {
    const key = await crypto.subtle.importKey("raw", pubBytes, { name: "Ed25519" }, false, [
      "verify",
    ]);
    const wcValid = await crypto.subtle.verify(
      "Ed25519",
      key,
      new Uint8Array(sigBytes),
      new Uint8Array(msgBytes)
    );
    return {
      valid: wcValid,
      curveId,
      round,
      handle,
      message,
      normalizedSignatureHex: bytesToHex(sigBytes),
      publicKey: pk,
      verifiedBy: "webcrypto",
      error: wcValid ? undefined : "Strict RFC 8032 Ed25519 verification failed",
    };
  } catch {
    // Fallback: direct cofactorless RFC 8032 equation [S]B == R + [k]A (no cofactor multiplication)
    let aPoint;
    try {
      aPoint = ed25519.ExtendedPoint.fromHex(pubBytes);
    } catch {
      return {
        valid: false,
        curveId,
        round,
        handle,
        message,
        normalizedSignatureHex: bytesToHex(sigBytes),
        publicKey: pk,
        verifiedBy: "noble-ed25519",
        error: "Invalid Ed25519 public key",
      };
    }
    if (aPoint.isSmallOrder() || !aPoint.isTorsionFree()) {
      return {
        valid: false,
        curveId,
        round,
        handle,
        message,
        normalizedSignatureHex: bytesToHex(sigBytes),
        publicKey: pk,
        verifiedBy: "noble-ed25519",
        error: "Non-prime-order Ed25519 public key rejected",
      };
    }
    const h = mod(bytesToBigIntLE(sha512(concatBytes(rBytes, pubBytes, msgBytes))), ED25519_L);
    const lhs = ed25519.ExtendedPoint.BASE.multiply(sScalar);
    const rhs = h === 0n ? rPoint : rPoint.add(aPoint.multiply(h));
    const strictValid = lhs.equals(rhs);
    return {
      valid: strictValid,
      curveId,
      round,
      handle,
      message,
      normalizedSignatureHex: bytesToHex(sigBytes),
      publicKey: pk,
      verifiedBy: "noble-ed25519",
      error: strictValid ? undefined : "Strict cofactorless RFC 8032 Ed25519 verification failed",
    };
  }
}

/**
 * Authoritative 10-curve challenge verification: derives the daily NUMS public key from
 * the verified drand quicknet randomness, then verifies the non-malleable signature.
 */
export async function verifyChallengeSignature(
  curveId: CurveId,
  round: number,
  randomnessHex: string,
  handle: string,
  signatureHex: string,
  derivePubKeyFn: typeof derivePublicKey = derivePublicKey
): Promise<VerificationResult> {
  const pk = derivePubKeyFn(curveId, round, randomnessHex);
  return verifySignatureWithPublicKey(curveId, round, pk, handle, signatureHex);
}
