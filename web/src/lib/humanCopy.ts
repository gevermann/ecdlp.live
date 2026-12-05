import type { CurveId } from "@worker/curves";

export interface CurvePresentation {
  /** Primary curve name displayed first on every row and header */
  curveName: string;
  /** Short technical alias when helpful (e.g., secp160r1 for P-160) */
  specAlias: string | null;
  /** Concise secondary use-case / domain context */
  useCase: string;
  /** Short complexity band label */
  bandLabel: "Warm-up" | "Sprint" | "Legacy" | "Production";
  /** Saturated mineral-pigment difficulty color (teal -> emerald -> olive -> ochre -> amber -> vermilion -> crimson -> oxblood -> burgundy -> plum) */
  accent: string;
  /** Soft translucent wash used for subtle inline badges */
  tint: string;
  /** Distinct tinted band surface fill emphasizing difficulty tier */
  rowBg: string;
  /** Crisp border tint framing each difficulty band */
  rowBorder: string;
  /** Visual meter fill percentage (14%..100%) proportional to bit difficulty */
  difficultyPct: number;
  /** Concise expected Pollard's rho exponent label */
  rhoShort: string;
  /** Concrete real-world expected Pollard's rho time estimate (based on 175M ops/s 8-core CPU & ~800k ops/s WASM) */
  rhoTimeEstimate: string;
}

export const CURVE_PRESENTATION: Record<CurveId, CurvePresentation> = {
  "ecdlp-36": {
    curveName: "ECDLP-36",
    specAlias: "36-bit NUMS",
    useCase: "Browser warm-up · solves in < 1 second via WASM",
    bandLabel: "Warm-up",
    accent: "#0F766E",
    tint: "rgba(15, 118, 110, 0.14)",
    rowBg: "rgba(15, 118, 110, 0.085)",
    rowBorder: "rgba(15, 118, 110, 0.28)",
    difficultyPct: 14,
    rhoShort: "~2¹⁸ ops",
    rhoTimeEstimate: "< 1s in browser · ~2ms on 8-core CPU",
  },
  "ecdlp-52": {
    curveName: "ECDLP-52",
    specAlias: "52-bit NUMS",
    useCase: "Single-machine CPU sprint · ~0.5s native / ~1–2m browser",
    bandLabel: "Sprint",
    accent: "#1D8348",
    tint: "rgba(29, 131, 72, 0.14)",
    rowBg: "rgba(29, 131, 72, 0.095)",
    rowBorder: "rgba(29, 131, 72, 0.30)",
    difficultyPct: 22,
    rhoShort: "~2²⁶ ops",
    rhoTimeEstimate: "~1–2m in browser · ~0.5s on 8-core CPU",
  },
  "ecdlp-64": {
    curveName: "ECDLP-64",
    specAlias: "64-bit NUMS",
    useCase: "Multi-core CPU / GPU sprint · ~31s on 8-core CPU",
    bandLabel: "Sprint",
    accent: "#558B1F",
    tint: "rgba(85, 139, 31, 0.15)",
    rowBg: "rgba(85, 139, 31, 0.105)",
    rowBorder: "rgba(85, 139, 31, 0.32)",
    difficultyPct: 30,
    rhoShort: "~2³² ops",
    rhoTimeEstimate: "~31s on 8-core CPU · ~2s on GPU",
  },
  secp112r1: {
    curveName: "secp112r1",
    specAlias: "SEC 2",
    useCase: "Cluster benchmark · 2009 record on 200 PlayStation 3s",
    bandLabel: "Legacy",
    accent: "#B87D0A",
    tint: "rgba(184, 125, 10, 0.16)",
    rowBg: "rgba(184, 125, 10, 0.12)",
    rowBorder: "rgba(184, 125, 10, 0.36)",
    difficultyPct: 46,
    rhoShort: "~2⁵⁶ ops",
    rhoTimeEstimate: "~16 yrs on 8-core CPU (200 PS3s took 6 mo in 2009)",
  },
  p160: {
    curveName: "P-160",
    specAlias: "secp160r1",
    useCase: "Historic SEC 2 mobile & smartcard curve",
    bandLabel: "Legacy",
    accent: "#CC580E",
    tint: "rgba(204, 88, 14, 0.16)",
    rowBg: "rgba(204, 88, 14, 0.13)",
    rowBorder: "rgba(204, 88, 14, 0.38)",
    difficultyPct: 60,
    rhoShort: "~2⁸⁰ ops",
    rhoTimeEstimate: "~275M yrs on 8-core CPU (~16k yrs on 1,000 GPUs)",
  },
  p192: {
    curveName: "P-192",
    specAlias: "NIST secp192r1",
    useCase: "Retired NIST TLS curve",
    bandLabel: "Legacy",
    accent: "#C1361B",
    tint: "rgba(193, 54, 27, 0.17)",
    rowBg: "rgba(193, 54, 27, 0.14)",
    rowBorder: "rgba(193, 54, 27, 0.40)",
    difficultyPct: 71,
    rhoShort: "~2⁹⁶ ops",
    rhoTimeEstimate: "~57T yrs on 8-core CPU (~4,000× age of universe)",
  },
  ed25519: {
    curveName: "Ed25519 / X25519",
    specAlias: "Curve25519",
    useCase: "Signal, SSH, WireGuard, TLS key exchange",
    bandLabel: "Production",
    accent: "#9E1622",
    tint: "rgba(158, 22, 34, 0.16)",
    rowBg: "rgba(158, 22, 34, 0.135)",
    rowBorder: "rgba(158, 22, 34, 0.38)",
    difficultyPct: 83,
    rhoShort: "~2¹²⁶ ops",
    rhoTimeEstimate: "~6×10²¹ yrs on 8-core CPU (classically infeasible)",
  },
  secp256k1: {
    curveName: "secp256k1",
    specAlias: "SEC 2 Koblitz",
    useCase: "Bitcoin, Ethereum, Nostr",
    bandLabel: "Production",
    accent: "#7F1226",
    tint: "rgba(127, 18, 38, 0.17)",
    rowBg: "rgba(127, 18, 38, 0.145)",
    rowBorder: "rgba(127, 18, 38, 0.40)",
    difficultyPct: 86,
    rhoShort: "~2¹²⁸ ops",
    rhoTimeEstimate: "~2.4×10²² yrs on 8-core CPU (classically infeasible)",
  },
  p256: {
    curveName: "P-256",
    specAlias: "NIST secp256r1",
    useCase: "HTTPS / TLS, WebAuthn, Passkeys",
    bandLabel: "Production",
    accent: "#64123C",
    tint: "rgba(100, 18, 60, 0.17)",
    rowBg: "rgba(100, 18, 60, 0.15)",
    rowBorder: "rgba(100, 18, 60, 0.40)",
    difficultyPct: 88,
    rhoShort: "~2¹²⁸ ops",
    rhoTimeEstimate: "~2.4×10²² yrs on 8-core CPU (classically infeasible)",
  },
  p384: {
    curveName: "P-384",
    specAlias: "NIST secp384r1",
    useCase: "CNSA government & high-assurance fallback",
    bandLabel: "Production",
    accent: "#441452",
    tint: "rgba(68, 20, 82, 0.18)",
    rowBg: "rgba(68, 20, 82, 0.16)",
    rowBorder: "rgba(68, 20, 82, 0.42)",
    difficultyPct: 100,
    rhoShort: "~2¹⁹² ops",
    rhoTimeEstimate: "~4.5×10⁴¹ yrs on 8-core CPU (classically infeasible)",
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
