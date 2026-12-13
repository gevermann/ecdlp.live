import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { createSqliteTestD1 } from "./testD1";
import { ed25519 } from "@noble/curves/ed25519";
import { ed448 } from "@noble/curves/ed448";
import { p256, p384, p521 } from "@noble/curves/nist";
import { secp256k1 } from "@noble/curves/secp256k1";
import { hmac } from "@noble/hashes/hmac";
import { sha256 } from "@noble/hashes/sha256";
import { shake256 } from "@noble/hashes/sha3";
import { sha384, sha512 } from "@noble/hashes/sha512";
import { bytesToHex, hexToBytes } from "@noble/hashes/utils";
import {
  ALL_CURVES,
  AUXILIARY_CURVES,
  PAIRING_CURVES,
  PAIRING_LADDER_CURVES,
  PRIME_CURVES,
  PRIME_LADDER_CURVES,
  PRODUCTION_CURVE_IDS,
  SMALL_AND_112_PARAMS,
  canonicalMessage,
  isBelowProductionLine,
  requiresOfflineValidation,
  type CurveId,
  type WeierstrassBigIntParams,
} from "./curves";
import {
  FOURQ_G,
  FOURQ_N,
  encodeFourQFieldElem,
  encodeFourQPoint,
  fourQScalarMulRaw,
  signSchnorrQWithScalar,
} from "./fourq";
import {
  bigIntToBytes,
  derivePublicKey,
  verifySignatureWithPublicKey,
  type DerivedPublicKey,
} from "./crypto";
import { createApp } from "./index";
import { resolveRouteMetaTags } from "./ogMeta";
import { HowItWorksPage } from "../../web/src/components/HowItWorksPage";
import { buildPlainTextProtocolSpec } from "../../web/src/lib/protocolSpec";
import { CanaryBreachedBanner } from "../../web/src/components/CanaryBreachedBanner";
import { CanaryMatrix } from "../../web/src/components/CanaryMatrix";
import { formatCompactDurationMs, formatDurationMs, formatExactDurationMs } from "../../web/src/lib/format";
import {
  initSync,
  sign_with_scalar_hex,
} from "../../web/src/wasm/ecdlp_wasm.js";

const wasmBytes = fs.readFileSync(
  path.resolve(__dirname, "../../web/src/wasm/ecdlp_wasm_bg.wasm")
);
initSync({ module: wasmBytes });

const LIVE_BEACON = {
  round: 34541812,
  utcDate: "2026-12-05",
  beaconTimeSec: 1796428800,
  randomnessHex:
    "19eea97251b48b310fa7895c4940c17507d52c0b3a5a03f99a0627fe9a10de1e",
  signatureHex:
    "b46ce4d926e628e81aba6772c633bf011ba6046e4bec609302141b8cd3906764b44ab0e212fa56e900baf021256b2e14",
};

// Known non-trivial test private scalars (ONLY used inside automated verification tests)
const TEST_SCALARS: Record<CurveId, string> = {
  "ecdlp-36": "05a7b3c91d",
  "ecdlp-52": "003b7f2c91a45e",
  "ecdlp-64": "1f3a9b7c4d2e6f01",
  "ecdlp-80": "1a2b3c4d5e6f708192a3",
  "ecdlp-96": "0123456789abcdef01234567",
  "eccp-109": "0d1e2f3a4b5c6d7e8f90a1b2c3d4",
  secp112r1: "4b7d9a1c3e5f708291a3b5c7d9e1",
  curve125: "05123456789abcdef0123456789abcde",
  "eccp-131": "02a1b2c3d4e5f60718293a4b5c6d7e8f90",
  secp144k1: "33445566778899aabbccddeeff0011223344",
  p160: "aa374ffc3ce144e6b073307972cb6d57b2a4e982",
  p192: "1b2c3d4e5f60718293a4b5c6d7e8f901a2b3c4d5e6f70819",
  fourq: "00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff",
  ed25519: "0c1d2e3f4a5b6c7d8e9f0123456789abcdef0123456789abcdef0123456789ab",
  secp256k1: "11223344556677889900aabbccddeeff11223344556677889900aabbccddeeff",
  p256: "223344556677889900aabbccddeeff11223344556677889900aabbccddeeff11",
  brainpoolp256r1: "66778899aabbccddeeff00112233445566778899aabbccddeeff001122334455",
  p384: "3344556677889900aabbccddeeff11223344556677889900aabbccddeeff11223344556677889900aabbccddeeff1122",
  ed448: "0a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f6071",
  p521: "00aabbccddeeff00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff00112233445566778899aa",
  "ss-36": "0713579bdf",
  "ss-52": "06543210fedcab",
  "ss-68": "0123456789abcde1",
  "ss-128": "123456789abcdef0123456789abcdef1",
  "ss-192": "13579bdf2468ace013579bdf2468ace013579bdf2468ace1",
  "ss-224": "1a2b3c4d5e6f70811a2b3c4d5e6f70811a2b3c4d5e6f70811a2b3c41",
  "bn-96": "2468ace013579bdf2468ace1",
  "ss-256": "2468ace013579bdf2468ace013579bdf2468ace013579bdf2468ace013579bd1",
  "mnt4-126": "112233445566778899aabbccddeeff01",
  "mnt6-124": "0123456789abcdef0123456789abcd01",
  "ss-320": "112233445566778899aabbccddeeff00112233445566778899aabbccddeeff001122334455667781",
  "cp3-240": "112233445566778899aabbccddeef1",
  "mnt6-159": "112233445566778899aabbccddeeff0011223341",
  "ss-384": "123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef1",
  "bls12-184": "0123456789abcdef0123456789abcde1",
  "bn-128": "2468ace013579bdf2468ace013579bdf",
  "ss-512": "112233445566778899aabbccddeeff00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff01",
  "mnt4-298": "0112233445566778899aabbccddeeff00112233445566778899aabbccddeeff0011223344551",
  "bls12-256": "0123456789abcdef0123456789abcdef0123456789ab",
  bn254: "102030405060708090a0b0c0d0e0f001102030405060708090a0b0c0d0e0f001",
  "bls12-381": "2030405060708090a0b0c0d0e0f001122030405060708090a0b0c0d0e0f00112",
  "bls24-509": "00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff00112233",
};

const CURVE_ORDERS: Record<Exclude<CurveId, "ed25519" | "ed448" | "fourq">, { n: bigint; scalarBytes: number }> = {
  "ecdlp-36": { n: SMALL_AND_112_PARAMS["ecdlp-36"].n, scalarBytes: 5 },
  "ecdlp-52": { n: SMALL_AND_112_PARAMS["ecdlp-52"].n, scalarBytes: 7 },
  "ecdlp-64": { n: SMALL_AND_112_PARAMS["ecdlp-64"].n, scalarBytes: 8 },
  "ecdlp-80": { n: SMALL_AND_112_PARAMS["ecdlp-80"].n, scalarBytes: 10 },
  "ecdlp-96": { n: SMALL_AND_112_PARAMS["ecdlp-96"].n, scalarBytes: 12 },
  "eccp-109": { n: SMALL_AND_112_PARAMS["eccp-109"].n, scalarBytes: 14 },
  secp112r1: { n: SMALL_AND_112_PARAMS.secp112r1.n, scalarBytes: 14 },
  curve125: { n: SMALL_AND_112_PARAMS.curve125.n, scalarBytes: 16 },
  "eccp-131": { n: SMALL_AND_112_PARAMS["eccp-131"].n, scalarBytes: 17 },
  secp144k1: { n: SMALL_AND_112_PARAMS.secp144k1.n, scalarBytes: 18 },
  p160: { n: SMALL_AND_112_PARAMS.p160.n, scalarBytes: 21 },
  p192: { n: SMALL_AND_112_PARAMS.p192.n, scalarBytes: 24 },
  secp256k1: {
    n: 0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141n,
    scalarBytes: 32,
  },
  p256: {
    n: 0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551n,
    scalarBytes: 32,
  },
  brainpoolp256r1: { n: SMALL_AND_112_PARAMS.brainpoolp256r1.n, scalarBytes: 32 },
  p384: {
    n: 0xffffffffffffffffffffffffffffffffffffffffffffffffc7634d81f4372ddf581a0db248b0a77aecec196accc52973n,
    scalarBytes: 48,
  },
  p521: {
    n: 0x01fffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffa51868783bf2f966b7fcc0148f709a5d03bb5c9b8899c47aebb6fb71e91386409n,
    scalarBytes: 66,
  },
  "ss-36": { n: SMALL_AND_112_PARAMS["ss-36"].n, scalarBytes: 5 },
  "ss-52": { n: SMALL_AND_112_PARAMS["ss-52"].n, scalarBytes: 7 },
  "ss-68": { n: SMALL_AND_112_PARAMS["ss-68"].n, scalarBytes: 8 },
  "ss-128": { n: SMALL_AND_112_PARAMS["ss-128"].n, scalarBytes: 16 },
  "ss-192": { n: SMALL_AND_112_PARAMS["ss-192"].n, scalarBytes: 24 },
  "ss-224": { n: SMALL_AND_112_PARAMS["ss-224"].n, scalarBytes: 28 },
  "bn-96": { n: SMALL_AND_112_PARAMS["bn-96"].n, scalarBytes: 12 },
  "ss-256": { n: SMALL_AND_112_PARAMS["ss-256"].n, scalarBytes: 32 },
  "mnt4-126": { n: SMALL_AND_112_PARAMS["mnt4-126"].n, scalarBytes: 16 },
  "mnt6-124": { n: SMALL_AND_112_PARAMS["mnt6-124"].n, scalarBytes: 16 },
  "ss-320": { n: SMALL_AND_112_PARAMS["ss-320"].n, scalarBytes: 40 },
  "cp3-240": { n: SMALL_AND_112_PARAMS["cp3-240"].n, scalarBytes: 15 },
  "mnt6-159": { n: SMALL_AND_112_PARAMS["mnt6-159"].n, scalarBytes: 20 },
  "ss-384": { n: SMALL_AND_112_PARAMS["ss-384"].n, scalarBytes: 48 },
  "bls12-184": { n: SMALL_AND_112_PARAMS["bls12-184"].n, scalarBytes: 16 },
  "bn-128": { n: SMALL_AND_112_PARAMS["bn-128"].n, scalarBytes: 16 },
  "ss-512": { n: SMALL_AND_112_PARAMS["ss-512"].n, scalarBytes: 64 },
  "mnt4-298": { n: SMALL_AND_112_PARAMS["mnt4-298"].n, scalarBytes: 38 },
  "bls12-256": { n: SMALL_AND_112_PARAMS["bls12-256"].n, scalarBytes: 22 },
  bn254: { n: SMALL_AND_112_PARAMS.bn254.n, scalarBytes: 32 },
  "bls12-381": { n: SMALL_AND_112_PARAMS["bls12-381"].n, scalarBytes: 32 },
  "bls24-509": { n: SMALL_AND_112_PARAMS["bls24-509"].n, scalarBytes: 52 },
};

function mod(a: bigint, m: bigint): bigint {
  const r = a % m;
  return r >= 0n ? r : r + m;
}

function modInv(a: bigint, m: bigint): bigint {
  let t = 0n;
  let newt = 1n;
  let r = m;
  let newr = mod(a, m);
  while (newr !== 0n) {
    const q = r / newr;
    [t, newt] = [newt, t - q * newt];
    [r, newr] = [newr, r - q * newr];
  }
  return t < 0n ? t + m : t;
}

type Pt = { inf: true } | { inf: false; x: bigint; y: bigint };

function ecAdd(c: WeierstrassBigIntParams, p1: Pt, p2: Pt): Pt {
  if (p1.inf) return p2;
  if (p2.inf) return p1;
  if (p1.x === p2.x) {
    if (mod(p1.y + p2.y, c.p) === 0n) return { inf: true };
    const lam = mod((3n * p1.x * p1.x + c.a) * modInv(2n * p1.y, c.p), c.p);
    const x3 = mod(lam * lam - p1.x - p2.x, c.p);
    const y3 = mod(lam * (p1.x - x3) - p1.y, c.p);
    return { inf: false, x: x3, y: y3 };
  }
  const lam = mod((p2.y - p1.y) * modInv(p2.x - p1.x, c.p), c.p);
  const x3 = mod(lam * lam - p1.x - p2.x, c.p);
  const y3 = mod(lam * (p1.x - x3) - p1.y, c.p);
  return { inf: false, x: x3, y: y3 };
}

function ecMul(c: WeierstrassBigIntParams, k: bigint): { x: bigint; y: bigint } {
  let rem = mod(k, c.n);
  let acc: Pt = { inf: true };
  let cur: Pt = { inf: false, x: c.gx, y: c.gy };
  while (rem > 0n) {
    if ((rem & 1n) === 1n) acc = ecAdd(c, acc, cur);
    cur = ecAdd(c, cur, cur);
    rem >>= 1n;
  }
  if (acc.inf) throw new Error("point at infinity");
  return { x: acc.x, y: acc.y };
}

function bytesToBigIntBE(bytes: Uint8Array): bigint {
  let v = 0n;
  for (const b of bytes) v = (v << 8n) | BigInt(b);
  return v;
}

function bytesToBigIntLE(bytes: Uint8Array): bigint {
  let v = 0n;
  for (let i = bytes.length - 1; i >= 0; i--) v = (v << 8n) | BigInt(bytes[i]);
  return v;
}

function bigIntToBytesLE(v: bigint, len: number): Uint8Array {
  const out = new Uint8Array(len);
  let rem = v;
  for (let i = 0; i < len; i++) {
    out[i] = Number(rem & 0xffn);
    rem >>= 8n;
  }
  return out;
}

function bitLength(n: bigint): number {
  return n.toString(2).length;
}

function bits2int(bytes: Uint8Array, qlen: number): bigint {
  const blen = bytes.length * 8;
  const v = bytesToBigIntBE(bytes);
  return blen > qlen ? v >> BigInt(blen - qlen) : v;
}

/** Sign canonical message across all 18 curves: WASM for 36/52/64-bit, pure-TS RFC 6979/8032 for >64-bit. */
function signTestScalar(
  curveId: CurveId,
  round: number,
  handle: string,
  scalarHex: string
): string {
  if (
    curveId === "ecdlp-36" ||
    curveId === "ecdlp-52" ||
    curveId === "ecdlp-64" ||
    curveId === "ss-36" ||
    curveId === "ss-52"
  ) {
    return sign_with_scalar_hex(curveId, BigInt(round), handle, scalarHex);
  }
  const msgBytes = new TextEncoder().encode(canonicalMessage(curveId, round, handle));
  const skBytes = hexToBytes(scalarHex);

  if (curveId === "secp256k1") {
    return secp256k1.sign(sha256(msgBytes), skBytes, { lowS: true }).toCompactHex();
  }
  if (curveId === "p256") {
    return p256.sign(sha256(msgBytes), skBytes, { lowS: true }).toCompactHex();
  }
  if (curveId === "p384") {
    return p384.sign(sha384(msgBytes), skBytes, { lowS: true }).toCompactHex();
  }
  if (curveId === "p521") {
    return p521.sign(sha512(msgBytes), skBytes, { lowS: true }).toCompactHex();
  }
  if (curveId === "fourq") {
    const a = mod(BigInt("0x" + scalarHex), FOURQ_N);
    return bytesToHex(signSchnorrQWithScalar(a, msgBytes).signatureBytes);
  }
  if (curveId === "ed25519") {
    const L = 0x1000000000000000000000000000000014def9dea2f79cd65812631a5cf5d3edn;
    const a = mod(BigInt("0x" + scalarHex), L);
    const aBytes = ed25519.ExtendedPoint.BASE.multiply(a).toRawBytes();
    const prefix = sha512(
      new Uint8Array([...new TextEncoder().encode("ecdlp-test-ed25519:"), ...bigIntToBytesLE(a, 32)])
    ).slice(32, 64);
    const r = mod(bytesToBigIntLE(sha512(new Uint8Array([...prefix, ...msgBytes]))), L);
    const rBytes = ed25519.ExtendedPoint.BASE.multiply(r).toRawBytes();
    const k = mod(
      bytesToBigIntLE(sha512(new Uint8Array([...rBytes, ...aBytes, ...msgBytes]))),
      L
    );
    const s = mod(r + k * a, L);
    return bytesToHex(new Uint8Array([...rBytes, ...bigIntToBytesLE(s, 32)]));
  }
  if (curveId === "ed448") {
    const L =
      0x3fffffffffffffffffffffffffffffffffffffffffffffffffffffff7cca23e9c44edb49aed63690216cc2728dc58f552378c292ab5844f3n;
    const dom4 = new Uint8Array([0x53, 0x69, 0x67, 0x45, 0x64, 0x34, 0x34, 0x38, 0x00, 0x00]);
    const a = mod(BigInt("0x" + scalarHex), L);
    const aBytes = ed448.ExtendedPoint.BASE.multiply(a).toRawBytes();
    const prefix = shake256(
      new Uint8Array([...new TextEncoder().encode("ecdlp-test-ed448:"), ...bigIntToBytesLE(a, 57)]),
      { dkLen: 57 }
    );
    const r = mod(
      bytesToBigIntLE(
        shake256(new Uint8Array([...dom4, ...prefix, ...msgBytes]), { dkLen: 114 })
      ),
      L
    );
    const rBytes = ed448.ExtendedPoint.BASE.multiply(r).toRawBytes();
    const k = mod(
      bytesToBigIntLE(
        shake256(new Uint8Array([...dom4, ...rBytes, ...aBytes, ...msgBytes]), { dkLen: 114 })
      ),
      L
    );
    const s = mod(r + k * a, L);
    return bytesToHex(new Uint8Array([...rBytes, ...bigIntToBytesLE(s, 57)]));
  }

  // BigInt Weierstrass curves: deterministic RFC 6979 low-s ECDSA (SHA-512 for BLS24-509, SHA-256 otherwise)
  const c = SMALL_AND_112_PARAMS[curveId];
  const qlen = bitLength(c.n);
  const rlen = Math.ceil(qlen / 8);
  const useSha512 = curveId === "bls24-509" || curveId === "ss-512";
  const hashFn = useSha512 ? sha512 : sha256;
  const hLen = useSha512 ? 64 : 32;
  const h1 = hashFn(msgBytes);
  const z = mod(bits2int(h1, qlen), c.n);
  const d = BigInt("0x" + scalarHex);
  const xOct = bigIntToBytes(d, rlen);
  const hOct = bigIntToBytes(z, rlen);
  let v: Uint8Array = new Uint8Array(hLen).fill(0x01);
  let kKey: Uint8Array = new Uint8Array(hLen).fill(0x00);
  kKey = hmac(hashFn, kKey, new Uint8Array([...v, 0x00, ...xOct, ...hOct]));
  v = hmac(hashFn, kKey, v);
  kKey = hmac(hashFn, kKey, new Uint8Array([...v, 0x01, ...xOct, ...hOct]));
  v = hmac(hashFn, kKey, v);

  for (let attempt = 0; attempt < 128; attempt++) {
    if (attempt > 0) {
      kKey = hmac(hashFn, kKey, new Uint8Array([...v, 0x00]));
      v = hmac(hashFn, kKey, v);
    }
    const t: number[] = [];
    while (t.length < rlen) {
      v = hmac(hashFn, kKey, v);
      t.push(...v);
    }
    const k = bits2int(new Uint8Array(t), qlen);
    if (k === 0n || k >= c.n) continue;
    const r = mod(ecMul(c, k).x, c.n);
    if (r === 0n) continue;
    let s = mod(modInv(k, c.n) * (z + r * d), c.n);
    if (s === 0n) continue;
    if (s > c.n >> 1n) s = c.n - s;
    const scalarBytes = c.scalarBytes ?? c.coordBytes;
    return bytesToHex(bigIntToBytes(r, scalarBytes)) + bytesToHex(bigIntToBytes(s, scalarBytes));
  }
  throw new Error(`failed to sign test scalar for ${curveId}`);
}

/** Derive public key Q = [d]G for a known test scalar d on any of the 18 curves. */
function testPublicKeyForScalar(
  curveId: CurveId,
  round: number,
  scalarHex: string
): DerivedPublicKey {
  if (curveId in SMALL_AND_112_PARAMS) {
    const c = SMALL_AND_112_PARAMS[curveId as keyof typeof SMALL_AND_112_PARAMS];
    const { x, y } = ecMul(c, BigInt("0x" + scalarHex));
    const xb = bigIntToBytes(x, c.coordBytes);
    const yb = bigIntToBytes(y, c.coordBytes);
    const prefix = (y & 1n) === 0n ? "02" : "03";
    return {
      curveId,
      round,
      counter: 0,
      compressedHex: prefix + bytesToHex(xb),
      uncompressedHex: "04" + bytesToHex(xb) + bytesToHex(yb),
      xHex: bytesToHex(xb),
      yHex: bytesToHex(yb),
      x25519UHex: null,
    };
  }

  if (curveId === "secp256k1") {
    const pt = secp256k1.ProjectivePoint.BASE.multiply(BigInt("0x" + scalarHex));
    const uncomp = pt.toHex(false);
    return {
      curveId,
      round,
      counter: 0,
      compressedHex: pt.toHex(true),
      uncompressedHex: uncomp,
      xHex: uncomp.slice(2, 66),
      yHex: uncomp.slice(66, 130),
      x25519UHex: null,
    };
  }

  if (curveId === "p256") {
    const pt = p256.ProjectivePoint.BASE.multiply(BigInt("0x" + scalarHex));
    const uncomp = pt.toHex(false);
    return {
      curveId,
      round,
      counter: 0,
      compressedHex: pt.toHex(true),
      uncompressedHex: uncomp,
      xHex: uncomp.slice(2, 66),
      yHex: uncomp.slice(66, 130),
      x25519UHex: null,
    };
  }

  if (curveId === "p384") {
    const pt = p384.ProjectivePoint.BASE.multiply(BigInt("0x" + scalarHex));
    const uncomp = pt.toHex(false);
    return {
      curveId,
      round,
      counter: 0,
      compressedHex: pt.toHex(true),
      uncompressedHex: uncomp,
      xHex: uncomp.slice(2, 98),
      yHex: uncomp.slice(98, 194),
      x25519UHex: null,
    };
  }

  if (curveId === "p521") {
    const pt = p521.ProjectivePoint.BASE.multiply(BigInt("0x" + scalarHex));
    const uncomp = pt.toHex(false);
    return {
      curveId,
      round,
      counter: 0,
      compressedHex: pt.toHex(true),
      uncompressedHex: uncomp,
      xHex: uncomp.slice(2, 134),
      yHex: uncomp.slice(134, 266),
      x25519UHex: null,
    };
  }

  if (curveId === "fourq") {
    const a = mod(BigInt("0x" + scalarHex), FOURQ_N);
    const pt = fourQScalarMulRaw(FOURQ_G, a);
    const compHex = bytesToHex(encodeFourQPoint(pt));
    return {
      curveId,
      round,
      counter: 0,
      compressedHex: compHex,
      uncompressedHex: null,
      xHex: bytesToHex(encodeFourQFieldElem(pt.x)),
      yHex: bytesToHex(encodeFourQFieldElem(pt.y)),
      x25519UHex: null,
    };
  }

  if (curveId === "ed448") {
    const L =
      0x3fffffffffffffffffffffffffffffffffffffffffffffffffffffff7cca23e9c44edb49aed63690216cc2728dc58f552378c292ab5844f3n;
    const a = BigInt("0x" + scalarHex) % L;
    const pt = ed448.ExtendedPoint.BASE.multiply(a);
    const compHex = pt.toHex();
    return {
      curveId,
      round,
      counter: 0,
      compressedHex: compHex,
      uncompressedHex: null,
      xHex: compHex,
      yHex: compHex,
      x25519UHex: null,
    };
  }

  // Ed25519: Rust sign_with_scalar interprets raw scalar_hex as big-endian scalar mod L
  const L = 0x1000000000000000000000000000000014def9dea2f79cd65812631a5cf5d3edn;
  const a = BigInt("0x" + scalarHex) % L;
  const pt = ed25519.ExtendedPoint.BASE.multiply(a);
  const compHex = pt.toHex();
  return {
    curveId,
    round,
    counter: 0,
    compressedHex: compHex,
    uncompressedHex: null,
    xHex: compHex,
    yHex: compHex,
    x25519UHex: compHex,
  };
}

/**
 * Real in-memory SQLite database wrapped in the Cloudflare D1 interface,
 * initialized with all production SQL migrations (0001..0006).
 */
function createTestD1(): D1Database {
  const { d1, rawDb } = createSqliteTestD1({ applyAllMigrations: true });

  // Seed the live verified 2026-12-05 drand quicknet beacon
  rawDb
    .prepare(
      `INSERT INTO beacons (round, utc_date, beacon_time_sec, randomness_hex, signature_hex, verified_at_ms)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
    .run(
      LIVE_BEACON.round,
      LIVE_BEACON.utcDate,
      LIVE_BEACON.beaconTimeSec,
      LIVE_BEACON.randomnessHex,
      LIVE_BEACON.signatureHex,
      LIVE_BEACON.beaconTimeSec * 1000
    );

  return d1;
}

describe("Difficulty sorting & Production Use Line invariants", () => {
  it("orders 20 prime-track curves (18 main + 2 aux) and 22 pairing-friendly curves (16 main + 6 aux) strictly by ascending effective security", () => {
    expect(ALL_CURVES).toHaveLength(42);
    expect(PRIME_CURVES.map((c) => c.id)).toEqual([
      "ecdlp-36",
      "ecdlp-52",
      "ecdlp-64",
      "ecdlp-80",
      "ecdlp-96",
      "eccp-109",
      "secp112r1",
      "curve125",
      "eccp-131",
      "secp144k1",
      "p160",
      "p192",
      "fourq",
      "ed25519",
      "secp256k1",
      "p256",
      "brainpoolp256r1",
      "p384",
      "ed448",
      "p521",
    ]);
    expect(PRIME_LADDER_CURVES.map((c) => c.id)).toEqual([
      "ecdlp-36",
      "ecdlp-52",
      "ecdlp-64",
      "ecdlp-80",
      "ecdlp-96",
      "eccp-109",
      "secp112r1",
      "curve125",
      "eccp-131",
      "secp144k1",
      "p160",
      "p192",
      "ed25519",
      "secp256k1",
      "p256",
      "p384",
      "ed448",
      "p521",
    ]);
    expect(PAIRING_CURVES.map((c) => c.id)).toEqual([
      "ss-36",
      "ss-52",
      "ss-68",
      "ss-128",
      "ss-192",
      "ss-224",
      "bn-96",
      "ss-256",
      "mnt4-126",
      "mnt6-124",
      "ss-320",
      "cp3-240",
      "mnt6-159",
      "ss-384",
      "bls12-184",
      "bn-128",
      "ss-512",
      "mnt4-298",
      "bls12-256",
      "bn254",
      "bls12-381",
      "bls24-509",
    ]);
    expect(PAIRING_LADDER_CURVES.map((c) => c.id)).toEqual([
      "ss-36",
      "ss-52",
      "ss-128",
      "ss-192",
      "bn-96",
      "mnt4-126",
      "mnt6-124",
      "cp3-240",
      "mnt6-159",
      "bls12-184",
      "bn-128",
      "mnt4-298",
      "bls12-256",
      "bn254",
      "bls12-381",
      "bls24-509",
    ]);
    expect(AUXILIARY_CURVES.map((c) => c.id)).toEqual([
      "ss-68",
      "ss-224",
      "ss-256",
      "ss-320",
      "ss-384",
      "ss-512",
      "fourq",
      "brainpoolp256r1",
    ]);

    for (let i = 1; i < PRIME_CURVES.length; i++) {
      expect(PRIME_CURVES[i].effectiveSecurityBits).toBeGreaterThanOrEqual(
        PRIME_CURVES[i - 1].effectiveSecurityBits
      );
    }
    for (let i = 1; i < PAIRING_CURVES.length; i++) {
      expect(PAIRING_CURVES[i].effectiveSecurityBits).toBeGreaterThan(
        PAIRING_CURVES[i - 1].effectiveSecurityBits
      );
    }

    const above = ALL_CURVES.filter((c) => !c.belowProductionLine).map((c) => c.id);
    const below = ALL_CURVES.filter((c) => c.belowProductionLine).map((c) => c.id);
    expect(above).toEqual([
      "ecdlp-36",
      "ecdlp-52",
      "ecdlp-64",
      "ecdlp-80",
      "ecdlp-96",
      "eccp-109",
      "secp112r1",
      "curve125",
      "eccp-131",
      "secp144k1",
      "p160",
      "p192",
      "ss-36",
      "ss-52",
      "ss-68",
      "ss-128",
      "ss-192",
      "ss-224",
      "bn-96",
      "ss-256",
      "mnt4-126",
      "mnt6-124",
      "ss-320",
      "cp3-240",
      "mnt6-159",
      "ss-384",
      "bls12-184",
      "bn-128",
      "ss-512",
      "mnt4-298",
      "bls12-256",
    ]);
    expect(below).toEqual([
      "fourq",
      "ed25519",
      "secp256k1",
      "p256",
      "brainpoolp256r1",
      "p384",
      "ed448",
      "p521",
      "bn254",
      "bls12-381",
      "bls24-509",
    ]);
    expect(PRODUCTION_CURVE_IDS).toEqual([
      "fourq",
      "ed25519",
      "secp256k1",
      "p256",
      "brainpoolp256r1",
      "p384",
      "ed448",
      "p521",
      "bn254",
      "bls12-381",
      "bls24-509",
    ]);

    for (const id of above) expect(isBelowProductionLine(id)).toBe(false);
    for (const id of below) expect(isBelowProductionLine(id)).toBe(true);
  });

  it("renders curated CanaryMatrix main ladders (18 Prime / 16 Pairing) with auxiliary curves separated and perched canary intact", () => {
    const mockCurves = ALL_CURVES.map((meta) => ({
      ...meta,
      publicKey: derivePublicKey(meta.id, LIVE_BEACON.round, LIVE_BEACON.randomnessHex),
      dailySolveCount: 0,
      dailyFastestMs: null,
      dailyFirstBlood: null,
      allTimeRecord: null,
    }));

    const primeHtml = renderToStaticMarkup(
      React.createElement(CanaryMatrix, {
        curves: mockCurves,
        track: "prime",
        onOpenCurve: () => {},
      })
    );

    expect(primeHtml).not.toContain("Intact");
    expect(primeHtml).not.toContain('data-curve-id="bn254"');
    // ECCp-109 sits on the Prime main ladder; FourQ and BrainpoolP256r1 are separated below The Vault
    expect(primeHtml).toContain('data-curve-id="eccp-109"');
    expect(primeHtml).not.toContain('data-curve-id="fourq"');
    expect(primeHtml).not.toContain('data-curve-id="brainpoolp256r1"');
    expect(primeHtml).toContain('data-testid="production-use-line"');
    expect(primeHtml).toContain('data-testid="production-line-canary"');
    expect(primeHtml).toContain("Production use line");

    const pos36 = primeHtml.indexOf('data-curve-id="ecdlp-36"');
    const pos112 = primeHtml.indexOf('data-curve-id="secp112r1"');
    const posCurve125 = primeHtml.indexOf('data-curve-id="curve125"');
    const posEccp131 = primeHtml.indexOf('data-curve-id="eccp-131"');
    const pos144k1 = primeHtml.indexOf('data-curve-id="secp144k1"');
    const pos160 = primeHtml.indexOf('data-curve-id="p160"');
    const pos192 = primeHtml.indexOf('data-curve-id="p192"');
    const posLine = primeHtml.indexOf('data-testid="production-use-line"');
    const posEd = primeHtml.indexOf('data-curve-id="ed25519"');
    const pos256 = primeHtml.indexOf('data-curve-id="p256"');
    const pos384 = primeHtml.indexOf('data-curve-id="p384"');
    const posEd448 = primeHtml.indexOf('data-curve-id="ed448"');
    const pos521 = primeHtml.indexOf('data-curve-id="p521"');

    expect(pos36).toBeGreaterThan(-1);
    expect(pos36).toBeLessThan(pos112);
    expect(pos112).toBeLessThan(posCurve125);
    expect(posCurve125).toBeLessThan(posEccp131);
    expect(posEccp131).toBeLessThan(pos144k1);
    expect(pos144k1).toBeLessThan(pos160);
    expect(pos160).toBeLessThan(pos192);
    expect(pos192).toBeLessThan(posLine);
    expect(posLine).toBeLessThan(posEd);
    expect(posEd).toBeLessThan(pos256);
    expect(pos256).toBeLessThan(pos384);
    expect(pos384).toBeLessThan(posEd448);
    expect(posEd448).toBeLessThan(pos521);

    // Pairing main ladder renders 11 curated curves with SS-256, SS-320, and SS-384 separated into Auxiliary
    const pairingHtml = renderToStaticMarkup(
      React.createElement(CanaryMatrix, {
        curves: mockCurves,
        track: "pairing",
        onOpenCurve: () => {},
      })
    );
    expect(pairingHtml).not.toContain('data-curve-id="ecdlp-36"');
    expect(pairingHtml).not.toContain('data-curve-id="ss-256"');
    expect(pairingHtml).not.toContain('data-curve-id="ss-320"');
    expect(pairingHtml).not.toContain('data-curve-id="ss-384"');
    expect(pairingHtml).toContain("drand quicknet");
    expect(pairingHtml).toContain(">73</sup>");
    expect(pairingHtml).toContain('data-meter-layer="precomp"');
    expect(pairingHtml).toContain('data-meter-layer="no-precomp"');
    expect(pairingHtml).not.toContain("anchors ecdlp.live drand");
    expect(pairingHtml).not.toContain("exTNFS limit");
    const posSs36 = pairingHtml.indexOf('data-curve-id="ss-36"');
    const posSs128 = pairingHtml.indexOf('data-curve-id="ss-128"');
    const posSs192 = pairingHtml.indexOf('data-curve-id="ss-192"');
    const posBn96 = pairingHtml.indexOf('data-curve-id="bn-96"');
    const posMnt4 = pairingHtml.indexOf('data-curve-id="mnt4-126"');
    const posMnt6 = pairingHtml.indexOf('data-curve-id="mnt6-159"');
    const posBls12184 = pairingHtml.indexOf('data-curve-id="bls12-184"');
    const posCp3 = pairingHtml.indexOf('data-curve-id="cp3-240"');
    const posBn128 = pairingHtml.indexOf('data-curve-id="bn-128"');
    const posMnt4298 = pairingHtml.indexOf('data-curve-id="mnt4-298"');
    const posBls12256 = pairingHtml.indexOf('data-curve-id="bls12-256"');
    const posPairLine = pairingHtml.indexOf('data-testid="production-use-line"');
    const posBn254 = pairingHtml.indexOf('data-curve-id="bn254"');
    const posBls = pairingHtml.indexOf('data-curve-id="bls12-381"');

    expect(posSs36).toBeGreaterThan(-1);
    expect(posSs36).toBeLessThan(posSs128);
    expect(posSs128).toBeLessThan(posSs192);
    expect(posSs192).toBeLessThan(posBn96);
    expect(posBn96).toBeLessThan(posMnt4);
    expect(posMnt4).toBeLessThan(posMnt6);
    expect(posMnt6).toBeLessThan(posBls12184);
    expect(posBls12184).toBeLessThan(posCp3);
    expect(posCp3).toBeLessThan(posBn128);
    expect(posBn128).toBeLessThan(posMnt4298);
    expect(posMnt4298).toBeLessThan(posBls12256);
    expect(posBls12256).toBeLessThan(posPairLine);
    expect(posPairLine).toBeLessThan(posBn254);
    expect(posBn254).toBeLessThan(posBls);
  });

  it("always shows the all-time best record in CanaryMatrix even when today's daily leader is slower", () => {
    const mockCurves = ALL_CURVES.map((meta) => ({
      ...meta,
      publicKey: derivePublicKey(meta.id, LIVE_BEACON.round, LIVE_BEACON.randomnessHex),
      dailySolveCount: meta.id === "ecdlp-36" ? 1 : 0,
      dailyFastestMs: meta.id === "ecdlp-36" ? 90_000 : null,
      dailyFirstBlood:
        meta.id === "ecdlp-36"
          ? { handle: "today_slower", solveMs: 90_000, computeMs: 12, verifiedAtMs: 1796528000000 }
          : null,
      allTimeRecord:
        meta.id === "ecdlp-36"
          ? {
              id: 1,
              handle: "alltime_goat",
              solveMs: 4_200,
              computeMs: 8,
              round: LIVE_BEACON.round,
              utcDate: "2026-12-05",
            }
          : null,
    }));

    const html = renderToStaticMarkup(
      React.createElement(CanaryMatrix, {
        curves: mockCurves,
        onOpenCurve: () => {},
      })
    );

    expect(html).toContain("Fastest online");
    expect(html).toContain("alltime_goat");
    expect(html).toContain("4.2s");
    expect(html).toContain("Wall-clock since 00:00 UTC: 4.2s");
    expect(html).toContain("Dec 5, 2026");
    expect(html).not.toContain("today_slower");
    expect(html).not.toContain("8ms CPU");
    expect(html).not.toContain("12ms CPU");

    // Verify <1s floor + 0.1s tenths wall-clock duration formatting & boundary rollovers
    expect(formatCompactDurationMs(412)).toBe("<1s");
    expect(formatCompactDurationMs(999.6)).toBe("<1s");
    expect(formatCompactDurationMs(1_242)).toBe("1.2s");
    expect(formatCompactDurationMs(9_960)).toBe("10.0s");
    expect(formatCompactDurationMs(42_400)).toBe("42.4s");
    expect(formatCompactDurationMs(59_960)).toBe("1m");
    expect(formatCompactDurationMs(259_318)).toBe("4m 19s");
    expect(formatCompactDurationMs(4_915_000)).toBe("1h 22m");
    expect(formatCompactDurationMs(86_380_000)).toBe("1d");
    expect(formatCompactDurationMs(187_200_000)).toBe("2d 4h");

    expect(formatDurationMs(412)).toBe("<1s");
    expect(formatDurationMs(999.6)).toBe("<1s");
    expect(formatDurationMs(32_084)).toBe("32.1s");
    expect(formatDurationMs(91_361)).toBe("1m 31.4s");
    expect(formatExactDurationMs(412)).toBe("412ms");
    expect(formatExactDurationMs(4_200)).toBe("4.200s");
  });
});

describe("Real cryptographic verification test vectors across all 34 curves", () => {
  it.each(ALL_CURVES.map((c) => c.id))(
    "accepts canonical RFC 6979/8032/SchnorrQ signature and rejects forged/malleated signatures on %s",
    async (curveId) => {
      const scalarHex = TEST_SCALARS[curveId];
      const pk = testPublicKeyForScalar(curveId, LIVE_BEACON.round, scalarHex);
      const sigHex = signTestScalar(curveId, LIVE_BEACON.round, "verifier_one", scalarHex);

      // 1. Canonical signature verifies cleanly
      const ok = await verifySignatureWithPublicKey(
        curveId,
        LIVE_BEACON.round,
        pk,
        "verifier_one",
        sigHex
      );
      expect(ok.valid).toBe(true);
      expect(ok.error).toBeUndefined();

      // 2. Front-running with different handle is rejected
      const wrongHandle = await verifySignatureWithPublicKey(
        curveId,
        LIVE_BEACON.round,
        pk,
        "front_runner",
        sigHex
      );
      expect(wrongHandle.valid).toBe(false);

      // 3. Anti-malleability: ECDSA high-s (n - s) rejected; Ed25519/Ed448 S >= L rejected; FourQ S >= N rejected
      if (curveId === "ed25519" || curveId === "ed448") {
        const halfBytes = curveId === "ed448" ? 57 : 32;
        const nonCanonicalEd = sigHex.slice(0, halfBytes * 2) + "ff".repeat(halfBytes);
        const badEd = await verifySignatureWithPublicKey(
          curveId,
          LIVE_BEACON.round,
          pk,
          "verifier_one",
          nonCanonicalEd
        );
        expect(badEd.valid).toBe(false);
        expect(badEd.error).toMatch(/S >= L/i);
      } else if (curveId === "fourq") {
        const sOrig = bytesToBigIntLE(hexToBytes(sigHex.slice(64)));
        const nonCanonicalFq = sigHex.slice(0, 64) + bytesToHex(bigIntToBytesLE(sOrig + FOURQ_N, 32));
        const badFq = await verifySignatureWithPublicKey(
          curveId,
          LIVE_BEACON.round,
          pk,
          "verifier_one",
          nonCanonicalFq
        );
        expect(badFq.valid).toBe(false);
        expect(badFq.error).toMatch(/S >= N|malleability/i);
      } else {
        const { n, scalarBytes } = CURVE_ORDERS[curveId];
        const hexChars = scalarBytes * 2;
        expect(sigHex.length).toBe(hexChars * 2);
        const rHex = sigHex.slice(0, hexChars);
        const sVal = BigInt("0x" + sigHex.slice(hexChars));
        expect(sVal <= (n >> 1n)).toBe(true);
        const highSHex = (n - sVal).toString(16).padStart(hexChars, "0");
        const malleated = await verifySignatureWithPublicKey(
          curveId,
          LIVE_BEACON.round,
          pk,
          "verifier_one",
          rHex + highSHex
        );
        expect(malleated.valid).toBe(false);
        expect(malleated.error).toMatch(/high-s/i);
      }

      // 4. ASN.1 DER rejected on standard 256/384/521-bit ECDSA curves
      if (curveId === "secp256k1" || curveId === "p256" || curveId === "p384" || curveId === "p521") {
        const msgBytes = new TextEncoder().encode(
          canonicalMessage(curveId, LIVE_BEACON.round, "verifier_one")
        );
        const sk = hexToBytes(scalarHex);
        const derHex =
          curveId === "secp256k1"
            ? bytesToHex(secp256k1.sign(sha256(msgBytes), sk).toDERRawBytes())
            : curveId === "p256"
              ? bytesToHex(p256.sign(sha256(msgBytes), sk).toDERRawBytes())
              : curveId === "p384"
                ? bytesToHex(p384.sign(sha384(msgBytes), sk).toDERRawBytes())
                : bytesToHex(p521.sign(sha512(msgBytes), sk).toDERRawBytes());
        const derRes = await verifySignatureWithPublicKey(
          curveId,
          LIVE_BEACON.round,
          pk,
          "verifier_one",
          derHex
        );
        expect(derRes.valid).toBe(false);
        expect(derRes.error).toMatch(/P1363|DER disallowed/i);
      }
    }
  );
});

describe("Production Use Line banner trigger — full Worker + SQLite D1 end-to-end tests", () => {
  const TEST_ADMIN_TOKEN = "banner-test-admin-token-0123456789";

  function createWiredTestHarness() {
    const DB = createTestD1();
    const env = { DB, ADMIN_TOKEN: TEST_ADMIN_TOKEN };
    const app = createApp({
      derivePublicKeyFn: (curveId, round) =>
        testPublicKeyForScalar(curveId, round, TEST_SCALARS[curveId]),
      ignoreCurveStartDate: true,
    });

    const postSubmission = async (
      curveId: CurveId,
      handle: string,
      signatureHex: string
    ) => {
      const req = new Request("https://ecdlp.live/api/submissions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          curve_id: curveId,
          round: LIVE_BEACON.round,
          handle,
          signature_hex: signatureHex,
        }),
      });
      return app.fetch(req, env);
    };

    const approvePending = async (kind: "curve" | "special", pendingId: number) => {
      const req = new Request(`https://ecdlp.live/api/admin/pending/${kind}/${pendingId}/approve`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${TEST_ADMIN_TOKEN}`,
        },
        body: JSON.stringify({ reviewerNote: "Verified offline in test" }),
      });
      return app.fetch(req, env);
    };

    const getJson = async <T>(urlPath: string): Promise<{ status: number; body: T }> => {
      const resp = await app.fetch(new Request(`https://ecdlp.live${urlPath}`), env);
      return { status: resp.status, body: (await resp.json()) as T };
    };

    return { app, DB, env, postSubmission, approvePending, getJson };
  }

  it("keeps banner OFF when validated signatures are submitted for ALL 31 curves above the production line", async () => {
    const { postSubmission, approvePending, getJson } = createWiredTestHarness();
    const aboveLineCurves: CurveId[] = ALL_CURVES.filter((c) => !c.belowProductionLine).map(
      (c) => c.id
    );
    expect(aboveLineCurves).toHaveLength(31);

    for (const curveId of aboveLineCurves) {
      const sig = signTestScalar(curveId, LIVE_BEACON.round, "speed_runner", TEST_SCALARS[curveId]);
      const resp = await postSubmission(curveId, "speed_runner", sig);
      let proofId: number;
      if (requiresOfflineValidation(curveId)) {
        expect(resp.status).toBe(202);
        const queued = (await resp.json()) as {
          ok: true;
          status: "pending_validation";
          receipt: { id: number };
        };
        expect(queued.status).toBe("pending_validation");
        const appResp = await approvePending("curve", queued.receipt.id);
        expect(appResp.status).toBe(200);
        const approved = (await appResp.json()) as { ok: true; acceptedSubmissionId: number };
        proofId = approved.acceptedSubmissionId;
      } else {
        expect(resp.status).toBe(201);
        const created = (await resp.json()) as { ok: true; submission: { id: number } };
        proofId = created.submission.id;
      }

      const bundle = await getJson<{ isProductionCanaryBreach: boolean }>(
        `/api/proof/${proofId}/bundle`
      );
      expect(bundle.status).toBe(200);
      expect(bundle.body.isProductionCanaryBreach).toBe(false);
    }

    const overview = await getJson<{
      totalVerifiedBreaks: number;
      breachedCanaries: unknown[];
    }>(`/api/overview?date=${LIVE_BEACON.utcDate}`);
    expect(overview.status).toBe(200);
    expect(overview.body.totalVerifiedBreaks).toBe(31);
    expect(overview.body.breachedCanaries).toEqual([]);

    const history = await getJson<{ breachedCanaries: unknown[] }>(
      `/api/history?end=${LIVE_BEACON.utcDate}&days=1`
    );
    expect(history.body.breachedCanaries).toEqual([]);

    const hof = await getJson<{ breachedCanaries: unknown[] }>("/api/hall-of-fame");
    expect(hof.body.breachedCanaries).toEqual([]);

    // Banner component MUST render nothing when breachedCanaries is empty
    const bannerHtml = renderToStaticMarkup(
      React.createElement(CanaryBreachedBanner, {
        breaches: [],
        onOpenCurve: () => {},
      })
    );
    expect(bannerHtml).toBe("");
  });

  it("keeps banner OFF when invalid or malleated signatures are attempted below the production line", async () => {
    const { postSubmission, getJson } = createWiredTestHarness();

    for (const curveId of PRODUCTION_CURVE_IDS) {
      // 1. Bogus signature
      const bogusBytes =
        curveId === "p521" ? 132 : curveId === "ed448" ? 114 : curveId === "p384" ? 96 : 64;
      const badResp = await postSubmission(curveId, "attacker", "11".repeat(bogusBytes));
      expect(badResp.status).toBe(422);

      // 2. Real signature with wrong handle
      const validSig = signTestScalar(curveId, LIVE_BEACON.round, "real_owner", TEST_SCALARS[curveId]);
      const stolenResp = await postSubmission(curveId, "impostor", validSig);
      expect(stolenResp.status).toBe(422);

      // 3. Malleated high-s / S >= N signature on production curves
      if (curveId === "fourq") {
        const sOrig = bytesToBigIntLE(hexToBytes(validSig.slice(64)));
        const malFq = validSig.slice(0, 64) + bytesToHex(bigIntToBytesLE(sOrig + FOURQ_N, 32));
        const malResp = await postSubmission(curveId, "real_owner", malFq);
        expect(malResp.status).toBe(422);
      } else if (curveId !== "ed25519" && curveId !== "ed448") {
        const { n, scalarBytes } = CURVE_ORDERS[curveId];
        const hexChars = scalarBytes * 2;
        const sVal = BigInt("0x" + validSig.slice(hexChars));
        const highSSig =
          validSig.slice(0, hexChars) + (n - sVal).toString(16).padStart(hexChars, "0");
        const malResp = await postSubmission(curveId, "real_owner", highSSig);
        expect(malResp.status).toBe(422);
      }
    }

    const overview = await getJson<{
      totalVerifiedBreaks: number;
      breachedCanaries: unknown[];
    }>(`/api/overview?date=${LIVE_BEACON.utcDate}`);
    expect(overview.body.totalVerifiedBreaks).toBe(0);
    expect(overview.body.breachedCanaries).toEqual([]);
  });

  it.each(PRODUCTION_CURVE_IDS)(
    "quarantines production curve %s (banner OFF while pending) and raises global banner on operator approval",
    async (curveId) => {
      const { postSubmission, approvePending, getJson } = createWiredTestHarness();

      // Before submission: banner MUST be down
      const before = await getJson<{ breachedCanaries: unknown[] }>(
        `/api/overview?date=${LIVE_BEACON.utcDate}`
      );
      expect(before.body.breachedCanaries).toEqual([]);

      // Submit genuine cryptographically validated signature below the production line -> 202 quarantined
      const sigHex = signTestScalar(curveId, LIVE_BEACON.round, "first_breaker", TEST_SCALARS[curveId]);
      const resp = await postSubmission(curveId, "first_breaker", sigHex);
      expect(resp.status).toBe(202);
      const queued = (await resp.json()) as {
        ok: true;
        status: "pending_validation";
        receipt: { id: number; curveId: CurveId; handle: string; round: number };
      };
      expect(queued.status).toBe("pending_validation");
      expect(queued.receipt.curveId).toBe(curveId);

      // While pending: global banner MUST stay OFF and only anonymous pendingValidationCount is visible
      const whilePending = await getJson<{
        breachedCanaries: unknown[];
        curves: Array<{ id: CurveId; pendingValidationCount?: number }>;
      }>(`/api/overview?date=${LIVE_BEACON.utcDate}`);
      expect(whilePending.body.breachedCanaries).toEqual([]);
      expect(
        whilePending.body.curves.find((c) => c.id === curveId)?.pendingValidationCount
      ).toBe(1);

      // Operator approves after offline verification
      const appResp = await approvePending("curve", queued.receipt.id);
      expect(appResp.status).toBe(200);
      const approved = (await appResp.json()) as { ok: true; acceptedSubmissionId: number };

      // Immediately after approval: EVERY public read endpoint reports the breach
      type BreachAlert = {
        id: number;
        curveId: CurveId;
        displayName: string;
        handle: string;
        round: number;
        utcDate: string;
        solveMs: number;
        verifiedAtMs: number;
      };

      const [overview, curveDetail, history, hof, bundle] = await Promise.all([
        getJson<{ breachedCanaries: BreachAlert[] }>(
          `/api/overview?date=${LIVE_BEACON.utcDate}`
        ),
        getJson<{ breachedCanaries: BreachAlert[] }>(
          `/api/curve/${curveId}?date=${LIVE_BEACON.utcDate}`
        ),
        getJson<{ breachedCanaries: BreachAlert[] }>(
          `/api/history?end=${LIVE_BEACON.utcDate}&days=1`
        ),
        getJson<{ breachedCanaries: BreachAlert[] }>("/api/hall-of-fame"),
        getJson<{ isProductionCanaryBreach: boolean }>(
          `/api/proof/${approved.acceptedSubmissionId}/bundle`
        ),
      ]);

      for (const endpoint of [overview, curveDetail, history, hof]) {
        expect(endpoint.status).toBe(200);
        expect(endpoint.body.breachedCanaries).toHaveLength(1);
        expect(endpoint.body.breachedCanaries[0].curveId).toBe(curveId);
        expect(endpoint.body.breachedCanaries[0].handle).toBe("first_breaker");
        expect(endpoint.body.breachedCanaries[0].round).toBe(LIVE_BEACON.round);
        expect(endpoint.body.breachedCanaries[0].utcDate).toBe(LIVE_BEACON.utcDate);
      }
      expect(bundle.body.isProductionCanaryBreach).toBe(true);

      // Verify the actual React banner component renders the live alert markup
      const bannerHtml = renderToStaticMarkup(
        React.createElement(CanaryBreachedBanner, {
          breaches: overview.body.breachedCanaries,
          onOpenCurve: () => {},
        })
      );
      expect(bannerHtml).toContain('role="alert"');
      expect(bannerHtml).toContain('data-testid="production-breach-banner"');
      expect(bannerHtml).toContain("Production curve breached");
      expect(bannerHtml).toContain(overview.body.breachedCanaries[0].displayName);
      expect(bannerHtml).toContain("first_breaker");
      expect(bannerHtml).toContain(`/api/proof/${approved.acceptedSubmissionId}/bundle`);
    }
  );

  it("preserves the FIRST validated break on a production curve when a second solver submits, and aggregates multiple breached production curves", async () => {
    const { postSubmission, approvePending, getJson } = createWiredTestHarness();

    // 1st break on secp256k1 (quarantined then approved)
    const sig1 = signTestScalar("secp256k1", LIVE_BEACON.round, "first_k1", TEST_SCALARS.secp256k1);
    const r1 = await postSubmission("secp256k1", "first_k1", sig1);
    expect(r1.status).toBe(202);
    const q1 = (await r1.json()) as { receipt: { id: number } };
    expect((await approvePending("curve", q1.receipt.id)).status).toBe(200);

    // 2nd break on secp256k1 (quarantined then approved)
    const sig2 = signTestScalar("secp256k1", LIVE_BEACON.round, "second_k1", TEST_SCALARS.secp256k1);
    const r2 = await postSubmission("secp256k1", "second_k1", sig2);
    expect(r2.status).toBe(202);
    const q2 = (await r2.json()) as { receipt: { id: number } };
    expect((await approvePending("curve", q2.receipt.id)).status).toBe(200);

    type BreachAlert = {
      id: number;
      curveId: CurveId;
      displayName: string;
      handle: string;
      round: number;
      utcDate: string;
      solveMs: number;
      verifiedAtMs: number;
    };

    const afterTwo = await getJson<{ breachedCanaries: BreachAlert[] }>(
      `/api/overview?date=${LIVE_BEACON.utcDate}`
    );
    expect(afterTwo.body.breachedCanaries).toHaveLength(1);
    expect(afterTwo.body.breachedCanaries[0].curveId).toBe("secp256k1");
    expect(afterTwo.body.breachedCanaries[0].handle).toBe("first_k1");

    // Now break a second curve below the line (p256)
    const sigP256 = signTestScalar("p256", LIVE_BEACON.round, "p256_breaker", TEST_SCALARS.p256);
    const r3 = await postSubmission("p256", "p256_breaker", sigP256);
    expect(r3.status).toBe(202);
    const q3 = (await r3.json()) as { receipt: { id: number } };
    expect((await approvePending("curve", q3.receipt.id)).status).toBe(200);

    const afterMulti = await getJson<{ breachedCanaries: BreachAlert[] }>(
      `/api/overview?date=${LIVE_BEACON.utcDate}`
    );
    expect(afterMulti.body.breachedCanaries.map((b) => b.curveId)).toEqual([
      "secp256k1",
      "p256",
    ]);
    expect(afterMulti.body.breachedCanaries.map((b) => b.handle)).toEqual([
      "first_k1",
      "p256_breaker",
    ]);

    const bannerHtml = renderToStaticMarkup(
      React.createElement(CanaryBreachedBanner, {
        breaches: afterMulti.body.breachedCanaries,
        onOpenCurve: () => {},
      })
    );
    expect(bannerHtml).toContain("secp256k1");
    expect(bannerHtml).toContain("+1 other production curve");
  });
});

describe("HowItWorksPage 3-tab archival layout & formal ecdlp.live-v1 protocol spec", () => {
  it("renders Explanation, Protocol (ecdlp.live-v1 formal spec), and API tabs cleanly with zero em-dashes", async () => {
    const renderRoute = (entry: string, initialTab?: "explanation" | "protocol" | "api") =>
      renderToStaticMarkup(
        React.createElement(
          MemoryRouter,
          { initialEntries: [entry] },
          React.createElement(HowItWorksPage, { initialTab })
        )
      );

    // Tab 1: Explanation
    const expHtml = renderRoute("/how-it-works");
    expect(expHtml).not.toContain("—");
    expect(expHtml).toContain("What ecdlp.live measures");
    expect(expHtml).toContain("How a daily drop works");
    expect(expHtml).toContain("The Production Use Line and the canary");
    expect(expHtml).toContain("How high-stakes breaks are handled");
    expect(expHtml).toContain('href="/protocol"');
    expect(expHtml).toContain('href="/protocol#spec-9"');
    expect(expHtml).not.toContain("1. Scope, notation, and identifiers");

    // Tab 2: Protocol (formal ecdlp.live-v1 specification) via /protocol and /spec
    for (const specRoute of ["/protocol", "/spec", "/how-it-works?tab=protocol"]) {
      const protoHtml = renderRoute(specRoute);
      expect(protoHtml).not.toContain("—");
      expect(protoHtml).toContain("ecdlp.live Protocol Specification");
      expect(protoHtml).toContain("ecdlp.live-v1");
      expect(protoHtml).toContain("1. Scope, notation, and identifiers");
      expect(protoHtml).toContain("2. Daily drand beacon schedule and verification");
      expect(protoHtml).toContain("3. Deterministic NUMS public key derivation");
      expect(protoHtml).toContain("4. Canonical signing messages");
      expect(protoHtml).toContain("5. Public key and signature wire encodings");
      expect(protoHtml).toContain("6. Verification, anti-malleability, and nonce-reuse rules");
      expect(protoHtml).toContain("7. Scoring, deduplication, quarantine, and breach alerting");
      expect(protoHtml).toContain("8. Offline verification bundle");
      expect(protoHtml).toContain("BLS_SIG_BLS12381G1_XMD:SHA-256_SSWU_RO_NUL_");
      expect(protoHtml).not.toContain("Quickstart with curl");
    }

    // Tab 3: API
    const apiHtml = renderRoute("/how-it-works?tab=api");
    expect(apiHtml).not.toContain("—");
    expect(apiHtml).toContain("Public REST API");
    expect(apiHtml).toContain("/api/submissions");
    expect(apiHtml).toContain("/api/special/&lt;slug&gt;/submissions");
    expect(apiHtml).toContain("HTTP status codes");
    expect(apiHtml).toContain("4,096 bytes (413)");
    expect(apiHtml).toContain("Quickstart with curl");
    expect(apiHtml).not.toContain("1. Scope, notation, and identifiers");

    // Plain-text Markdown spec helper matches active date curves and has zero em-dashes
    const specDec8 = buildPlainTextProtocolSpec("2026-12-08");
    expect(specDec8).not.toContain("—");
    expect(specDec8).toContain("Active Curves (2026-12-08 UTC): 22");
    expect(specDec8).not.toContain("| bn-96 |");
    const specDec9 = buildPlainTextProtocolSpec("2026-12-09");
    expect(specDec9).not.toContain("—");
    expect(specDec9).toContain("Active Curves (2026-12-09 UTC): 34");
    expect(specDec9).toContain("| bn-96 |");
    expect(specDec9).toContain("| fourq |");

    // SSR metadata routes for /protocol, /spec, and /how-it-works?tab=api
    const protoMeta = await resolveRouteMetaTags(new URL("https://ecdlp.live/protocol"), undefined);
    expect(protoMeta?.title).toBe("ecdlp.live-v1 Protocol Specification | ecdlp.live");
    expect(protoMeta?.canonicalUrl).toBe("https://ecdlp.live/protocol");

    const specMeta = await resolveRouteMetaTags(new URL("https://ecdlp.live/spec"), undefined);
    expect(specMeta?.canonicalUrl).toBe("https://ecdlp.live/protocol");

    const apiMeta = await resolveRouteMetaTags(
      new URL("https://ecdlp.live/how-it-works?tab=api"),
      undefined
    );
    expect(apiMeta?.title).toBe("REST API Reference | ecdlp.live");
    expect(apiMeta?.canonicalUrl).toBe("https://ecdlp.live/how-it-works?tab=api");
  });
});
