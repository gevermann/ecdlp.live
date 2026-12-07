import type { CurveId } from "@worker/curves";

export interface CurvePresentation {
  /** Primary curve name displayed first on every row and header */
  curveName: string;
  /** Distinct technical alias when helpful (omitted when redundant with name/bits) */
  specAlias: string | null;
  /** Concise secondary use-case / domain context */
  useCase: string;
  /** Short complexity band label */
  bandLabel: "Warm-up" | "Sprint" | "Marathon" | "Legacy" | "Production";
  /** WCAG AA (>=4.5:1) mineral-pigment difficulty color across the ladder */
  accent: string;
  /** Soft translucent wash used for subtle inline badges */
  tint: string;
  /** Distinct tinted band surface fill emphasizing difficulty tier */
  rowBg: string;
  /** Crisp border tint framing each difficulty band */
  rowBorder: string;
  /** Visual meter fill percentage (14%..100%) proportional to effective security bits */
  difficultyPct: number;
  /** Effective work label shown beside the log2 meter (pure power-of-two) */
  rhoShort: string;
  /** Effective classical log2 work (min(G1 rho, GT MOV/exTNFS)) on shared /192 log scale */
  log2Work: number;
  /** Optional G1 Pollard's rho log2 work when distinct from effective work (two-front ghost tick) */
  rhoLog2Work?: number;
  /** Pairing embedding degree k (shown on curve detail masthead, omitted on ladder) */
  embeddingDegree?: number;
  /** Optional pairing-front tooltip summary for ladder meter hover */
  secondaryFrontLabel?: string;
  /** Structured visual hardness comparison shown on asymmetric pairing curve pages */
  pairingComparison?: {
    groupOps: string;
    groupLog2: number;
    targetOps: string;
    targetLog2: number;
    targetMethod: string;
    extensionSuper: string;
  };
  /** Compact mobile-safe context line that never truncates mid-word at 390px */
  mobileSummary: string;
}

export const CURVE_PRESENTATION: Record<CurveId, CurvePresentation> = {
  "ecdlp-36": {
    curveName: "ECDLP-36",
    specAlias: null,
    useCase: "In-browser WASM warm-up solver",
    mobileSummary: "In-browser WASM warm-up",
    bandLabel: "Warm-up",
    accent: "#0C635C",
    tint: "rgba(12, 99, 92, 0.14)",
    rowBg: "rgba(12, 99, 92, 0.08)",
    rowBorder: "rgba(12, 99, 92, 0.28)",
    difficultyPct: 14,
    rhoShort: "2¹⁸",
    log2Work: 18,
  },
  "ecdlp-52": {
    curveName: "ECDLP-52",
    specAlias: null,
    useCase: "In-browser WASM or native CPU solver",
    mobileSummary: "Browser WASM or native CPU",
    bandLabel: "Sprint",
    accent: "#166B3A",
    tint: "rgba(22, 107, 58, 0.14)",
    rowBg: "rgba(22, 107, 58, 0.09)",
    rowBorder: "rgba(22, 107, 58, 0.30)",
    difficultyPct: 22,
    rhoShort: "2²⁶",
    log2Work: 26,
  },
  "ecdlp-64": {
    curveName: "ECDLP-64",
    specAlias: null,
    useCase: "Multi-core CPU or GPU solver",
    mobileSummary: "Multi-core CPU or GPU",
    bandLabel: "Sprint",
    accent: "#2F6A1B",
    tint: "rgba(47, 106, 27, 0.15)",
    rowBg: "rgba(47, 106, 27, 0.09)",
    rowBorder: "rgba(47, 106, 27, 0.31)",
    difficultyPct: 30,
    rhoShort: "2³²",
    log2Work: 32,
  },
  "ecdlp-80": {
    curveName: "ECDLP-80",
    specAlias: null,
    useCase: "Single GPU / workstation marathon",
    mobileSummary: "Single GPU / workstation",
    bandLabel: "Marathon",
    accent: "#7A5B00",
    tint: "rgba(122, 91, 0, 0.15)",
    rowBg: "rgba(122, 91, 0, 0.10)",
    rowBorder: "rgba(122, 91, 0, 0.34)",
    difficultyPct: 36,
    rhoShort: "2⁴⁰",
    log2Work: 40,
  },
  "ecdlp-96": {
    curveName: "ECDLP-96",
    specAlias: null,
    useCase: "Multi-GPU / cluster marathon",
    mobileSummary: "Multi-GPU / cluster",
    bandLabel: "Marathon",
    accent: "#944A00",
    tint: "rgba(148, 74, 0, 0.15)",
    rowBg: "rgba(148, 74, 0, 0.105)",
    rowBorder: "rgba(148, 74, 0, 0.35)",
    difficultyPct: 41,
    rhoShort: "2⁴⁸",
    log2Work: 48,
  },
  "eccp-109": {
    curveName: "ECCp-109",
    specAlias: "Certicom 1997",
    useCase: "Certicom Level I challenge · 2002 record on ~10,000 PCs",
    mobileSummary: "Certicom 1997 (2002 record, 549d)",
    bandLabel: "Legacy",
    accent: "#9B4205",
    tint: "rgba(155, 66, 5, 0.15)",
    rowBg: "rgba(155, 66, 5, 0.108)",
    rowBorder: "rgba(155, 66, 5, 0.35)",
    difficultyPct: 44,
    rhoShort: "2⁵⁴·⁵",
    log2Work: 54.5,
  },
  secp112r1: {
    curveName: "secp112r1",
    specAlias: "SEC 2",
    useCase: "Cluster benchmark · 2009 record on 200 PS3s",
    mobileSummary: "Cluster benchmark (2009 PS3 record)",
    bandLabel: "Legacy",
    accent: "#A03B0B",
    tint: "rgba(160, 59, 11, 0.15)",
    rowBg: "rgba(160, 59, 11, 0.11)",
    rowBorder: "rgba(160, 59, 11, 0.36)",
    difficultyPct: 46,
    rhoShort: "2⁵⁶",
    log2Work: 56,
  },
  p160: {
    curveName: "P-160",
    specAlias: "secp160r1",
    useCase: "Historic SEC 2 160-bit curve",
    mobileSummary: "Historic 160-bit SEC 2 curve",
    bandLabel: "Legacy",
    accent: "#A32C12",
    tint: "rgba(163, 44, 18, 0.15)",
    rowBg: "rgba(163, 44, 18, 0.115)",
    rowBorder: "rgba(163, 44, 18, 0.36)",
    difficultyPct: 60,
    rhoShort: "2⁸⁰",
    log2Work: 80,
  },
  p192: {
    curveName: "P-192",
    specAlias: "NIST secp192r1",
    useCase: "Retired NIST TLS curve",
    mobileSummary: "Retired NIST TLS curve",
    bandLabel: "Legacy",
    accent: "#9D1E1D",
    tint: "rgba(157, 30, 29, 0.16)",
    rowBg: "rgba(157, 30, 29, 0.125)",
    rowBorder: "rgba(157, 30, 29, 0.38)",
    difficultyPct: 71,
    rhoShort: "2⁹⁶",
    log2Work: 96,
  },
  ed25519: {
    curveName: "Ed25519 / X25519",
    specAlias: "Curve25519",
    useCase: "Signal, SSH, WireGuard, TLS key exchange",
    mobileSummary: "SSH · Signal · WireGuard · TLS",
    bandLabel: "Production",
    accent: "#961524",
    tint: "rgba(150, 21, 36, 0.16)",
    rowBg: "rgba(150, 21, 36, 0.13)",
    rowBorder: "rgba(150, 21, 36, 0.38)",
    difficultyPct: 83,
    rhoShort: "2¹²⁶",
    log2Work: 126,
  },
  secp256k1: {
    curveName: "secp256k1",
    specAlias: null,
    useCase: "Bitcoin, Ethereum",
    mobileSummary: "Bitcoin · Ethereum",
    bandLabel: "Production",
    accent: "#7F1226",
    tint: "rgba(127, 18, 38, 0.17)",
    rowBg: "rgba(127, 18, 38, 0.14)",
    rowBorder: "rgba(127, 18, 38, 0.40)",
    difficultyPct: 86,
    rhoShort: "2¹²⁸",
    log2Work: 128,
  },
  p256: {
    curveName: "P-256",
    specAlias: "NIST secp256r1",
    useCase: "HTTPS / TLS, WebAuthn, Passkeys",
    mobileSummary: "HTTPS / TLS · WebAuthn · Passkeys",
    bandLabel: "Production",
    accent: "#64123C",
    tint: "rgba(100, 18, 60, 0.17)",
    rowBg: "rgba(100, 18, 60, 0.145)",
    rowBorder: "rgba(100, 18, 60, 0.40)",
    difficultyPct: 88,
    rhoShort: "2¹²⁸",
    log2Work: 128,
  },
  p384: {
    curveName: "P-384",
    specAlias: "NIST secp384r1",
    useCase: "TLS, CNSA 1.0, high-assurance systems",
    mobileSummary: "TLS · CNSA 1.0 · high-assurance",
    bandLabel: "Production",
    accent: "#441452",
    tint: "rgba(68, 20, 82, 0.18)",
    rowBg: "rgba(68, 20, 82, 0.155)",
    rowBorder: "rgba(68, 20, 82, 0.42)",
    difficultyPct: 100,
    rhoShort: "2¹⁹²",
    log2Work: 192,
  },
  // Pairing-friendly parallel track (6 curves: 4 above Production Use Line + 2 canaries)
  "ss-36": {
    curveName: "SS-36",
    specAlias: null,
    useCase: "In-browser Tate pairing MOV warm-up",
    mobileSummary: "In-browser MOV warm-up",
    bandLabel: "Warm-up",
    accent: "#0C635C",
    tint: "rgba(12, 99, 92, 0.14)",
    rowBg: "rgba(12, 99, 92, 0.08)",
    rowBorder: "rgba(12, 99, 92, 0.28)",
    difficultyPct: 14,
    rhoShort: "2¹⁸",
    log2Work: 18,
    embeddingDegree: 2,
  },
  "ss-52": {
    curveName: "SS-52",
    specAlias: null,
    useCase: "In-browser MOV or native CPU solver",
    mobileSummary: "Browser MOV or native CPU",
    bandLabel: "Sprint",
    accent: "#166B3A",
    tint: "rgba(22, 107, 58, 0.14)",
    rowBg: "rgba(22, 107, 58, 0.09)",
    rowBorder: "rgba(22, 107, 58, 0.30)",
    difficultyPct: 22,
    rhoShort: "2²⁶",
    log2Work: 26,
    embeddingDegree: 2,
  },
  "ss-128": {
    curveName: "SS-128",
    specAlias: null,
    useCase: "Supersingular k=2 · MOV reduction to 256-bit finite field",
    mobileSummary: "MOV reduction to 256-bit field",
    bandLabel: "Marathon",
    accent: "#7A5B00",
    tint: "rgba(122, 91, 0, 0.15)",
    rowBg: "rgba(122, 91, 0, 0.10)",
    rowBorder: "rgba(122, 91, 0, 0.34)",
    difficultyPct: 37,
    rhoShort: "~2⁴²",
    log2Work: 42,
    rhoLog2Work: 63,
    embeddingDegree: 2,
    secondaryFrontLabel: "Curve G₁ rho 2⁶³ vs. target field ~2⁴² (MOV · 256-bit)",
    pairingComparison: {
      groupOps: "2⁶³",
      groupLog2: 63,
      targetOps: "~2⁴²",
      targetLog2: 42,
      targetMethod: "MOV · 256-bit",
      extensionSuper: "²",
    },
  },
  "bn-128": {
    curveName: "BN-128",
    specAlias: null,
    useCase: "128-bit Barreto-Naehrig k=12 stepping stone",
    mobileSummary: "128-bit BN stepping stone",
    bandLabel: "Legacy",
    accent: "#9C4408",
    tint: "rgba(156, 68, 8, 0.15)",
    rowBg: "rgba(156, 68, 8, 0.11)",
    rowBorder: "rgba(156, 68, 8, 0.36)",
    difficultyPct: 50,
    rhoShort: "2⁶⁴",
    log2Work: 64,
    embeddingDegree: 12,
  },
  bn254: {
    curveName: "BN254",
    specAlias: "alt_bn128",
    useCase: "Ethereum ecPairing (EIP-196/197), Groth16 zk-SNARKs",
    mobileSummary: "Ethereum EIP-196/197 · Groth16",
    bandLabel: "Production",
    accent: "#9D1E1D",
    tint: "rgba(157, 30, 29, 0.16)",
    rowBg: "rgba(157, 30, 29, 0.125)",
    rowBorder: "rgba(157, 30, 29, 0.38)",
    difficultyPct: 73,
    rhoShort: "~2¹⁰⁰",
    log2Work: 100,
    rhoLog2Work: 127,
    embeddingDegree: 12,
    secondaryFrontLabel: "Curve G₁ rho 2¹²⁷ vs. target field ~2¹⁰⁰ (exTNFS · 3,044-bit)",
    pairingComparison: {
      groupOps: "2¹²⁷",
      groupLog2: 127,
      targetOps: "~2¹⁰⁰",
      targetLog2: 100,
      targetMethod: "exTNFS · 3,044-bit",
      extensionSuper: "¹²",
    },
  },
  "bls12-381": {
    curveName: "BLS12-381",
    specAlias: null,
    useCase: "drand quicknet, Ethereum Consensus, Zcash, Filecoin",
    mobileSummary: "drand · Ethereum · Zcash · Filecoin",
    bandLabel: "Production",
    accent: "#7F1226",
    tint: "rgba(127, 18, 38, 0.17)",
    rowBg: "rgba(127, 18, 38, 0.14)",
    rowBorder: "rgba(127, 18, 38, 0.40)",
    difficultyPct: 84,
    rhoShort: "~2¹²⁴",
    log2Work: 124,
    rhoLog2Work: 127,
    embeddingDegree: 12,
    secondaryFrontLabel: "Curve G₁ rho 2¹²⁷ vs. target field ~2¹²⁴ (SexTNFS · 4,569-bit)",
    pairingComparison: {
      groupOps: "2¹²⁷",
      groupLog2: 127,
      targetOps: "~2¹²⁴",
      targetLog2: 124,
      targetMethod: "SexTNFS · 4,569-bit",
      extensionSuper: "¹²",
    },
  },
};

/**
 * Formats a rough order-of-magnitude comparison against a 256-bit curve
 * given the visitor's observed browser ops/sec rate.
 */
export function yearsToCrackBitcoinAtRate(opsPerSec: number): string {
  const rate = Math.max(10_000, opsPerSec);
  const yearsLog10 = Math.log10(4.26e38) - Math.log10(rate) - Math.log10(3.15576e7);
  const exp = Math.max(20, Math.round(yearsLog10));
  const superDigits = String(exp)
    .split("")
    .map((d) => "⁰¹²³⁴⁵⁶⁷⁸⁹"[Number(d)] ?? d)
    .join("");
  return `10${superDigits}`;
}
