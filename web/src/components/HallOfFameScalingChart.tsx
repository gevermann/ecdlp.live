import { useEffect, useMemo, useState } from "react";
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
  recordsById: Map<CurveId, HallOfFameCurveRecord>;
  onOpenCurve?: (curveId: CurveId) => void;
}

type TimeBasis = "elapsed" | "compute";

// Generic algorithm throughput envelope (curve ops/sec or NFS op-equivalent/sec):
// - Upper bound of time: single workstation / GPU (~10^10 ops/s)
// - Reference line: fast multi-GPU rig (~10^12 ops/s)
// - Lower bound of time: large GPU cluster (~10^13 ops/s)
const RATE_SLOW_OPS_PER_SEC = 1e10;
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

interface YSegRange {
  l0: number;
  l1: number;
  y0: number;
  y1: number;
}

function buildPiecewiseX(segA: SegRange, segB: SegRange, segC: SegRange | null) {
  return (bits: number): number => {
    if (bits <= segA.b1) {
      return segA.x0 + ((bits - segA.b0) / (segA.b1 - segA.b0)) * (segA.x1 - segA.x0);
    }
    if (!segC || bits <= segB.b1 + 8) {
      return segB.x0 + ((bits - segB.b0) / (segB.b1 - segB.b0)) * (segB.x1 - segB.x0);
    }
    return segC.x0 + ((bits - segC.b0) / (segC.b1 - segC.b0)) * (segC.x1 - segC.x0);
  };
}

function buildPiecewiseY(yA: YSegRange, yB: YSegRange, yC: YSegRange | null) {
  return (logSec: number, seg: "auto" | "A" | "B" | "C" = "auto"): number => {
    const target =
      seg === "auto"
        ? logSec <= yA.l1 + 1.5
          ? "A"
          : !yC || logSec <= yB.l1 + 4
            ? "B"
            : "C"
        : seg;
    const cfg = target === "A" ? yA : target === "B" ? yB : yC ?? yB;
    return cfg.y0 - ((logSec - cfg.l0) / (cfg.l1 - cfg.l0)) * (cfg.y0 - cfg.y1);
  };
}

function buildBandSvgPaths(
  seg: SegRange,
  ySeg: "A" | "B" | "C",
  xOf: (b: number) => number,
  yOfLog: (l: number, s: "A" | "B" | "C") => number,
  steps: number
) {
  const bs: number[] = [];
  for (let i = 0; i <= steps; i++) {
    bs.push(seg.b0 + ((seg.b1 - seg.b0) * i) / steps);
  }
  const upper = bs.map((b) => [xOf(b), yOfLog(expectedLogSec(b, RATE_SLOW_OPS_PER_SEC), ySeg)]);
  const lower = [...bs]
    .reverse()
    .map((b) => [xOf(b), yOfLog(expectedLogSec(b, RATE_FAST_OPS_PER_SEC), ySeg)]);
  const bandPath =
    `M ${upper.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" L ")} ` +
    `L ${lower.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" L ")} Z`;
  const refPath =
    "M " +
    bs
      .map((b) => `${xOf(b).toFixed(1)},${yOfLog(expectedLogSec(b, RATE_REF_OPS_PER_SEC), ySeg).toFixed(1)}`)
      .join(" L ");
  return { bandPath, refPath };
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

/** Subtle double-wave squiggle bridging the generic scaling corridor across a scale jump. */
function CorridorSquiggle({
  x1,
  y1,
  x2,
  y2,
  compact = false,
}: {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  compact?: boolean;
}) {
  const mx = (x1 + x2) / 2;
  const my = (y1 + y2) / 2;
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len;
  const uy = dy / len;
  const nx = -uy;
  const ny = ux;
  const halfH = compact ? 11 : 16;
  const curve = compact ? 2.8 : 3.8;
  const sep = compact ? 2.8 : 3.7;
  const wave = (offset: number) => {
    const cx = mx + ux * offset;
    const cy = my + uy * offset;
    const ax = cx - nx * halfH;
    const ay = cy - ny * halfH;
    const bx = cx + nx * halfH;
    const by = cy + ny * halfH;
    const c1x = cx - nx * (halfH * 0.35) + ux * curve;
    const c1y = cy - ny * (halfH * 0.35) + uy * curve;
    const c2x = cx + nx * (halfH * 0.35) - ux * curve;
    const c2y = cy + ny * (halfH * 0.35) - uy * curve;
    return `M ${ax.toFixed(1)},${ay.toFixed(1)} C ${c1x.toFixed(1)},${c1y.toFixed(1)} ${c2x.toFixed(1)},${c2y.toFixed(1)} ${bx.toFixed(1)},${by.toFixed(1)}`;
  };
  return (
    <g>
      <line
        x1={x1}
        y1={y1}
        x2={x2}
        y2={y2}
        stroke="var(--accent-oxblood)"
        strokeOpacity={0.28}
        strokeDasharray="2 3"
        strokeWidth={1.1}
      />
      <path
        d={wave(-sep)}
        fill="none"
        stroke="var(--accent-oxblood)"
        strokeOpacity={0.62}
        strokeWidth={1.2}
        strokeLinecap="round"
      />
      <path
        d={wave(sep)}
        fill="none"
        stroke="var(--accent-oxblood)"
        strokeOpacity={0.62}
        strokeWidth={1.2}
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
  recordsById,
  onOpenCurve,
}: HallOfFameScalingChartProps) {
  const [basis, setBasis] = useState<TimeBasis>("elapsed");
  const [hoveredId, setHoveredId] = useState<string | null>(null);

  useEffect(() => {
    setBasis("elapsed");
    setHoveredId(null);
  }, [track]);

  const isPairing = track === "pairing";
  const today = todayUtcDate();
  const trackCurves = useMemo(
    () => (isPairing ? getActivePairingCurves(today) : getActivePrimeCurves(today)),
    [isPairing, today]
  );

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
  const { plotted, unbrokenClusters, hasFourQ, hasHighMarginPrime } = useMemo(() => {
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
      const isOutlier = bits >= 40 && Math.log10(Math.max(best.sec, 1e-4)) < expFastLog - Math.log10(50);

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

      const plotLabel =
        ordered.length === 1
          ? names[0]
          : ordered.length === 2
            ? `${names[0]} · ${names[1]}`
            : `${names[0]} · ${names[1]} · ${names[2]}`;
      const mobilePlotLabel =
        ordered.length === 1 ? names[0] : "P-256 · 256k1";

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
    };
  }, [trackCurves, recordsById, effectiveBasis, isPairing]);

  if (plotted.length === 0) return null;

  // Desktop SVG piecewise geometry (logarithmic down to 1ms, squiggle-extended through production horizon)
  const w = 960;
  const h = 396;
  const padL = 58;
  const padR = 22;
  const padT = 20;
  const padB = 38;
  const baseY = h - padB; // 358

  const dSegA: SegRange = isPairing
    ? { b0: 15, b1: 104, x0: padL, x1: 794 }
    : { b0: 15, b1: 101, x0: padL, x1: 604 };
  const dBreak1X = isPairing ? 810 : 620;
  const dSegB: SegRange = isPairing
    ? { b0: 118, b1: 130, x0: 826, x1: w - padR }
    : { b0: hasFourQ ? 119 : 123, b1: 131, x0: 636, x1: 778 };
  const dBreak2X = 793;
  const dSegC: SegRange | null = isPairing
    ? null
    : hasHighMarginPrime
      ? { b0: 184, b1: 268, x0: 808, x1: w - padR }
      : { b0: 182, b1: 202, x0: 808, x1: w - padR };

  const dYA: YSegRange = isPairing
    ? { l0: -3.35, l1: 19.3, y0: baseY, y1: 96 }
    : { l0: -3.35, l1: 18.4, y0: baseY, y1: 122 };
  const dYBreak1 = isPairing ? 85 : 112;
  const dYB: YSegRange = isPairing
    ? { l0: 23.6, l1: 27.2, y0: 74, y1: 26 }
    : { l0: hasFourQ ? 23.4 : 24.4, l1: 27.9, y0: 102, y1: 68 };
  const dYBreak2 = 58;
  const dYC: YSegRange | null = isPairing
    ? null
    : hasHighMarginPrime
      ? { l0: 42.5, l1: 68.5, y0: 48, y1: padT }
      : { l0: 43.0, l1: 48.5, y0: 48, y1: padT };

  const xOf = buildPiecewiseX(dSegA, dSegB, dSegC);
  const yOfLog = buildPiecewiseY(dYA, dYB, dYC);
  const yOfSec = (sec: number) => yOfLog(Math.log10(Math.max(sec, 1e-4)), "A");

  const dBandA = buildBandSvgPaths(dSegA, "A", xOf, yOfLog, 64);
  const dBandB = buildBandSvgPaths(dSegB, "B", xOf, yOfLog, 16);
  const dBandC = dSegC ? buildBandSvgPaths(dSegC, "C", xOf, yOfLog, 20) : null;

  const dProdLineX = isPairing ? xOf(82) : 644;

  const dYTicks: Array<{ label: string; log: number; seg: "A" | "B" | "C"; strong?: boolean; minor?: boolean }> = [
    { label: "1ms", log: -3, seg: "A" },
    { label: "10ms", log: -2, seg: "A", minor: true },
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

  // Corridor annotation placed cleanly in open space above Segment A
  const bandLabelText = "Generic scaling";
  const dBandLabelBits = isPairing ? 74 : 74;
  const dBandLabelX = xOf(dBandLabelBits) - 8;
  const dBandLabelY = yOfLog(expectedLogSec(dBandLabelBits, RATE_SLOW_OPS_PER_SEC), "A") - 10;

  // Desktop fixed obstacles for collision-free label placement
  const desktopFixedObstacles: Rect[] = [
    computeTextBox(dBandLabelX, dBandLabelY, "end", estimateLabelWidth(bandLabelText, 10), 10),
    computeTextBox(
      dProdLineX + 6,
      padT + 11,
      "start",
      estimateLabelWidth("Production line", 9.5),
      9.5
    ),
    // Keep labels clear of the squiggle bridge gaps on the corridor
    { left: dSegA.x1 - 4, right: dSegB.x0 + 4, top: dYB.y0 - 20, bottom: dYA.y1 + 22 },
    ...(dSegC
      ? [{ left: dSegB.x1 - 4, right: dSegC.x0 + 4, top: dYC!.y0 - 18, bottom: dYB.y1 + 20 }]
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

  // Mobile (< sm) native 1:1 SVG piecewise geometry
  const mw = 350;
  const mh = 296;
  const mPadL = 42;
  const mPadR = 12;
  const mPadT = 16;
  const mPadB = 34;
  const mBaseY = mh - mPadB; // 262

  const mSegA: SegRange = isPairing
    ? { b0: 15, b1: 104, x0: mPadL, x1: 274 }
    : { b0: 15, b1: 101, x0: mPadL, x1: 214 };
  const mBreak1X = isPairing ? 283 : 223;
  const mSegB: SegRange = isPairing
    ? { b0: 118, b1: 130, x0: 292, x1: mw - mPadR }
    : { b0: hasFourQ ? 119 : 123, b1: 131, x0: 232, x1: 278 };
  const mBreak2X = 286;
  const mSegC: SegRange | null = isPairing
    ? null
    : hasHighMarginPrime
      ? { b0: 184, b1: 268, x0: 294, x1: mw - mPadR }
      : { b0: 182, b1: 202, x0: 294, x1: mw - mPadR };

  const mYA: YSegRange = isPairing
    ? { l0: -3.35, l1: 19.3, y0: mBaseY, y1: 72 }
    : { l0: -3.35, l1: 18.4, y0: mBaseY, y1: 92 };
  const mYBreak1 = isPairing ? 63 : 84;
  const mYB: YSegRange = isPairing
    ? { l0: 23.6, l1: 27.2, y0: 54, y1: 20 }
    : { l0: hasFourQ ? 23.4 : 24.4, l1: 27.9, y0: 76, y1: 50 };
  const mYBreak2 = 42;
  const mYC: YSegRange | null = isPairing
    ? null
    : hasHighMarginPrime
      ? { l0: 42.5, l1: 68.5, y0: 34, y1: mPadT }
      : { l0: 43.0, l1: 48.5, y0: 34, y1: mPadT };

  const mxOf = buildPiecewiseX(mSegA, mSegB, mSegC);
  const myOfLog = buildPiecewiseY(mYA, mYB, mYC);
  const myOfSec = (sec: number) => myOfLog(Math.log10(Math.max(sec, 1e-4)), "A");

  const mBandA = buildBandSvgPaths(mSegA, "A", mxOf, myOfLog, 48);
  const mBandB = buildBandSvgPaths(mSegB, "B", mxOf, myOfLog, 12);
  const mBandC = mSegC ? buildBandSvgPaths(mSegC, "C", mxOf, myOfLog, 14) : null;
  const mObservedPath =
    plotted.length >= 2
      ? "M " +
        plotted.map((p) => `${mxOf(p.bits).toFixed(1)},${myOfSec(p.bestSec).toFixed(1)}`).join(" L ")
      : null;

  const mProdLineX = isPairing ? mxOf(82) : 235;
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

  const mBandLabelX = mxOf(dBandLabelBits) - 4;
  const mBandLabelY = Math.max(
    mPadT + 22,
    myOfLog(expectedLogSec(dBandLabelBits, RATE_SLOW_OPS_PER_SEC), "A") - 8
  );

  const mobileFixedObstacles: Rect[] = [
    computeTextBox(mBandLabelX, mBandLabelY, "end", estimateLabelWidth(bandLabelText, 9), 9),
    computeTextBox(
      mProdLineX - 4,
      mPadT + 9,
      "end",
      estimateLabelWidth("Prod line", 8.5),
      8.5
    ),
    { left: mSegA.x1 - 3, right: mSegB.x0 + 3, top: mYB.y0 - 14, bottom: mYA.y1 + 14 },
    ...(mSegC
      ? [{ left: mSegB.x1 - 3, right: mSegC.x0 + 3, top: mYC!.y0 - 12, bottom: mYB.y1 + 14 }]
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
              ? "Fastest verified breaks against target-field NFS and rho scaling."
              : "Fastest verified breaks against Pollard's rho scaling."}
          </p>
        </div>

        {hasComputeData && (
          <div
            role="group"
            aria-label="Chart time basis"
            className="inline-flex items-center gap-3 text-xs shrink-0"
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
      </div>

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
            className="hidden sm:inline-flex items-center gap-3.5 text-[11px] text-ink-muted"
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
            <clipPath id={`hof-clip-m-a-${track}`}>
              <rect x={mSegA.x0} y={mYA.y1 - 3} width={mSegA.x1 - mSegA.x0} height={mYA.y0 - mYA.y1 + 5} />
            </clipPath>
            <clipPath id={`hof-clip-m-b-${track}`}>
              <rect x={mSegB.x0} y={mYB.y1 - 4} width={mSegB.x1 - mSegB.x0} height={mYB.y0 - mYB.y1 + 8} />
            </clipPath>
            {mSegC && mYC && (
              <clipPath id={`hof-clip-m-c-${track}`}>
                <rect x={mSegC.x0} y={mYC.y1 - 5} width={mSegC.x1 - mSegC.x0} height={mYC.y0 - mYC.y1 + 10} />
              </clipPath>
            )}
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

          {/* Generic scaling corridor across squiggle-extended segments */}
          <g clipPath={`url(#hof-clip-m-a-${track})`}>
            <path d={mBandA.bandPath} fill="var(--accent-oxblood)" fillOpacity={0.075} />
            <path
              d={mBandA.refPath}
              fill="none"
              stroke="var(--accent-oxblood)"
              strokeOpacity={0.44}
              strokeDasharray="3 3"
              strokeWidth={1.15}
            />
          </g>
          <g clipPath={`url(#hof-clip-m-b-${track})`}>
            <path d={mBandB.bandPath} fill="var(--accent-oxblood)" fillOpacity={0.075} />
            <path
              d={mBandB.refPath}
              fill="none"
              stroke="var(--accent-oxblood)"
              strokeOpacity={0.44}
              strokeDasharray="3 3"
              strokeWidth={1.15}
            />
          </g>
          {mBandC && mSegC && (
            <g clipPath={`url(#hof-clip-m-c-${track})`}>
              <path d={mBandC.bandPath} fill="var(--accent-oxblood)" fillOpacity={0.075} />
              <path
                d={mBandC.refPath}
                fill="none"
                stroke="var(--accent-oxblood)"
                strokeOpacity={0.44}
                strokeDasharray="3 3"
                strokeWidth={1.15}
              />
            </g>
          )}

          <CorridorSquiggle
            x1={mSegA.x1}
            y1={myOfLog(expectedLogSec(mSegA.b1, RATE_REF_OPS_PER_SEC), "A")}
            x2={mSegB.x0}
            y2={myOfLog(expectedLogSec(mSegB.b0, RATE_REF_OPS_PER_SEC), "B")}
            compact
          />
          {mSegC && (
            <CorridorSquiggle
              x1={mSegB.x1}
              y1={myOfLog(expectedLogSec(mSegB.b1, RATE_REF_OPS_PER_SEC), "B")}
              x2={mSegC.x0}
              y2={myOfLog(expectedLogSec(mSegC.b0, RATE_REF_OPS_PER_SEC), "C")}
              compact
            />
          )}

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
              Prod line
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
          <AxisSquiggleX x={mBreak1X} y={mBaseY} compact />
          {mSegC && <AxisSquiggleX x={mBreak2X} y={mBaseY} compact />}
          <AxisSquiggleY x={mPadL} y={mYBreak1} compact />
          {mYC && <AxisSquiggleY x={mPadL} y={mYBreak2} compact />}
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
            <clipPath id={`hof-clip-a-${track}`}>
              <rect x={dSegA.x0} y={dYA.y1 - 4} width={dSegA.x1 - dSegA.x0} height={dYA.y0 - dYA.y1 + 6} />
            </clipPath>
            <clipPath id={`hof-clip-b-${track}`}>
              <rect x={dSegB.x0} y={dYB.y1 - 6} width={dSegB.x1 - dSegB.x0} height={dYB.y0 - dYB.y1 + 12} />
            </clipPath>
            {dSegC && dYC && (
              <clipPath id={`hof-clip-c-${track}`}>
                <rect x={dSegC.x0} y={dYC.y1 - 6} width={dSegC.x1 - dSegC.x0} height={dYC.y0 - dYC.y1 + 12} />
              </clipPath>
            )}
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

          {/* Pure log-linear generic scaling corridor across all segments */}
          <g clipPath={`url(#hof-clip-a-${track})`}>
            <path d={dBandA.bandPath} fill="var(--accent-oxblood)" fillOpacity={0.075} />
            <path
              d={dBandA.refPath}
              fill="none"
              stroke="var(--accent-oxblood)"
              strokeOpacity={0.44}
              strokeDasharray="4 3"
              strokeWidth={1.25}
            />
          </g>
          <g clipPath={`url(#hof-clip-b-${track})`}>
            <path d={dBandB.bandPath} fill="var(--accent-oxblood)" fillOpacity={0.075} />
            <path
              d={dBandB.refPath}
              fill="none"
              stroke="var(--accent-oxblood)"
              strokeOpacity={0.44}
              strokeDasharray="4 3"
              strokeWidth={1.25}
            />
          </g>
          {dBandC && dSegC && (
            <g clipPath={`url(#hof-clip-c-${track})`}>
              <path d={dBandC.bandPath} fill="var(--accent-oxblood)" fillOpacity={0.075} />
              <path
                d={dBandC.refPath}
                fill="none"
                stroke="var(--accent-oxblood)"
                strokeOpacity={0.44}
                strokeDasharray="4 3"
                strokeWidth={1.25}
              />
            </g>
          )}

          {/* Corridor squiggle bridges */}
          <CorridorSquiggle
            x1={dSegA.x1}
            y1={yOfLog(expectedLogSec(dSegA.b1, RATE_REF_OPS_PER_SEC), "A")}
            x2={dSegB.x0}
            y2={yOfLog(expectedLogSec(dSegB.b0, RATE_REF_OPS_PER_SEC), "B")}
          />
          {dSegC && (
            <CorridorSquiggle
              x1={dSegB.x1}
              y1={yOfLog(expectedLogSec(dSegB.b1, RATE_REF_OPS_PER_SEC), "B")}
              x2={dSegC.x0}
              y2={yOfLog(expectedLogSec(dSegC.b0, RATE_REF_OPS_PER_SEC), "C")}
            />
          )}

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
              Production line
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
          <AxisSquiggleX x={dBreak1X} y={baseY} />
          {dSegC && <AxisSquiggleX x={dBreak2X} y={baseY} />}
          <AxisSquiggleY x={padL} y={dYBreak1} />
          {dYC && <AxisSquiggleY x={padL} y={dYBreak2} />}
        </svg>
      </div>
    </section>
  );
}
