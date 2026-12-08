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
const NETWORK_FLOOR_SEC = 0.8;
const SEC_PER_YEAR = 31_557_600;

function expectedSec(bits: number, opsPerSec: number, includeFloor: boolean): number {
  const computeSec = Math.pow(2, bits) / opsPerSec;
  return includeFloor ? computeSec + NETWORK_FLOOR_SEC : computeSec;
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

/** Order-of-magnitude human duration for unbroken generic-scaling guesses (no false precision). */
function formatRoughDurationSec(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return "<1s";
  if (sec < 60) return `~${Math.max(1, Math.round(sec))}s`;
  const mins = sec / 60;
  if (mins < 60) return `~${Math.round(mins)}m`;
  const hrs = sec / 3600;
  if (hrs < 36) return `~${Math.round(hrs)}h`;
  const days = sec / 86_400;
  if (days < 60) return `~${Math.round(days)}d`;
  if (days < 365.25) return `~${Math.round(days / 30.44)} mo`;
  const years = sec / SEC_PER_YEAR;
  if (years < 1_000) return `~${Math.round(years)} yr`;
  if (years < 1_000_000) {
    const k = years / 1_000;
    return `~${k < 10 ? k.toFixed(1) : Math.round(k)}k yr`;
  }
  if (years < 1e9) {
    const m = years / 1e6;
    return `~${m < 10 ? m.toFixed(1) : Math.round(m)}M yr`;
  }
  const exp = Math.floor(Math.log10(years));
  const mant = Math.round(years / Math.pow(10, exp));
  if (mant >= 10) return `~10${formatSuperscriptInt(exp + 1)} yr`;
  if (mant === 1) return `~10${formatSuperscriptInt(exp)} yr`;
  return `~${mant}×10${formatSuperscriptInt(exp)} yr`;
}

function shortLabel(curveId: CurveId): string {
  if (curveId === "ed25519") return "Ed25519";
  if (curveId === "ed448") return "Ed448";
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

interface UnbrokenCurvePoint {
  curveId: CurveId;
  label: string;
  bits: number;
  sec: number;
  accent: string;
}

/**
 * Quiet editorial log-log chart comparing observed Hall of Fame break times
 * against generic-algorithm scaling (Pollard's rho or target-field NFS).
 */
export function HallOfFameScalingChart({
  track,
  recordsById,
  onOpenCurve,
}: HallOfFameScalingChartProps) {
  const [basis, setBasis] = useState<TimeBasis>("elapsed");
  const [hoveredCurveId, setHoveredCurveId] = useState<CurveId | null>(null);

  useEffect(() => {
    setBasis("elapsed");
    setHoveredCurveId(null);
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
  const includeFloor = effectiveBasis === "elapsed";

  const { plotted, xMin, xMax, yLogMin, yLogMax, prodBits } = useMemo(() => {
    const items: PlottedCurve[] = [];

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
      const expFast = expectedSec(bits, RATE_FAST_OPS_PER_SEC, includeFloor);
      // Flag extreme outlier only well above network floor (>= 40b) and >50x faster than 10^13 ops/s cluster
      const isOutlier = bits >= 40 && best.sec < expFast / 50;

      items.push({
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

    const maxSolvedBits = items.reduce((m, it) => Math.max(m, it.bits), 40);
    // Focus continuous axis on the legible region (up to ~universe age near 2^96..2^100),
    // extending automatically if a production curve ever breaks.
    const xStart = 15;
    const xEnd = isPairing
      ? maxSolvedBits >= 108
        ? 128
        : 106
      : maxSolvedBits >= 100
        ? Math.max(134, maxSolvedBits + 6)
        : 104;
    const prodLineBits = isPairing ? 82 : 126;

    const minDataLog = items.reduce(
      (m, it) => Math.min(m, Math.log10(Math.max(it.bestSec, 0.001))),
      0
    );
    const yMin =
      effectiveBasis === "compute"
        ? Math.min(-2.2, Math.floor(minDataLog) - 0.3)
        : Math.min(-0.55, Math.floor(minDataLog * 2) / 2 - 0.2);
    const yMax = isPairing ? 19.2 : 18.2;

    return {
      plotted: items,
      xMin: xStart,
      xMax: xEnd,
      yLogMin: yMin,
      yLogMax: yMax,
      prodBits: prodLineBits,
    };
  }, [trackCurves, recordsById, effectiveBasis, includeFloor, isPairing]);

  if (plotted.length === 0) return null;

  // Plot every active unbroken curve within the chart's x-range along the generic scaling line
  const unbrokenCurves: UnbrokenCurvePoint[] = trackCurves
    .filter((meta) => {
      const rec = recordsById.get(meta.id);
      return (!rec || rec.totalSolves === 0) && meta.effectiveSecurityBits <= xMax;
    })
    .map((meta) => ({
      curveId: meta.id,
      label: shortLabel(meta.id),
      bits: meta.effectiveSecurityBits,
      sec: expectedSec(meta.effectiveSecurityBits, RATE_REF_OPS_PER_SEC, includeFloor),
      accent: CURVE_PRESENTATION[meta.id].accent,
    }));

  const prodInAxis = prodBits <= xMax;

  // Desktop SVG geometry: full-width open-paper proportions
  const w = 960;
  const h = 286;
  const padL = 64;
  const padR = 24;
  const padT = 22;
  const padB = 38;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;

  const xOf = (bits: number) => padL + ((bits - xMin) / (xMax - xMin)) * plotW;
  const yOfLog = (logSec: number) =>
    padT + ((yLogMax - logSec) / (yLogMax - yLogMin)) * plotH;
  const yOfSec = (sec: number) => yOfLog(Math.log10(Math.max(sec, 1e-4)));

  const sampleCount = 72;
  const sampleBits: number[] = [];
  for (let i = 0; i <= sampleCount; i++) {
    sampleBits.push(xMin + ((xMax - xMin) * i) / sampleCount);
  }

  const upperPoints = sampleBits.map((b) => [
    xOf(b),
    yOfSec(expectedSec(b, RATE_SLOW_OPS_PER_SEC, includeFloor)),
  ]);
  const lowerPoints = [...sampleBits]
    .reverse()
    .map((b) => [xOf(b), yOfSec(expectedSec(b, RATE_FAST_OPS_PER_SEC, includeFloor))]);
  const bandPath =
    `M ${upperPoints.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" L ")} ` +
    `L ${lowerPoints.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" L ")} Z`;

  const refPath =
    "M " +
    sampleBits
      .map(
        (b) =>
          `${xOf(b).toFixed(1)},${yOfSec(expectedSec(b, RATE_REF_OPS_PER_SEC, includeFloor)).toFixed(1)}`
      )
      .join(" L ");

  const yTicks: Array<{ label: string; logSec: number; subtle?: string }> = [
    ...(effectiveBasis === "compute" ? [{ label: "10ms", logSec: -2 }] : []),
    { label: "1s", logSec: 0 },
    { label: "1m", logSec: Math.log10(60) },
    { label: "1h", logSec: Math.log10(3600) },
    { label: "1d", logSec: Math.log10(86400) },
    { label: "1 yr", logSec: Math.log10(SEC_PER_YEAR) },
    { label: "10⁴ yr", logSec: Math.log10(SEC_PER_YEAR) + 4 },
    { label: "10¹⁰ yr", logSec: Math.log10(SEC_PER_YEAR) + 10, subtle: "universe age" },
  ].filter((t) => t.logSec >= yLogMin - 0.1 && t.logSec <= yLogMax + 0.1);

  // Selected x-axis ticks corresponding to plotted curves on this track, strictly non-overlapping
  const rawXTickCurves = trackCurves.filter((c) => c.effectiveSecurityBits <= xMax);
  const xTickCurves = selectNonOverlappingTicks(
    rawXTickCurves.map((c) => {
      const isSolved = (recordsById.get(c.id)?.totalSolves ?? 0) > 0;
      const isAnchor =
        isSolved || c.id === "p160" || c.id === "p192" || c.id === "bn-128" || c.id === "bn254";
      return {
        item: c,
        x: xOf(c.effectiveSecurityBits),
        isSolved,
        isAnchor,
      };
    }),
    18,
    24
  );

  const observedPath =
    plotted.length >= 2
      ? "M " +
        plotted.map((p) => `${xOf(p.bits).toFixed(1)},${yOfSec(p.bestSec).toFixed(1)}`).join(" L ")
      : null;

  // Active readout curve (hovered solved or unbroken curve, defaulting to the highest solved frontier)
  const activeSolved =
    (hoveredCurveId ? plotted.find((p) => p.curveId === hoveredCurveId) : null) ?? null;
  const activeUnbroken =
    !activeSolved && hoveredCurveId
      ? unbrokenCurves.find((m) => m.curveId === hoveredCurveId) ?? null
      : null;
  const defaultSolved = !activeSolved && !activeUnbroken ? plotted[plotted.length - 1] : null;
  const shownSolved = activeSolved ?? defaultSolved;
  const activeId: CurveId | null =
    activeUnbroken?.curveId ?? shownSolved?.curveId ?? null;

  const accentById = new Map<CurveId, string>([
    ...plotted.map((p) => [p.curveId, p.accent] as const),
    ...unbrokenCurves.map((m) => [m.curveId, m.accent] as const),
  ]);

  // Mobile-native 1:1 SVG geometry (no horizontal clipping on 390px viewports)
  const mw = 350;
  const mh = 236;
  const mPadL = 42;
  const mPadR = 14;
  const mPadT = 18;
  const mPadB = 34;
  const mPlotW = mw - mPadL - mPadR;
  const mPlotH = mh - mPadT - mPadB;

  const mxOf = (bits: number) => mPadL + ((bits - xMin) / (xMax - xMin)) * mPlotW;
  const myOfLog = (logSec: number) =>
    mPadT + ((yLogMax - logSec) / (yLogMax - yLogMin)) * mPlotH;
  const myOfSec = (sec: number) => myOfLog(Math.log10(Math.max(sec, 1e-4)));

  const mUpperPoints = sampleBits.map((b) => [
    mxOf(b),
    myOfSec(expectedSec(b, RATE_SLOW_OPS_PER_SEC, includeFloor)),
  ]);
  const mLowerPoints = [...sampleBits]
    .reverse()
    .map((b) => [mxOf(b), myOfSec(expectedSec(b, RATE_FAST_OPS_PER_SEC, includeFloor))]);
  const mBandPath =
    `M ${mUpperPoints.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" L ")} ` +
    `L ${mLowerPoints.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" L ")} Z`;
  const mRefPath =
    "M " +
    sampleBits
      .map(
        (b) =>
          `${mxOf(b).toFixed(1)},${myOfSec(expectedSec(b, RATE_REF_OPS_PER_SEC, includeFloor)).toFixed(1)}`
      )
      .join(" L ");
  const mObservedPath =
    plotted.length >= 2
      ? "M " +
        plotted.map((p) => `${mxOf(p.bits).toFixed(1)},${myOfSec(p.bestSec).toFixed(1)}`).join(" L ")
      : null;

  const mYTicks = yTicks.filter((t) => t.label !== "1d");
  const mXTickCurves = selectNonOverlappingTicks(
    rawXTickCurves.map((c) => {
      const isSolved = (recordsById.get(c.id)?.totalSolves ?? 0) > 0;
      const isAnchor =
        isSolved || c.id === "p160" || c.id === "p192" || c.id === "bn-128" || c.id === "bn254";
      return {
        item: c,
        x: mxOf(c.effectiveSecurityBits),
        isSolved,
        isAnchor,
      };
    }),
    20,
    28
  );

  // Quiet single-phrase band label placed cleanly in open space above the upper-middle stretch
  const bandLabelText = "Generic scaling";
  const bandLabelBits = isPairing ? 76 : 74;
  const bandLabelX = xOf(bandLabelBits) - 6;
  const bandLabelY =
    yOfSec(expectedSec(bandLabelBits, RATE_SLOW_OPS_PER_SEC, includeFloor)) - 9;

  const mBandLabelX = mxOf(bandLabelBits) - 4;
  const mBandLabelY = Math.max(
    mPadT + 22,
    myOfSec(expectedSec(bandLabelBits, RATE_SLOW_OPS_PER_SEC, includeFloor)) - 8
  );

  // 2D collision-free label placement for desktop
  const desktopFixedObstacles: Rect[] = [];
  const universeTick = yTicks.find((t) => t.subtle);
  if (universeTick?.subtle) {
    desktopFixedObstacles.push(
      computeTextBox(
        padL + 6,
        yOfLog(universeTick.logSec) - 5,
        "start",
        estimateLabelWidth(universeTick.subtle, 9.5),
        9.5
      )
    );
  }
  desktopFixedObstacles.push(
    computeTextBox(bandLabelX, bandLabelY, "end", estimateLabelWidth(bandLabelText, 10), 10)
  );
  if (prodInAxis) {
    desktopFixedObstacles.push(
      computeTextBox(
        xOf(prodBits) + 6,
        padT + 11,
        "start",
        estimateLabelWidth("Production line", 9.5),
        9.5
      )
    );
  } else {
    desktopFixedObstacles.push(
      computeTextBox(
        w - padR - 6,
        h - padB - 10,
        "end",
        estimateLabelWidth("Production line", 9.5),
        9.5
      )
    );
  }

  const desktopLabelInputs: LabelInput[] = [
    ...plotted.map((p) => ({
      id: p.curveId,
      text: compactPlotLabel(p.curveId),
      cx: xOf(p.bits),
      cy: yOfSec(p.bestSec),
      dotRadius: 4.8,
      fontSize: 10,
      priority: 2,
      preferSide: "above" as const,
    })),
    ...unbrokenCurves.map((m, idx) => {
      const cy = yOfSec(m.sec);
      return {
        id: m.curveId,
        text: compactPlotLabel(m.curveId),
        cx: xOf(m.bits),
        cy,
        dotRadius: 3.6,
        fontSize: 9.5,
        priority: 1,
        preferSide: (cy < padT + 28 || idx % 2 === 0 ? "below" : "above") as "above" | "below",
      };
    }),
  ];
  const desktopPlacedList = placeChartLabels(desktopLabelInputs, {
    bounds: {
      left: padL + 3,
      right: w - padR - 4,
      top: 6,
      bottom: h - padB - 4,
    },
    fixedObstacles: desktopFixedObstacles,
    softPointObstacles: plotted.flatMap((p) =>
      p.otherSecs.map((sec) => ({ x: xOf(p.bits), y: yOfSec(sec), r: 2.6 }))
    ),
    polyline: plotted.map((p) => ({ x: xOf(p.bits), y: yOfSec(p.bestSec) })),
    gapX: 6,
    gapY: 4,
    compact: false,
  });
  const desktopPlacedById = new Map<string, PlacedLabel>(
    desktopPlacedList.map((pl) => [pl.id, pl])
  );

  // 2D collision-free label placement for mobile
  const mobileFixedObstacles: Rect[] = [];
  const mUniverseTick = mYTicks.find((t) => t.subtle);
  if (mUniverseTick?.subtle) {
    mobileFixedObstacles.push(
      computeTextBox(
        mPadL + 5,
        myOfLog(mUniverseTick.logSec) - 4,
        "start",
        estimateLabelWidth(mUniverseTick.subtle, 9),
        9
      )
    );
  }
  mobileFixedObstacles.push(
    computeTextBox(mBandLabelX, mBandLabelY, "end", estimateLabelWidth(bandLabelText, 9), 9)
  );
  if (prodInAxis) {
    mobileFixedObstacles.push(
      computeTextBox(
        mxOf(prodBits) - 4,
        mPadT + 10,
        "end",
        estimateLabelWidth("Production line", 8.5),
        8.5
      )
    );
  } else {
    mobileFixedObstacles.push(
      computeTextBox(
        mw - mPadR - 5,
        mh - mPadB - 8,
        "end",
        estimateLabelWidth("Production line", 8.5),
        8.5
      )
    );
  }

  const mobileLabelInputs: LabelInput[] = [
    ...plotted.map((p) => ({
      id: p.curveId,
      text: compactPlotLabel(p.curveId),
      cx: mxOf(p.bits),
      cy: myOfSec(p.bestSec),
      dotRadius: 4.2,
      fontSize: 9,
      priority: 2,
      preferSide: "above" as const,
    })),
    ...unbrokenCurves.map((m, idx) => {
      const cy = myOfSec(m.sec);
      return {
        id: m.curveId,
        text: compactPlotLabel(m.curveId),
        cx: mxOf(m.bits),
        cy,
        dotRadius: 3.1,
        fontSize: 8.5,
        priority: 1,
        preferSide: (cy < mPadT + 24 || idx % 2 === 0 ? "below" : "above") as "above" | "below",
      };
    }),
  ];
  const mobilePlacedList = placeChartLabels(mobileLabelInputs, {
    bounds: {
      left: mPadL + 2,
      right: mw - mPadR - 3,
      top: 6,
      bottom: mh - mPadB - 3,
    },
    fixedObstacles: mobileFixedObstacles,
    softPointObstacles: plotted.flatMap((p) =>
      p.otherSecs.map((sec) => ({ x: mxOf(p.bits), y: myOfSec(sec), r: 2.2 }))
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

      {/* Quiet single-line readout for hovered or frontier curve */}
      {(shownSolved || activeUnbroken) && (
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-xs text-ink-secondary border-t border-ink/10 pt-2 tabular">
          {activeUnbroken ? (
            <>
              <button
                type="button"
                onClick={() => onOpenCurve?.(activeUnbroken.curveId)}
                className="font-semibold hover:underline underline-offset-2 cursor-pointer"
                style={{ color: activeUnbroken.accent }}
              >
                {activeUnbroken.label}
              </button>
              <span className="text-ink-faint">·</span>
              <span className="font-editorial italic text-ink-muted">Unbroken</span>
              <span className="text-ink-faint">·</span>
              <span className="text-ink-secondary">
                {formatRoughDurationSec(activeUnbroken.sec)} expected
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
      )}

      {/* Mobile (< sm): Native 1:1 non-clipping SVG plot */}
      <div className="sm:hidden">
        <svg
          viewBox={`0 0 ${mw} ${mh}`}
          className="w-full h-auto block select-none"
          role="img"
          aria-label={`Log-log scaling chart of ${isPairing ? "pairing-friendly" : "prime"} curve break times versus generic scaling`}
        >
          <defs>
            <clipPath id={`hof-plot-clip-mobile-${track}`}>
              <rect x={mPadL} y={mPadT} width={mPlotW} height={mPlotH} />
            </clipPath>
          </defs>

          {mYTicks.map((tick) => {
            const y = myOfLog(tick.logSec);
            return (
              <g key={tick.label}>
                <line
                  x1={mPadL}
                  y1={y}
                  x2={mw - mPadR}
                  y2={y}
                  stroke="var(--ink-primary)"
                  strokeOpacity={tick.label === "1s" || tick.label === "1 yr" ? 0.14 : 0.075}
                  strokeWidth={1}
                />
                <text
                  x={mPadL - 6}
                  y={y + 3.2}
                  textAnchor="end"
                  fill="var(--ink-muted)"
                  fontSize="9.5"
                  fontFamily="Archivo, sans-serif"
                >
                  {tick.label}
                </text>
                {tick.subtle && (
                  <text
                    x={mPadL + 5}
                    y={y - 4}
                    textAnchor="start"
                    fill="var(--ink-faint)"
                    fontSize="9"
                    fontStyle="italic"
                    fontFamily="Newsreader, Georgia, serif"
                  >
                    {tick.subtle}
                  </text>
                )}
              </g>
            );
          })}

          {mXTickCurves.map((c) => {
            const x = mxOf(c.effectiveSecurityBits);
            const isSolved = (recordsById.get(c.id)?.totalSolves ?? 0) > 0;
            return (
              <g key={c.id}>
                <line
                  x1={x}
                  y1={mPadT}
                  x2={x}
                  y2={mh - mPadB}
                  stroke="var(--ink-primary)"
                  strokeOpacity={isSolved ? 0.06 : 0.035}
                  strokeWidth={1}
                />
                <line
                  x1={x}
                  y1={mh - mPadB}
                  x2={x}
                  y2={mh - mPadB + 3.5}
                  stroke="var(--ink-primary)"
                  strokeOpacity={0.25}
                  strokeWidth={1}
                />
                <text
                  x={x}
                  y={mh - mPadB + 14}
                  textAnchor="middle"
                  fill={isSolved ? "var(--ink-body)" : "var(--ink-faint)"}
                  fontSize="9"
                  fontWeight={isSolved ? 600 : 400}
                  fontFamily="Archivo, sans-serif"
                >
                  {c.effectiveSecurityBits}
                </text>
              </g>
            );
          })}

          <text
            x={mPadL + mPlotW / 2}
            y={mh - 4}
            textAnchor="middle"
            fill="var(--ink-muted)"
            fontSize="9.5"
            fontFamily="Archivo, sans-serif"
          >
            {isPairing ? "Effective security work (log₂)" : "Pollard's rho work (log₂)"}
          </text>

          <g clipPath={`url(#hof-plot-clip-mobile-${track})`}>
            <path d={mBandPath} fill="var(--accent-oxblood)" fillOpacity={0.075} />
            <path
              d={mRefPath}
              fill="none"
              stroke="var(--accent-oxblood)"
              strokeOpacity={0.42}
              strokeDasharray="3 3"
              strokeWidth={1.15}
            />
          </g>

          <text
            x={mBandLabelX}
            y={mBandLabelY}
            textAnchor="end"
            fill="var(--accent-oxblood)"
            fillOpacity={0.8}
            fontSize="9"
            fontStyle="italic"
            fontFamily="Newsreader, Georgia, serif"
          >
            {bandLabelText}
          </text>

          {/* Production line (in-axis on Pairing, subtle right edge on Prime) */}
          {prodInAxis ? (
            <g>
              <line
                x1={mxOf(prodBits)}
                y1={mPadT}
                x2={mxOf(prodBits)}
                y2={mh - mPadB}
                stroke="var(--accent-prod-line)"
                strokeOpacity={0.45}
                strokeDasharray="3 3"
                strokeWidth={1.15}
              />
              <text
                x={mxOf(prodBits) - 4}
                y={mPadT + 10}
                textAnchor="end"
                fill="var(--accent-prod-line)"
                fontSize="8.5"
                fontStyle="italic"
                fontFamily="Newsreader, Georgia, serif"
              >
                Production line
              </text>
            </g>
          ) : (
            <g>
              <line
                x1={mw - mPadR}
                y1={mPadT}
                x2={mw - mPadR}
                y2={mh - mPadB}
                stroke="var(--accent-prod-line)"
                strokeOpacity={0.42}
                strokeDasharray="3 3"
                strokeWidth={1.15}
              />
              <text
                x={mw - mPadR - 5}
                y={mh - mPadB - 8}
                textAnchor="end"
                fill="var(--accent-prod-line)"
                fontSize="8.5"
                fontStyle="italic"
                fontFamily="Newsreader, Georgia, serif"
              >
                Production line
              </text>
            </g>
          )}

          {/* Hairline leaders for displaced mobile curve & unbroken labels */}
          {mobilePlacedList.map((pl) => {
            if (!pl.leader) return null;
            const id = pl.id as CurveId;
            const isSelected = activeId === id;
            const accent = accentById.get(id);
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

          {/* Unbroken curve hollow rings on mobile */}
          {unbrokenCurves.map((m) => {
            const cx = mxOf(m.bits);
            const cy = myOfSec(m.sec);
            const isSelected = activeId === m.curveId;
            return (
              <g
                key={`m-unbroken-dot-${m.curveId}`}
                className="cursor-pointer"
                onClick={() => setHoveredCurveId(m.curveId)}
              >
                <circle cx={cx} cy={cy} r={12} fill="transparent" />
                <circle
                  cx={cx}
                  cy={cy}
                  r={isSelected ? 4 : 2.9}
                  fill="var(--bg-paper)"
                  stroke={m.accent}
                  strokeWidth={isSelected ? 1.8 : 1.35}
                  opacity={isSelected ? 1 : 0.9}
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
              strokeWidth={1.2}
            />
          )}

          {plotted.map((p) =>
            p.otherSecs.map((sec, idx) => (
              <circle
                key={`m-${p.curveId}-r-${idx}`}
                cx={mxOf(p.bits)}
                cy={myOfSec(sec)}
                r={2}
                fill={p.accent}
                fillOpacity={0.34}
              />
            ))
          )}

          {/* Mobile solved dots */}
          {plotted.map((p) => {
            const cx = mxOf(p.bits);
            const cy = myOfSec(p.bestSec);
            const isSelected = activeId === p.curveId;
            return (
              <g
                key={`m-dot-${p.curveId}`}
                className="cursor-pointer"
                onClick={() => setHoveredCurveId(p.curveId)}
              >
                <circle cx={cx} cy={cy} r={14} fill="transparent" />
                <circle
                  cx={cx}
                  cy={cy}
                  r={isSelected ? 5 : 3.8}
                  fill={p.accent}
                  stroke="var(--bg-paper)"
                  strokeWidth={1.4}
                />
              </g>
            );
          })}

          {/* Mobile unbroken curve labels */}
          {unbrokenCurves.map((m) => {
            const placed = mobilePlacedById.get(m.curveId);
            const isSelected = activeId === m.curveId;
            return (
              <text
                key={`m-unbroken-lbl-${m.curveId}`}
                x={placed?.x ?? mxOf(m.bits)}
                y={placed?.y ?? myOfSec(m.sec) + 12}
                textAnchor={placed?.textAnchor ?? "middle"}
                fill={isSelected ? m.accent : "var(--ink-secondary)"}
                fillOpacity={isSelected ? 1 : 0.85}
                stroke="var(--bg-paper)"
                strokeWidth={2.5}
                strokeLinejoin="round"
                paintOrder="stroke"
                fontSize="8.5"
                fontWeight={isSelected ? 700 : 500}
                fontFamily="Archivo, sans-serif"
                className="cursor-pointer"
                onClick={() => setHoveredCurveId(m.curveId)}
              >
                {compactPlotLabel(m.curveId)}
              </text>
            );
          })}

          {/* Mobile solved curve labels (active label painted last on top) */}
          {[...plotted]
            .sort((a, b) =>
              a.curveId === activeId ? 1 : b.curveId === activeId ? -1 : 0
            )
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
                  onClick={() => setHoveredCurveId(p.curveId)}
                >
                  {compactPlotLabel(p.curveId)}
                </text>
              );
            })}

          <line
            x1={mPadL}
            y1={mh - mPadB}
            x2={mw - mPadR}
            y2={mh - mPadB}
            stroke="var(--ink-primary)"
            strokeOpacity={0.22}
            strokeWidth={1}
          />
        </svg>
      </div>

      {/* Desktop (>= sm): Open-paper monograph SVG plot */}
      <div className="hidden sm:block overflow-x-auto">
        <svg
          viewBox={`0 0 ${w} ${h}`}
          className="w-full min-w-[640px] h-auto select-none"
          role="img"
          aria-label={`Log-log scaling chart of ${isPairing ? "pairing-friendly" : "prime"} curve break times versus generic scaling`}
        >
          <defs>
            <clipPath id={`hof-plot-clip-${track}`}>
              <rect x={padL} y={padT} width={plotW} height={plotH} />
            </clipPath>
          </defs>

          {/* Horizontal log-time hairlines */}
          {yTicks.map((tick) => {
            const y = yOfLog(tick.logSec);
            return (
              <g key={tick.label}>
                <line
                  x1={padL}
                  y1={y}
                  x2={w - padR}
                  y2={y}
                  stroke="var(--ink-primary)"
                  strokeOpacity={tick.label === "1s" || tick.label === "1 yr" ? 0.14 : 0.075}
                  strokeWidth={1}
                />
                <text
                  x={padL - 10}
                  y={y + 3.5}
                  textAnchor="end"
                  fill="var(--ink-muted)"
                  fontSize="10.5"
                  fontFamily="Archivo, sans-serif"
                >
                  {tick.label}
                </text>
                {tick.subtle && (
                  <text
                    x={padL + 6}
                    y={y - 5}
                    textAnchor="start"
                    fill="var(--ink-faint)"
                    fontSize="9.5"
                    fontStyle="italic"
                    fontFamily="Newsreader, Georgia, serif"
                  >
                    {tick.subtle}
                  </text>
                )}
              </g>
            );
          })}

          {/* Subtle vertical tick marks at plotted curves */}
          {xTickCurves.map((c) => {
            const x = xOf(c.effectiveSecurityBits);
            const isSolved = (recordsById.get(c.id)?.totalSolves ?? 0) > 0;
            return (
              <g key={c.id}>
                <line
                  x1={x}
                  y1={padT}
                  x2={x}
                  y2={h - padB}
                  stroke="var(--ink-primary)"
                  strokeOpacity={isSolved ? 0.06 : 0.035}
                  strokeWidth={1}
                />
                <line
                  x1={x}
                  y1={h - padB}
                  x2={x}
                  y2={h - padB + 4}
                  stroke="var(--ink-primary)"
                  strokeOpacity={0.25}
                  strokeWidth={1}
                />
                <text
                  x={x}
                  y={h - padB + 17}
                  textAnchor="middle"
                  fill={isSolved ? "var(--ink-body)" : "var(--ink-faint)"}
                  fontSize="10"
                  fontWeight={isSolved ? 600 : 400}
                  fontFamily="Archivo, sans-serif"
                >
                  {c.effectiveSecurityBits}
                </text>
              </g>
            );
          })}

          {/* X-axis title */}
          <text
            x={padL + plotW / 2}
            y={h - 5}
            textAnchor="middle"
            fill="var(--ink-muted)"
            fontSize="10.5"
            fontFamily="Archivo, sans-serif"
          >
            {isPairing ? "Effective security work (log₂)" : "Pollard's rho work (log₂)"}
          </text>

          {/* Shaded generic-algorithm corridor, cleanly clipped to plot bounds */}
          <g clipPath={`url(#hof-plot-clip-${track})`}>
            <path d={bandPath} fill="var(--accent-oxblood)" fillOpacity={0.075} />
            <path
              d={refPath}
              fill="none"
              stroke="var(--accent-oxblood)"
              strokeOpacity={0.42}
              strokeDasharray="4 3"
              strokeWidth={1.25}
            />
          </g>

          {/* Quiet italic corridor label */}
          <text
            x={bandLabelX}
            y={bandLabelY}
            textAnchor="end"
            fill="var(--accent-oxblood)"
            fillOpacity={0.78}
            fontSize="10"
            fontStyle="italic"
            fontFamily="Newsreader, Georgia, serif"
          >
            {bandLabelText}
          </text>

          {/* Production line (in-axis on Pairing, subtle right-edge whisper on Prime) */}
          {prodInAxis ? (
            <g>
              <line
                x1={xOf(prodBits)}
                y1={padT}
                x2={xOf(prodBits)}
                y2={h - padB}
                stroke="var(--accent-prod-line)"
                strokeOpacity={0.45}
                strokeDasharray="3 3"
                strokeWidth={1.2}
              />
              <text
                x={xOf(prodBits) + 6}
                y={padT + 11}
                fill="var(--accent-prod-line)"
                fontSize="9.5"
                fontStyle="italic"
                fontFamily="Newsreader, Georgia, serif"
              >
                Production line
              </text>
            </g>
          ) : (
            <g>
              <line
                x1={w - padR}
                y1={padT}
                x2={w - padR}
                y2={h - padB}
                stroke="var(--accent-prod-line)"
                strokeOpacity={0.42}
                strokeDasharray="3 3"
                strokeWidth={1.2}
              />
              <text
                x={w - padR - 6}
                y={h - padB - 10}
                textAnchor="end"
                fill="var(--accent-prod-line)"
                fontSize="9.5"
                fontStyle="italic"
                fontFamily="Newsreader, Georgia, serif"
              >
                Production line
              </text>
            </g>
          )}

          {/* Hairline leaders for displaced desktop curve & unbroken labels */}
          {desktopPlacedList.map((pl) => {
            if (!pl.leader) return null;
            const id = pl.id as CurveId;
            const isHovered = activeId === id;
            const accent = accentById.get(id);
            return (
              <line
                key={`leader-${pl.id}`}
                x1={pl.leader.x1}
                y1={pl.leader.y1}
                x2={pl.leader.x2}
                y2={pl.leader.y2}
                stroke={isHovered && accent ? accent : "var(--ink-muted)"}
                strokeOpacity={isHovered ? 0.65 : 0.34}
                strokeWidth={0.9}
              />
            );
          })}

          {/* Unbroken curve hollow rings along the generic scaling centerline */}
          {unbrokenCurves.map((m) => {
            const cx = xOf(m.bits);
            const cy = yOfSec(m.sec);
            const isHovered = activeId === m.curveId;
            return (
              <g
                key={`unbroken-dot-${m.curveId}`}
                className="cursor-pointer"
                onMouseEnter={() => setHoveredCurveId(m.curveId)}
                onMouseLeave={() => setHoveredCurveId(null)}
                onClick={() => onOpenCurve?.(m.curveId)}
              >
                <circle cx={cx} cy={cy} r={12} fill="transparent" />
                <circle
                  cx={cx}
                  cy={cy}
                  r={isHovered ? 4.6 : 3.4}
                  fill="var(--bg-paper)"
                  stroke={m.accent}
                  strokeWidth={isHovered ? 2 : 1.45}
                  opacity={isHovered ? 1 : 0.9}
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

          {/* Observed top-5 spread (ranks #2-#5 as quiet secondary dots) */}
          {plotted.map((p) =>
            p.otherSecs.map((sec, idx) => (
              <circle
                key={`${p.curveId}-r-${idx}`}
                cx={xOf(p.bits)}
                cy={yOfSec(sec)}
                r={2.4}
                fill={p.accent}
                fillOpacity={0.34}
              />
            ))
          )}

          {/* Observed #1 fastest break dots */}
          {plotted.map((p) => {
            const cx = xOf(p.bits);
            const cy = yOfSec(p.bestSec);
            const isHovered = activeId === p.curveId;
            return (
              <g
                key={`dot-${p.curveId}`}
                className="cursor-pointer"
                onMouseEnter={() => setHoveredCurveId(p.curveId)}
                onMouseLeave={() => setHoveredCurveId(null)}
                onClick={() => onOpenCurve?.(p.curveId)}
              >
                <circle cx={cx} cy={cy} r={14} fill="transparent" />
                <circle
                  cx={cx}
                  cy={cy}
                  r={isHovered ? 5.6 : 4.4}
                  fill={p.accent}
                  stroke="var(--bg-paper)"
                  strokeWidth={1.6}
                />
              </g>
            );
          })}

          {/* Unbroken curve collision-free labels */}
          {unbrokenCurves.map((m) => {
            const placed = desktopPlacedById.get(m.curveId);
            const isHovered = activeId === m.curveId;
            return (
              <text
                key={`unbroken-lbl-${m.curveId}`}
                x={placed?.x ?? xOf(m.bits)}
                y={placed?.y ?? yOfSec(m.sec) + 14}
                textAnchor={placed?.textAnchor ?? "middle"}
                fill={isHovered ? m.accent : "var(--ink-secondary)"}
                fillOpacity={isHovered ? 1 : 0.86}
                stroke="var(--bg-paper)"
                strokeWidth={2.8}
                strokeLinejoin="round"
                paintOrder="stroke"
                fontSize="9.5"
                fontWeight={isHovered ? 700 : 500}
                fontFamily="Archivo, sans-serif"
                className="cursor-pointer"
                onMouseEnter={() => setHoveredCurveId(m.curveId)}
                onMouseLeave={() => setHoveredCurveId(null)}
                onClick={() => onOpenCurve?.(m.curveId)}
              >
                {compactPlotLabel(m.curveId)}
              </text>
            );
          })}

          {/* Observed #1 collision-free curve labels (hovered label painted last on top) */}
          {[...plotted]
            .sort((a, b) =>
              a.curveId === activeId ? 1 : b.curveId === activeId ? -1 : 0
            )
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
                  onMouseEnter={() => setHoveredCurveId(p.curveId)}
                  onMouseLeave={() => setHoveredCurveId(null)}
                  onClick={() => onOpenCurve?.(p.curveId)}
                >
                  {compactPlotLabel(p.curveId)}
                </text>
              );
            })}

          {/* Crisp baseline axis rule */}
          <line
            x1={padL}
            y1={h - padB}
            x2={w - padR}
            y2={h - padB}
            stroke="var(--ink-primary)"
            strokeOpacity={0.22}
            strokeWidth={1}
          />
        </svg>
      </div>
    </section>
  );
}
