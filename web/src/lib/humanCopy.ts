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
  /** Pairing embedding degree k (omitted for plain prime curves where k ~ r) */
  embeddingDegree?: number;
  /** Concise 1-line bottleneck note rendered beneath pairing meter bar */
  bottleneckLabel?: string;
  /** Optional secondary front detail for tooltips & mastheads */
  secondaryFrontLabel?: string;
  /** Highlighted anchor badge for BLS12-381 (anchors drand quicknet) */
  drandAnchorNote?: string;
  /** Compact mobile-safe context line that never truncates mid-word at 390px */
  mobileSummary: string;
}

export const CURVE_PRESENTATION: Record<CurveId, CurvePresentation> = {
  "ecdlp-36": {
    curveName: "ECDLP-36",
    specAlias: null,
    useCase: "In-browser WASM solver · est. < 1s",
    mobileSummary: "Est. < 1s in browser WASM",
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
    useCase: "Est. ~0.5s native CPU · ~1–2m in browser",
    mobileSummary: "Est. ~0.5s CPU · ~1–2m browser",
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
    useCase: "Multi-core CPU / GPU · est. ~15–75s on 8-core CPU",
    mobileSummary: "Est. ~15–75s 8-core CPU",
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
    specAlias: "1 GPU",
    useCase: "Single GPU / workstation · est. ~15–60m on 1 GPU",
    mobileSummary: "1 GPU · est. ~15–60m",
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
    specAlias: "Multi-GPU",
    useCase: "Multi-GPU / cluster · est. hours to days on 8 GPUs",
    mobileSummary: "Multi-GPU · est. hours–days",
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
    specAlias: "y² = x³ + x",
    useCase: "In-browser Tate pairing MOV transfer into F_(p²) · est. < 1s",
    mobileSummary: "k=2 · In-browser MOV transfer (< 1s)",
    bandLabel: "Warm-up",
    accent: "#0C635C",
    tint: "rgba(12, 99, 92, 0.14)",
    rowBg: "rgba(12, 99, 92, 0.08)",
    rowBorder: "rgba(12, 99, 92, 0.28)",
    difficultyPct: 14,
    rhoShort: "2¹⁸",
    log2Work: 18,
    embeddingDegree: 2,
    bottleneckLabel: "MOV → F_(p²) · 76b",
    secondaryFrontLabel: "G₁ rho 2¹⁸ · G_T 2¹⁸ (76-bit F_p²)",
  },
  "ss-52": {
    curveName: "SS-52",
    specAlias: "y² = x³ + x",
    useCase: "Supersingular k=2 CPU sprint · ~0.5s native or browser MOV",
    mobileSummary: "k=2 · ~0.5s CPU · 108-bit F_(p²)",
    bandLabel: "Sprint",
    accent: "#166B3A",
    tint: "rgba(22, 107, 58, 0.14)",
    rowBg: "rgba(22, 107, 58, 0.09)",
    rowBorder: "rgba(22, 107, 58, 0.30)",
    difficultyPct: 22,
    rhoShort: "2²⁶",
    log2Work: 26,
    embeddingDegree: 2,
    bottleneckLabel: "MOV → F_(p²) · 108b",
    secondaryFrontLabel: "G₁ rho 2²⁶ · G_T 2²⁶ (108-bit F_p²)",
  },
  "ss-128": {
    curveName: "SS-128",
    specAlias: "256-bit F_(p²)",
    useCase: "MOV collapse: 126b curve falls to 256-bit finite-field NFS",
    mobileSummary: "k=2 · MOV → 256-bit F_(p²) NFS",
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
    bottleneckLabel: "MOV limit · rho 2⁶³",
    secondaryFrontLabel: "G₁ rho 2⁶³ vs. G_T MOV/GNFS ~2⁴² (256-bit F_p²)",
  },
  "bn-128": {
    curveName: "BN-128",
    specAlias: "Mini-BN254",
    useCase: "Same 128b prime as SS-128; k=12 lifts F_(p¹²) to 1,536 bits",
    mobileSummary: "k=12 · G₁ rho limit (1,536b F_p¹²)",
    bandLabel: "Legacy",
    accent: "#9C4408",
    tint: "rgba(156, 68, 8, 0.15)",
    rowBg: "rgba(156, 68, 8, 0.11)",
    rowBorder: "rgba(156, 68, 8, 0.36)",
    difficultyPct: 50,
    rhoShort: "2⁶⁴",
    log2Work: 64,
    embeddingDegree: 12,
    bottleneckLabel: "G₁ rho limit · 1,536b",
    secondaryFrontLabel: "G₁ rho 2⁶⁴ vs. G_T STNFS ~2⁷² (1,536-bit F_p¹²)",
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
    bottleneckLabel: "exTNFS limit · rho 2¹²⁷",
    secondaryFrontLabel: "G₁ rho 2¹²⁷ vs. G_T exTNFS ~2¹⁰⁰ (3,044-bit F_p¹²)",
  },
  "bls12-381": {
    curveName: "BLS12-381",
    specAlias: "381b p · 255b r",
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
    bottleneckLabel: "SexTNFS · rho 2¹²⁷",
    secondaryFrontLabel: "G₁ rho 2¹²⁷ vs. G_T SexTNFS ~2¹²⁰–2¹²⁶ (4,569-bit F_p¹²)",
    drandAnchorNote: "anchors ecdlp.live drand",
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
