import {
  getActiveCurves,
  getCurveMeta,
  isBelowProductionLine,
  type CurveId,
} from "./curves";
import type { SolverCurveBest } from "./db/reads";
import {
  CURVE_VISUALS,
  escapeXml,
  formatReadableUtcDate,
  PROOF_OG_HEIGHT,
  PROOF_OG_WIDTH,
  renderCurveGlyphShapes,
  renderLiveWordmarkBulbs,
  renderSvgToOgPng,
  SIGN_H,
  SIGN_W,
  SIGN_X,
  SIGN_Y,
} from "./proofOgImage";

export const SOLVER_OG_WIDTH = PROOF_OG_WIDTH;
export const SOLVER_OG_HEIGHT = PROOF_OG_HEIGHT;
/** Bump this when the solver OG card visual template changes so crawlers refresh caches. */
export const SOLVER_OG_TEMPLATE_VERSION = "1";

export interface SolverOgCardInput {
  handle: string;
  totalSolves: number;
  dailyWins: number;
  curvesBrokenCount: number;
  firstSeenUtcDate: string;
  lastSeenUtcDate: string;
  curveBests: SolverCurveBest[];
  publicOrigin?: string;
  totalCurves?: number;
}

function formatCompactDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return "0ms";
  if (ms < 1000) return `${Math.round(ms)}ms`;
  const totalSec = Math.floor(ms / 1000);
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (h > 0) return `${h}h ${String(m).padStart(2, "0")}m`;
  if (m > 0) return `${m}m ${String(s).padStart(2, "0")}s`;
  return `${(ms / 1000).toFixed(2)}s`;
}

function formatDateSpan(firstUtc: string, lastUtc: string): string {
  if (firstUtc === lastUtc) return `${formatReadableUtcDate(firstUtc)} UTC`;
  const m1 = firstUtc.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const m2 = lastUtc.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m1 && m2 && m1[1] === m2[1]) {
    const startShort = formatReadableUtcDate(firstUtc).replace(/, \d{4}$/, "");
    return `${startShort} \u2013 ${formatReadableUtcDate(lastUtc)}`;
  }
  return `${formatReadableUtcDate(firstUtc)} \u2013 ${formatReadableUtcDate(lastUtc)}`;
}

/**
 * Computes a short, deterministic fingerprint over a solver's visible OG state so
 * ETags update whenever new solves, records, or personal bests land.
 */
export function computeSolverOgFingerprint(input: SolverOgCardInput): string {
  const topSig = input.curveBests
    .slice(0, 6)
    .map(
      (b) =>
        `${b.curveId}:${b.fastestProofId}:${b.fastestSolveMs}:${b.solveCount}:${b.holdsAllTimeRecord ? 1 : 0}:${b.isFirstEver ? 1 : 0}`
    )
    .join("|");
  const totalCurves = input.totalCurves ?? getActiveCurves().length;
  const raw = `${input.handle}|${input.totalSolves}|${input.dailyWins}|${input.curvesBrokenCount}|${totalCurves}|${input.lastSeenUtcDate}|${topSig}`;
  // Fast deterministic 32-bit FNV-1a hex digest for compact ETag suffix
  let hash = 0x811c9dc5;
  for (let i = 0; i < raw.length; i++) {
    hash ^= raw.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

/**
 * Generates a bespoke 1200x630 archival-editorial SVG dossier card for any solver's
 * verified history page (`/solver/:handle`).
 */
export function buildSolverOgSvg(input: SolverOgCardInput): string {
  const hardest: SolverCurveBest | null = input.curveBests[0] ?? null;
  const hardestCurveId: CurveId = hardest?.curveId ?? "ecdlp-36";
  const hardestMeta = getCurveMeta(hardestCurveId);
  const hardestVisual = CURVE_VISUALS[hardestCurveId];
  const hardestWorkPrefix = hardestMeta.expectedRhoOps.startsWith("~") ? "~" : "";
  const hardestWorkUnit = hardestMeta.expectedRhoOps.split(" ").slice(1).join(" ") || "ops";
  const hasCanaryBreach = input.curveBests.some((b) => isBelowProductionLine(b.curveId));

  const accent = hasCanaryBreach ? "#961524" : hardestVisual.accentHex;
  const totalCurves = input.totalCurves ?? getActiveCurves().length;

  let primeCount = 0;
  let pairingCount = 0;
  let recordCount = 0;
  let firstEverCount = 0;
  let fastestOverallMs = Infinity;
  for (const b of input.curveBests) {
    const m = getCurveMeta(b.curveId);
    if (m.track === "pairing") pairingCount++;
    else primeCount++;
    if (b.holdsAllTimeRecord) recordCount++;
    if (b.isFirstEver) firstEverCount++;
    if (b.fastestSolveMs < fastestOverallMs) fastestOverallMs = b.fastestSolveMs;
  }

  const trackBreakdown =
    primeCount > 0 && pairingCount > 0
      ? `${primeCount} prime \u00B7 ${pairingCount} pairing`
      : primeCount > 0
        ? `${primeCount} prime ${primeCount === 1 ? "curve" : "curves"}`
        : `${pairingCount} pairing ${pairingCount === 1 ? "curve" : "curves"}`;

  // Dynamic handle typography so 1..15+ char handles never collide with the right slip
  const handleLen = input.handle.length;
  const handleFontSize = handleLen <= 10 ? 60 : handleLen <= 13 ? 52 : 44;

  const cleanOrigin = (input.publicOrigin || "https://ecdlp.live")
    .replace(/^https?:\/\//i, "")
    .replace(/\/+$/, "");
  const canonicalDisplay = `${cleanOrigin}/solver/${input.handle}`;

  const sinceDate = formatReadableUtcDate(input.firstSeenUtcDate);
  const dateSpan = formatDateSpan(input.firstSeenUtcDate, input.lastSeenUtcDate);

  const glyphEyebrow = renderCurveGlyphShapes(hardestVisual.family, accent, 1.05);
  const glyphWatermark = renderCurveGlyphShapes(hardestVisual.family, accent, 0.42);
  const footerCurveFlourish = renderCurveGlyphShapes("weierstrass_a3", "#6D2222", 1.05);

  // Column 3 adapts gracefully to each solver's achievements
  let col3Label: string;
  let col3Value: string;
  let col3Sub: string;
  if (input.dailyWins > 0) {
    col3Label = "Daily wins";
    col3Value = String(input.dailyWins);
    if (recordCount > 0 && firstEverCount > 0) {
      col3Sub = `${recordCount} ${recordCount === 1 ? "record" : "records"} \u00B7 ${firstEverCount} first-ever`;
    } else if (recordCount > 0) {
      col3Sub = `${recordCount} all-time ${recordCount === 1 ? "record" : "records"}`;
    } else if (firstEverCount > 0) {
      col3Sub = `${firstEverCount} first-ever ${firstEverCount === 1 ? "break" : "breaks"}`;
    } else {
      col3Sub = Number.isFinite(fastestOverallMs)
        ? `Fastest: ${formatCompactDuration(fastestOverallMs)}`
        : "First-solve finishes";
    }
  } else if (recordCount > 0) {
    col3Label = recordCount === 1 ? "All-time record" : "All-time records";
    col3Value = String(recordCount);
    col3Sub = Number.isFinite(fastestOverallMs)
      ? `Fastest: ${formatCompactDuration(fastestOverallMs)}`
      : "Fastest on curve";
  } else if (firstEverCount > 0) {
    col3Label = "First-ever breaks";
    col3Value = String(firstEverCount);
    col3Sub = Number.isFinite(fastestOverallMs)
      ? `Fastest: ${formatCompactDuration(fastestOverallMs)}`
      : "Opening curve break";
  } else {
    col3Label = "Fastest solve";
    col3Value = Number.isFinite(fastestOverallMs)
      ? formatCompactDuration(fastestOverallMs)
      : "-";
    col3Sub = "elapsed since 00:00 UTC";
  }

  const col3ValueSize = col3Value.length <= 4 ? 42 : col3Value.length <= 7 ? 32 : 26;

  // Editorial subtitle under handle
  const breaksWord = input.totalSolves === 1 ? "verified break" : "verified breaks";
  const curvesWord = input.curvesBrokenCount === 1 ? "curve" : "curves";
  const subtitleTail =
    recordCount > 0
      ? `${recordCount} all-time ${recordCount === 1 ? "record" : "records"}`
      : input.dailyWins > 0
        ? `${input.dailyWins} daily ${input.dailyWins === 1 ? "win" : "wins"}`
        : `${hardestMeta.bits}-bit peak`;

  // Right booktabs vellum slip: up to 5 hardest personal bests
  const shownBests = input.curveBests.slice(0, 5);
  const extraBests = input.curveBests.slice(5);
  const spaciousRows = shownBests.length <= 3;
  const rowStep = spaciousRows ? 68 : 50;
  const rowsStartY = 194;

  const bestRowsSvg = shownBests
    .map((item, idx) => {
      const m = getCurveMeta(item.curveId);
      const vis = CURVE_VISUALS[item.curveId];
      const rowTop = rowsStartY + idx * rowStep;
      const baselineY = spaciousRows ? rowTop + 26 : rowTop + 29;
      const glyphY = spaciousRows ? rowTop + 11 : rowTop + 14;
      const glyphSvg = renderCurveGlyphShapes(vis.family, vis.accentHex, 1.08);
      const timeStr = formatCompactDuration(item.fastestSolveMs);

      const badgeTspan = item.holdsAllTimeRecord
        ? `<tspan dx="8" font-family="Archivo" font-weight="600" font-size="12" fill="#6D2222">Record</tspan>`
        : item.isFirstEver
          ? `<tspan dx="8" font-family="Archivo" font-weight="600" font-size="12" fill="#8A5A00">1st</tspan>`
          : "";
      const countTspan = `<tspan dx="8" font-family="Archivo" font-weight="400" font-size="12.5" fill="#756660">${item.solveCount}\u00D7</tspan>`;

      const subLine = spaciousRows
        ? `<text x="758" y="${rowTop + 47}" font-family="IBM Plex Mono Medium, IBM Plex Mono" font-weight="500" font-size="12" fill="#756660">Proof #${item.fastestProofId} \u00B7 ${escapeXml(formatReadableUtcDate(item.fastestUtcDate))} UTC</text>`
        : "";

      const divider =
        idx < shownBests.length - 1 || extraBests.length > 0
          ? `<line x1="732" y1="${rowTop + rowStep - 1}" x2="1110" y2="${rowTop + rowStep - 1}" stroke="#1B1414" stroke-opacity="0.08" stroke-width="1"/>`
          : "";

      return (
        `<g transform="translate(732, ${glyphY}) scale(1.12)">${glyphSvg}</g>` +
        `<text x="758" y="${baselineY}" font-family="Archivo" font-weight="600" font-size="15.5" fill="#1B1414">${escapeXml(m.displayName)}${badgeTspan}${countTspan}</text>` +
        `<text x="1110" y="${baselineY}" text-anchor="end" font-family="IBM Plex Mono Medium, IBM Plex Mono" font-weight="500" font-size="14" fill="#1B1414">${escapeXml(timeStr)}</text>` +
        subLine +
        divider
      );
    })
    .join("");

  let slipFooterSvg = "";
  if (extraBests.length > 0) {
    const names = extraBests.map((b) => getCurveMeta(b.curveId).displayName).join(", ");
    const fullNote = `+ ${extraBests.length} more: ${names}`;
    const displayNote =
      fullNote.length <= 44
        ? fullNote
        : `+ ${extraBests.length} more ${extraBests.length === 1 ? "curve" : "curves"} broken`;
    slipFooterSvg = `<text x="732" y="471" font-family="Archivo" font-weight="400" font-size="12.5" fill="#6E5F5A">${escapeXml(displayNote)}</text>`;
  } else {
    slipFooterSvg = `<text x="732" y="471" font-family="Archivo" font-weight="400" font-size="12.5" fill="#6E5F5A">Every row links to its signed proof &amp; audit bundle</text>`;
  }

  const breachBadgeSvg = hasCanaryBreach
    ? `<rect x="330" y="47" width="256" height="30" rx="2" fill="#961524"/>` +
      `<text x="458" y="67" text-anchor="middle" font-family="Archivo" font-weight="600" font-size="12.5" letter-spacing="1.2" fill="#FAF7F1">PRODUCTION CANARY BREACHED</text>`
    : "";

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${SOLVER_OG_WIDTH}" height="${SOLVER_OG_HEIGHT}" viewBox="0 0 ${SOLVER_OG_WIDTH} ${SOLVER_OG_HEIGHT}">
  <defs>
    <linearGradient id="og-band-wash" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="${accent}" stop-opacity="${hasCanaryBreach ? "0.11" : "0.065"}"/>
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

  <!-- Archival cotton-rag paper surface + top mineral pigment wash -->
  <rect x="0" y="0" width="${SOLVER_OG_WIDTH}" height="${SOLVER_OG_HEIGHT}" fill="#F4EFE6"/>
  <rect x="0" y="8" width="${SOLVER_OG_WIDTH}" height="210" fill="url(#og-band-wash)"/>
  <rect x="0" y="0" width="${SOLVER_OG_WIDTH}" height="8" fill="${accent}"/>

  <!-- Architectural E(R) silhouette of solver's hardest broken curve -->
  <g transform="translate(510, 120) scale(10.8)" opacity="0.062">
    ${glyphWatermark}
  </g>

  <!-- Top header bar: unified Archivo ECDLP + 36-bulb incandescent LIVE sign -->
  <g transform="translate(64, 38) scale(0.205)">
    <text x="6" y="179" font-family="Archivo" font-size="184" font-weight="600" letter-spacing="1" fill="#1B1414">E<tspan dx="1">C</tspan><tspan dx="2">D</tspan><tspan dx="1">L</tspan><tspan dx="-3">P</tspan></text>
    <rect x="${SIGN_X}" y="${SIGN_Y}" width="${SIGN_W}" height="${SIGN_H}" rx="4" fill="#171412"/>
    ${renderLiveWordmarkBulbs()}
  </g>
  ${breachBadgeSvg}

  <text x="1136" y="70" text-anchor="end" font-family="Archivo" font-weight="400" font-size="17" fill="#574A45">Solver ledger &#183; since ${escapeXml(sinceDate)} UTC</text>
  <line x1="64" y1="102" x2="1136" y2="102" stroke="#1B1414" stroke-opacity="0.13" stroke-width="1"/>

  <!-- Left Editorial Solver Masthead -->
  <g transform="translate(64, 140) scale(1.62)">
    ${glyphEyebrow}
  </g>
  <text x="102" y="160" font-family="Archivo" font-weight="400" font-size="18" fill="#6E5F5A">Hardest break<tspan dx="10" fill="#84736D">&#183;</tspan><tspan dx="10" fill="#1B1414" font-weight="600" font-size="20">${escapeXml(hardestMeta.displayName)}</tspan><tspan dx="10" fill="#84736D">&#183;</tspan><tspan dx="10" fill="${accent}" font-weight="600" font-size="18">${escapeXml(hardestVisual.bandLabel)}</tspan><tspan dx="10" fill="#84736D">&#183;</tspan><tspan dx="10" fill="#524541" font-weight="600" font-size="18">${hardestWorkPrefix}2</tspan><tspan dy="-6" fill="#524541" font-weight="600" font-size="12.5">${hardestMeta.effectiveSecurityBits}</tspan><tspan dy="6" dx="4" fill="#524541" font-weight="400" font-size="17">${escapeXml(hardestWorkUnit)}</tspan></text>

  <!-- Solver Handle in Newsreader Editorial Display -->
  <text x="64" y="236" font-family="Newsreader" font-weight="500" font-size="${handleFontSize}" letter-spacing="-1.2" fill="#1B1414">${escapeXml(input.handle)}</text>

  <!-- Editorial Subtitle -->
  <text x="64" y="284" font-family="Newsreader" font-style="italic" font-weight="400" font-size="30" fill="${hasCanaryBreach ? "#961524" : "#6D2222"}">${input.totalSolves} ${breaksWord}<tspan dx="8" font-style="normal" font-weight="500" fill="#1B1414">across ${input.curvesBrokenCount} ${curvesWord}</tspan><tspan dx="10" font-family="Archivo" font-style="normal" font-weight="400" font-size="17" fill="#84736D">&#183;</tspan><tspan dx="10" font-family="Archivo" font-style="normal" font-weight="400" font-size="17" fill="#6E5F5A">${escapeXml(subtitleTail)}</tspan></text>

  <!-- 3-Column Booktabs Summary Plate -->
  <rect x="64" y="324" width="608" height="166" rx="2" fill="#FAF7F1" stroke="#1B1414" stroke-opacity="0.12" stroke-width="1"/>
  <rect x="64" y="324" width="5" height="166" fill="${accent}"/>

  <!-- Column 1: Verified Proofs -->
  <text x="92" y="356" font-family="Archivo" font-weight="400" font-size="13.5" fill="#6E5F5A">Verified proofs</text>
  <text x="92" y="405" font-family="Archivo" font-weight="600" font-size="42" letter-spacing="-1" fill="#1B1414">${input.totalSolves}</text>
  <text x="92" y="429" font-family="Archivo" font-weight="400" font-size="12.5" fill="#756660">${escapeXml(dateSpan)}</text>

  <line x1="266" y1="344" x2="266" y2="432" stroke="#1B1414" stroke-opacity="0.1" stroke-width="1"/>

  <!-- Column 2: Curves Broken -->
  <text x="288" y="356" font-family="Archivo" font-weight="400" font-size="13.5" fill="#6E5F5A">Curves broken</text>
  <text x="288" y="405" font-family="Archivo" font-weight="600" font-size="42" letter-spacing="-1" fill="#1B1414">${input.curvesBrokenCount}<tspan dx="5" font-weight="400" font-size="21" fill="#84736D">/ ${totalCurves}</tspan></text>
  <text x="288" y="429" font-family="Archivo" font-weight="400" font-size="12.5" fill="#756660">${escapeXml(trackBreakdown)}</text>

  <line x1="466" y1="344" x2="466" y2="432" stroke="#1B1414" stroke-opacity="0.1" stroke-width="1"/>

  <!-- Column 3: Daily Wins / Records / Fastest -->
  <text x="488" y="356" font-family="Archivo" font-weight="400" font-size="13.5" fill="#6E5F5A">${escapeXml(col3Label)}</text>
  <text x="488" y="405" font-family="Archivo" font-weight="600" font-size="${col3ValueSize}" letter-spacing="-1" fill="#1B1414">${escapeXml(col3Value)}</text>
  <text x="488" y="429" font-family="Archivo" font-weight="400" font-size="12.5" fill="#756660">${escapeXml(col3Sub)}</text>

  <!-- Verification strip at bottom of metric plate -->
  <line x1="92" y1="447" x2="648" y2="447" stroke="#1B1414" stroke-opacity="0.09" stroke-width="1"/>
  <g transform="translate(92, 460)">
    <path d="M 1 7 L 5 11 L 13 2" fill="none" stroke="#27543E" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
    <text x="20" y="11" font-family="Archivo" font-weight="400" font-size="14" fill="#27543E">Signed proofs, drand anchors &amp; in-browser verification</text>
  </g>

  <!-- Right Personal Bests Slip (Booktabs Vellum Plate) -->
  <rect x="704" y="138" width="432" height="352" rx="2" fill="#FAF7F1" stroke="#1B1414" stroke-opacity="0.14" stroke-width="1"/>
  <rect x="704" y="138" width="432" height="3" fill="#1B1414"/>

  <text x="732" y="172" font-family="Archivo" font-weight="600" font-size="12.5" letter-spacing="1.4" fill="#6D2222">PERSONAL BESTS</text>
  <text x="1110" y="172" text-anchor="end" font-family="Archivo" font-weight="400" font-size="13" fill="#756660">Fastest</text>
  <line x1="732" y1="186" x2="1110" y2="186" stroke="#1B1414" stroke-opacity="0.15" stroke-width="1"/>

  ${bestRowsSvg}
  ${slipFooterSvg}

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

/**
 * Rasterizes the 1200x630 solver history SVG into a crisp PNG using @resvg/resvg-wasm.
 */
export async function renderSolverOgPng(
  input: SolverOgCardInput,
  fontBuffers: Uint8Array[]
): Promise<Uint8Array> {
  return renderSvgToOgPng(buildSolverOgSvg(input), fontBuffers);
}
