import { bls12_381 } from "@noble/curves/bls12-381";
import { ed25519 } from "@noble/curves/ed25519";
import { p256 } from "@noble/curves/p256";
import { p384 } from "@noble/curves/p384";
import { secp256k1 } from "@noble/curves/secp256k1";
import { sha256 } from "@noble/hashes/sha256";
import { sha384, sha512 } from "@noble/hashes/sha512";
import { bytesToHex, hexToBytes } from "@noble/hashes/utils";
import {
  canonicalMessage,
  CurveId,
  DRAND_QUICKNET,
  SMALL_AND_112_PARAMS,
  validateHandle,
  WeierstrassBigIntParams,
} from "./curves";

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
  verifiedBy: "webcrypto" | "noble-secp256k1" | "bigint-weierstrass" | "noble-ed25519";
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

function u32be(n: number): Uint8Array {
  const b = new Uint8Array(4);
  new DataView(b.buffer).setUint32(0, n, false);
  return b;
}

function u64be(n: number | bigint): Uint8Array {
  const b = new Uint8Array(8);
  new DataView(b.buffer).setBigUint64(0, BigInt(n), false);
  return b;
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

/**
 * Verify a drand quicknet (bls-unchained-g1-rfc9380) beacon using BLS12-381 pairing!
 */
export function verifyDrandQuicknetBeacon(
  round: number,
  randomnessHex: string,
  signatureHex: string
): boolean {
  try {
    const sigBytes = hexToBytes(signatureHex.trim().toLowerCase());
    const randHex = randomnessHex.trim().toLowerCase();
    const expectedRand = bytesToHex(sha256(sigBytes));
    if (expectedRand !== randHex) {
      return false;
    }
    const msg = sha256(u64be(round));
    const pkBytes = hexToBytes(DRAND_QUICKNET.publicKeyHex);
    return bls12_381.verifyShortSignature(sigBytes, msg, pkBytes);
  } catch {
    return false;
  }
}

function sha512Candidate(
  curveId: CurveId,
  round: number,
  randomnessBytes: Uint8Array,
  counter: number
): Uint8Array {
  const preimage = concatBytes(
    textEncoder.encode(`ecdlp.live:v1:keygen:${curveId}:${round}:`),
    randomnessBytes,
    textEncoder.encode(":"),
    u32be(counter)
  );
  return sha512(preimage);
}

/**
 * Deterministic Nothing-Up-My-Sleeve (NUMS) public key derivation — byte-identical to Rust ecdlp-core!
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

  if (
    curveId === "ecdlp-36" ||
    curveId === "ecdlp-52" ||
    curveId === "ecdlp-64" ||
    curveId === "secp112r1" ||
    curveId === "p160" ||
    curveId === "p192"
  ) {
    const c = SMALL_AND_112_PARAMS[curveId];
    const mask = (1n << BigInt(c.bits)) - 1n;
    const sqrtExp = (c.p + 1n) >> 2n;
    for (let counter = 0; counter < 10_000; counter++) {
      const digest = sha512Candidate(curveId, round, randBytes, counter);
      const x = bytesToBigInt(digest.slice(0, c.coordBytes)) & mask;
      if (x >= c.p) continue;
      const rhs = mod(x * x * x + c.a * x + c.b, c.p);
      let y = modPow(rhs, sqrtExp, c.p);
      if ((y * y) % c.p !== rhs || y === 0n) continue;
      if ((y & 1n) === 1n) y = c.p - y;
      if (x === c.gx && y === c.gy) continue;
      const xb = bigIntToBytes(x, c.coordBytes);
      const yb = bigIntToBytes(y, c.coordBytes);
      const comp = concatBytes(new Uint8Array([0x02]), xb);
      const uncomp = concatBytes(new Uint8Array([0x04]), xb, yb);
      return {
        curveId,
        round,
        counter,
        compressedHex: bytesToHex(comp),
        uncompressedHex: bytesToHex(uncomp),
        xHex: bytesToHex(xb),
        yHex: bytesToHex(yb),
        x25519UHex: null,
      };
    }
    throw new Error(`Failed to derive public key for ${curveId}`);
  }

  if (curveId === "secp256k1") {
    const genHex = secp256k1.ProjectivePoint.BASE.toHex(true);
    for (let counter = 0; counter < 10_000; counter++) {
      const digest = sha512Candidate(curveId, round, randBytes, counter);
      const comp = concatBytes(new Uint8Array([0x02]), digest.slice(0, 32));
      try {
        const pt = secp256k1.ProjectivePoint.fromHex(comp);
        const compHex = pt.toHex(true);
        if (compHex === genHex) continue;
        const uncompHex = pt.toHex(false);
        return {
          curveId,
          round,
          counter,
          compressedHex: compHex,
          uncompressedHex: uncompHex,
          xHex: uncompHex.slice(2, 66),
          yHex: uncompHex.slice(66, 130),
          x25519UHex: null,
        };
      } catch {
        continue;
      }
    }
    throw new Error("Failed to derive secp256k1 public key");
  }

  if (curveId === "p256") {
    const genHex = p256.ProjectivePoint.BASE.toHex(true);
    for (let counter = 0; counter < 10_000; counter++) {
      const digest = sha512Candidate(curveId, round, randBytes, counter);
      const comp = concatBytes(new Uint8Array([0x02]), digest.slice(0, 32));
      try {
        const pt = p256.ProjectivePoint.fromHex(comp);
        const compHex = pt.toHex(true);
        if (compHex === genHex) continue;
        const uncompHex = pt.toHex(false);
        return {
          curveId,
          round,
          counter,
          compressedHex: compHex,
          uncompressedHex: uncompHex,
          xHex: uncompHex.slice(2, 66),
          yHex: uncompHex.slice(66, 130),
          x25519UHex: null,
        };
      } catch {
        continue;
      }
    }
    throw new Error("Failed to derive P-256 public key");
  }

  if (curveId === "p384") {
    const genHex = p384.ProjectivePoint.BASE.toHex(true);
    for (let counter = 0; counter < 10_000; counter++) {
      const digest = sha512Candidate(curveId, round, randBytes, counter);
      const comp = concatBytes(new Uint8Array([0x02]), digest.slice(0, 48));
      try {
        const pt = p384.ProjectivePoint.fromHex(comp);
        const compHex = pt.toHex(true);
        if (compHex === genHex) continue;
        const uncompHex = pt.toHex(false);
        return {
          curveId,
          round,
          counter,
          compressedHex: compHex,
          uncompressedHex: uncompHex,
          xHex: uncompHex.slice(2, 98),
          yHex: uncompHex.slice(98, 194),
          x25519UHex: null,
        };
      } catch {
        continue;
      }
    }
    throw new Error("Failed to derive P-384 public key");
  }

  // ed25519 (with birational X25519 Montgomery u-coordinate)
  const P25519 = (1n << 255n) - 19n;
  const baseHex = ed25519.ExtendedPoint.BASE.toHex();
  for (let counter = 0; counter < 10_000; counter++) {
    const digest = sha512Candidate(curveId, round, randBytes, counter);
    const yBytes = digest.slice(0, 32);
    yBytes[31] &= 0x7f;
    try {
      const pt = ed25519.ExtendedPoint.fromHex(yBytes);
      const q = pt.multiply(8n);
      if (q.equals(ed25519.ExtendedPoint.ZERO)) continue;
      const compHex = q.toHex();
      if (compHex === baseHex) continue;
      const { y } = q.toAffine();
      // Birational map to Montgomery X25519 u = (1 + y) / (1 - y) mod (2^255 - 19), LE 32 bytes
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
        counter,
        compressedHex: compHex,
        uncompressedHex: null,
        xHex: x25519UHex,
        yHex: compHex,
        x25519UHex,
      };
    } catch {
      continue;
    }
  }
  throw new Error("Failed to derive Ed25519 public key");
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
const ED25519_L =
  0x1000000000000000000000000000000014def9dea2f79cd65812631a5cf5d3edn;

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

function ecMulBig(c: WeierstrassBigIntParams, pt: BigPoint, scalar: bigint): BigPoint {
  let k = mod(scalar, c.n);
  let acc: BigPoint = { inf: true };
  let cur = pt;
  while (k > 0n) {
    if ((k & 1n) === 1n) acc = ecAddBig(c, acc, cur);
    cur = ecAddBig(c, cur, cur);
    k >>= 1n;
  }
  return acc;
}

function verifySmallOr112(
  c: WeierstrassBigIntParams,
  qx: bigint,
  qy: bigint,
  msgBytes: Uint8Array,
  r: bigint,
  s: bigint
): boolean {
  if (r <= 0n || r >= c.n || s <= 0n || s > (c.n >> 1n)) return false;
  const qlen = c.n.toString(2).length;
  const z = bits2intBigInt(sha256(msgBytes), qlen) % c.n;
  const w = modInv(s, c.n);
  if (w === null) return false;
  const u1 = (z * w) % c.n;
  const u2 = (r * w) % c.n;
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
  signatureHex: string
): Promise<VerificationResult> {
  if (!validateHandle(handle)) {
    throw new Error("Handle must match ^[A-Za-z0-9_]{1,15}$ (Twitter/X handle rules)");
  }
  const message = canonicalMessage(curveId, round, handle);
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

  if (
    curveId === "ecdlp-36" ||
    curveId === "ecdlp-52" ||
    curveId === "ecdlp-64" ||
    curveId === "secp112r1" ||
    curveId === "p160" ||
    curveId === "p192"
  ) {
    const c = SMALL_AND_112_PARAMS[curveId];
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

  if (curveId === "p256" || curveId === "p384") {
    const coordBytes = curveId === "p256" ? 32 : 48;
    const namedCurve = curveId === "p256" ? "P-256" : "P-384";
    const hashName = curveId === "p256" ? "SHA-256" : "SHA-384";
    const curveOrder = curveId === "p256" ? P256_N : P384_N;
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
          : p384.verify(sigBytes, sha384(msgBytes), hexToBytes(pk.compressedHex), { lowS: true });
      return {
        valid,
        curveId,
        round,
        handle,
        message,
        normalizedSignatureHex: bytesToHex(sigBytes),
        publicKey: pk,
        verifiedBy: "webcrypto",
        error: valid ? undefined : `${namedCurve} ECDSA verification failed`,
      };
    }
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
  // Strict canonical R decoding & cofactorless RFC 8032 check (zip215: false)
  let rPoint;
  try {
    rPoint = ed25519.ExtendedPoint.fromHex(sigBytes.slice(0, 32));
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
  if (rPoint.multiply(8n).equals(ed25519.ExtendedPoint.ZERO)) {
    return {
      valid: false,
      curveId,
      round,
      handle,
      message,
      normalizedSignatureHex: bytesToHex(sigBytes),
      publicKey: pk,
      verifiedBy: "noble-ed25519",
      error: "Small-order Ed25519 R point rejected (malleability protection)",
    };
  }
  const strictValid = ed25519.verify(sigBytes, msgBytes, pubBytes, { zip215: false });
  if (!strictValid) {
    return {
      valid: false,
      curveId,
      round,
      handle,
      message,
      normalizedSignatureHex: bytesToHex(sigBytes),
      publicKey: pk,
      verifiedBy: "noble-ed25519",
      error: "Strict RFC 8032 Ed25519 verification failed",
    };
  }
  // Cross-verify with WebCrypto when supported by runtime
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
      error: wcValid ? undefined : "Ed25519 WebCrypto verification failed",
    };
  } catch {
    return {
      valid: true,
      curveId,
      round,
      handle,
      message,
      normalizedSignatureHex: bytesToHex(sigBytes),
      publicKey: pk,
      verifiedBy: "noble-ed25519",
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
