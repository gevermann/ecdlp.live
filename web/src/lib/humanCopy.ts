import type { CurveId } from "@worker/curves";

export type CurveTone =
  | "teal"
  | "forest"
  | "olive"
  | "ochre"
  | "amber"
  | "sienna"
  | "terracotta"
  | "copper"
  | "vermilion"
  | "cinnabar"
  | "carmine"
  | "garnet"
  | "rose"
  | "burgundy"
  | "plum"
  | "mulberry"
  | "amethyst"
  | "indigo"
  | "prussian";

/** Shared upper bound (in log2 effective classical ops) for vernier difficulty meters across both tracks. */
export const SHARED_LOG2_SCALE_MAX = 264;

export interface CurvePresentation {
  /** Primary curve name displayed first on every row and header */
  curveName: string;
  /** Distinct technical alias when helpful (omitted when redundant with name/bits) */
  specAlias: string | null;
  /** Concise secondary use-case / domain context */
  useCase: string;
  /** Short complexity band label */
  bandLabel: "Warm-up" | "Sprint" | "Marathon" | "Legacy" | "Production";
  /** Theme-aware CSS variable for WCAG AA mineral-pigment accent (day + night) */
  accent: string;
  /** Concrete daytime archival hex (for Canvas 2D share-card PNG export) */
  accentHex: string;
  /** Soft translucent wash used for subtle inline badges */
  tint: string;
  /** Distinct tinted band surface fill emphasizing difficulty tier */
  rowBg: string;
  /** Open-paper horizontal watercolor wash for ledger rows */
  rowWash: string;
  /** Subtle deeper hover wash for open-paper ledger rows */
  rowWashHover: string;
  /** Crisp border tint framing each difficulty band */
  rowBorder: string;
  /** Effective work label shown beside the log2 meter (pure power-of-two) */
  rhoShort: string;
  /** True when effective work is an asymptotic NFS/exTNFS estimate (prefixed with ~) */
  rhoApprox?: boolean;
  /** Effective classical log2 work on the shared /264 log scale across both tracks */
  log2Work: number;
  /** Pairing embedding degree k (shown on curve detail masthead, omitted on ladder) */
  embeddingDegree?: number;
  /** Optional pairing-front tooltip summary for ladder meter hover */
  secondaryFrontLabel?: string;
  /** Structured visual hardness comparison shown on asymmetric pairing curve pages */
  pairingComparison?: {
    groupBits: number;
    targetBits: number;
    targetLabel: string;
  };
  /** Compact mobile-safe context line that never truncates mid-word at 390px */
  mobileSummary: string;
}

function toneTokens(tone: CurveTone, accentHex: string) {
  return {
    accent: `var(--tone-${tone}-accent)`,
    accentHex,
    tint: `var(--tone-${tone}-tint)`,
    rowBg: `var(--tone-${tone}-bg)`,
    rowWash: `var(--tone-${tone}-wash)`,
    rowWashHover: `var(--tone-${tone}-wash-hover)`,
    rowBorder: `var(--tone-${tone}-border)`,
  };
}

export const CURVE_PRESENTATION: Record<CurveId, CurvePresentation> = {
  "ecdlp-36": {
    curveName: "ECDLP-36",
    specAlias: null,
    useCase: "In-browser WASM warm-up solver",
    mobileSummary: "In-browser WASM warm-up",
    bandLabel: "Warm-up",
    ...toneTokens("teal", "#0C635C"),
    rhoShort: "2¹⁸",
    log2Work: 18,
  },
  "ecdlp-52": {
    curveName: "ECDLP-52",
    specAlias: null,
    useCase: "In-browser WASM or native CPU solver",
    mobileSummary: "Browser WASM or native CPU",
    bandLabel: "Sprint",
    ...toneTokens("forest", "#166B3A"),
    rhoShort: "2²⁶",
    log2Work: 26,
  },
  "ecdlp-64": {
    curveName: "ECDLP-64",
    specAlias: null,
    useCase: "Multi-core CPU or GPU solver",
    mobileSummary: "Multi-core CPU or GPU",
    bandLabel: "Sprint",
    ...toneTokens("olive", "#2F6A1B"),
    rhoShort: "2³²",
    log2Work: 32,
  },
  "ecdlp-80": {
    curveName: "ECDLP-80",
    specAlias: null,
    useCase: "Single GPU / workstation marathon",
    mobileSummary: "Single GPU / workstation",
    bandLabel: "Marathon",
    ...toneTokens("ochre", "#7A5B00"),
    rhoShort: "2⁴⁰",
    log2Work: 40,
  },
  "ecdlp-96": {
    curveName: "ECDLP-96",
    specAlias: null,
    useCase: "Multi-GPU / cluster marathon",
    mobileSummary: "Multi-GPU / cluster",
    bandLabel: "Marathon",
    ...toneTokens("amber", "#944A00"),
    rhoShort: "2⁴⁸",
    log2Work: 48,
  },
  "eccp-109": {
    curveName: "ECCp-109",
    specAlias: "Certicom 1997",
    useCase: "Certicom Level I challenge · 2002 record on ~10,000 PCs",
    mobileSummary: "Certicom 1997 (2002 record, 549d)",
    bandLabel: "Legacy",
    ...toneTokens("sienna", "#9B4205"),
    rhoShort: "2⁵⁴",
    log2Work: 54,
  },
  secp112r1: {
    curveName: "secp112r1",
    specAlias: "SEC 2",
    useCase: "Cluster benchmark · 2009 record on 200 PS3s",
    mobileSummary: "Cluster benchmark (2009 PS3 record)",
    bandLabel: "Legacy",
    ...toneTokens("terracotta", "#A03B0B"),
    rhoShort: "2⁵⁶",
    log2Work: 56,
  },
  curve125: {
    curveName: "Curve125",
    specAlias: "p = 2¹²⁵ − 9",
    useCase: "Montgomery / Edwards NUMS curve (A = 163634, h = 4)",
    mobileSummary: "Montgomery / Edwards NUMS (h = 4)",
    bandLabel: "Legacy",
    ...toneTokens("copper", "#A2350D"),
    rhoShort: "~2⁶¹",
    rhoApprox: true,
    log2Work: 61,
  },
  "eccp-131": {
    curveName: "ECCp-131",
    specAlias: "Certicom 1997",
    useCase: "Certicom Level I challenge · unsolved in public literature",
    mobileSummary: "Certicom 1997 (unsolved challenge)",
    bandLabel: "Legacy",
    ...toneTokens("vermilion", "#A32C12"),
    rhoShort: "2⁶⁵",
    log2Work: 65,
  },
  secp144k1: {
    curveName: "secp144k1",
    specAlias: "Koblitz GLV",
    useCase: "Prime-field Koblitz y² = x³ + 7 (p = 2¹⁴⁴ − 1869, order-3 GLV)",
    mobileSummary: "Koblitz y² = x³ + 7 (GLV)",
    bandLabel: "Legacy",
    ...toneTokens("cinnabar", "#A12517"),
    rhoShort: "~2⁷¹",
    rhoApprox: true,
    log2Work: 71,
  },
  p160: {
    curveName: "P-160",
    specAlias: "secp160r1",
    useCase: "Historic SEC 2 160-bit curve",
    mobileSummary: "Historic 160-bit SEC 2 curve",
    bandLabel: "Legacy",
    ...toneTokens("carmine", "#9D1E1D"),
    rhoShort: "2⁸⁰",
    log2Work: 80,
  },
  p192: {
    curveName: "P-192",
    specAlias: "NIST secp192r1",
    useCase: "Retired NIST TLS curve",
    mobileSummary: "Retired NIST TLS curve",
    bandLabel: "Legacy",
    ...toneTokens("garnet", "#9A1920"),
    rhoShort: "2⁹⁶",
    log2Work: 96,
  },
  fourq: {
    curveName: "FourQ",
    specAlias: "Costello-Longa · h=392",
    useCase: "Twisted Edwards Q-curve over GF((2¹²⁷ − 1)²), 4D GLV-GLS",
    mobileSummary: "GF(p²) Q-curve · 4D GLV-GLS · SchnorrQ",
    bandLabel: "Production",
    ...toneTokens("garnet", "#88162B"),
    rhoShort: "~2¹²²",
    rhoApprox: true,
    log2Work: 122,
  },
  ed25519: {
    curveName: "Ed25519 / X25519",
    specAlias: "Curve25519",
    useCase: "Signal, SSH, WireGuard, TLS key exchange",
    mobileSummary: "SSH · Signal · WireGuard · TLS",
    bandLabel: "Production",
    ...toneTokens("rose", "#961524"),
    rhoShort: "2¹²⁶",
    log2Work: 126,
  },
  secp256k1: {
    curveName: "secp256k1",
    specAlias: null,
    useCase: "Bitcoin, Ethereum",
    mobileSummary: "Bitcoin · Ethereum",
    bandLabel: "Production",
    ...toneTokens("burgundy", "#7F1226"),
    rhoShort: "2¹²⁸",
    log2Work: 128,
  },
  p256: {
    curveName: "P-256",
    specAlias: "NIST secp256r1",
    useCase: "HTTPS / TLS, WebAuthn, Passkeys",
    mobileSummary: "HTTPS / TLS · WebAuthn · Passkeys",
    bandLabel: "Production",
    ...toneTokens("plum", "#64123C"),
    rhoShort: "2¹²⁸",
    log2Work: 128,
  },
  brainpoolp256r1: {
    curveName: "BrainpoolP256r1",
    specAlias: "RFC 5639",
    useCase: "European eID, German BSI, verifiable random prime",
    mobileSummary: "European eID · BSI · random prime",
    bandLabel: "Production",
    ...toneTokens("mulberry", "#541348"),
    rhoShort: "2¹²⁸",
    log2Work: 128,
  },
  p384: {
    curveName: "P-384",
    specAlias: "NIST secp384r1",
    useCase: "TLS, CNSA 1.0, high-assurance systems",
    mobileSummary: "TLS · CNSA 1.0 · high-assurance",
    bandLabel: "Production",
    ...toneTokens("amethyst", "#441452"),
    rhoShort: "2¹⁹²",
    log2Work: 192,
  },
  ed448: {
    curveName: "Ed448 / X448",
    specAlias: "Curve448",
    useCase: "TLS 1.3, Goldilocks EdDSA & X448 key exchange",
    mobileSummary: "TLS 1.3 · Curve448 EdDSA / X448",
    bandLabel: "Production",
    ...toneTokens("indigo", "#2F1E5E"),
    rhoShort: "2²²³",
    log2Work: 223,
  },
  p521: {
    curveName: "P-521",
    specAlias: "NIST secp521r1",
    useCase: "Mersenne prime p = 2⁵²¹ − 1, maximum-margin NIST PKI",
    mobileSummary: "NIST Mersenne 521-bit PKI",
    bandLabel: "Production",
    ...toneTokens("prussian", "#1D2F5F"),
    rhoShort: "2²⁶¹",
    log2Work: 261,
  },
  // Pairing-friendly parallel track (13 curves: 11 above Production Use Line + 2 canaries)
  "ss-36": {
    curveName: "SS-36",
    specAlias: null,
    useCase: "Supersingular k=2 · in-browser warm-up",
    mobileSummary: "Supersingular k=2 · browser warm-up",
    bandLabel: "Warm-up",
    ...toneTokens("teal", "#0C635C"),
    rhoShort: "2¹⁸",
    log2Work: 18,
    embeddingDegree: 2,
  },
  "ss-52": {
    curveName: "SS-52",
    specAlias: null,
    useCase: "Supersingular k=2 · browser or native CPU",
    mobileSummary: "Supersingular k=2 · browser or CPU",
    bandLabel: "Sprint",
    ...toneTokens("forest", "#166B3A"),
    rhoShort: "2²⁶",
    log2Work: 26,
    embeddingDegree: 2,
  },
  "ss-128": {
    curveName: "SS-128",
    specAlias: null,
    useCase: "Supersingular k=2 · 256-bit target field",
    mobileSummary: "Supersingular k=2 · 256-bit field",
    bandLabel: "Marathon",
    ...toneTokens("olive", "#2F6A1B"),
    rhoShort: "~2³⁴",
    rhoApprox: true,
    log2Work: 34,
    embeddingDegree: 2,
    secondaryFrontLabel: "63-bit curve subgroup vs. ~34-bit NFS precomp (256-bit target field)",
    pairingComparison: {
      groupBits: 63,
      targetBits: 34,
      targetLabel: "target field (256-bit NFS)",
    },
  },
  "ss-192": {
    curveName: "SS-192",
    specAlias: null,
    useCase: "Supersingular k=2 · 384-bit target field",
    mobileSummary: "Supersingular k=2 · 384-bit field",
    bandLabel: "Marathon",
    ...toneTokens("ochre", "#7A5B00"),
    rhoShort: "~2⁴²",
    rhoApprox: true,
    log2Work: 42,
    embeddingDegree: 2,
    secondaryFrontLabel: "95-bit curve subgroup vs. ~42-bit NFS precomp (384-bit target field)",
    pairingComparison: {
      groupBits: 95,
      targetBits: 42,
      targetLabel: "target field (384-bit NFS)",
    },
  },
  "ss-256": {
    curveName: "SS-256",
    specAlias: null,
    useCase: "Supersingular k=2 · 512-bit target field",
    mobileSummary: "Supersingular k=2 · 512-bit field",
    bandLabel: "Legacy",
    ...toneTokens("amber", "#944A00"),
    rhoShort: "~2⁴⁹",
    rhoApprox: true,
    log2Work: 49,
    embeddingDegree: 2,
    secondaryFrontLabel: "127-bit curve subgroup vs. ~49-bit NFS precomp (512-bit target field)",
    pairingComparison: {
      groupBits: 127,
      targetBits: 49,
      targetLabel: "target field (512-bit NFS)",
    },
  },
  "bn-96": {
    curveName: "BN-96",
    specAlias: "k=12 · GLV",
    useCase: "Barreto-Naehrig k=12 · 1,141-bit target field (G₁-limited)",
    mobileSummary: "Barreto-Naehrig k=12 · G₁-limited",
    bandLabel: "Marathon",
    ...toneTokens("amber", "#8D5200"),
    rhoShort: "~2⁴⁷",
    rhoApprox: true,
    log2Work: 47,
    embeddingDegree: 12,
    secondaryFrontLabel: "~47-bit GLV+neg curve subgroup vs. ~62-bit NFS (1,141-bit target field)",
    pairingComparison: {
      groupBits: 47,
      targetBits: 62,
      targetLabel: "target field (1,141-bit NFS)",
    },
  },
  "mnt4-126": {
    curveName: "MNT4-126",
    specAlias: null,
    useCase: "Ordinary k=4 · 503-bit target field",
    mobileSummary: "Ordinary k=4 · 503-bit field",
    bandLabel: "Legacy",
    ...toneTokens("sienna", "#9B4205"),
    rhoShort: "~2⁵²",
    rhoApprox: true,
    log2Work: 52,
    embeddingDegree: 4,
    secondaryFrontLabel: "63-bit curve subgroup vs. ~52-bit NFS precomp (503-bit target field)",
    pairingComparison: {
      groupBits: 63,
      targetBits: 52,
      targetLabel: "target field (503-bit NFS)",
    },
  },
  "ss-320": {
    curveName: "SS-320",
    specAlias: null,
    useCase: "Supersingular k=2 · 640-bit target field",
    mobileSummary: "Supersingular k=2 · 640-bit field",
    bandLabel: "Legacy",
    ...toneTokens("terracotta", "#A03B0B"),
    rhoShort: "~2⁵⁵",
    rhoApprox: true,
    log2Work: 55,
    embeddingDegree: 2,
    secondaryFrontLabel: "159-bit curve subgroup vs. ~55-bit NFS precomp (640-bit target field)",
    pairingComparison: {
      groupBits: 159,
      targetBits: 55,
      targetLabel: "target field (640-bit NFS)",
    },
  },
  "cp3-240": {
    curveName: "CP3-240",
    specAlias: "D=7",
    useCase: "Cocks-Pinch k=3 · 720-bit target field (random prime)",
    mobileSummary: "Cocks-Pinch k=3 · 720-bit field",
    bandLabel: "Legacy",
    ...toneTokens("copper", "#A2350D"),
    rhoShort: "~2⁵⁷",
    rhoApprox: true,
    log2Work: 57,
    embeddingDegree: 3,
    secondaryFrontLabel: "59-bit curve subgroup vs. ~57-bit general NFS precomp (720-bit target field)",
    pairingComparison: {
      groupBits: 59,
      targetBits: 57,
      targetLabel: "target field (720-bit NFS)",
    },
  },
  "mnt6-159": {
    curveName: "MNT6-159",
    specAlias: null,
    useCase: "Ordinary k=6 · 954-bit target field (composite exTNFS)",
    mobileSummary: "Ordinary k=6 · 954-bit field",
    bandLabel: "Legacy",
    ...toneTokens("vermilion", "#A32C12"),
    rhoShort: "~2⁵⁸",
    rhoApprox: true,
    log2Work: 58,
    embeddingDegree: 6,
    secondaryFrontLabel: "79-bit curve subgroup vs. ~58-bit Special exTNFS (954-bit target field)",
    pairingComparison: {
      groupBits: 79,
      targetBits: 58,
      targetLabel: "target field (954-bit Special exTNFS)",
    },
  },
  "ss-384": {
    curveName: "SS-384",
    specAlias: null,
    useCase: "Supersingular k=2 · 768-bit target field",
    mobileSummary: "Supersingular k=2 · 768-bit field",
    bandLabel: "Legacy",
    ...toneTokens("cinnabar", "#A12517"),
    rhoShort: "~2⁶⁰",
    rhoApprox: true,
    log2Work: 60,
    embeddingDegree: 2,
    secondaryFrontLabel: "191-bit curve subgroup vs. ~60-bit NFS precomp (768-bit target field)",
    pairingComparison: {
      groupBits: 191,
      targetBits: 60,
      targetLabel: "target field (768-bit NFS)",
    },
  },
  "bn-128": {
    curveName: "BN-128",
    specAlias: null,
    useCase: "Barreto-Naehrig k=12 · 1,536-bit target field",
    mobileSummary: "Barreto-Naehrig k=12 · 1,536-bit field",
    bandLabel: "Legacy",
    ...toneTokens("carmine", "#9D1E1D"),
    rhoShort: "2⁶⁴",
    log2Work: 64,
    embeddingDegree: 12,
  },
  "mnt4-298": {
    curveName: "MNT4-298",
    specAlias: "libsnark / ark-mnt4-298",
    useCase: "Retired libsnark recursive-SNARK curve (BCTV14) · 1,192-bit GF(p⁴)",
    mobileSummary: "Retired libsnark k=4 · 1,192-bit field",
    bandLabel: "Legacy",
    ...toneTokens("garnet", "#9A1920"),
    rhoShort: "~2⁷⁵",
    rhoApprox: true,
    log2Work: 75,
    embeddingDegree: 4,
    secondaryFrontLabel: "149-bit curve subgroup vs. ~75-bit 4D Tower-NFS/STNFS (1,192-bit target field)",
    pairingComparison: {
      groupBits: 149,
      targetBits: 75,
      targetLabel: "target field (1,192-bit Tower-NFS)",
    },
  },
  "bls12-256": {
    curveName: "BLS12-256",
    specAlias: null,
    useCase: "Barreto-Lynn-Scott k=12 · 3,070-bit target field",
    mobileSummary: "Mini-BLS12 k=12 · 172-bit G1 subgroup",
    bandLabel: "Legacy",
    ...toneTokens("rose", "#8D1525"),
    rhoShort: "~2⁸⁵",
    rhoApprox: true,
    log2Work: 85,
    embeddingDegree: 12,
    secondaryFrontLabel: "85-bit curve subgroup (GLV-6 rho) vs. ~100-bit Special exTNFS (3,070-bit target field)",
    pairingComparison: {
      groupBits: 85,
      targetBits: 100,
      targetLabel: "target field (3,070-bit Special exTNFS)",
    },
  },
  bn254: {
    curveName: "BN254",
    specAlias: "alt_bn128",
    useCase: "Ethereum ecPairing (EIP-196/197), Groth16 zk-SNARKs",
    mobileSummary: "Ethereum EIP-196/197 · Groth16",
    bandLabel: "Production",
    ...toneTokens("rose", "#961524"),
    rhoShort: "~2¹⁰⁰",
    rhoApprox: true,
    log2Work: 100,
    embeddingDegree: 12,
    secondaryFrontLabel: "127-bit curve subgroup vs. ~100-bit exTNFS (3,044-bit target field)",
    pairingComparison: {
      groupBits: 127,
      targetBits: 100,
      targetLabel: "target field (3,044-bit exTNFS)",
    },
  },
  "bls12-381": {
    curveName: "BLS12-381",
    specAlias: null,
    useCase: "drand quicknet, Ethereum Consensus, Zcash, Filecoin",
    mobileSummary: "drand · Ethereum · Zcash · Filecoin",
    bandLabel: "Production",
    ...toneTokens("burgundy", "#7F1226"),
    rhoShort: "~2¹²⁴",
    rhoApprox: true,
    log2Work: 124,
    embeddingDegree: 12,
    secondaryFrontLabel: "127-bit curve subgroup vs. ~124-bit Special exTNFS (4,569-bit target field)",
    pairingComparison: {
      groupBits: 127,
      targetBits: 124,
      targetLabel: "target field (4,569-bit Special exTNFS)",
    },
  },
};

/**
 * Returns the base-10 exponent for a rough order-of-magnitude comparison against
 * a 256-bit curve given the visitor's observed browser ops/sec rate.
 */
export function yearsToCrackBitcoinExp(opsPerSec: number): number {
  const rate = Math.max(10_000, opsPerSec);
  const yearsLog10 = Math.log10(4.26e38) - Math.log10(rate) - Math.log10(3.15576e7);
  return Math.max(20, Math.round(yearsLog10));
}
