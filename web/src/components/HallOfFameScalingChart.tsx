import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { Download } from "@/components/icons";
import { Sub, Sup } from "@/components/MathText";
import { isStagingEnvironment } from "@/components/StagingBanner";
import { formatCompactDurationMs, formatDurationMs, formatExactDurationMs } from "@/lib/format";
import { CURVE_PRESENTATION } from "@/lib/humanCopy";
import {
  computeTextBox,
  estimateLabelWidth,
  placeChartLabels,
  selectNonOverlappingTicks,
  spreadLightBubbles,
  type LabelInput,
  type PlacedLabel,
  type Rect,
} from "@/lib/chartLabelLayout";

const DangerZoneExportStudio = lazy(() =>
  import("@/components/DangerZoneExportStudio").then((m) => ({
    default: m.DangerZoneExportStudio,
  }))
);
import type { HallOfFameCurveRecord, LeaderboardEntry } from "@/lib/api";
import {
  evaluatePredictedZone,
  expectedLogSec,
  LOG10_2,
  RATE_REF_OPS_PER_SEC,
  type PredictedZoneRegime,
} from "@/lib/predictedZone";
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
  sectionId?: string;
  onTrackChange?: (track: CurveTrack) => void;
}

type TimeBasis = "elapsed" | "compute";

const SEC_PER_YEAR = 31_557_600;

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
  regime: PredictedZoneRegime;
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
  preDepthY: (x: number) => number;
  preLowerY: (x: number) => number;
  conePath: string;
  coneUpperPath: string;
  coneLowerPath: string;
  precompPath: string;
  precompLowerPath: string;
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
  preApronStart: number;
  preApronEnd: number;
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
    preApronStart,
    preApronEnd,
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

  // Smooth linear narrowing cone centered on the straight reference ray,
  // plus a flush widening straight-line precomputation frontier apron beneath it.
  const coneSpan = Math.max(1, xEnd - padL);
  const coneHalfY = (x: number): number => {
    const t = Math.max(0, Math.min(1, (x - padL) / coneSpan));
    return coneHalfStart * (1 - t) + coneHalfEnd * t;
  };
  const preDepthY = (x: number): number => {
    const t = Math.max(0, Math.min(1, (x - padL) / coneSpan));
    return preApronStart * (1 - t) + preApronEnd * t;
  };
  const preLowerY = (x: number): number => yRef(x) + coneHalfY(x) + preDepthY(x);

  const u0 = yRef(padL) - coneHalfY(padL);
  const u1 = yRef(xEnd) - coneHalfY(xEnd);
  const l0 = yRef(padL) + coneHalfY(padL);
  const l1 = yRef(xEnd) + coneHalfY(xEnd);
  const pl0 = l0 + preDepthY(padL);
  const pl1 = l1 + preDepthY(xEnd);
  const c0 = yRef(padL);
  const c1 = yRef(xEnd);

  const conePath = `M ${padL.toFixed(1)},${u0.toFixed(1)} L ${xEnd.toFixed(1)},${u1.toFixed(1)} L ${xEnd.toFixed(1)},${l1.toFixed(1)} L ${padL.toFixed(1)},${l0.toFixed(1)} Z`;
  const coneUpperPath = `M ${padL.toFixed(1)},${u0.toFixed(1)} L ${xEnd.toFixed(1)},${u1.toFixed(1)}`;
  const coneLowerPath = `M ${padL.toFixed(1)},${l0.toFixed(1)} L ${xEnd.toFixed(1)},${l1.toFixed(1)}`;
  const precompPath = `M ${padL.toFixed(1)},${l0.toFixed(1)} L ${xEnd.toFixed(1)},${l1.toFixed(1)} L ${xEnd.toFixed(1)},${pl1.toFixed(1)} L ${padL.toFixed(1)},${pl0.toFixed(1)} Z`;
  const precompLowerPath = `M ${padL.toFixed(1)},${pl0.toFixed(1)} L ${xEnd.toFixed(1)},${pl1.toFixed(1)}`;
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
    preDepthY,
    preLowerY,
    conePath,
    coneUpperPath,
    coneLowerPath,
    precompPath,
    precompLowerPath,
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
      <path d={p1} fill="none" stroke="var(--ink-muted)" strokeWidth={compact ? 0.9 : 1} strokeLinecap="round" />
      <path d={p2} fill="none" stroke="var(--ink-muted)" strokeWidth={compact ? 0.9 : 1} strokeLinecap="round" />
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
      <path d={p1} fill="none" stroke="var(--ink-muted)" strokeWidth={compact ? 0.9 : 1} strokeLinecap="round" />
      <path d={p2} fill="none" stroke="var(--ink-muted)" strokeWidth={compact ? 0.9 : 1} strokeLinecap="round" />
    </g>
  );
}

/**
 * Unified vertical double-wave squiggle slicing cleanly across both the cold-start
 * cone and the flush precomputation frontier apron at a scale jump. Stays strictly
 * within `cx ± 5px` so it aligns dead-center with AxisSquiggleX and never drifts
 * horizontally into nearby curve labels or the Production Use Line.
 */
function CorridorSquiggle({
  cx,
  yTop,
  ySeam,
  yBot,
  compact = false,
}: {
  cx: number;
  yTop: number;
  ySeam: number;
  yBot: number;
  compact?: boolean;
}) {
  const over = compact ? 3.5 : 5.0;
  const top = yTop - over;
  const bot = yBot + over;
  const span = Math.max(12, bot - top);
  const amp = compact ? 1.5 : 2.1;
  const gap = compact ? 4.0 : 5.6;
  const periods = Math.max(1.5, span / (compact ? 26 : 36));
  const steps = 36;

  const leftAll: Array<[number, number]> = [];
  const rightAll: Array<[number, number]> = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const y = top + t * span;
    const dx = Math.sin(t * Math.PI * 2 * periods) * amp;
    leftAll.push([cx - gap / 2 + dx, y]);
    rightAll.push([cx + gap / 2 + dx, y]);
  }

  const maskPath =
    "M " +
    leftAll.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" L ") +
    " L " +
    [...rightAll]
      .reverse()
      .map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`)
      .join(" L ") +
    " Z";

  // Split continuous wave strokes cleanly at the cone/precomp seam (ySeam)
  const splitAt = (pts: Array<[number, number]>) => {
    const upper: Array<[number, number]> = [];
    const lower: Array<[number, number]> = [];
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      if (p[1] <= ySeam) {
        upper.push(p);
      } else {
        if (lower.length === 0 && upper.length > 0) {
          const prev = upper[upper.length - 1];
          const frac = (ySeam - prev[1]) / Math.max(1e-6, p[1] - prev[1]);
          const sx = prev[0] + frac * (p[0] - prev[0]);
          const seamPt: [number, number] = [sx, ySeam];
          upper.push(seamPt);
          lower.push(seamPt);
        }
        lower.push(p);
      }
    }
    const toD = (arr: Array<[number, number]>) =>
      arr.length >= 2
        ? "M " + arr.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" L ")
        : "";
    return { upperD: toD(upper), lowerD: toD(lower) };
  };

  const leftSplit = splitAt(leftAll);
  const rightSplit = splitAt(rightAll);
  const sw = compact ? 0.9 : 1.05;

  return (
    <g>
      <path d={maskPath} fill="var(--bg-paper)" />
      {leftSplit.upperD && (
        <path
          d={leftSplit.upperD}
          fill="none"
          stroke="var(--accent-oxblood)"
          strokeOpacity={0.56}
          strokeWidth={sw}
          strokeLinecap="round"
        />
      )}
      {rightSplit.upperD && (
        <path
          d={rightSplit.upperD}
          fill="none"
          stroke="var(--accent-oxblood)"
          strokeOpacity={0.56}
          strokeWidth={sw}
          strokeLinecap="round"
        />
      )}
      {leftSplit.lowerD && (
        <path
          d={leftSplit.lowerD}
          fill="none"
          stroke="var(--accent-ochre)"
          strokeOpacity={0.54}
          strokeWidth={sw}
          strokeLinecap="round"
        />
      )}
      {rightSplit.lowerD && (
        <path
          d={rightSplit.lowerD}
          fill="none"
          stroke="var(--accent-ochre)"
          strokeOpacity={0.54}
          strokeWidth={sw}
          strokeLinecap="round"
        />
      )}
    </g>
  );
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
  sectionId,
  onTrackChange,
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
  const { plotted, unbrokenClusters, hasFourQ, hasHighMarginPrime, hasHighSteppingPairing, hasHighMarginPairing } = useMemo(() => {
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
      const regime = evaluatePredictedZone(
        bits,
        best.sec * 1000,
        isPairing ? "pairing" : "prime"
      ).regime;

      solvedItems.push({
        curveId: meta.id,
        label: shortLabel(meta.id),
        bits,
        accent: CURVE_PRESENTATION[meta.id].accent,
        bestSec: best.sec,
        bestEntry: best.entry,
        otherSecs: timed.slice(1).map((t) => t.sec),
        regime,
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
          : bits <= 150
            ? "B"
            : "C"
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
      hasHighMarginPairing: trackCurves.some((c) => c.effectiveSecurityBits >= 160),
    };
  }, [trackCurves, recordsById, effectiveBasis, isPairing]);

  // Live sub-generic pairing shortcut callout on Prime track: MNT4-126 (126-bit subgroup = 63-bit rho, solved via k=4 GF(p^4) NFS)
  const mnt4Shortcut = useMemo(() => {
    if (isPairing) return null;
    const rec = recordsById.get("mnt4-126");
    if (!rec || rec.totalSolves === 0) return null;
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
    if (timed.length === 0) return null;
    timed.sort((a, b) => a.sec - b.sec);
    const best = timed[0];
    return {
      id: "mnt4-126-shortcut",
      curveId: "mnt4-126" as CurveId,
      bits: 63,
      bestSec: best.sec,
      bestEntry: best.entry,
      durationLabel:
        effectiveBasis === "compute"
          ? formatExactDurationMs(Math.round(best.sec * 1000))
          : formatCompactDurationMs(Math.round(best.sec * 1000)),
      accent: "var(--accent-crimson)",
    };
  }, [isPairing, recordsById, effectiveBasis]);

  // Unique bit levels across the entire track for crisp non-overlapping X ticks.
  // Kept strictly before the empty-data early return so hook order never changes when records load async.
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
        c.id === "bls12-184" ||
        c.id === "bn-128" ||
        c.id === "mnt4-298" ||
        c.id === "bls12-256" ||
        c.id === "bn254" ||
        c.id === "bls12-381" ||
        c.id === "bls24-509";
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
      ? hasHighMarginPairing
        ? { b0: 30, b1: 106, x0: padL, x1: 636 }
        : { b0: 30, b1: 106, x0: padL, x1: 734 }
      : hasHighMarginPrime
        ? { b0: 36, b1: 103, x0: padL, x1: 560 }
        : { b0: 36, b1: 103, x0: padL, x1: 604 },
    segB: isPairing
      ? hasHighMarginPairing
        ? { b0: 112, b1: 136, x0: 662, x1: 774 }
        : { b0: 112, b1: 142, x0: 760, x1: w - padR }
      : hasHighMarginPrime
        ? { b0: hasFourQ ? 117 : 120, b1: 137, x0: 586, x1: 696 }
        : { b0: hasFourQ ? 117 : 120, b1: 140, x0: 630, x1: 746 },
    segC: isPairing
      ? hasHighMarginPairing
        ? { b0: 168, b1: 204, x0: 800, x1: w - padR }
        : null
      : hasHighMarginPrime
        ? { b0: 178, b1: 274, x0: 722, x1: w - padR }
        : { b0: 174, b1: 214, x0: 772, x1: w - padR },
    yMinLog: isPairing ? Y_MIN_LOG_PAIRING : Y_MIN_LOG_PRIME,
    prodLineBits: isPairing ? (hasHighSteppingPairing ? 93 : 82) : hasFourQ ? 119 : 122,
    prodLineSeg: isPairing ? "A" : "B",
    coneHalfStart: 27,
    coneHalfEnd: 6.5,
    preApronStart: Math.max(11, Math.round((baseY - padT) * 0.038)),
    preApronEnd: Math.max(48, Math.round((baseY - padT) * 0.178)),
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
      ? [
          { label: "10¹⁸ yr", log: Math.log10(SEC_PER_YEAR) + 18, seg: "B" as const },
          ...(hasHighMarginPairing
            ? [{ label: "10³⁶ yr", log: Math.log10(SEC_PER_YEAR) + 36, seg: "C" as const }]
            : []),
        ]
      : [
          { label: "10¹⁹ yr", log: Math.log10(SEC_PER_YEAR) + 19, seg: "B" as const },
          { label: "10³⁸ yr", log: Math.log10(SEC_PER_YEAR) + 38, seg: "C" as const },
          ...(hasHighMarginPrime
            ? [{ label: "10⁵⁹ yr", log: Math.log10(SEC_PER_YEAR) + 59, seg: "C" as const }]
            : []),
        ]),
  ];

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

  // Hover / active readout state (supports solved curves, projected unbroken clusters, and MNT4-126 shortcut)
  const activeShortcut =
    mnt4Shortcut && hoveredId === mnt4Shortcut.id ? mnt4Shortcut : null;
  const activeSolved =
    !activeShortcut && hoveredId ? plotted.find((p) => p.curveId === hoveredId) ?? null : null;
  const activeUnbroken =
    !activeShortcut && !activeSolved && hoveredId
      ? unbrokenClusters.find((u) => u.id === hoveredId) ?? null
      : null;
  const defaultSolved = !activeShortcut && !activeSolved && !activeUnbroken ? plotted[plotted.length - 1] : null;
  const shownSolved = activeSolved ?? defaultSolved;
  const activeId: string | null = activeShortcut?.id ?? activeUnbroken?.id ?? shownSolved?.curveId ?? null;

  const accentById = new Map<string, string>([
    ...plotted.map((p) => [p.curveId, p.accent] as const),
    ...unbrokenClusters.map((u) => [u.id, u.accent] as const),
    ...(mnt4Shortcut ? [[mnt4Shortcut.id, mnt4Shortcut.accent] as const] : []),
  ]);

  // Corridor annotations placed cleanly in open space above the cold-start cone
  // and below the widening precomputation frontier apron.
  const bandLabelText = "Cold-start generic scaling";
  const mBandLabelText = "Cold-start scaling";
  const dBandLabelBits = 74;
  const dBandLabelAnchorX = xOf(dBandLabelBits);
  const dBandLabelX = dBandLabelAnchorX - 8;
  const dBandLabelY = dGeo.yRef(dBandLabelAnchorX) - dGeo.coneHalfY(dBandLabelAnchorX) - 10;

  const preLabelText = "Precomputation frontier";
  const mPreLabelText = "Precomp frontier";
  const dPreLabelX = xOf(isPairing ? 70 : 78);
  const dPreLabelY = Math.min(baseY - 14, dGeo.preLowerY(dPreLabelX) + 15);
  const dP160FadeFrac = Math.max(0.15, Math.min(0.7, (xOf(80) - padL) / Math.max(1, w - padR - padL)));

  // Desktop fixed obstacles for collision-free label placement
  const desktopFixedObstacles: Rect[] = [
    computeTextBox(dBandLabelX, dBandLabelY, "end", estimateLabelWidth(bandLabelText, 11), 11),
    computeTextBox(dPreLabelX, dPreLabelY, "start", estimateLabelWidth(preLabelText, 10.5), 10.5),
    computeTextBox(
      dProdLineX + 6,
      padT + 11.5,
      "start",
      estimateLabelWidth("Production use line", 11),
      11
    ),
    // Keep curve labels clear of the vertical Production Use Line itself
    {
      left: dProdLineX - 3.5,
      right: dProdLineX + 3.5,
      top: padT,
      bottom: baseY,
    },
    // Keep labels clear of the unified vertical corridor squiggles (spanning cone + precomp apron)
    {
      left: dGeo.break1X - 9,
      right: dGeo.break1X + 9,
      top: dGeo.break1Y - dGeo.coneHalfY(dGeo.break1X) - 8,
      bottom: dGeo.preLowerY(dGeo.break1X) + 8,
    },
    ...(dGeo.break2X !== null && dGeo.break2Y !== null
      ? [
          {
            left: dGeo.break2X - 9,
            right: dGeo.break2X + 9,
            top: dGeo.break2Y - dGeo.coneHalfY(dGeo.break2X) - 8,
            bottom: dGeo.preLowerY(dGeo.break2X) + 8,
          },
        ]
      : []),
  ];

  const desktopLabelInputs: LabelInput[] = [
    ...plotted.map((p) => {
      const cx = xOf(p.bits);
      return {
        id: p.curveId,
        text: compactPlotLabel(p.curveId),
        cx,
        cy: yOfSec(p.bestSec),
        dotRadius: 5.0,
        fontSize: 10,
        priority: 2,
        preferSide: "above" as const,
        ...(cx > dProdLineX ? { minLeft: dProdLineX + 5 } : { maxRight: dProdLineX - 5 }),
      };
    }),
    ...unbrokenClusters.map((u, idx) => {
      const cx = xOf(u.bits);
      const cy = yOfLog(u.logSec, u.seg);
      const preferBelow =
        cy < padT + 22 || u.bits === 126 || u.bits === 185 || u.bits === 192 || u.bits === 261 || (u.seg === "A" && idx % 2 === 0);
      return {
        id: u.id,
        text: u.plotLabel,
        cx,
        cy,
        dotRadius: 4.0,
        fontSize: 9,
        priority: u.seg === "A" ? 1 : 2,
        preferSide: (preferBelow ? "below" : "above") as "above" | "below",
        ...(cx > dProdLineX ? { minLeft: dProdLineX + 5 } : { maxRight: dProdLineX - 5 }),
      };
    }),
    ...(mnt4Shortcut
      ? [
          {
            id: mnt4Shortcut.id,
            text: `MNT4-126 (k=4 NFS · ${mnt4Shortcut.durationLabel})`,
            cx: xOf(mnt4Shortcut.bits),
            cy: yOfSec(mnt4Shortcut.bestSec),
            dotRadius: 6.2,
            fontSize: 9.5,
            priority: 3,
            preferSide: "below" as const,
            maxRight: dProdLineX - 5,
          },
        ]
      : []),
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
      ? hasHighMarginPairing
        ? { b0: 30, b1: 106, x0: mPadL, x1: 224 }
        : { b0: 30, b1: 106, x0: mPadL, x1: 264 }
      : hasHighMarginPrime
        ? { b0: 36, b1: 103, x0: mPadL, x1: 206 }
        : { b0: 36, b1: 103, x0: mPadL, x1: 220 },
    segB: isPairing
      ? hasHighMarginPairing
        ? { b0: 112, b1: 136, x0: 238, x1: 278 }
        : { b0: 112, b1: 142, x0: 278, x1: mw - mPadR }
      : hasHighMarginPrime
        ? { b0: hasFourQ ? 117 : 120, b1: 137, x0: 220, x1: 256 }
        : { b0: hasFourQ ? 117 : 120, b1: 140, x0: 234, x1: 274 },
    segC: isPairing
      ? hasHighMarginPairing
        ? { b0: 168, b1: 204, x0: 292, x1: mw - mPadR }
        : null
      : hasHighMarginPrime
        ? { b0: 178, b1: 274, x0: 270, x1: mw - mPadR }
        : { b0: 174, b1: 214, x0: 288, x1: mw - mPadR },
    yMinLog: isPairing ? Y_MIN_LOG_PAIRING : Y_MIN_LOG_PRIME,
    prodLineBits: isPairing ? (hasHighSteppingPairing ? 93 : 82) : hasFourQ ? 119 : 122,
    prodLineSeg: isPairing ? "A" : "B",
    coneHalfStart: 19,
    coneHalfEnd: 4.8,
    preApronStart: Math.max(8, Math.round((mBaseY - mPadT) * 0.038)),
    preApronEnd: Math.max(32, Math.round((mBaseY - mPadT) * 0.178)),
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
  const mPreLabelX = Math.min(
    mxOf(isPairing ? 68 : 74),
    (isPairing ? mProdLineX : mGeo.break1X) - estimateLabelWidth(mPreLabelText, 8.5) - 6
  );
  const mPreLabelY = Math.min(mBaseY - 12, mGeo.preLowerY(mPreLabelX) + 12);
  const mP160FadeFrac = Math.max(0.15, Math.min(0.7, (mxOf(80) - mPadL) / Math.max(1, mw - mPadR - mPadL)));

  const mobileFixedObstacles: Rect[] = [
    computeTextBox(mBandLabelX, mBandLabelY, "end", estimateLabelWidth(mBandLabelText, 9), 9),
    computeTextBox(mPreLabelX, mPreLabelY, "start", estimateLabelWidth(mPreLabelText, 8.5), 8.5),
    computeTextBox(
      mProdLineX - 4,
      mPadT + 9,
      "end",
      estimateLabelWidth("Production use line", 9),
      9
    ),
    {
      left: mProdLineX - 2.5,
      right: mProdLineX + 2.5,
      top: mPadT,
      bottom: mBaseY,
    },
    {
      left: mGeo.break1X - 7,
      right: mGeo.break1X + 7,
      top: mGeo.break1Y - mGeo.coneHalfY(mGeo.break1X) - 6,
      bottom: mGeo.preLowerY(mGeo.break1X) + 6,
    },
    ...(mGeo.break2X !== null && mGeo.break2Y !== null
      ? [
          {
            left: mGeo.break2X - 7,
            right: mGeo.break2X + 7,
            top: mGeo.break2Y - mGeo.coneHalfY(mGeo.break2X) - 6,
            bottom: mGeo.preLowerY(mGeo.break2X) + 6,
          },
        ]
      : []),
  ];

  const mobileLabelInputs: LabelInput[] = [
    ...plotted.map((p) => {
      const cx = mxOf(p.bits);
      return {
        id: p.curveId,
        text: compactPlotLabel(p.curveId),
        cx,
        cy: myOfSec(p.bestSec),
        dotRadius: 4.3,
        fontSize: 9,
        priority: 2,
        preferSide: "above" as const,
        ...(cx > mProdLineX ? { minLeft: mProdLineX + 3.5 } : { maxRight: mProdLineX - 3.5 }),
      };
    }),
    ...unbrokenClusters.map((u, idx) => {
      const cx = mxOf(u.bits);
      const cy = myOfLog(u.logSec, u.seg);
      const preferBelow =
        cy < mPadT + 20 || u.bits === 126 || u.bits === 185 || u.bits === 192 || u.bits === 261 || (u.seg === "A" && idx % 2 === 0);
      return {
        id: u.id,
        text: u.mobilePlotLabel,
        cx,
        cy,
        dotRadius: 3.3,
        fontSize: 8,
        priority: u.seg === "A" ? 1 : 2,
        preferSide: (preferBelow ? "below" : "above") as "above" | "below",
        ...(cx > mProdLineX ? { minLeft: mProdLineX + 3.5 } : { maxRight: mProdLineX - 3.5 }),
      };
    }),
    ...(mnt4Shortcut
      ? [
          {
            id: mnt4Shortcut.id,
            text: "MNT4-126 (k=4)",
            cx: mxOf(mnt4Shortcut.bits),
            cy: myOfSec(mnt4Shortcut.bestSec),
            dotRadius: 5.0,
            fontSize: 8,
            priority: 3,
            preferSide: "below" as const,
            maxRight: mProdLineX - 3.5,
          },
        ]
      : []),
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
      id={sectionId}
      aria-labelledby="hof-scaling-heading"
      data-testid="hof-scaling-chart"
      className="pt-4 space-y-3 scroll-mt-20"
    >
      {/* Steady 920px editorial rail header & controls matching TelemetryHeader/Footer */}
      <div className="mx-auto w-full max-w-[920px] px-5 sm:px-8 space-y-2.5">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <div className="space-y-0.5">
          <h2
            id="hof-scaling-heading"
            className="font-editorial text-[22px] font-medium tracking-[-0.015em] text-ink leading-tight"
          >
            Observed breaks vs. generic scaling
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs min-w-0 max-w-full sm:shrink-0">
          {onTrackChange && (
            <div
              role="group"
              aria-label="Chart curve track"
              className="inline-flex items-center gap-3"
            >
              <button
                type="button"
                data-testid="scaling-track-prime"
                onClick={() => onTrackChange("prime")}
                className={`pb-0.5 border-b transition-colors cursor-pointer ${
                  !isPairing
                    ? "border-oxblood text-ink font-semibold"
                    : "border-transparent text-ink-muted hover:text-ink"
                }`}
              >
                Prime
              </button>
              <button
                type="button"
                data-testid="scaling-track-pairing"
                onClick={() => onTrackChange("pairing")}
                className={`pb-0.5 border-b transition-colors cursor-pointer ${
                  isPairing
                    ? "border-oxblood text-ink font-semibold"
                    : "border-transparent text-ink-muted hover:text-ink"
                }`}
              >
                Pairing
              </button>
            </div>
          )}
          {onTrackChange && hasComputeData && (
            <span aria-hidden="true" className="hidden sm:inline-block h-3 w-px bg-ink/16" />
          )}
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
          {(onTrackChange || hasComputeData) && (
            <span aria-hidden="true" className="hidden sm:inline-block h-3 w-px bg-ink/16" />
          )}
          <button
            type="button"
            onClick={() => setExportOpen((open) => !open)}
            aria-expanded={exportOpen}
            className={`inline-flex items-center gap-1.5 pb-0.5 border-b transition-colors cursor-pointer ${
              exportOpen
                ? "border-oxblood text-oxblood font-semibold"
                : "border-ink/24 text-ink-secondary hover:border-oxblood hover:text-oxblood"
            }`}
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{exportOpen ? "Close export" : "Export plate"}</span>
          </button>
        </div>
      </div>

      {exportOpen && (
        <Suspense fallback={null}>
          <DangerZoneExportStudio
            track={track}
            recordsById={recordsById}
            basis={effectiveBasis}
            onClose={() => setExportOpen(false)}
          />
        </Suspense>
      )}

      {/* Quiet single-line readout + whisper key for filled vs hollow bubbles */}
      {(activeShortcut || shownSolved || activeUnbroken) && (
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-xs text-ink-secondary border-t border-ink/12 pt-2 tabular">
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            {activeShortcut ? (
              <>
                <button
                  type="button"
                  onClick={() => onOpenCurve?.(activeShortcut.curveId)}
                  className="font-semibold text-crimson hover:underline underline-offset-2 cursor-pointer"
                >
                  MNT4-126
                </button>
                <span className="text-ink-faint">·</span>
                <span className="text-ink-secondary">
                  63b rho vs.{" "}
                  <span
                    className="font-semibold text-crimson"
                    title={
                      effectiveBasis === "compute"
                        ? `Self-reported compute: ${formatExactDurationMs(Math.round(activeShortcut.bestSec * 1000))}`
                        : `Elapsed since 00:00 UTC: ${formatDurationMs(Math.round(activeShortcut.bestSec * 1000))}`
                    }
                  >
                    {activeShortcut.durationLabel}
                  </span>{" "}
                  via k=4 GF(p<Sup>4</Sup>) NFS
                </span>
                <span className="text-ink-faint">·</span>
                <span className="text-ink">{activeShortcut.bestEntry.handle}</span>
              </>
            ) : activeUnbroken ? (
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
                  title={
                    effectiveBasis === "compute"
                      ? `Self-reported compute: ${formatExactDurationMs(Math.round(shownSolved.bestSec * 1000))}`
                      : `Elapsed since 00:00 UTC: ${formatDurationMs(Math.round(shownSolved.bestSec * 1000))}`
                  }
                >
                  {effectiveBasis === "compute"
                    ? formatExactDurationMs(Math.round(shownSolved.bestSec * 1000))
                    : formatCompactDurationMs(Math.round(shownSolved.bestSec * 1000))}
                </span>
                <span>by {shownSolved.bestEntry.handle}</span>
                {shownSolved.regime === "subgeneric" && (
                  <span className="font-semibold text-crimson">· below precomputation frontier</span>
                )}
                {shownSolved.regime === "precomp" && (
                  <span className="font-semibold text-ochre">· precomputation frontier</span>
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
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block h-2 w-3 bg-ochre/15 border-b border-dotted border-ochre/65" />
              <span>Precomputation</span>
            </span>
            {mnt4Shortcut && (
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-2 w-2 rotate-45 bg-crimson" />
                <span>Pairing shortcut (MNT4-126)</span>
              </span>
            )}
          </div>
        </div>
      )}
      </div>

      {/* Breakout 1280px SVG plate */}
      <div className="mx-auto w-full max-w-[1280px] px-5 sm:px-8">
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
            {!isPairing && (
              <>
                <linearGradient
                  id="hof-precomp-fill-m-prime"
                  gradientUnits="userSpaceOnUse"
                  x1={mPadL}
                  y1={0}
                  x2={mw - mPadR}
                  y2={0}
                >
                  <stop offset="0%" stopColor="var(--accent-ochre)" stopOpacity={0.064} />
                  <stop offset={`${(mP160FadeFrac * 100).toFixed(1)}%`} stopColor="var(--accent-ochre)" stopOpacity={0.064} />
                  <stop offset={`${(Math.min(1, mP160FadeFrac + 0.18) * 100).toFixed(1)}%`} stopColor="var(--accent-ochre)" stopOpacity={0.042} />
                  <stop offset="100%" stopColor="var(--accent-ochre)" stopOpacity={0.036} />
                </linearGradient>
                <linearGradient
                  id="hof-precomp-rail-m-prime"
                  gradientUnits="userSpaceOnUse"
                  x1={mPadL}
                  y1={0}
                  x2={mw - mPadR}
                  y2={0}
                >
                  <stop offset="0%" stopColor="var(--accent-ochre)" stopOpacity={0.44} />
                  <stop offset={`${(mP160FadeFrac * 100).toFixed(1)}%`} stopColor="var(--accent-ochre)" stopOpacity={0.44} />
                  <stop offset={`${(Math.min(1, mP160FadeFrac + 0.16) * 100).toFixed(1)}%`} stopColor="var(--accent-ochre)" stopOpacity={0.18} />
                  <stop offset="100%" stopColor="var(--accent-ochre)" stopOpacity={0.14} />
                </linearGradient>
              </>
            )}
          </defs>

          {/* Left Y-axis spine */}
          <line
            x1={mPadL}
            y1={mPadT}
            x2={mPadL}
            y2={mBaseY}
            stroke="var(--ink-primary)"
            strokeOpacity={0.13}
            strokeWidth={0.85}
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
                  strokeOpacity={tick.strong ? 0.12 : 0.055}
                  strokeWidth={tick.strong ? 0.95 : 0.85}
                />
                <text
                  x={mPadL - 6}
                  y={y + 3.1}
                  textAnchor="end"
                  fill="var(--ink-muted)"
                  fontSize="9"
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
                  strokeOpacity={t.isSolved ? 0.05 : 0.024}
                  strokeWidth={0.85}
                />
                <line
                  x1={x}
                  y1={mBaseY}
                  x2={x}
                  y2={mBaseY + 3}
                  stroke="var(--ink-primary)"
                  strokeOpacity={0.24}
                  strokeWidth={0.85}
                />
                <text
                  x={x}
                  y={mBaseY + 12.5}
                  textAnchor="middle"
                  fill={t.isSolved ? "var(--ink-body)" : "var(--ink-muted)"}
                  fontSize="9"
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
            {isPairing ? "Effective security work (log" : "Pollard's rho work (log"}
            <tspan baselineShift="sub" fontSize="72%">2</tspan>)
          </text>

          {/* Continuous straight-line reference + smooth narrowing cold-start cone + flush precomputation frontier apron */}
          <g clipPath={`url(#hof-clip-m-${track})`}>
            <path
              d={mGeo.precompPath}
              fill={isPairing ? "var(--accent-ochre)" : "url(#hof-precomp-fill-m-prime)"}
              fillOpacity={isPairing ? 0.064 : 1}
            />
            <path
              d={mGeo.precompLowerPath}
              fill="none"
              stroke={isPairing ? "var(--accent-ochre)" : "url(#hof-precomp-rail-m-prime)"}
              strokeOpacity={isPairing ? 0.44 : 1}
              strokeDasharray="2 3"
              strokeWidth={0.85}
            />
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
              strokeOpacity={0.22}
              strokeWidth={0.85}
            />
            <path
              d={mGeo.refPath}
              fill="none"
              stroke="var(--accent-oxblood)"
              strokeOpacity={0.48}
              strokeDasharray="3 3"
              strokeWidth={1.05}
            />
            <CorridorSquiggle
              cx={mGeo.break1X}
              yTop={mGeo.break1Y - mGeo.coneHalfY(mGeo.break1X)}
              ySeam={mGeo.break1Y + mGeo.coneHalfY(mGeo.break1X)}
              yBot={mGeo.preLowerY(mGeo.break1X)}
              compact
            />
            {mGeo.break2X !== null && mGeo.break2Y !== null && (
              <CorridorSquiggle
                cx={mGeo.break2X}
                yTop={mGeo.break2Y - mGeo.coneHalfY(mGeo.break2X)}
                ySeam={mGeo.break2Y + mGeo.coneHalfY(mGeo.break2X)}
                yBot={mGeo.preLowerY(mGeo.break2X)}
                compact
              />
            )}
          </g>

          <text
            x={mBandLabelX}
            y={mBandLabelY}
            textAnchor="end"
            fill="var(--accent-oxblood)"
            fillOpacity={0.82}
            fontSize="9"
            fontStyle="italic"
            fontFamily="Newsreader, Georgia, serif"
          >
            {mBandLabelText}
          </text>

          <text
            x={mPreLabelX}
            y={mPreLabelY}
            textAnchor="start"
            fill="var(--accent-ochre)"
            fillOpacity={0.92}
            fontSize="8.5"
            fontStyle="italic"
            fontFamily="Newsreader, Georgia, serif"
          >
            {mPreLabelText}
          </text>

          {/* Production use line */}
          <g>
            <line
              x1={mProdLineX}
              y1={mPadT}
              x2={mProdLineX}
              y2={mBaseY}
              stroke="var(--accent-prod-line)"
              strokeOpacity={0.52}
              strokeDasharray="3 3"
              strokeWidth={1}
            />
            <text
              x={mProdLineX - 4}
              y={mPadT + 9}
              textAnchor="end"
              fill="var(--accent-prod-line)"
              fontSize="9"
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
                strokeOpacity={isSelected ? 0.68 : 0.32}
                strokeWidth={0.85}
                strokeLinecap="round"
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
                fontSize="8"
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
                  fontSize="9"
                  fontWeight={isSelected ? 700 : 600}
                  fontFamily="Archivo, sans-serif"
                  className="cursor-pointer"
                  onClick={() => setHoveredId(p.curveId)}
                >
                  {compactPlotLabel(p.curveId)}
                </text>
              );
            })}

          {/* MNT4-126 sub-generic pairing shortcut drop stem + filled crimson diamond (mobile) */}
          {mnt4Shortcut && (() => {
            const cx = mxOf(mnt4Shortcut.bits);
            const cy = myOfSec(mnt4Shortcut.bestSec);
            const refY = mGeo.yRef(cx);
            const isSelected = activeId === mnt4Shortcut.id;
            const dr = isSelected ? 5.0 : 4.2;
            const placed = mobilePlacedById.get(mnt4Shortcut.id);
            return (
              <g
                className="cursor-pointer"
                onClick={() => setHoveredId(mnt4Shortcut.id)}
              >
                <line
                  x1={cx}
                  y1={refY}
                  x2={cx}
                  y2={cy}
                  stroke="var(--accent-crimson)"
                  strokeOpacity={0.65}
                  strokeDasharray="2.5 2.5"
                  strokeWidth={1.05}
                />
                <circle
                  cx={cx}
                  cy={refY}
                  r={2.2}
                  fill="var(--bg-paper)"
                  stroke="var(--accent-crimson)"
                  strokeWidth={1.1}
                />
                <circle cx={cx} cy={cy} r={12} fill="transparent" />
                <polygon
                  points={`${cx},${cy - dr} ${cx + dr},${cy} ${cx},${cy + dr} ${cx - dr},${cy}`}
                  fill="var(--accent-crimson)"
                  stroke="var(--bg-paper)"
                  strokeWidth={1.4}
                />
                <text
                  x={placed?.x ?? cx}
                  y={placed?.y ?? cy + 12}
                  textAnchor={placed?.textAnchor ?? "middle"}
                  fill="var(--accent-crimson)"
                  stroke="var(--bg-paper)"
                  strokeWidth={2.6}
                  strokeLinejoin="round"
                  paintOrder="stroke"
                  fontSize="8"
                  fontWeight={isSelected ? 700 : 600}
                  fontFamily="Archivo, sans-serif"
                >
                  MNT4-126 (k=4)
                </text>
              </g>
            );
          })()}

          {/* Baseline + squiggle axis breaks */}
          <line
            x1={mPadL}
            y1={mBaseY}
            x2={mw - mPadR}
            y2={mBaseY}
            stroke="var(--ink-primary)"
            strokeOpacity={0.24}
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
            {!isPairing && (
              <>
                <linearGradient
                  id="hof-precomp-fill-d-prime"
                  gradientUnits="userSpaceOnUse"
                  x1={padL}
                  y1={0}
                  x2={w - padR}
                  y2={0}
                >
                  <stop offset="0%" stopColor="var(--accent-ochre)" stopOpacity={0.062} />
                  <stop offset={`${(dP160FadeFrac * 100).toFixed(1)}%`} stopColor="var(--accent-ochre)" stopOpacity={0.062} />
                  <stop offset={`${(Math.min(1, dP160FadeFrac + 0.18) * 100).toFixed(1)}%`} stopColor="var(--accent-ochre)" stopOpacity={0.04} />
                  <stop offset="100%" stopColor="var(--accent-ochre)" stopOpacity={0.034} />
                </linearGradient>
                <linearGradient
                  id="hof-precomp-rail-d-prime"
                  gradientUnits="userSpaceOnUse"
                  x1={padL}
                  y1={0}
                  x2={w - padR}
                  y2={0}
                >
                  <stop offset="0%" stopColor="var(--accent-ochre)" stopOpacity={0.44} />
                  <stop offset={`${(dP160FadeFrac * 100).toFixed(1)}%`} stopColor="var(--accent-ochre)" stopOpacity={0.44} />
                  <stop offset={`${(Math.min(1, dP160FadeFrac + 0.16) * 100).toFixed(1)}%`} stopColor="var(--accent-ochre)" stopOpacity={0.18} />
                  <stop offset="100%" stopColor="var(--accent-ochre)" stopOpacity={0.14} />
                </linearGradient>
              </>
            )}
          </defs>

          {/* Subtle left Y-axis spine */}
          <line
            x1={padL}
            y1={padT}
            x2={padL}
            y2={baseY}
            stroke="var(--ink-primary)"
            strokeOpacity={0.13}
            strokeWidth={0.9}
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
                  strokeOpacity={tick.strong ? 0.12 : tick.minor ? 0.036 : 0.06}
                  strokeWidth={tick.strong ? 0.95 : 0.85}
                />
                {tick.minor ? (
                  <line
                    x1={padL - 3.5}
                    y1={y}
                    x2={padL}
                    y2={y}
                    stroke="var(--ink-primary)"
                    strokeOpacity={0.22}
                    strokeWidth={0.85}
                  />
                ) : (
                  <text
                    x={padL - 8}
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
                  strokeOpacity={t.isSolved ? 0.05 : 0.025}
                  strokeWidth={0.85}
                />
                <line
                  x1={x}
                  y1={baseY}
                  x2={x}
                  y2={baseY + 3.5}
                  stroke="var(--ink-primary)"
                  strokeOpacity={0.24}
                  strokeWidth={0.9}
                />
                <text
                  x={x}
                  y={baseY + 15.5}
                  textAnchor="middle"
                  fill={t.isSolved ? "var(--ink-body)" : "var(--ink-muted)"}
                  fontSize="10"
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
            y={h - 4}
            textAnchor="middle"
            fill="var(--ink-muted)"
            fontSize="11"
            fontFamily="Archivo, sans-serif"
          >
            {isPairing ? "Effective security work (log" : "Pollard's rho work (log"}
            <tspan baselineShift="sub" fontSize="72%">2</tspan>)
          </text>

          {/* Continuous straight-line reference + smooth narrowing cold-start cone + flush precomputation frontier apron */}
          <g clipPath={`url(#hof-clip-d-${track})`}>
            <path
              d={dGeo.precompPath}
              fill={isPairing ? "var(--accent-ochre)" : "url(#hof-precomp-fill-d-prime)"}
              fillOpacity={isPairing ? 0.062 : 1}
            />
            <path
              d={dGeo.precompLowerPath}
              fill="none"
              stroke={isPairing ? "var(--accent-ochre)" : "url(#hof-precomp-rail-d-prime)"}
              strokeOpacity={isPairing ? 0.44 : 1}
              strokeDasharray="2 3"
              strokeWidth={0.95}
            />
            <path d={dGeo.conePath} fill="var(--accent-oxblood)" fillOpacity={0.078} />
            <path
              d={dGeo.coneUpperPath}
              fill="none"
              stroke="var(--accent-oxblood)"
              strokeOpacity={0.2}
              strokeWidth={0.9}
            />
            <path
              d={dGeo.coneLowerPath}
              fill="none"
              stroke="var(--accent-oxblood)"
              strokeOpacity={0.22}
              strokeWidth={0.9}
            />
            <path
              d={dGeo.refPath}
              fill="none"
              stroke="var(--accent-oxblood)"
              strokeOpacity={0.48}
              strokeDasharray="4 3"
              strokeWidth={1.15}
            />
            <CorridorSquiggle
              cx={dGeo.break1X}
              yTop={dGeo.break1Y - dGeo.coneHalfY(dGeo.break1X)}
              ySeam={dGeo.break1Y + dGeo.coneHalfY(dGeo.break1X)}
              yBot={dGeo.preLowerY(dGeo.break1X)}
            />
            {dGeo.break2X !== null && dGeo.break2Y !== null && (
              <CorridorSquiggle
                cx={dGeo.break2X}
                yTop={dGeo.break2Y - dGeo.coneHalfY(dGeo.break2X)}
                ySeam={dGeo.break2Y + dGeo.coneHalfY(dGeo.break2X)}
                yBot={dGeo.preLowerY(dGeo.break2X)}
              />
            )}
          </g>

          {/* Quiet italic corridor labels */}
          <text
            x={dBandLabelX}
            y={dBandLabelY}
            textAnchor="end"
            fill="var(--accent-oxblood)"
            fillOpacity={0.82}
            fontSize="11"
            fontStyle="italic"
            fontFamily="Newsreader, Georgia, serif"
          >
            {bandLabelText}
          </text>

          <text
            x={dPreLabelX}
            y={dPreLabelY}
            textAnchor="start"
            fill="var(--accent-ochre)"
            fillOpacity={0.92}
            fontSize="10.5"
            fontStyle="italic"
            fontFamily="Newsreader, Georgia, serif"
          >
            {preLabelText}
          </text>

          {/* Production use line */}
          <g>
            <line
              x1={dProdLineX}
              y1={padT}
              x2={dProdLineX}
              y2={baseY}
              stroke="var(--accent-prod-line)"
              strokeOpacity={0.52}
              strokeDasharray="3.5 3"
              strokeWidth={1.1}
            />
            <text
              x={dProdLineX + 6}
              y={padT + 11.5}
              fill="var(--accent-prod-line)"
              fontSize="11"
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
                strokeOpacity={isHovered ? 0.68 : 0.32}
                strokeWidth={0.85}
                strokeLinecap="round"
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
                fontSize="9"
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

          {/* MNT4-126 sub-generic pairing shortcut drop stem + filled crimson diamond (desktop) */}
          {mnt4Shortcut && (() => {
            const cx = xOf(mnt4Shortcut.bits);
            const cy = yOfSec(mnt4Shortcut.bestSec);
            const refY = dGeo.yRef(cx);
            const isHovered = activeId === mnt4Shortcut.id;
            const dr = isHovered ? 6.2 : 5.2;
            const placed = desktopPlacedById.get(mnt4Shortcut.id);
            return (
              <g
                className="cursor-pointer"
                onMouseEnter={() => setHoveredId(mnt4Shortcut.id)}
                onMouseLeave={() => setHoveredId(null)}
                onClick={() => onOpenCurve?.(mnt4Shortcut.curveId)}
              >
                <line
                  x1={cx}
                  y1={refY}
                  x2={cx}
                  y2={cy}
                  stroke="var(--accent-crimson)"
                  strokeOpacity={0.65}
                  strokeDasharray="2.5 2.5"
                  strokeWidth={1.15}
                />
                <circle
                  cx={cx}
                  cy={refY}
                  r={2.5}
                  fill="var(--bg-paper)"
                  stroke="var(--accent-crimson)"
                  strokeWidth={1.2}
                />
                <circle cx={cx} cy={cy} r={14} fill="transparent" />
                <polygon
                  points={`${cx},${cy - dr} ${cx + dr},${cy} ${cx},${cy + dr} ${cx - dr},${cy}`}
                  fill="var(--accent-crimson)"
                  stroke="var(--bg-paper)"
                  strokeWidth={1.6}
                />
                <text
                  x={placed?.x ?? cx}
                  y={placed?.y ?? cy + 14}
                  textAnchor={placed?.textAnchor ?? "middle"}
                  fill="var(--accent-crimson)"
                  stroke="var(--bg-paper)"
                  strokeWidth={3.2}
                  strokeLinejoin="round"
                  paintOrder="stroke"
                  fontSize="9.5"
                  fontWeight={isHovered ? 700 : 600}
                  fontFamily="Archivo, sans-serif"
                >
                  {`MNT4-126 (k=4 NFS · ${mnt4Shortcut.durationLabel})`}
                </text>
              </g>
            );
          })()}

          {/* Crisp baseline axis rule + squiggle breaks */}
          <line
            x1={padL}
            y1={baseY}
            x2={w - padR}
            y2={baseY}
            stroke="var(--ink-primary)"
            strokeOpacity={0.24}
            strokeWidth={1}
          />
          <AxisSquiggleX x={dGeo.break1X} y={baseY} />
          {dGeo.break2X !== null && <AxisSquiggleX x={dGeo.break2X} y={baseY} />}
          <AxisSquiggleY x={padL} y={dGeo.break1Y} />
          {dGeo.break2Y !== null && <AxisSquiggleY x={padL} y={dGeo.break2Y} />}
        </svg>
      </div>
      </div>

      {/* Steady 920px one-line archival footnote for the precomputation frontier */}
      <div className="mx-auto w-full max-w-[920px] px-5 sm:px-8">
        <p className="text-[11px] text-ink-muted leading-relaxed">
          {isPairing ? (
            <>
              Light ochre band marks an asymptotic ~2/3-bit precomputation frontier covering
              per-family NFS/FFS individual-log shortcuts and G<Sub>1</Sub> preprocessing across the
              horizon.
            </>
          ) : (
            <>
              Light ochre band marks the balanced generic precomputation bound (T = S = N
              <Sup>1/3</Sup>, ~2/3-bit online work); practical offline preprocessing walls off
              before P-160 (P ≈ 2<Sup>107</Sup>), indicated by the fading dotted rail.
            </>
          )}
        </p>
      </div>
    </section>
  );
}
