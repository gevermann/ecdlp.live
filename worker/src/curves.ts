export type CurveId =
  | "ecdlp-36"
  | "ecdlp-52"
  | "ecdlp-64"
  | "ecdlp-80"
  | "ecdlp-96"
  | "secp112r1"
  | "p160"
  | "p192"
  | "ed25519"
  | "secp256k1"
  | "p256"
  | "p384";

export type CurveTier = "daily" | "stepping" | "canary";

export interface CurveMetadata {
  id: CurveId;
  displayName: string;
  alias: string;
  tier: CurveTier;
  /** True for curves below the Production Use Line; first validated signature raises global alert banner. */
  belowProductionLine: boolean;
  bits: number;
  coordBytes: number;
  sigBytes: number;
  sigScheme: "ECDSA-SHA256" | "ECDSA-SHA384" | "Ed25519";
  expectedRhoOps: string;
  browserSolvable: boolean;
  webcryptoNative: boolean;
  usageNote: string;
}

export interface WeierstrassBigIntParams {
  id: CurveId;
  bits: number;
  coordBytes: number;
  scalarBytes: number;
  p: bigint;
  a: bigint;
  b: bigint;
  n: bigint;
  gx: bigint;
  gy: bigint;
}

/** All 12 curves ordered strictly by ascending ECDLP difficulty (easiest -> hardest). */
export const ALL_CURVES: readonly CurveMetadata[] = [
  {
    id: "ecdlp-36",
    displayName: "ECDLP-36",
    alias: "36-bit NUMS prime",
    tier: "daily",
    belowProductionLine: false,
    bits: 36,
    coordBytes: 5,
    sigBytes: 10,
    sigScheme: "ECDSA-SHA256",
    expectedRhoOps: "2¹⁸ ops",
    browserSolvable: true,
    webcryptoNative: false,
    usageNote: "One-click in-browser WASM Pollard's rho warm-up",
  },
  {
    id: "ecdlp-52",
    displayName: "ECDLP-52",
    alias: "52-bit NUMS prime",
    tier: "daily",
    belowProductionLine: false,
    bits: 52,
    coordBytes: 7,
    sigBytes: 14,
    sigScheme: "ECDSA-SHA256",
    expectedRhoOps: "2²⁶ ops",
    browserSolvable: true,
    webcryptoNative: false,
    usageNote: "Daily CPU sprint — Rust / C++ / Go solver arena",
  },
  {
    id: "ecdlp-64",
    displayName: "ECDLP-64",
    alias: "64-bit NUMS prime",
    tier: "daily",
    belowProductionLine: false,
    bits: 64,
    coordBytes: 8,
    sigBytes: 16,
    sigScheme: "ECDSA-SHA256",
    expectedRhoOps: "2³² ops",
    browserSolvable: false,
    webcryptoNative: false,
    usageNote: "Multi-core CPU / GPU daily sprint",
  },
  {
    id: "ecdlp-80",
    displayName: "ECDLP-80",
    alias: "80-bit NUMS prime",
    tier: "stepping",
    belowProductionLine: false,
    bits: 80,
    coordBytes: 10,
    sigBytes: 20,
    sigScheme: "ECDSA-SHA256",
    expectedRhoOps: "2⁴⁰ ops",
    browserSolvable: false,
    webcryptoNative: false,
    usageNote: "Single-GPU / Metal / FPGA marathon (p = 2⁸⁰ - 65)",
  },
  {
    id: "ecdlp-96",
    displayName: "ECDLP-96",
    alias: "96-bit NUMS prime",
    tier: "stepping",
    belowProductionLine: false,
    bits: 96,
    coordBytes: 12,
    sigBytes: 24,
    sigScheme: "ECDSA-SHA256",
    expectedRhoOps: "2⁴⁸ ops",
    browserSolvable: false,
    webcryptoNative: false,
    usageNote: "Multi-GPU / cluster marathon (p = 2⁹⁶ - 17)",
  },
  {
    id: "secp112r1",
    displayName: "secp112r1",
    alias: "SEC 2 112-bit",
    tier: "stepping",
    belowProductionLine: false,
    bits: 112,
    coordBytes: 14,
    sigBytes: 28,
    sigScheme: "ECDSA-SHA256",
    expectedRhoOps: "2⁵⁶ ops",
    browserSolvable: false,
    webcryptoNative: false,
    usageNote: "Standardized cluster stepping stone (broken 2009 on 200 PS3s)",
  },
  {
    id: "p160",
    displayName: "P-160",
    alias: "secp160r1 / SEC 2 160-bit",
    tier: "stepping",
    belowProductionLine: false,
    bits: 160,
    coordBytes: 20,
    sigBytes: 42,
    sigScheme: "ECDSA-SHA256",
    expectedRhoOps: "2⁸⁰ ops",
    browserSolvable: false,
    webcryptoNative: false,
    usageNote: "Historic SEC 2 160-bit stepping stone (161-bit order n, 42-byte P1363 r||s)",
  },
  {
    id: "p192",
    displayName: "P-192",
    alias: "secp192r1 / NIST P-192",
    tier: "stepping",
    belowProductionLine: false,
    bits: 192,
    coordBytes: 24,
    sigBytes: 48,
    sigScheme: "ECDSA-SHA256",
    expectedRhoOps: "2⁹⁶ ops",
    browserSolvable: false,
    webcryptoNative: false,
    usageNote: "Legacy NIST 192-bit stepping stone (FIPS 186-4 / deprecated from TLS)",
  },
  {
    id: "ed25519",
    displayName: "Ed25519 / X25519",
    alias: "Curve25519 (RFC 8032 / RFC 7748)",
    tier: "canary",
    belowProductionLine: true,
    bits: 255,
    coordBytes: 32,
    sigBytes: 64,
    sigScheme: "Ed25519",
    expectedRhoOps: "2¹²⁶ ops",
    browserSolvable: false,
    webcryptoNative: true,
    usageNote: "SSH, Signal, WireGuard, TLS key exchange (birational X25519)",
  },
  {
    id: "secp256k1",
    displayName: "secp256k1",
    alias: "SEC 2 v2.0",
    tier: "canary",
    belowProductionLine: true,
    bits: 256,
    coordBytes: 32,
    sigBytes: 64,
    sigScheme: "ECDSA-SHA256",
    expectedRhoOps: "2¹²⁸ ops",
    browserSolvable: false,
    webcryptoNative: false,
    usageNote: "Bitcoin, Ethereum",
  },
  {
    id: "p256",
    displayName: "P-256",
    alias: "NIST SP 800-186 / SEC 2 (secp256r1)",
    tier: "canary",
    belowProductionLine: true,
    bits: 256,
    coordBytes: 32,
    sigBytes: 64,
    sigScheme: "ECDSA-SHA256",
    expectedRhoOps: "2¹²⁸ ops",
    browserSolvable: false,
    webcryptoNative: true,
    usageNote: "TLS certificates, WebAuthn, Passkeys",
  },
  {
    id: "p384",
    displayName: "P-384",
    alias: "NIST SP 800-186 / SEC 2 (secp384r1)",
    tier: "canary",
    belowProductionLine: true,
    bits: 384,
    coordBytes: 48,
    sigBytes: 96,
    sigScheme: "ECDSA-SHA384",
    expectedRhoOps: "2¹⁹² ops",
    browserSolvable: false,
    webcryptoNative: true,
    usageNote: "TLS, CNSA 1.0, high-assurance systems",
  },
] as const;

export const DIFFICULTY_ORDER: readonly CurveId[] = ALL_CURVES.map((c) => c.id);

export const PRODUCTION_CURVE_IDS: readonly CurveId[] = ALL_CURVES.filter(
  (c) => c.belowProductionLine
).map((c) => c.id);

/**
 * Curves at or below 64 bits (ECDLP-36, ECDLP-52, ECDLP-64) accumulate high-volume daily solves.
 * The cross-curve Verified Proof Ledger shows only the fastest verified proof per curve for <= 64b
 * (O(1) read from daily_winners / curve_records) and all verified proofs for > 64b curves.
 */
export const LEDGER_FASTEST_ONLY_MAX_BITS = 64;

export const LEDGER_FASTEST_ONLY_CURVE_IDS: readonly CurveId[] = ALL_CURVES.filter(
  (c) => c.bits <= LEDGER_FASTEST_ONLY_MAX_BITS
).map((c) => c.id);

export const LEDGER_ALL_PROOFS_CURVE_IDS: readonly CurveId[] = ALL_CURVES.filter(
  (c) => c.bits > LEDGER_FASTEST_ONLY_MAX_BITS
).map((c) => c.id);

export function isLedgerFastestOnlyCurve(id: CurveId): boolean {
  return getCurveMeta(id).bits <= LEDGER_FASTEST_ONLY_MAX_BITS;
}

export function isBelowProductionLine(id: CurveId): boolean {
  return getCurveMeta(id).belowProductionLine;
}

export type BigIntWeierstrassCurveId =
  | "ecdlp-36"
  | "ecdlp-52"
  | "ecdlp-64"
  | "ecdlp-80"
  | "ecdlp-96"
  | "secp112r1"
  | "p160"
  | "p192";

export const SMALL_AND_112_PARAMS: Record<
  BigIntWeierstrassCurveId,
  WeierstrassBigIntParams
> = {
  "ecdlp-36": {
    id: "ecdlp-36",
    bits: 36,
    coordBytes: 5,
    scalarBytes: 5,
    p: 0xffffffffbn,
    a: 0xffffffff8n,
    b: 0x21n,
    n: 0xffff911cbn,
    gx: 0x2n,
    gy: 0x3f3f2025cn,
  },
  "ecdlp-52": {
    id: "ecdlp-52",
    bits: 52,
    coordBytes: 7,
    scalarBytes: 7,
    p: 0xfffffffffff53n,
    a: 0xfffffffffff50n,
    b: 0x7cn,
    n: 0xffffff93b7551n,
    gx: 0x2n,
    gy: 0xbaa6a51ea47aen,
  },
  "ecdlp-64": {
    id: "ecdlp-64",
    bits: 64,
    coordBytes: 8,
    scalarBytes: 8,
    p: 0xffffffffffffff43n,
    a: 0xffffffffffffff40n,
    b: 0x93n,
    n: 0xfffffffff4110c1dn,
    gx: 0x4n,
    gy: 0xc8ff979844ad4580n,
  },
  "ecdlp-80": {
    id: "ecdlp-80",
    bits: 80,
    coordBytes: 10,
    scalarBytes: 10,
    p: 0xffffffffffffffffffbfn,
    a: 0xffffffffffffffffffbcn,
    b: 0x5n,
    n: 0xfffffffffe820ef79babn,
    gx: 0x7n,
    gy: 0x1112b53010172edf2664n,
  },
  "ecdlp-96": {
    id: "ecdlp-96",
    bits: 96,
    coordBytes: 12,
    scalarBytes: 12,
    p: 0xffffffffffffffffffffffefn,
    a: 0xffffffffffffffffffffffecn,
    b: 0x49n,
    n: 0xffffffffffffc9e15e67db59n,
    gx: 0x2n,
    gy: 0x6eaad194bd901851b2f6cfaan,
  },
  secp112r1: {
    id: "secp112r1",
    bits: 112,
    coordBytes: 14,
    scalarBytes: 14,
    p: 0xdb7c2abf62e35e668076bead208bn,
    a: 0xdb7c2abf62e35e668076bead2088n,
    b: 0x659ef8ba043916eede8911702b22n,
    n: 0xdb7c2abf62e35e7628dfac6561c5n,
    gx: 0x09487239995a5ee76b55f9c2f098n,
    gy: 0xa89ce5af8724c0a23e0e0ff77500n,
  },
  p160: {
    id: "p160",
    bits: 160,
    coordBytes: 20,
    scalarBytes: 21,
    p: 0xffffffffffffffffffffffffffffffff7fffffffn,
    a: 0xffffffffffffffffffffffffffffffff7ffffffcn,
    b: 0x1c97befc54bd7a8b65acf89f81d4d4adc565fa45n,
    n: 0x0100000000000000000001f4c8f927aed3ca752257n,
    gx: 0x4a96b5688ef573284664698968c38bb913cbfc82n,
    gy: 0x23a628553168947d59dcc912042351377ac5fb32n,
  },
  p192: {
    id: "p192",
    bits: 192,
    coordBytes: 24,
    scalarBytes: 24,
    p: 0xfffffffffffffffffffffffffffffffeffffffffffffffffn,
    a: 0xfffffffffffffffffffffffffffffffefffffffffffffffcn,
    b: 0x64210519e59c80e70fa7e9ab72243049feb8deecc146b9b1n,
    n: 0xffffffffffffffffffffffff99def836146bc9b1b4d22831n,
    gx: 0x188da80eb03090f67cbf20eb43a18800f4ff0afd82ff1012n,
    gy: 0x07192b95ffc8da78631011ed6b24cdd573f977a11e794811n,
  },
};

export function getWeierstrassBigIntParams(
  id: CurveId
): WeierstrassBigIntParams | null {
  return (SMALL_AND_112_PARAMS as Partial<Record<CurveId, WeierstrassBigIntParams>>)[id] ?? null;
}

/**
 * Explicit version identifier for the deterministic map from daily drand quicknet seed
 * (round + 32-byte randomness) to per-curve challenge public key Q.
 * Bumping this constant automatically regenerates cached daily_challenges rows.
 */
export const H2C_DERIVATION_VERSION = "rfc9380-v1" as const;

export interface PublicKeyEncodingSpec {
  standard: string;
  shortLabel: string;
  formatFormula: string;
  explanation: string;
  compressedBytes: number;
  uncompressedBytes: number | null;
}

/** Exact public key wire-format standard for every curve (SEC 1 v2.0 §2.3.3 or IETF RFC 8032 §5.1.2). */
export function getPublicKeyEncodingSpec(curveId: CurveId): PublicKeyEncodingSpec {
  if (curveId === "ed25519") {
    return {
      standard: "IETF RFC 8032 §5.1.2",
      shortLabel: "RFC 8032 compressed (32B)",
      formatFormula: "LE(y) with sign(x) in bit 255",
      explanation:
        "Single 32-byte little-endian Edwards y-coordinate with the parity of x packed into the top bit, per RFC 8032 §5.1.2. Also shown below as the birational X25519 Montgomery u-coordinate (RFC 7748 §4.1).",
      compressedBytes: 32,
      uncompressedBytes: null,
    };
  }
  const meta = getCurveMeta(curveId);
  const compBytes = 1 + meta.coordBytes;
  const uncompBytes = 1 + 2 * meta.coordBytes;
  return {
    standard: "SEC 1 v2.0 §2.3.3",
    shortLabel: `SEC 1 v2.0 compressed (${compBytes}B)`,
    formatFormula: `02/03 || X (${meta.coordBytes}B BE)`,
    explanation: `SEC 1 v2.0 §2.3.3 compressed point: 1-byte y-parity prefix (02 = even y, 03 = odd y) followed by the ${meta.coordBytes}-byte big-endian x-coordinate. Uncompressed 04 || X || Y (${uncompBytes}B) is also shown below and accepted by the verifier.`,
    compressedBytes: compBytes,
    uncompressedBytes: uncompBytes,
  };
}

export interface Rfc9380SuiteSpec {
  suiteId: string;
  dst: string;
  hash: "SHA-256" | "SHA-384" | "SHA-512";
  map: "SSWU" | "SSWU + 3-isogeny" | "Elligator 2";
  L: number;
  zSigned: number;
  rfcSection: string;
}

/** Canonical IETF RFC 9380 hash-to-curve suite parameters across all 12 curves (exact Rust <-> TS parity). */
export const RFC9380_SPECS: Record<CurveId, Rfc9380SuiteSpec> = {
  "ecdlp-36": {
    suiteId: "ECDLP36_XMD:SHA-256_SSWU_RO_",
    dst: "ECDLP.LIVE-V1-with-ECDLP36_XMD:SHA-256_SSWU_RO_",
    hash: "SHA-256",
    map: "SSWU",
    L: 21,
    zSigned: -5,
    rfcSection: "RFC 9380 §6.6.2",
  },
  "ecdlp-52": {
    suiteId: "ECDLP52_XMD:SHA-256_SSWU_RO_",
    dst: "ECDLP.LIVE-V1-with-ECDLP52_XMD:SHA-256_SSWU_RO_",
    hash: "SHA-256",
    map: "SSWU",
    L: 23,
    zSigned: -3,
    rfcSection: "RFC 9380 §6.6.2",
  },
  "ecdlp-64": {
    suiteId: "ECDLP64_XMD:SHA-256_SSWU_RO_",
    dst: "ECDLP.LIVE-V1-with-ECDLP64_XMD:SHA-256_SSWU_RO_",
    hash: "SHA-256",
    map: "SSWU",
    L: 24,
    zSigned: 7,
    rfcSection: "RFC 9380 §6.6.2",
  },
  "ecdlp-80": {
    suiteId: "ECDLP80_XMD:SHA-256_SSWU_RO_",
    dst: "ECDLP.LIVE-V1-with-ECDLP80_XMD:SHA-256_SSWU_RO_",
    hash: "SHA-256",
    map: "SSWU",
    L: 26,
    zSigned: -4,
    rfcSection: "RFC 9380 §6.6.2",
  },
  "ecdlp-96": {
    suiteId: "ECDLP96_XMD:SHA-256_SSWU_RO_",
    dst: "ECDLP.LIVE-V1-with-ECDLP96_XMD:SHA-256_SSWU_RO_",
    hash: "SHA-256",
    map: "SSWU",
    L: 28,
    zSigned: -4,
    rfcSection: "RFC 9380 §6.6.2",
  },
  secp112r1: {
    suiteId: "secp112r1_XMD:SHA-256_SSWU_RO_",
    dst: "ECDLP.LIVE-V1-with-secp112r1_XMD:SHA-256_SSWU_RO_",
    hash: "SHA-256",
    map: "SSWU",
    L: 30,
    zSigned: 14,
    rfcSection: "RFC 9380 §6.6.2",
  },
  p160: {
    suiteId: "secp160r1_XMD:SHA-256_SSWU_RO_",
    dst: "ECDLP.LIVE-V1-with-secp160r1_XMD:SHA-256_SSWU_RO_",
    hash: "SHA-256",
    map: "SSWU",
    L: 36,
    zSigned: 3,
    rfcSection: "RFC 9380 §6.6.2",
  },
  p192: {
    suiteId: "P192_XMD:SHA-256_SSWU_RO_",
    dst: "ECDLP.LIVE-V1-with-P192_XMD:SHA-256_SSWU_RO_",
    hash: "SHA-256",
    map: "SSWU",
    L: 40,
    zSigned: -5,
    rfcSection: "RFC 9380 §6.6.2",
  },
  ed25519: {
    suiteId: "edwards25519_XMD:SHA-512_ELL2_RO_",
    dst: "ECDLP.LIVE-V1-with-edwards25519_XMD:SHA-512_ELL2_RO_",
    hash: "SHA-512",
    map: "Elligator 2",
    L: 48,
    zSigned: 2,
    rfcSection: "RFC 9380 §8.5",
  },
  secp256k1: {
    suiteId: "secp256k1_XMD:SHA-256_SSWU_RO_",
    dst: "ECDLP.LIVE-V1-with-secp256k1_XMD:SHA-256_SSWU_RO_",
    hash: "SHA-256",
    map: "SSWU + 3-isogeny",
    L: 48,
    zSigned: -11,
    rfcSection: "RFC 9380 §8.7",
  },
  p256: {
    suiteId: "P256_XMD:SHA-256_SSWU_RO_",
    dst: "ECDLP.LIVE-V1-with-P256_XMD:SHA-256_SSWU_RO_",
    hash: "SHA-256",
    map: "SSWU",
    L: 48,
    zSigned: -10,
    rfcSection: "RFC 9380 §8.2",
  },
  p384: {
    suiteId: "P384_XMD:SHA-384_SSWU_RO_",
    dst: "ECDLP.LIVE-V1-with-P384_XMD:SHA-384_SSWU_RO_",
    hash: "SHA-384",
    map: "SSWU",
    L: 72,
    zSigned: -12,
    rfcSection: "RFC 9380 §8.3",
  },
};

export const CURVE_IDS = new Set<string>(ALL_CURVES.map((c) => c.id));

export function isCurveId(s: string): s is CurveId {
  return CURVE_IDS.has(s);
}

export function getCurveMeta(id: CurveId): CurveMetadata {
  const m = ALL_CURVES.find((c) => c.id === id);
  if (!m) throw new Error(`Unknown curve: ${id}`);
  return m;
}

export const HANDLE_REGEX = /^[A-Za-z0-9_]{1,15}$/;

export function validateHandle(handle: string): boolean {
  return HANDLE_REGEX.test(handle);
}

export function canonicalMessage(curveId: CurveId, round: number, handle: string): string {
  return `ecdlp.live|v1|${curveId}|${round}|${handle}`;
}

export const DRAND_QUICKNET = {
  chainHash: "52db9ba70e0cc0f6eaf7803dd07447a1f5477735fd3f661792ba94600c84e971",
  publicKeyHex:
    "83cf0f2896adee7eb8b5f01fcad3912212c437e0073e911fb90022d3e760183c8c4b450b6a0a6c3ac6a5776a2d1064510d1fec758c921cc22b0e17e63aaf4bcb5ed66304de9cf809bd274ca73bab4af5a6e9c76a4bc09e76eae8991ef5ece45a",
  genesisTimeSec: 1692803367,
  periodSec: 3,
  announcementDate: "2026-12-06",
  minContestDate: "2023-08-24",
  endpoints: [
    "https://api.drand.sh/52db9ba70e0cc0f6eaf7803dd07447a1f5477735fd3f661792ba94600c84e971",
    "https://drand.cloudflare.com/52db9ba70e0cc0f6eaf7803dd07447a1f5477735fd3f661792ba94600c84e971",
  ],
} as const;

export function dailyAnchorForDate(utcDate: string): {
  utcDate: string;
  midnightSec: number;
  round: number;
  beaconTimeSec: number;
} {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(utcDate)) {
    throw new Error("Invalid UTC date format (expected YYYY-MM-DD)");
  }
  const [y, m, d] = utcDate.split("-").map(Number);
  const midnightSec = Math.floor(Date.UTC(y, m - 1, d) / 1000);
  if (!Number.isFinite(midnightSec)) {
    throw new Error("Invalid calendar date");
  }
  const checkDate = new Date(midnightSec * 1000).toISOString().slice(0, 10);
  if (checkDate !== utcDate) {
    throw new Error(`Non-existent date: ${utcDate}`);
  }
  const diff = midnightSec - DRAND_QUICKNET.genesisTimeSec;
  if (diff < 0) {
    throw new Error("Date predates drand quicknet genesis");
  }
  const round = Math.ceil(diff / DRAND_QUICKNET.periodSec) + 1;
  const beaconTimeSec =
    DRAND_QUICKNET.genesisTimeSec + (round - 1) * DRAND_QUICKNET.periodSec;
  return { utcDate, midnightSec, round, beaconTimeSec };
}

export function todayUtcDate(nowMs: number = Date.now()): string {
  return new Date(nowMs).toISOString().slice(0, 10);
}

export function roundToUtcDateAnchor(round: number): {
  utcDate: string;
  beaconTimeSec: number;
} | null {
  if (!Number.isInteger(round) || round < 1) return null;
  const beaconTimeSec =
    DRAND_QUICKNET.genesisTimeSec + (round - 1) * DRAND_QUICKNET.periodSec;
  const utcDate = new Date(beaconTimeSec * 1000).toISOString().slice(0, 10);
  if (utcDate < DRAND_QUICKNET.minContestDate) return null;
  const expected = dailyAnchorForDate(utcDate);
  if (expected.round !== round) return null;
  return { utcDate, beaconTimeSec };
}
