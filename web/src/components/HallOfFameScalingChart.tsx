import { useEffect, useMemo, useState } from "react";
import { Download } from "lucide-react";
import { DangerZoneExportStudio } from "@/components/DangerZoneExportStudio";
import { isStagingEnvironment } from "@/components/StagingBanner";
import { formatCompactDurationMs, formatDurationMs } from "@/lib/format";
import { CURVE_PRESENTATION } from "@/lib/humanCopy";
import {
  computeTextBox,
  estimateLabelWidth,
  placeChartLabels,
  selectNonOverlappingTicks,
  type LabelInput,
  type PlacedLabel,
  type Rect,
} from "@/lib/chartLabelLayout";
import type { HallOfFameCurveRecord, LeaderboardEntry } from "@/lib/api";
import {
  getActivePairingCurves,
  getActivePrimeCurves,
  todayUtcDate,
  type CurveId,
  type CurveMetadata,
  type CurveTrack,
} from "@worker/curves";

interface HallOfFameScalingChartProps {
  track: CurveTrack;
  utcDate?: string;
  recordsById: Map<CurveId, HallOfFameCurveRecord>;
  onOpenCurve?: (curveId: CurveId) => void;
}

type TimeBasis = "elapsed" | "compute";

// Generic algorithm throughput reference (curve ops/sec or NFS op-equivalent/sec):
// - Center reference line: fast multi-GPU rig (~10^12 ops/s)
// - Outlier check floor: large GPU cluster (~10^13 ops/s)
const RATE_REF_OPS_PER_SEC = 1e12;
const RATE_FAST_OPS_PER_SEC = 1e13;
const SEC_PER_YEAR = 31_557_600;
const LOG10_2 = Math.LOG10E * Math.LN2;

/** Pure log-linear generic scaling: log10(2^bits / opsPerSec). */
function expectedLogSec(bits: number, opsPerSec: number): number {
  return bits * LOG10_2 - Math.log10(opsPerSec);
}

function formatSuperscriptInt(n: number): string {
  const digits: Record<string, string> = {
    "0": "⁰",
    "1": "¹",
    "2": "²",
    "3": "³",
    "4": "⁴",
    "5": "⁵",
    "6": "⁶",
    "7": "⁷",
    "8": "⁸",
    "9": "⁹",
    "-": "⁻",
  };
  return String(n)
    .split("")
    .map((ch) => digits[ch] ?? ch)
    .join("");
}

/** Order-of-magnitude human duration for projected unbroken generic estimates. */
function formatRoughLogDuration(logSec: number): string {
  if (!Number.isFinite(logSec)) return "-";
  if (logSec < 0) {
    const ms = Math.pow(10, logSec + 3);
    return ms < 1 ? "<1ms" : `~${Math.round(ms)}ms`;
  }
  if (logSec < 9) {
    const sec = Math.pow(10, logSec);
    if (sec < 60) return `~${Math.max(1, Math.round(sec))}s`;
    const mins = sec / 60;
    if (mins < 60) return `~${Math.round(mins)}m`;
    const hrs = sec / 3600;
    if (hrs < 36) return `~${Math.round(hrs)}h`;
    const days = sec / 86_400;
    if (days < 60) return `~${Math.round(days)}d`;
    if (days < 365.25) return `~${Math.round(days / 30.44)} mo`;
    return `~${Math.round(sec / SEC_PER_YEAR)} yr`;
  }
  const logYears = logSec - Math.log10(SEC_PER_YEAR);
  if (logYears < 3) return `~${Math.round(Math.pow(10, logYears))} yr`;
  if (logYears < 6) {
    const k = Math.pow(10, logYears - 3);
    return `~${k < 10 ? k.toFixed(1) : Math.round(k)}k yr`;
  }
  if (logYears < 9) {
    const m = Math.pow(10, logYears - 6);
    return `~${m < 10 ? m.toFixed(1) : Math.round(m)}M yr`;
  }
  const exp = Math.floor(logYears);
  const mant = Math.round(Math.pow(10, logYears - exp));
  if (mant >= 10) return `~10${formatSuperscriptInt(exp + 1)} yr`;
  if (mant === 1) return `~10${formatSuperscriptInt(exp)} yr`;
  return `~${mant}×10${formatSuperscriptInt(exp)} yr`;
}

function shortLabel(curveId: CurveId): string {
  if (curveId === "ed25519") return "Ed25519";
  if (curveId === "ed448") return "Ed448";
  if (curveId === "fourq") return "FourQ";
  if (curveId === "brainpoolp256r1") return "BP256r1";
  return CURVE_PRESENTATION[curveId].curveName;
}

function compactPlotLabel(curveId: CurveId): string {
  if (curveId.startsWith("ecdlp-")) return `${curveId.slice(6)}b`;
  return shortLabel(curveId);
}

interface PlottedCurve {
  curveId: CurveId;
  label: string;
  bits: number;
  accent: string;
  bestSec: number;
  bestEntry: LeaderboardEntry;
  otherSecs: number[];
  isOutlier: boolean;
}

interface UnbrokenCluster {
  id: string;
  primaryCurveId: CurveId;
  curveIds: CurveId[];
  plotLabel: string;
  mobilePlotLabel: string;
  readoutLabel: string;
  bits: number;
  logSec: number;
  accent: string;
  seg: "A" | "B" | "C";
}

interface SegRange {
  b0: number;
  b1: number;
  x0: number;
  x1: number;
}

interface CollinearChartGeometry {
  segA: SegRange;
  segB: SegRange;
  segC: SegRange | null;
  break1X: number;
  break1Y: number;
  break2X: number | null;
  break2Y: number | null;
  slope: number;
  xOf: (bits: number) => number;
  yRef: (x: number) => number;
  yOfLog: (logSec: number, seg?: "auto" | "A" | "B" | "C") => number;
  yOfSec: (sec: number) => number;
  coneHalfY: (x: number) => number;
  conePath: string;
  coneUpperPath: string;
  coneLowerPath: string;
  refPath: string;
  prodLineX: number;
}

const MIN_PRIME_CHART_BITS = 40;
const MIN_PAIRING_CHART_BITS = 34;
const Y_MIN_LOG_PRIME = -1.5;
const Y_MIN_LOG_PAIRING = -3.2;

/**
 * Builds a geometrically collinear piecewise log-log frame where every window
 * (Segment A, B, C) shares the EXACT same diagonal slope for generic scaling
 * T(b) = 2^b / R, eliminating all kinks across squiggle breaks and wrapping the
 * straight reference line in a smooth, linearly narrowing asymptotic cone.
 */
function buildCollinearGeometry(cfg: {
  w: number;
  h: number;
  padL: number;
  padR: number;
  padT: number;
  padB: number;
  segA: SegRange;
  segB: SegRange;
  segC: SegRange | null;
  yMinLog: number;
  prodLineBits: number;
  prodLineSeg: "A" | "B";
  coneHalfStart: number;
  coneHalfEnd: number;
  topInset: number;
}): CollinearChartGeometry {
  const {
    w,
    h,
    padL,
    padR,
    padT,
    padB,
    segA,
    segB,
    segC,
    yMinLog,
    prodLineBits,
    prodLineSeg,
    coneHalfStart,
    coneHalfEnd,
    topInset,
  } = cfg;
  const baseY = h - padB;
  const xEnd = w - padR;

  const sA = (segA.x1 - segA.x0) / (segA.b1 - segA.b0);
  const sB = (segB.x1 - segB.x0) / (segB.b1 - segB.b0);
  const sC = segC ? (segC.x1 - segC.x0) / (segC.b1 - segC.b0) : 0;

  // Universal straight-line slope M (px up per px right) shared across ALL windows
  const bRefBase = (yMinLog + Math.log10(RATE_REF_OPS_PER_SEC)) / LOG10_2;
  const xRefBase = segA.x0 + sA * (bRefBase - segA.b0);
  const slope = (baseY - (padT + topInset)) / (xEnd - xRefBase);

  const yRef = (x: number): number => baseY - slope * (x - xRefBase);

  const xOf = (bits: number): number => {
    if (bits <= segA.b1) {
      return segA.x0 + (bits - segA.b0) * sA;
    }
    if (!segC || bits <= segB.b1 + 8) {
      return segB.x0 + (bits - segB.b0) * sB;
    }
    return segC.x0 + (bits - segC.b0) * sC;
  };

  // Matched px/decade per segment so yOfLog(expectedLogSec(b, R_ref), seg) === yRef(xOf(b)) identically
  const pyA = (slope * sA) / LOG10_2;
  const pyB = (slope * sB) / LOG10_2;
  const pyC = segC ? (slope * sC) / LOG10_2 : pyB;
  const refA0 = expectedLogSec(segA.b0, RATE_REF_OPS_PER_SEC);
  const refB0 = expectedLogSec(segB.b0, RATE_REF_OPS_PER_SEC);
  const refC0 = segC ? expectedLogSec(segC.b0, RATE_REF_OPS_PER_SEC) : refB0;
  const yA0 = yRef(segA.x0);
  const yB0 = yRef(segB.x0);
  const yC0 = segC ? yRef(segC.x0) : yB0;
  const lA1 = expectedLogSec(segA.b1, RATE_REF_OPS_PER_SEC);
  const lB1 = expectedLogSec(segB.b1, RATE_REF_OPS_PER_SEC);

  const yOfLog = (logSec: number, seg: "auto" | "A" | "B" | "C" = "auto"): number => {
    const target =
      seg === "auto"
        ? logSec <= lA1 + 1.5
          ? "A"
          : !segC || logSec <= lB1 + 4
            ? "B"
            : "C"
        : seg;
    if (target === "A") return yA0 - pyA * (logSec - refA0);
    if (target === "B") return yB0 - pyB * (logSec - refB0);
    return yC0 - pyC * (logSec - refC0);
  };

  const yOfSec = (sec: number): number => yOfLog(Math.log10(Math.max(sec, 1e-4)), "A");

  const break1X = (segA.x1 + segB.x0) / 2;
  const break1Y = yRef(break1X);
  const break2X = segC ? (segB.x1 + segC.x0) / 2 : null;
  const break2Y = break2X !== null ? yRef(break2X) : null;

  // Smooth linear narrowing cone centered on the straight reference ray
  const coneSpan = Math.max(1, xEnd - padL);
  const coneHalfY = (x: number): number => {
    const t = Math.max(0, Math.min(1, (x - padL) / coneSpan));
    return coneHalfStart * (1 - t) + coneHalfEnd * t;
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

  const prodLineX =
    prodLineSeg === "A"
      ? segA.x0 + (prodLineBits - segA.b0) * sA
      : segB.x0 + (prodLineBits - segB.b0) * sB;

  return {
    segA,
    segB,
    segC,
    break1X,
    break1Y,
    break2X,
    break2Y,
    slope,
    xOf,
    yRef,
    yOfLog,
    yOfSec,
    coneHalfY,
    conePath,
    coneUpperPath,
    coneLowerPath,
    refPath,
    prodLineX,
  };
}

/** Crisp double-wave squiggle breaking the horizontal X-axis baseline. */
function AxisSquiggleX({ x, y, compact = false }: { x: number; y: number; compact?: boolean }) {
  const g = compact ? 3.1 : 4.1;
  const h = compact ? 5.2 : 6.5;
  const c = compact ? 2.6 : 3.4;
  const p1 = `M ${(x - g).toFixed(1)},${(y + h).toFixed(1)} C ${(x - g - c).toFixed(1)},${(y + 1.8).toFixed(1)} ${(x - g + c).toFixed(1)},${(y - 1.8).toFixed(1)} ${(x - g).toFixed(1)},${(y - h).toFixed(1)}`;
  const p2 = `M ${(x + g).toFixed(1)},${(y + h).toFixed(1)} C ${(x + g - c).toFixed(1)},${(y + 1.8).toFixed(1)} ${(x + g + c).toFixed(1)},${(y - 1.8).toFixed(1)} ${(x + g).toFixed(1)},${(y - h).toFixed(1)}`;
  return (
    <g>
      <rect
        x={x - g - 1}
        y={y - h - 1.5}
        width={g * 2 + 2}
        height={h * 2 + 3}
        fill="var(--bg-paper)"
      />
      <path d={p1} fill="none" stroke="var(--ink-muted)" strokeWidth={1.2} strokeLinecap="round" />
      <path d={p2} fill="none" stroke="var(--ink-muted)" strokeWidth={1.2} strokeLinecap="round" />
    </g>
  );
}

/** Crisp double-wave squiggle breaking the vertical Y-axis spine. */
function AxisSquiggleY({ x, y, compact = false }: { x: number; y: number; compact?: boolean }) {
  const g = compact ? 3.0 : 3.8;
  const w = compact ? 5.2 : 6.5;
  const c = compact ? 2.4 : 3.1;
  const p1 = `M ${(x - w).toFixed(1)},${(y - g).toFixed(1)} C ${(x - 1.6).toFixed(1)},${(y - g - c).toFixed(1)} ${(x + 1.6).toFixed(1)},${(y - g + c).toFixed(1)} ${(x + w).toFixed(1)},${(y - g).toFixed(1)}`;
  const p2 = `M ${(x - w).toFixed(1)},${(y + g).toFixed(1)} C ${(x - 1.6).toFixed(1)},${(y + g - c).toFixed(1)} ${(x + 1.6).toFixed(1)},${(y + g + c).toFixed(1)} ${(x + w).toFixed(1)},${(y + g).toFixed(1)}`;
  return (
    <g>
      <rect
        x={x - w - 1.5}
        y={y - g - 1}
        width={w * 2 + 3}
        height={g * 2 + 2}
        fill="var(--bg-paper)"
      />
      <path d={p1} fill="none" stroke="var(--ink-muted)" strokeWidth={1.2} strokeLinecap="round" />
      <path d={p2} fill="none" stroke="var(--ink-muted)" strokeWidth={1.2} strokeLinecap="round" />
    </g>
  );
}

/**
 * Crisp perpendicular double-wave squiggle slicing cleanly across the continuous
 * narrowing cone at a scale jump, sized proportionally to the cone's local width.
 */
function CorridorSquiggle({
  cx,
  cy,
  slope,
  coneHalfY,
  compact = false,
}: {
  cx: number;
  cy: number;
  slope: number;
  coneHalfY: number;
  compact?: boolean;
}) {
  // Unit tangent along the upward-right centerline (dx > 0, dy < 0)
  const len = Math.hypot(1, slope);
  const ux = 1 / len;
  const uy = -slope / len;
  // Unit normal perpendicular to the centerline
  const nx = -uy;
  const ny = ux;
  // Local perpendicular half-width of the cone + gentle editorial overhang
  const halfH = coneHalfY * (1 / len) + (compact ? 4.5 : 6.0);
  const curve = compact ? 2.2 : 3.2;
  const sep = compact ? 2.6 : 3.6;

  const wavePoints = (offset: number) => {
    const mx = cx + ux * offset;
    const my = cy + uy * offset;
    const ax = mx - nx * halfH;
    const ay = my - ny * halfH;
    const bx = mx + nx * halfH;
    const by = my + ny * halfH;
    const c1x = mx - nx * (halfH * 0.35) + ux * curve;
    const c1y = my - ny * (halfH * 0.35) + uy * curve;
    const c2x = mx + nx * (halfH * 0.35) - ux * curve;
    const c2y = my + ny * (halfH * 0.35) - uy * curve;
    return { ax, ay, bx, by, c1x, c1y, c2x, c2y };
  };

  const w1 = wavePoints(-sep);
  const w2 = wavePoints(sep);
  const p1 = `M ${w1.ax.toFixed(1)},${w1.ay.toFixed(1)} C ${w1.c1x.toFixed(1)},${w1.c1y.toFixed(1)} ${w1.c2x.toFixed(1)},${w1.c2y.toFixed(1)} ${w1.bx.toFixed(1)},${w1.by.toFixed(1)}`;
  const p2 = `M ${w2.ax.toFixed(1)},${w2.ay.toFixed(1)} C ${w2.c1x.toFixed(1)},${w2.c1y.toFixed(1)} ${w2.c2x.toFixed(1)},${w2.c2y.toFixed(1)} ${w2.bx.toFixed(1)},${w2.by.toFixed(1)}`;
  // Paper-colored ribbon strictly between the two waves to create a clean cut through the cone
  const maskPath =
    `M ${w1.ax.toFixed(1)},${w1.ay.toFixed(1)} ` +
    `C ${w1.c1x.toFixed(1)},${w1.c1y.toFixed(1)} ${w1.c2x.toFixed(1)},${w1.c2y.toFixed(1)} ${w1.bx.toFixed(1)},${w1.by.toFixed(1)} ` +
    `L ${w2.bx.toFixed(1)},${w2.by.toFixed(1)} ` +
    `C ${w2.c2x.toFixed(1)},${w2.c2y.toFixed(1)} ${w2.c1x.toFixed(1)},${w2.c1y.toFixed(1)} ${w2.ax.toFixed(1)},${w2.ay.toFixed(1)} Z`;

  return (
    <g>
      <path d={maskPath} fill="var(--bg-paper)" />
      <path
        d={p1}
        fill="none"
        stroke="var(--accent-oxblood)"
        strokeOpacity={0.62}
        strokeWidth={compact ? 1.1 : 1.25}
        strokeLinecap="round"
      />
      <path
        d={p2}
        fill="none"
        stroke="var(--accent-oxblood)"
        strokeOpacity={0.62}
        strokeWidth={compact ? 1.1 : 1.25}
        strokeLinecap="round"
      />
    </g>
  );
}

/**
 * Deduplicate slower rank #2-#5 bubbles that sit within minPx of a faster dot or each other
 * so stacked identical timestamps don't alpha-blend into an opaque dark dot.
 */
function spreadLightBubbles(
  bestY: number,
  otherSecs: number[],
  yOfSec: (sec: number) => number,
  minPx = 3.2
): Array<{ sec: number; y: number; rankIdx: number }> {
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

/**
 * Quiet editorial log-log chart comparing verified Hall of Fame break times
 * against pure generic-algorithm scaling (Pollard's rho or target-field NFS),
 * extending across squiggle breaks through the full production horizon.
 */
export function HallOfFameScalingChart({
  track,
  utcDate,
  recordsById,
  onOpenCurve,
}: HallOfFameScalingChartProps) {
  const [basis, setBasis] = useState<TimeBasis>("elapsed");
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [exportOpen, setExportOpen] = useState(false);

  useEffect(() => {
    setBasis("elapsed");
    setHoveredId(null);
  }, [track]);

  const isPairing = track === "pairing";
  const today = utcDate ?? todayUtcDate();
  const includeScheduled = isStagingEnvironment();
  const minChartBits = isPairing ? MIN_PAIRING_CHART_BITS : MIN_PRIME_CHART_BITS;

  const trackCurves = useMemo(() => {
    const all = isPairing
      ? getActivePairingCurves(today, includeScheduled)
      : getActivePrimeCurves(today, includeScheduled);
    return all.filter((c) => c.effectiveSecurityBits >= minChartBits);
  }, [isPairing, today, includeScheduled, minChartBits]);

  const hasComputeData = useMemo(() => {
    for (const meta of trackCurves) {
      const rec = recordsById.get(meta.id);
      if (!rec || rec.totalSolves === 0) continue;
      const entries =
        rec.topRecords && rec.topRecords.length > 0
          ? rec.topRecords
          : rec.fastestRecord
            ? [rec.fastestRecord]
            : [];
      if (entries.some((e) => e.computeMs !== null && e.computeMs > 0)) return true;
    }
    return false;
  }, [trackCurves, recordsById]);

  const effectiveBasis: TimeBasis = basis === "compute" && hasComputeData ? "compute" : "elapsed";

  // Build solved curve records (filled bubbles) + grouped unbroken projections (hollow rings across all segments)
  const { plotted, unbrokenClusters, hasFourQ, hasHighMarginPrime, hasHighSteppingPairing } = useMemo(() => {
    const solvedItems: PlottedCurve[] = [];

    for (const meta of trackCurves) {
      const rec = recordsById.get(meta.id);
      if (!rec || rec.totalSolves === 0) continue;
      const entries: LeaderboardEntry[] =
        rec.topRecords && rec.topRecords.length > 0
          ? rec.topRecords
          : rec.fastestRecord
            ? [rec.fastestRecord]
            : [];

      const timed: Array<{ sec: number; entry: LeaderboardEntry }> = [];
      for (const e of entries) {
        const rawMs = effectiveBasis === "compute" ? e.computeMs : e.solveMs;
        if (rawMs === null || rawMs <= 0) continue;
        timed.push({ sec: rawMs / 1000, entry: e });
      }
      if (timed.length === 0) continue;
      timed.sort((a, b) => a.sec - b.sec);

      const best = timed[0];
      const bits = meta.effectiveSecurityBits;
      const expFastLog = expectedLogSec(bits, RATE_FAST_OPS_PER_SEC);
      const isOutlier = bits >= minChartBits && Math.log10(Math.max(best.sec, 1e-4)) < expFastLog - Math.log10(50);

      solvedItems.push({
        curveId: meta.id,
        label: shortLabel(meta.id),
        bits,
        accent: CURVE_PRESENTATION[meta.id].accent,
        bestSec: best.sec,
        bestEntry: best.entry,
        otherSecs: timed.slice(1).map((t) => t.sec),
        isOutlier,
      });
    }

    // Group unbroken active curves by exact effectiveSecurityBits so e.g. secp256k1 + P-256 (+ BP256r1) share one clean ring at 128
    const byBits = new Map<number, CurveMetadata[]>();
    for (const meta of trackCurves) {
      const rec = recordsById.get(meta.id);
      if (rec && rec.totalSolves > 0) continue;
      const list = byBits.get(meta.effectiveSecurityBits) ?? [];
      list.push(meta);
      byBits.set(meta.effectiveSecurityBits, list);
    }

    const clusters: UnbrokenCluster[] = [];
    for (const [bits, group] of [...byBits.entries()].sort((a, b) => a[0] - b[0])) {
      // Order primary label nicely (put P-256 / secp256k1 ahead of auxiliary BrainpoolP256r1)
      const ordered = [...group].sort((a, b) => Number(Boolean(a.auxiliary)) - Number(Boolean(b.auxiliary)));
      const primary = ordered[0];
      const names = ordered.map((c) => compactPlotLabel(c.id));
      const seg: "A" | "B" | "C" = isPairing
        ? bits <= 104
          ? "A"
          : "B"
        : bits <= 101
          ? "A"
          : bits <= 140
            ? "B"
            : "C";

      const plotLabel = names.join(" · ");
      const mobilePlotLabel =
        ordered.length === 1
          ? names[0]
          : ordered
              .map((c) => (c.id === "secp256k1" ? "256k1" : compactPlotLabel(c.id)))
              .join(" · ");

      clusters.push({
        id: ordered.length === 1 ? primary.id : `cluster-${bits}`,
        primaryCurveId: primary.id,
        curveIds: ordered.map((c) => c.id),
        plotLabel,
        mobilePlotLabel,
        readoutLabel: ordered.map((c) => shortLabel(c.id)).join(" · "),
        bits,
        logSec: expectedLogSec(bits, RATE_REF_OPS_PER_SEC),
        accent: CURVE_PRESENTATION[primary.id].accent,
        seg,
      });
    }

    return {
      plotted: solvedItems,
      unbrokenClusters: clusters,
      hasFourQ: trackCurves.some((c) => c.id === "fourq"),
      hasHighMarginPrime: trackCurves.some((c) => c.effectiveSecurityBits >= 220),
      hasHighSteppingPairing: trackCurves.some((c) => c.id === "bls12-256"),
    };
  }, [trackCurves, recordsById, effectiveBasis, isPairing]);

  if (plotted.length === 0) return null;

  // Desktop SVG collinear geometry (one unbroken straight diagonal + smooth narrowing cone)
  const w = 960;
  const h = 412;
  const padL = 58;
  const padR = 24;
  const padT = 22;
  const padB = 38;
  const baseY = h - padB; // 374

  const dGeo = buildCollinearGeometry({
    w,
    h,
    padL,
    padR,
    padT,
    padB,
    segA: isPairing
      ? { b0: 30, b1: 106, x0: padL, x1: 734 }
      : hasHighMarginPrime
        ? { b0: 36, b1: 103, x0: padL, x1: 560 }
        : { b0: 36, b1: 103, x0: padL, x1: 604 },
    segB: isPairing
      ? { b0: 112, b1: 142, x0: 760, x1: w - padR }
      : hasHighMarginPrime
        ? { b0: hasFourQ ? 117 : 120, b1: 137, x0: 586, x1: 696 }
        : { b0: hasFourQ ? 117 : 120, b1: 140, x0: 630, x1: 746 },
    segC: isPairing
      ? null
      : hasHighMarginPrime
        ? { b0: 178, b1: 274, x0: 722, x1: w - padR }
        : { b0: 174, b1: 214, x0: 772, x1: w - padR },
    yMinLog: isPairing ? Y_MIN_LOG_PAIRING : Y_MIN_LOG_PRIME,
    prodLineBits: isPairing ? (hasHighSteppingPairing ? 93 : 82) : hasFourQ ? 119 : 122,
    prodLineSeg: isPairing ? "A" : "B",
    coneHalfStart: 27,
    coneHalfEnd: 6.5,
    topInset: 12,
  });

  const { xOf, yOfLog, yOfSec } = dGeo;
  const dProdLineX = dGeo.prodLineX;

  const dYTicks: Array<{ label: string; log: number; seg: "A" | "B" | "C"; strong?: boolean; minor?: boolean }> = [
    { label: "100ms", log: -1, seg: "A", minor: true },
    { label: "1s", log: 0, seg: "A", strong: true },
    { label: "1m", log: Math.log10(60), seg: "A" },
    { label: "1h", log: Math.log10(3600), seg: "A" },
    { label: "1d", log: Math.log10(86400), seg: "A" },
    { label: "1 yr", log: Math.log10(SEC_PER_YEAR), seg: "A", strong: true },
    { label: "10⁴ yr", log: Math.log10(SEC_PER_YEAR) + 4, seg: "A" },
    { label: "10¹⁰ yr", log: Math.log10(SEC_PER_YEAR) + 10, seg: "A" },
    ...(isPairing
      ? [{ label: "10¹⁸ yr", log: Math.log10(SEC_PER_YEAR) + 18, seg: "B" as const }]
      : [
          { label: "10¹⁹ yr", log: Math.log10(SEC_PER_YEAR) + 19, seg: "B" as const },
          { label: "10³⁸ yr", log: Math.log10(SEC_PER_YEAR) + 38, seg: "C" as const },
          ...(hasHighMarginPrime
            ? [{ label: "10⁵⁹ yr", log: Math.log10(SEC_PER_YEAR) + 59, seg: "C" as const }]
            : []),
        ]),
  ];

  // Unique bit levels across the entire track for crisp non-overlapping X ticks
  const uniqueBitLevels = useMemo(() => {
    const map = new Map<number, { bits: number; isSolved: boolean; isAnchor: boolean }>();
    for (const c of trackCurves) {
      const isSolved = (recordsById.get(c.id)?.totalSolves ?? 0) > 0;
      const isAnchor =
        isSolved ||
        c.id === "p160" ||
        c.id === "p192" ||
        c.id === "ed25519" ||
        c.id === "p256" ||
        c.id === "p384" ||
        c.id === "ed448" ||
        c.id === "p521" ||
        c.id === "bn-128" ||
        c.id === "mnt4-298" ||
        c.id === "bls12-256" ||
        c.id === "bn254" ||
        c.id === "bls12-381";
      const prev = map.get(c.effectiveSecurityBits);
      if (!prev) {
        map.set(c.effectiveSecurityBits, { bits: c.effectiveSecurityBits, isSolved, isAnchor });
      } else {
        prev.isSolved = prev.isSolved || isSolved;
        prev.isAnchor = prev.isAnchor || isAnchor;
      }
    }
    return [...map.values()].sort((a, b) => a.bits - b.bits);
  }, [trackCurves, recordsById]);

  const dXTicks = selectNonOverlappingTicks(
    uniqueBitLevels.map((b) => ({
      item: b,
      x: xOf(b.bits),
      isSolved: b.isSolved,
      isAnchor: b.isAnchor,
    })),
    15,
    22
  );

  const observedPath =
    plotted.length >= 2
      ? "M " +
        plotted.map((p) => `${xOf(p.bits).toFixed(1)},${yOfSec(p.bestSec).toFixed(1)}`).join(" L ")
      : null;

  // Hover / active readout state (supports both solved curves and projected unbroken clusters)
  const activeSolved =
    (hoveredId ? plotted.find((p) => p.curveId === hoveredId) : null) ?? null;
  const activeUnbroken =
    !activeSolved && hoveredId
      ? unbrokenClusters.find((u) => u.id === hoveredId) ?? null
      : null;
  const defaultSolved = !activeSolved && !activeUnbroken ? plotted[plotted.length - 1] : null;
  const shownSolved = activeSolved ?? defaultSolved;
  const activeId: string | null = activeUnbroken?.id ?? shownSolved?.curveId ?? null;

  const accentById = new Map<string, string>([
    ...plotted.map((p) => [p.curveId, p.accent] as const),
    ...unbrokenClusters.map((u) => [u.id, u.accent] as const),
  ]);

  // Corridor annotation placed cleanly in open space above the narrowing cone
  const bandLabelText = "Generic scaling";
  const dBandLabelBits = 74;
  const dBandLabelAnchorX = xOf(dBandLabelBits);
  const dBandLabelX = dBandLabelAnchorX - 8;
  const dBandLabelY = dGeo.yRef(dBandLabelAnchorX) - dGeo.coneHalfY(dBandLabelAnchorX) - 10;

  // Desktop fixed obstacles for collision-free label placement
  const desktopFixedObstacles: Rect[] = [
    computeTextBox(dBandLabelX, dBandLabelY, "end", estimateLabelWidth(bandLabelText, 10), 10),
    computeTextBox(
      dProdLineX + 6,
      padT + 11,
      "start",
      estimateLabelWidth("Production use line", 9.5),
      9.5
    ),
    // Keep labels clear of the perpendicular corridor squiggles
    {
      left: dGeo.break1X - 15,
      right: dGeo.break1X + 15,
      top: dGeo.break1Y - dGeo.coneHalfY(dGeo.break1X) - 10,
      bottom: dGeo.break1Y + dGeo.coneHalfY(dGeo.break1X) + 10,
    },
    ...(dGeo.break2X !== null && dGeo.break2Y !== null
      ? [
          {
            left: dGeo.break2X - 15,
            right: dGeo.break2X + 15,
            top: dGeo.break2Y - dGeo.coneHalfY(dGeo.break2X) - 10,
            bottom: dGeo.break2Y + dGeo.coneHalfY(dGeo.break2X) + 10,
          },
        ]
      : []),
  ];

  const desktopLabelInputs: LabelInput[] = [
    ...plotted.map((p) => ({
      id: p.curveId,
      text: compactPlotLabel(p.curveId),
      cx: xOf(p.bits),
      cy: yOfSec(p.bestSec),
      dotRadius: 5.0,
      fontSize: 10,
      priority: 2,
      preferSide: "above" as const,
    })),
    ...unbrokenClusters.map((u, idx) => {
      const cy = yOfLog(u.logSec, u.seg);
      const preferBelow =
        cy < padT + 22 || u.bits === 126 || u.bits === 192 || u.bits === 261 || (u.seg === "A" && idx % 2 === 0);
      return {
        id: u.id,
        text: u.plotLabel,
        cx: xOf(u.bits),
        cy,
        dotRadius: 4.0,
        fontSize: 9.5,
        priority: u.seg === "A" ? 1 : 2,
        preferSide: (preferBelow ? "below" : "above") as "above" | "below",
      };
    }),
  ];

  const desktopPlacedList = placeChartLabels(desktopLabelInputs, {
    bounds: {
      left: padL + 3,
      right: w - padR - 2,
      top: 5,
      bottom: baseY - 4,
    },
    fixedObstacles: desktopFixedObstacles,
    softPointObstacles: plotted.flatMap((p) =>
      p.otherSecs.map((sec) => ({ x: xOf(p.bits), y: yOfSec(sec), r: 3.2 }))
    ),
    polyline: plotted.map((p) => ({ x: xOf(p.bits), y: yOfSec(p.bestSec) })),
    gapX: 6,
    gapY: 4,
    compact: false,
  });
  const desktopPlacedById = new Map<string, PlacedLabel>(
    desktopPlacedList.map((pl) => [pl.id, pl])
  );

  // Mobile (< sm) native 1:1 collinear geometry
  const mw = 350;
  const mh = 306;
  const mPadL = 42;
  const mPadR = 12;
  const mPadT = 18;
  const mPadB = 34;
  const mBaseY = mh - mPadB; // 272

  const mGeo = buildCollinearGeometry({
    w: mw,
    h: mh,
    padL: mPadL,
    padR: mPadR,
    padT: mPadT,
    padB: mPadB,
    segA: isPairing
      ? { b0: 30, b1: 106, x0: mPadL, x1: 264 }
      : hasHighMarginPrime
        ? { b0: 36, b1: 103, x0: mPadL, x1: 206 }
        : { b0: 36, b1: 103, x0: mPadL, x1: 220 },
    segB: isPairing
      ? { b0: 112, b1: 142, x0: 278, x1: mw - mPadR }
      : hasHighMarginPrime
        ? { b0: hasFourQ ? 117 : 120, b1: 137, x0: 220, x1: 256 }
        : { b0: hasFourQ ? 117 : 120, b1: 140, x0: 234, x1: 274 },
    segC: isPairing
      ? null
      : hasHighMarginPrime
        ? { b0: 178, b1: 274, x0: 270, x1: mw - mPadR }
        : { b0: 174, b1: 214, x0: 288, x1: mw - mPadR },
    yMinLog: isPairing ? Y_MIN_LOG_PAIRING : Y_MIN_LOG_PRIME,
    prodLineBits: isPairing ? (hasHighSteppingPairing ? 93 : 82) : hasFourQ ? 119 : 122,
    prodLineSeg: isPairing ? "A" : "B",
    coneHalfStart: 19,
    coneHalfEnd: 4.8,
    topInset: 10,
  });

  const mxOf = mGeo.xOf;
  const myOfLog = mGeo.yOfLog;
  const myOfSec = mGeo.yOfSec;
  const mObservedPath =
    plotted.length >= 2
      ? "M " +
        plotted.map((p) => `${mxOf(p.bits).toFixed(1)},${myOfSec(p.bestSec).toFixed(1)}`).join(" L ")
      : null;

  const mProdLineX = mGeo.prodLineX;
  const mYTicks = dYTicks.filter((t) => !t.minor && t.label !== "1d");
  const mXTicks = selectNonOverlappingTicks(
    uniqueBitLevels.map((b) => ({
      item: b,
      x: mxOf(b.bits),
      isSolved: b.isSolved,
      isAnchor: b.isAnchor,
    })),
    19,
    26
  );

  const mBandLabelAnchorX = mxOf(dBandLabelBits);
  const mBandLabelX = mBandLabelAnchorX - 4;
  const mBandLabelY = Math.max(
    mPadT + 22,
    mGeo.yRef(mBandLabelAnchorX) - mGeo.coneHalfY(mBandLabelAnchorX) - 8
  );

  const mobileFixedObstacles: Rect[] = [
    computeTextBox(mBandLabelX, mBandLabelY, "end", estimateLabelWidth(bandLabelText, 9), 9),
    computeTextBox(
      mProdLineX - 4,
      mPadT + 9,
      "end",
      estimateLabelWidth("Production use line", 8.5),
      8.5
    ),
    {
      left: mGeo.break1X - 10,
      right: mGeo.break1X + 10,
      top: mGeo.break1Y - mGeo.coneHalfY(mGeo.break1X) - 8,
      bottom: mGeo.break1Y + mGeo.coneHalfY(mGeo.break1X) + 8,
    },
    ...(mGeo.break2X !== null && mGeo.break2Y !== null
      ? [
          {
            left: mGeo.break2X - 10,
            right: mGeo.break2X + 10,
            top: mGeo.break2Y - mGeo.coneHalfY(mGeo.break2X) - 8,
            bottom: mGeo.break2Y + mGeo.coneHalfY(mGeo.break2X) + 8,
          },
        ]
      : []),
  ];

  const mobileLabelInputs: LabelInput[] = [
    ...plotted.map((p) => ({
      id: p.curveId,
      text: compactPlotLabel(p.curveId),
      cx: mxOf(p.bits),
      cy: myOfSec(p.bestSec),
      dotRadius: 4.3,
      fontSize: 8.8,
      priority: 2,
      preferSide: "above" as const,
    })),
    ...unbrokenClusters.map((u, idx) => {
      const cy = myOfLog(u.logSec, u.seg);
      const preferBelow =
        cy < mPadT + 20 || u.bits === 126 || u.bits === 192 || u.bits === 261 || (u.seg === "A" && idx % 2 === 0);
      return {
        id: u.id,
        text: u.mobilePlotLabel,
        cx: mxOf(u.bits),
        cy,
        dotRadius: 3.3,
        fontSize: 8.2,
        priority: u.seg === "A" ? 1 : 2,
        preferSide: (preferBelow ? "below" : "above") as "above" | "below",
      };
    }),
  ];

  const mobilePlacedList = placeChartLabels(mobileLabelInputs, {
    bounds: {
      left: mPadL + 2,
      right: mw - mPadR - 2,
      top: 5,
      bottom: mBaseY - 3,
    },
    fixedObstacles: mobileFixedObstacles,
    softPointObstacles: plotted.flatMap((p) =>
      p.otherSecs.map((sec) => ({ x: mxOf(p.bits), y: myOfSec(sec), r: 2.5 }))
    ),
    polyline: plotted.map((p) => ({ x: mxOf(p.bits), y: myOfSec(p.bestSec) })),
    gapX: 4,
    gapY: 3,
    compact: true,
  });
  const mobilePlacedById = new Map<string, PlacedLabel>(
    mobilePlacedList.map((pl) => [pl.id, pl])
  );

  return (
    <section
      aria-labelledby="hof-scaling-heading"
      data-testid="hof-scaling-chart"
      className="pt-4 space-y-2.5"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <div className="space-y-0.5">
          <h2
            id="hof-scaling-heading"
            className="font-editorial text-[20px] sm:text-[22px] font-medium tracking-[-0.015em] text-ink leading-tight"
          >
            Observed breaks vs. generic scaling
          </h2>
          <p className="text-xs text-ink-secondary">
            {isPairing
              ? "Fastest verified breaks from SS-128 (≥2³⁴ work) upward against target-field NFS and rho scaling."
              : "Fastest verified breaks from 80-bit (≥2⁴⁰ ops) upward against Pollard's rho scaling."}
          </p>
        </div>

        <div className="inline-flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs shrink-0">
          {hasComputeData && (
            <div
              role="group"
              aria-label="Chart time basis"
              className="inline-flex items-center gap-3"
            >
              <button
                type="button"
                onClick={() => setBasis("elapsed")}
                className={`pb-0.5 border-b transition-colors cursor-pointer ${
                  effectiveBasis === "elapsed"
                    ? "border-oxblood text-ink font-semibold"
                    : "border-transparent text-ink-muted hover:text-ink"
                }`}
              >
                Elapsed
              </button>
              <button
                type="button"
                onClick={() => setBasis("compute")}
                className={`pb-0.5 border-b transition-colors cursor-pointer ${
                  effectiveBasis === "compute"
                    ? "border-oxblood text-ink font-semibold"
                    : "border-transparent text-ink-muted hover:text-ink"
                }`}
              >
                Compute (self-reported)
              </button>
            </div>
          )}
          <button
            type="button"
            onClick={() => setExportOpen((open) => !open)}
            aria-expanded={exportOpen}
            className={`inline-flex items-center gap-1.5 pb-0.5 border-b transition-colors cursor-pointer ${
              exportOpen
                ? "border-oxblood text-oxblood font-semibold"
                : "border-ink/25 text-ink-secondary hover:border-oxblood hover:text-oxblood"
            }`}
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{exportOpen ? "Close export" : "Export plate"}</span>
          </button>
        </div>
      </div>

      {exportOpen && (
        <DangerZoneExportStudio
          track={track}
          recordsById={recordsById}
          basis={effectiveBasis}
          onClose={() => setExportOpen(false)}
        />
      )}

      {/* Quiet single-line readout + whisper key for filled vs hollow bubbles */}
      {(shownSolved || activeUnbroken) && (
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-xs text-ink-secondary border-t border-ink/10 pt-2 tabular">
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            {activeUnbroken ? (
              <>
                <button
                  type="button"
                  onClick={() => onOpenCurve?.(activeUnbroken.primaryCurveId)}
                  className="font-semibold hover:underline underline-offset-2 cursor-pointer"
                  style={{ color: activeUnbroken.accent }}
                >
                  {activeUnbroken.readoutLabel}
                </button>
                <span className="text-ink-faint">·</span>
                <span className="font-editorial italic text-ink-muted">Unbroken</span>
                <span className="text-ink-faint">·</span>
                <span className="text-ink-secondary">
                  {formatRoughLogDuration(activeUnbroken.logSec)} projected
                </span>
              </>
            ) : shownSolved ? (
              <>
                <button
                  type="button"
                  onClick={() => onOpenCurve?.(shownSolved.curveId)}
                  className="font-semibold hover:underline underline-offset-2 cursor-pointer"
                  style={{ color: shownSolved.accent }}
                >
                  {shownSolved.label}
                </button>
                <span className="text-ink-faint">·</span>
                <span
                  className="font-semibold text-ink"
                  title={`Exact ${effectiveBasis}: ${formatDurationMs(Math.round(shownSolved.bestSec * 1000))}`}
                >
                  {formatCompactDurationMs(Math.round(shownSolved.bestSec * 1000))}
                </span>
                <span>by {shownSolved.bestEntry.handle}</span>
                {shownSolved.isOutlier && (
                  <span className="font-semibold text-crimson">· below generic band</span>
                )}
              </>
            ) : null}
          </div>

          <div
            aria-hidden="true"
            className="inline-flex flex-wrap items-center gap-x-3.5 gap-y-1 text-[11px] text-ink-muted"
          >
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block h-2 w-2 rounded-full bg-oxblood" />
              <span>Confirmed</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block h-2 w-2 rounded-full bg-oxblood/25 ring-1 ring-oxblood/40" />
              <span>Slower top 5</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block h-2 w-2 rounded-full border-[1.5px] border-oxblood bg-paper" />
              <span>Projected</span>
            </span>
          </div>
        </div>
      )}

      {/* Mobile (< sm): Native 1:1 non-clipping SVG plot */}
      <div className="sm:hidden">
        <svg
          viewBox={`0 0 ${mw} ${mh}`}
          className="w-full h-auto block select-none"
          role="img"
          aria-label={`Log-log scaling chart of ${isPairing ? "pairing-friendly" : "prime"} curve break times across the full production horizon`}
        >
          <defs>
            <clipPath id={`hof-clip-m-${track}`}>
              <rect x={mPadL} y={mPadT - 6} width={mw - mPadR - mPadL} height={mBaseY - (mPadT - 6)} />
            </clipPath>
          </defs>

          {/* Left Y-axis spine */}
          <line
            x1={mPadL}
            y1={mPadT}
            x2={mPadL}
            y2={mBaseY}
            stroke="var(--ink-primary)"
            strokeOpacity={0.14}
            strokeWidth={1}
          />

          {mYTicks.map((tick) => {
            const y = myOfLog(tick.log, tick.seg);
            return (
              <g key={tick.label}>
                <line
                  x1={mPadL}
                  y1={y}
                  x2={mw - mPadR}
                  y2={y}
                  stroke="var(--ink-primary)"
                  strokeOpacity={tick.strong ? 0.14 : 0.065}
                  strokeWidth={1}
                />
                <text
                  x={mPadL - 5}
                  y={y + 3}
                  textAnchor="end"
                  fill="var(--ink-muted)"
                  fontSize="8.8"
                  fontFamily="Archivo, sans-serif"
                >
                  {tick.label}
                </text>
              </g>
            );
          })}

          {mXTicks.map((t) => {
            const x = mxOf(t.bits);
            return (
              <g key={t.bits}>
                <line
                  x1={x}
                  y1={mPadT}
                  x2={x}
                  y2={mBaseY}
                  stroke="var(--ink-primary)"
                  strokeOpacity={t.isSolved ? 0.06 : 0.03}
                  strokeWidth={1}
                />
                <line
                  x1={x}
                  y1={mBaseY}
                  x2={x}
                  y2={mBaseY + 3.5}
                  stroke="var(--ink-primary)"
                  strokeOpacity={0.25}
                  strokeWidth={1}
                />
                <text
                  x={x}
                  y={mBaseY + 13}
                  textAnchor="middle"
                  fill={t.isSolved ? "var(--ink-body)" : "var(--ink-faint)"}
                  fontSize="8.5"
                  fontWeight={t.isSolved ? 600 : 400}
                  fontFamily="Archivo, sans-serif"
                >
                  {t.bits}
                </text>
              </g>
            );
          })}

          <text
            x={mPadL + (mw - mPadR - mPadL) / 2}
            y={mh - 4}
            textAnchor="middle"
            fill="var(--ink-muted)"
            fontSize="9"
            fontFamily="Archivo, sans-serif"
          >
            {isPairing ? "Effective security work (log₂)" : "Pollard's rho work (log₂)"}
          </text>

          {/* Continuous straight-line reference + smooth narrowing asymptotic cone */}
          <g clipPath={`url(#hof-clip-m-${track})`}>
            <path d={mGeo.conePath} fill="var(--accent-oxblood)" fillOpacity={0.075} />
            <path
              d={mGeo.coneUpperPath}
              fill="none"
              stroke="var(--accent-oxblood)"
              strokeOpacity={0.2}
              strokeWidth={0.85}
            />
            <path
              d={mGeo.coneLowerPath}
              fill="none"
              stroke="var(--accent-oxblood)"
              strokeOpacity={0.2}
              strokeWidth={0.85}
            />
            <path
              d={mGeo.refPath}
              fill="none"
              stroke="var(--accent-oxblood)"
              strokeOpacity={0.5}
              strokeDasharray="3 3"
              strokeWidth={1.15}
            />
            <CorridorSquiggle
              cx={mGeo.break1X}
              cy={mGeo.break1Y}
              slope={mGeo.slope}
              coneHalfY={mGeo.coneHalfY(mGeo.break1X)}
              compact
            />
            {mGeo.break2X !== null && mGeo.break2Y !== null && (
              <CorridorSquiggle
                cx={mGeo.break2X}
                cy={mGeo.break2Y}
                slope={mGeo.slope}
                coneHalfY={mGeo.coneHalfY(mGeo.break2X)}
                compact
              />
            )}
          </g>

          <text
            x={mBandLabelX}
            y={mBandLabelY}
            textAnchor="end"
            fill="var(--accent-oxblood)"
            fillOpacity={0.8}
            fontSize="8.8"
            fontStyle="italic"
            fontFamily="Newsreader, Georgia, serif"
          >
            {bandLabelText}
          </text>

          {/* Production use line */}
          <g>
            <line
              x1={mProdLineX}
              y1={mPadT}
              x2={mProdLineX}
              y2={mBaseY}
              stroke="var(--accent-prod-line)"
              strokeOpacity={0.5}
              strokeDasharray="3 3"
              strokeWidth={1.15}
            />
            <text
              x={mProdLineX - 4}
              y={mPadT + 9}
              textAnchor="end"
              fill="var(--accent-prod-line)"
              fontSize="8.3"
              fontStyle="italic"
              fontFamily="Newsreader, Georgia, serif"
            >
              Production use line
            </text>
          </g>

          {/* Hairline leaders */}
          {mobilePlacedList.map((pl) => {
            if (!pl.leader) return null;
            const isSelected = activeId === pl.id;
            const accent = accentById.get(pl.id);
            return (
              <line
                key={`m-leader-${pl.id}`}
                x1={pl.leader.x1}
                y1={pl.leader.y1}
                x2={pl.leader.x2}
                y2={pl.leader.y2}
                stroke={isSelected && accent ? accent : "var(--ink-muted)"}
                strokeOpacity={isSelected ? 0.65 : 0.34}
                strokeWidth={0.85}
              />
            );
          })}

          {/* Unbroken projected hollow circles */}
          {unbrokenClusters.map((u) => {
            const cx = mxOf(u.bits);
            const cy = myOfLog(u.logSec, u.seg);
            const isSelected = activeId === u.id;
            return (
              <g
                key={`m-u-dot-${u.id}`}
                className="cursor-pointer"
                onClick={() => setHoveredId(u.id)}
              >
                <circle cx={cx} cy={cy} r={11} fill="transparent" />
                <circle
                  cx={cx}
                  cy={cy}
                  r={isSelected ? 4.1 : 3.0}
                  fill="var(--bg-paper)"
                  stroke={u.accent}
                  strokeWidth={isSelected ? 1.8 : 1.4}
                />
              </g>
            );
          })}

          {mObservedPath && (
            <path
              d={mObservedPath}
              fill="none"
              stroke="var(--ink-primary)"
              strokeOpacity={0.32}
              strokeWidth={1.15}
            />
          )}

          {/* Slower confirmed breaks (lighter translucent bubbles) */}
          {plotted.map((p) => {
            const bestY = myOfSec(p.bestSec);
            return spreadLightBubbles(bestY, p.otherSecs, myOfSec, 3.0).map(({ y, rankIdx }) => (
              <circle
                key={`m-${p.curveId}-r-${rankIdx}`}
                cx={mxOf(p.bits)}
                cy={y}
                r={Math.max(2.2, 3.0 - rankIdx * 0.2)}
                fill={p.accent}
                fillOpacity={0.22}
                stroke={p.accent}
                strokeOpacity={0.44}
                strokeWidth={0.8}
              />
            ));
          })}

          {/* Confirmed #1 fastest break filled dots */}
          {plotted.map((p) => {
            const cx = mxOf(p.bits);
            const cy = myOfSec(p.bestSec);
            const isSelected = activeId === p.curveId;
            return (
              <g
                key={`m-dot-${p.curveId}`}
                className="cursor-pointer"
                onClick={() => setHoveredId(p.curveId)}
              >
                <circle cx={cx} cy={cy} r={13} fill="transparent" />
                <circle
                  cx={cx}
                  cy={cy}
                  r={isSelected ? 5 : 3.9}
                  fill={p.accent}
                  stroke="var(--bg-paper)"
                  strokeWidth={1.4}
                />
              </g>
            );
          })}

          {/* Unbroken projected labels */}
          {unbrokenClusters.map((u) => {
            const placed = mobilePlacedById.get(u.id);
            const isSelected = activeId === u.id;
            return (
              <text
                key={`m-u-lbl-${u.id}`}
                x={placed?.x ?? mxOf(u.bits)}
                y={placed?.y ?? myOfLog(u.logSec, u.seg) + 12}
                textAnchor={placed?.textAnchor ?? "middle"}
                fill={isSelected ? u.accent : "var(--ink-secondary)"}
                stroke="var(--bg-paper)"
                strokeWidth={2.5}
                strokeLinejoin="round"
                paintOrder="stroke"
                fontSize="8.2"
                fontWeight={isSelected ? 700 : 500}
                fontFamily="Archivo, sans-serif"
                className="cursor-pointer"
                onClick={() => setHoveredId(u.id)}
              >
                {u.mobilePlotLabel}
              </text>
            );
          })}

          {/* Confirmed #1 curve labels */}
          {[...plotted]
            .sort((a, b) => (a.curveId === activeId ? 1 : b.curveId === activeId ? -1 : 0))
            .map((p) => {
              const placed = mobilePlacedById.get(p.curveId);
              const isSelected = activeId === p.curveId;
              return (
                <text
                  key={`m-lbl-${p.curveId}`}
                  x={placed?.x ?? mxOf(p.bits)}
                  y={placed?.y ?? myOfSec(p.bestSec) - 8}
                  textAnchor={placed?.textAnchor ?? "middle"}
                  fill={isSelected ? p.accent : "var(--ink-primary)"}
                  stroke="var(--bg-paper)"
                  strokeWidth={2.8}
                  strokeLinejoin="round"
                  paintOrder="stroke"
                  fontSize="8.8"
                  fontWeight={isSelected ? 700 : 600}
                  fontFamily="Archivo, sans-serif"
                  className="cursor-pointer"
                  onClick={() => setHoveredId(p.curveId)}
                >
                  {compactPlotLabel(p.curveId)}
                </text>
              );
            })}

          {/* Baseline + squiggle axis breaks */}
          <line
            x1={mPadL}
            y1={mBaseY}
            x2={mw - mPadR}
            y2={mBaseY}
            stroke="var(--ink-primary)"
            strokeOpacity={0.22}
            strokeWidth={1}
          />
          <AxisSquiggleX x={mGeo.break1X} y={mBaseY} compact />
          {mGeo.break2X !== null && <AxisSquiggleX x={mGeo.break2X} y={mBaseY} compact />}
          <AxisSquiggleY x={mPadL} y={mGeo.break1Y} compact />
          {mGeo.break2Y !== null && <AxisSquiggleY x={mPadL} y={mGeo.break2Y} compact />}
        </svg>
      </div>

      {/* Desktop (>= sm): Open-paper monograph SVG plot with full squiggle-extended horizon */}
      <div className="hidden sm:block overflow-x-auto">
        <svg
          viewBox={`0 0 ${w} ${h}`}
          className="w-full min-w-[640px] h-auto select-none"
          role="img"
          aria-label={`Log-log scaling chart of ${isPairing ? "pairing-friendly" : "prime"} curve break times across the full production horizon`}
        >
          <defs>
            <clipPath id={`hof-clip-d-${track}`}>
              <rect x={padL} y={padT - 8} width={w - padR - padL} height={baseY - (padT - 8)} />
            </clipPath>
          </defs>

          {/* Subtle left Y-axis spine */}
          <line
            x1={padL}
            y1={padT}
            x2={padL}
            y2={baseY}
            stroke="var(--ink-primary)"
            strokeOpacity={0.14}
            strokeWidth={1}
          />

          {/* Horizontal log-time hairlines (logarithmic down to 1ms, squiggle-extended to 10^59 yr) */}
          {dYTicks.map((tick) => {
            const y = yOfLog(tick.log, tick.seg);
            return (
              <g key={tick.label}>
                <line
                  x1={padL}
                  y1={y}
                  x2={w - padR}
                  y2={y}
                  stroke="var(--ink-primary)"
                  strokeOpacity={tick.strong ? 0.14 : tick.minor ? 0.045 : 0.075}
                  strokeWidth={1}
                />
                {tick.minor ? (
                  <line
                    x1={padL - 3.5}
                    y1={y}
                    x2={padL}
                    y2={y}
                    stroke="var(--ink-primary)"
                    strokeOpacity={0.22}
                    strokeWidth={1}
                  />
                ) : (
                  <text
                    x={padL - 9}
                    y={y + 3.4}
                    textAnchor="end"
                    fill="var(--ink-muted)"
                    fontSize="10"
                    fontFamily="Archivo, sans-serif"
                  >
                    {tick.label}
                  </text>
                )}
              </g>
            );
          })}

          {/* Subtle vertical tick marks at plotted curves */}
          {dXTicks.map((t) => {
            const x = xOf(t.bits);
            return (
              <g key={t.bits}>
                <line
                  x1={x}
                  y1={padT}
                  x2={x}
                  y2={baseY}
                  stroke="var(--ink-primary)"
                  strokeOpacity={t.isSolved ? 0.06 : 0.03}
                  strokeWidth={1}
                />
                <line
                  x1={x}
                  y1={baseY}
                  x2={x}
                  y2={baseY + 4}
                  stroke="var(--ink-primary)"
                  strokeOpacity={0.25}
                  strokeWidth={1}
                />
                <text
                  x={x}
                  y={baseY + 17}
                  textAnchor="middle"
                  fill={t.isSolved ? "var(--ink-body)" : "var(--ink-faint)"}
                  fontSize="9.8"
                  fontWeight={t.isSolved ? 600 : 400}
                  fontFamily="Archivo, sans-serif"
                >
                  {t.bits}
                </text>
              </g>
            );
          })}

          {/* X-axis title */}
          <text
            x={padL + (w - padR - padL) / 2}
            y={h - 5}
            textAnchor="middle"
            fill="var(--ink-muted)"
            fontSize="10.5"
            fontFamily="Archivo, sans-serif"
          >
            {isPairing ? "Effective security work (log₂)" : "Pollard's rho work (log₂)"}
          </text>

          {/* Continuous straight-line reference + smooth narrowing asymptotic cone */}
          <g clipPath={`url(#hof-clip-d-${track})`}>
            <path d={dGeo.conePath} fill="var(--accent-oxblood)" fillOpacity={0.075} />
            <path
              d={dGeo.coneUpperPath}
              fill="none"
              stroke="var(--accent-oxblood)"
              strokeOpacity={0.22}
              strokeWidth={0.95}
            />
            <path
              d={dGeo.coneLowerPath}
              fill="none"
              stroke="var(--accent-oxblood)"
              strokeOpacity={0.22}
              strokeWidth={0.95}
            />
            <path
              d={dGeo.refPath}
              fill="none"
              stroke="var(--accent-oxblood)"
              strokeOpacity={0.5}
              strokeDasharray="4 3"
              strokeWidth={1.25}
            />
            <CorridorSquiggle
              cx={dGeo.break1X}
              cy={dGeo.break1Y}
              slope={dGeo.slope}
              coneHalfY={dGeo.coneHalfY(dGeo.break1X)}
            />
            {dGeo.break2X !== null && dGeo.break2Y !== null && (
              <CorridorSquiggle
                cx={dGeo.break2X}
                cy={dGeo.break2Y}
                slope={dGeo.slope}
                coneHalfY={dGeo.coneHalfY(dGeo.break2X)}
              />
            )}
          </g>

          {/* Quiet italic corridor label */}
          <text
            x={dBandLabelX}
            y={dBandLabelY}
            textAnchor="end"
            fill="var(--accent-oxblood)"
            fillOpacity={0.8}
            fontSize="10"
            fontStyle="italic"
            fontFamily="Newsreader, Georgia, serif"
          >
            {bandLabelText}
          </text>

          {/* Production use line */}
          <g>
            <line
              x1={dProdLineX}
              y1={padT}
              x2={dProdLineX}
              y2={baseY}
              stroke="var(--accent-prod-line)"
              strokeOpacity={0.5}
              strokeDasharray="3.5 3"
              strokeWidth={1.25}
            />
            <text
              x={dProdLineX + 6}
              y={padT + 11}
              fill="var(--accent-prod-line)"
              fontSize="9.8"
              fontStyle="italic"
              fontFamily="Newsreader, Georgia, serif"
            >
              Production use line
            </text>
          </g>

          {/* Hairline leaders for displaced desktop labels */}
          {desktopPlacedList.map((pl) => {
            if (!pl.leader) return null;
            const isHovered = activeId === pl.id;
            const accent = accentById.get(pl.id);
            return (
              <line
                key={`leader-${pl.id}`}
                x1={pl.leader.x1}
                y1={pl.leader.y1}
                x2={pl.leader.x2}
                y2={pl.leader.y2}
                stroke={isHovered && accent ? accent : "var(--ink-muted)"}
                strokeOpacity={isHovered ? 0.68 : 0.34}
                strokeWidth={0.9}
              />
            );
          })}

          {/* Projected unbroken curves (hollow rings along the generic scaling centerline across all segments) */}
          {unbrokenClusters.map((u) => {
            const cx = xOf(u.bits);
            const cy = yOfLog(u.logSec, u.seg);
            const isHovered = activeId === u.id;
            return (
              <g
                key={`unbroken-dot-${u.id}`}
                className="cursor-pointer"
                onMouseEnter={() => setHoveredId(u.id)}
                onMouseLeave={() => setHoveredId(null)}
                onClick={() => onOpenCurve?.(u.primaryCurveId)}
              >
                <circle cx={cx} cy={cy} r={12} fill="transparent" />
                <circle
                  cx={cx}
                  cy={cy}
                  r={isHovered ? 4.8 : 3.7}
                  fill="var(--bg-paper)"
                  stroke={u.accent}
                  strokeWidth={isHovered ? 2.1 : 1.6}
                />
              </g>
            );
          })}

          {/* Subtle connecting polyline across observed fastest breaks */}
          {observedPath && (
            <path
              d={observedPath}
              fill="none"
              stroke="var(--ink-primary)"
              strokeOpacity={0.3}
              strokeWidth={1.25}
            />
          )}

          {/* Confirmed slower breaks (ranks #2-#5 as lighter translucent bubbles) */}
          {plotted.map((p) => {
            const bestY = yOfSec(p.bestSec);
            return spreadLightBubbles(bestY, p.otherSecs, yOfSec, 3.4).map(({ y, rankIdx }) => (
              <circle
                key={`${p.curveId}-r-${rankIdx}`}
                cx={xOf(p.bits)}
                cy={y}
                r={Math.max(2.6, 3.6 - rankIdx * 0.25)}
                fill={p.accent}
                fillOpacity={0.22}
                stroke={p.accent}
                strokeOpacity={0.44}
                strokeWidth={0.9}
              />
            ));
          })}

          {/* Confirmed #1 fastest break filled dots */}
          {plotted.map((p) => {
            const cx = xOf(p.bits);
            const cy = yOfSec(p.bestSec);
            const isHovered = activeId === p.curveId;
            return (
              <g
                key={`dot-${p.curveId}`}
                className="cursor-pointer"
                onMouseEnter={() => setHoveredId(p.curveId)}
                onMouseLeave={() => setHoveredId(null)}
                onClick={() => onOpenCurve?.(p.curveId)}
              >
                <circle cx={cx} cy={cy} r={14} fill="transparent" />
                <circle
                  cx={cx}
                  cy={cy}
                  r={isHovered ? 5.8 : 4.7}
                  fill={p.accent}
                  stroke="var(--bg-paper)"
                  strokeWidth={1.6}
                />
              </g>
            );
          })}

          {/* Projected unbroken curve labels */}
          {unbrokenClusters.map((u) => {
            const placed = desktopPlacedById.get(u.id);
            const isHovered = activeId === u.id;
            return (
              <text
                key={`unbroken-lbl-${u.id}`}
                x={placed?.x ?? xOf(u.bits)}
                y={placed?.y ?? yOfLog(u.logSec, u.seg) + 14}
                textAnchor={placed?.textAnchor ?? "middle"}
                fill={isHovered ? u.accent : "var(--ink-secondary)"}
                stroke="var(--bg-paper)"
                strokeWidth={3.0}
                strokeLinejoin="round"
                paintOrder="stroke"
                fontSize="9.5"
                fontWeight={isHovered ? 700 : 500}
                fontFamily="Archivo, sans-serif"
                className="cursor-pointer"
                onMouseEnter={() => setHoveredId(u.id)}
                onMouseLeave={() => setHoveredId(null)}
                onClick={() => onOpenCurve?.(u.primaryCurveId)}
              >
                {u.plotLabel}
              </text>
            );
          })}

          {/* Confirmed #1 curve labels (hovered label painted last on top) */}
          {[...plotted]
            .sort((a, b) => (a.curveId === activeId ? 1 : b.curveId === activeId ? -1 : 0))
            .map((p) => {
              const placed = desktopPlacedById.get(p.curveId);
              const isHovered = activeId === p.curveId;
              return (
                <text
                  key={`lbl-${p.curveId}`}
                  x={placed?.x ?? xOf(p.bits)}
                  y={placed?.y ?? yOfSec(p.bestSec) - 10}
                  textAnchor={placed?.textAnchor ?? "middle"}
                  fill={isHovered ? p.accent : "var(--ink-primary)"}
                  stroke="var(--bg-paper)"
                  strokeWidth={3.2}
                  strokeLinejoin="round"
                  paintOrder="stroke"
                  fontSize="10"
                  fontWeight={isHovered ? 700 : 600}
                  fontFamily="Archivo, sans-serif"
                  className="cursor-pointer"
                  onMouseEnter={() => setHoveredId(p.curveId)}
                  onMouseLeave={() => setHoveredId(null)}
                  onClick={() => onOpenCurve?.(p.curveId)}
                >
                  {compactPlotLabel(p.curveId)}
                </text>
              );
            })}

          {/* Crisp baseline axis rule + squiggle breaks */}
          <line
            x1={padL}
            y1={baseY}
            x2={w - padR}
            y2={baseY}
            stroke="var(--ink-primary)"
            strokeOpacity={0.22}
            strokeWidth={1}
          />
          <AxisSquiggleX x={dGeo.break1X} y={baseY} />
          {dGeo.break2X !== null && <AxisSquiggleX x={dGeo.break2X} y={baseY} />}
          <AxisSquiggleY x={padL} y={dGeo.break1Y} />
          {dGeo.break2Y !== null && <AxisSquiggleY x={padL} y={dGeo.break2Y} />}
        </svg>
      </div>
    </section>
  );
}
