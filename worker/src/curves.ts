export type CurveId =
  | "ecdlp-36"
  | "ecdlp-52"
  | "ecdlp-64"
  | "ecdlp-80"
  | "ecdlp-96"
  | "eccp-109"
  | "secp112r1"
  | "curve125"
  | "eccp-131"
  | "secp144k1"
  | "p160"
  | "p192"
  | "fourq"
  | "ed25519"
  | "secp256k1"
  | "p256"
  | "brainpoolp256r1"
  | "p384"
  | "ed448"
  | "p521"
  | "ss-36"
  | "ss-52"
  | "ss-68"
  | "ss-128"
  | "ss-192"
  | "ss-224"
  | "bn-96"
  | "ss-256"
  | "mnt4-126"
  | "mnt6-124"
  | "ss-320"
  | "cp3-240"
  | "mnt6-159"
  | "ss-384"
  | "bls12-184"
  | "bn-128"
  | "ss-512"
  | "mnt4-298"
  | "bls12-256"
  | "bn254"
  | "bls12-381"
  | "bls24-509";

export type CurveTier = "daily" | "stepping" | "canary";
export type CurveTrack = "prime" | "pairing";
export type LimitingFront = "G1" | "GT" | "balanced";

export interface CurveMetadata {
  id: CurveId;
  displayName: string;
  alias: string;
  track: CurveTrack;
  tier: CurveTier;
  /** True for curves below the Production Use Line; first validated signature raises global alert banner. */
  belowProductionLine: boolean;
  /** True for extra/specialized curves displayed in the quiet Auxiliary Challenges section below The Vault. */
  auxiliary?: boolean;
  /** Inclusive UTC start date (YYYY-MM-DD); curve stays completely hidden and inactive prior to 00:00 UTC on this date. */
  startDate?: string;
  /** Prime subgroup order bit length (log2 r). */
  bits: number;
  /** Effective classical security level in bits: min(G1 Pollard's rho, GT MOV/NFS/exTNFS). */
  effectiveSecurityBits: number;
  coordBytes: number;
  sigBytes: number;
  sigScheme: "ECDSA-SHA256" | "ECDSA-SHA384" | "ECDSA-SHA512" | "Ed25519" | "Ed448" | "SchnorrQ";
  expectedRhoOps: string;
  /** Pairing-only structural telemetry (undefined for prime curves with astronomical k ~ r). */
  embeddingDegree?: number;
  targetFieldBits?: number;
  fieldBits?: number;
  limitingFront?: LimitingFront;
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
  /** Subgroup cofactor h (#E(Fp) = h * n). */
  h: bigint;
  gx: bigint;
  gy: bigint;
  h2cMap: "sswu" | "svdw" | "svdw-sha512" | "bls12-381-g1";
}

/** All 40 curves (20 prime/extension + 20 pairing-friendly; 34 main-ladder + 6 auxiliary), ordered by ascending difficulty within each track. */
export const ALL_CURVES: readonly CurveMetadata[] = [
  {
    id: "ecdlp-36",
    displayName: "ECDLP-36",
    alias: "36-bit NUMS prime",
    track: "prime",
    tier: "daily",
    belowProductionLine: false,
    bits: 36,
    effectiveSecurityBits: 18,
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
    track: "prime",
    tier: "daily",
    belowProductionLine: false,
    bits: 52,
    effectiveSecurityBits: 26,
    coordBytes: 7,
    sigBytes: 14,
    sigScheme: "ECDSA-SHA256",
    expectedRhoOps: "2²⁶ ops",
    browserSolvable: true,
    webcryptoNative: false,
    usageNote: "Daily CPU sprint (Rust / C++ / Go solver arena)",
  },
  {
    id: "ecdlp-64",
    displayName: "ECDLP-64",
    alias: "64-bit NUMS prime",
    track: "prime",
    tier: "daily",
    belowProductionLine: false,
    bits: 64,
    effectiveSecurityBits: 32,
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
    track: "prime",
    tier: "stepping",
    belowProductionLine: false,
    bits: 80,
    effectiveSecurityBits: 40,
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
    track: "prime",
    tier: "stepping",
    belowProductionLine: false,
    bits: 96,
    effectiveSecurityBits: 48,
    coordBytes: 12,
    sigBytes: 24,
    sigScheme: "ECDSA-SHA256",
    expectedRhoOps: "2⁴⁸ ops",
    browserSolvable: false,
    webcryptoNative: false,
    usageNote: "Multi-GPU / cluster marathon (p = 2⁹⁶ - 17)",
  },
  {
    id: "eccp-109",
    displayName: "ECCp-109",
    alias: "Certicom 1997 (109-bit)",
    track: "prime",
    tier: "stepping",
    belowProductionLine: false,
    bits: 109,
    effectiveSecurityBits: 54,
    coordBytes: 14,
    sigBytes: 28,
    sigScheme: "ECDSA-SHA256",
    expectedRhoOps: "2⁵⁴ ops",
    browserSolvable: false,
    webcryptoNative: false,
    usageNote: "Certicom 1997 Level I Challenge (broken 2002 on ~10,000 PCs in 549 days)",
  },
  {
    id: "secp112r1",
    displayName: "secp112r1",
    alias: "SEC 2 112-bit",
    track: "prime",
    tier: "stepping",
    belowProductionLine: false,
    bits: 112,
    effectiveSecurityBits: 56,
    coordBytes: 14,
    sigBytes: 28,
    sigScheme: "ECDSA-SHA256",
    expectedRhoOps: "2⁵⁶ ops",
    browserSolvable: false,
    webcryptoNative: false,
    usageNote: "Standardized cluster stepping stone (broken 2009 on 200 PS3s)",
  },
  {
    id: "curve125",
    displayName: "Curve125",
    alias: "Montgomery / Twisted Edwards 125-bit NUMS",
    track: "prime",
    tier: "stepping",
    belowProductionLine: false,
    startDate: "2026-12-09",
    bits: 123,
    effectiveSecurityBits: 61,
    coordBytes: 16,
    sigBytes: 32,
    sigScheme: "ECDSA-SHA256",
    expectedRhoOps: "~2⁶¹ ops",
    fieldBits: 125,
    browserSolvable: false,
    webcryptoNative: false,
    usageNote: "CFRG NUMS Montgomery/Edwards stepping stone (p = 2¹²⁵ - 9, A = 163634, cofactor 4)",
  },
  {
    id: "eccp-131",
    displayName: "ECCp-131",
    alias: "Certicom 131-bit (1997, unsolved)",
    track: "prime",
    tier: "stepping",
    belowProductionLine: false,
    startDate: "2026-12-09",
    bits: 131,
    effectiveSecurityBits: 65,
    coordBytes: 17,
    sigBytes: 34,
    sigScheme: "ECDSA-SHA256",
    expectedRhoOps: "2⁶⁵ ops",
    browserSolvable: false,
    webcryptoNative: false,
    usageNote: "Certicom 1997 Level I Challenge (still unsolved in public literature)",
  },
  {
    id: "secp144k1",
    displayName: "secp144k1",
    alias: "Koblitz 144-bit (y² = x³ + 7, GLV)",
    track: "prime",
    tier: "stepping",
    belowProductionLine: false,
    startDate: "2026-12-09",
    bits: 144,
    effectiveSecurityBits: 71,
    coordBytes: 18,
    sigBytes: 36,
    sigScheme: "ECDSA-SHA256",
    expectedRhoOps: "~2⁷¹ ops",
    browserSolvable: false,
    webcryptoNative: false,
    usageNote: "Prime-field Koblitz stepping stone (p = 2¹⁴⁴ - 1869, order-3 GLV endomorphism)",
  },
  {
    id: "p160",
    displayName: "P-160",
    alias: "secp160r1 / SEC 2 160-bit",
    track: "prime",
    tier: "stepping",
    belowProductionLine: false,
    bits: 160,
    effectiveSecurityBits: 80,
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
    track: "prime",
    tier: "stepping",
    belowProductionLine: false,
    bits: 192,
    effectiveSecurityBits: 96,
    coordBytes: 24,
    sigBytes: 48,
    sigScheme: "ECDSA-SHA256",
    expectedRhoOps: "2⁹⁶ ops",
    browserSolvable: false,
    webcryptoNative: false,
    usageNote: "Legacy NIST 192-bit stepping stone (FIPS 186-4 / deprecated from TLS)",
  },
  {
    id: "fourq",
    displayName: "FourQ",
    alias: "Costello-Longa GF(p²) Q-curve (p = 2¹²⁷ - 1, h = 392)",
    track: "prime",
    tier: "canary",
    belowProductionLine: true,
    auxiliary: true,
    startDate: "2026-12-09",
    bits: 246,
    effectiveSecurityBits: 122,
    coordBytes: 32,
    sigBytes: 64,
    sigScheme: "SchnorrQ",
    expectedRhoOps: "~2¹²² ops",
    fieldBits: 254,
    browserSolvable: false,
    webcryptoNative: false,
    usageNote: "Microsoft Research GF(p²) twisted Edwards Q-curve (4D GLV-GLS, SchnorrQ, cofactor 392)",
  },
  {
    id: "ed25519",
    displayName: "Ed25519 / X25519",
    alias: "Curve25519 (RFC 8032 / RFC 7748)",
    track: "prime",
    tier: "canary",
    belowProductionLine: true,
    bits: 255,
    effectiveSecurityBits: 126,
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
    track: "prime",
    tier: "canary",
    belowProductionLine: true,
    bits: 256,
    effectiveSecurityBits: 128,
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
    track: "prime",
    tier: "canary",
    belowProductionLine: true,
    bits: 256,
    effectiveSecurityBits: 128,
    coordBytes: 32,
    sigBytes: 64,
    sigScheme: "ECDSA-SHA256",
    expectedRhoOps: "2¹²⁸ ops",
    browserSolvable: false,
    webcryptoNative: true,
    usageNote: "TLS certificates, WebAuthn, Passkeys",
  },
  {
    id: "brainpoolp256r1",
    displayName: "BrainpoolP256r1",
    alias: "RFC 5639 / BSI TR-03111 (verifiable random prime)",
    track: "prime",
    tier: "canary",
    belowProductionLine: true,
    auxiliary: true,
    startDate: "2026-12-09",
    bits: 256,
    effectiveSecurityBits: 128,
    coordBytes: 32,
    sigBytes: 64,
    sigScheme: "ECDSA-SHA256",
    expectedRhoOps: "2¹²⁸ ops",
    browserSolvable: false,
    webcryptoNative: false,
    usageNote: "European eID, German BSI, TLS 1.3 (RFC 8734) verifiable random prime",
  },
  {
    id: "p384",
    displayName: "P-384",
    alias: "NIST SP 800-186 / SEC 2 (secp384r1)",
    track: "prime",
    tier: "canary",
    belowProductionLine: true,
    bits: 384,
    effectiveSecurityBits: 192,
    coordBytes: 48,
    sigBytes: 96,
    sigScheme: "ECDSA-SHA384",
    expectedRhoOps: "2¹⁹² ops",
    browserSolvable: false,
    webcryptoNative: true,
    usageNote: "TLS, CNSA 1.0, high-assurance systems",
  },
  {
    id: "ed448",
    displayName: "Ed448 / X448",
    alias: "Curve448 Goldilocks (RFC 8032 / RFC 7748)",
    track: "prime",
    tier: "canary",
    belowProductionLine: true,
    startDate: "2026-12-09",
    bits: 448,
    effectiveSecurityBits: 223,
    coordBytes: 57,
    sigBytes: 114,
    sigScheme: "Ed448",
    expectedRhoOps: "2²²³ ops",
    browserSolvable: false,
    webcryptoNative: false,
    usageNote: "TLS 1.3, high-margin EdDSA & X448 key exchange (446-bit prime subgroup)",
  },
  {
    id: "p521",
    displayName: "P-521",
    alias: "NIST SP 800-186 / SEC 2 (secp521r1)",
    track: "prime",
    tier: "canary",
    belowProductionLine: true,
    startDate: "2026-12-09",
    bits: 521,
    effectiveSecurityBits: 261,
    coordBytes: 66,
    sigBytes: 132,
    sigScheme: "ECDSA-SHA512",
    expectedRhoOps: "2²⁶¹ ops",
    browserSolvable: false,
    webcryptoNative: true,
    usageNote: "Maximum-margin NIST Mersenne prime (p = 2⁵²¹ - 1), high-assurance PKI",
  },
  // Pairing-friendly parallel track (20 curves: 17 above Production Use Line + 3 canaries; 16 main-ladder + 4 auxiliary)
  {
    id: "ss-36",
    displayName: "SS-36",
    alias: "Supersingular k=2 (y² = x³ + x)",
    track: "pairing",
    tier: "daily",
    belowProductionLine: false,
    bits: 36,
    effectiveSecurityBits: 18,
    coordBytes: 5,
    sigBytes: 10,
    sigScheme: "ECDSA-SHA256",
    expectedRhoOps: "2¹⁸ ops",
    embeddingDegree: 2,
    fieldBits: 38,
    targetFieldBits: 76,
    limitingFront: "balanced",
    browserSolvable: true,
    webcryptoNative: false,
    usageNote: "Supersingular k=2 · in-browser warm-up",
  },
  {
    id: "ss-52",
    displayName: "SS-52",
    alias: "Supersingular k=2 (y² = x³ + x)",
    track: "pairing",
    tier: "daily",
    belowProductionLine: false,
    bits: 52,
    effectiveSecurityBits: 26,
    coordBytes: 7,
    sigBytes: 14,
    sigScheme: "ECDSA-SHA256",
    expectedRhoOps: "2²⁶ ops",
    embeddingDegree: 2,
    fieldBits: 54,
    targetFieldBits: 108,
    limitingFront: "balanced",
    browserSolvable: true,
    webcryptoNative: false,
    usageNote: "Supersingular k=2 · browser or native CPU",
  },
  {
    id: "ss-68",
    displayName: "SS-68",
    alias: "Supersingular k=2 (y² = x³ + x, h = 216)",
    track: "pairing",
    tier: "stepping",
    belowProductionLine: false,
    auxiliary: true,
    startDate: "2026-12-13",
    bits: 60,
    effectiveSecurityBits: 30,
    coordBytes: 9,
    sigBytes: 16,
    sigScheme: "ECDSA-SHA256",
    expectedRhoOps: "2³⁰ ops",
    embeddingDegree: 2,
    fieldBits: 68,
    targetFieldBits: 136,
    limitingFront: "balanced",
    browserSolvable: false,
    webcryptoNative: false,
    usageNote: "Supersingular k=2 · 136-bit target field (60-bit prime subgroup)",
  },
  {
    id: "ss-128",
    displayName: "SS-128",
    alias: "Supersingular k=2 (SHA-256 NUMS p)",
    track: "pairing",
    tier: "stepping",
    belowProductionLine: false,
    bits: 126,
    effectiveSecurityBits: 34,
    coordBytes: 16,
    sigBytes: 32,
    sigScheme: "ECDSA-SHA256",
    expectedRhoOps: "~2³⁴ NFS",
    embeddingDegree: 2,
    fieldBits: 128,
    targetFieldBits: 256,
    limitingFront: "GT",
    browserSolvable: false,
    webcryptoNative: false,
    usageNote: "Supersingular k=2 · 256-bit target field",
  },
  {
    id: "ss-192",
    displayName: "SS-192",
    alias: "Supersingular k=2 (SHA-256 NUMS p)",
    track: "pairing",
    tier: "stepping",
    belowProductionLine: false,
    bits: 190,
    effectiveSecurityBits: 42,
    coordBytes: 24,
    sigBytes: 48,
    sigScheme: "ECDSA-SHA256",
    expectedRhoOps: "~2⁴² NFS",
    embeddingDegree: 2,
    fieldBits: 192,
    targetFieldBits: 384,
    limitingFront: "GT",
    browserSolvable: false,
    webcryptoNative: false,
    usageNote: "Supersingular k=2 · 384-bit target field",
  },
  {
    id: "ss-224",
    displayName: "SS-224",
    alias: "Supersingular k=2 (SHA-256 NUMS p)",
    track: "pairing",
    tier: "stepping",
    belowProductionLine: false,
    auxiliary: true,
    startDate: "2026-12-13",
    bits: 222,
    effectiveSecurityBits: 46,
    coordBytes: 28,
    sigBytes: 56,
    sigScheme: "ECDSA-SHA256",
    expectedRhoOps: "~2⁴⁶ NFS",
    embeddingDegree: 2,
    fieldBits: 224,
    targetFieldBits: 448,
    limitingFront: "GT",
    browserSolvable: false,
    webcryptoNative: false,
    usageNote: "Supersingular k=2 · 448-bit target field",
  },
  {
    id: "bn-96",
    displayName: "BN-96",
    alias: "Barreto-Naehrig k=12 (u = 0x57e4b3)",
    track: "pairing",
    tier: "stepping",
    belowProductionLine: false,
    startDate: "2026-12-09",
    bits: 96,
    effectiveSecurityBits: 47,
    coordBytes: 12,
    sigBytes: 24,
    sigScheme: "ECDSA-SHA256",
    expectedRhoOps: "~2⁴⁷ ops",
    embeddingDegree: 12,
    fieldBits: 96,
    targetFieldBits: 1141,
    limitingFront: "G1",
    browserSolvable: false,
    webcryptoNative: false,
    usageNote: "Barreto-Naehrig k=12 · G1-limited (1,141-bit target field)",
  },
  {
    id: "ss-256",
    displayName: "SS-256",
    alias: "Supersingular k=2 (SHA-256 NUMS p)",
    track: "pairing",
    tier: "stepping",
    belowProductionLine: false,
    auxiliary: true,
    bits: 254,
    effectiveSecurityBits: 49,
    coordBytes: 32,
    sigBytes: 64,
    sigScheme: "ECDSA-SHA256",
    expectedRhoOps: "~2⁴⁹ NFS",
    embeddingDegree: 2,
    fieldBits: 256,
    targetFieldBits: 512,
    limitingFront: "GT",
    browserSolvable: false,
    webcryptoNative: false,
    usageNote: "Supersingular k=2 · 512-bit target field",
  },
  {
    id: "mnt4-126",
    displayName: "MNT4-126",
    alias: "Miyaji-Nakabayashi-Takano k=4 (CM D=684811)",
    track: "pairing",
    tier: "stepping",
    belowProductionLine: false,
    bits: 126,
    effectiveSecurityBits: 52,
    coordBytes: 16,
    sigBytes: 32,
    sigScheme: "ECDSA-SHA256",
    expectedRhoOps: "~2⁵² NFS",
    embeddingDegree: 4,
    fieldBits: 126,
    targetFieldBits: 503,
    limitingFront: "GT",
    browserSolvable: false,
    webcryptoNative: false,
    usageNote: "Ordinary k=4 · 503-bit target field",
  },
  {
    id: "mnt6-124",
    displayName: "MNT6-124",
    alias: "Miyaji-Nakabayashi-Takano k=6 (CM D=19587, h=1)",
    track: "pairing",
    tier: "stepping",
    belowProductionLine: false,
    startDate: "2026-12-10",
    bits: 124,
    effectiveSecurityBits: 54,
    coordBytes: 16,
    sigBytes: 32,
    sigScheme: "ECDSA-SHA256",
    expectedRhoOps: "~2⁵⁴ exTNFS",
    embeddingDegree: 6,
    fieldBits: 124,
    targetFieldBits: 744,
    limitingFront: "GT",
    browserSolvable: false,
    webcryptoNative: false,
    usageNote: "Ordinary k=6 · 744-bit target field (K_{3,7} + Phi_8 exTNFS)",
  },
  {
    id: "ss-320",
    displayName: "SS-320",
    alias: "Supersingular k=2 (SHA-512 NUMS p)",
    track: "pairing",
    tier: "stepping",
    belowProductionLine: false,
    auxiliary: true,
    startDate: "2026-12-09",
    bits: 318,
    effectiveSecurityBits: 55,
    coordBytes: 40,
    sigBytes: 80,
    sigScheme: "ECDSA-SHA256",
    expectedRhoOps: "~2⁵⁵ NFS",
    embeddingDegree: 2,
    fieldBits: 320,
    targetFieldBits: 640,
    limitingFront: "GT",
    browserSolvable: false,
    webcryptoNative: false,
    usageNote: "Supersingular k=2 · 640-bit target field",
  },
  {
    id: "cp3-240",
    displayName: "CP3-240",
    alias: "Cocks-Pinch k=3 (SHA-256 NUMS, D=7)",
    track: "pairing",
    tier: "stepping",
    belowProductionLine: false,
    startDate: "2026-12-09",
    bits: 118,
    effectiveSecurityBits: 57,
    coordBytes: 30,
    sigBytes: 30,
    sigScheme: "ECDSA-SHA256",
    expectedRhoOps: "~2⁵⁷ NFS",
    embeddingDegree: 3,
    fieldBits: 240,
    targetFieldBits: 720,
    limitingFront: "GT",
    browserSolvable: false,
    webcryptoNative: false,
    usageNote: "Cocks-Pinch k=3 · 720-bit target field (random prime)",
  },
  {
    id: "mnt6-159",
    displayName: "MNT6-159",
    alias: "Miyaji-Nakabayashi-Takano k=6 (CM D=62003)",
    track: "pairing",
    tier: "stepping",
    belowProductionLine: false,
    startDate: "2026-12-09",
    bits: 158,
    effectiveSecurityBits: 58,
    coordBytes: 20,
    sigBytes: 40,
    sigScheme: "ECDSA-SHA256",
    expectedRhoOps: "~2⁵⁸ exTNFS",
    embeddingDegree: 6,
    fieldBits: 159,
    targetFieldBits: 954,
    limitingFront: "GT",
    browserSolvable: false,
    webcryptoNative: false,
    usageNote: "Ordinary k=6 · 954-bit target field (composite exTNFS)",
  },
  {
    id: "ss-384",
    displayName: "SS-384",
    alias: "Supersingular k=2 (SHA-512 NUMS p)",
    track: "pairing",
    tier: "stepping",
    belowProductionLine: false,
    auxiliary: true,
    startDate: "2026-12-09",
    bits: 382,
    effectiveSecurityBits: 60,
    coordBytes: 48,
    sigBytes: 96,
    sigScheme: "ECDSA-SHA256",
    expectedRhoOps: "~2⁶⁰ NFS",
    embeddingDegree: 2,
    fieldBits: 384,
    targetFieldBits: 768,
    limitingFront: "GT",
    browserSolvable: false,
    webcryptoNative: false,
    usageNote: "Supersingular k=2 · 768-bit target field",
  },
  {
    id: "bls12-184",
    displayName: "BLS12-184",
    alias: "Mini-BLS12 k=12 (u = 0x73310b6c)",
    track: "pairing",
    tier: "stepping",
    belowProductionLine: false,
    startDate: "2026-12-10",
    bits: 124,
    effectiveSecurityBits: 61,
    coordBytes: 23,
    sigBytes: 32,
    sigScheme: "ECDSA-SHA256",
    expectedRhoOps: "~2⁶¹ ops",
    embeddingDegree: 12,
    fieldBits: 184,
    targetFieldBits: 2208,
    limitingFront: "G1",
    browserSolvable: false,
    webcryptoNative: false,
    usageNote: "Mini-BLS12 k=12 · 2,208-bit field",
  },
  {
    id: "bn-128",
    displayName: "BN-128",
    alias: "Barreto-Naehrig k=12 (mini-BN254)",
    track: "pairing",
    tier: "stepping",
    belowProductionLine: false,
    bits: 128,
    effectiveSecurityBits: 64,
    coordBytes: 16,
    sigBytes: 32,
    sigScheme: "ECDSA-SHA256",
    expectedRhoOps: "2⁶⁴ ops",
    embeddingDegree: 12,
    fieldBits: 128,
    targetFieldBits: 1536,
    limitingFront: "G1",
    browserSolvable: false,
    webcryptoNative: false,
    usageNote: "Barreto-Naehrig k=12 · 1,536-bit target field",
  },
  {
    id: "ss-512",
    displayName: "SS-512",
    alias: "Supersingular k=2 (SHA-512 NUMS p, PBC Type-A scale)",
    track: "pairing",
    tier: "stepping",
    belowProductionLine: false,
    auxiliary: true,
    startDate: "2026-12-10",
    bits: 510,
    effectiveSecurityBits: 70,
    coordBytes: 64,
    sigBytes: 128,
    sigScheme: "ECDSA-SHA512",
    expectedRhoOps: "~2⁷⁰ NFS",
    embeddingDegree: 2,
    fieldBits: 512,
    targetFieldBits: 1024,
    limitingFront: "GT",
    browserSolvable: false,
    webcryptoNative: false,
    usageNote: "Supersingular k=2 · 1,024-bit field",
  },
  {
    id: "mnt4-298",
    displayName: "MNT4-298",
    alias: "Retired libsnark / ark-mnt4-298 (k=4)",
    track: "pairing",
    tier: "stepping",
    belowProductionLine: false,
    startDate: "2026-12-10",
    bits: 298,
    effectiveSecurityBits: 75,
    coordBytes: 38,
    sigBytes: 76,
    sigScheme: "ECDSA-SHA256",
    expectedRhoOps: "~2⁷⁵ NFS",
    embeddingDegree: 4,
    fieldBits: 298,
    targetFieldBits: 1192,
    limitingFront: "GT",
    browserSolvable: false,
    webcryptoNative: false,
    usageNote: "Retired libsnark recursive-SNARK curve (BCTV14) · 1,192-bit GF(p⁴)",
  },
  {
    id: "bls12-256",
    displayName: "BLS12-256",
    alias: "Mini-BLS12 k=12 (x = 0x77a11f9b687)",
    track: "pairing",
    tier: "stepping",
    belowProductionLine: false,
    startDate: "2026-12-10",
    bits: 172,
    effectiveSecurityBits: 85,
    coordBytes: 32,
    sigBytes: 44,
    sigScheme: "ECDSA-SHA256",
    expectedRhoOps: "~2⁸⁵ ops",
    embeddingDegree: 12,
    fieldBits: 256,
    targetFieldBits: 3070,
    limitingFront: "G1",
    browserSolvable: false,
    webcryptoNative: false,
    usageNote: "Barreto-Lynn-Scott k=12 · 3,070-bit target field",
  },
  {
    id: "bn254",
    displayName: "BN254",
    alias: "alt_bn128 (EIP-196/197)",
    track: "pairing",
    tier: "canary",
    belowProductionLine: true,
    bits: 254,
    effectiveSecurityBits: 100,
    coordBytes: 32,
    sigBytes: 64,
    sigScheme: "ECDSA-SHA256",
    expectedRhoOps: "~2¹⁰⁰ NFS",
    embeddingDegree: 12,
    fieldBits: 254,
    targetFieldBits: 3044,
    limitingFront: "GT",
    browserSolvable: false,
    webcryptoNative: false,
    usageNote: "Ethereum ecPairing (EIP-196/197), Groth16 zk-SNARKs",
  },
  {
    id: "bls12-381",
    displayName: "BLS12-381",
    alias: "IRTF CFRG (381b p, 255b r)",
    track: "pairing",
    tier: "canary",
    belowProductionLine: true,
    bits: 255,
    effectiveSecurityBits: 124,
    coordBytes: 48,
    sigBytes: 64,
    sigScheme: "ECDSA-SHA256",
    expectedRhoOps: "~2¹²⁴ NFS",
    embeddingDegree: 12,
    fieldBits: 381,
    targetFieldBits: 4569,
    limitingFront: "balanced",
    browserSolvable: false,
    webcryptoNative: false,
    usageNote: "drand quicknet, Ethereum Consensus, Zcash, Filecoin",
  },
  {
    id: "bls24-509",
    displayName: "BLS24-509",
    alias: "BLS24-509-SNARK (k=24, 509b p, 409b r)",
    track: "pairing",
    tier: "canary",
    belowProductionLine: true,
    startDate: "2026-12-10",
    bits: 409,
    effectiveSecurityBits: 185,
    coordBytes: 64,
    sigBytes: 104,
    sigScheme: "ECDSA-SHA512",
    expectedRhoOps: "~2¹⁸⁵ NFS",
    embeddingDegree: 24,
    fieldBits: 509,
    targetFieldBits: 12205,
    limitingFront: "GT",
    browserSolvable: false,
    webcryptoNative: false,
    usageNote: "High-margin k=24 zk-SNARK pairing curve (~185-bit exTNFS, 12,205-bit GF(p²⁴))",
  },
] as const;

export const PRIME_CURVES: readonly CurveMetadata[] = ALL_CURVES.filter(
  (c) => c.track === "prime"
);

export const PAIRING_CURVES: readonly CurveMetadata[] = ALL_CURVES.filter(
  (c) => c.track === "pairing"
);

/** Curated incremental main-ladder curves on the Prime track (diverse curve types). */
export const PRIME_LADDER_CURVES: readonly CurveMetadata[] = PRIME_CURVES.filter(
  (c) => !c.auxiliary
);

/** Curated incremental main-ladder curves on the Pairing-friendly track (diverse embedding degrees). */
export const PAIRING_LADDER_CURVES: readonly CurveMetadata[] = PAIRING_CURVES.filter(
  (c) => !c.auxiliary
);

/** Extra/specialized curves surfaced quietly below The Vault, ordered by ascending effective work. */
export const AUXILIARY_CURVES: readonly CurveMetadata[] = ALL_CURVES.filter(
  (c) => Boolean(c.auxiliary)
).sort((a, b) => a.effectiveSecurityBits - b.effectiveSecurityBits || a.bits - b.bits);

export function isAuxiliaryCurve(id: CurveId): boolean {
  return Boolean(getCurveMeta(id).auxiliary);
}

/** Formats a curve's expected attack cost in plain ASCII (e.g. `2^54 ops`, `~2^100 NFS`). */
export function formatWorkAscii(meta: CurveMetadata): string {
  const approx = meta.expectedRhoOps.startsWith("~") ? "~" : "";
  const unit = meta.expectedRhoOps.split(" ").slice(1).join(" ") || "ops";
  return `${approx}2^${meta.effectiveSecurityBits} ${unit}`;
}

/** Returns true if a curve is active on the given UTC date (YYYY-MM-DD), respecting optional `startDate` unless `includeScheduled` is true (staging preview). */
export function isCurveActiveOnDate(
  curveOrId: CurveMetadata | CurveId,
  utcDate: string = todayUtcDate(),
  includeScheduled = false
): boolean {
  if (includeScheduled) return true;
  const meta = typeof curveOrId === "string" ? getCurveMeta(curveOrId) : curveOrId;
  return !meta.startDate || utcDate >= meta.startDate;
}

/** Earliest valid UTC challenge date for a curve (respecting both drand quicknet genesis and curve `startDate` unless `includeScheduled` is true). */
export function getCurveMinDate(
  curveOrId: CurveMetadata | CurveId,
  includeScheduled = false
): string {
  if (includeScheduled) return DRAND_QUICKNET.minContestDate;
  const meta = typeof curveOrId === "string" ? getCurveMeta(curveOrId) : curveOrId;
  return meta.startDate && meta.startDate > DRAND_QUICKNET.minContestDate
    ? meta.startDate
    : DRAND_QUICKNET.minContestDate;
}

export function getActiveCurves(
  utcDate: string = todayUtcDate(),
  includeScheduled = false
): readonly CurveMetadata[] {
  return includeScheduled ? ALL_CURVES : ALL_CURVES.filter((c) => isCurveActiveOnDate(c, utcDate));
}

export function getActivePrimeCurves(
  utcDate: string = todayUtcDate(),
  includeScheduled = false
): readonly CurveMetadata[] {
  return includeScheduled ? PRIME_CURVES : PRIME_CURVES.filter((c) => isCurveActiveOnDate(c, utcDate));
}

export function getActivePairingCurves(
  utcDate: string = todayUtcDate(),
  includeScheduled = false
): readonly CurveMetadata[] {
  return includeScheduled ? PAIRING_CURVES : PAIRING_CURVES.filter((c) => isCurveActiveOnDate(c, utcDate));
}

export function getActivePrimeLadderCurves(
  utcDate: string = todayUtcDate(),
  includeScheduled = false
): readonly CurveMetadata[] {
  return includeScheduled
    ? PRIME_LADDER_CURVES
    : PRIME_LADDER_CURVES.filter((c) => isCurveActiveOnDate(c, utcDate));
}

export function getActivePairingLadderCurves(
  utcDate: string = todayUtcDate(),
  includeScheduled = false
): readonly CurveMetadata[] {
  return includeScheduled
    ? PAIRING_LADDER_CURVES
    : PAIRING_LADDER_CURVES.filter((c) => isCurveActiveOnDate(c, utcDate));
}

export function getActiveAuxiliaryCurves(
  utcDate: string = todayUtcDate(),
  includeScheduled = false
): readonly CurveMetadata[] {
  return includeScheduled
    ? AUXILIARY_CURVES
    : AUXILIARY_CURVES.filter((c) => isCurveActiveOnDate(c, utcDate));
}

export const DIFFICULTY_ORDER: readonly CurveId[] = [...ALL_CURVES]
  .sort((a, b) => a.effectiveSecurityBits - b.effectiveSecurityBits || a.bits - b.bits)
  .map((c) => c.id);

export const PRODUCTION_CURVE_IDS: readonly CurveId[] = ALL_CURVES.filter(
  (c) => c.belowProductionLine
).map((c) => c.id);

/**
 * High-volume daily curves (effective classical work <= 32 bits: ECDLP-36/52/64, SS-36/52)
 * display only the fastest verified proof per curve in the cross-curve Verified Proof Ledger
 * (O(1) read from daily_winners / curve_records); all >32b effective curves show every proof.
 */
export const LEDGER_FASTEST_ONLY_MAX_EFFECTIVE_BITS = 32;
export const LEDGER_FASTEST_ONLY_MAX_BITS = 64;

export const LEDGER_FASTEST_ONLY_CURVE_IDS: readonly CurveId[] = ALL_CURVES.filter(
  (c) => c.effectiveSecurityBits <= LEDGER_FASTEST_ONLY_MAX_EFFECTIVE_BITS
).map((c) => c.id);

export const LEDGER_ALL_PROOFS_CURVE_IDS: readonly CurveId[] = ALL_CURVES.filter(
  (c) => c.effectiveSecurityBits > LEDGER_FASTEST_ONLY_MAX_EFFECTIVE_BITS
).map((c) => c.id);

export function isLedgerFastestOnlyCurve(id: CurveId): boolean {
  return getCurveMeta(id).effectiveSecurityBits <= LEDGER_FASTEST_ONLY_MAX_EFFECTIVE_BITS;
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
  | "eccp-109"
  | "secp112r1"
  | "curve125"
  | "eccp-131"
  | "secp144k1"
  | "p160"
  | "p192"
  | "brainpoolp256r1"
  | "ss-36"
  | "ss-52"
  | "ss-68"
  | "ss-128"
  | "ss-192"
  | "ss-224"
  | "bn-96"
  | "ss-256"
  | "mnt4-126"
  | "mnt6-124"
  | "ss-320"
  | "cp3-240"
  | "mnt6-159"
  | "ss-384"
  | "bls12-184"
  | "bn-128"
  | "ss-512"
  | "mnt4-298"
  | "bls12-256"
  | "bn254"
  | "bls12-381"
  | "bls24-509";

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
    h: 1n,
    gx: 0x2n,
    gy: 0x3f3f2025cn,
    h2cMap: "sswu",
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
    h: 1n,
    gx: 0x2n,
    gy: 0xbaa6a51ea47aen,
    h2cMap: "sswu",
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
    h: 1n,
    gx: 0x4n,
    gy: 0xc8ff979844ad4580n,
    h2cMap: "sswu",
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
    h: 1n,
    gx: 0x7n,
    gy: 0x1112b53010172edf2664n,
    h2cMap: "sswu",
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
    h: 1n,
    gx: 0x2n,
    gy: 0x6eaad194bd901851b2f6cfaan,
    h2cMap: "sswu",
  },
  "eccp-109": {
    id: "eccp-109",
    bits: 109,
    coordBytes: 14,
    scalarBytes: 14,
    p: 0x1bd579792b380b5b521e6d9fb599n,
    a: 0x0fd4c926fd178e9805e663021744n,
    b: 0x153d3cbb508ffe3a7f31ff4faffdn,
    n: 0x1bd579792b380b049c4d13a75ae5n,
    h: 1n,
    gx: 0x04cc974ebbcbfdc3636feb9f11c7n,
    gy: 0x07611b0eb1229c0bfc5f35521692n,
    h2cMap: "sswu",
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
    h: 1n,
    gx: 0x09487239995a5ee76b55f9c2f098n,
    gy: 0xa89ce5af8724c0a23e0e0ff77500n,
    h2cMap: "sswu",
  },
  // CFRG RFC 7748 NUMS Montgomery curve v^2 = u^3 + 163634 u^2 + u over F_{2^125 - 9}
  // represented in birational short Weierstrass form X = u + A/3, Y = v (equiv. twisted Edwards -x^2 + y^2 = 1 + d x^2 y^2).
  // Generator G is the smallest integer Montgomery u >= 2 of exact prime order n (u = 25, even v).
  curve125: {
    id: "curve125",
    bits: 123,
    coordBytes: 16,
    scalarBytes: 16,
    p: 0x1ffffffffffffffffffffffffffffff7n,
    a: 0x15555555555555555555555341571e0fn,
    b: 0x0f684bda12f684bda1308f79f3c0fd9bn,
    n: 0x07fffffffffffffff86372349fbba0ebn,
    h: 4n,
    gx: 0x15555555555555555555555555562a79n,
    gy: 0x0b976324a6df18ef4c6bca2f90249a7en,
    h2cMap: "sswu",
  },
  // Certicom 1997 Level I Challenge ECCp-131 (unsolved)
  "eccp-131": {
    id: "eccp-131",
    bits: 131,
    coordBytes: 17,
    scalarBytes: 17,
    p: 0x048e1d43f293469e33194c43186b3abc0bn,
    a: 0x041cb121ce2b31f608a76fc8f23d73cb66n,
    b: 0x02f74f717e8dec90991e5ea9b2ff03da58n,
    n: 0x048e1d43f293469e317f7ed728f6b8e6f1n,
    h: 1n,
    gx: 0x03df84a96b5688ef574fa91a32e197198an,
    gy: 0x014721161917a44fb7b4626f36f0942e71n,
    h2cMap: "sswu",
  },
  // Prime-field Koblitz curve y^2 = x^3 + 7 over F_{2^144 - 1869} (arXiv:2508.14011, GLV endomorphism)
  // Basepoint G is Q_144 derived deterministically from SHA256("Challenge") with canonical y <= (p-1)/2.
  secp144k1: {
    id: "secp144k1",
    bits: 144,
    coordBytes: 18,
    scalarBytes: 18,
    p: 0xfffffffffffffffffffffffffffffffff8b3n,
    a: 0n,
    b: 7n,
    n: 0xfffffffffffffffffe75f6f0f0c72fe841d1n,
    h: 1n,
    gx: 0xb33f4f69a88768a79d3f029c3928d61ff18dn,
    gy: 0x29c5fdf724157d6b1bcca8a783ff6d7676c3n,
    h2cMap: "svdw",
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
    h: 1n,
    gx: 0x4a96b5688ef573284664698968c38bb913cbfc82n,
    gy: 0x23a628553168947d59dcc912042351377ac5fb32n,
    h2cMap: "sswu",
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
    h: 1n,
    gx: 0x188da80eb03090f67cbf20eb43a18800f4ff0afd82ff1012n,
    gy: 0x07192b95ffc8da78631011ed6b24cdd573f977a11e794811n,
    h2cMap: "sswu",
  },
  brainpoolp256r1: {
    id: "brainpoolp256r1",
    bits: 256,
    coordBytes: 32,
    scalarBytes: 32,
    p: 0xa9fb57dba1eea9bc3e660a909d838d726e3bf623d52620282013481d1f6e5377n,
    a: 0x7d5a0975fc2c3057eef67530417affe7fb8055c126dc5c6ce94a4b44f330b5d9n,
    b: 0x26dc5c6ce94a4b44f330b5d9bbd77cbf958416295cf7e1ce6bccdc18ff8c07b6n,
    n: 0xa9fb57dba1eea9bc3e660a909d838d718c397aa3b561a6f7901e0e82974856a7n,
    h: 1n,
    gx: 0x8bd2aeb9cb7e57cb2c4b482ffc81b7afb9de27e1e3bd23c23a4453bd9ace3262n,
    gy: 0x547ef835c3dac4fd97f8461a14611dc9c27745132ded8e545c1d54c72f046997n,
    h2cMap: "sswu",
  },
  "ss-36": {
    id: "ss-36",
    bits: 36,
    coordBytes: 5,
    scalarBytes: 5,
    p: 0x3ffffff373n,
    a: 1n,
    b: 0n,
    n: 0xffffffcddn,
    h: 4n,
    gx: 0x5n,
    gy: 0x12ef4e02f8n,
    h2cMap: "svdw",
  },
  "ss-52": {
    id: "ss-52",
    bits: 52,
    coordBytes: 7,
    scalarBytes: 7,
    p: 0x3ffffffffffac3n,
    a: 1n,
    b: 0n,
    n: 0xffffffffffeb1n,
    h: 4n,
    gx: 0x6n,
    gy: 0x12bd3ad70c8a42n,
    h2cMap: "svdw",
  },
  "ss-68": {
    id: "ss-68",
    bits: 60,
    coordBytes: 9,
    scalarBytes: 8,
    p: 0xc9a5eb21bf1ad0167n,
    a: 1n,
    b: 0n,
    n: 0x0eefd8873d903557n,
    h: 216n,
    gx: 0x19n,
    gy: 0x5ff68a210bab86a18n,
    h2cMap: "svdw",
  },
  "ss-128": {
    id: "ss-128",
    bits: 126,
    coordBytes: 16,
    scalarBytes: 16,
    p: 0x91e871f6ce770231df3fcc62d6ef8a9bn,
    a: 1n,
    b: 0n,
    n: 0x247a1c7db39dc08c77cff318b5bbe2a7n,
    h: 4n,
    gx: 0xbn,
    gy: 0x144770100b24a018c5569eb310504222n,
    h2cMap: "svdw",
  },
  "ss-192": {
    id: "ss-192",
    bits: 190,
    coordBytes: 24,
    scalarBytes: 24,
    p: 0xa51058bcd34160fc58257cbb0a1d6caa51175124e9fb106bn,
    a: 1n,
    b: 0n,
    n: 0x2944162f34d0583f16095f2ec2875b2a9445d4493a7ec41bn,
    h: 4n,
    gx: 0xan,
    gy: 0x1166767a3f18f3918c41770a3011b094e97ad0fbd9bb6baen,
    h2cMap: "svdw",
  },
  // Supersingular k=2 pairing curve with SHA-256 NUMS 224-bit prime p (448-bit GF(p^2)):
  // top 224 bits of SHA-256("ecdlp.live:ss-224:prime:v1") with MSB=1 and p = 3 (mod 4), stepped +51416
  // until both p and n = (p + 1) / 4 are prime.
  "ss-224": {
    id: "ss-224",
    bits: 222,
    coordBytes: 28,
    scalarBytes: 28,
    p: 0xb58d5eb90ae6ae40242a7206f06e0fc53ed251897ca7a10c8a91a81bn,
    a: 1n,
    b: 0n,
    n: 0x2d6357ae42b9ab90090a9c81bc1b83f14fb494625f29e84322a46a07n,
    h: 4n,
    gx: 0x5n,
    gy: 0x5161daf40de37b5bb1827faa1c7fffd6a9bab585ad352e172d33e5f3n,
    h2cMap: "svdw",
  },
  "ss-256": {
    id: "ss-256",
    bits: 254,
    coordBytes: 32,
    scalarBytes: 32,
    p: 0xaf3284467eae6496fafdf4d5083dd823803c95d4be09905c5002cfd9e54d458bn,
    a: 1n,
    b: 0n,
    n: 0x2bcca1119fab9925bebf7d35420f7608e00f25752f8264171400b3f679535163n,
    h: 4n,
    gx: 0x5n,
    gy: 0x64929ddd8aad8db897b103b93d1ce2142f4d012a7dbafa78d193b0728d79df3en,
    h2cMap: "svdw",
  },
  "mnt4-126": {
    id: "mnt4-126",
    bits: 126,
    coordBytes: 16,
    scalarBytes: 16,
    p: 0x33596ba8606bb014d1f9f66e65d97751n,
    a: 0x33596ba8606bb014d1f9f66e65d9774en,
    b: 0x229a572ee5271aecdb2b04ac17a13bb9n,
    n: 0x33596ba8606bb01544a140ea0926d901n,
    h: 1n,
    gx: 0x4n,
    gy: 0x19e86a464e2088c96dec50506c955514n,
    h2cMap: "sswu",
  },
  // Ordinary MNT6 k=6 prime-order (h=1) curve (CM D=19587 = 3*6529, x0 = 0x1e926b8543b71a79,
  // p = 4*x0^2 + 1 = 5 mod 8, p = 2 mod 7 so K_{3,7} inert, (-2*x0/p) = -1, r = p + 2*x0 prime)
  "mnt6-124": {
    id: "mnt6-124",
    bits: 124,
    coordBytes: 16,
    scalarBytes: 16,
    p: 0x0e9a93c834234c2431400a30c6eb34c5n,
    a: 0x073d4d36b842b49dd347b163ba234c45n,
    b: 0x04d388cf2581cdbe8cda76427c17882en,
    n: 0x0e9a93c834234c246e64e13b4e5969b7n,
    h: 1n,
    gx: 0x5n,
    gy: 0x0648a382f6f3d6663018f19f0a027c24n,
    h2cMap: "sswu",
  },
  "ss-320": {
    id: "ss-320",
    bits: 318,
    coordBytes: 40,
    scalarBytes: 40,
    p: 0xe2af2849c7f34136bc504ee7c6df83c25199bc51672ef7e662e8a69d24194c40ffa0eb2faa743df3n,
    a: 1n,
    b: 0n,
    n: 0x38abca1271fcd04daf1413b9f1b7e0f094666f1459cbbdf998ba29a7490653103fe83acbea9d0f7dn,
    h: 4n,
    gx: 0x6n,
    gy: 0x5af0f2681583b15ffdb56ef4a3aff97c00702e698634cc9caa05c19026c34df4bdca77ae3fab4676n,
    h2cMap: "svdw",
  },
  "cp3-240": {
    id: "cp3-240",
    bits: 118,
    coordBytes: 30,
    scalarBytes: 15,
    p: 0xbaca1639f4241c52b76306849f4c38f5fdc91c3ca837de60c77b984ce283n,
    a: 0xbaca1639f4241c52b76306849f4c38f5fdc91c3ca837de60c77b984ce260n,
    b: 0x62n,
    n: 0x2f785d58139ba7a7da292704123d69n,
    h: 0x3ef543e4f5d9f4197dd10d3e3d2c218n,
    gx: 0xacc83d8fc322df37f2ed02576a3c04c0a00bc8e343a9f371d1ac982ec78en,
    gy: 0x0b257e05e4f87387b8ac1f9f91605c4f4c1d89d87d2382263b1c64304793n,
    h2cMap: "sswu",
  },
  "mnt6-159": {
    id: "mnt6-159",
    bits: 158,
    coordBytes: 20,
    scalarBytes: 20,
    p: 0x6da035d6c365b49575d31c38205468fcfd6a65c5n,
    a: 0x4d435d10b8eab42c337b0a012a9ad2d823d4c2e8n,
    b: 0x4279bf796017095e72b303eed8b24b7685f83749n,
    n: 0x248abc9cebcc918727469694bc7f6b835b34c6fdn,
    h: 3n,
    gx: 0x28c5dff9f2eae5a3128e58ef8bce65919c57ca03n,
    gy: 0x4c9eceef2b7dda7dea5633be072f7c39673cb8acn,
    h2cMap: "sswu",
  },
  "ss-384": {
    id: "ss-384",
    bits: 382,
    coordBytes: 48,
    scalarBytes: 48,
    p: 0xbaec132c88743609ff6b1efa5bd37a5e2db0d1668e9e29d1cacaa4b0db95460c0de5ca65547e047d5a7c7ebb7431238bn,
    a: 1n,
    b: 0n,
    n: 0x2ebb04cb221d0d827fdac7be96f4de978b6c3459a3a78a7472b2a92c36e5518303797299551f811f569f1faedd0c48e3n,
    h: 4n,
    gx: 0x4n,
    gy: 0x27cc58d0b2b6f0ef1e7b37ca08eb4b342d81f3f2cf9670736e87ce747e8c9a547382ab5d6e82546290e932ebcb5b2e7fn,
    h2cMap: "svdw",
  },
  "bn-96": {
    id: "bn-96",
    bits: 96,
    coordBytes: 12,
    scalarBytes: 12,
    p: 0x800edc33324abaad30caa07bn,
    a: 0n,
    b: 3n,
    n: 0x800edc33324a059dbcf2a185n,
    h: 1n,
    gx: 1n,
    gy: 2n,
    h2cMap: "svdw",
  },
  // Barreto-Lynn-Scott k=12 stepping stone (y^2 = x^3 + 4, SHA-256 NUMS seed u = 0x73310b6c,
  // 184-bit p = 7 mod 12, 124-bit prime r = u^4 - u^2 + 1, cofactor h = (u-1)^2/3, G1 = [h](3, y_min))
  "bls12-184": {
    id: "bls12-184",
    bits: 124,
    coordBytes: 23,
    scalarBytes: 16,
    p: 0xb551a9c27acd335b8b8e94ab0bb5d9923dd44d82589c4fn,
    a: 0n,
    b: 4n,
    n: 0x0a7e999cce302f6ff19cd85de7627b71n,
    h: 0x1147088d2b281f93n,
    gx: 0x94a6a017efa689d2f46948f928a1cfa6492077c843f6ean,
    gy: 0x0fe45b7f3727ef4a4529787e7520947fcd77cc6a37c0b2n,
    h2cMap: "svdw",
  },
  "bn-128": {
    id: "bn-128",
    bits: 128,
    coordBytes: 16,
    scalarBytes: 16,
    p: 0x800035859fb80c906d94fd828a58b687n,
    a: 0n,
    b: 3n,
    n: 0x800035859fb80c8fb88fe477193955c1n,
    h: 1n,
    gx: 1n,
    gy: 2n,
    h2cMap: "svdw",
  },
  // Supersingular k=2 (y^2 = x^3 + x, SHA-512 NUMS ctr=35404, 512b p = 3 mod 8, 510b n, h=4, 1,024b GF(p^2))
  "ss-512": {
    id: "ss-512",
    bits: 510,
    coordBytes: 64,
    scalarBytes: 64,
    p: 0xb37b0f66791cecccab01f7a0339b81ef06870b10af4ad39bfc72ec66ba83e158cc1dee19f691a4a703ae0c117ff472aed89b2d738cf40399c26210aee9dcb5dbn,
    a: 1n,
    b: 0n,
    n: 0x2cdec3d99e473b332ac07de80ce6e07bc1a1c2c42bd2b4e6ff1cbb19aea0f85633077b867da46929c0eb83045ffd1cabb626cb5ce33d00e67098842bba772d77n,
    h: 4n,
    gx: 9n,
    gy: 0x0024213b934383fa702f5693c9bf645702d72c4e1e2f67ae112c36e72cdb42cdd644ea31e57a9f3624eccd5f936e25b6ab426976a0b32571bfd59ba6c1c95498n,
    h2cMap: "svdw-sha512",
  },
  // Canonical retired libsnark / ark-mnt4-298 pairing-friendly cycle curve (Ben-Sasson et al. 2014, k=4)
  "mnt4-298": {
    id: "mnt4-298",
    bits: 298,
    coordBytes: 38,
    scalarBytes: 38,
    p: 0x3bcf7bcd473a266249da7b0548ecaeec9635d1330ea41a9e35e51200e12c90cd65a71660001n,
    a: 2n,
    b: 0x3545a27639415585ea4d523234fc3edd2a2070a085c7b980f4e9cd21a515d4b0ef528ec0fd5n,
    n: 0x3bcf7bcd473a266249da7b0548ecaeec9635cf44194fb494c07925d6ad3bb4334a400000001n,
    h: 1n,
    gx: 0x7a2caf82a1ba85213fe6ca3875aee86aba8f73d69060c4079492b948dea216b5b9c8d2af46n,
    gy: 0x2db619461cc82672f7f159fec2e89d0148dcc9862d36778c1afd96a71e29cba48e710a48ab2n,
    h2cMap: "sswu",
  },
  // Barreto-Lynn-Scott k=12 stepping stone (y^2 = x^3 + 4, SHA-256 NUMS seed x = 0x77a11f9b687,
  // 256-bit p = 3 mod 4, 172-bit prime r = x^4 - x^2 + 1, cofactor h = (x-1)^2/3, G1 = [h](6, y_min))
  "bls12-256": {
    id: "bls12-256",
    bits: 172,
    coordBytes: 32,
    scalarBytes: 22,
    p: 0xe37b46f4f7d348d1dd4c71fc5b0f54ed7e62ce5f08bf6aa9341bb2dbc44ee2d3n,
    a: 0n,
    b: 4n,
    n: 0xc3527c06dcef95cfe3619d6fd4794b9933905316431n,
    h: 0x12a2659915788374ef9a0cn,
    gx: 0x64d3dc3ead5f79cc6e02e79c06fe658eb4b85e0c0f5c2f1f30fbd76d542e14cen,
    gy: 0x9fd73484e8bbd18651dd896f06524e38b2a47de4d204f59a6788592cc394eb0cn,
    h2cMap: "svdw",
  },
  bn254: {
    id: "bn254",
    bits: 254,
    coordBytes: 32,
    scalarBytes: 32,
    p: 0x30644e72e131a029b85045b68181585d97816a916871ca8d3c208c16d87cfd47n,
    a: 0n,
    b: 3n,
    n: 0x30644e72e131a029b85045b68181585d2833e84879b9709143e1f593f0000001n,
    h: 1n,
    gx: 1n,
    gy: 2n,
    h2cMap: "svdw",
  },
  "bls12-381": {
    id: "bls12-381",
    bits: 255,
    coordBytes: 48,
    scalarBytes: 32,
    p: 0x1a0111ea397fe69a4b1ba7b6434bacd764774b84f38512bf6730d2a0f6b0f6241eabfffeb153ffffb9feffffffffaaabn,
    a: 0n,
    b: 4n,
    n: 0x73eda753299d7d483339d80809a1d80553bda402fffe5bfeffffffff00000001n,
    h: 0x396c8c005555e1568c00aaab0000aaabn,
    gx: 0x17f1d3a73197d7942695638c4fa9ac0fc3688c4f9774b905a14e3a3f171bac586c55e83ff97a1aeffb3af00adb22c6bbn,
    gy: 0x08b3f481e3aaa0f1a09e30ed741d8ae4fcf5e095d5d00af600db18cb2c04b3edd03cc744a2888ae40caa232946c5e7e1n,
    h2cMap: "bls12-381-g1",
  },
  // Canonical BLS24-509-SNARK k=24 pairing-friendly curve (El Housni-Guillevic ePrint 2020/1159 / 2022/586,
  // seed u = 0x811e000000001 = 2^51 + 2^44 + 2^41 - 2^37 + 1, y^2 = x^3 + 1, 509b p, 409b r, h = (u-1)^2/3)
  "bls24-509": {
    id: "bls24-509",
    bits: 409,
    coordBytes: 64,
    scalarBytes: 52,
    p: 0x17452a017cbdd682a502a1e13a9d671d27958eecd2c33c3a36c2ade221d9b956bea4f49b2b5ee7d7d72ad20065dcb2b8e9ca0015b5152c00000811e000000001n,
    a: 0n,
    b: 1n,
    n: 0x1126e414a831633d70af7cd00e285569ef5e4e2c86f03f25ae6c7e77eb5cf329b0f3a2b9dc60598af7558000020478000000001n,
    h: 0x15b5152c000000000000000000n,
    gx: 0x95b9e9feb9f982b4ca0ca585bfa9520f5221bb84b5d8912c723a10ea287128232a41ed47f17bb8c479a7b41cdd082b7b18e522f4c4bb4bbf80ecd0121e42f19n,
    gy: 0x137272dfe54a45bdc9e39fba20a1a786e0b072d7fa05da45cf93d0e03e81043f7cd047ba14871aafdab4b910f33e917f0085f5679d11e2e3b5acfa2e350305dbn,
    h2cMap: "svdw-sha512",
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
  if (curveId === "fourq") {
    return {
      standard: "FourQlib / Costello-Longa (2015)",
      shortLabel: "FourQ compressed (32B)",
      formatFormula: "LE(y0, 16B) || LE(y1, 16B) with msb126(x) in bit 255",
      explanation:
        "32-byte little-endian GF(p²) Edwards y-coordinate (y = y0 + y1·i, p = 2¹²⁷ - 1, bit 127 = 0, y0 < p, y1 < p) with bit 255 holding bit 126 of x0 (or x1 if x0 = 0), matching Microsoft FourQlib encode/decode. Strict verification also enforces prime-order subgroup membership ([N]Q = O) and 0 <= S < N.",
      compressedBytes: 32,
      uncompressedBytes: null,
    };
  }
  if (curveId === "ed25519") {
    return {
      standard: "RFC 8032 §5.1.2",
      shortLabel: "RFC 8032 compressed (32B)",
      formatFormula: "LE(y) with sign(x) in bit 255",
      explanation:
        "Single 32-byte little-endian Edwards y-coordinate with the parity of x packed into the top bit, per RFC 8032 §5.1.2. Also shown below as the birational X25519 Montgomery u-coordinate (RFC 7748 §4.1).",
      compressedBytes: 32,
      uncompressedBytes: null,
    };
  }
  if (curveId === "ed448") {
    return {
      standard: "RFC 8032 §5.2.2",
      shortLabel: "RFC 8032 compressed (57B)",
      formatFormula: "LE(y) with sign(x) in bit 455",
      explanation:
        "Single 57-byte little-endian Edwards448 y-coordinate with the parity of x packed into the top bit, per RFC 8032 §5.2.2. Also shown below as the 4-isogenous X448 Montgomery u-coordinate (RFC 7748 §4.2, 56B LE).",
      compressedBytes: 57,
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
  hash: "SHA-256" | "SHA-384" | "SHA-512" | "SHAKE256";
  map: "SSWU" | "SSWU + 3-isogeny" | "SSWU + 11-isogeny" | "SVDW" | "Elligator 2";
  L: number;
  zSigned: number | string;
  rfcSection: string;
}

/** Canonical RFC 9380 hash-to-curve suite parameters across all 40 curves (exact Rust <-> TS parity). */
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
  "eccp-109": {
    suiteId: "ECCp109_XMD:SHA-256_SSWU_RO_",
    dst: "ECDLP.LIVE-V1-with-ECCp109_XMD:SHA-256_SSWU_RO_",
    hash: "SHA-256",
    map: "SSWU",
    L: 30,
    zSigned: 3,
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
  curve125: {
    suiteId: "CURVE125_XMD:SHA-256_SSWU_RO_",
    dst: "ECDLP.LIVE-V1-with-CURVE125_XMD:SHA-256_SSWU_RO_",
    hash: "SHA-256",
    map: "SSWU",
    L: 32,
    zSigned: -2,
    rfcSection: "RFC 9380 §6.6.2",
  },
  "eccp-131": {
    suiteId: "ECCp131_XMD:SHA-256_SSWU_RO_",
    dst: "ECDLP.LIVE-V1-with-ECCp131_XMD:SHA-256_SSWU_RO_",
    hash: "SHA-256",
    map: "SSWU",
    L: 33,
    zSigned: 6,
    rfcSection: "RFC 9380 §6.6.2",
  },
  secp144k1: {
    suiteId: "secp144k1_XMD:SHA-256_SVDW_RO_",
    dst: "ECDLP.LIVE-V1-with-secp144k1_XMD:SHA-256_SVDW_RO_",
    hash: "SHA-256",
    map: "SVDW",
    L: 34,
    zSigned: -1,
    rfcSection: "RFC 9380 §6.6.1",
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
  fourq: {
    suiteId: "FOURQ_XMD:SHA-512_ELL2_RO_",
    dst: "ECDLP.LIVE-V1-with-FOURQ_XMD:SHA-512_ELL2_RO_",
    hash: "SHA-512",
    map: "Elligator 2",
    L: 32,
    zSigned: "2+i",
    rfcSection: "RFC 9380 §6.7.1",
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
  brainpoolp256r1: {
    suiteId: "BRAINPOOLP256R1_XMD:SHA-256_SSWU_RO_",
    dst: "ECDLP.LIVE-V1-with-BRAINPOOLP256R1_XMD:SHA-256_SSWU_RO_",
    hash: "SHA-256",
    map: "SSWU",
    L: 48,
    zSigned: -2,
    rfcSection: "RFC 9380 §6.6.2",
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
  ed448: {
    suiteId: "edwards448_XOF:SHAKE256_ELL2_RO_",
    dst: "ECDLP.LIVE-V1-with-edwards448_XOF:SHAKE256_ELL2_RO_",
    hash: "SHAKE256",
    map: "Elligator 2",
    L: 84,
    zSigned: -1,
    rfcSection: "RFC 9380 §8.6",
  },
  p521: {
    suiteId: "P521_XMD:SHA-512_SSWU_RO_",
    dst: "ECDLP.LIVE-V1-with-P521_XMD:SHA-512_SSWU_RO_",
    hash: "SHA-512",
    map: "SSWU",
    L: 98,
    zSigned: -4,
    rfcSection: "RFC 9380 §8.4",
  },
  "ss-36": {
    suiteId: "SS36_XMD:SHA-256_SVDW_RO_",
    dst: "ECDLP.LIVE-V1-with-SS36_XMD:SHA-256_SVDW_RO_",
    hash: "SHA-256",
    map: "SVDW",
    L: 21,
    zSigned: -1,
    rfcSection: "RFC 9380 §6.6.1",
  },
  "ss-52": {
    suiteId: "SS52_XMD:SHA-256_SVDW_RO_",
    dst: "ECDLP.LIVE-V1-with-SS52_XMD:SHA-256_SVDW_RO_",
    hash: "SHA-256",
    map: "SVDW",
    L: 23,
    zSigned: -1,
    rfcSection: "RFC 9380 §6.6.1",
  },
  "ss-68": {
    suiteId: "SS68_XMD:SHA-256_SVDW_RO_",
    dst: "ECDLP.LIVE-V1-with-SS68_XMD:SHA-256_SVDW_RO_",
    hash: "SHA-256",
    map: "SVDW",
    L: 25,
    zSigned: 1,
    rfcSection: "RFC 9380 §6.6.1",
  },
  "ss-128": {
    suiteId: "SS128_XMD:SHA-256_SVDW_RO_",
    dst: "ECDLP.LIVE-V1-with-SS128_XMD:SHA-256_SVDW_RO_",
    hash: "SHA-256",
    map: "SVDW",
    L: 32,
    zSigned: 4,
    rfcSection: "RFC 9380 §6.6.1",
  },
  "ss-192": {
    suiteId: "SS192_XMD:SHA-256_SVDW_RO_",
    dst: "ECDLP.LIVE-V1-with-SS192_XMD:SHA-256_SVDW_RO_",
    hash: "SHA-256",
    map: "SVDW",
    L: 40,
    zSigned: -3,
    rfcSection: "RFC 9380 §6.6.1",
  },
  "ss-224": {
    suiteId: "SS224_XMD:SHA-256_SVDW_RO_",
    dst: "ECDLP.LIVE-V1-with-SS224_XMD:SHA-256_SVDW_RO_",
    hash: "SHA-256",
    map: "SVDW",
    L: 44,
    zSigned: 3,
    rfcSection: "RFC 9380 §6.6.1",
  },
  "ss-256": {
    suiteId: "SS256_XMD:SHA-256_SVDW_RO_",
    dst: "ECDLP.LIVE-V1-with-SS256_XMD:SHA-256_SVDW_RO_",
    hash: "SHA-256",
    map: "SVDW",
    L: 48,
    zSigned: -1,
    rfcSection: "RFC 9380 §6.6.1",
  },
  "mnt4-126": {
    suiteId: "MNT4126G1_XMD:SHA-256_SSWU_RO_",
    dst: "ECDLP.LIVE-V1-with-MNT4126G1_XMD:SHA-256_SSWU_RO_",
    hash: "SHA-256",
    map: "SSWU",
    L: 32,
    zSigned: -7,
    rfcSection: "RFC 9380 §6.6.2",
  },
  "mnt6-124": {
    suiteId: "MNT6124G1_XMD:SHA-256_SSWU_RO_",
    dst: "ECDLP.LIVE-V1-with-MNT6124G1_XMD:SHA-256_SSWU_RO_",
    hash: "SHA-256",
    map: "SSWU",
    L: 32,
    zSigned: 6,
    rfcSection: "RFC 9380 §6.6.2",
  },
  "ss-320": {
    suiteId: "SS320_XMD:SHA-256_SVDW_RO_",
    dst: "ECDLP.LIVE-V1-with-SS320_XMD:SHA-256_SVDW_RO_",
    hash: "SHA-256",
    map: "SVDW",
    L: 56,
    zSigned: -1,
    rfcSection: "RFC 9380 §6.6.1",
  },
  "cp3-240": {
    suiteId: "CP3240G1_XMD:SHA-256_SSWU_RO_",
    dst: "ECDLP.LIVE-V1-with-CP3240G1_XMD:SHA-256_SSWU_RO_",
    hash: "SHA-256",
    map: "SSWU",
    L: 48,
    zSigned: -4,
    rfcSection: "RFC 9380 §6.6.2",
  },
  "mnt6-159": {
    suiteId: "MNT6159G1_XMD:SHA-256_SSWU_RO_",
    dst: "ECDLP.LIVE-V1-with-MNT6159G1_XMD:SHA-256_SSWU_RO_",
    hash: "SHA-256",
    map: "SSWU",
    L: 36,
    zSigned: 5,
    rfcSection: "RFC 9380 §6.6.2",
  },
  "ss-384": {
    suiteId: "SS384_XMD:SHA-256_SVDW_RO_",
    dst: "ECDLP.LIVE-V1-with-SS384_XMD:SHA-256_SVDW_RO_",
    hash: "SHA-256",
    map: "SVDW",
    L: 64,
    zSigned: 1,
    rfcSection: "RFC 9380 §6.6.1",
  },
  "bn-96": {
    suiteId: "BN96G1_XMD:SHA-256_SVDW_RO_",
    dst: "ECDLP.LIVE-V1-with-BN96G1_XMD:SHA-256_SVDW_RO_",
    hash: "SHA-256",
    map: "SVDW",
    L: 28,
    zSigned: 1,
    rfcSection: "RFC 9380 §6.6.1",
  },
  "bls12-184": {
    suiteId: "BLS12184G1_XMD:SHA-256_SVDW_RO_",
    dst: "ECDLP.LIVE-V1-with-BLS12184G1_XMD:SHA-256_SVDW_RO_",
    hash: "SHA-256",
    map: "SVDW",
    L: 39,
    zSigned: 3,
    rfcSection: "RFC 9380 §6.6.1",
  },
  "bn-128": {
    suiteId: "BN128G1_XMD:SHA-256_SVDW_RO_",
    dst: "ECDLP.LIVE-V1-with-BN128G1_XMD:SHA-256_SVDW_RO_",
    hash: "SHA-256",
    map: "SVDW",
    L: 32,
    zSigned: 1,
    rfcSection: "RFC 9380 §6.6.1",
  },
  "ss-512": {
    suiteId: "SS512_XMD:SHA-512_SVDW_RO_",
    dst: "ECDLP.LIVE-V1-with-SS512_XMD:SHA-512_SVDW_RO_",
    hash: "SHA-512",
    map: "SVDW",
    L: 96,
    zSigned: -3,
    rfcSection: "RFC 9380 §6.6.1",
  },
  "mnt4-298": {
    suiteId: "MNT4298G1_XMD:SHA-256_SSWU_RO_",
    dst: "ECDLP.LIVE-V1-with-MNT4298G1_XMD:SHA-256_SSWU_RO_",
    hash: "SHA-256",
    map: "SSWU",
    L: 54,
    zSigned: 31,
    rfcSection: "RFC 9380 §6.6.2",
  },
  "bls12-256": {
    suiteId: "BLS12256G1_XMD:SHA-256_SVDW_RO_",
    dst: "ECDLP.LIVE-V1-with-BLS12256G1_XMD:SHA-256_SVDW_RO_",
    hash: "SHA-256",
    map: "SVDW",
    L: 48,
    zSigned: -3,
    rfcSection: "RFC 9380 §6.6.1",
  },
  bn254: {
    suiteId: "BN254G1_XMD:SHA-256_SVDW_RO_",
    dst: "ECDLP.LIVE-V1-with-BN254G1_XMD:SHA-256_SVDW_RO_",
    hash: "SHA-256",
    map: "SVDW",
    L: 48,
    zSigned: 1,
    rfcSection: "RFC 9380 §6.6.1",
  },
  "bls12-381": {
    suiteId: "BLS12381G1_XMD:SHA-256_SSWU_RO_",
    dst: "ECDLP.LIVE-V1-with-BLS12381G1_XMD:SHA-256_SSWU_RO_",
    hash: "SHA-256",
    map: "SSWU + 11-isogeny",
    L: 64,
    zSigned: 11,
    rfcSection: "RFC 9380 §8.8.1",
  },
  "bls24-509": {
    suiteId: "BLS24509G1_XMD:SHA-512_SVDW_RO_",
    dst: "ECDLP.LIVE-V1-with-BLS24509G1_XMD:SHA-512_SVDW_RO_",
    hash: "SHA-512",
    map: "SVDW",
    L: 96,
    zSigned: 1,
    rfcSection: "RFC 9380 §6.6.1",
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

/**
 * Conservative server-side moderation filter for unambiguous severe slurs and
 * hate speech, resilient to case changes, separator insertion, repeated
 * characters, and common leetspeak/homoglyph substitutions.
 * Checked on public submission writes (handle, optional binding, client_meta)
 * so abusive strings are rejected before storage or transparency logging.
 */
const AUTO_ANON_HANDLE_REGEX = /^anon_[0-9a-f]{8}$/;
const PURE_HEX_DIGEST_REGEX = /^[0-9a-f]{32,256}$/i;

const CORE_SLUR_PATTERNS: readonly RegExp[] = [
  // Anti-Black
  /n+(?:i+|l)(?:g|[69]){2,}/,
  /n+(?:i+|l)g+a+(?:s|z|h|$)/,
  /n+g{2,}[ea]*r+/,
  /(?<!monte)n+e+g+r+o+/,
  /j+i+g+a+b+o{2,}/,
  /p+o+r+c+h+m+o+n+k+e+y/,
  /p+i+c+k+a+n+i+n+n+y/,
  /g+o+l+l+i+w+o+g/,
  /k+a+f{2,}[ie]+r+/,
  /s+a+n+d+n+(?:i+|l)g+/,
  // Anti-LGBTQ+
  /f+a+(?:g|[69]){2,}/,
  /f+a+g+(?:o+t|i+t|e+t)/,
  /(?<!pol)(?<!pa)t+r+o{2,}n+s?/,
  /t+r+a+n{2,}(?:y|i+e+s?)/,
  // Anti-Semitic / Nazi / white supremacist
  /h+i+t+l+e+r+/,
  /s+i+e+g+h+e+i+l+/,
  /h+e+i+l+h+i+t+l+e+r/,
  /w+h+i+t+e+p+o+w+e+r/,
  /g+a+s+t+h+e+j+e+w/,
  // Anti-Asian / Hispanic / Arab / South Asian / Indigenous
  /c+h+(?:i+|l)n+k+/,
  /w+e+t+b+a+c+k+/,
  /b+e+a+n+e+r+s?(?:$|[^a-z])/,
  /r+a+g+h+e+a+d+/,
  /t+o+w+e+l+h+e+a+d+/,
  /c+a+m+e+l+j+o+c+k+e+y/,
  /z+i+p+p+e+r+h+e+a+d+/,
  /c+h+i+n+a+m+[ae]+n/,
  /p+a+j+e{2,}t+/,
  /r+e+d+s+k+i+n+/,
  // Ableist
  /r+e+t+a+r+d+/,
];

const SHORT_SLUR_PATTERNS: readonly RegExp[] = [
  /f+a+g+(?:s|z|$)/,
  /k+(?:[iy]+|l)k+e+s?/,
  /(?<!ashke)(?<!phe)n+a+z+i+/,
  /g+o{2,}k+s?(?:$|[^a-z])/,
  /(?<!van)d+y+k+e+s?(?:$|[^a-z])/,
  /(?<!s)c+u+n+t+/,
  /d+a+r+k+i+e+s?(?:$|[^a-z])/,
];

const TOKEN_SLUR_PATTERNS: readonly RegExp[] = [
  /^f+a+g+s?$/,
  /^c+o{2,}n+s?$/,
  /^s+p+i+c+k?s?$/,
  /^p+a+k+i+s?$/,
  /^w+o+p+s?$/,
  /^h+e+e+b+s?$/,
  /^y+i+d+s?$/,
];

// Checked on high-entropy base64url bindings (>=32 chars with random mixed case)
// so cryptographic digests do not trigger accidental 4-char leetspeak collisions.
const STRICT_LONG_SLUR_PATTERNS: readonly RegExp[] = [
  /n+i+g{2,}(?:e+r|a+)/,
  /(?<!monte)n+e+g+r+o+/,
  /j+i+g+a+b+o{2,}/,
  /p+o+r+c+h+m+o+n+k+e+y/,
  /p+i+c+k+a+n+i+n+n+y/,
  /g+o+l+l+i+w+o+g/,
  /k+a+f{2,}[ie]+r+/,
  /s+a+n+d+n+i+g+/,
  /f+a+g{2,}[oie]t/,
  /(?<!pol)(?<!pa)t+r+o{2,}n+s?/,
  /t+r+a+n{2,}(?:y|i+e+s?)/,
  /h+i+t+l+e+r+/,
  /s+i+e+g+h+e+i+l+/,
  /h+e+i+l+h+i+t+l+e+r/,
  /w+h+i+t+e+p+o+w+e+r/,
  /g+a+s+t+h+e+j+e+w/,
  /c+h+i+n+k+/,
  /w+e+t+b+a+c+k+/,
  /r+a+g+h+e+a+d+/,
  /t+o+w+e+l+h+e+a+d+/,
  /c+a+m+e+l+j+o+c+k+e+y/,
  /z+i+p+p+e+r+h+e+a+d+/,
  /c+h+i+n+a+m+[ae]+n/,
  /p+a+j+e{2,}t+/,
  /r+e+d+s+k+i+n+/,
  /r+e+t+a+r+d+/,
];

function foldModerationChars(input: string): string {
  return input
    .toLowerCase()
    .replace(/0/g, "o")
    .replace(/[1!]/g, "i")
    .replace(/3/g, "e")
    .replace(/[4@]/g, "a")
    .replace(/[5$]/g, "s")
    .replace(/7/g, "t")
    .replace(/8/g, "b");
}

function looksLikeRandomBase64Commitment(raw: string): boolean {
  if (raw.length < 32) return false;
  let hasUpper = false;
  let hasLower = false;
  let hasDigit = false;
  let prevCase: number | null = null;
  let letterCount = 0;
  let caseFlips = 0;
  for (let i = 0; i < raw.length; i++) {
    const code = raw.charCodeAt(i);
    if (code >= 65 && code <= 90) {
      hasUpper = true;
      letterCount++;
      if (prevCase !== null && prevCase !== 1) caseFlips++;
      prevCase = 1;
    } else if (code >= 97 && code <= 122) {
      hasLower = true;
      letterCount++;
      if (prevCase !== null && prevCase !== 0) caseFlips++;
      prevCase = 0;
    } else if (code >= 48 && code <= 57) {
      hasDigit = true;
    }
  }
  if (!hasUpper || !hasLower || !hasDigit || letterCount < 20) return false;
  return caseFlips / (letterCount - 1) >= 0.3;
}

function hasBlockedSlur(raw: string, kind: "handle" | "binding" | "client_meta"): boolean {
  if (!raw) return false;
  if (kind === "handle" && AUTO_ANON_HANDLE_REGEX.test(raw)) return false;
  if (kind === "binding" && PURE_HEX_DIGEST_REGEX.test(raw)) return false;

  if (kind === "binding" && looksLikeRandomBase64Commitment(raw)) {
    const alphaCompact = raw.toLowerCase().replace(/[_-]+/g, "");
    return STRICT_LONG_SLUR_PATTERNS.some((rx) => rx.test(alphaCompact));
  }

  const rawTokens = raw.split(/[_\-.\s/,;:()]+/).filter(Boolean);
  for (const tok of rawTokens) {
    const lowerTok = tok.toLowerCase();
    if (lowerTok === "1488" || lowerTok === "kkk") return true;
    const foldedTok = foldModerationChars(tok);
    if (TOKEN_SLUR_PATTERNS.some((rx) => rx.test(foldedTok))) return true;
  }

  const compact = foldModerationChars(raw).replace(/[_\-.\s/,;:()]+/g, "");
  return (
    CORE_SLUR_PATTERNS.some((rx) => rx.test(compact)) ||
    SHORT_SLUR_PATTERNS.some((rx) => rx.test(compact))
  );
}

export function isBlockedHandle(handle: string): boolean {
  return hasBlockedSlur(handle, "handle");
}

export function isBlockedBinding(binding: string): boolean {
  return hasBlockedSlur(binding, "binding");
}

export function isBlockedClientMeta(clientMeta: string): boolean {
  return hasBlockedSlur(clientMeta, "client_meta");
}

export function validateHandle(handle: string): boolean {
  return HANDLE_REGEX.test(handle);
}

/**
 * Optional cryptographic identity binding / commitment string (case-preserving).
 * Allows 1..256 URL-safe base64url/hex characters ([A-Za-z0-9_-]):
 *   - Up to 1,024 bits of capacity in hex (256 hex chars) or 1,536 bits in base64url
 *   - Fits 512-bit digests (e.g. SHA-512 / SHA3-512 / BLAKE2b-512) or wider commitments
 *   - Never contains the '|' delimiter so canonical messages stay strictly injective.
 */
export const BINDING_MAX_LEN = 256;
export const BINDING_REGEX = /^[A-Za-z0-9_-]{1,256}$/;

export function validateBinding(binding: string): boolean {
  return BINDING_REGEX.test(binding);
}

/**
 * Parses an optional API `binding` field:
 * - `undefined`, `null`, or `""` -> `{ ok: true, value: null }` (backwards-compatible omitted binding)
 * - Valid `[A-Za-z0-9_-]{1,256}` string -> `{ ok: true, value: trimmed }` (case-preserved)
 * - Any other type or invalid characters/length -> `{ ok: false, error }`
 */
export function parseOptionalBinding(
  raw: unknown
): { ok: true; value: string | null } | { ok: false; error: string } {
  if (raw === undefined || raw === null) {
    return { ok: true, value: null };
  }
  if (typeof raw !== "string") {
    return {
      ok: false,
      error: "binding must be a string of 1–256 ASCII URL-safe characters ([A-Za-z0-9_-])",
    };
  }
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return { ok: true, value: null };
  }
  if (!validateBinding(trimmed)) {
    return {
      ok: false,
      error:
        "binding must be 1–256 ASCII URL-safe characters ([A-Za-z0-9_-]; hex or base64url, no spaces or '|')",
    };
  }
  return { ok: true, value: trimmed };
}

/**
 * Strictly validates hex-encoded signature or public-key input strings.
 * Allows optional `0x` prefix plus ASCII hex digits and whitespace/colons (for pasted byte strings).
 */
export const HEX_INPUT_REGEX = /^(?:0x)?[0-9a-fA-F\s:]+$/;

export function isValidHexInput(raw: string, maxLen = 512): boolean {
  const trimmed = raw.trim();
  if (trimmed.length === 0 || trimmed.length > maxLen) return false;
  if (!HEX_INPUT_REGEX.test(trimmed)) return false;
  const digits = trimmed.replace(/^0x/i, "").replace(/[\s:]+/g, "");
  return digits.length >= 2 && digits.length % 2 === 0;
}

/**
 * Sanitizes optional `client_meta` solver descriptions before storage or display.
 * Strips all control/newline chars, Unicode BiDi/zero-width overrides, and any HTML/XML/shell
 * metacharacters (< > " ' ` $ \ | & { } [ ] = ? !), keeping only printable ASCII metadata chars.
 */
export const CLIENT_META_MAX_LEN = 120;

export function sanitizeClientMeta(raw: unknown, maxLen = CLIENT_META_MAX_LEN): string | null {
  if (typeof raw !== "string") return null;
  const cleaned = raw
    // Strip ASCII C0/C1 controls + Unicode BiDi & zero-width invisible formatters
    .replace(/[\u0000-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, " ")
    // Strict printable ASCII allowlist for solver/hardware metadata
    .replace(/[^A-Za-z0-9 ._/+()\-:,;@]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLen)
    .trim();
  return cleaned.length > 0 ? cleaned : null;
}

export function canonicalMessage(
  curveId: CurveId,
  round: number,
  handle: string,
  binding?: string | null
): string {
  const b = typeof binding === "string" ? binding.trim() : "";
  return b.length > 0
    ? `ecdlp.live|v1|${curveId}|${round}|${handle}|${b}`
    : `ecdlp.live|v1|${curveId}|${round}|${handle}`;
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

export const OFFLINE_VALIDATION_MIN_SECURITY_BITS = 60;

/**
 * Returns true when a curve submission must enter offline validation quarantine
 * (`pending_validation`) before publishing to public leaderboards, Hall of Fame,
 * RSS feeds, or triggering canary alerts.
 */
export function requiresOfflineValidation(curveId: CurveId): boolean {
  const meta = getCurveMeta(curveId);
  return (
    meta.belowProductionLine ||
    meta.effectiveSecurityBits >= OFFLINE_VALIDATION_MIN_SECURITY_BITS
  );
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
