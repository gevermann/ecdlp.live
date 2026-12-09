/**
 * Shared pure-SVG Asymptotic Danger Zone plate renderer for BOTH:
 *   1. The live /hall-of-fame in-browser Export Plate studio (PNG + Vector SVG)
 *   2. The CLI batch generator (scripts/render-asymptotic-danger-zone.mjs)
 *
 * Uses strictly erasable TypeScript syntax and zero bundler path aliases so Node 24+,
 * Vite 6, TypeScript 5.8, and Vitest can all import this module directly.
 */

export type DangerZoneTrack = "prime" | "pairing";
export type DangerZoneThemeId = "day" | "night";
export type DangerZoneArchetype =
  | "stage-wide"
  | "stage-tall"
  | "social-wide"
  | "social-og"
  | "panoramic"
  | "compact-chat"
  | "square"
  | "portrait"
  | "vertical"
  | "mobile-chat"
  | "mobile-square"
  | "mobile-portrait"
  | "mobile-phone";

export interface DangerZonePreset {
  id: string;
  name: string;
  shortName: string;
  group: "Small Screen & Messages" | "Twitter / X & Social" | "Large Slides & Stage";
  aspect: string;
  venue: string;
  width: number;
  height: number;
  scale: number;
  archetype: DangerZoneArchetype;
}

export interface BuildDangerZonePlateOptions {
  track: DangerZoneTrack;
  preset: DangerZonePreset;
  themeId: DangerZoneThemeId;
  /** Map from curveId -> sorted ascending solve times in seconds */
  solvedMap: Map<string, number[]>;
  /** Minimum starting bits: 80 (default: Prime >= 2^40 work / Pairing >= 2^34 SS-128+) or 36 (full range) */
  startBits?: number;
  /** Short month/year stamp, e.g. "Dec 2026" */
  dateLabel?: string;
  /** Optional raw CSS string (e.g. embedded base64 @font-face rules) injected into <defs> */
  embeddedFontCss?: string;
}

interface ThemePalette {
  id: DangerZoneThemeId;
  label: string;
  bgTop: string;
  bgMid: string;
  bgBot: string;
  paper: string;
  paperLift: string;
  ink: string;
  inkBody: string;
  inkSecondary: string;
  inkMuted: string;
  inkFaint: string;
  inkDeepLabel: string;
  rule: string;
  oxblood: string;
  coneFillOp: number;
  coneEdgeOp: number;
  coneRefOp: number;
  coneSquiggleOp: number;
  prodLine: string;
  danger: string;
  dangerText: string;
  dangerHatchOp: number;
  dangerWash0: number;
  dangerWash50: number;
  dangerWash100: number;
  dangerEdgeOp: number;
  dangerSquiggleOp: number;
  gridStrongOp: number;
  gridNormOp: number;
  gridMinorOp: number;
  gridXSolvedOp: number;
  gridXUnbrokenOp: number;
  spineOp: number;
  baselineOp: number;
  observedPathOp: number;
  liveSignBg: string;
  liveSignStroke: string;
  tones: Record<string, string>;
}

interface CurveCatalogItem {
  id: string;
  clusterIds?: string[];
  label: string;
  compact: string;
  tiny?: string;
  bits: number;
  tone: string;
  seg: "A" | "B" | "C";
}

interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

interface PointObstacle {
  x: number;
  y: number;
  r: number;
}

interface LabelInput {
  id: string;
  text: string;
  cx: number;
  cy: number;
  dotRadius: number;
  fontSize: number;
  priority: number;
  preferSide: "above" | "below";
}

interface PlacedLabel {
  id: string;
  text: string;
  cx: number;
  cy: number;
  x: number;
  y: number;
  textAnchor: "start" | "middle" | "end";
  box: Rect;
  leader: { x1: number; y1: number; x2: number; y2: number } | null;
}

const SEC_PER_YEAR = 31_557_600;
const LOG10_2 = Math.LOG10E * Math.LN2;
const RATE_REF = 1e12;

export const FALLBACK_LIVE_RECORDS: Record<string, number[]> = {
  "ecdlp-36": [0.854, 0.91, 1.04, 1.18, 1.29],
  "ecdlp-52": [0.755, 0.89, 1.12, 1.38, 1.62],
  "ecdlp-64": [1.074, 1.42, 1.98, 2.55, 3.12],
  "ecdlp-80": [1.46, 3.18, 5.4, 8.9, 14.2],
  "ecdlp-96": [32.084, 98.4, 240.0, 512.0, 1180.0],
  "eccp-109": [44012.637],
  secp112r1: [104581.055],
  "ss-36": [0.636, 0.78, 0.92, 1.05, 1.19],
  "ss-52": [0.895, 1.12, 1.38, 1.72, 2.1],
  "ss-128": [2.13, 3.4, 5.2, 7.8, 11.4],
  "ss-192": [15.144, 28.4, 54.0, 92.0, 148.0],
  "ss-256": [428.872, 1180.0, 2940.0],
};

export const DANGER_ZONE_THEMES: Record<DangerZoneThemeId, ThemePalette> = {
  day: {
    id: "day",
    label: "Daylight Rag Paper",
    bgTop: "#f8f4ec",
    bgMid: "#f5f0e7",
    bgBot: "#ede5d8",
    paper: "#f5f0e7",
    paperLift: "#faf7f1",
    ink: "#1b1414",
    inkBody: "#4c3f3b",
    inkSecondary: "#524541",
    inkMuted: "#574a45",
    inkFaint: "#6d5d57",
    inkDeepLabel: "#3a191c",
    rule: "#1b1414",
    oxblood: "#6d2222",
    coneFillOp: 0.082,
    coneEdgeOp: 0.24,
    coneRefOp: 0.54,
    coneSquiggleOp: 0.66,
    prodLine: "#7f1226",
    danger: "#a61c24",
    dangerText: "#8f1820",
    dangerHatchOp: 0.16,
    dangerWash0: 0.058,
    dangerWash50: 0.098,
    dangerWash100: 0.145,
    dangerEdgeOp: 0.54,
    dangerSquiggleOp: 0.36,
    gridStrongOp: 0.14,
    gridNormOp: 0.072,
    gridMinorOp: 0.045,
    gridXSolvedOp: 0.055,
    gridXUnbrokenOp: 0.032,
    spineOp: 0.16,
    baselineOp: 0.28,
    observedPathOp: 0.34,
    liveSignBg: "#171412",
    liveSignStroke: "rgba(23, 20, 18, 0.35)",
    tones: {
      teal: "#0c635c",
      forest: "#166b3a",
      olive: "#2f6a1b",
      ochre: "#7a5b00",
      amber: "#944a00",
      sienna: "#9b4205",
      terracotta: "#a03b0b",
      copper: "#a2350d",
      vermilion: "#a32c12",
      cinnabar: "#a12517",
      carmine: "#9d1e1d",
      garnet: "#9a1920",
      rose: "#961524",
      burgundy: "#7f1226",
      plum: "#64123c",
      mulberry: "#541348",
      amethyst: "#441452",
      indigo: "#2f1e5e",
      prussian: "#1d2f5f",
    },
  },
  night: {
    id: "night",
    label: "Nocturnal Specimen Folio",
    bgTop: "#1a1614",
    bgMid: "#141110",
    bgBot: "#0f0d0c",
    paper: "#141110",
    paperLift: "#1c1816",
    ink: "#ede6da",
    inkBody: "#ccc1b3",
    inkSecondary: "#bdb1a3",
    inkMuted: "#9a8d80",
    inkFaint: "#877b6f",
    inkDeepLabel: "#e4d8ca",
    rule: "#ede6da",
    oxblood: "#d46d64",
    coneFillOp: 0.115,
    coneEdgeOp: 0.3,
    coneRefOp: 0.62,
    coneSquiggleOp: 0.72,
    prodLine: "#cf6774",
    danger: "#e06d70",
    dangerText: "#f08a8e",
    dangerHatchOp: 0.18,
    dangerWash0: 0.068,
    dangerWash50: 0.115,
    dangerWash100: 0.175,
    dangerEdgeOp: 0.62,
    dangerSquiggleOp: 0.42,
    gridStrongOp: 0.15,
    gridNormOp: 0.075,
    gridMinorOp: 0.045,
    gridXSolvedOp: 0.062,
    gridXUnbrokenOp: 0.034,
    spineOp: 0.19,
    baselineOp: 0.3,
    observedPathOp: 0.42,
    liveSignBg: "#110e0d",
    liveSignStroke: "rgba(237, 230, 218, 0.22)",
    tones: {
      teal: "#4fbbae",
      forest: "#5eb97e",
      olive: "#93bc5d",
      ochre: "#deb048",
      amber: "#e49547",
      sienna: "#e78449",
      terracotta: "#e87650",
      copper: "#e77054",
      vermilion: "#e66a58",
      cinnabar: "#e4665e",
      carmine: "#e26265",
      garnet: "#e0606b",
      rose: "#df5f71",
      burgundy: "#d6637d",
      plum: "#c86f9e",
      mulberry: "#be76b4",
      amethyst: "#b47ec9",
      indigo: "#958ad8",
      prussian: "#7da0dc",
    },
  },
};

export const DANGER_ZONE_PRESETS: readonly DangerZonePreset[] = [
  {
    id: "mobile-chat-4x3",
    name: "Phone Chat Bubble (4:3 · Small Screen)",
    shortName: "Chat Bubble · 4:3 (Small Screen)",
    group: "Small Screen & Messages",
    aspect: "4:3",
    venue: "iMessage, Signal, WhatsApp, Slack & Discord bubbles (readable unexpanded)",
    width: 440,
    height: 330,
    scale: 3,
    archetype: "mobile-chat",
  },
  {
    id: "mobile-square-1x1",
    name: "Phone Square (1:1 · Small Screen)",
    shortName: "Phone Square · 1:1 (Small Screen)",
    group: "Small Screen & Messages",
    aspect: "1:1",
    venue: "Messages, mobile X / Bluesky, Discord & Telegram",
    width: 420,
    height: 420,
    scale: 3,
    archetype: "mobile-square",
  },
  {
    id: "mobile-card-4x5",
    name: "Phone Portrait Card (4:5 · Small Screen)",
    shortName: "Phone Portrait · 4:5 (Small Screen)",
    group: "Small Screen & Messages",
    aspect: "4:5",
    venue: "Phone-native iMessage, WhatsApp, Signal & mobile X portrait",
    width: 420,
    height: 525,
    scale: 3,
    archetype: "mobile-portrait",
  },
  {
    id: "mobile-phone-9x16",
    name: "Full-Screen Phone Poster (9:16 · Small Screen)",
    shortName: "Full-Screen Phone · 9:16 (Small Screen)",
    group: "Small Screen & Messages",
    aspect: "9:16",
    venue: "Full-screen phone view, vertical stories & mobile saves",
    width: 400,
    height: 712,
    scale: 3,
    archetype: "mobile-phone",
  },
  {
    id: "twitter-16x9",
    name: "Twitter / X Post (16:9)",
    shortName: "Twitter / X Post · 16:9",
    group: "Twitter / X & Social",
    aspect: "16:9",
    venue: "X / Twitter single image, Bluesky, Mastodon, LinkedIn feed",
    width: 1200,
    height: 675,
    scale: 2,
    archetype: "social-wide",
  },
  {
    id: "social-og",
    name: "Open Graph / Link Card (1.91:1)",
    shortName: "Open Graph Card · 1.91:1",
    group: "Twitter / X & Social",
    aspect: "1.91:1",
    venue: "Link unfurls, X summary_large_image, Substack & blog share cards",
    width: 1200,
    height: 630,
    scale: 2,
    archetype: "social-og",
  },
  {
    id: "square-1x1",
    name: "High-Detail Square Plate (1:1)",
    shortName: "High-Detail Square · 1:1",
    group: "Twitter / X & Social",
    aspect: "1:1",
    venue: "Desktop X carousels, LinkedIn, Instagram & print handouts",
    width: 1080,
    height: 1080,
    scale: 2,
    archetype: "square",
  },
  {
    id: "slide-16x9",
    name: "Conference Slide (16:9 · 4K)",
    shortName: "Conference Slide · 16:9 (4K)",
    group: "Large Slides & Stage",
    aspect: "16:9",
    venue: "Keynote, PowerPoint, Google Slides, conference projectors",
    width: 1920,
    height: 1080,
    scale: 2,
    archetype: "stage-wide",
  },
  {
    id: "slide-4x3",
    name: "Academic Slide / Paper Plate (4:3)",
    shortName: "Academic / Beamer · 4:3",
    group: "Large Slides & Stage",
    aspect: "4:3",
    venue: "LaTeX Beamer, university lectures, technical reports, PDF figures",
    width: 1440,
    height: 1080,
    scale: 2,
    archetype: "stage-tall",
  },
  {
    id: "banner-21x9",
    name: "Ultrawide Banner / Stage Hero (21:9)",
    shortName: "Ultrawide Banner · 21:9",
    group: "Large Slides & Stage",
    aspect: "21:9",
    venue: "Ultrawide stage screens, newsletter heroes, GitHub README headers",
    width: 1680,
    height: 720,
    scale: 2,
    archetype: "panoramic",
  },
];

const PRIME_CURVES: readonly CurveCatalogItem[] = [
  { id: "ecdlp-36", label: "36b", compact: "36b", bits: 18, tone: "teal", seg: "A" },
  { id: "ecdlp-52", label: "52b", compact: "52b", bits: 26, tone: "forest", seg: "A" },
  { id: "ecdlp-64", label: "64b", compact: "64b", bits: 32, tone: "olive", seg: "A" },
  { id: "ecdlp-80", label: "80b", compact: "80b", bits: 40, tone: "ochre", seg: "A" },
  { id: "ecdlp-96", label: "96b", compact: "96b", bits: 48, tone: "amber", seg: "A" },
  { id: "eccp-109", label: "ECCp-109", compact: "ECCp-109", bits: 54, tone: "sienna", seg: "A" },
  { id: "secp112r1", label: "secp112r1", compact: "secp112r1", bits: 56, tone: "terracotta", seg: "A" },
  { id: "curve125", label: "Curve125", compact: "Curve125", bits: 61, tone: "copper", seg: "A" },
  { id: "eccp-131", label: "ECCp-131", compact: "ECCp-131", bits: 65, tone: "vermilion", seg: "A" },
  { id: "secp144k1", label: "secp144k1", compact: "secp144k1", bits: 71, tone: "cinnabar", seg: "A" },
  { id: "p160", label: "P-160", compact: "P-160", bits: 80, tone: "carmine", seg: "A" },
  { id: "p192", label: "P-192", compact: "P-192", bits: 96, tone: "garnet", seg: "A" },
  { id: "fourq", label: "FourQ", compact: "FourQ", bits: 122, tone: "rose", seg: "B" },
  { id: "ed25519", label: "Ed25519", compact: "Ed25519", bits: 126, tone: "burgundy", seg: "B" },
  {
    id: "p256",
    clusterIds: ["secp256k1", "p256", "brainpoolp256r1"],
    label: "secp256k1 · P-256 · BP256r1",
    compact: "secp256k1 · P-256",
    tiny: "P-256 · 256k1",
    bits: 128,
    tone: "burgundy",
    seg: "B",
  },
  { id: "p384", label: "P-384", compact: "P-384", bits: 192, tone: "plum", seg: "C" },
  { id: "ed448", label: "Ed448", compact: "Ed448", bits: 223, tone: "amethyst", seg: "C" },
  { id: "p521", label: "P-521", compact: "P-521", bits: 261, tone: "prussian", seg: "C" },
];

const PAIRING_CURVES: readonly CurveCatalogItem[] = [
  { id: "ss-36", label: "SS-36", compact: "SS-36", bits: 18, tone: "teal", seg: "A" },
  { id: "ss-52", label: "SS-52", compact: "SS-52", bits: 26, tone: "forest", seg: "A" },
  { id: "ss-128", label: "SS-128", compact: "SS-128", bits: 34, tone: "olive", seg: "A" },
  { id: "ss-192", label: "SS-192", compact: "SS-192", bits: 42, tone: "ochre", seg: "A" },
  { id: "bn-96", label: "BN-96", compact: "BN-96", bits: 47, tone: "amber", seg: "A" },
  { id: "ss-256", label: "SS-256", compact: "SS-256", bits: 49, tone: "sienna", seg: "A" },
  { id: "mnt4-126", label: "MNT4-126", compact: "MNT4-126", bits: 52, tone: "terracotta", seg: "A" },
  { id: "ss-320", label: "SS-320", compact: "SS-320", bits: 55, tone: "copper", seg: "A" },
  { id: "cp3-240", label: "CP3-240", compact: "CP3-240", bits: 57, tone: "vermilion", seg: "A" },
  { id: "mnt6-159", label: "MNT6-159", compact: "MNT6-159", bits: 58, tone: "cinnabar", seg: "A" },
  { id: "ss-384", label: "SS-384", compact: "SS-384", bits: 60, tone: "carmine", seg: "A" },
  { id: "bn-128", label: "BN-128", compact: "BN-128", bits: 64, tone: "garnet", seg: "A" },
  { id: "mnt4-298", label: "MNT4-298", compact: "MNT4-298", bits: 75, tone: "rose", seg: "A" },
  { id: "bls12-256", label: "BLS12-256", compact: "BLS12-256", bits: 85, tone: "burgundy", seg: "A" },
  { id: "bn254", label: "BN254", compact: "BN254", bits: 100, tone: "burgundy", seg: "A" },
  { id: "bls12-381", label: "BLS12-381", compact: "BLS12-381", bits: 124, tone: "plum", seg: "B" },
];

// Authentic 36-bulb incandescent LIVE sign coordinates (from TelemetryHeader.tsx)
const SIGN_X = 668;
const SIGN_Y = 26;
const SIGN_W = 460;
const SIGN_H = 176;
const BULB_ORIGIN_X = SIGN_X + 36;
const BULB_R = 11.3;
const LIVE_BULBS = [
  { x: 0, y: 58, b: 0.99, w: 0 },
  { x: 0, y: 86, b: 0.91, w: 1 },
  { x: 0, y: 114, b: 1.0, w: 0 },
  { x: 0, y: 142, b: 0.95, w: 0 },
  { x: 0, y: 170, b: 0.98, w: 0 },
  { x: 26, y: 170, b: 0.88, w: 1 },
  { x: 52, y: 170, b: 0.95, w: 0 },
  { x: 104, y: 58, b: 0.93, w: 1 },
  { x: 130, y: 58, b: 1.0, w: 0 },
  { x: 156, y: 58, b: 0.96, w: 0 },
  { x: 130, y: 86, b: 0.97, w: 0 },
  { x: 130, y: 114, b: 0.9, w: 1 },
  { x: 130, y: 142, b: 0.99, w: 0 },
  { x: 104, y: 170, b: 0.95, w: 0 },
  { x: 130, y: 170, b: 0.98, w: 0 },
  { x: 156, y: 170, b: 0.89, w: 1 },
  { x: 208, y: 58, b: 0.97, w: 0 },
  { x: 208, y: 86, b: 0.92, w: 1 },
  { x: 221, y: 114, b: 0.99, w: 0 },
  { x: 233, y: 142, b: 0.94, w: 0 },
  { x: 246, y: 170, b: 1.0, w: 0 },
  { x: 259, y: 142, b: 0.9, w: 1 },
  { x: 271, y: 114, b: 0.97, w: 0 },
  { x: 284, y: 86, b: 0.86, w: 1 },
  { x: 284, y: 58, b: 0.96, w: 0 },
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

export function inferDangerZoneArchetype(width: number, height: number): DangerZoneArchetype {
  const ratio = width / height;
  if (width <= 540) {
    if (ratio >= 1.15) return "mobile-chat";
    if (ratio >= 0.92) return "mobile-square";
    if (ratio >= 0.7) return "mobile-portrait";
    return "mobile-phone";
  }
  if (ratio >= 2.15) return "panoramic";
  if (ratio >= 1.82) return "social-og";
  if (ratio >= 1.62) return width >= 1500 ? "stage-wide" : "social-wide";
  if (ratio >= 1.38) return width <= 1050 ? "compact-chat" : "stage-tall";
  if (ratio >= 1.18) return "stage-tall";
  if (ratio >= 0.92) return "square";
  if (ratio >= 0.72) return "portrait";
  return "vertical";
}

function escapeXml(str: string): string {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function expectedLogSec(bits: number, rate = RATE_REF): number {
  return bits * LOG10_2 - Math.log10(rate);
}

function estimateLabelWidth(text: string, fontSize: number, serif = false): number {
  let units = 0;
  for (const ch of text) {
    if ("MWGOQDCUHN".includes(ch)) units += 0.76;
    else if (ch >= "A" && ch <= "Z") units += 0.67;
    else if (ch === "m" || ch === "w") units += 0.85;
    else if ("iljtfrI1-.,:;·' ".includes(ch)) units += 0.37;
    else if ("×–—≤≥".includes(ch)) units += 0.64;
    else units += 0.58;
  }
  return units * fontSize * (serif ? 0.96 : 1.07);
}

function wrapTextLines(text: string, maxWidth: number, fontSize: number, serif = false): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (current && estimateLabelWidth(candidate, fontSize, serif) > maxWidth) {
      lines.push(current);
      current = word;
    } else {
      current = candidate;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function computeTextBox(
  x: number,
  y: number,
  textAnchor: "start" | "middle" | "end",
  width: number,
  fontSize: number
): Rect {
  const left =
    textAnchor === "start" ? x : textAnchor === "end" ? x - width : x - width / 2;
  return {
    left,
    right: left + width,
    top: y - fontSize * 0.82,
    bottom: y + fontSize * 0.24,
  };
}

function rectsOverlap(a: Rect, b: Rect, gapX = 0, gapY = 0): boolean {
  return (
    a.left < b.right + gapX &&
    a.right + gapX > b.left &&
    a.top < b.bottom + gapY &&
    a.bottom + gapY > b.top
  );
}

function rectOverlapArea(a: Rect, b: Rect, gapX = 0, gapY = 0): number {
  const ox =
    Math.min(a.right + gapX / 2, b.right + gapX / 2) -
    Math.max(a.left - gapX / 2, b.left - gapX / 2);
  const oy =
    Math.min(a.bottom + gapY / 2, b.bottom + gapY / 2) -
    Math.max(a.top - gapY / 2, b.top - gapY / 2);
  return ox > 0 && oy > 0 ? ox * oy : 0;
}

function rectIntersectsCircle(r: Rect, c: PointObstacle, pad = 0): boolean {
  const rad = c.r + pad;
  const closestX = Math.max(r.left, Math.min(c.x, r.right));
  const closestY = Math.max(r.top, Math.min(c.y, r.bottom));
  const dx = c.x - closestX;
  const dy = c.y - closestY;
  return dx * dx + dy * dy < rad * rad;
}

function rectInsideBounds(r: Rect, bounds: Rect): boolean {
  return (
    r.left >= bounds.left &&
    r.right <= bounds.right &&
    r.top >= bounds.top &&
    r.bottom <= bounds.bottom
  );
}

function pointToRectDist(px: number, py: number, r: Rect) {
  const nx = Math.max(r.left, Math.min(px, r.right));
  const ny = Math.max(r.top, Math.min(py, r.bottom));
  return { dist: Math.hypot(px - nx, py - ny), nx, ny };
}

function segmentsIntersect(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
  dx: number,
  dy: number
): boolean {
  const ccw = (p1x: number, p1y: number, p2x: number, p2y: number, p3x: number, p3y: number) =>
    (p3y - p1y) * (p2x - p1x) > (p2y - p1y) * (p3x - p1x);
  return (
    ccw(ax, ay, cx, cy, dx, dy) !== ccw(bx, by, cx, cy, dx, dy) &&
    ccw(ax, ay, bx, by, cx, cy) !== ccw(ax, ay, bx, by, dx, dy)
  );
}

function segmentIntersectsRect(ax: number, ay: number, bx: number, by: number, r: Rect): boolean {
  if (
    Math.max(ax, bx) < r.left ||
    Math.min(ax, bx) > r.right ||
    Math.max(ay, by) < r.top ||
    Math.min(ay, by) > r.bottom
  ) {
    return false;
  }
  if (
    (ax >= r.left && ax <= r.right && ay >= r.top && ay <= r.bottom) ||
    (bx >= r.left && bx <= r.right && by >= r.top && by <= r.bottom)
  ) {
    return true;
  }
  return (
    segmentsIntersect(ax, ay, bx, by, r.left, r.top, r.right, r.top) ||
    segmentsIntersect(ax, ay, bx, by, r.right, r.top, r.right, r.bottom) ||
    segmentsIntersect(ax, ay, bx, by, r.right, r.bottom, r.left, r.bottom) ||
    segmentsIntersect(ax, ay, bx, by, r.left, r.bottom, r.left, r.top)
  );
}

function buildCandidates(input: LabelInput, compact: boolean, scaleFactor: number) {
  const r = input.dotRadius;
  const fs = input.fontSize;
  const s = scaleFactor;
  const nearAbove = r + (compact ? 6.5 : 8.5) * s;
  const nearBelow = r + fs * 0.92 + (compact ? 4.5 : 6) * s;
  const sideGap = r + (compact ? 6.5 : 8.5) * s;
  const midY = fs * 0.32;
  const preferBelow = input.preferSide === "below";

  const ring1: Array<{ dx: number; dy: number; anchor: "start" | "middle" | "end"; cost: number }> =
    preferBelow
      ? [
          { dx: 0, dy: nearBelow, anchor: "middle", cost: 0 },
          { dx: 0, dy: -nearAbove, anchor: "middle", cost: 1.0 },
          { dx: sideGap, dy: midY + 4 * s, anchor: "start", cost: 1.5 },
          { dx: -sideGap, dy: midY - 4 * s, anchor: "end", cost: 1.6 },
          { dx: sideGap, dy: -nearAbove + 2 * s, anchor: "start", cost: 2.0 },
          { dx: -sideGap, dy: nearBelow - 1 * s, anchor: "end", cost: 2.1 },
        ]
      : [
          { dx: 0, dy: -nearAbove, anchor: "middle", cost: 0 },
          { dx: 0, dy: nearBelow, anchor: "middle", cost: 1.0 },
          { dx: -sideGap, dy: midY - 4 * s, anchor: "end", cost: 1.5 },
          { dx: sideGap, dy: midY + 4 * s, anchor: "start", cost: 1.6 },
          { dx: -sideGap, dy: -nearAbove + 2 * s, anchor: "end", cost: 2.0 },
          { dx: sideGap, dy: nearBelow - 1 * s, anchor: "start", cost: 2.1 },
        ];

  const vStep = (compact ? 13 : 16) * s;
  const hStep = (compact ? 11 : 15) * s;
  const ring2: Array<{ dx: number; dy: number; anchor: "start" | "middle" | "end"; cost: number }> =
    [];
  for (const tier of [1, 2, 3, 4]) {
    const baseCost = 3.2 + tier * 2.4;
    const upY = -(nearAbove + tier * vStep);
    const dnY = nearBelow + tier * vStep;
    const order = preferBelow ? [dnY, upY] : [upY, dnY];
    for (let oi = 0; oi < order.length; oi++) {
      const dy = order[oi];
      const sidePenalty = oi * 0.7;
      ring2.push({ dx: 0, dy, anchor: "middle", cost: baseCost + sidePenalty });
      ring2.push({ dx: -hStep * tier, dy, anchor: "end", cost: baseCost + 0.55 + sidePenalty });
      ring2.push({ dx: hStep * tier, dy, anchor: "start", cost: baseCost + 0.65 + sidePenalty });
      ring2.push({ dx: -hStep * 0.65, dy, anchor: "middle", cost: baseCost + 0.8 + sidePenalty });
      ring2.push({ dx: hStep * 0.65, dy, anchor: "middle", cost: baseCost + 0.85 + sidePenalty });
    }
  }
  return [...ring1, ...ring2];
}

function placeChartLabels(
  inputs: LabelInput[],
  opts: {
    bounds: Rect;
    fixedObstacles: Rect[];
    softPointObstacles: PointObstacle[];
    polyline: Array<{ x: number; y: number }>;
    gapX: number;
    gapY: number;
    compact: boolean;
    scaleFactor: number;
  }
): PlacedLabel[] {
  const {
    bounds,
    fixedObstacles,
    softPointObstacles,
    polyline,
    gapX,
    gapY,
    compact,
    scaleFactor,
  } = opts;

  const allDots = inputs.map((i) => ({ x: i.cx, y: i.cy, r: i.dotRadius }));
  const sorted = [...inputs].sort((a, b) => {
    if (b.priority !== a.priority) return b.priority - a.priority;
    return a.cx - b.cx;
  });

  const placed: PlacedLabel[] = [];

  for (const item of sorted) {
    const width = estimateLabelWidth(item.text, item.fontSize);
    const candidates = buildCandidates(item, compact, scaleFactor);

    let bestScore = Infinity;
    let bestChoice: { x: number; y: number; anchor: "start" | "middle" | "end"; box: Rect } | null =
      null;

    for (const cand of candidates) {
      let x = item.cx + cand.dx;
      const y = item.cy + cand.dy;
      const anchor = cand.anchor;
      let box = computeTextBox(x, y, anchor, width, item.fontSize);

      if (box.left < bounds.left) {
        const shift = bounds.left - box.left;
        if (shift <= width * 0.85) {
          x += shift;
          box = computeTextBox(x, y, anchor, width, item.fontSize);
        }
      } else if (box.right > bounds.right) {
        const shift = box.right - bounds.right;
        if (shift <= width * 0.85) {
          x -= shift;
          box = computeTextBox(x, y, anchor, width, item.fontSize);
        }
      }

      let score = cand.cost;
      if (!rectInsideBounds(box, bounds)) {
        const outL = Math.max(0, bounds.left - box.left);
        const outR = Math.max(0, box.right - bounds.right);
        const outT = Math.max(0, bounds.top - box.top);
        const outB = Math.max(0, box.bottom - bounds.bottom);
        score += 18000 + (outL + outR + outT + outB) * 200;
      }

      for (const prev of placed) {
        if (rectsOverlap(box, prev.box, gapX, gapY)) {
          score += 6500 + rectOverlapArea(box, prev.box, gapX, gapY) * 28;
        }
      }

      for (const obs of fixedObstacles) {
        if (rectsOverlap(box, obs, 4, 3)) {
          score += 5500 + rectOverlapArea(box, obs, 4, 3) * 24;
        }
      }

      for (const d of allDots) {
        if (rectIntersectsCircle(box, d, 3.2 * scaleFactor)) {
          score += 4800;
        }
      }

      for (const sp of softPointObstacles) {
        if (rectIntersectsCircle(box, sp, 1.5 * scaleFactor)) {
          score += 32;
        }
      }

      if (polyline.length >= 2) {
        for (let i = 0; i < polyline.length - 1; i++) {
          const p0 = polyline[i];
          const p1 = polyline[i + 1];
          if (segmentIntersectsRect(p0.x, p0.y, p1.x, p1.y, box)) {
            score += 45;
          }
        }
      }

      if (score < bestScore) {
        bestScore = score;
        bestChoice = { x, y, anchor, box };
        if (score === 0) break;
      }
    }

    const chosen = bestChoice ?? {
      x: item.cx,
      y: item.cy - item.dotRadius - 8,
      anchor: "middle" as const,
      box: computeTextBox(item.cx, item.cy - item.dotRadius - 8, "middle", width, item.fontSize),
    };

    const { dist, nx, ny } = pointToRectDist(item.cx, item.cy, chosen.box);
    const leaderThreshold = item.dotRadius + (compact ? 11 : 14) * scaleFactor;
    let leader: { x1: number; y1: number; x2: number; y2: number } | null = null;
    if (dist > leaderThreshold) {
      const dx = nx - item.cx;
      const dy = ny - item.cy;
      const len = Math.hypot(dx, dy) || 1;
      const startOffset = item.dotRadius + 2.5 * scaleFactor;
      const endOffset = 2.5 * scaleFactor;
      if (len > startOffset + endOffset + 2) {
        leader = {
          x1: item.cx + (dx / len) * startOffset,
          y1: item.cy + (dy / len) * startOffset,
          x2: nx - (dx / len) * endOffset,
          y2: ny - (dy / len) * endOffset,
        };
      }
    }

    placed.push({
      id: item.id,
      text: item.text,
      cx: item.cx,
      cy: item.cy,
      x: chosen.x,
      y: chosen.y,
      textAnchor: chosen.anchor,
      box: chosen.box,
      leader,
    });
  }

  return placed;
}

function selectNonOverlappingTicks<T extends { x: number; isSolved: boolean; isAnchor: boolean }>(
  ticks: T[],
  minGapPx: number
): T[] {
  const kept: T[] = [];
  for (const t of ticks) {
    if (kept.length === 0) {
      kept.push(t);
      continue;
    }
    const prev = kept[kept.length - 1];
    const dx = t.x - prev.x;
    if (dx >= minGapPx) {
      kept.push(t);
    } else if (t.isAnchor && !prev.isAnchor) {
      kept[kept.length - 1] = t;
    } else if (t.isSolved && !prev.isSolved && !prev.isAnchor) {
      kept[kept.length - 1] = t;
    }
  }
  return kept;
}

function spreadLightBubbles(
  bestY: number,
  otherSecs: number[],
  yOfSec: (sec: number) => number,
  minPx = 3.8
) {
  const kept: Array<{ sec: number; y: number; rankIdx: number }> = [];
  const ys = [bestY];
  otherSecs.forEach((sec, idx) => {
    const y = yOfSec(sec);
    if (ys.every((prevY) => Math.abs(prevY - y) >= minPx)) {
      kept.push({ sec, y, rankIdx: idx });
      ys.push(y);
    }
  });
  return kept;
}

function renderWordmarkSvg(x: number, y: number, height: number, theme: ThemePalette, idPrefix: string) {
  const scale = height / 196;
  const width = 1134 * scale;
  const bulbsSvg = LIVE_BULBS.map((bulb) => {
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
    const glassFill =
      bulb.w === 1 ? `url(#${idPrefix}ecdlp-glass-warm)` : `url(#${idPrefix}ecdlp-glass)`;
    return `<g opacity="${bulb.b}">
      <circle cx="${cx}" cy="${(cy + 0.8).toFixed(2)}" r="${(r + 0.85).toFixed(2)}" fill="#080605" opacity="0.82" />
      <circle cx="${cx}" cy="${cy}" r="${spillR.toFixed(2)}" fill="url(#${idPrefix}ecdlp-spill)" opacity="${(0.64 * bulb.b).toFixed(2)}" />
      <circle cx="${cx}" cy="${cy}" r="${r}" fill="${glassFill}" />
      <path d="M ${fx1.toFixed(1)} ${(fyBase + 2.2).toFixed(1)} L ${fx1.toFixed(1)} ${fyTop.toFixed(1)} Q ${cx.toFixed(1)} ${fMidY.toFixed(1)} ${fx2.toFixed(1)} ${fyTop.toFixed(1)} L ${fx2.toFixed(1)} ${(fyBase + 2.2).toFixed(1)}" fill="none" stroke="#FFF9DF" stroke-width="1.9" stroke-linecap="round" opacity="0.92" />
      <circle cx="${cx}" cy="${(cy - 1.5).toFixed(1)}" r="${filGlowR.toFixed(2)}" fill="url(#${idPrefix}ecdlp-core)" opacity="0.88" />
      <circle cx="${specX.toFixed(1)}" cy="${specY.toFixed(1)}" r="${(r * 0.22).toFixed(2)}" fill="#FFFFFF" opacity="0.72" />
    </g>`;
  }).join("");

  return {
    width,
    svg: `<g transform="translate(${x.toFixed(1)}, ${y.toFixed(1)}) scale(${scale.toFixed(5)}) translate(0, -16)">
      <text x="6" y="179" font-family="Archivo, Helvetica Neue, sans-serif" font-size="184" font-weight="600" letter-spacing="1" fill="${theme.ink}">E<tspan dx="1">C</tspan><tspan dx="2">D</tspan><tspan dx="1">L</tspan><tspan dx="-3">P</tspan></text>
      <rect x="${SIGN_X}" y="${SIGN_Y}" width="${SIGN_W}" height="${SIGN_H}" rx="4" fill="${theme.liveSignBg}" stroke="${theme.liveSignStroke}" stroke-width="2.5" />
      ${bulbsSvg}
    </g>`,
  };
}

function corridorSquiggle(
  cx: number,
  cy: number,
  localSlope: number,
  localConeHalfY: number,
  theme: ThemePalette,
  s: number
) {
  const len = Math.hypot(1, localSlope);
  const ux = 1 / len;
  const uy = -localSlope / len;
  const nx = -uy;
  const ny = ux;
  const halfH = localConeHalfY * (1 / len) + 7.5 * s;
  const curve = 3.8 * s;
  const sep = 4.4 * s;
  const wave = (offset: number) => {
    const mx = cx + ux * offset;
    const my = cy + uy * offset;
    const ax = mx - nx * halfH,
      ay = my - ny * halfH;
    const bx = mx + nx * halfH,
      by = my + ny * halfH;
    const c1x = mx - nx * (halfH * 0.35) + ux * curve,
      c1y = my - ny * (halfH * 0.35) + uy * curve;
    const c2x = mx + nx * (halfH * 0.35) - ux * curve,
      c2y = my + ny * (halfH * 0.35) - uy * curve;
    return { ax, ay, bx, by, c1x, c1y, c2x, c2y };
  };
  const w1 = wave(-sep);
  const w2 = wave(sep);
  const p1 = `M ${w1.ax.toFixed(1)},${w1.ay.toFixed(1)} C ${w1.c1x.toFixed(1)},${w1.c1y.toFixed(1)} ${w1.c2x.toFixed(1)},${w1.c2y.toFixed(1)} ${w1.bx.toFixed(1)},${w1.by.toFixed(1)}`;
  const p2 = `M ${w2.ax.toFixed(1)},${w2.ay.toFixed(1)} C ${w2.c1x.toFixed(1)},${w2.c1y.toFixed(1)} ${w2.c2x.toFixed(1)},${w2.c2y.toFixed(1)} ${w2.bx.toFixed(1)},${w2.by.toFixed(1)}`;
  const mask =
    `M ${w1.ax.toFixed(1)},${w1.ay.toFixed(1)} ` +
    `C ${w1.c1x.toFixed(1)},${w1.c1y.toFixed(1)} ${w1.c2x.toFixed(1)},${w1.c2y.toFixed(1)} ${w1.bx.toFixed(1)},${w1.by.toFixed(1)} ` +
    `L ${w2.bx.toFixed(1)},${w2.by.toFixed(1)} ` +
    `C ${w2.c2x.toFixed(1)},${w2.c2y.toFixed(1)} ${w2.c1x.toFixed(1)},${w2.c1y.toFixed(1)} ${w2.ax.toFixed(1)},${w2.ay.toFixed(1)} Z`;
  return `
    <path d="${mask}" fill="${theme.paper}" />
    <path d="${p1}" fill="none" stroke="${theme.oxblood}" stroke-opacity="${theme.coneSquiggleOp}" stroke-width="${(1.35 * s).toFixed(2)}" stroke-linecap="round" />
    <path d="${p2}" fill="none" stroke="${theme.oxblood}" stroke-opacity="${theme.coneSquiggleOp}" stroke-width="${(1.35 * s).toFixed(2)}" stroke-linecap="round" />
  `;
}

function verticalSquiggleMask(
  xMid: number,
  yTop: number,
  yBot: number,
  amp: number,
  periods: number,
  gap: number
) {
  const steps = 40;
  const leftPts: Array<[number, number]> = [];
  const rightPts: Array<[number, number]> = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const y = yTop + t * (yBot - yTop);
    const dx = Math.sin(t * Math.PI * 2 * periods) * amp;
    leftPts.push([xMid - gap / 2 + dx, y]);
    rightPts.push([xMid + gap / 2 + dx, y]);
  }
  const leftPath = "M " + leftPts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" L ");
  const rightPath = "M " + rightPts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" L ");
  const maskPoly =
    "M " +
    leftPts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" L ") +
    " L " +
    [...rightPts]
      .reverse()
      .map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`)
      .join(" L ") +
    " Z";
  return { leftPath, rightPath, maskPoly };
}

function smallAxisSquiggleX(xCenter: number, yLine: number, theme: ThemePalette, s: number) {
  const g = 4.2 * s;
  const h = 6.6 * s;
  const c = 3.4 * s;
  const p1 = `M ${(xCenter - g).toFixed(1)},${(yLine + h).toFixed(1)} C ${(xCenter - g - c).toFixed(1)},${(yLine + 1.8 * s).toFixed(1)} ${(xCenter - g + c).toFixed(1)},${(yLine - 1.8 * s).toFixed(1)} ${(xCenter - g).toFixed(1)},${(yLine - h).toFixed(1)}`;
  const p2 = `M ${(xCenter + g).toFixed(1)},${(yLine + h).toFixed(1)} C ${(xCenter + g - c).toFixed(1)},${(yLine + 1.8 * s).toFixed(1)} ${(xCenter + g + c).toFixed(1)},${(yLine - 1.8 * s).toFixed(1)} ${(xCenter + g).toFixed(1)},${(yLine - h).toFixed(1)}`;
  return `
    <rect x="${(xCenter - g - 1).toFixed(1)}" y="${(yLine - h - 2).toFixed(1)}" width="${(g * 2 + 2).toFixed(1)}" height="${(h * 2 + 4).toFixed(1)}" fill="${theme.paper}" />
    <path d="${p1}" fill="none" stroke="${theme.inkMuted}" stroke-width="${(1.3 * s).toFixed(2)}" stroke-linecap="round" />
    <path d="${p2}" fill="none" stroke="${theme.inkMuted}" stroke-width="${(1.3 * s).toFixed(2)}" stroke-linecap="round" />
  `;
}

function smallAxisSquiggleY(xAxis: number, yCenter: number, theme: ThemePalette, s: number) {
  const g = 4.0 * s;
  const w = 7.0 * s;
  const c = 3.1 * s;
  const p1 = `M ${(xAxis - w).toFixed(1)},${(yCenter - g).toFixed(1)} C ${(xAxis - 1.8 * s).toFixed(1)},${(yCenter - g - c).toFixed(1)} ${(xAxis + 1.8 * s).toFixed(1)},${(yCenter - g + c).toFixed(1)} ${(xAxis + w).toFixed(1)},${(yCenter - g).toFixed(1)}`;
  const p2 = `M ${(xAxis - w).toFixed(1)},${(yCenter + g).toFixed(1)} C ${(xAxis - 1.8 * s).toFixed(1)},${(yCenter + g - c).toFixed(1)} ${(xAxis + 1.8 * s).toFixed(1)},${(yCenter + g + c).toFixed(1)} ${(xAxis + w).toFixed(1)},${(yCenter + g).toFixed(1)}`;
  return `
    <rect x="${(xAxis - w - 2).toFixed(1)}" y="${(yCenter - g - 1).toFixed(1)}" width="${(w * 2 + 4).toFixed(1)}" height="${(g * 2 + 2).toFixed(1)}" fill="${theme.paper}" />
    <path d="${p1}" fill="none" stroke="${theme.inkMuted}" stroke-width="${(1.3 * s).toFixed(2)}" stroke-linecap="round" />
    <path d="${p2}" fill="none" stroke="${theme.inkMuted}" stroke-width="${(1.3 * s).toFixed(2)}" stroke-linecap="round" />
  `;
}

/**
 * Dedicated phone-native small-screen SVG renderer (400-440px logical width @ 3x Retina).
 *
 * Designed specifically for small screens (iMessage/Signal/WhatsApp bubbles, Slack previews,
 * mobile social feeds, and full-screen phones) where every label, tick, and takeaway must be
 * immediately readable at ~320-390px physical width without pinch-zooming:
 * - True phone-scale typography (20-26px headline, 11-13px labels & ticks, 12-16px callout)
 * - Plots all curves along the collinear cone while labeling only 5-6 iconic security landmarks
 * - Streamlined 5-6 anchor axis ticks, bolder strokes, zero overlapping text
 */
function buildSmallScreenPlateSvg(opts: BuildDangerZonePlateOptions): string {
  const {
    track,
    preset,
    themeId,
    solvedMap,
    startBits = 80,
    dateLabel = new Date().toLocaleDateString("en-US", {
      month: "short",
      year: "numeric",
      timeZone: "UTC",
    }),
    embeddedFontCss = "",
  } = opts;

  const isPairing = track === "pairing";
  const theme = DANGER_ZONE_THEMES[themeId];
  const W = preset.width;
  const H = preset.height;
  const arch = preset.archetype as "mobile-chat" | "mobile-square" | "mobile-portrait" | "mobile-phone";
  const idPrefix = `dz-${track}-${preset.id}-${themeId}-`;

  const isChat = arch === "mobile-chat";
  const isSquare = arch === "mobile-square";
  const isPortrait = arch === "mobile-portrait";
  const isPhone = arch === "mobile-phone";
  const hasTopBar = isPortrait || isPhone;
  const hasCallout = isPortrait || isPhone;

  const k = Math.max(0.85, Math.min(1.25, W / (isChat ? 440 : isPhone ? 400 : 420)));

  const padX = Math.round((isChat ? 16 : 18) * k);
  const padTop = Math.round((isChat ? 13 : isSquare ? 16 : isPortrait ? 18 : 22) * k);
  const padBot = Math.round((isChat ? 10 : isSquare ? 13 : isPortrait ? 14 : 18) * k);
  const innerW = W - padX * 2;

  const titleSize = +((isChat ? 20 : isSquare ? 22 : isPortrait ? 23.5 : isPairing ? 25.5 : 23.2) * k).toFixed(1);
  const subSize = +((isChat ? 10.8 : isSquare ? 11.6 : isPortrait ? 12 : 12.6) * k).toFixed(1);
  const wordmarkH = +((isChat ? 14.5 : isSquare ? 15.5 : isPortrait ? 16 : 17) * k).toFixed(1);
  const wordmarkW = (1134 / 196) * wordmarkH;
  const axisFont = +((isChat ? 10.2 : isSquare ? 10.8 : 11.2) * k).toFixed(1);
  const axisTitleFont = +((isChat ? 10.2 : 11) * k).toFixed(1);
  const labelFont = +((isChat ? 11 : isSquare ? 11.4 : 11.8) * k).toFixed(1);
  const dotR = +((isChat ? 4.4 : 4.8) * k).toFixed(1);
  const hollowR = +((isChat ? 3.7 : 4.1) * k).toFixed(1);
  const bandFont = +((isChat ? 11.4 : isSquare ? 12.2 : 12.6) * k).toFixed(1);
  const prodFont = +((isChat ? 10.8 : 11.6) * k).toFixed(1);
  const hypFont = +((isChat ? 10.4 : 11.2) * k).toFixed(1);
  const wmFont = +((isChat ? 13.5 : isSquare ? 14.5 : 15) * k).toFixed(1);
  const legendFont = +((isChat ? 10.2 : isSquare ? 10.6 : 11) * k).toFixed(1);

  const titleText = isChat
    ? isPairing
      ? "Pairing Danger Zone"
      : "ECDLP Danger Zone"
    : isPairing
      ? isPhone
        ? "Pairing-Curve Asymptotic Danger Zone"
        : "Pairing Asymptotic Danger Zone"
      : "ECDLP Asymptotic Danger Zone";

  const subtitleText = isChat
    ? isPairing
      ? "Hardware shifts up the cone; a red-zone break is asymptotic."
      : "Hardware shifts up the cone; a red-zone break is asymptotic."
    : isPairing
      ? "Hardware shifts vertically in the cone. A break in red signals a sharper exTNFS or quantum attack."
      : "Hardware shifts vertically in the cone. A break in red signals a new algorithm or quantum attack.";

  const brandTag = isPairing ? `Pairing canary · ${dateLabel}` : `Prime canary · ${dateLabel}`;

  // === 1. PHONE-NATIVE MASTHEAD ===
  let mastheadSvg = "";
  let headerRuleY: number;

  if (hasTopBar) {
    const wm = renderWordmarkSvg(padX, padTop, wordmarkH, theme, idPrefix);
    mastheadSvg += wm.svg;
    mastheadSvg += `<text x="${(W - padX).toFixed(1)}" y="${(padTop + wordmarkH * 0.74).toFixed(1)}" text-anchor="end" fill="${theme.inkFaint}" font-family="Newsreader, Georgia, serif" font-style="italic" font-size="${(11.4 * k).toFixed(1)}">${escapeXml(brandTag)}</text>`;
    const barY = padTop + wordmarkH + Math.round(10 * k);
    mastheadSvg += `<line x1="${padX}" y1="${barY}" x2="${W - padX}" y2="${barY}" stroke="${theme.rule}" stroke-opacity="0.12" stroke-width="1" />`;

    const titleLines =
      isPhone && isPairing
        ? ["Pairing-Curve", "Asymptotic Danger Zone"]
        : wrapTextLines(titleText, innerW, titleSize, true);
    let curY = barY + Math.round(10 * k) + titleSize * 0.85;
    for (const line of titleLines) {
      mastheadSvg += `<text x="${padX}" y="${curY.toFixed(1)}" fill="${theme.ink}" font-family="Newsreader, Georgia, serif" font-size="${titleSize}" font-weight="500" letter-spacing="-0.02em">${escapeXml(line)}</text>`;
      curY += titleSize * 1.12;
    }
    const subLines = wrapTextLines(subtitleText, innerW, subSize, false);
    curY += Math.round(2 * k);
    for (const line of subLines) {
      mastheadSvg += `<text x="${padX}" y="${curY.toFixed(1)}" fill="${theme.inkBody}" font-family="Archivo, sans-serif" font-size="${subSize}">${escapeXml(line)}</text>`;
      curY += subSize * 1.42;
    }
    headerRuleY = curY + Math.round(4 * k);
    mastheadSvg += `<line x1="${padX}" y1="${headerRuleY.toFixed(1)}" x2="${W - padX}" y2="${headerRuleY.toFixed(1)}" stroke="${theme.rule}" stroke-opacity="0.11" stroke-width="1" />`;
  } else {
    // Compact single-header for 4:3 chat bubble & 1:1 phone square
    const wmX = W - padX - wordmarkW;
    const wm = renderWordmarkSvg(wmX, padTop + 2, wordmarkH, theme, idPrefix);
    mastheadSvg += wm.svg;
    const titleMaxW = innerW - wordmarkW - Math.round(10 * k);
    const effTitleSize =
      estimateLabelWidth(titleText, titleSize, true) > titleMaxW
        ? +(titleSize * Math.max(0.84, titleMaxW / estimateLabelWidth(titleText, titleSize, true))).toFixed(1)
        : titleSize;
    const titleY = padTop + effTitleSize * 0.85;
    mastheadSvg += `<text x="${padX}" y="${titleY.toFixed(1)}" fill="${theme.ink}" font-family="Newsreader, Georgia, serif" font-size="${effTitleSize}" font-weight="500" letter-spacing="-0.02em">${escapeXml(titleText)}</text>`;

    const subLines = wrapTextLines(subtitleText, innerW, subSize, false);
    let curY = titleY + Math.round((isChat ? 14 : 16) * k);
    for (const line of subLines) {
      mastheadSvg += `<text x="${padX}" y="${curY.toFixed(1)}" fill="${theme.inkBody}" font-family="Archivo, sans-serif" font-size="${subSize}">${escapeXml(line)}</text>`;
      curY += subSize * 1.38;
    }
    headerRuleY = curY + Math.round(2 * k);
    mastheadSvg += `<line x1="${padX}" y1="${headerRuleY.toFixed(1)}" x2="${W - padX}" y2="${headerRuleY.toFixed(1)}" stroke="${theme.rule}" stroke-opacity="0.12" stroke-width="1" />`;
  }

  // === 2. FOOTER & BELOW-CHART TAKEAWAY RESERVATION ===
  const footerHeight = isChat
    ? Math.round(22 * k)
    : isPhone
      ? Math.round(52 * k)
      : Math.round(38 * k);
  const footerRuleY = H - padBot - footerHeight;

  let calloutH = 0;
  let calloutY = 0;
  let readingKeyH = 0;
  let readingKeyY = 0;
  const calloutTitleSize = +((isPhone ? 15.8 : 14.8) * k).toFixed(1);
  const calloutBodySize = +((isPhone ? 12.2 : 11.6) * k).toFixed(1);
  const calloutNoteSize = +((isPhone ? 11.2 : 10.6) * k).toFixed(1);
  const calloutTitle = "Danger zone: asymptotic breakthrough";
  const calloutBody = isPairing
    ? "A verified break in ≤ 1 yr at ≥ 2⁷⁰ work cannot come from faster hardware alone; it indicates a sharper exTNFS or quantum attack."
    : "A verified break in ≤ 1 yr at ≥ 2⁷⁰ work cannot come from faster hardware alone; it indicates a sub-generic or quantum attack.";
  const calloutNote = "Publishing window ≤ 1 yr · far below hardware cone";
  let calloutBodyLines: string[] = [];

  if (hasCallout) {
    calloutBodyLines = wrapTextLines(calloutBody, innerW - Math.round(14 * k), calloutBodySize, false);
    calloutH =
      Math.round(calloutTitleSize * 1.2) +
      Math.round(calloutBodyLines.length * calloutBodySize * 1.38) +
      (isPhone ? Math.round(calloutNoteSize * 1.55) : 0) +
      Math.round(8 * k);
    if (isPhone) {
      readingKeyH = Math.round(76 * k);
      readingKeyY = footerRuleY - Math.round(14 * k) - readingKeyH;
      calloutY = readingKeyY - Math.round(16 * k) - calloutH;
    } else {
      calloutY = footerRuleY - Math.round(14 * k) - calloutH;
    }
  }

  // === 3. CHART FRAME ===
  const chartTopY = headerRuleY + Math.round((isChat ? 6 : 8) * k);
  const chartBotY = hasCallout ? calloutY - Math.round(12 * k) : footerRuleY - Math.round(6 * k);
  const plotPadL = Math.round((isChat ? 42 : 44) * k);
  const plotPadR = Math.round(10 * k);
  const plotPadT = Math.round((isChat ? 12 : 15) * k);
  const plotPadB = Math.round((isChat ? 29 : 34) * k);

  const padL = padX + plotPadL;
  const xEnd = W - padX - plotPadR;
  const padT = chartTopY + plotPadT;
  const baseY = chartBotY - plotPadB;
  const plotW = xEnd - padL;
  const plotH = baseY - padT;

  // === 4. CURVES & CURATED LANDMARKS ===
  const minBits = startBits <= 36 ? 18 : isPairing ? 34 : 40;
  const catalog = isPairing ? PAIRING_CURVES : PRIME_CURVES;
  const activeCurves = catalog.filter((c) => c.bits >= minBits);

  // Curated landmark IDs labeled on small screens so zero text turns into soup
  const primeLandmarks = isChat
    ? new Set(["ecdlp-80", "secp112r1", "p160", "p256", "p521"])
    : new Set(["ecdlp-80", "secp112r1", "p160", "p192", "p256", "p521"]);
  const pairingLandmarks = isChat
    ? new Set(["ss-128", "ss-256", "bn-128", "bn254", "bls12-381"])
    : new Set(["ss-128", "ss-192", "ss-256", "bn-128", "bn254", "bls12-381"]);
  const landmarkIds = isPairing ? pairingLandmarks : primeLandmarks;

  const solvedItems: Array<CurveCatalogItem & { displayLabel: string; accent: string; sec: number; others: number[]; isLandmark: boolean }> = [];
  const unbrokenItems: Array<CurveCatalogItem & { displayLabel: string; accent: string; isLandmark: boolean }> = [];

  for (const c of activeCurves) {
    const idsToCheck = c.clusterIds ?? [c.id];
    let bestSecs: number[] = [];
    for (const cid of idsToCheck) {
      const secs = solvedMap.get(cid);
      if (secs && secs.length > 0) bestSecs = bestSecs.concat(secs);
    }
    bestSecs.sort((a, b) => a - b);

    const displayLabel = c.id === "p256" ? "P-256" : c.compact;
    const accent = theme.tones[c.tone] ?? theme.oxblood;
    const isLandmark = landmarkIds.has(c.id);

    if (bestSecs.length > 0) {
      solvedItems.push({ ...c, displayLabel, accent, sec: bestSecs[0], others: bestSecs.slice(1), isLandmark });
    } else {
      unbrokenItems.push({ ...c, displayLabel, accent, isLandmark });
    }
  }

  // Always promote the current frontier solved curve to a landmark
  const lastSolved = solvedItems[solvedItems.length - 1];
  if (lastSolved) lastSolved.isLandmark = true;
  const frontierId = lastSolved?.id ?? (isPairing ? "ss-256" : "secp112r1");

  // === 5. COLLINEAR STRAIGHT-LINE + NARROWING CONE GEOMETRY ===
  const Y_MIN_LOG = startBits <= 36 ? -3.35 : isPairing ? -3.2 : -1.5;
  const B_REF_BASE = (Y_MIN_LOG + Math.log10(RATE_REF)) / LOG10_2;
  const segAB0 = startBits <= 36 ? 15 : isPairing ? 30 : 36;

  const gapPx = Math.max(12, Math.min(18, Math.round(plotW * 0.042)));
  const SEG_A = isPairing
    ? { b0: segAB0, b1: 106, x0: padL, x1: padL + Math.round((plotW - gapPx) * 0.74) }
    : { b0: segAB0, b1: 103, x0: padL, x1: padL + Math.round((plotW - gapPx * 2) * 0.56) };
  const SEG_B = isPairing
    ? { b0: 112, b1: 136, x0: SEG_A.x1 + gapPx, x1: xEnd }
    : {
        b0: 117,
        b1: 137,
        x0: SEG_A.x1 + gapPx,
        x1: SEG_A.x1 + gapPx + Math.round((plotW - gapPx * 2) * 0.16),
      };
  const SEG_C = isPairing
    ? null
    : { b0: 178, b1: 274, x0: SEG_B.x1 + gapPx, x1: xEnd };

  const sA = (SEG_A.x1 - SEG_A.x0) / (SEG_A.b1 - SEG_A.b0);
  const sB = (SEG_B.x1 - SEG_B.x0) / (SEG_B.b1 - SEG_B.b0);
  const sC = SEG_C ? (SEG_C.x1 - SEG_C.x0) / (SEG_C.b1 - SEG_C.b0) : 0;

  const topInset = Math.max(8, Math.round(plotH * 0.04));
  const xRefBase = SEG_A.x0 + sA * (B_REF_BASE - SEG_A.b0);
  const slope = (baseY - (padT + topInset)) / (xEnd - xRefBase);
  const yRef = (x: number) => baseY - slope * (x - xRefBase);

  const xOf = (bits: number) => {
    if (bits <= SEG_A.b1) return SEG_A.x0 + (bits - SEG_A.b0) * sA;
    if (!SEG_C || bits <= SEG_B.b1 + 8) return SEG_B.x0 + (bits - SEG_B.b0) * sB;
    return SEG_C.x0 + (bits - SEG_C.b0) * sC;
  };

  const pyA = (slope * sA) / LOG10_2;
  const pyB = (slope * sB) / LOG10_2;
  const pyC = SEG_C ? (slope * sC) / LOG10_2 : pyB;
  const refA0 = expectedLogSec(SEG_A.b0);
  const refB0 = expectedLogSec(SEG_B.b0);
  const refC0 = SEG_C ? expectedLogSec(SEG_C.b0) : refB0;
  const yA0 = yRef(SEG_A.x0);
  const yB0 = yRef(SEG_B.x0);
  const yC0 = SEG_C ? yRef(SEG_C.x0) : yB0;

  const yOfLog = (logSec: number, seg: "A" | "B" | "C" = "A") => {
    if (seg === "A") return yA0 - pyA * (logSec - refA0);
    if (seg === "B") return yB0 - pyB * (logSec - refB0);
    return yC0 - pyC * (logSec - refC0);
  };
  const yOfSec = (sec: number) => yOfLog(Math.log10(Math.max(sec, 1e-4)), "A");

  const break1X = (SEG_A.x1 + SEG_B.x0) / 2;
  const break1Y = yRef(break1X);
  const break2X = SEG_C ? (SEG_B.x1 + SEG_C.x0) / 2 : null;
  const break2Y = break2X !== null ? yRef(break2X) : null;
  const prodLineX = xOf(isPairing ? 93 : 119);

  const coneSpan = Math.max(1, xEnd - padL);
  const CONE_HALF_START = Math.max(13, plotH * 0.075);
  const CONE_HALF_END = Math.max(4.2, plotH * 0.02);
  const coneHalfY = (x: number) => {
    const t = Math.max(0, Math.min(1, (x - padL) / coneSpan));
    return CONE_HALF_START * (1 - t) + CONE_HALF_END * t;
  };

  const u0 = yRef(padL) - coneHalfY(padL);
  const u1 = yRef(xEnd) - coneHalfY(xEnd);
  const l0 = yRef(padL) + coneHalfY(padL);
  const l1 = yRef(xEnd) + coneHalfY(xEnd);
  const c0 = yRef(padL);
  const c1 = yRef(xEnd);

  const conePath = `M ${padL.toFixed(1)},${u0.toFixed(1)} L ${xEnd.toFixed(1)},${u1.toFixed(1)} L ${xEnd.toFixed(1)},${l1.toFixed(1)} L ${padL.toFixed(1)},${l0.toFixed(1)} Z`;
  const coneUpperPath = `M ${padL.toFixed(1)},${u0.toFixed(1)} L ${xEnd.toFixed(1)},${u1.toFixed(1)}`;
  const coneLowerPath = `M ${padL.toFixed(1)},${l0.toFixed(1)} L ${xEnd.toFixed(1)},${l1.toFixed(1)}`;
  const refPath = `M ${padL.toFixed(1)},${c0.toFixed(1)} L ${xEnd.toFixed(1)},${c1.toFixed(1)}`;

  // === 6. ASYMPTOTIC DANGER ZONE ===
  const yOneYear = yOfLog(Math.log10(SEC_PER_YEAR), "A");
  const lowerRailSlope = (l0 - l1) / coneSpan;
  const dangerMarginY = Math.max(18, plotH * 0.095);
  const xDangerBase = padL + (l0 + dangerMarginY - baseY) / lowerRailSlope;
  const xDangerElbow = padL + (l0 + dangerMarginY - yOneYear) / lowerRailSlope;

  const dangerPolyPath = [
    `M ${xDangerBase.toFixed(1)},${baseY.toFixed(1)}`,
    `L ${xDangerElbow.toFixed(1)},${yOneYear.toFixed(1)}`,
    `L ${xEnd.toFixed(1)},${yOneYear.toFixed(1)}`,
    `L ${xEnd.toFixed(1)},${baseY.toFixed(1)}`,
    "Z",
  ].join(" ");
  const dangerTopEdgePath = [
    `M ${xDangerBase.toFixed(1)},${baseY.toFixed(1)}`,
    `L ${xDangerElbow.toFixed(1)},${yOneYear.toFixed(1)}`,
    `L ${xEnd.toFixed(1)},${yOneYear.toFixed(1)}`,
  ].join(" ");

  const sqScale = 0.72 * k;
  const dangerBreak1 = verticalSquiggleMask(break1X, yOneYear - 3, baseY + 3, 1.8 * k, 2.8, 4.4 * k);
  const dangerBreak2 =
    break2X !== null
      ? verticalSquiggleMask(break2X, yOneYear - 3, baseY + 3, 1.8 * k, 2.8, 4.4 * k)
      : null;

  // === 7. ILLUSTRATIVE SUB-GENERIC / exTNFS BREAK ===
  const pAnchor: [number, number] = lastSolved
    ? [xOf(lastSolved.bits), yOfSec(lastSolved.sec)]
    : [xOf(isPairing ? 49 : 56), yOfSec(isPairing ? 429 : 104581)];
  const hyp1Bits = isPairing ? 100 : 80;
  const hyp2Bits = isPairing ? 124 : 128;
  const yHyp1 = Math.max(
    yOneYear + plotH * 0.095,
    Math.min(baseY - plotH * 0.14, yOfSec(isPairing ? 345_600 : 259_200))
  );
  const pHyp1: [number, number] = [xOf(hyp1Bits), yHyp1];
  const pHypExitA: [number, number] = [SEG_A.x1, Math.max(yOneYear + plotH * 0.06, yHyp1 - plotH * 0.025)];
  const pHypEnterB: [number, number] = [SEG_B.x0, Math.max(yOneYear + plotH * 0.052, yHyp1 - plotH * 0.035)];
  const pHyp2: [number, number] = [xOf(hyp2Bits), Math.max(yOneYear + plotH * 0.045, yHyp1 - plotH * 0.045)];
  const pHypExitB: [number, number] = [
    isPairing ? Math.min(xEnd - 8, xOf(130)) : SEG_B.x1,
    Math.max(yOneYear + plotH * 0.04, yHyp1 - plotH * 0.052),
  ];

  const hypSegAPath = `M ${pAnchor[0].toFixed(1)},${pAnchor[1].toFixed(1)} C ${(pAnchor[0] + (pHyp1[0] - pAnchor[0]) * 0.36).toFixed(1)},${(pAnchor[1] + 1).toFixed(1)} ${(pHyp1[0] - (pHyp1[0] - pAnchor[0]) * 0.36).toFixed(1)},${(pHyp1[1] + 3).toFixed(1)} ${pHyp1[0].toFixed(1)},${pHyp1[1].toFixed(1)} L ${pHypExitA[0].toFixed(1)},${pHypExitA[1].toFixed(1)}`;
  const hypSegBPath = `M ${pHypEnterB[0].toFixed(1)},${pHypEnterB[1].toFixed(1)} Q ${pHyp2[0].toFixed(1)},${(pHyp2[1] + 1.5).toFixed(1)} ${pHypExitB[0].toFixed(1)},${pHypExitB[1].toFixed(1)}`;

  // === 8. STREAMLINED ANCHOR TICKS ===
  const yTicks: Array<{ label: string; log: number; seg: "A" | "B" | "C"; strong?: boolean }> = isPairing
    ? [
        { label: "1s", log: 0, seg: "A", strong: true },
        { label: "1h", log: Math.log10(3600), seg: "A" },
        { label: "1 yr", log: Math.log10(SEC_PER_YEAR), seg: "A", strong: true },
        { label: "10¹⁰ yr", log: Math.log10(SEC_PER_YEAR) + 10, seg: "A" },
        { label: "10¹⁸ yr", log: Math.log10(SEC_PER_YEAR) + 18, seg: "B" },
      ]
    : [
        { label: "1s", log: 0, seg: "A", strong: true },
        { label: "1h", log: Math.log10(3600), seg: "A" },
        { label: "1 yr", log: Math.log10(SEC_PER_YEAR), seg: "A", strong: true },
        { label: "10¹⁰ yr", log: Math.log10(SEC_PER_YEAR) + 10, seg: "A" },
        ...(isChat ? [] : [{ label: "10¹⁹ yr", log: Math.log10(SEC_PER_YEAR) + 19, seg: "B" as const }]),
        { label: "10⁵⁹ yr", log: Math.log10(SEC_PER_YEAR) + 59, seg: "C" },
      ];

  const xTickBits = isPairing
    ? isChat
      ? [34, 49, 64, 100, 124]
      : [34, 42, 49, 64, 100, 124]
    : isChat
      ? [40, 56, 80, 128, 261]
      : [40, 56, 80, 96, 128, 261];
  const xTicks = xTickBits.map((bits) => ({
    bits,
    x: xOf(bits),
    isSolved: solvedItems.some((si) => si.bits === bits),
  }));

  // === 9. BIG, CLEAN IN-PLOT ANNOTATIONS ===
  // Cone label sits cleanly left-aligned in the wide-open upper-left sky above the cone!
  const bandTitle = isPairing ? "Two-front scaling cone" : "Pollard's rho cone";
  const bandX = padL + Math.round(10 * k);
  const bandW = estimateLabelWidth(bandTitle, bandFont, true);
  const bandY = Math.max(
    padT + bandFont + 4,
    Math.min(
      yRef(bandX + bandW) - coneHalfY(bandX + bandW) - Math.round(10 * k),
      padT + plotH * 0.42
    )
  );

  // Production line label anchored LEFT of the vertical crimson wire in the open top sky
  const prodLabel = "Production line";
  const prodLabelX = prodLineX - Math.round(6 * k);
  const prodLabelY = padT + Math.round(10 * k);

  // Illustrative diamond label clamped strictly inside the hatched zone, left of squiggle #1
  const hypLabel = isPairing ? "exTNFS break" : "Sub-generic break";
  const hypW = estimateLabelWidth(hypLabel, hypFont, true);
  let hypLblX = isPairing ? pHyp1[0] - hypW * 0.72 : pHyp1[0] - hypW * 0.3;
  const hypMaxR = break1X - Math.round(9 * k);
  const hypMinL = Math.max(padL + Math.round(8 * k), xDangerBase + Math.round(6 * k));
  if (hypLblX < hypMinL) hypLblX = hypMinL;
  if (hypLblX + hypW > hypMaxR) hypLblX = hypMaxR - hypW;
  const hypLblY = Math.min(baseY - Math.round(6 * k), pHyp1[1] + Math.round(18 * k));

  // Prominent Danger Zone watermark inside the rightmost hatched segment
  const wmSeg = SEG_C ?? SEG_B;
  const wmSegW = wmSeg.x1 - wmSeg.x0;
  const wmX = (wmSeg.x0 + wmSeg.x1) / 2;
  const wmLines =
    estimateLabelWidth("Danger zone", wmFont, true) > wmSegW - Math.round(12 * k)
      ? ["Danger", "zone"]
      : ["Danger zone"];
  const wmCenterY = isPairing ? yOneYear + (baseY - yOneYear) * 0.60 : (yOneYear + baseY) / 2;
  const wmLineH = wmFont * 1.15;
  const wmTopY =
    wmLines.length === 1 ? wmCenterY + wmFont * 0.34 : wmCenterY - wmLineH * 0.2;

  const fixedObstacles: Rect[] = [
    computeTextBox(bandX, bandY, "start", bandW, bandFont),
    computeTextBox(prodLabelX, prodLabelY, "end", estimateLabelWidth(prodLabel, prodFont, true), prodFont),
    { left: prodLineX - 4, right: prodLineX + 4, top: padT, bottom: baseY },
    {
      left: break1X - 11,
      right: break1X + 11,
      top: break1Y - coneHalfY(break1X) - 8,
      bottom: break1Y + coneHalfY(break1X) + 8,
    },
    ...(break2X !== null && break2Y !== null
      ? [
          {
            left: break2X - 11,
            right: break2X + 11,
            top: break2Y - coneHalfY(break2X) - 8,
            bottom: break2Y + coneHalfY(break2X) + 8,
          },
        ]
      : []),
    { left: pHyp1[0] - 8, right: pHyp1[0] + 8, top: pHyp1[1] - 8, bottom: pHyp1[1] + 8 },
    { left: pHyp2[0] - 8, right: pHyp2[0] + 8, top: pHyp2[1] - 8, bottom: pHyp2[1] + 8 },
    computeTextBox(hypLblX, hypLblY, "start", hypW, hypFont),
    ...wmLines.map((wl, i) =>
      computeTextBox(wmX, wmTopY + i * wmLineH, "middle", estimateLabelWidth(wl, wmFont, true), wmFont)
    ),
  ];

  // Place ONLY the 5-6 curated landmark labels (zero overlapping dust on small screens!)
  const landmarkInputs: LabelInput[] = [
    ...solvedItems
      .filter((p) => p.isLandmark)
      .map((p) => ({
        id: p.id,
        text: p.displayLabel,
        cx: xOf(p.bits),
        cy: yOfSec(p.sec),
        dotRadius: p.id === frontierId ? dotR * 1.15 : dotR,
        fontSize: labelFont,
        priority:
          p.id === "ss-128"
            ? 5
            : p.id === "ss-192"
              ? 4
              : p.id === frontierId
                ? (isPairing ? 4 : 5)
                : 4,
        preferSide:
          p.id === "secp112r1" || p.id === "ss-128"
            ? ("above" as const)
            : ("below" as const),
      })),
    ...unbrokenItems
      .filter((u) => u.isLandmark)
      .map((u) => ({
        id: u.id,
        text: u.displayLabel,
        cx: xOf(u.bits),
        cy: yRef(xOf(u.bits)),
        dotRadius: hollowR,
        fontSize: labelFont,
        priority: u.id === "p256" || u.id === "p521" || u.id === "bn254" || u.id === "bls12-381" ? 4 : 3,
        preferSide:
          u.id === "p160" || u.id === "bn-128"
            ? ("above" as const)
            : ("below" as const),
      })),
  ];

  const placedLabels = placeChartLabels(landmarkInputs, {
    bounds: {
      left: padL + 3,
      right: xEnd - 2,
      top: padT - 6,
      bottom: baseY - 4,
    },
    fixedObstacles,
    softPointObstacles: [
      ...solvedItems.filter((p) => !p.isLandmark).map((p) => ({ x: xOf(p.bits), y: yOfSec(p.sec), r: dotR })),
      ...unbrokenItems.filter((u) => !u.isLandmark).map((u) => ({ x: xOf(u.bits), y: yRef(xOf(u.bits)), r: hollowR })),
    ],
    polyline: solvedItems.map((p) => ({ x: xOf(p.bits), y: yOfSec(p.sec) })),
    gapX: 5,
    gapY: 4,
    compact: true,
    scaleFactor: 0.85 * k,
  });
  const placedById = new Map(placedLabels.map((pl) => [pl.id, pl]));

  const observedPath =
    solvedItems.length >= 2
      ? "M " + solvedItems.map((p) => `${xOf(p.bits).toFixed(1)},${yOfSec(p.sec).toFixed(1)}`).join(" L ")
      : "";

  // === 10. BELOW-CHART CALLOUT & READING KEY (Portrait 4:5 & Full-Screen Phone 9:16) ===
  let belowSvg = "";
  if (hasCallout) {
    const textX = padX + Math.round(12 * k);
    const ty = calloutY + calloutTitleSize * 0.92;
    const linesSvg = calloutBodyLines
      .map((line, i) => {
        const y = ty + Math.round(6 * k) + calloutBodySize * (i * 1.38 + 0.95);
        return `<text x="${textX}" y="${y.toFixed(1)}" fill="${theme.inkBody}" font-family="Archivo, sans-serif" font-size="${calloutBodySize}">${escapeXml(line)}</text>`;
      })
      .join("");
    const noteSvg = isPhone
      ? `<text x="${textX}" y="${(ty + Math.round(6 * k) + calloutBodyLines.length * calloutBodySize * 1.38 + calloutNoteSize * 1.25).toFixed(1)}" fill="${theme.inkFaint}" font-family="Newsreader, Georgia, serif" font-style="italic" font-size="${calloutNoteSize}">${escapeXml(calloutNote)}</text>`
      : "";

    belowSvg = `<g>
      <line x1="${padX}" y1="${calloutY}" x2="${padX}" y2="${(calloutY + calloutH).toFixed(1)}" stroke="${theme.danger}" stroke-width="${(2.6 * k).toFixed(1)}" />
      <text x="${textX}" y="${ty.toFixed(1)}" fill="${theme.dangerText}" font-family="Newsreader, Georgia, serif" font-size="${calloutTitleSize}" font-weight="600" font-style="italic">${escapeXml(calloutTitle)}</text>
      ${linesSvg}
      ${noteSvg}
    </g>`;

    if (isPhone) {
      const colGap = Math.round(14 * k);
      const colW = (innerW - colGap) / 2;
      const headFs = +(12.6 * k).toFixed(1);
      const bodyFs = +(11.4 * k).toFixed(1);
      const leftLines = wrapTextLines("Faster rigs shift breaks vertically inside the cone.", colW, bodyFs, false);
      const rightLines = wrapTextLines("New math or quantum bends into the red zone.", colW, bodyFs, false);
      belowSvg += `<g>
        <line x1="${padX}" y1="${readingKeyY}" x2="${W - padX}" y2="${readingKeyY}" stroke="${theme.rule}" stroke-opacity="0.10" stroke-width="1" />
        <text x="${padX}" y="${(readingKeyY + 18 * k).toFixed(1)}" fill="${theme.oxblood}" font-family="Newsreader, Georgia, serif" font-style="italic" font-weight="600" font-size="${headFs}">Hardware scaling</text>
        ${leftLines
          .map(
            (l, i) =>
              `<text x="${padX}" y="${(readingKeyY + 34 * k + i * bodyFs * 1.38).toFixed(1)}" fill="${theme.inkMuted}" font-family="Archivo, sans-serif" font-size="${bodyFs}">${escapeXml(l)}</text>`
          )
          .join("")}
        <text x="${(padX + colW + colGap).toFixed(1)}" y="${(readingKeyY + 18 * k).toFixed(1)}" fill="${theme.dangerText}" font-family="Newsreader, Georgia, serif" font-style="italic" font-weight="600" font-size="${headFs}">Asymptotic break</text>
        ${rightLines
          .map(
            (l, i) =>
              `<text x="${(padX + colW + colGap).toFixed(1)}" y="${(readingKeyY + 34 * k + i * bodyFs * 1.38).toFixed(1)}" fill="${theme.inkMuted}" font-family="Archivo, sans-serif" font-size="${bodyFs}">${escapeXml(l)}</text>`
          )
          .join("")}
      </g>`;
    }
  }

  // === 11. STREAMLINED PHONE FOOTER LEGEND ===
  let footerSvg = `<line x1="${padX}" y1="${footerRuleY.toFixed(1)}" x2="${W - padX}" y2="${footerRuleY.toFixed(1)}" stroke="${theme.rule}" stroke-opacity="0.10" stroke-width="1" />`;
  const renderSmallGlyph = (kind: string, gx: number, gy: number, fs: number) => {
    const r = Math.max(3.4, fs * 0.34);
    const sw = Math.max(12, fs * 1.2);
    const sh = Math.max(7, fs * 0.65);
    const cy = gy - fs * 0.32;
    if (kind === "solid") {
      return {
        w: r * 2 + 5,
        svg: `<circle cx="${(gx + r).toFixed(1)}" cy="${cy.toFixed(1)}" r="${r.toFixed(1)}" fill="${theme.tones.terracotta}" />`,
      };
    }
    if (kind === "hollow") {
      return {
        w: r * 2 + 5,
        svg: `<circle cx="${(gx + r).toFixed(1)}" cy="${cy.toFixed(1)}" r="${r.toFixed(1)}" fill="${theme.paper}" stroke="${theme.tones.garnet}" stroke-width="1.6" />`,
      };
    }
    if (kind === "cone") {
      return {
        w: sw + 5,
        svg: `<rect x="${gx.toFixed(1)}" y="${(cy - sh / 2).toFixed(1)}" width="${sw.toFixed(1)}" height="${sh.toFixed(1)}" fill="${theme.oxblood}" fill-opacity="0.16" /><line x1="${gx.toFixed(1)}" y1="${(cy - sh / 2).toFixed(1)}" x2="${(gx + sw).toFixed(1)}" y2="${(cy - sh / 2).toFixed(1)}" stroke="${theme.oxblood}" stroke-opacity="0.45" stroke-width="1" /><line x1="${gx.toFixed(1)}" y1="${(cy + sh / 2).toFixed(1)}" x2="${(gx + sw).toFixed(1)}" y2="${(cy + sh / 2).toFixed(1)}" stroke="${theme.oxblood}" stroke-opacity="0.45" stroke-width="1" />`,
      };
    }
    return {
      w: sw + 5,
      svg: `<rect x="${gx.toFixed(1)}" y="${(cy - sh / 2).toFixed(1)}" width="${sw.toFixed(1)}" height="${sh.toFixed(1)}" fill="url(#${idPrefix}danger-hatch)" /><rect x="${gx.toFixed(1)}" y="${(cy - sh / 2).toFixed(1)}" width="${sw.toFixed(1)}" height="${sh.toFixed(1)}" fill="${theme.danger}" fill-opacity="0.14" /><line x1="${gx.toFixed(1)}" y1="${(cy - sh / 2).toFixed(1)}" x2="${(gx + sw).toFixed(1)}" y2="${(cy - sh / 2).toFixed(1)}" stroke="${theme.danger}" stroke-opacity="0.7" stroke-dasharray="2.5 1.8" stroke-width="1.2" />`,
    };
  };

  const legItems = isChat
    ? [
        { kind: "solid", label: "Confirmed" },
        { kind: "hollow", label: "Projected" },
        { kind: "danger", label: "Danger zone" },
      ]
    : [
        { kind: "solid", label: "Confirmed" },
        { kind: "hollow", label: "Projected" },
        { kind: "cone", label: isPairing ? "Two-front cone" : "Rho cone" },
        { kind: "danger", label: "Danger zone" },
      ];

  if (isChat) {
    const legY = footerRuleY + Math.round(15 * k);
    let lx = padX;
    for (const item of legItems) {
      const g = renderSmallGlyph(item.kind, lx, legY, legendFont);
      footerSvg += g.svg;
      footerSvg += `<text x="${(lx + g.w).toFixed(1)}" y="${legY.toFixed(1)}" fill="${theme.inkMuted}" font-family="Archivo, sans-serif" font-size="${legendFont}">${escapeXml(item.label)}</text>`;
      lx += g.w + estimateLabelWidth(item.label, legendFont) + Math.round(12 * k);
    }
    footerSvg += `<text x="${(W - padX).toFixed(1)}" y="${legY.toFixed(1)}" text-anchor="end" fill="${theme.inkFaint}" font-family="Newsreader, Georgia, serif" font-style="italic" font-size="${(legendFont * 1.06).toFixed(1)}">ecdlp.live</text>`;
  } else if (isPhone) {
    const row1Y = footerRuleY + Math.round(16 * k);
    const row2Y = row1Y + Math.round(17 * k);
    const colY = row2Y + Math.round(17 * k);
    const col2X = padX + innerW * 0.52;
    [legItems[0], legItems[1]].forEach((item, i) => {
      const bx = i === 0 ? padX : col2X;
      const g = renderSmallGlyph(item.kind, bx, row1Y, legendFont);
      footerSvg += g.svg;
      footerSvg += `<text x="${(bx + g.w).toFixed(1)}" y="${row1Y.toFixed(1)}" fill="${theme.inkMuted}" font-family="Archivo, sans-serif" font-size="${legendFont}">${escapeXml(item.label)}</text>`;
    });
    [legItems[2], legItems[3]].forEach((item, i) => {
      const bx = i === 0 ? padX : col2X;
      const g = renderSmallGlyph(item.kind, bx, row2Y, legendFont);
      footerSvg += g.svg;
      footerSvg += `<text x="${(bx + g.w).toFixed(1)}" y="${row2Y.toFixed(1)}" fill="${theme.inkMuted}" font-family="Archivo, sans-serif" font-size="${legendFont}">${escapeXml(item.label)}</text>`;
    });
    footerSvg += `<text x="${(W / 2).toFixed(1)}" y="${colY.toFixed(1)}" text-anchor="middle" fill="${theme.inkFaint}" font-family="Newsreader, Georgia, serif" font-style="italic" font-size="${(legendFont * 1.05).toFixed(1)}">ecdlp.live · Built by cryptography.consulting</text>`;
  } else {
    // 1:1 phone square & 4:5 phone portrait: 2 tidy rows, colophon right on row 2
    const row1Y = footerRuleY + Math.round(15 * k);
    const row2Y = row1Y + Math.round(17 * k);
    let lx1 = padX;
    for (const item of legItems.slice(0, 3)) {
      const g = renderSmallGlyph(item.kind, lx1, row1Y, legendFont);
      footerSvg += g.svg;
      footerSvg += `<text x="${(lx1 + g.w).toFixed(1)}" y="${row1Y.toFixed(1)}" fill="${theme.inkMuted}" font-family="Archivo, sans-serif" font-size="${legendFont}">${escapeXml(item.label)}</text>`;
      lx1 += g.w + estimateLabelWidth(item.label, legendFont) + Math.round(13 * k);
    }
    const g4 = renderSmallGlyph(legItems[3].kind, padX, row2Y, legendFont);
    footerSvg += g4.svg;
    footerSvg += `<text x="${(padX + g4.w).toFixed(1)}" y="${row2Y.toFixed(1)}" fill="${theme.inkMuted}" font-family="Archivo, sans-serif" font-size="${legendFont}">${escapeXml(legItems[3].label)}</text>`;
    footerSvg += `<text x="${(W - padX).toFixed(1)}" y="${row2Y.toFixed(1)}" text-anchor="end" fill="${theme.inkFaint}" font-family="Newsreader, Georgia, serif" font-style="italic" font-size="${(legendFont * 1.04).toFixed(1)}">ecdlp.live · cryptography.consulting</text>`;
  }

  const dR1 = +(5.4 * k).toFixed(1);
  const dR2 = +(4.8 * k).toFixed(1);
  const axisTitle = isPairing
    ? "Effective security work (log₂ ops)"
    : "Pollard's rho work (log₂ ops)";

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">
  <defs>
    ${embeddedFontCss ? `<style>${embeddedFontCss}</style>` : ""}
    <radialGradient id="${idPrefix}bg-grad" cx="50%" cy="0%" r="92%" fx="50%" fy="0%">
      <stop offset="0%" stop-color="${theme.bgTop}" />
      <stop offset="55%" stop-color="${theme.bgMid}" />
      <stop offset="100%" stop-color="${theme.bgBot}" />
    </radialGradient>
    <pattern id="${idPrefix}danger-hatch" width="${(7.5 * k).toFixed(1)}" height="${(7.5 * k).toFixed(1)}" patternTransform="rotate(-42)" patternUnits="userSpaceOnUse">
      <line x1="0" y1="0" x2="0" y2="${(7.5 * k).toFixed(1)}" stroke="${theme.danger}" stroke-opacity="${(theme.dangerHatchOp * 1.15).toFixed(2)}" stroke-width="${(1.1 * k).toFixed(2)}" />
    </pattern>
    <linearGradient id="${idPrefix}danger-wash" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="${theme.danger}" stop-opacity="${(theme.dangerWash0 * 1.15).toFixed(3)}" />
      <stop offset="50%" stop-color="${theme.danger}" stop-opacity="${(theme.dangerWash50 * 1.15).toFixed(3)}" />
      <stop offset="100%" stop-color="${theme.prodLine}" stop-opacity="${(theme.dangerWash100 * 1.15).toFixed(3)}" />
    </linearGradient>
    <linearGradient id="${idPrefix}prod-wire" gradientUnits="userSpaceOnUse" x1="${prodLineX.toFixed(1)}" y1="${(padT - 3).toFixed(1)}" x2="${prodLineX.toFixed(1)}" y2="${baseY.toFixed(1)}">
      <stop offset="0%" stop-color="${theme.prodLine}" stop-opacity="0" />
      <stop offset="6%" stop-color="${theme.prodLine}" stop-opacity="0.74" />
      <stop offset="94%" stop-color="${theme.prodLine}" stop-opacity="0.74" />
      <stop offset="100%" stop-color="${theme.prodLine}" stop-opacity="0" />
    </linearGradient>
    <clipPath id="${idPrefix}clip-plot">
      <rect x="${padL}" y="${(padT - 8).toFixed(1)}" width="${plotW}" height="${(plotH + 8).toFixed(1)}" />
    </clipPath>
    <radialGradient id="${idPrefix}ecdlp-spill" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="#F59E32" stop-opacity="0.86" />
      <stop offset="44%" stop-color="#C86618" stop-opacity="0.34" />
      <stop offset="100%" stop-color="#171412" stop-opacity="0" />
    </radialGradient>
    <radialGradient id="${idPrefix}ecdlp-glass" cx="46%" cy="38%" r="58%">
      <stop offset="0%" stop-color="#FFFDF4" />
      <stop offset="28%" stop-color="#FFE18F" />
      <stop offset="62%" stop-color="#E48822" />
      <stop offset="88%" stop-color="#8A3E0E" />
      <stop offset="100%" stop-color="#451C06" />
    </radialGradient>
    <radialGradient id="${idPrefix}ecdlp-glass-warm" cx="46%" cy="38%" r="58%">
      <stop offset="0%" stop-color="#FFF4D4" />
      <stop offset="28%" stop-color="#F7C96B" />
      <stop offset="62%" stop-color="#D27418" />
      <stop offset="88%" stop-color="#76320A" />
      <stop offset="100%" stop-color="#3A1705" />
    </radialGradient>
    <radialGradient id="${idPrefix}ecdlp-core" cx="50%" cy="46%" r="50%">
      <stop offset="0%" stop-color="#FFFFFF" stop-opacity="1" />
      <stop offset="46%" stop-color="#FFF0B8" stop-opacity="0.92" />
      <stop offset="100%" stop-color="#EC962A" stop-opacity="0" />
    </radialGradient>
  </defs>

  <rect x="0" y="0" width="${W}" height="${H}" fill="url(#${idPrefix}bg-grad)" />
  ${mastheadSvg}

  <line x1="${padL}" y1="${padT}" x2="${padL}" y2="${baseY}" stroke="${theme.rule}" stroke-opacity="${theme.spineOp}" stroke-width="1" />

  ${yTicks
    .map((t) => {
      const y = yOfLog(t.log, t.seg);
      return `<g>
      <line x1="${padL}" y1="${y.toFixed(1)}" x2="${xEnd}" y2="${y.toFixed(1)}" stroke="${theme.rule}" stroke-opacity="${t.strong ? theme.gridStrongOp : theme.gridNormOp}" stroke-width="1" />
      <text x="${(padL - 7 * k).toFixed(1)}" y="${(y + axisFont * 0.34).toFixed(1)}" text-anchor="end" fill="${t.seg === "A" ? theme.inkMuted : theme.inkFaint}" font-size="${axisFont}" font-family="Archivo, sans-serif">${t.label}</text>
    </g>`;
    })
    .join("")}

  ${xTicks
    .map((t) => `<g>
      <line x1="${t.x.toFixed(1)}" y1="${padT}" x2="${t.x.toFixed(1)}" y2="${baseY}" stroke="${theme.rule}" stroke-opacity="${t.isSolved ? theme.gridXSolvedOp : theme.gridXUnbrokenOp}" stroke-width="1" />
      <line x1="${t.x.toFixed(1)}" y1="${baseY}" x2="${t.x.toFixed(1)}" y2="${(baseY + 4 * k).toFixed(1)}" stroke="${theme.rule}" stroke-opacity="0.28" stroke-width="1" />
      <text x="${t.x.toFixed(1)}" y="${(baseY + axisFont * 1.48).toFixed(1)}" text-anchor="middle" fill="${t.isSolved ? theme.inkBody : theme.inkFaint}" font-size="${axisFont}" font-weight="${t.isSolved ? 600 : 400}" font-family="Archivo, sans-serif">${t.bits}</text>
    </g>`)
    .join("")}

  <g clip-path="url(#${idPrefix}clip-plot)">
    <path d="${dangerPolyPath}" fill="url(#${idPrefix}danger-wash)" />
    <path d="${dangerPolyPath}" fill="url(#${idPrefix}danger-hatch)" />
    <path d="${dangerTopEdgePath}" fill="none" stroke="${theme.danger}" stroke-opacity="${(theme.dangerEdgeOp * 1.15).toFixed(2)}" stroke-dasharray="4.5 3" stroke-width="${(1.5 * k).toFixed(2)}" />
    <path d="${dangerBreak1.maskPoly}" fill="${theme.paper}" />
    <path d="${dangerBreak1.leftPath}" fill="none" stroke="${theme.danger}" stroke-opacity="${theme.dangerSquiggleOp}" stroke-width="1" />
    <path d="${dangerBreak1.rightPath}" fill="none" stroke="${theme.danger}" stroke-opacity="${theme.dangerSquiggleOp}" stroke-width="1" />
    ${
      dangerBreak2
        ? `<path d="${dangerBreak2.maskPoly}" fill="${theme.paper}" />
    <path d="${dangerBreak2.leftPath}" fill="none" stroke="${theme.danger}" stroke-opacity="${theme.dangerSquiggleOp}" stroke-width="1" />
    <path d="${dangerBreak2.rightPath}" fill="none" stroke="${theme.danger}" stroke-opacity="${theme.dangerSquiggleOp}" stroke-width="1" />`
        : ""
    }
  </g>

  ${wmLines
    .map(
      (wl, i) =>
        `<text x="${wmX.toFixed(1)}" y="${(wmTopY + i * wmLineH).toFixed(1)}" text-anchor="middle" fill="${theme.dangerText}" fill-opacity="0.94" stroke="${theme.paper}" stroke-width="${(3.8 * k).toFixed(1)}" stroke-linejoin="round" paint-order="stroke" font-size="${wmFont}" font-weight="600" font-style="italic" font-family="Newsreader, Georgia, serif">${escapeXml(wl)}</text>`
    )
    .join("\n  ")}

  <g clip-path="url(#${idPrefix}clip-plot)">
    <path d="${conePath}" fill="${theme.oxblood}" fill-opacity="${(theme.coneFillOp * 1.18).toFixed(3)}" />
    <path d="${coneUpperPath}" fill="none" stroke="${theme.oxblood}" stroke-opacity="${(theme.coneEdgeOp * 1.15).toFixed(2)}" stroke-width="1.05" />
    <path d="${coneLowerPath}" fill="none" stroke="${theme.oxblood}" stroke-opacity="${(theme.coneEdgeOp * 1.15).toFixed(2)}" stroke-width="1.05" />
    <path d="${refPath}" fill="none" stroke="${theme.oxblood}" stroke-opacity="${(theme.coneRefOp * 1.12).toFixed(2)}" stroke-dasharray="4 3" stroke-width="1.4" />
    ${corridorSquiggle(break1X, break1Y, slope, coneHalfY(break1X), theme, sqScale)}
    ${break2X !== null && break2Y !== null ? corridorSquiggle(break2X, break2Y, slope, coneHalfY(break2X), theme, sqScale) : ""}
  </g>

  <text x="${bandX.toFixed(1)}" y="${bandY.toFixed(1)}" text-anchor="start" fill="${theme.oxblood}" font-size="${bandFont}" font-style="italic" font-weight="500" font-family="Newsreader, Georgia, serif">${escapeXml(bandTitle)}</text>

  <line x1="${prodLineX.toFixed(1)}" y1="${(padT - 3).toFixed(1)}" x2="${prodLineX.toFixed(1)}" y2="${baseY.toFixed(1)}" stroke="url(#${idPrefix}prod-wire)" stroke-width="1.5" stroke-dasharray="3.5 2.5" />
  <text x="${prodLabelX.toFixed(1)}" y="${prodLabelY.toFixed(1)}" text-anchor="end" fill="${theme.prodLine}" font-size="${prodFont}" font-style="italic" font-weight="500" font-family="Newsreader, Georgia, serif">${escapeXml(prodLabel)}</text>

  <g clip-path="url(#${idPrefix}clip-plot)">
    <path d="${hypSegAPath}" fill="none" stroke="${theme.danger}" stroke-opacity="0.7" stroke-dasharray="2.4 3.4" stroke-width="1.5" />
    <path d="${hypSegBPath}" fill="none" stroke="${theme.danger}" stroke-opacity="0.65" stroke-dasharray="2.4 3.4" stroke-width="1.5" />
  </g>
  <polygon points="${pHyp1[0].toFixed(1)},${(pHyp1[1] - dR1).toFixed(1)} ${(pHyp1[0] + dR1).toFixed(1)},${pHyp1[1].toFixed(1)} ${pHyp1[0].toFixed(1)},${(pHyp1[1] + dR1).toFixed(1)} ${(pHyp1[0] - dR1).toFixed(1)},${pHyp1[1].toFixed(1)}" fill="${theme.paper}" stroke="${theme.danger}" stroke-width="1.75" />
  <polygon points="${pHyp2[0].toFixed(1)},${(pHyp2[1] - dR2).toFixed(1)} ${(pHyp2[0] + dR2).toFixed(1)},${pHyp2[1].toFixed(1)} ${pHyp2[0].toFixed(1)},${(pHyp2[1] + dR2).toFixed(1)} ${(pHyp2[0] - dR2).toFixed(1)},${pHyp2[1].toFixed(1)}" fill="${theme.paper}" stroke="${theme.danger}" stroke-width="1.6" stroke-opacity="0.9" />
  <text x="${hypLblX.toFixed(1)}" y="${hypLblY.toFixed(1)}" text-anchor="start" fill="${theme.dangerText}" stroke="${theme.paper}" stroke-width="3.6" stroke-linejoin="round" paint-order="stroke" font-size="${hypFont}" font-style="italic" font-weight="500" font-family="Newsreader, Georgia, serif">${escapeXml(hypLabel)}</text>

  ${placedLabels
    .filter((pl) => pl.leader)
    .map(
      (pl) =>
        `<line x1="${pl.leader!.x1.toFixed(1)}" y1="${pl.leader!.y1.toFixed(1)}" x2="${pl.leader!.x2.toFixed(1)}" y2="${pl.leader!.y2.toFixed(1)}" stroke="${theme.inkMuted}" stroke-opacity="0.45" stroke-width="0.9" />`
    )
    .join("")}

  ${observedPath ? `<path d="${observedPath}" fill="none" stroke="${theme.rule}" stroke-opacity="${(theme.observedPathOp * 1.15).toFixed(2)}" stroke-width="1.5" />` : ""}

  ${unbrokenItems
    .map((u) => {
      const cx = xOf(u.bits);
      const cy = yRef(cx);
      const r = u.isLandmark ? hollowR : hollowR * 0.72;
      return `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${r.toFixed(1)}" fill="${theme.paper}" stroke="${u.accent}" stroke-opacity="${u.isLandmark ? 1 : 0.72}" stroke-width="${u.isLandmark ? 1.8 : 1.3}" />`;
    })
    .join("")}

  ${solvedItems
    .map((p) => {
      const cx = xOf(p.bits);
      const cy = yOfSec(p.sec);
      const r = p.id === frontierId ? dotR * 1.18 : p.isLandmark ? dotR : dotR * 0.76;
      return `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${r.toFixed(1)}" fill="${p.accent}" stroke="${theme.paper}" stroke-width="${p.isLandmark ? 1.6 : 1.1}" />`;
    })
    .join("")}

  ${unbrokenItems
    .filter((u) => u.isLandmark)
    .map((u) => {
      const pl = placedById.get(u.id);
      if (!pl) return "";
      const fill = u.seg === "A" ? theme.inkBody : theme.inkDeepLabel;
      return `<text x="${pl.x.toFixed(1)}" y="${pl.y.toFixed(1)}" text-anchor="${pl.textAnchor}" fill="${fill}" stroke="${theme.paper}" stroke-width="3.6" stroke-linejoin="round" paint-order="stroke" font-size="${labelFont}" font-weight="600" font-family="Archivo, sans-serif">${escapeXml(u.displayLabel)}</text>`;
    })
    .join("")}

  ${solvedItems
    .filter((p) => p.isLandmark)
    .map((p) => {
      const pl = placedById.get(p.id);
      if (!pl) return "";
      const isFrontier = p.id === frontierId;
      return `<text x="${pl.x.toFixed(1)}" y="${pl.y.toFixed(1)}" text-anchor="${pl.textAnchor}" fill="${isFrontier ? p.accent : theme.ink}" stroke="${theme.paper}" stroke-width="3.8" stroke-linejoin="round" paint-order="stroke" font-size="${labelFont}" font-weight="${isFrontier ? 700 : 600}" font-family="Archivo, sans-serif">${escapeXml(p.displayLabel)}</text>`;
    })
    .join("")}

  <line x1="${padL}" y1="${baseY}" x2="${xEnd}" y2="${baseY}" stroke="${theme.rule}" stroke-opacity="${theme.baselineOp}" stroke-width="1.15" />
  ${smallAxisSquiggleX(break1X, baseY, theme, sqScale)}
  ${break2X !== null ? smallAxisSquiggleX(break2X, baseY, theme, sqScale) : ""}
  ${smallAxisSquiggleY(padL, break1Y, theme, sqScale)}
  ${break2Y !== null ? smallAxisSquiggleY(padL, break2Y, theme, sqScale) : ""}

  <text x="${(padL + plotW / 2).toFixed(1)}" y="${(chartBotY - Math.round(4 * k)).toFixed(1)}" text-anchor="middle" fill="${theme.inkMuted}" font-size="${axisTitleFont}" font-family="Archivo, sans-serif">${escapeXml(axisTitle)}</text>

  ${belowSvg}
  ${footerSvg}
</svg>`;
}

/**
 * Generates a 100% self-contained, venue-tailored vector SVG plate for Prime or Pairing-friendly tracks.
 */
export function buildDangerZonePlateSvg(opts: BuildDangerZonePlateOptions): string {
  if (opts.preset.archetype.startsWith("mobile-")) {
    return buildSmallScreenPlateSvg(opts);
  }
  const {
    track,
    preset,
    themeId,
    solvedMap,
    startBits = 80,
    dateLabel = new Date().toLocaleDateString("en-US", {
      month: "short",
      year: "numeric",
      timeZone: "UTC",
    }),
    embeddedFontCss = "",
  } = opts;

  const isPairing = track === "pairing";
  const theme = DANGER_ZONE_THEMES[themeId];
  const W = preset.width;
  const H = preset.height;
  const arch = preset.archetype as Exclude<
    DangerZoneArchetype,
    "mobile-chat" | "mobile-square" | "mobile-portrait" | "mobile-phone"
  >;
  const isNarrow = arch === "vertical" || arch === "portrait" || arch === "square";
  const isCompactPlot = arch === "vertical" || arch === "compact-chat";
  const belowCallout = isNarrow;
  // Prefix SVG <defs> IDs so multiple live previews in the same DOM never collide
  const idPrefix = `dz-${track}-${preset.id}-${themeId}-`;

  const subtitleByArch = isPairing
    ? {
        "stage-wide":
          "Verified pairing-friendly breaks on ecdlp.live compared with two-front target-field NFS and Pollard's rho scaling across the production horizon. Faster hardware shifts vertically along the same slope; a verified break in the danger zone signals an unknown exTNFS or quantum breakthrough.",
        "stage-tall":
          "Verified pairing-friendly breaks on ecdlp.live vs. two-front target-field NFS and Pollard's rho scaling. Faster hardware shifts vertically along the same slope; a break inside the danger zone signals an unknown exTNFS or quantum breakthrough.",
        "social-wide":
          "Verified pairing-curve breaks on ecdlp.live vs. target-field NFS and rho scaling. Hardware speedups shift vertically; a verified break inside the danger zone signals an exTNFS or quantum breakthrough.",
        "social-og":
          "Verified pairing-curve breaks vs. two-front NFS and rho scaling across the production horizon. Hardware shifts vertically; a break in the danger zone signals an exTNFS breakthrough.",
        panoramic:
          "Verified pairing-friendly breaks on ecdlp.live compared with two-front target-field NFS and Pollard's rho scaling across the production horizon. Faster hardware shifts vertically along the same slope; a break inside the danger zone signals an unknown exTNFS or quantum breakthrough.",
        "compact-chat":
          "Hardware shifts vertically along two-front NFS and rho scaling; a verified break in the hatched danger zone signals an exTNFS or quantum breakthrough.",
        square:
          "Verified pairing-curve breaks on ecdlp.live vs. target-field NFS and rho scaling across the production horizon. Hardware shifts vertically; a break in the danger zone signals an exTNFS breakthrough.",
        portrait:
          "Verified pairing-friendly breaks on ecdlp.live vs. two-front target-field NFS and Pollard's rho scaling. Hardware shifts breaks vertically; a break inside the hatched danger zone signals a sharper exTNFS or quantum breakthrough.",
        vertical:
          "Verified pairing-curve breaks on ecdlp.live vs. target-field NFS and rho scaling across the production horizon. Hardware shifts vertically; a break in the hatched zone signals an exTNFS or quantum breakthrough.",
      }
    : {
        "stage-wide":
          "Verified prime-curve breaks on ecdlp.live compared with Pollard's rho scaling across squiggle-compressed production horizons. Faster hardware shifts breaks vertically along the same slope; a verified break in the danger zone signals an unknown asymptotic or quantum breakthrough.",
        "stage-tall":
          "Verified prime-curve breaks on ecdlp.live vs. Pollard's rho scaling across squiggle-compressed production horizons. Faster hardware shifts vertically along the same slope; a break inside the danger zone signals an unknown asymptotic improvement.",
        "social-wide":
          "Verified prime-curve breaks on ecdlp.live vs. Pollard's rho scaling. Hardware speedups shift vertically along the same slope; a verified break inside the danger zone signals an asymptotic or quantum breakthrough.",
        "social-og":
          "Verified prime-curve breaks vs. Pollard's rho across squiggle-compressed production horizons. Hardware shifts vertically; a break in the danger zone signals an asymptotic breakthrough.",
        panoramic:
          "Verified prime-curve breaks on ecdlp.live compared with Pollard's rho scaling across squiggle-compressed production horizons. Faster hardware shifts vertically along the same slope; a break inside the danger zone signals an unknown asymptotic or quantum breakthrough.",
        "compact-chat":
          "Faster hardware shifts vertically along Pollard's rho; a verified break in the hatched danger zone signals an asymptotic or quantum breakthrough.",
        square:
          "Verified prime-curve breaks on ecdlp.live vs. Pollard's rho across squiggle-compressed production horizons. Hardware shifts vertically; a break in the danger zone signals an asymptotic breakthrough.",
        portrait:
          "Verified prime-curve breaks on ecdlp.live vs. Pollard's rho scaling across the full production horizon. Hardware shifts breaks vertically; a break inside the hatched danger zone signals a sub-generic or quantum breakthrough.",
        vertical:
          "Verified prime-curve breaks on ecdlp.live vs. Pollard's rho scaling across the full production horizon. Hardware speedups shift vertically; a break in the hatched zone signals an unknown asymptotic improvement.",
      };

  const cfgByArch = {
    "stage-wide": {
      padX: 64,
      padTop: 48,
      padBot: 34,
      titleSize: 48,
      subSize: 18.5,
      wordmarkH: 34,
      brandSubSize: 15,
      plotPadL: 92,
      plotPadR: 32,
      plotPadT: 30,
      plotPadB: 62,
      axisFontSize: 14.5,
      axisTitleSize: 16,
      labelFontSize: 14.5,
      unbrokenFontSize: 14,
      dotR: 6.4,
      hollowR: 5.5,
      calloutTitleSize: 20,
      calloutBodySize: 15,
      calloutNoteSize: 13.5,
      calloutW: 515,
      bandTitleSize: 18.5,
      bandSubSize: 14,
      prodTitleSize: 17.5,
      prodSubSize: 13.5,
      watermarkSize: 21,
      legendSize: 15,
      legendRows: 1,
      scaleFactor: 1.28,
    },
    "stage-tall": {
      padX: 52,
      padTop: 42,
      padBot: 30,
      titleSize: 42,
      subSize: 16.5,
      wordmarkH: 30,
      brandSubSize: 14,
      plotPadL: 84,
      plotPadR: 28,
      plotPadT: 26,
      plotPadB: 56,
      axisFontSize: 13.5,
      axisTitleSize: 14.5,
      labelFontSize: 13.2,
      unbrokenFontSize: 12.8,
      dotR: 5.8,
      hollowR: 5.0,
      calloutTitleSize: 18.5,
      calloutBodySize: 13.8,
      calloutNoteSize: 12.5,
      calloutW: 455,
      bandTitleSize: 16.5,
      bandSubSize: 12.8,
      prodTitleSize: 16,
      prodSubSize: 12.2,
      watermarkSize: 18.5,
      legendSize: 13.5,
      legendRows: 1,
      scaleFactor: 1.14,
    },
    "social-wide": {
      padX: 38,
      padTop: 30,
      padBot: 22,
      titleSize: 32,
      subSize: 13.5,
      wordmarkH: 24,
      brandSubSize: 11.8,
      plotPadL: 68,
      plotPadR: 22,
      plotPadT: 20,
      plotPadB: 44,
      axisFontSize: 11.2,
      axisTitleSize: 12,
      labelFontSize: 11.2,
      unbrokenFontSize: 10.8,
      dotR: 4.8,
      hollowR: 4.2,
      calloutTitleSize: 15,
      calloutBodySize: 11.4,
      calloutNoteSize: 10.4,
      calloutW: 368,
      bandTitleSize: 13.5,
      bandSubSize: 10.6,
      prodTitleSize: 13,
      prodSubSize: 10.2,
      watermarkSize: 14.8,
      legendSize: 11.4,
      legendRows: 1,
      scaleFactor: 0.94,
    },
    "social-og": {
      padX: 36,
      padTop: 26,
      padBot: 20,
      titleSize: 31,
      subSize: 13.2,
      wordmarkH: 24,
      brandSubSize: 11.5,
      plotPadL: 68,
      plotPadR: 20,
      plotPadT: 18,
      plotPadB: 42,
      axisFontSize: 11,
      axisTitleSize: 11.8,
      labelFontSize: 11,
      unbrokenFontSize: 10.6,
      dotR: 4.7,
      hollowR: 4.1,
      calloutTitleSize: 14.5,
      calloutBodySize: 11,
      calloutNoteSize: 10,
      calloutW: 360,
      bandTitleSize: 13.2,
      bandSubSize: 10.4,
      prodTitleSize: 12.8,
      prodSubSize: 10,
      watermarkSize: 14.5,
      legendSize: 11.2,
      legendRows: 1,
      scaleFactor: 0.92,
    },
    panoramic: {
      padX: 52,
      padTop: 30,
      padBot: 22,
      titleSize: 36,
      subSize: 14.8,
      wordmarkH: 28,
      brandSubSize: 12.5,
      plotPadL: 78,
      plotPadR: 26,
      plotPadT: 20,
      plotPadB: 46,
      axisFontSize: 12.2,
      axisTitleSize: 13,
      labelFontSize: 12.4,
      unbrokenFontSize: 12,
      dotR: 5.3,
      hollowR: 4.6,
      calloutTitleSize: 16.5,
      calloutBodySize: 12.5,
      calloutNoteSize: 11.2,
      calloutW: 435,
      bandTitleSize: 15,
      bandSubSize: 11.6,
      prodTitleSize: 14.5,
      prodSubSize: 11,
      watermarkSize: 16.5,
      legendSize: 12.5,
      legendRows: 1,
      scaleFactor: 1.04,
    },
    "compact-chat": {
      padX: 30,
      padTop: 24,
      padBot: 18,
      titleSize: 28,
      subSize: 12.8,
      wordmarkH: 22,
      brandSubSize: 10.8,
      plotPadL: 60,
      plotPadR: 16,
      plotPadT: 18,
      plotPadB: 40,
      axisFontSize: 10.8,
      axisTitleSize: 11.4,
      labelFontSize: 11.0,
      unbrokenFontSize: 10.4,
      dotR: 4.8,
      hollowR: 4.1,
      calloutTitleSize: 13.4,
      calloutBodySize: 10.4,
      calloutNoteSize: 9.4,
      calloutW: 325,
      bandTitleSize: 12.6,
      bandSubSize: 9.8,
      prodTitleSize: 12.2,
      prodSubSize: 9.5,
      watermarkSize: 13.5,
      legendSize: 10.8,
      legendRows: 2,
      scaleFactor: 0.88,
    },
    square: {
      padX: 46,
      padTop: 40,
      padBot: 28,
      titleSize: 38,
      subSize: 16,
      wordmarkH: 27,
      brandSubSize: 13,
      plotPadL: 74,
      plotPadR: 22,
      plotPadT: 22,
      plotPadB: 50,
      axisFontSize: 12.8,
      axisTitleSize: 13.5,
      labelFontSize: 12.6,
      unbrokenFontSize: 12.0,
      dotR: 5.5,
      hollowR: 4.6,
      calloutTitleSize: 21,
      calloutBodySize: 15.2,
      calloutNoteSize: 13.5,
      calloutW: 0,
      bandTitleSize: 15,
      bandSubSize: 11.5,
      prodTitleSize: 14.5,
      prodSubSize: 11.2,
      watermarkSize: 17,
      legendSize: 13.2,
      legendRows: 2,
      scaleFactor: 1.02,
    },
    portrait: {
      padX: 48,
      padTop: 46,
      padBot: 34,
      titleSize: 44,
      subSize: 17.5,
      wordmarkH: 28,
      brandSubSize: 13.5,
      plotPadL: 78,
      plotPadR: 22,
      plotPadT: 24,
      plotPadB: 54,
      axisFontSize: 13.5,
      axisTitleSize: 14.5,
      labelFontSize: 13.2,
      unbrokenFontSize: 12.6,
      dotR: 5.8,
      hollowR: 4.9,
      calloutTitleSize: 24,
      calloutBodySize: 16.8,
      calloutNoteSize: 14.5,
      calloutW: 0,
      bandTitleSize: 16,
      bandSubSize: 12.5,
      prodTitleSize: 15.5,
      prodSubSize: 12,
      watermarkSize: 18,
      legendSize: 14,
      legendRows: 2,
      scaleFactor: 1.06,
    },
    vertical: {
      padX: 34,
      padTop: 38,
      padBot: 30,
      titleSize: 38,
      subSize: 16,
      wordmarkH: 25,
      brandSubSize: 13,
      plotPadL: 64,
      plotPadR: 16,
      plotPadT: 22,
      plotPadB: 48,
      axisFontSize: 12.2,
      axisTitleSize: 13.0,
      labelFontSize: 12.0,
      unbrokenFontSize: 11.4,
      dotR: 5.4,
      hollowR: 4.5,
      calloutTitleSize: 21.5,
      calloutBodySize: 15.0,
      calloutNoteSize: 13.2,
      calloutW: 0,
      bandTitleSize: 14.2,
      bandSubSize: 11.2,
      prodTitleSize: 13.8,
      prodSubSize: 10.6,
      watermarkSize: 15.5,
      legendSize: 13,
      legendRows: 2,
      scaleFactor: 0.94,
    },
  };

  const baseCfg = cfgByArch[arch];
  const nominalW: Record<typeof arch, number> = {
    "stage-wide": 1920,
    "stage-tall": 1440,
    "social-wide": 1200,
    "social-og": 1200,
    panoramic: 1680,
    "compact-chat": 960,
    square: 1080,
    portrait: 1080,
    vertical: 720,
  };
  const k = Math.max(0.75, Math.min(1.35, W / nominalW[arch]));
  const cfg = {
    ...baseCfg,
    subtitle: subtitleByArch[arch],
    padX: Math.round(baseCfg.padX * k),
    padTop: Math.round(baseCfg.padTop * k),
    padBot: Math.round(baseCfg.padBot * k),
    titleSize: +(baseCfg.titleSize * k).toFixed(1),
    subSize: +(baseCfg.subSize * k).toFixed(1),
    wordmarkH: +(baseCfg.wordmarkH * k).toFixed(1),
    brandSubSize: +(baseCfg.brandSubSize * k).toFixed(1),
    plotPadL: Math.round(baseCfg.plotPadL * k),
    plotPadR: Math.round(baseCfg.plotPadR * k),
    plotPadT: Math.round(baseCfg.plotPadT * k),
    plotPadB: Math.round(baseCfg.plotPadB * k),
    axisFontSize: +(baseCfg.axisFontSize * k).toFixed(1),
    axisTitleSize: +(baseCfg.axisTitleSize * k).toFixed(1),
    labelFontSize: +(baseCfg.labelFontSize * k).toFixed(1),
    unbrokenFontSize: +(baseCfg.unbrokenFontSize * k).toFixed(1),
    dotR: +(baseCfg.dotR * k).toFixed(1),
    hollowR: +(baseCfg.hollowR * k).toFixed(1),
    calloutTitleSize: +(baseCfg.calloutTitleSize * k).toFixed(1),
    calloutBodySize: +(baseCfg.calloutBodySize * k).toFixed(1),
    calloutNoteSize: +(baseCfg.calloutNoteSize * k).toFixed(1),
    calloutW: Math.round(baseCfg.calloutW * k),
    bandTitleSize: +(baseCfg.bandTitleSize * k).toFixed(1),
    bandSubSize: +(baseCfg.bandSubSize * k).toFixed(1),
    prodTitleSize: +(baseCfg.prodTitleSize * k).toFixed(1),
    prodSubSize: +(baseCfg.prodSubSize * k).toFixed(1),
    watermarkSize: +(baseCfg.watermarkSize * k).toFixed(1),
    legendSize: +(baseCfg.legendSize * k).toFixed(1),
    scaleFactor: +(baseCfg.scaleFactor * k).toFixed(2),
  };

  const innerW = W - cfg.padX * 2;
  const s = cfg.scaleFactor;

  // === 1. MASTHEAD ===
  const wordmarkW = (1134 / 196) * cfg.wordmarkH;
  const isStackedHeader = arch === "vertical";
  const titleMaxW = isStackedHeader ? innerW : innerW - wordmarkW - Math.round(28 * k);
  const titleText = isPairing
    ? "Pairing-Curve Asymptotic Danger Zone"
    : "ECDLP Asymptotic Danger Zone";
  const brandTrackLabel = isPairing
    ? `Pairing-curve canary · ${dateLabel}`
    : `Prime-curve canary · ${dateLabel}`;

  // Gently balance the longer pairing title: single line on wide mastheads, clean 2-line split on 9:16 vertical
  const effectiveTitleSize =
    !isStackedHeader && estimateLabelWidth(titleText, cfg.titleSize, true) > titleMaxW
      ? +(cfg.titleSize * Math.max(0.84, titleMaxW / estimateLabelWidth(titleText, cfg.titleSize, true))).toFixed(1)
      : cfg.titleSize;
  const titleLines =
    isStackedHeader && isPairing
      ? ["Pairing-Curve", "Asymptotic Danger Zone"]
      : wrapTextLines(titleText, titleMaxW, effectiveTitleSize, true);
  const subMaxW = isStackedHeader ? innerW : Math.min(titleMaxW, innerW * 0.85);
  const subLines = wrapTextLines(cfg.subtitle, subMaxW, cfg.subSize, false);

  const headerTopY = cfg.padTop;
  let mastheadSvg = "";
  let headerRuleY: number;

  if (isStackedHeader) {
    const wm = renderWordmarkSvg(cfg.padX, headerTopY, cfg.wordmarkH, theme, idPrefix);
    mastheadSvg += wm.svg;
    mastheadSvg += `<text x="${(W - cfg.padX).toFixed(1)}" y="${(headerTopY + cfg.wordmarkH * 0.74).toFixed(1)}" text-anchor="end" fill="${theme.inkFaint}" font-family="Newsreader, Georgia, serif" font-style="italic" font-size="${cfg.brandSubSize}">${escapeXml(brandTrackLabel)}</text>`;
    const topDividerY = headerTopY + cfg.wordmarkH + Math.round(16 * k);
    mastheadSvg += `<line x1="${cfg.padX}" y1="${topDividerY}" x2="${W - cfg.padX}" y2="${topDividerY}" stroke="${theme.rule}" stroke-opacity="0.12" stroke-width="1" />`;

    let curY = topDividerY + Math.round(14 * k) + effectiveTitleSize * 0.85;
    for (const line of titleLines) {
      mastheadSvg += `<text x="${cfg.padX}" y="${curY.toFixed(1)}" fill="${theme.ink}" font-family="Newsreader, Georgia, serif" font-size="${effectiveTitleSize}" font-weight="500" letter-spacing="-0.02em">${escapeXml(line)}</text>`;
      curY += effectiveTitleSize * 1.12;
    }
    curY += Math.round(4 * k);
    for (const line of subLines) {
      mastheadSvg += `<text x="${cfg.padX}" y="${curY.toFixed(1)}" fill="${theme.inkBody}" font-family="Archivo, sans-serif" font-size="${cfg.subSize}">${escapeXml(line)}</text>`;
      curY += cfg.subSize * 1.44;
    }
    headerRuleY = curY + Math.round(6 * k);
    mastheadSvg += `<line x1="${cfg.padX}" y1="${headerRuleY.toFixed(1)}" x2="${W - cfg.padX}" y2="${headerRuleY.toFixed(1)}" stroke="${theme.rule}" stroke-opacity="0.11" stroke-width="1" />`;
  } else {
    const wmX = W - cfg.padX - wordmarkW;
    const wm = renderWordmarkSvg(wmX, headerTopY + 2, cfg.wordmarkH, theme, idPrefix);
    mastheadSvg += wm.svg;
    mastheadSvg += `<text x="${(W - cfg.padX).toFixed(1)}" y="${(headerTopY + cfg.wordmarkH + cfg.brandSubSize + 7).toFixed(1)}" text-anchor="end" fill="${theme.inkFaint}" font-family="Newsreader, Georgia, serif" font-style="italic" font-size="${cfg.brandSubSize}">${escapeXml(brandTrackLabel)}</text>`;

    let curY = headerTopY + effectiveTitleSize * 0.85;
    for (const line of titleLines) {
      mastheadSvg += `<text x="${cfg.padX}" y="${curY.toFixed(1)}" fill="${theme.ink}" font-family="Newsreader, Georgia, serif" font-size="${effectiveTitleSize}" font-weight="500" letter-spacing="-0.02em">${escapeXml(line)}</text>`;
      curY += effectiveTitleSize * 1.1;
    }
    curY += Math.round(4 * k);
    for (const line of subLines) {
      mastheadSvg += `<text x="${cfg.padX}" y="${curY.toFixed(1)}" fill="${theme.inkBody}" font-family="Archivo, sans-serif" font-size="${cfg.subSize}">${escapeXml(line)}</text>`;
      curY += cfg.subSize * 1.42;
    }
    const brandBotY = headerTopY + cfg.wordmarkH + cfg.brandSubSize + 14;
    headerRuleY = Math.max(curY - cfg.subSize * 0.15, brandBotY) + Math.round(10 * k);
    mastheadSvg += `<line x1="${cfg.padX}" y1="${headerRuleY.toFixed(1)}" x2="${W - cfg.padX}" y2="${headerRuleY.toFixed(1)}" stroke="${theme.rule}" stroke-opacity="0.12" stroke-width="1" />`;
  }

  // === 2. FOOTER & BELOW-PLOT CALLOUT RESERVATION ===
  const footerHeight =
    arch === "vertical"
      ? Math.round(86 * k)
      : cfg.legendRows === 2
        ? Math.round(62 * k)
        : Math.round(38 * k);
  const footerRuleY = H - cfg.padBot - footerHeight;

  let belowCalloutH = 0;
  let belowCalloutY = 0;
  let verticalReadingKeyH = 0;
  let verticalReadingKeyY = 0;

  const calloutTitle = "Danger zone: unknown asymptotic improvement";
  const calloutBody = isPairing
    ? arch === "compact-chat"
      ? "A verified break here (≤ 1 yr at ≥ 2⁷⁰ work) cannot come from hardware alone; it signals an exTNFS or quantum break."
      : arch === "social-og" || arch === "social-wide"
        ? "A verified break here (seconds to months at ≥ 2⁷⁰ work) cannot come from hardware alone; it indicates a sharper exTNFS or quantum breakthrough."
        : "A verified solution published in this range (seconds to months at ≥ 2⁷⁰ effective work) cannot be explained by hardware alone; it indicates a sharper target-field NFS / exTNFS attack or quantum breakthrough."
    : arch === "compact-chat"
      ? "A verified solve here (≤ 1 yr at ≥ 2⁷⁰ work) cannot come from hardware alone; it signals a sub-generic or quantum break."
      : "A verified solution published in this range (seconds to months at ≥ 2⁷⁰ work) cannot be explained by hardware scale alone; it indicates a sub-generic algorithm or quantum breakthrough.";
  const calloutNote = isPairing
    ? "Publishing window ≤ 1 yr · far below two-front hardware scaling cone"
    : "Publishing window ≤ 1 yr · far below constant-factor hardware cone";

  let belowCalloutBodyLines: string[] = [];
  if (belowCallout) {
    const calloutInnerW = innerW - Math.round(24 * k);
    belowCalloutBodyLines = wrapTextLines(calloutBody, calloutInnerW, cfg.calloutBodySize, false);
    belowCalloutH =
      Math.round(cfg.calloutTitleSize * 1.25) +
      Math.round(belowCalloutBodyLines.length * cfg.calloutBodySize * 1.42) +
      Math.round(cfg.calloutNoteSize * 1.55) +
      Math.round(14 * k);

    if (arch === "vertical") {
      verticalReadingKeyH = Math.round(104 * k);
      verticalReadingKeyY = footerRuleY - Math.round(20 * k) - verticalReadingKeyH;
      belowCalloutY = verticalReadingKeyY - Math.round(22 * k) - belowCalloutH;
    } else {
      belowCalloutY = footerRuleY - Math.round(20 * k) - belowCalloutH;
    }
  }

  // === 3. CHART FRAME COORDINATES ===
  const chartTopY = headerRuleY + Math.round(10 * k);
  const chartBotY = belowCallout
    ? belowCalloutY - Math.round(18 * k)
    : footerRuleY - Math.round(10 * k);

  const padL = cfg.padX + cfg.plotPadL;
  const xEnd = W - cfg.padX - cfg.plotPadR;
  const padT = chartTopY + cfg.plotPadT;
  const baseY = chartBotY - cfg.plotPadB;
  const plotW = xEnd - padL;
  const plotH = baseY - padT;

  // === 4. CURVES & LIVE SOLVED DATA ===
  const minBits = startBits <= 36 ? 18 : isPairing ? 34 : 40;
  const catalog = isPairing ? PAIRING_CURVES : PRIME_CURVES;
  const activeCurves = catalog.filter((c) => c.bits >= minBits);

  const solvedItems: Array<CurveCatalogItem & { displayLabel: string; accent: string; sec: number; others: number[] }> = [];
  const unbrokenItems: Array<CurveCatalogItem & { displayLabel: string; accent: string }> = [];

  for (const c of activeCurves) {
    const idsToCheck = c.clusterIds ?? [c.id];
    let bestSecs: number[] = [];
    for (const cid of idsToCheck) {
      const secs = solvedMap.get(cid);
      if (secs && secs.length > 0) bestSecs = bestSecs.concat(secs);
    }
    bestSecs.sort((a, b) => a - b);

    const displayLabel =
      arch === "vertical"
        ? c.tiny ?? c.compact
        : isCompactPlot || isNarrow
          ? c.compact
          : c.label;
    const accent = theme.tones[c.tone] ?? theme.oxblood;

    if (bestSecs.length > 0) {
      solvedItems.push({ ...c, displayLabel, accent, sec: bestSecs[0], others: bestSecs.slice(1) });
    } else {
      unbrokenItems.push({ ...c, displayLabel, accent });
    }
  }

  // === 5. UNIFIED COLLINEAR GEOMETRY ===
  const Y_MIN_LOG = startBits <= 36 ? -3.35 : isPairing ? -3.2 : -1.5;
  const B_REF_BASE = (Y_MIN_LOG + Math.log10(RATE_REF)) / LOG10_2;
  const segAB0 = startBits <= 36 ? 15 : isPairing ? 30 : 36;

  const gapPx = Math.max(16, Math.min(36, Math.round(plotW * 0.026)));
  const SEG_A = isPairing
    ? {
        b0: segAB0,
        b1: 106,
        x0: padL,
        x1: padL + Math.round((plotW - gapPx) * 0.76),
      }
    : {
        b0: segAB0,
        b1: 103,
        x0: padL,
        x1: padL + Math.round((plotW - gapPx * 2) * (startBits <= 36 ? 0.57 : 0.56)),
      };
  const SEG_B = isPairing
    ? {
        b0: 112,
        b1: 136,
        x0: SEG_A.x1 + gapPx,
        x1: xEnd,
      }
    : {
        b0: 117,
        b1: 137,
        x0: SEG_A.x1 + gapPx,
        x1: SEG_A.x1 + gapPx + Math.round((plotW - gapPx * 2) * 0.145),
      };
  const SEG_C = isPairing
    ? null
    : {
        b0: 178,
        b1: 274,
        x0: SEG_B.x1 + gapPx,
        x1: xEnd,
      };

  const sA = (SEG_A.x1 - SEG_A.x0) / (SEG_A.b1 - SEG_A.b0);
  const sB = (SEG_B.x1 - SEG_B.x0) / (SEG_B.b1 - SEG_B.b0);
  const sC = SEG_C ? (SEG_C.x1 - SEG_C.x0) / (SEG_C.b1 - SEG_C.b0) : 0;

  const topInset = Math.max(10, Math.round(plotH * 0.032));
  const xRefBase = SEG_A.x0 + sA * (B_REF_BASE - SEG_A.b0);
  const slope = (baseY - (padT + topInset)) / (xEnd - xRefBase);
  const yRef = (x: number) => baseY - slope * (x - xRefBase);

  const xOf = (bits: number) => {
    if (bits <= SEG_A.b1) return SEG_A.x0 + (bits - SEG_A.b0) * sA;
    if (!SEG_C || bits <= SEG_B.b1 + 8) return SEG_B.x0 + (bits - SEG_B.b0) * sB;
    return SEG_C.x0 + (bits - SEG_C.b0) * sC;
  };

  const pyA = (slope * sA) / LOG10_2;
  const pyB = (slope * sB) / LOG10_2;
  const pyC = SEG_C ? (slope * sC) / LOG10_2 : pyB;
  const refA0 = expectedLogSec(SEG_A.b0);
  const refB0 = expectedLogSec(SEG_B.b0);
  const refC0 = SEG_C ? expectedLogSec(SEG_C.b0) : refB0;
  const yA0 = yRef(SEG_A.x0);
  const yB0 = yRef(SEG_B.x0);
  const yC0 = SEG_C ? yRef(SEG_C.x0) : yB0;

  const yOfLog = (logSec: number, seg: "A" | "B" | "C" = "A") => {
    if (seg === "A") return yA0 - pyA * (logSec - refA0);
    if (seg === "B") return yB0 - pyB * (logSec - refB0);
    return yC0 - pyC * (logSec - refC0);
  };
  const yOfSec = (sec: number) => yOfLog(Math.log10(Math.max(sec, 1e-4)), "A");

  const break1X = (SEG_A.x1 + SEG_B.x0) / 2;
  const break1Y = yRef(break1X);
  const break2X = SEG_C ? (SEG_B.x1 + SEG_C.x0) / 2 : null;
  const break2Y = break2X !== null ? yRef(break2X) : null;
  const prodLineX = xOf(isPairing ? 93 : 119);

  // Smooth linear narrowing cone proportional to plotH
  const coneSpan = Math.max(1, xEnd - padL);
  const CONE_HALF_START = Math.max(18, plotH * 0.068);
  const CONE_HALF_END = Math.max(5.2, plotH * 0.017);
  const coneHalfY = (x: number) => {
    const t = Math.max(0, Math.min(1, (x - padL) / coneSpan));
    return CONE_HALF_START * (1 - t) + CONE_HALF_END * t;
  };

  const u0 = yRef(padL) - coneHalfY(padL);
  const u1 = yRef(xEnd) - coneHalfY(xEnd);
  const l0 = yRef(padL) + coneHalfY(padL);
  const l1 = yRef(xEnd) + coneHalfY(xEnd);
  const c0 = yRef(padL);
  const c1 = yRef(xEnd);

  const conePath = `M ${padL.toFixed(1)},${u0.toFixed(1)} L ${xEnd.toFixed(1)},${u1.toFixed(1)} L ${xEnd.toFixed(1)},${l1.toFixed(1)} L ${padL.toFixed(1)},${l0.toFixed(1)} Z`;
  const coneUpperPath = `M ${padL.toFixed(1)},${u0.toFixed(1)} L ${xEnd.toFixed(1)},${u1.toFixed(1)}`;
  const coneLowerPath = `M ${padL.toFixed(1)},${l0.toFixed(1)} L ${xEnd.toFixed(1)},${l1.toFixed(1)}`;
  const refPath = `M ${padL.toFixed(1)},${c0.toFixed(1)} L ${xEnd.toFixed(1)},${c1.toFixed(1)}`;

  // === 6. ASYMPTOTIC DANGER ZONE ===
  const yOneYear = yOfLog(Math.log10(SEC_PER_YEAR), "A");
  const lowerRailSlope = (l0 - l1) / coneSpan;
  const dangerMarginY = Math.max(26, plotH * 0.095);
  const xDangerBase = padL + (l0 + dangerMarginY - baseY) / lowerRailSlope;
  const xDangerElbow = padL + (l0 + dangerMarginY - yOneYear) / lowerRailSlope;

  const dangerPolyPath = [
    `M ${xDangerBase.toFixed(1)},${baseY.toFixed(1)}`,
    `L ${xDangerElbow.toFixed(1)},${yOneYear.toFixed(1)}`,
    `L ${xEnd.toFixed(1)},${yOneYear.toFixed(1)}`,
    `L ${xEnd.toFixed(1)},${baseY.toFixed(1)}`,
    "Z",
  ].join(" ");

  const dangerTopEdgePath = [
    `M ${xDangerBase.toFixed(1)},${baseY.toFixed(1)}`,
    `L ${xDangerElbow.toFixed(1)},${yOneYear.toFixed(1)}`,
    `L ${xEnd.toFixed(1)},${yOneYear.toFixed(1)}`,
  ].join(" ");

  const dangerBreak1 = verticalSquiggleMask(break1X, yOneYear - 4, baseY + 4, 2.5 * s, 3.0, 6.2 * s);
  const dangerBreak2 =
    break2X !== null
      ? verticalSquiggleMask(break2X, yOneYear - 4, baseY + 4, 2.5 * s, 3.0, 6.2 * s)
      : null;

  // === 7. ILLUSTRATIVE SUB-GENERIC / exTNFS BREAK TRAJECTORY ===
  const lastSolved = solvedItems[solvedItems.length - 1];
  const pAnchor: [number, number] = lastSolved
    ? [xOf(lastSolved.bits), yOfSec(lastSolved.sec)]
    : [xOf(isPairing ? 49 : 56), yOfSec(isPairing ? 429 : 104581)];

  const hyp1Bits = isPairing ? 100 : 80; // BN254 on pairing, P-160 on prime
  const hyp2Bits = isPairing ? 124 : 128; // BLS12-381 on pairing, P-256 on prime
  const yHyp1 = Math.max(
    yOneYear + plotH * 0.09,
    Math.min(baseY - plotH * 0.12, yOfSec(isPairing ? 345_600 : 259_200))
  );
  const pHyp1: [number, number] = [xOf(hyp1Bits), yHyp1];
  const pHypMid: [number, number] = [
    xOf(isPairing ? 103 : 96),
    Math.max(yOneYear + plotH * 0.065, yHyp1 - plotH * 0.02),
  ];
  const pHypExitA: [number, number] = [
    SEG_A.x1,
    Math.max(yOneYear + plotH * 0.055, yHyp1 - plotH * 0.028),
  ];
  const pHypEnterB: [number, number] = [
    SEG_B.x0,
    Math.max(yOneYear + plotH * 0.048, yHyp1 - plotH * 0.038),
  ];
  const pHyp2: [number, number] = [
    xOf(hyp2Bits),
    Math.max(yOneYear + plotH * 0.042, yHyp1 - plotH * 0.048),
  ];
  const pHypExitB: [number, number] = [
    isPairing ? Math.min(xEnd - 12 * s, xOf(130)) : SEG_B.x1,
    Math.max(yOneYear + plotH * 0.036, yHyp1 - plotH * 0.056),
  ];

  const hypSegAPath = isPairing
    ? `M ${pAnchor[0].toFixed(1)},${pAnchor[1].toFixed(1)} C ${(pAnchor[0] + (pHyp1[0] - pAnchor[0]) * 0.35).toFixed(1)},${(pAnchor[1] - 6).toFixed(1)} ${(pHyp1[0] - (pHyp1[0] - pAnchor[0]) * 0.35).toFixed(1)},${(pHyp1[1] + 4).toFixed(1)} ${pHyp1[0].toFixed(1)},${pHyp1[1].toFixed(1)} L ${pHypExitA[0].toFixed(1)},${pHypExitA[1].toFixed(1)}`
    : `M ${pAnchor[0].toFixed(1)},${pAnchor[1].toFixed(1)} C ${(pAnchor[0] + (pHyp1[0] - pAnchor[0]) * 0.34).toFixed(1)},${(pAnchor[1] + 2).toFixed(1)} ${(pHyp1[0] - (pHyp1[0] - pAnchor[0]) * 0.38).toFixed(1)},${(pHyp1[1] + 4).toFixed(1)} ${pHyp1[0].toFixed(1)},${pHyp1[1].toFixed(1)} S ${(pHypMid[0] - 25).toFixed(1)},${(pHypMid[1] + 2).toFixed(1)} ${pHypExitA[0].toFixed(1)},${pHypExitA[1].toFixed(1)}`;
  const hypSegBPath = `M ${pHypEnterB[0].toFixed(1)},${pHypEnterB[1].toFixed(1)} Q ${pHyp2[0].toFixed(1)},${(pHyp2[1] + 2).toFixed(1)} ${pHypExitB[0].toFixed(1)},${pHypExitB[1].toFixed(1)}`;

  // === 8. TICKS (Y + NON-OVERLAPPING X) ===
  const allYTicks: Array<{
    label: string;
    log: number;
    seg: "A" | "B" | "C";
    strong?: boolean;
    minor?: boolean;
    compactDrop?: boolean;
  }> = [
    ...(startBits <= 36
      ? [
          { label: "1ms", log: -3, seg: "A" as const },
          { label: "10ms", log: -2, seg: "A" as const, minor: true },
        ]
      : []),
    { label: "100ms", log: -1, seg: "A", minor: true },
    { label: "1s", log: 0, seg: "A", strong: true },
    { label: "1m", log: Math.log10(60), seg: "A" },
    { label: "1h", log: Math.log10(3600), seg: "A" },
    { label: "1d", log: Math.log10(86400), seg: "A", compactDrop: arch === "compact-chat" || arch === "vertical" },
    { label: "1 yr", log: Math.log10(SEC_PER_YEAR), seg: "A", strong: true },
    { label: "10⁴ yr", log: Math.log10(SEC_PER_YEAR) + 4, seg: "A" },
    { label: "10¹⁰ yr", log: Math.log10(SEC_PER_YEAR) + 10, seg: "A" },
    ...(isPairing
      ? [{ label: "10¹⁸ yr", log: Math.log10(SEC_PER_YEAR) + 18, seg: "B" as const }]
      : [
          { label: "10¹⁹ yr", log: Math.log10(SEC_PER_YEAR) + 19, seg: "B" as const },
          { label: "10³⁸ yr", log: Math.log10(SEC_PER_YEAR) + 38, seg: "C" as const },
          { label: "10⁵⁹ yr", log: Math.log10(SEC_PER_YEAR) + 59, seg: "C" as const },
        ]),
  ];
  const yTicks = allYTicks.filter((t) => {
    if (t.compactDrop && plotH < 430) return false;
    const y = yOfLog(t.log, t.seg);
    return y >= padT - 6 && y <= baseY + 2;
  });

  const anchorBits = isPairing
    ? [34, 42, 49, 52, 64, 75, 85, 100, 124]
    : [40, 48, 56, 80, 96, 128, 192, 223, 261];
  const rawXTicks = activeCurves
    .map((c) => ({
      bits: c.bits,
      x: xOf(c.bits),
      isSolved: solvedItems.some((si) => si.id === c.id),
      isAnchor: anchorBits.includes(c.bits),
    }))
    .filter((t, idx, arr) => idx === 0 || t.bits !== arr[idx - 1].bits);

  const minXTickGap = Math.max(20, cfg.axisFontSize * 2.15);
  const xTicks = selectNonOverlappingTicks(rawXTicks, minXTickGap);

  // === 9. IN-PLOT EDITORIAL CALLOUT POSITIONING (for landscape/stage/compact-chat) ===
  let inPlotCallout: {
    x: number;
    y: number;
    w: number;
    h: number;
    titleSize: number;
    noteSize: number;
    noteText: string;
    bodyLines: string[];
    pointerX: number;
    pointerTargetY: number;
  } | null = null;

  if (!belowCallout) {
    const calloutInsetX = Math.round(12 * s);
    const maxAllowedW = Math.round(xEnd - prodLineX - Math.max(18, 22 * s));
    const neededTitleW =
      estimateLabelWidth(calloutTitle, cfg.calloutTitleSize, true) + calloutInsetX + 10 * s;
    const noteText =
      arch === "compact-chat"
        ? isPairing
          ? "Publishing window ≤ 1 yr · far below two-front cone"
          : "Publishing window ≤ 1 yr · far below hardware cone"
        : calloutNote;
    const neededNoteW =
      estimateLabelWidth(noteText, cfg.calloutNoteSize, true) + calloutInsetX + 10 * s;
    const calloutW = Math.min(
      maxAllowedW,
      Math.max(cfg.calloutW, Math.ceil(neededTitleW), Math.ceil(neededNoteW))
    );
    const textMaxW = calloutW - calloutInsetX - Math.round(6 * s);
    const effTitleSize =
      estimateLabelWidth(calloutTitle, cfg.calloutTitleSize, true) > textMaxW
        ? +(
            cfg.calloutTitleSize *
            (textMaxW / estimateLabelWidth(calloutTitle, cfg.calloutTitleSize, true))
          ).toFixed(1)
        : cfg.calloutTitleSize;
    const effNoteSize =
      estimateLabelWidth(noteText, cfg.calloutNoteSize, true) > textMaxW
        ? +(
            cfg.calloutNoteSize *
            (textMaxW / estimateLabelWidth(noteText, cfg.calloutNoteSize, true))
          ).toFixed(1)
        : cfg.calloutNoteSize;
    const bodyLines = wrapTextLines(calloutBody, textMaxW, cfg.calloutBodySize, false);
    const titleH = effTitleSize * 1.18;
    const bodyH = bodyLines.length * (cfg.calloutBodySize * 1.44);
    const noteH = effNoteSize * 1.5;
    const calloutH = Math.round(titleH + bodyH + noteH + 10 * s);

    let calloutX = Math.max(
      prodLineX + Math.round(14 * s),
      xEnd - calloutW - Math.round(10 * s)
    );
    const minNeededTop = (cx: number) => yRef(cx) + coneHalfY(cx) + Math.max(12, 16 * s);
    let topAllowed = minNeededTop(calloutX);
    const botAllowed = yOneYear - Math.max(12, 18 * s);

    if (botAllowed - topAllowed < calloutH) {
      // Shift slightly rightward where the diagonal cone rises higher, freeing vertical height above 1 yr
      const neededX = calloutX + Math.ceil((calloutH - (botAllowed - topAllowed)) / Math.max(0.15, lowerRailSlope));
      calloutX = Math.min(xEnd - calloutW - 4, Math.max(calloutX, neededX));
      topAllowed = minNeededTop(calloutX);
    }

    // Clamp strictly above the 1 yr dashed ceiling (yOneYear) so the callout never overlaps the Danger Zone
    const maxTop = botAllowed - calloutH;
    const calloutY = Math.round(
      maxTop >= topAllowed
        ? topAllowed + (maxTop - topAllowed) * 0.52
        : Math.max(padT + 8, maxTop)
    );
    const lastBreakX = break2X ?? break1X;
    // On Pairing, keep the crimson pointer cleanly right of squiggle #1 (or left of diamond #2)
    let pointerX = Math.max(lastBreakX + Math.round(24 * s), calloutX + Math.round(calloutW * 0.48));
    if (isPairing && Math.abs(pointerX - pHyp2[0]) < 24 * s) {
      pointerX = Math.max(lastBreakX + Math.round(22 * s), pHyp2[0] - Math.round(28 * s));
    }
    const pointerTargetY = Math.min(
      baseY - Math.round(18 * s),
      yOneYear + Math.max(18, Math.round((baseY - yOneYear) * 0.28))
    );

    inPlotCallout = {
      x: calloutX,
      y: calloutY,
      w: calloutW,
      h: calloutH,
      titleSize: effTitleSize,
      noteSize: effNoteSize,
      noteText,
      bodyLines,
      pointerX,
      pointerTargetY,
    };
  }

  // === 10. FIXED ANNOTATIONS & COLLISION-FREE CURVE LABEL PLACEMENT ===
  const bandBits = isPairing ? 76 : startBits <= 36 ? 75 : 74;
  const bandAnchorX = xOf(bandBits);
  const bandTitle = isPairing ? "Generic two-front scaling" : "Generic Pollard's rho scaling";
  const bandSub = isPairing
    ? arch === "vertical" || arch === "compact-chat" || arch === "portrait"
      ? "Target-field NFS & rho · narrowing cone"
      : "Target-field NFS & Pollard's rho · narrowing hardware cone"
    : arch === "vertical" || arch === "compact-chat" || arch === "portrait"
      ? "Fixed O(√n) slope · narrowing cone"
      : "Fixed O(√n) slope · narrowing constant-factor cone";

  const bandMaxW = Math.max(
    estimateLabelWidth(bandTitle, cfg.bandTitleSize, true),
    estimateLabelWidth(bandSub, cfg.bandSubSize, false)
  );
  let bandLblAnchor: "start" | "end" = "end";
  let bandLblX = bandAnchorX - Math.round(10 * s);
  let bandLblY = Math.max(
    padT + cfg.bandTitleSize + 8,
    yRef(bandAnchorX) - coneHalfY(bandAnchorX) - Math.round(20 * s)
  );
  if (bandLblX - bandMaxW < padL + Math.round(12 * s)) {
    bandLblAnchor = "start";
    bandLblX = padL + Math.round(14 * s);
    const rightEndX = bandLblX + bandMaxW;
    bandLblY = Math.max(
      padT + cfg.bandTitleSize + 8,
      Math.min(bandLblY, yRef(rightEndX) - coneHalfY(rightEndX) - Math.round(22 * s))
    );
  }

  const prodLabelAnchor: "start" | "end" = arch === "vertical" ? "end" : "start";
  const prodLabelX =
    arch === "vertical" ? prodLineX - Math.round(7 * s) : prodLineX + Math.round(9 * s);
  const prodLabelY = padT + Math.round(13 * s);
  const prodSub = isPairing
    ? "Ethereum · drand · Zcash · zk-SNARKs"
    : "TLS · SSH · Bitcoin · Ethereum";

  // Illustrative diamond label clamped strictly left of vertical squiggle break #1 (and right of prodLine on Pairing when possible)
  const hypLbl1 = isPairing ? "Illustrative exTNFS break" : "Illustrative sub-generic break";
  const hypLbl2 = isPairing
    ? arch === "vertical"
      ? "bends far below two-front work"
      : "slope bends far below two-front work"
    : "slope bends far below Pollard's rho";
  const hypLblFont1 = +(cfg.labelFontSize * 0.94).toFixed(1);
  const hypLblFont2 = +(cfg.labelFontSize * 0.83).toFixed(1);
  const hypMaxW = Math.max(
    estimateLabelWidth(hypLbl1, hypLblFont1, true),
    estimateLabelWidth(hypLbl2, hypLblFont2, false)
  );
  const hypMaxRight = break1X - Math.round(14 * s);
  const hypMinLeft = isPairing
    ? Math.max(prodLineX + Math.round(10 * s), xDangerBase + Math.round(14 * s))
    : Math.max(padL + Math.round(16 * s), xDangerBase + Math.round(14 * s));
  let hypLblX = isPairing
    ? Math.min(pHyp1[0] - hypMaxW * 0.55, hypMaxRight - hypMaxW)
    : pHyp1[0] + Math.round(8 * s);
  if (hypLblX + hypMaxW > hypMaxRight) hypLblX = hypMaxRight - hypMaxW;
  if (hypLblX < hypMinLeft) hypLblX = hypMinLeft;
  const hypLblY = Math.min(baseY - Math.round(20 * s), pHyp1[1] + Math.round(22 * s));

  // Watermark inside the rightmost danger zone segment (Seg C on Prime, Seg B on Pairing)
  const wmSeg = SEG_C ?? SEG_B;
  const wmSegW = wmSeg.x1 - wmSeg.x0;
  const watermarkX = (wmSeg.x0 + wmSeg.x1) / 2;
  const watermarkText = "Asymptotic danger zone";
  const watermarkSingleW = estimateLabelWidth(watermarkText, cfg.watermarkSize, true);
  const watermarkLines =
    watermarkSingleW > wmSegW - Math.round(22 * s)
      ? ["Asymptotic", "danger zone"]
      : [watermarkText];
  // On Pairing, diamond #2 sits near the top of Seg B danger zone, so nudge watermark cleanly into the lower half of Seg B
  const watermarkCenterY = isPairing
    ? yOneYear + (baseY - yOneYear) * 0.66
    : (yOneYear + baseY) / 2;
  const watermarkLineH = cfg.watermarkSize * 1.18;
  const watermarkTopY =
    watermarkLines.length === 1
      ? watermarkCenterY + cfg.watermarkSize * 0.34
      : watermarkCenterY - watermarkLineH * 0.22;

  const fixedObstacles: Rect[] = [
    computeTextBox(
      bandLblX,
      bandLblY,
      bandLblAnchor,
      estimateLabelWidth(bandTitle, cfg.bandTitleSize, true),
      cfg.bandTitleSize
    ),
    computeTextBox(
      bandLblX,
      bandLblY + Math.round(14.5 * s),
      bandLblAnchor,
      estimateLabelWidth(bandSub, cfg.bandSubSize),
      cfg.bandSubSize
    ),
    computeTextBox(
      prodLabelX,
      prodLabelY,
      prodLabelAnchor,
      estimateLabelWidth("Production use line", cfg.prodTitleSize, true),
      cfg.prodTitleSize
    ),
    computeTextBox(
      prodLabelX,
      prodLabelY + Math.round(15 * s),
      prodLabelAnchor,
      estimateLabelWidth(prodSub, cfg.prodSubSize),
      cfg.prodSubSize
    ),
    {
      left: prodLineX - 5 * s,
      right: prodLineX + 5 * s,
      top: padT,
      bottom: baseY,
    },
    {
      left: break1X - 16 * s,
      right: break1X + 16 * s,
      top: break1Y - coneHalfY(break1X) - 10 * s,
      bottom: break1Y + coneHalfY(break1X) + 10 * s,
    },
    ...(break2X !== null && break2Y !== null
      ? [
          {
            left: break2X - 16 * s,
            right: break2X + 16 * s,
            top: break2Y - coneHalfY(break2X) - 10 * s,
            bottom: break2Y + coneHalfY(break2X) + 10 * s,
          },
        ]
      : []),
    {
      left: pHyp1[0] - 9 * s,
      right: pHyp1[0] + 9 * s,
      top: pHyp1[1] - 9 * s,
      bottom: pHyp1[1] + 9 * s,
    },
    {
      left: pHyp2[0] - 9 * s,
      right: pHyp2[0] + 9 * s,
      top: pHyp2[1] - 9 * s,
      bottom: pHyp2[1] + 9 * s,
    },
    computeTextBox(
      hypLblX,
      hypLblY,
      "start",
      estimateLabelWidth(hypLbl1, hypLblFont1, true),
      hypLblFont1
    ),
    computeTextBox(
      hypLblX,
      hypLblY + Math.round(13 * s),
      "start",
      estimateLabelWidth(hypLbl2, hypLblFont2),
      hypLblFont2
    ),
    ...watermarkLines.map((wl, i) =>
      computeTextBox(
        watermarkX,
        watermarkTopY + i * watermarkLineH,
        "middle",
        estimateLabelWidth(wl, cfg.watermarkSize, true),
        cfg.watermarkSize
      )
    ),
    ...(inPlotCallout
      ? [
          {
            left: inPlotCallout.x - 6,
            right: inPlotCallout.x + inPlotCallout.w + 6,
            top: inPlotCallout.y - 6,
            bottom: inPlotCallout.y + inPlotCallout.h + 10,
          },
        ]
      : []),
  ];

  const frontierId = lastSolved?.id ?? (isPairing ? "ss-256" : "secp112r1");
  const labelInputs: LabelInput[] = [
    ...solvedItems.map((p) => ({
      id: p.id,
      text: p.displayLabel,
      cx: xOf(p.bits),
      cy: yOfSec(p.sec),
      dotRadius: p.id === frontierId ? cfg.dotR * 1.15 : cfg.dotR,
      fontSize: cfg.labelFontSize,
      priority: p.id === frontierId ? 5 : 4,
      preferSide:
        p.id === frontierId || p.id === "ss-128" || p.bits <= 32
          ? ("above" as const)
          : ("below" as const),
    })),
    ...unbrokenItems.map((u, idx) => {
      const cx = xOf(u.bits);
      const cy = yRef(cx);
      let preferBelow: boolean;
      if (isPairing) {
        preferBelow =
          u.id === "bn-96" ||
          u.id === "mnt4-126" ||
          u.id === "cp3-240" ||
          u.id === "ss-384" ||
          u.id === "mnt4-298" ||
          u.id === "bls12-256" ||
          u.id === "bn254" ||
          u.id === "bls12-381";
      } else {
        preferBelow =
          u.id === "curve125" ||
          u.id === "p160" ||
          u.id === "p192" ||
          u.id === "fourq" ||
          u.id === "p256" ||
          u.id === "p384" ||
          u.id === "p521" ||
          (u.seg === "A" && idx % 2 === 0);
      }
      return {
        id: u.id,
        text: u.displayLabel,
        cx,
        cy,
        dotRadius: cfg.hollowR,
        fontSize: cfg.unbrokenFontSize,
        priority:
          u.id === "bls12-381" || u.id === "bn254" || u.id === "ed25519" || u.id === "p256"
            ? 4
            : u.seg === "B" || u.seg === "C"
              ? 3
              : 2,
        preferSide:
          u.id === "ed25519"
            ? ("above" as const)
            : preferBelow
              ? ("below" as const)
              : ("above" as const),
      };
    }),
  ];

  const placedLabels = placeChartLabels(labelInputs, {
    bounds: {
      left: padL + 4,
      right: xEnd - 2,
      top: padT - 12,
      bottom: baseY - 6,
    },
    fixedObstacles,
    softPointObstacles: solvedItems.flatMap((p) =>
      p.others.map((sec) => ({ x: xOf(p.bits), y: yOfSec(sec), r: cfg.dotR * 0.72 }))
    ),
    polyline: solvedItems.map((p) => ({ x: xOf(p.bits), y: yOfSec(p.sec) })),
    gapX: Math.round(6 * s),
    gapY: Math.round(4 * s),
    compact: isCompactPlot,
    scaleFactor: s,
  });
  const placedById = new Map(placedLabels.map((pl) => [pl.id, pl]));

  const observedPath =
    solvedItems.length >= 2
      ? "M " +
        solvedItems.map((p) => `${xOf(p.bits).toFixed(1)},${yOfSec(p.sec).toFixed(1)}`).join(" L ")
      : "";

  // === 11. BELOW-PLOT EDITORIAL CALLOUT (Square / 4:5 / 9:16) ===
  let belowCalloutSvg = "";
  if (belowCallout) {
    const cx = cfg.padX;
    const cy = belowCalloutY;
    const textX = cx + Math.round(18 * k);
    const ty = cy + cfg.calloutTitleSize * 0.92;
    const linesSvg = belowCalloutBodyLines
      .map((line, i) => {
        const y = ty + Math.round(10 * k) + cfg.calloutBodySize * (i * 1.42 + 0.95);
        return `<text x="${textX}" y="${y.toFixed(1)}" fill="${theme.inkBody}" font-family="Archivo, sans-serif" font-size="${cfg.calloutBodySize}">${escapeXml(line)}</text>`;
      })
      .join("");
    const noteY =
      ty +
      Math.round(10 * k) +
      belowCalloutBodyLines.length * cfg.calloutBodySize * 1.42 +
      cfg.calloutNoteSize * 1.15;

    belowCalloutSvg = `<g>
      <line x1="${cx}" y1="${cy}" x2="${cx}" y2="${(cy + belowCalloutH).toFixed(1)}" stroke="${theme.danger}" stroke-width="${(3 * k).toFixed(1)}" />
      <text x="${textX}" y="${ty.toFixed(1)}" fill="${theme.dangerText}" font-family="Newsreader, Georgia, serif" font-size="${cfg.calloutTitleSize}" font-weight="600" font-style="italic">${escapeXml(calloutTitle)}</text>
      ${linesSvg}
      <text x="${textX}" y="${noteY.toFixed(1)}" fill="${theme.inkFaint}" font-family="Newsreader, Georgia, serif" font-size="${cfg.calloutNoteSize}" font-style="italic">${escapeXml(calloutNote)}</text>
    </g>`;

    if (arch === "vertical") {
      const colGap = Math.round(24 * k);
      const colW = (innerW - colGap) / 2;
      const rkY = verticalReadingKeyY;
      const headFs = +(14.2 * k).toFixed(1);
      const bodyFs = +(13.2 * k).toFixed(1);
      const leftLines = wrapTextLines(
        isPairing
          ? "Faster rigs shift breaks vertically inside the two-front scaling cone."
          : "Faster rigs shift breaks vertically inside the fixed O(√n) cone.",
        colW,
        bodyFs,
        false
      );
      const rightLines = wrapTextLines(
        isPairing
          ? "A sharper exTNFS or quantum attack bends into the hatched danger zone."
          : "A sub-generic or quantum attack bends into the hatched danger zone.",
        colW,
        bodyFs,
        false
      );
      belowCalloutSvg += `<g>
        <line x1="${cfg.padX}" y1="${rkY}" x2="${W - cfg.padX}" y2="${rkY}" stroke="${theme.rule}" stroke-opacity="0.10" stroke-width="1" />
        <text x="${cfg.padX}" y="${(rkY + 24 * k).toFixed(1)}" fill="${theme.oxblood}" font-family="Newsreader, Georgia, serif" font-style="italic" font-weight="600" font-size="${headFs}">Constant-factor hardware</text>
        ${leftLines
          .map(
            (l, i) =>
              `<text x="${cfg.padX}" y="${(rkY + 44 * k + i * bodyFs * 1.42).toFixed(1)}" fill="${theme.inkMuted}" font-family="Archivo, sans-serif" font-size="${bodyFs}">${escapeXml(l)}</text>`
          )
          .join("")}
        <text x="${(cfg.padX + colW + colGap).toFixed(1)}" y="${(rkY + 24 * k).toFixed(1)}" fill="${theme.dangerText}" font-family="Newsreader, Georgia, serif" font-style="italic" font-weight="600" font-size="${headFs}">Asymptotic improvement</text>
        ${rightLines
          .map(
            (l, i) =>
              `<text x="${(cfg.padX + colW + colGap).toFixed(1)}" y="${(rkY + 44 * k + i * bodyFs * 1.42).toFixed(1)}" fill="${theme.inkMuted}" font-family="Archivo, sans-serif" font-size="${bodyFs}">${escapeXml(l)}</text>`
          )
          .join("")}
      </g>`;
    }
  }

  // === 12. FOOTER LEGEND & COLOPHON ===
  const legendItems = [
    { kind: "solid", label: "Confirmed" },
    { kind: "light", label: "Slower top 5" },
    { kind: "hollow", label: "Projected" },
    { kind: "cone", label: isPairing ? "Two-front scaling cone" : "Pollard's rho cone" },
    { kind: "danger", label: "Asymptotic danger zone" },
    { kind: "diamond", label: isPairing ? "Illustrative exTNFS break" : "Illustrative sub-generic break" },
  ];

  const renderLegendGlyph = (kind: string, gx: number, gy: number, fs: number) => {
    const r = Math.max(3.6, fs * 0.34);
    const sw = Math.max(13, fs * 1.25);
    const sh = Math.max(7.5, fs * 0.68);
    const cy = gy - fs * 0.32;
    if (kind === "solid") {
      return {
        w: r * 2 + 7,
        svg: `<circle cx="${(gx + r).toFixed(1)}" cy="${cy.toFixed(1)}" r="${r.toFixed(1)}" fill="${theme.tones.terracotta}" />`,
      };
    }
    if (kind === "light") {
      return {
        w: r * 2 + 7,
        svg: `<circle cx="${(gx + r).toFixed(1)}" cy="${cy.toFixed(1)}" r="${(r * 0.92).toFixed(1)}" fill="${theme.tones.terracotta}" fill-opacity="0.24" stroke="${theme.tones.terracotta}" stroke-opacity="0.52" stroke-width="1" />`,
      };
    }
    if (kind === "hollow") {
      return {
        w: r * 2 + 7,
        svg: `<circle cx="${(gx + r).toFixed(1)}" cy="${cy.toFixed(1)}" r="${r.toFixed(1)}" fill="${theme.paper}" stroke="${theme.tones.garnet}" stroke-width="1.8" />`,
      };
    }
    if (kind === "cone") {
      return {
        w: sw + 7,
        svg: `<rect x="${gx.toFixed(1)}" y="${(cy - sh / 2).toFixed(1)}" width="${sw.toFixed(1)}" height="${sh.toFixed(1)}" fill="${theme.oxblood}" fill-opacity="0.14" /><line x1="${gx.toFixed(1)}" y1="${(cy - sh / 2).toFixed(1)}" x2="${(gx + sw).toFixed(1)}" y2="${(cy - sh / 2).toFixed(1)}" stroke="${theme.oxblood}" stroke-opacity="0.42" stroke-width="1" /><line x1="${gx.toFixed(1)}" y1="${(cy + sh / 2).toFixed(1)}" x2="${(gx + sw).toFixed(1)}" y2="${(cy + sh / 2).toFixed(1)}" stroke="${theme.oxblood}" stroke-opacity="0.42" stroke-width="1" />`,
      };
    }
    if (kind === "danger") {
      return {
        w: sw + 7,
        svg: `<rect x="${gx.toFixed(1)}" y="${(cy - sh / 2).toFixed(1)}" width="${sw.toFixed(1)}" height="${sh.toFixed(1)}" fill="url(#${idPrefix}danger-hatch)" /><rect x="${gx.toFixed(1)}" y="${(cy - sh / 2).toFixed(1)}" width="${sw.toFixed(1)}" height="${sh.toFixed(1)}" fill="${theme.danger}" fill-opacity="0.12" /><line x1="${gx.toFixed(1)}" y1="${(cy - sh / 2).toFixed(1)}" x2="${(gx + sw).toFixed(1)}" y2="${(cy - sh / 2).toFixed(1)}" stroke="${theme.danger}" stroke-opacity="0.65" stroke-dasharray="3 2" stroke-width="1.3" />`,
      };
    }
    const dr = r * 1.05;
    const cx = gx + dr + 1;
    return {
      w: dr * 2 + 8,
      svg: `<polygon points="${cx.toFixed(1)},${(cy - dr).toFixed(1)} ${(cx + dr).toFixed(1)},${cy.toFixed(1)} ${cx.toFixed(1)},${(cy + dr).toFixed(1)} ${(cx - dr).toFixed(1)},${cy.toFixed(1)}" fill="${theme.paper}" stroke="${theme.danger}" stroke-width="1.5" />`,
    };
  };

  let footerSvg = `<line x1="${cfg.padX}" y1="${footerRuleY.toFixed(1)}" x2="${W - cfg.padX}" y2="${footerRuleY.toFixed(1)}" stroke="${theme.rule}" stroke-opacity="0.10" stroke-width="1" />`;
  const colophon = "ecdlp.live · Built by cryptography.consulting";

  if (cfg.legendRows === 1) {
    const legY = footerRuleY + Math.round(footerHeight * 0.64);
    let lx = cfg.padX;
    const itemGap = Math.max(12, Math.round(cfg.legendSize * 1.45));
    for (const item of legendItems) {
      const g = renderLegendGlyph(item.kind, lx, legY, cfg.legendSize);
      footerSvg += g.svg;
      footerSvg += `<text x="${(lx + g.w).toFixed(1)}" y="${legY.toFixed(1)}" fill="${theme.inkMuted}" font-family="Archivo, sans-serif" font-size="${cfg.legendSize}">${escapeXml(item.label)}</text>`;
      lx += g.w + estimateLabelWidth(item.label, cfg.legendSize) + itemGap;
    }
    footerSvg += `<text x="${(W - cfg.padX).toFixed(1)}" y="${legY.toFixed(1)}" text-anchor="end" fill="${theme.inkFaint}" font-family="Newsreader, Georgia, serif" font-style="italic" font-size="${(cfg.legendSize * 1.04).toFixed(1)}">${escapeXml(colophon)}</text>`;
  } else if (arch === "vertical") {
    const row1Y = footerRuleY + Math.round(24 * k);
    const row2Y = row1Y + Math.round(24 * k);
    const colophonY = row2Y + Math.round(28 * k);
    const cols = [cfg.padX, cfg.padX + innerW * 0.3, cfg.padX + innerW * 0.6];
    legendItems.slice(0, 3).forEach((item, idx) => {
      const g = renderLegendGlyph(item.kind, cols[idx], row1Y, cfg.legendSize);
      footerSvg += g.svg;
      footerSvg += `<text x="${(cols[idx] + g.w).toFixed(1)}" y="${row1Y.toFixed(1)}" fill="${theme.inkMuted}" font-family="Archivo, sans-serif" font-size="${cfg.legendSize}">${escapeXml(item.label)}</text>`;
    });
    const cols2 = [cfg.padX, cfg.padX + innerW * 0.33, cfg.padX + innerW * 0.66];
    const compactLabels2 = [
      isPairing ? "Two-front cone" : "Pollard's rho cone",
      "Danger zone",
      isPairing ? "exTNFS break" : "Sub-generic break",
    ];
    legendItems.slice(3, 6).forEach((item, idx) => {
      const g = renderLegendGlyph(item.kind, cols2[idx], row2Y, cfg.legendSize);
      footerSvg += g.svg;
      footerSvg += `<text x="${(cols2[idx] + g.w).toFixed(1)}" y="${row2Y.toFixed(1)}" fill="${theme.inkMuted}" font-family="Archivo, sans-serif" font-size="${cfg.legendSize}">${escapeXml(compactLabels2[idx])}</text>`;
    });
    footerSvg += `<text x="${(W / 2).toFixed(1)}" y="${colophonY.toFixed(1)}" text-anchor="middle" fill="${theme.inkFaint}" font-family="Newsreader, Georgia, serif" font-style="italic" font-size="${(cfg.legendSize * 1.08).toFixed(1)}">${escapeXml(colophon)}</text>`;
  } else {
    const row1Y = footerRuleY + Math.round(22 * k);
    const row2Y = row1Y + Math.round(23 * k);
    const itemGap = Math.max(14, Math.round(cfg.legendSize * 1.5));
    let lx1 = cfg.padX;
    for (const item of legendItems.slice(0, 4)) {
      const g = renderLegendGlyph(item.kind, lx1, row1Y, cfg.legendSize);
      footerSvg += g.svg;
      footerSvg += `<text x="${(lx1 + g.w).toFixed(1)}" y="${row1Y.toFixed(1)}" fill="${theme.inkMuted}" font-family="Archivo, sans-serif" font-size="${cfg.legendSize}">${escapeXml(item.label)}</text>`;
      lx1 += g.w + estimateLabelWidth(item.label, cfg.legendSize) + itemGap;
    }
    let lx2 = cfg.padX;
    for (const item of legendItems.slice(4)) {
      const g = renderLegendGlyph(item.kind, lx2, row2Y, cfg.legendSize);
      footerSvg += g.svg;
      footerSvg += `<text x="${(lx2 + g.w).toFixed(1)}" y="${row2Y.toFixed(1)}" fill="${theme.inkMuted}" font-family="Archivo, sans-serif" font-size="${cfg.legendSize}">${escapeXml(item.label)}</text>`;
      lx2 += g.w + estimateLabelWidth(item.label, cfg.legendSize) + itemGap;
    }
    footerSvg += `<text x="${(W - cfg.padX).toFixed(1)}" y="${row2Y.toFixed(1)}" text-anchor="end" fill="${theme.inkFaint}" font-family="Newsreader, Georgia, serif" font-style="italic" font-size="${(cfg.legendSize * 1.04).toFixed(1)}">${escapeXml(colophon)}</text>`;
  }

  // === 13. ASSEMBLE FULL SELF-CONTAINED VECTOR SVG ===
  const diamondR1 = +(6.2 * s).toFixed(1);
  const diamondR2 = +(5.6 * s).toFixed(1);

  const axisTitle = isPairing
    ? arch === "vertical" || arch === "compact-chat"
      ? "Effective two-front security work (log₂ ops · squiggle horizon)"
      : "Effective two-front security work (log₂ operations · squiggle break across production horizon)"
    : arch === "vertical" || arch === "compact-chat"
      ? "Expected Pollard's rho work (log₂ ops · squiggle horizon)"
      : "Expected Pollard's rho work (log₂ operations · squiggle breaks across production horizon)";

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">
  <defs>
    ${embeddedFontCss ? `<style>${embeddedFontCss}</style>` : ""}
    <radialGradient id="${idPrefix}bg-grad" cx="50%" cy="0%" r="92%" fx="50%" fy="0%">
      <stop offset="0%" stop-color="${theme.bgTop}" />
      <stop offset="55%" stop-color="${theme.bgMid}" />
      <stop offset="100%" stop-color="${theme.bgBot}" />
    </radialGradient>
    <pattern id="${idPrefix}danger-hatch" width="${(9 * s).toFixed(1)}" height="${(9 * s).toFixed(1)}" patternTransform="rotate(-42)" patternUnits="userSpaceOnUse">
      <line x1="0" y1="0" x2="0" y2="${(9 * s).toFixed(1)}" stroke="${theme.danger}" stroke-opacity="${theme.dangerHatchOp}" stroke-width="${(1.15 * s).toFixed(2)}" />
    </pattern>
    <linearGradient id="${idPrefix}danger-wash" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="${theme.danger}" stop-opacity="${theme.dangerWash0}" />
      <stop offset="50%" stop-color="${theme.danger}" stop-opacity="${theme.dangerWash50}" />
      <stop offset="100%" stop-color="${theme.prodLine}" stop-opacity="${theme.dangerWash100}" />
    </linearGradient>
    <linearGradient id="${idPrefix}prod-wire" gradientUnits="userSpaceOnUse" x1="${prodLineX.toFixed(1)}" y1="${(padT - 4).toFixed(1)}" x2="${prodLineX.toFixed(1)}" y2="${baseY.toFixed(1)}">
      <stop offset="0%" stop-color="${theme.prodLine}" stop-opacity="0" />
      <stop offset="6%" stop-color="${theme.prodLine}" stop-opacity="0.68" />
      <stop offset="94%" stop-color="${theme.prodLine}" stop-opacity="0.68" />
      <stop offset="100%" stop-color="${theme.prodLine}" stop-opacity="0" />
    </linearGradient>
    <clipPath id="${idPrefix}clip-plot">
      <rect x="${padL}" y="${(padT - 10).toFixed(1)}" width="${plotW}" height="${(plotH + 10).toFixed(1)}" />
    </clipPath>
    <radialGradient id="${idPrefix}ecdlp-spill" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="#F59E32" stop-opacity="0.86" />
      <stop offset="44%" stop-color="#C86618" stop-opacity="0.34" />
      <stop offset="100%" stop-color="#171412" stop-opacity="0" />
    </radialGradient>
    <radialGradient id="${idPrefix}ecdlp-glass" cx="46%" cy="38%" r="58%">
      <stop offset="0%" stop-color="#FFFDF4" />
      <stop offset="28%" stop-color="#FFE18F" />
      <stop offset="62%" stop-color="#E48822" />
      <stop offset="88%" stop-color="#8A3E0E" />
      <stop offset="100%" stop-color="#451C06" />
    </radialGradient>
    <radialGradient id="${idPrefix}ecdlp-glass-warm" cx="46%" cy="38%" r="58%">
      <stop offset="0%" stop-color="#FFF4D4" />
      <stop offset="28%" stop-color="#F7C96B" />
      <stop offset="62%" stop-color="#D27418" />
      <stop offset="88%" stop-color="#76320A" />
      <stop offset="100%" stop-color="#3A1705" />
    </radialGradient>
    <radialGradient id="${idPrefix}ecdlp-core" cx="50%" cy="46%" r="50%">
      <stop offset="0%" stop-color="#FFFFFF" stop-opacity="1" />
      <stop offset="46%" stop-color="#FFF0B8" stop-opacity="0.92" />
      <stop offset="100%" stop-color="#EC962A" stop-opacity="0" />
    </radialGradient>
  </defs>

  <rect x="0" y="0" width="${W}" height="${H}" fill="url(#${idPrefix}bg-grad)" />
  ${mastheadSvg}

  <line x1="${padL}" y1="${padT}" x2="${padL}" y2="${baseY}" stroke="${theme.rule}" stroke-opacity="${theme.spineOp}" stroke-width="1" />

  ${yTicks
    .map((t) => {
      const y = yOfLog(t.log, t.seg);
      return `<g>
      <line x1="${padL}" y1="${y.toFixed(1)}" x2="${xEnd}" y2="${y.toFixed(1)}" stroke="${theme.rule}" stroke-opacity="${t.strong ? theme.gridStrongOp : t.minor ? theme.gridMinorOp : theme.gridNormOp}" stroke-width="1" />
      ${
        t.minor
          ? `<line x1="${(padL - 4.5 * s).toFixed(1)}" y1="${y.toFixed(1)}" x2="${padL}" y2="${y.toFixed(1)}" stroke="${theme.rule}" stroke-opacity="0.24" stroke-width="1" />`
          : `<text x="${(padL - 11 * s).toFixed(1)}" y="${(y + cfg.axisFontSize * 0.34).toFixed(1)}" text-anchor="end" fill="${t.seg === "A" ? theme.inkMuted : theme.inkFaint}" font-size="${cfg.axisFontSize}" font-family="Archivo, sans-serif">${t.label}</text>`
      }
    </g>`;
    })
    .join("")}

  ${xTicks
    .map((t) => {
      const x = t.x;
      return `<g>
      <line x1="${x.toFixed(1)}" y1="${padT}" x2="${x.toFixed(1)}" y2="${baseY}" stroke="${theme.rule}" stroke-opacity="${t.isSolved ? theme.gridXSolvedOp : theme.gridXUnbrokenOp}" stroke-width="1" />
      <line x1="${x.toFixed(1)}" y1="${baseY}" x2="${x.toFixed(1)}" y2="${(baseY + 5 * s).toFixed(1)}" stroke="${theme.rule}" stroke-opacity="0.26" stroke-width="1" />
      <text x="${x.toFixed(1)}" y="${(baseY + cfg.axisFontSize * 1.65).toFixed(1)}" text-anchor="middle" fill="${t.isSolved ? theme.inkBody : theme.inkFaint}" font-size="${(cfg.axisFontSize * 0.96).toFixed(1)}" font-weight="${t.isSolved ? 600 : 400}" font-family="Archivo, sans-serif">${t.bits}</text>
    </g>`;
    })
    .join("")}

  <g clip-path="url(#${idPrefix}clip-plot)">
    <path d="${dangerPolyPath}" fill="url(#${idPrefix}danger-wash)" />
    <path d="${dangerPolyPath}" fill="url(#${idPrefix}danger-hatch)" />
    <path d="${dangerTopEdgePath}" fill="none" stroke="${theme.danger}" stroke-opacity="${theme.dangerEdgeOp}" stroke-dasharray="${(5 * s).toFixed(1)} ${(3.5 * s).toFixed(1)}" stroke-width="${(1.35 * s).toFixed(2)}" />
    <path d="${dangerBreak1.maskPoly}" fill="${theme.paper}" />
    <path d="${dangerBreak1.leftPath}" fill="none" stroke="${theme.danger}" stroke-opacity="${theme.dangerSquiggleOp}" stroke-width="${(1.1 * s).toFixed(2)}" />
    <path d="${dangerBreak1.rightPath}" fill="none" stroke="${theme.danger}" stroke-opacity="${theme.dangerSquiggleOp}" stroke-width="${(1.1 * s).toFixed(2)}" />
    ${
      dangerBreak2
        ? `<path d="${dangerBreak2.maskPoly}" fill="${theme.paper}" />
    <path d="${dangerBreak2.leftPath}" fill="none" stroke="${theme.danger}" stroke-opacity="${theme.dangerSquiggleOp}" stroke-width="${(1.1 * s).toFixed(2)}" />
    <path d="${dangerBreak2.rightPath}" fill="none" stroke="${theme.danger}" stroke-opacity="${theme.dangerSquiggleOp}" stroke-width="${(1.1 * s).toFixed(2)}" />`
        : ""
    }
  </g>

  ${watermarkLines
    .map(
      (wl, i) =>
        `<text x="${watermarkX.toFixed(1)}" y="${(watermarkTopY + i * watermarkLineH).toFixed(1)}" text-anchor="middle" fill="${theme.dangerText}" fill-opacity="0.90" stroke="${theme.paper}" stroke-width="${(4.6 * s).toFixed(1)}" stroke-linejoin="round" paint-order="stroke" font-size="${cfg.watermarkSize}" font-weight="500" font-style="italic" font-family="Newsreader, Georgia, serif">${escapeXml(wl)}</text>`
    )
    .join("\n  ")}

  <g clip-path="url(#${idPrefix}clip-plot)">
    <path d="${conePath}" fill="${theme.oxblood}" fill-opacity="${theme.coneFillOp}" />
    <path d="${coneUpperPath}" fill="none" stroke="${theme.oxblood}" stroke-opacity="${theme.coneEdgeOp}" stroke-width="${(1.05 * s).toFixed(2)}" />
    <path d="${coneLowerPath}" fill="none" stroke="${theme.oxblood}" stroke-opacity="${theme.coneEdgeOp}" stroke-width="${(1.05 * s).toFixed(2)}" />
    <path d="${refPath}" fill="none" stroke="${theme.oxblood}" stroke-opacity="${theme.coneRefOp}" stroke-dasharray="${(4.5 * s).toFixed(1)} ${(3.5 * s).toFixed(1)}" stroke-width="${(1.35 * s).toFixed(2)}" />
    ${corridorSquiggle(break1X, break1Y, slope, coneHalfY(break1X), theme, s)}
    ${break2X !== null && break2Y !== null ? corridorSquiggle(break2X, break2Y, slope, coneHalfY(break2X), theme, s) : ""}
  </g>

  <text x="${bandLblX.toFixed(1)}" y="${bandLblY.toFixed(1)}" text-anchor="${bandLblAnchor}" fill="${theme.oxblood}" font-size="${cfg.bandTitleSize}" font-style="italic" font-family="Newsreader, Georgia, serif">${escapeXml(bandTitle)}</text>
  <text x="${bandLblX.toFixed(1)}" y="${(bandLblY + Math.round(14.5 * s)).toFixed(1)}" text-anchor="${bandLblAnchor}" fill="${theme.oxblood}" fill-opacity="0.76" font-size="${cfg.bandSubSize}" font-family="Archivo, sans-serif">${escapeXml(bandSub)}</text>

  <line x1="${prodLineX.toFixed(1)}" y1="${(padT - 4).toFixed(1)}" x2="${prodLineX.toFixed(1)}" y2="${baseY.toFixed(1)}" stroke="url(#${idPrefix}prod-wire)" stroke-width="${(1.6 * s).toFixed(2)}" stroke-dasharray="${(4 * s).toFixed(1)} ${(3 * s).toFixed(1)}" />
  <text x="${prodLabelX.toFixed(1)}" y="${prodLabelY.toFixed(1)}" text-anchor="${prodLabelAnchor}" fill="${theme.prodLine}" font-size="${cfg.prodTitleSize}" font-style="italic" font-weight="500" font-family="Newsreader, Georgia, serif">Production use line</text>
  <text x="${prodLabelX.toFixed(1)}" y="${(prodLabelY + Math.round(15 * s)).toFixed(1)}" text-anchor="${prodLabelAnchor}" fill="${theme.prodLine}" fill-opacity="0.78" font-size="${cfg.prodSubSize}" font-family="Archivo, sans-serif">${escapeXml(prodSub)}</text>

  <g clip-path="url(#${idPrefix}clip-plot)">
    <path d="${hypSegAPath}" fill="none" stroke="${theme.danger}" stroke-opacity="0.62" stroke-dasharray="${(2.6 * s).toFixed(1)} ${(4 * s).toFixed(1)}" stroke-width="${(1.55 * s).toFixed(2)}" />
    <path d="${hypSegBPath}" fill="none" stroke="${theme.danger}" stroke-opacity="0.58" stroke-dasharray="${(2.6 * s).toFixed(1)} ${(4 * s).toFixed(1)}" stroke-width="${(1.55 * s).toFixed(2)}" />
  </g>
  <polygon points="${pHyp1[0].toFixed(1)},${(pHyp1[1] - diamondR1).toFixed(1)} ${(pHyp1[0] + diamondR1).toFixed(1)},${pHyp1[1].toFixed(1)} ${pHyp1[0].toFixed(1)},${(pHyp1[1] + diamondR1).toFixed(1)} ${(pHyp1[0] - diamondR1).toFixed(1)},${pHyp1[1].toFixed(1)}" fill="${theme.paper}" stroke="${theme.danger}" stroke-width="${(1.75 * s).toFixed(2)}" />
  <polygon points="${pHyp2[0].toFixed(1)},${(pHyp2[1] - diamondR2).toFixed(1)} ${(pHyp2[0] + diamondR2).toFixed(1)},${pHyp2[1].toFixed(1)} ${pHyp2[0].toFixed(1)},${(pHyp2[1] + diamondR2).toFixed(1)} ${(pHyp2[0] - diamondR2).toFixed(1)},${pHyp2[1].toFixed(1)}" fill="${theme.paper}" stroke="${theme.danger}" stroke-width="${(1.6 * s).toFixed(2)}" stroke-opacity="0.88" />
  <text x="${hypLblX.toFixed(1)}" y="${hypLblY.toFixed(1)}" text-anchor="start" fill="${theme.dangerText}" stroke="${theme.paper}" stroke-width="${(4.2 * s).toFixed(1)}" stroke-linejoin="round" paint-order="stroke" font-size="${hypLblFont1}" font-style="italic" font-family="Newsreader, Georgia, serif">${escapeXml(hypLbl1)}</text>
  <text x="${hypLblX.toFixed(1)}" y="${(hypLblY + Math.round(13 * s)).toFixed(1)}" text-anchor="start" fill="${theme.dangerText}" fill-opacity="0.84" stroke="${theme.paper}" stroke-width="${(3.8 * s).toFixed(1)}" stroke-linejoin="round" paint-order="stroke" font-size="${hypLblFont2}" font-family="Archivo, sans-serif">${escapeXml(hypLbl2)}</text>

  ${
    inPlotCallout
      ? `<g>
      <line x1="${inPlotCallout.pointerX}" y1="${inPlotCallout.y + inPlotCallout.h}" x2="${inPlotCallout.pointerX}" y2="${inPlotCallout.pointerTargetY.toFixed(1)}" stroke="${theme.danger}" stroke-opacity="0.68" stroke-width="${(1.25 * s).toFixed(2)}" />
      <circle cx="${inPlotCallout.pointerX}" cy="${inPlotCallout.pointerTargetY.toFixed(1)}" r="${(3.2 * s).toFixed(1)}" fill="${theme.danger}" />
      <line x1="${inPlotCallout.x}" y1="${inPlotCallout.y}" x2="${inPlotCallout.x}" y2="${inPlotCallout.y + inPlotCallout.h}" stroke="${theme.danger}" stroke-width="${(2.4 * s).toFixed(2)}" />
      <text x="${(inPlotCallout.x + 12 * s).toFixed(1)}" y="${(inPlotCallout.y + inPlotCallout.titleSize * 0.95).toFixed(1)}" fill="${theme.dangerText}" font-size="${inPlotCallout.titleSize}" font-weight="600" font-style="italic" font-family="Newsreader, Georgia, serif">${escapeXml(calloutTitle)}</text>
      ${inPlotCallout.bodyLines
        .map(
          (line, idx) =>
            `<text x="${(inPlotCallout.x + 12 * s).toFixed(1)}" y="${(inPlotCallout.y + inPlotCallout.titleSize * 1.2 + (idx + 1) * cfg.calloutBodySize * 1.42).toFixed(1)}" fill="${theme.inkBody}" font-size="${cfg.calloutBodySize}" font-family="Archivo, sans-serif">${escapeXml(line)}</text>`
        )
        .join("")}
      <text x="${(inPlotCallout.x + 12 * s).toFixed(1)}" y="${(inPlotCallout.y + inPlotCallout.h - 4 * s).toFixed(1)}" fill="${theme.inkFaint}" font-size="${inPlotCallout.noteSize}" font-style="italic" font-family="Newsreader, Georgia, serif">${escapeXml(inPlotCallout.noteText)}</text>
    </g>`
      : ""
  }

  ${placedLabels
    .filter((pl) => pl.leader)
    .map(
      (pl) =>
        `<line x1="${pl.leader!.x1.toFixed(1)}" y1="${pl.leader!.y1.toFixed(1)}" x2="${pl.leader!.x2.toFixed(1)}" y2="${pl.leader!.y2.toFixed(1)}" stroke="${theme.inkMuted}" stroke-opacity="0.42" stroke-width="${(0.95 * s).toFixed(2)}" />`
    )
    .join("")}

  ${observedPath ? `<path d="${observedPath}" fill="none" stroke="${theme.rule}" stroke-opacity="${theme.observedPathOp}" stroke-width="${(1.45 * s).toFixed(2)}" />` : ""}

  ${solvedItems
    .flatMap((p) => {
      const bestY = yOfSec(p.sec);
      return spreadLightBubbles(bestY, p.others, yOfSec, 3.6 * s).map(
        ({ y, rankIdx }) =>
          `<circle cx="${xOf(p.bits).toFixed(1)}" cy="${y.toFixed(1)}" r="${Math.max(2.4, cfg.dotR * 0.74 - rankIdx * 0.25 * s).toFixed(1)}" fill="${p.accent}" fill-opacity="0.24" stroke="${p.accent}" stroke-opacity="0.48" stroke-width="${(0.9 * s).toFixed(2)}" />`
      );
    })
    .join("")}

  ${unbrokenItems
    .map((u) => {
      const cx = xOf(u.bits);
      const cy = yRef(cx);
      return `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${cfg.hollowR}" fill="${theme.paper}" stroke="${u.accent}" stroke-width="${(1.85 * s).toFixed(2)}" />`;
    })
    .join("")}

  ${solvedItems
    .map((p) => {
      const cx = xOf(p.bits);
      const cy = yOfSec(p.sec);
      const r = p.id === frontierId ? cfg.dotR * 1.18 : cfg.dotR;
      return `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${r.toFixed(1)}" fill="${p.accent}" stroke="${theme.paper}" stroke-width="${(1.75 * s).toFixed(2)}" />`;
    })
    .join("")}

  ${unbrokenItems
    .map((u) => {
      const pl = placedById.get(u.id);
      if (!pl) return "";
      const fill = u.seg === "A" ? theme.inkBody : theme.inkDeepLabel;
      const weight = u.seg === "A" ? 500 : 600;
      return `<text x="${pl.x.toFixed(1)}" y="${pl.y.toFixed(1)}" text-anchor="${pl.textAnchor}" fill="${fill}" stroke="${theme.paper}" stroke-width="${(3.6 * s).toFixed(1)}" stroke-linejoin="round" paint-order="stroke" font-size="${cfg.unbrokenFontSize}" font-weight="${weight}" font-family="Archivo, sans-serif">${escapeXml(u.displayLabel)}</text>`;
    })
    .join("")}

  ${solvedItems
    .map((p) => {
      const pl = placedById.get(p.id);
      if (!pl) return "";
      const isFrontier = p.id === frontierId;
      return `<text x="${pl.x.toFixed(1)}" y="${pl.y.toFixed(1)}" text-anchor="${pl.textAnchor}" fill="${isFrontier ? p.accent : theme.ink}" stroke="${theme.paper}" stroke-width="${(3.8 * s).toFixed(1)}" stroke-linejoin="round" paint-order="stroke" font-size="${cfg.labelFontSize}" font-weight="${isFrontier ? 700 : 600}" font-family="Archivo, sans-serif">${escapeXml(p.displayLabel)}</text>`;
    })
    .join("")}

  <line x1="${padL}" y1="${baseY}" x2="${xEnd}" y2="${baseY}" stroke="${theme.rule}" stroke-opacity="${theme.baselineOp}" stroke-width="${(1.15 * s).toFixed(2)}" />
  ${smallAxisSquiggleX(break1X, baseY, theme, s)}
  ${break2X !== null ? smallAxisSquiggleX(break2X, baseY, theme, s) : ""}
  ${smallAxisSquiggleY(padL, break1Y, theme, s)}
  ${break2Y !== null ? smallAxisSquiggleY(padL, break2Y, theme, s) : ""}

  <text x="${(padL + plotW / 2).toFixed(1)}" y="${(chartBotY - Math.round(8 * k)).toFixed(1)}" text-anchor="middle" fill="${theme.inkMuted}" font-size="${cfg.axisTitleSize}" font-family="Archivo, sans-serif">${escapeXml(axisTitle)}</text>

  ${belowCalloutSvg}
  ${footerSvg}
</svg>`;
}
