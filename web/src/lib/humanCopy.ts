import type { CurveId } from "@worker/curves";

export interface CurvePresentation {
  /** Primary curve name displayed first on every row and header */
  curveName: string;
  /** Distinct technical alias when helpful (omitted when redundant with name/bits) */
  specAlias: string | null;
  /** Concise secondary use-case / domain context */
  useCase: string;
  /** Short complexity band label */
  bandLabel: "Warm-up" | "Sprint" | "Legacy" | "Production";
  /** WCAG AA (>=4.5:1) mineral-pigment difficulty color across the 10-curve ladder */
  accent: string;
  /** Soft translucent wash used for subtle inline badges */
  tint: string;
  /** Distinct tinted band surface fill emphasizing difficulty tier */
  rowBg: string;
  /** Crisp border tint framing each difficulty band */
  rowBorder: string;
  /** Visual meter fill percentage (14%..100%) proportional to bit difficulty */
  difficultyPct: number;
  /** Pure power-of-two expected Pollard's rho strength (zero decimals) */
  rhoShort: string;
  /** Exact log2(Pollard's rho work) = bits/2 for truthful logarithmic scaling */
  log2Work: number;
  /** Compact mobile-safe context line that never truncates mid-word at 390px */
  mobileSummary: string;
  /** Concrete real-world expected Pollard's rho time estimate */
  rhoTimeEstimate: string;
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
    rhoTimeEstimate: "Est. < 1s in browser · ~2ms on 8-core CPU",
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
    rhoTimeEstimate: "Est. ~1–2m in browser · ~0.5s on 8-core CPU",
  },
  "ecdlp-64": {
    curveName: "ECDLP-64",
    specAlias: null,
    useCase: "Multi-core CPU / GPU · est. ~15–75s on 8-core CPU",
    mobileSummary: "Est. ~15–75s 8-core CPU",
    bandLabel: "Sprint",
    accent: "#3F6914",
    tint: "rgba(63, 105, 20, 0.15)",
    rowBg: "rgba(63, 105, 20, 0.095)",
    rowBorder: "rgba(63, 105, 20, 0.32)",
    difficultyPct: 30,
    rhoShort: "2³²",
    log2Work: 32,
    rhoTimeEstimate: "Est. ~15–75s on 8-core CPU · ~2s on GPU",
  },
  secp112r1: {
    curveName: "secp112r1",
    specAlias: "SEC 2",
    useCase: "Cluster benchmark · 2009 record on 200 PS3s",
    mobileSummary: "Cluster benchmark (2009 PS3 record)",
    bandLabel: "Legacy",
    accent: "#8A5B00",
    tint: "rgba(138, 91, 0, 0.15)",
    rowBg: "rgba(138, 91, 0, 0.105)",
    rowBorder: "rgba(138, 91, 0, 0.34)",
    difficultyPct: 46,
    rhoShort: "2⁵⁶",
    log2Work: 56,
    rhoTimeEstimate: "Est. ~16 yrs on 8-core CPU (200 PS3s took 6 mo in 2009)",
  },
  p160: {
    curveName: "P-160",
    specAlias: "secp160r1",
    useCase: "Historic SEC 2 mobile & smartcard curve",
    mobileSummary: "Historic 160-bit SEC 2 curve",
    bandLabel: "Legacy",
    accent: "#9E4008",
    tint: "rgba(158, 64, 8, 0.15)",
    rowBg: "rgba(158, 64, 8, 0.115)",
    rowBorder: "rgba(158, 64, 8, 0.36)",
    difficultyPct: 60,
    rhoShort: "2⁸⁰",
    log2Work: 80,
    rhoTimeEstimate: "Est. ~275M yrs on 8-core CPU (~16k yrs on 1,000 GPUs)",
  },
  p192: {
    curveName: "P-192",
    specAlias: "NIST secp192r1",
    useCase: "Retired NIST TLS curve",
    mobileSummary: "Retired NIST TLS curve",
    bandLabel: "Legacy",
    accent: "#9E2A14",
    tint: "rgba(158, 42, 20, 0.16)",
    rowBg: "rgba(158, 42, 20, 0.125)",
    rowBorder: "rgba(158, 42, 20, 0.38)",
    difficultyPct: 71,
    rhoShort: "2⁹⁶",
    log2Work: 96,
    rhoTimeEstimate: "Est. ~57T yrs on 8-core CPU (~4,000× age of universe)",
  },
  ed25519: {
    curveName: "Ed25519 / X25519",
    specAlias: "Curve25519",
    useCase: "Signal, SSH, WireGuard, TLS key exchange",
    mobileSummary: "SSH · Signal · WireGuard · TLS",
    bandLabel: "Production",
    accent: "#9E1622",
    tint: "rgba(158, 22, 34, 0.16)",
    rowBg: "rgba(158, 22, 34, 0.13)",
    rowBorder: "rgba(158, 22, 34, 0.38)",
    difficultyPct: 83,
    rhoShort: "2¹²⁶",
    log2Work: 126,
    rhoTimeEstimate: "Est. ~6×10²¹ yrs on 8-core CPU (classically infeasible)",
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
    rhoTimeEstimate: "Est. ~2.4×10²² yrs on 8-core CPU (classically infeasible)",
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
    rhoTimeEstimate: "Est. ~2.4×10²² yrs on 8-core CPU (classically infeasible)",
  },
  p384: {
    curveName: "P-384",
    specAlias: "NIST secp384r1",
    useCase: "CNSA government & high-assurance fallback",
    mobileSummary: "CNSA government & high-assurance",
    bandLabel: "Production",
    accent: "#441452",
    tint: "rgba(68, 20, 82, 0.18)",
    rowBg: "rgba(68, 20, 82, 0.155)",
    rowBorder: "rgba(68, 20, 82, 0.42)",
    difficultyPct: 100,
    rhoShort: "2¹⁹²",
    log2Work: 192,
    rhoTimeEstimate: "Est. ~4.5×10⁴¹ yrs on 8-core CPU (classically infeasible)",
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
