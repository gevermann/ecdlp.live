export type CurveId =
  | "ecdlp-36"
  | "ecdlp-52"
  | "ecdlp-64"
  | "secp112r1"
  | "p192"
  | "secp256k1"
  | "p256"
  | "ed25519"
  | "p384";

export type CurveTier = "daily" | "stepping" | "canary";

export interface CurveMetadata {
  id: CurveId;
  displayName: string;
  alias: string;
  tier: CurveTier;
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
  p: bigint;
  a: bigint;
  b: bigint;
  n: bigint;
  gx: bigint;
  gy: bigint;
}

export const ALL_CURVES: readonly CurveMetadata[] = [
  {
    id: "ecdlp-36",
    displayName: "ECDLP-36",
    alias: "36-bit NUMS prime",
    tier: "daily",
    bits: 36,
    coordBytes: 5,
    sigBytes: 10,
    sigScheme: "ECDSA-SHA256",
    expectedRhoOps: "3.28×10⁵ (~2¹⁸·³)",
    browserSolvable: true,
    webcryptoNative: false,
    usageNote: "One-click in-browser WASM Pollard's rho warm-up",
  },
  {
    id: "ecdlp-52",
    displayName: "ECDLP-52",
    alias: "52-bit NUMS prime",
    tier: "daily",
    bits: 52,
    coordBytes: 7,
    sigBytes: 14,
    sigScheme: "ECDSA-SHA256",
    expectedRhoOps: "8.41×10⁷ (~2²⁶·³)",
    browserSolvable: false,
    webcryptoNative: false,
    usageNote: "Daily CPU sprint — Rust / C++ / Go solver arena",
  },
  {
    id: "ecdlp-64",
    displayName: "ECDLP-64",
    alias: "64-bit NUMS prime",
    tier: "daily",
    bits: 64,
    coordBytes: 8,
    sigBytes: 16,
    sigScheme: "ECDSA-SHA256",
    expectedRhoOps: "5.38×10⁹ (~2³²·³)",
    browserSolvable: false,
    webcryptoNative: false,
    usageNote: "Multi-core CPU / GPU daily sprint",
  },
  {
    id: "secp112r1",
    displayName: "secp112r1",
    alias: "SEC 2 112-bit",
    tier: "stepping",
    bits: 112,
    coordBytes: 14,
    sigBytes: 28,
    sigScheme: "ECDSA-SHA256",
    expectedRhoOps: "9.04×10¹⁶ (~2⁵⁶·³)",
    browserSolvable: false,
    webcryptoNative: false,
    usageNote: "Standardized cluster stepping stone (broken 2009 on 200 PS3s)",
  },
  {
    id: "p192",
    displayName: "P-192",
    alias: "secp192r1 / NIST P-192",
    tier: "stepping",
    bits: 192,
    coordBytes: 24,
    sigBytes: 48,
    sigScheme: "ECDSA-SHA256",
    expectedRhoOps: "3.13×10²⁹ (~2⁹⁶·³)",
    browserSolvable: false,
    webcryptoNative: false,
    usageNote: "Legacy NIST 192-bit stepping stone (FIPS 186-4 / deprecated from TLS)",
  },
  {
    id: "secp256k1",
    displayName: "secp256k1",
    alias: "Bitcoin / Ethereum",
    tier: "canary",
    bits: 256,
    coordBytes: 32,
    sigBytes: 64,
    sigScheme: "ECDSA-SHA256",
    expectedRhoOps: "1.35×10³⁸ (~2¹²⁸·³)",
    browserSolvable: false,
    webcryptoNative: false,
    usageNote: "Bitcoin, Ethereum, and Nostr settlement canary",
  },
  {
    id: "p256",
    displayName: "P-256",
    alias: "secp256r1 / NIST P-256",
    tier: "canary",
    bits: 256,
    coordBytes: 32,
    sigBytes: 64,
    sigScheme: "ECDSA-SHA256",
    expectedRhoOps: "1.35×10³⁸ (~2¹²⁸·³)",
    browserSolvable: false,
    webcryptoNative: true,
    usageNote: "TLS certificates, WebAuthn, Chrome March 2027 deprecation canary",
  },
  {
    id: "ed25519",
    displayName: "Ed25519 / X25519",
    alias: "Curve25519 (RFC 8032)",
    tier: "canary",
    bits: 255,
    coordBytes: 32,
    sigBytes: 64,
    sigScheme: "Ed25519",
    expectedRhoOps: "3.37×10³⁷ (~2¹²⁶·³)",
    browserSolvable: false,
    webcryptoNative: true,
    usageNote: "SSH, Signal, WireGuard, TLS key exchange (birational X25519 equivalence)",
  },
  {
    id: "p384",
    displayName: "P-384",
    alias: "secp384r1 / NIST P-384",
    tier: "canary",
    bits: 384,
    coordBytes: 48,
    sigBytes: 96,
    sigScheme: "ECDSA-SHA384",
    expectedRhoOps: "2.49×10⁵⁷ (~2¹⁹²·³)",
    browserSolvable: false,
    webcryptoNative: true,
    usageNote: "CNSA high-security fallback canary",
  },
] as const;

export const SMALL_AND_112_PARAMS: Record<
  "ecdlp-36" | "ecdlp-52" | "ecdlp-64" | "secp112r1" | "p192",
  WeierstrassBigIntParams
> = {
  "ecdlp-36": {
    id: "ecdlp-36",
    bits: 36,
    coordBytes: 5,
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
    p: 0xffffffffffffff43n,
    a: 0xffffffffffffff40n,
    b: 0x93n,
    n: 0xfffffffff4110c1dn,
    gx: 0x4n,
    gy: 0xc8ff979844ad4580n,
  },
  secp112r1: {
    id: "secp112r1",
    bits: 112,
    coordBytes: 14,
    p: 0xdb7c2abf62e35e668076bead208bn,
    a: 0xdb7c2abf62e35e668076bead2088n,
    b: 0x659ef8ba043916eede8911702b22n,
    n: 0xdb7c2abf62e35e7628dfac6561c5n,
    gx: 0x09487239995a5ee76b55f9c2f098n,
    gy: 0xa89ce5af8724c0a23e0e0ff77500n,
  },
  p192: {
    id: "p192",
    bits: 192,
    coordBytes: 24,
    p: 0xfffffffffffffffffffffffffffffffeffffffffffffffffn,
    a: 0xfffffffffffffffffffffffffffffffefffffffffffffffcn,
    b: 0x64210519e59c80e70fa7e9ab72243049feb8deecc146b9b1n,
    n: 0xffffffffffffffffffffffff99def836146bc9b1b4d22831n,
    gx: 0x188da80eb03090f67cbf20eb43a18800f4ff0afd82ff1012n,
    gy: 0x07192b95ffc8da78631011ed6b24cdd573f977a11e794811n,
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
  minContestDate: "2026-12-01",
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
