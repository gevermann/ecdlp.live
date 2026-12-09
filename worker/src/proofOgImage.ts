import { initWasm, Resvg } from "@resvg/resvg-wasm";
import resvgWasm from "@resvg/resvg-wasm/index_bg.wasm";
import {
  getCurveMeta,
  isBelowProductionLine,
  RFC9380_SPECS,
  type CurveId,
} from "./curves";

export const PROOF_OG_WIDTH = 1200;
export const PROOF_OG_HEIGHT = 630;
/** Bump this when the proof OG card visual template changes so social crawlers bust image caches. */
export const PROOF_OG_TEMPLATE_VERSION = "1";

const OG_FONT_PATHS = [
  "/og-fonts/Archivo-400.ttf",
  "/og-fonts/Archivo-600.ttf",
  "/og-fonts/IBMPlexMono-500.ttf",
  "/og-fonts/Newsreader-400-italic.ttf",
  "/og-fonts/Newsreader-500.ttf",
] as const;

export interface ProofOgCardInput {
  proofId: number;
  curveId: CurveId;
  handle: string;
  utcDate: string;
  round: number;
  solveMs: number;
  computeMs: number | null;
  publicKeyHex: string;
  signatureHex: string;
  publicOrigin?: string;
}

type CurveFamilyId =
  | "weierstrass_a3"
  | "weierstrass_general"
  | "edwards"
  | "fourq_fp2"
  | "koblitz_j0"
  | "supersingular_k2"
  | "cp3_k3"
  | "mnt4_k4"
  | "mnt6_k6"
  | "bn_bls12";

interface CurveVisualSpec {
  accentHex: string;
  bandLabel: "Warm-up" | "Sprint" | "Marathon" | "Legacy" | "Production";
  family: CurveFamilyId;
}

export const CURVE_VISUALS: Record<CurveId, CurveVisualSpec> = {
  "ecdlp-36": { accentHex: "#0C635C", bandLabel: "Warm-up", family: "weierstrass_a3" },
  "ecdlp-52": { accentHex: "#166B3A", bandLabel: "Sprint", family: "weierstrass_a3" },
  "ecdlp-64": { accentHex: "#2F6A1B", bandLabel: "Sprint", family: "weierstrass_a3" },
  "ecdlp-80": { accentHex: "#7A5B00", bandLabel: "Marathon", family: "weierstrass_a3" },
  "ecdlp-96": { accentHex: "#944A00", bandLabel: "Marathon", family: "weierstrass_a3" },
  "eccp-109": { accentHex: "#9B4205", bandLabel: "Legacy", family: "weierstrass_general" },
  secp112r1: { accentHex: "#A03B0B", bandLabel: "Legacy", family: "weierstrass_a3" },
  curve125: { accentHex: "#A2350D", bandLabel: "Legacy", family: "edwards" },
  "eccp-131": { accentHex: "#A42F10", bandLabel: "Legacy", family: "weierstrass_general" },
  secp144k1: { accentHex: "#A32A14", bandLabel: "Legacy", family: "koblitz_j0" },
  p160: { accentHex: "#A32C12", bandLabel: "Legacy", family: "weierstrass_a3" },
  p192: { accentHex: "#9D1E1D", bandLabel: "Legacy", family: "weierstrass_a3" },
  fourq: { accentHex: "#88162B", bandLabel: "Production", family: "fourq_fp2" },
  ed25519: { accentHex: "#961524", bandLabel: "Production", family: "edwards" },
  secp256k1: { accentHex: "#7F1226", bandLabel: "Production", family: "koblitz_j0" },
  p256: { accentHex: "#64123C", bandLabel: "Production", family: "weierstrass_a3" },
  brainpoolp256r1: { accentHex: "#541348", bandLabel: "Production", family: "weierstrass_general" },
  p384: { accentHex: "#441452", bandLabel: "Production", family: "weierstrass_a3" },
  ed448: { accentHex: "#2F1E5E", bandLabel: "Production", family: "edwards" },
  p521: { accentHex: "#1D2F5F", bandLabel: "Production", family: "weierstrass_a3" },
  "ss-36": { accentHex: "#0C635C", bandLabel: "Warm-up", family: "supersingular_k2" },
  "ss-52": { accentHex: "#166B3A", bandLabel: "Sprint", family: "supersingular_k2" },
  "ss-128": { accentHex: "#2F6A1B", bandLabel: "Marathon", family: "supersingular_k2" },
  "ss-192": { accentHex: "#7A5B00", bandLabel: "Marathon", family: "supersingular_k2" },
  "bn-96": { accentHex: "#8D5200", bandLabel: "Marathon", family: "bn_bls12" },
  "ss-256": { accentHex: "#944A00", bandLabel: "Legacy", family: "supersingular_k2" },
  "mnt4-126": { accentHex: "#9B4205", bandLabel: "Legacy", family: "mnt4_k4" },
  "ss-320": { accentHex: "#A03B0B", bandLabel: "Legacy", family: "supersingular_k2" },
  "cp3-240": { accentHex: "#A2350D", bandLabel: "Legacy", family: "cp3_k3" },
  "mnt6-159": { accentHex: "#A32C12", bandLabel: "Legacy", family: "mnt6_k6" },
  "ss-384": { accentHex: "#A12517", bandLabel: "Legacy", family: "supersingular_k2" },
  "bn-128": { accentHex: "#9D1E1D", bandLabel: "Legacy", family: "bn_bls12" },
  "mnt4-298": { accentHex: "#9A1920", bandLabel: "Legacy", family: "mnt4_k4" },
  "bls12-256": { accentHex: "#8D1525", bandLabel: "Legacy", family: "bn_bls12" },
  bn254: { accentHex: "#961524", bandLabel: "Production", family: "bn_bls12" },
  "bls12-381": { accentHex: "#7F1226", bandLabel: "Production", family: "bn_bls12" },
};

// Exact 36-bulb incandescent LIVE sign coordinates (mirrored from TelemetryHeader.tsx)
export const SIGN_X = 668;
export const SIGN_Y = 26;
export const SIGN_W = 460;
export const SIGN_H = 176;
const BULB_ORIGIN_X = SIGN_X + 36;
const BULB_R = 11.3;

const LIVE_BULBS: ReadonlyArray<{ x: number; y: number; b: number; w: 0 | 1 }> = [
  // L
  { x: 0, y: 58, b: 0.99, w: 0 },
  { x: 0, y: 86, b: 0.91, w: 1 },
  { x: 0, y: 114, b: 1.0, w: 0 },
  { x: 0, y: 142, b: 0.95, w: 0 },
  { x: 0, y: 170, b: 0.98, w: 0 },
  { x: 26, y: 170, b: 0.88, w: 1 },
  { x: 52, y: 170, b: 0.95, w: 0 },
  // I
  { x: 104, y: 58, b: 0.93, w: 1 },
  { x: 130, y: 58, b: 1.0, w: 0 },
  { x: 156, y: 58, b: 0.96, w: 0 },
  { x: 130, y: 86, b: 0.97, w: 0 },
  { x: 130, y: 114, b: 0.9, w: 1 },
  { x: 130, y: 142, b: 0.99, w: 0 },
  { x: 104, y: 170, b: 0.95, w: 0 },
  { x: 130, y: 170, b: 0.98, w: 0 },
  { x: 156, y: 170, b: 0.89, w: 1 },
  // V
  { x: 208, y: 58, b: 0.97, w: 0 },
  { x: 208, y: 86, b: 0.92, w: 1 },
  { x: 221, y: 114, b: 0.99, w: 0 },
  { x: 233, y: 142, b: 0.94, w: 0 },
  { x: 246, y: 170, b: 1.0, w: 0 },
  { x: 259, y: 142, b: 0.9, w: 1 },
  { x: 271, y: 114, b: 0.97, w: 0 },
  { x: 284, y: 86, b: 0.86, w: 1 },
  { x: 284, y: 58, b: 0.96, w: 0 },
  // E
  { x: 336, y: 58, b: 0.98, w: 0 },
  { x: 362, y: 58, b: 0.92, w: 1 },
  { x: 388, y: 58, b: 0.99, w: 0 },
  { x: 336, y: 86, b: 0.95, w: 0 },
  { x: 336, y: 114, b: 1.0, w: 0 },
  { x: 362, y: 114, b: 0.94, w: 0 },
  { x: 384, y: 114, b: 0.88, w: 1 },
  { x: 336, y: 142, b: 0.96, w: 0 },
  { x: 336, y: 170, b: 0.99, w: 0 },
  { x: 362, y: 170, b: 0.91, w: 1 },
  { x: 388, y: 170, b: 0.97, w: 0 },
];

// Mathematically plotted real E(R) silhouettes on a 16x16 viewBox (mirrored from CurveGlyph.tsx)
function findRealRoot(a: number, b: number, lo: number, hi: number): number {
  let l = lo;
  let h = hi;
  for (let i = 0; i < 40; i++) {
    const mid = 0.5 * (l + h);
    if (mid * mid * mid + a * mid + b < 0) l = mid;
    else h = mid;
  }
  return h;
}

function plotWeierstrassPath(
  a: number,
  b: number,
  xRoot: number,
  xMax: number,
  scaleX: number,
  scaleY: number,
  cx: number,
  cy: number,
  steps = 26
): string {
  const upper: string[] = [];
  const lower: string[] = [];
  for (let i = 0; i <= steps; i++) {
    const u = i / steps;
    const x = xRoot + Math.pow(u, 1.5) * (xMax - xRoot);
    const y = Math.sqrt(Math.max(0, x * x * x + a * x + b));
    const px = (cx + x * scaleX).toFixed(2);
    const pyU = (cy - y * scaleY).toFixed(2);
    const pyL = (cy + y * scaleY).toFixed(2);
    upper.push(`${px} ${pyU}`);
    if (i > 0) lower.unshift(`${px} ${pyL}`);
  }
  return `M ${lower.join(" L ")} L ${upper.join(" L ")}`;
}

function plotEdwardsPath(c: number, radius: number, cx: number, cy: number, steps = 40): string {
  const pts: string[] = [];
  for (let i = 0; i < steps; i++) {
    const theta = (i / steps) * Math.PI * 2;
    const s = Math.sin(theta);
    const co = Math.cos(theta);
    const k = c * s * s * co * co;
    const r2 = k < 1e-9 ? 1 : (-1 + Math.sqrt(1 + 4 * k)) / (2 * k);
    const r = Math.sqrt(r2) * radius;
    pts.push(`${(cx + r * co).toFixed(2)} ${(cy + r * s).toFixed(2)}`);
  }
  return `M ${pts.join(" L ")} Z`;
}

const PATH_WEIERSTRASS_WAIST = plotWeierstrassPath(
  -3,
  2.35,
  findRealRoot(-3, 2.35, -3, -1),
  2.25,
  2.9,
  1.9,
  8.2,
  8
);
const PATH_WEIERSTRASS_OVAL =
  "M 2.3 8 C 2.3 5.7 5.5 5.4 6.5 8 C 5.5 10.6 2.3 10.3 2.3 8 Z";
const PATH_WEIERSTRASS_BRANCH = plotWeierstrassPath(
  -3,
  1.0,
  findRealRoot(-3, 1.0, 1.2, 2.0),
  2.65,
  4.1,
  1.95,
  2.6,
  8
);
const PATH_J0_CUBIC = plotWeierstrassPath(
  0,
  2.4,
  findRealRoot(0, 2.4, -2, 0),
  2.1,
  3.6,
  1.8,
  7.2,
  8
);
const PATH_SS_ORIGIN = plotWeierstrassPath(1, 0, 0, 2.05, 5.2, 1.95, 3.4, 8);
const PATH_EDWARDS_REAL = plotEdwardsPath(18, 6.1, 8, 8);

export function renderCurveGlyphShapes(
  family: CurveFamilyId,
  color: string,
  strokeScale = 1
): string {
  const sw = (v: number) => (v * strokeScale).toFixed(2);
  switch (family) {
    case "weierstrass_a3":
      return `<path d="${PATH_WEIERSTRASS_WAIST}" fill="none" stroke="${color}" stroke-width="${sw(1.55)}" stroke-linecap="round" stroke-linejoin="round"/>`;
    case "weierstrass_general":
      return (
        `<path d="${PATH_WEIERSTRASS_OVAL}" fill="none" stroke="${color}" stroke-width="${sw(1.45)}"/>` +
        `<path d="${PATH_WEIERSTRASS_BRANCH}" fill="none" stroke="${color}" stroke-width="${sw(1.5)}" stroke-linecap="round" stroke-linejoin="round"/>`
      );
    case "edwards":
      return `<path d="${PATH_EDWARDS_REAL}" fill="none" stroke="${color}" stroke-width="${sw(1.45)}" stroke-linejoin="round"/>`;
    case "fourq_fp2":
      return (
        `<path d="${PATH_EDWARDS_REAL}" fill="none" stroke="${color}" stroke-width="${sw(1.45)}" stroke-linejoin="round"/>` +
        `<polygon points="8,5.7 10.3,8 8,10.3 5.7,8" fill="${color}"/>`
      );
    case "koblitz_j0":
      return (
        `<path d="${PATH_J0_CUBIC}" fill="none" stroke="${color}" stroke-width="${sw(1.55)}" stroke-linecap="round" stroke-linejoin="round"/>` +
        `<circle cx="9.6" cy="8" r="1.35" fill="${color}"/>`
      );
    case "supersingular_k2":
      return (
        `<path d="${PATH_SS_ORIGIN}" fill="none" stroke="${color}" stroke-width="${sw(1.5)}" stroke-linecap="round" stroke-linejoin="round"/>` +
        `<path d="M 8.5 5.2 A 2.8 2.8 0 0 1 8.5 10.8" fill="none" stroke="${color}" stroke-width="${sw(1.2)}" stroke-dasharray="1.6 1.6" stroke-linecap="round"/>`
      );
    case "cp3_k3":
      return (
        `<path d="${PATH_WEIERSTRASS_WAIST}" fill="none" stroke="${color}" stroke-width="${sw(1.45)}" stroke-linecap="round" stroke-linejoin="round"/>` +
        `<polygon points="10.2,6.0 12.1,9.5 8.3,9.5" fill="${color}"/>`
      );
    case "mnt4_k4":
      return (
        `<path d="${PATH_WEIERSTRASS_WAIST}" fill="none" stroke="${color}" stroke-width="${sw(1.45)}" stroke-linecap="round" stroke-linejoin="round"/>` +
        `<rect x="8.8" y="6.6" width="2.8" height="2.8" transform="rotate(45 10.2 8)" fill="${color}"/>`
      );
    case "mnt6_k6":
      return (
        `<path d="${PATH_WEIERSTRASS_WAIST}" fill="none" stroke="${color}" stroke-width="${sw(1.45)}" stroke-linecap="round" stroke-linejoin="round"/>` +
        `<polygon points="10.2,5.9 12.0,7.0 12.0,9.0 10.2,10.1 8.4,9.0 8.4,7.0" fill="${color}"/>`
      );
    case "bn_bls12":
      return (
        `<path d="${PATH_J0_CUBIC}" fill="none" stroke="${color}" stroke-width="${sw(1.45)}" stroke-linecap="round" stroke-linejoin="round"/>` +
        `<path d="M 13.6 5.2 C 9.4 5.8 8.4 7 8.4 8 C 8.4 9 9.4 10.2 13.6 10.8" fill="none" stroke="${color}" stroke-width="${sw(1.25)}" stroke-linecap="round" opacity="0.78"/>`
      );
  }
}

export function escapeXml(value: string): string {
  return value
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function formatReadableUtcDate(utcDate: string): string {
  const m = utcDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return utcDate;
  const mon = MONTHS[Number(m[2]) - 1];
  if (!mon) return utcDate;
  return `${mon} ${Number(m[3])}, ${m[1]}`;
}

function formatDurationMs(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return "0ms";
  if (ms < 1000) return `${Math.round(ms)}ms`;
  const totalSec = Math.floor(ms / 1000);
  const remMs = Math.floor(ms % 1000);
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  const pad2 = (n: number) => String(n).padStart(2, "0");
  const pad3 = (n: number) => String(n).padStart(3, "0");
  if (h > 0) return `${h}h ${pad2(m)}m ${pad2(s)}s`;
  if (m > 0) return `${m}m ${pad2(s)}.${pad3(remMs)}s`;
  return `${s}.${pad3(remMs)}s`;
}

function middleTruncate(hex: string, head = 12, tail = 8): string {
  if (hex.length <= head + tail + 3) return hex;
  return `${hex.slice(0, head)}\u2026${hex.slice(-tail)}`;
}

function formatRoundCommas(round: number): string {
  return Math.trunc(round)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

export function renderLiveWordmarkBulbs(): string {
  return LIVE_BULBS.map((bulb) => {
    const cx = BULB_ORIGIN_X + bulb.x;
    const cy = bulb.y;
    const r = BULB_R;
    const spillR = r * 2.15;
    const filGlowR = r * 0.68;
    const fx1 = cx - r * 0.36;
    const fx2 = cx + r * 0.36;
    const fyBase = cy + r * 0.14;
    const fyTop = cy - r * 0.32;
    const fMidY = cy - r * 0.46;
    const specX = cx - r * 0.34;
    const specY = cy - r * 0.35;
    const rimPath = `M ${(cx + r * 0.14).toFixed(2)} ${(cy + r * 0.78).toFixed(2)} A ${(r * 0.8).toFixed(2)} ${(r * 0.8).toFixed(2)} 0 0 0 ${(cx + r * 0.76).toFixed(2)} ${(cy + r * 0.1).toFixed(2)}`;
    const glassFill = bulb.w === 1 ? "url(#og-glass-warm)" : "url(#og-glass)";
    return (
      `<g opacity="${bulb.b}">` +
      `<circle cx="${cx}" cy="${(cy + 0.8).toFixed(2)}" r="${(r + 0.85).toFixed(2)}" fill="#080605" opacity="0.82"/>` +
      `<circle cx="${cx}" cy="${cy}" r="${spillR.toFixed(2)}" fill="url(#og-spill)" opacity="0.62"/>` +
      `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${glassFill}"/>` +
      `<circle cx="${cx}" cy="${(cy - 0.5).toFixed(2)}" r="${filGlowR.toFixed(2)}" fill="url(#og-core)"/>` +
      `<path d="M ${fx1.toFixed(2)} ${fyBase.toFixed(2)} Q ${cx.toFixed(2)} ${fMidY.toFixed(2)} ${fx2.toFixed(2)} ${fyBase.toFixed(2)}" fill="none" stroke="#FFFDF5" stroke-width="2.1" stroke-linecap="round"/>` +
      `<circle cx="${cx}" cy="${fyTop.toFixed(2)}" r="1.4" fill="#FFFFFF"/>` +
      `<ellipse cx="${specX.toFixed(2)}" cy="${specY.toFixed(2)}" rx="2.6" ry="1.5" transform="rotate(-32 ${specX.toFixed(2)} ${specY.toFixed(2)})" fill="#FFFFFF" opacity="0.72"/>` +
      `<path d="${rimPath}" fill="none" stroke="#F8C868" stroke-width="1.15" stroke-linecap="round" opacity="0.48"/>` +
      `</g>`
    );
  }).join("");
}

/**
 * Generates the bespoke 1200x630 archival-editorial SVG specimen plate for any verified proof.
 * Pure, deterministic, zero network calls, and fully XML-escaped against untrusted input.
 */
export function buildProofOgSvg(input: ProofOgCardInput): string {
  const meta = getCurveMeta(input.curveId);
  const visual = CURVE_VISUALS[input.curveId];
  const h2c = RFC9380_SPECS[input.curveId];
  const isBreach = isBelowProductionLine(input.curveId);

  const accent = isBreach ? "#961524" : visual.accentHex;
  const readableDate = formatReadableUtcDate(input.utcDate);
  const solveStr = formatDurationMs(input.solveMs);
  const computeStr = input.computeMs !== null ? formatDurationMs(input.computeMs) : null;
  const roundStr = `#${formatRoundCommas(input.round)} \u00B7 quicknet`;

  const cleanOrigin = (input.publicOrigin || "https://ecdlp.live")
    .replace(/^https?:\/\//i, "")
    .replace(/\/+$/, "");
  const canonicalDisplay = `${cleanOrigin}/proof/${input.proofId}`;

  // Dynamic font sizing so 1..15-char handles and long durations never clip or collide
  const handleLen = input.handle.length;
  const handleFontSize = handleLen <= 10 ? 62 : handleLen <= 13 ? 52 : 45;
  const durationFontSize = solveStr.length <= 9 ? 64 : solveStr.length <= 12 ? 56 : 48;

  const trackLabel = meta.track === "pairing" ? "pairing curve" : "prime curve";
  const workPrefix = meta.expectedRhoOps.startsWith("~") ? "~" : "";
  const workUnit = meta.expectedRhoOps.split(" ").slice(1).join(" ") || "ops";
  const verb = isBreach ? "breached" : "solved";
  const schemeShort =
    input.curveId === "fourq"
      ? "SchnorrQ"
      : input.curveId === "ed448"
        ? "Ed448 (RFC 8032)"
        : input.curveId === "ed25519"
          ? "Ed25519 (RFC 8032)"
          : "ECDSA low-s (P1363)";
  const h2cSummary = `${h2c.rfcSection} \u00B7 ${h2c.map}`;
  const h2cDisplay =
    h2cSummary.length > 38 ? `${h2cSummary.slice(0, 37)}\u2026` : h2cSummary;

  const sigThumb = middleTruncate(input.signatureHex, 13, 9);
  const pubThumb = middleTruncate(input.publicKeyHex, 13, 9);

  const glyphEyebrow = renderCurveGlyphShapes(visual.family, accent, 1.05);
  const glyphWatermark = renderCurveGlyphShapes(visual.family, accent, 0.42);
  const footerCurveFlourish = renderCurveGlyphShapes("weierstrass_a3", "#6D2222", 1.05);

  const receiptRows: Array<[string, string]> = [
    ["drand round", roundStr],
    ["Hash-to-curve", h2cDisplay],
    ["Public key Q", pubThumb],
    ["Signature", sigThumb],
    ["Scheme", schemeShort],
  ];

  const receiptRowsSvg = receiptRows
    .map(([label, val], idx) => {
      const yLabel = 217 + idx * 54;
      const yVal = yLabel + 21;
      const divider =
        idx < receiptRows.length - 1
          ? `<line x1="768" y1="${yVal + 14}" x2="1110" y2="${yVal + 14}" stroke="#1B1414" stroke-opacity="0.08" stroke-width="1"/>`
          : "";
      return (
        `<text x="768" y="${yLabel}" font-family="Archivo" font-weight="400" font-size="12.5" fill="#756660">${escapeXml(label)}</text>` +
        `<text x="768" y="${yVal}" font-family="IBM Plex Mono Medium, IBM Plex Mono" font-weight="500" font-size="13.5" fill="#1B1414">${escapeXml(val)}</text>` +
        divider
      );
    })
    .join("");

  const sublineSvg = computeStr
    ? `<text x="92" y="468" font-family="Archivo" font-weight="400" font-size="15.5" fill="#574A45">Self-reported compute:<tspan dx="7" font-family="Archivo" font-weight="600" font-size="15.5" fill="#1B1414">${escapeXml(computeStr)}</tspan></text>`
    : `<g transform="translate(92, 456)">` +
      `<path d="M 1 7 L 5 11 L 13 2" fill="none" stroke="#27543E" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>` +
      `<text x="20" y="12" font-family="Archivo" font-weight="400" font-size="15" fill="#27543E">Signature &amp; drand BLS12-381 randomness verified</text>` +
      `</g>`;

  const breachBadgeSvg = isBreach
    ? `<rect x="330" y="47" width="256" height="30" rx="2" fill="#961524"/>` +
      `<text x="458" y="67" text-anchor="middle" font-family="Archivo" font-weight="600" font-size="12.5" letter-spacing="1.2" fill="#FAF7F1">PRODUCTION CANARY BREACHED</text>`
    : "";

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${PROOF_OG_WIDTH}" height="${PROOF_OG_HEIGHT}" viewBox="0 0 ${PROOF_OG_WIDTH} ${PROOF_OG_HEIGHT}">
  <defs>
    <linearGradient id="og-band-wash" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="${accent}" stop-opacity="${isBreach ? "0.11" : "0.065"}"/>
      <stop offset="100%" stop-color="${accent}" stop-opacity="0"/>
    </linearGradient>
    <radialGradient id="og-spill" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="#F59E32" stop-opacity="0.86"/>
      <stop offset="44%" stop-color="#C86618" stop-opacity="0.34"/>
      <stop offset="100%" stop-color="#171412" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="og-glass" cx="46%" cy="38%" r="58%">
      <stop offset="0%" stop-color="#FFFDF4"/>
      <stop offset="28%" stop-color="#FFE18F"/>
      <stop offset="62%" stop-color="#E48822"/>
      <stop offset="88%" stop-color="#8A3E0E"/>
      <stop offset="100%" stop-color="#451C06"/>
    </radialGradient>
    <radialGradient id="og-glass-warm" cx="46%" cy="38%" r="58%">
      <stop offset="0%" stop-color="#FFF4D4"/>
      <stop offset="28%" stop-color="#F7C96B"/>
      <stop offset="62%" stop-color="#D27418"/>
      <stop offset="88%" stop-color="#76320A"/>
      <stop offset="100%" stop-color="#3A1705"/>
    </radialGradient>
    <radialGradient id="og-core" cx="50%" cy="46%" r="50%">
      <stop offset="0%" stop-color="#FFFFFF" stop-opacity="1"/>
      <stop offset="46%" stop-color="#FFF0B8" stop-opacity="0.92"/>
      <stop offset="100%" stop-color="#EC962A" stop-opacity="0"/>
    </radialGradient>
  </defs>

  <!-- Archival cotton-rag paper surface + crisp top mineral pigment wash (zero horizontal banding) -->
  <rect x="0" y="0" width="${PROOF_OG_WIDTH}" height="${PROOF_OG_HEIGHT}" fill="#F4EFE6"/>
  <rect x="0" y="8" width="${PROOF_OG_WIDTH}" height="210" fill="url(#og-band-wash)"/>
  <rect x="0" y="0" width="${PROOF_OG_WIDTH}" height="8" fill="${accent}"/>

  <!-- Subtle architectural E(R) curve watermark aligned cleanly to the left column grid -->
  <g transform="translate(534, 122) scale(10.8)" opacity="0.068">
    ${glyphWatermark}
  </g>

  <!-- Top header bar: unified Archivo ECDLP + 36-bulb incandescent LIVE sign -->
  <g transform="translate(64, 38) scale(0.205)">
    <text x="6" y="179" font-family="Archivo" font-size="184" font-weight="600" letter-spacing="1" fill="#1B1414">E<tspan dx="1">C</tspan><tspan dx="2">D</tspan><tspan dx="1">L</tspan><tspan dx="-3">P</tspan></text>
    <rect x="${SIGN_X}" y="${SIGN_Y}" width="${SIGN_W}" height="${SIGN_H}" rx="4" fill="#171412"/>
    ${renderLiveWordmarkBulbs()}
  </g>
  ${breachBadgeSvg}

  <text x="1136" y="70" text-anchor="end" font-family="Archivo" font-weight="400" font-size="17" fill="#574A45">Proof #${input.proofId} &#183; ${escapeXml(readableDate)} UTC</text>
  <line x1="64" y1="102" x2="1136" y2="102" stroke="#1B1414" stroke-opacity="0.13" stroke-width="1"/>

  <!-- Left Editorial Specimen Masthead -->
  <g transform="translate(64, 140) scale(1.62)">
    ${glyphEyebrow}
  </g>
  <text x="102" y="160" font-family="Archivo" font-weight="600" font-size="21" fill="#1B1414">${escapeXml(meta.displayName)}<tspan dx="10" fill="#84736D" font-weight="400">&#183;</tspan><tspan dx="10" fill="${accent}" font-weight="600" font-size="18.5">${escapeXml(visual.bandLabel)}</tspan><tspan dx="10" fill="#84736D" font-weight="400">&#183;</tspan><tspan dx="10" fill="#524541" font-weight="600" font-size="18.5">${workPrefix}2</tspan><tspan dy="-6" fill="#524541" font-weight="600" font-size="13">${meta.effectiveSecurityBits}</tspan><tspan dy="6" dx="4" fill="#524541" font-weight="400" font-size="17.5">${escapeXml(workUnit)}</tspan></text>

  <!-- Solver Handle in Newsreader Editorial Display -->
  <text x="64" y="238" font-family="Newsreader" font-weight="500" font-size="${handleFontSize}" letter-spacing="-1.2" fill="#1B1414">${escapeXml(input.handle)}</text>

  <!-- Editorial Subtitle -->
  <text x="64" y="286" font-family="Newsreader" font-style="italic" font-weight="400" font-size="31" fill="${isBreach ? "#961524" : "#6D2222"}">${verb}<tspan dx="9" font-style="normal" font-weight="500" fill="#1B1414">${escapeXml(meta.displayName)}</tspan><tspan dx="10" font-family="Archivo" font-style="normal" font-weight="400" font-size="17.5" fill="#84736D">&#183;</tspan><tspan dx="10" font-family="Archivo" font-style="normal" font-weight="400" font-size="17.5" fill="#6E5F5A">${meta.bits}-bit ${trackLabel}</tspan></text>

  <!-- Official Verified Solve Time Plate -->
  <rect x="64" y="326" width="644" height="162" rx="2" fill="#FAF7F1" stroke="#1B1414" stroke-opacity="0.12" stroke-width="1"/>
  <rect x="64" y="326" width="5" height="162" fill="${accent}"/>
  <text x="92" y="359" font-family="Archivo" font-weight="400" font-size="15" fill="#6E5F5A">Verified solve time &#183; elapsed since 00:00 UTC</text>
  <text x="92" y="432" font-family="Archivo" font-weight="600" font-size="${durationFontSize}" letter-spacing="-1.5" fill="#1B1414">${escapeXml(solveStr)}</text>
  ${sublineSvg}

  <!-- Right Cryptographic Proof Receipt Slip (Booktabs Vellum Plate) -->
  <rect x="740" y="138" width="396" height="350" rx="2" fill="#FAF7F1" stroke="#1B1414" stroke-opacity="0.14" stroke-width="1"/>
  <rect x="740" y="138" width="396" height="3" fill="#1B1414"/>

  <text x="768" y="172" font-family="Archivo" font-weight="600" font-size="12.5" letter-spacing="1.4" fill="#6D2222">PROOF RECEIPT</text>
  <g transform="translate(1042, 160)">
    <path d="M 1 7 L 4.5 10.5 L 11.5 2.5" fill="none" stroke="#27543E" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
    <text x="17" y="11" font-family="Archivo" font-weight="600" font-size="13.5" fill="#27543E">Verified</text>
  </g>
  <line x1="768" y1="186" x2="1110" y2="186" stroke="#1B1414" stroke-opacity="0.15" stroke-width="1"/>

  ${receiptRowsSvg}

  <!-- Archival Double-Hairline Footer (mirrors site Footer.tsx) -->
  <line x1="64" y1="534" x2="1136" y2="534" stroke="#1B1414" stroke-opacity="0.22" stroke-width="1"/>
  <line x1="64" y1="538" x2="1136" y2="538" stroke="#1B1414" stroke-opacity="0.11" stroke-width="0.75"/>

  <text x="64" y="576" font-family="IBM Plex Mono Medium, IBM Plex Mono" font-weight="500" font-size="15.5" fill="#574A45">${escapeXml(canonicalDisplay)}</text>

  <g transform="translate(877, 562) scale(1.15)">
    ${footerCurveFlourish}
  </g>
  <text x="1136" y="576" text-anchor="end" font-family="Archivo" font-weight="400" font-size="15.5" fill="#6E5F5A">Built by<tspan dx="6" font-family="Newsreader" font-style="italic" font-weight="400" font-size="19" fill="#6D2222">cryptography.consulting</tspan></text>
</svg>`;
}

let wasmInitPromise: Promise<void> | null = null;
let cachedAssetFontsPromise: Promise<Uint8Array[]> | null = null;

async function ensureResvgInitialized(): Promise<void> {
  if (!wasmInitPromise) {
    wasmInitPromise = initWasm(resvgWasm).catch((err) => {
      wasmInitPromise = null;
      throw err;
    });
  }
  await wasmInitPromise;
}

export async function loadProofOgFontsFromAssets(
  assets: Fetcher,
  origin = "https://ecdlp.live"
): Promise<Uint8Array[]> {
  if (!cachedAssetFontsPromise) {
    const cleanOrigin = origin.replace(/\/+$/, "");
    cachedAssetFontsPromise = Promise.all(
      OG_FONT_PATHS.map(async (fontPath) => {
        const res = await assets.fetch(new Request(`${cleanOrigin}${fontPath}`, { method: "GET" }));
        if (!res.ok) {
          throw new Error(`Failed to load OG font asset ${fontPath}: HTTP ${res.status}`);
        }
        return new Uint8Array(await res.arrayBuffer());
      })
    ).catch((err) => {
      cachedAssetFontsPromise = null;
      throw err;
    });
  }
  return cachedAssetFontsPromise;
}

/**
 * Rasterizes any 1200x630 archival OG SVG into a crisp PNG using @resvg/resvg-wasm.
 */
export async function renderSvgToOgPng(
  svg: string,
  fontBuffers: Uint8Array[]
): Promise<Uint8Array> {
  await ensureResvgInitialized();
  const resvg = new Resvg(svg, {
    fitTo: { mode: "width", value: PROOF_OG_WIDTH },
    font: {
      fontBuffers,
      loadSystemFonts: false,
      defaultFontFamily: "Archivo",
    },
  });
  const rendered = resvg.render();
  try {
    return rendered.asPng();
  } finally {
    rendered.free();
    resvg.free();
  }
}

/**
 * Rasterizes the 1200x630 proof SVG into a crisp PNG using @resvg/resvg-wasm.
 */
export async function renderProofOgPng(
  input: ProofOgCardInput,
  fontBuffers: Uint8Array[]
): Promise<Uint8Array> {
  return renderSvgToOgPng(buildProofOgSvg(input), fontBuffers);
}
