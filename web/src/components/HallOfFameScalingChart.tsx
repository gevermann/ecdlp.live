import { useEffect, useMemo, useState } from "react";
import { formatDurationMs } from "@/lib/format";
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
  getCurveMeta,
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

function formatLongDurationSec(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return "<1ms";
  if (sec < 86_400 * 14) {
    return formatDurationMs(sec * 1000);
  }
  const days = sec / 86_400;
  if (days < 365.25) return `${Math.round(days)}d`;
  const years = sec / SEC_PER_YEAR;
  if (years < 1_000) return `${Math.round(years).toLocaleString("en-US")} yr`;
  if (years < 1_000_000) return `${(years / 1_000).toFixed(years < 10_000 ? 1 : 0)}k yr`;
  if (years < 1e9) return `${(years / 1e6).toFixed(years < 1e7 ? 1 : 0)}M yr`;
  const exp = Math.floor(Math.log10(years));
  const mant = years / Math.pow(10, exp);
  return `${mant.toFixed(1)}×10${formatSuperscriptInt(exp)} yr`;
}

function formatOpsRate(opsPerSec: number): string {
  if (!Number.isFinite(opsPerSec) || opsPerSec <= 0) return "-";
  const exp = Math.floor(Math.log10(opsPerSec));
  const mant = opsPerSec / Math.pow(10, exp);
  return `${mant.toFixed(1)}×10${formatSuperscriptInt(exp)} ops/s`;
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
  expectedFastSec: number;
  expectedSlowSec: number;
  impliedOpsPerSec: number;
  isOutlier: boolean;
}

/**
 * Subtle editorial log–log chart comparing observed Hall of Fame break times against
 * expected generic-algorithm scaling (Pollard's rho O(sqrt(n)) or target-field NFS).
 * Any genuine asymptotic improvement drops conspicuously beneath the shaded cluster band.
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
  const primeProdHorizon = useMemo(() => {
    const prod = getActivePrimeCurves(today).filter((c) => c.belowProductionLine);
    const first = prod[0];
    const last = prod[prod.length - 1];
    const firstName = first ? shortLabel(first.id) : "Ed25519";
    const lastName = last ? shortLabel(last.id) : "P-384";
    const minBits = first?.effectiveSecurityBits ?? 126;
    const maxBits = last?.effectiveSecurityBits ?? 192;
    const minYrExp = Math.round(Math.log10(Math.pow(2, minBits) / (RATE_REF_OPS_PER_SEC * SEC_PER_YEAR)));
    const maxYrExp = Math.round(Math.log10(Math.pow(2, maxBits) / (RATE_REF_OPS_PER_SEC * SEC_PER_YEAR)));
    const approx = first?.expectedRhoOps.startsWith("~") ? "~" : "";
    return {
      arrowRange: `${firstName} → ${lastName}`,
      proseRange: `${firstName} through ${lastName}`,
      opsRange: `${approx}2${formatSuperscriptInt(minBits)} – 2${formatSuperscriptInt(maxBits)} ops`,
      yearsRange: `~10${formatSuperscriptInt(minYrExp)}–10${formatSuperscriptInt(maxYrExp)} yr`,
    };
  }, [today]);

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

  const { plotted, xMin, xMax, yLogMin, yLogMax, prodBits, offAxisHorizon } =
    useMemo(() => {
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
        const expSlow = expectedSec(bits, RATE_SLOW_OPS_PER_SEC, includeFloor);
        const implied = Math.pow(2, bits) / Math.max(best.sec, 0.0005);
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
          expectedFastSec: expFast,
          expectedSlowSec: expSlow,
          impliedOpsPerSec: implied,
          isOutlier,
        });
      }

      const maxSolvedBits = items.reduce((m, it) => Math.max(m, it.bits), 40);
      // Focus continuous axis on the legible region (up to ~universe age at ~2^100),
      // moving 2^124..2^192 production targets cleanly into the right-margin horizon callout
      // unless a production curve actually breaks.
      const xStart = 15;
      const xEnd = isPairing
        ? maxSolvedBits >= 108
          ? 128
          : 106
        : maxSolvedBits >= 100
          ? Math.max(134, maxSolvedBits + 6)
          : 102;
      const prodLineBits = isPairing ? 82 : 126;

      // Y log10(seconds): -2.2 (~6ms) for compute or adaptive below -0.55 (~0.28s) for elapsed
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
        offAxisHorizon: isPairing ? xEnd < 124 : xEnd < 126,
      };
    }, [trackCurves, recordsById, effectiveBasis, includeFloor, isPairing]);

  // Keep chart quiet if fewer than 2 curves have data on this track
  if (plotted.length === 0) return null;

  const w = 960;
  const h = 290;
  const padL = 74;
  const padR = offAxisHorizon ? 128 : 44;
  const padT = 22;
  const padB = 40;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;

  const xOf = (bits: number) => padL + ((bits - xMin) / (xMax - xMin)) * plotW;
  // Unclamped linear projection in log10(seconds) — SVG clipPath clips cleanly at plot boundaries without artificial flattening
  const yOfLog = (logSec: number) =>
    padT + ((yLogMax - logSec) / (yLogMax - yLogMin)) * plotH;
  const yOfSec = (sec: number) => yOfLog(Math.log10(Math.max(sec, 1e-4)));

  // Build smooth SVG polygon for the generic algorithm corridor (10^10 to 10^13 ops/s)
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
      .map((b) => `${xOf(b).toFixed(1)},${yOfSec(expectedSec(b, RATE_REF_OPS_PER_SEC, includeFloor)).toFixed(1)}`)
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

  // Selected x-axis ticks corresponding to real curves on this track, strictly non-overlapping on desktop
  const rawXTickCurves = trackCurves.filter((c) => c.effectiveSecurityBits <= xMax);
  const xTickCurves = selectNonOverlappingTicks(
    rawXTickCurves.map((c) => {
      const isSolved = (recordsById.get(c.id)?.totalSolves ?? 0) > 0;
      const isAnchor =
        isSolved || c.id === "secp112r1" || c.id === "p192" || c.id === "bn254";
      return {
        item: c,
        x: xOf(c.effectiveSecurityBits),
        isSolved,
        isAnchor,
      };
    }),
    16,
    44
  );

  // Subtle connecting line across observed fastest breaks
  const observedPath =
    plotted.length >= 2
      ? "M " +
        plotted.map((p) => `${xOf(p.bits).toFixed(1)},${yOfSec(p.bestSec).toFixed(1)}`).join(" L ")
      : null;

  const activePoint =
    (hoveredCurveId ? plotted.find((p) => p.curveId === hoveredCurveId) : null) ??
    plotted[plotted.length - 1];

  // Quietly label only two well-spaced future milestones along the 10^12 centerline so the plot stays uncluttered
  const milestoneIds: CurveId[] = isPairing
    ? ["bn-128", "bn254"]
    : ["secp112r1", "p192"];
  const unbrokenMilestones = milestoneIds
    .filter((id) => {
      const rec = recordsById.get(id);
      const bits = getCurveMeta(id).effectiveSecurityBits;
      return (!rec || rec.totalSolves === 0) && bits <= xMax;
    })
    .map((id) => {
      const meta = getCurveMeta(id);
      const sec = expectedSec(meta.effectiveSecurityBits, RATE_REF_OPS_PER_SEC, includeFloor);
      return {
        id,
        label: shortLabel(id),
        bits: meta.effectiveSecurityBits,
        sec,
        accent: CURVE_PRESENTATION[id].accent,
      };
    });

  // Mobile-native 1:1 SVG geometry (no horizontal clipping on 390px viewports)
  const mw = 350;
  const mh = 236;
  const mPadL = 44;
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
      .map((b) => `${mxOf(b).toFixed(1)},${myOfSec(expectedSec(b, RATE_REF_OPS_PER_SEC, includeFloor)).toFixed(1)}`)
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
        isSolved || c.id === "secp112r1" || c.id === "p192" || c.id === "bn254";
      return {
        item: c,
        x: mxOf(c.effectiveSecurityBits),
        isSolved,
        isAnchor,
      };
    }),
    20,
    30
  );
  const mCorridorLabelBits = isPairing ? 76 : 74;
  const mCorridorLabelX = mxOf(mCorridorLabelBits);
  const mCorridorLabelY = myOfSec(
    expectedSec(mCorridorLabelBits, RATE_REF_OPS_PER_SEC, includeFloor)
  );

  // Label position for the diagonal corridor annotation
  const corridorLabelBits = isPairing ? 76 : 70;
  const corridorLabelX = xOf(corridorLabelBits);
  const corridorLabelY = yOfSec(expectedSec(corridorLabelBits, RATE_REF_OPS_PER_SEC, includeFloor));

  // 2D collision-free label placement for both desktop and mobile plots
  const desktopFixedObstacles: Rect[] = [];
  const universeTick = yTicks.find((t) => t.subtle);
  if (universeTick && universeTick.subtle) {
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
  if (includeFloor) {
    desktopFixedObstacles.push(
      computeTextBox(
        xOf(50) + 5,
        yOfSec(NETWORK_FLOOR_SEC) + 3,
        "start",
        estimateLabelWidth("~0.8s publish floor", 9.5),
        9.5
      )
    );
  }
  desktopFixedObstacles.push(
    computeTextBox(
      corridorLabelX - 8,
      corridorLabelY - 22,
      "end",
      estimateLabelWidth("Expected generic band (10¹⁰–10¹³ ops/s)", 10),
      10
    ),
    computeTextBox(
      xOf(isPairing ? 94 : 80),
      yOfLog(2.4),
      "middle",
      estimateLabelWidth("asymptotic outlier zone", 10),
      10
    )
  );
  if (prodBits <= xMax) {
    desktopFixedObstacles.push(
      computeTextBox(
        xOf(prodBits) + 5,
        padT + 11,
        "start",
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
    ...unbrokenMilestones.map((m) => ({
      id: m.id,
      text: m.label,
      cx: xOf(m.bits),
      cy: yOfSec(m.sec),
      dotRadius: 3.4,
      fontSize: 9.5,
      priority: 1,
      preferSide: "below" as const,
    })),
  ];
  const desktopPlacedList = placeChartLabels(desktopLabelInputs, {
    bounds: {
      left: padL + 3,
      right: w - padR - 3,
      top: 6,
      bottom: h - padB - 3,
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

  const mobileFixedObstacles: Rect[] = [];
  const mUniverseTick = mYTicks.find((t) => t.subtle);
  if (mUniverseTick && mUniverseTick.subtle) {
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
    computeTextBox(
      mCorridorLabelX - 4,
      Math.max(mPadT + 26, mCorridorLabelY - 16),
      "end",
      estimateLabelWidth("Generic band (10¹⁰–10¹³ ops/s)", 9.5),
      9.5
    ),
    computeTextBox(
      mxOf(isPairing ? 84 : 76),
      myOfLog(2.1),
      "middle",
      estimateLabelWidth("outlier zone", 9),
      9
    )
  );
  if (prodBits <= xMax) {
    mobileFixedObstacles.push(
      computeTextBox(
        mxOf(prodBits) - 4,
        mPadT + 10,
        "end",
        estimateLabelWidth("Prod line", 8.5),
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
    ...unbrokenMilestones.map((m) => ({
      id: m.id,
      text: m.label,
      cx: mxOf(m.bits),
      cy: myOfSec(m.sec),
      dotRadius: 3.0,
      fontSize: 8.5,
      priority: 1,
      preferSide: "below" as const,
    })),
  ];
  const mobilePlacedList = placeChartLabels(mobileLabelInputs, {
    bounds: {
      left: mPadL + 2,
      right: mw - mPadR - 2,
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
      className="pt-4 space-y-3"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <div className="space-y-0.5">
          <h2
            id="hof-scaling-heading"
            className="font-editorial text-[20px] sm:text-[22px] font-medium tracking-[-0.015em] text-ink leading-tight"
          >
            Observed breaks vs. generic scaling
          </h2>
          <p className="text-xs text-ink-secondary max-w-[74ch]">
            {isPairing
              ? "Fastest breaks on a log–log scale against expected target-field NFS / rho work (10¹⁰–10¹³ op-equiv/s). Points far below the band would indicate faster-than-expected descent."
              : "Fastest breaks on a log–log scale against expected Pollard's rho time (2ᵏ ops at 10¹⁰–10¹³ ops/s). Points far below the shaded band would suggest a sub-generic breakthrough."}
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

      {/* Mobile touch selector pills so readers can inspect any curve without mouse hover */}
      {plotted.length > 1 && (
        <div
          role="group"
          aria-label="Inspect curve on scaling chart"
          className="sm:hidden flex flex-wrap items-center gap-1.5"
        >
          {plotted.map((p) => {
            const isSelected = activePoint?.curveId === p.curveId;
            return (
              <button
                key={p.curveId}
                type="button"
                onClick={() => setHoveredCurveId(p.curveId)}
                style={{
                  borderColor: isSelected ? p.accent : undefined,
                  color: isSelected ? p.accent : undefined,
                  backgroundColor: isSelected
                    ? `color-mix(in srgb, ${p.accent} 14%, var(--bg-paper-lift))`
                    : undefined,
                }}
                className={`px-2 py-1 rounded-[3px] border text-[11px] tabular transition-colors cursor-pointer ${
                  isSelected
                    ? "font-semibold"
                    : "border-ink/14 text-ink-secondary bg-paper-lift/60"
                }`}
              >
                {p.label}
              </button>
            );
          })}
        </div>
      )}

      {/* Live readout strip — calm single-line editorial telemetry */}
      {activePoint && (
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-xs text-ink-secondary border-t border-ink/10 pt-2">
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 tabular">
            <button
              type="button"
              onClick={() => onOpenCurve?.(activePoint.curveId)}
              className="font-semibold hover:underline underline-offset-2 cursor-pointer"
              style={{ color: activePoint.accent }}
            >
              {activePoint.label}
            </button>
            <span className="text-ink-muted">
              ({isPairing && activePoint.bits >= 34 ? "~" : ""}2{formatSuperscriptInt(activePoint.bits)})
            </span>
            <span>·</span>
            <span className="font-semibold text-ink">
              {formatDurationMs(Math.round(activePoint.bestSec * 1000))}
            </span>
            <span>by {activePoint.bestEntry.handle}</span>
            <span className="text-ink-muted">
              · implied {formatOpsRate(activePoint.impliedOpsPerSec)}
            </span>
            {activePoint.isOutlier && (
              <span className="font-semibold text-crimson">· below generic band</span>
            )}
          </div>
          <div className="text-[11.5px] text-ink-muted tabular">
            Generic 10¹⁰–10¹³ ops/s range:{" "}
            <span className="text-ink-body">
              {formatLongDurationSec(activePoint.expectedFastSec)} –{" "}
              {formatLongDurationSec(activePoint.expectedSlowSec)}
            </span>
          </div>
        </div>
      )}

      {/* Mobile (< sm): Native 1:1 non-clipping SVG plot */}
      <div className="sm:hidden space-y-2">
        <svg
          viewBox={`0 0 ${mw} ${mh}`}
          className="w-full h-auto block select-none"
          role="img"
          aria-label={`Log-log scaling chart of ${isPairing ? "pairing-friendly" : "prime"} curve break times versus expected generic algorithm times`}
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
            const isSolved = recordsById.get(c.id)?.totalSolves ? true : false;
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
            {isPairing ? "Effective work (log₂ op-equiv)" : "Pollard's rho work (log₂ ops)"}
          </text>

          <g clipPath={`url(#hof-plot-clip-mobile-${track})`}>
            <path d={mBandPath} fill="var(--accent-oxblood)" fillOpacity={0.08} />
            <path
              d={mRefPath}
              fill="none"
              stroke="var(--accent-oxblood)"
              strokeOpacity={0.44}
              strokeDasharray="3 3"
              strokeWidth={1.2}
            />
          </g>

          <text
            x={mCorridorLabelX - 4}
            y={Math.max(mPadT + 26, mCorridorLabelY - 16)}
            textAnchor="end"
            fill="var(--accent-oxblood)"
            fillOpacity={0.82}
            fontSize="9.5"
            fontStyle="italic"
            fontFamily="Newsreader, Georgia, serif"
          >
            Generic band (10¹⁰–10¹³ ops/s)
          </text>

          <text
            x={mxOf(isPairing ? 84 : 76)}
            y={myOfLog(2.1)}
            textAnchor="middle"
            fill="var(--ink-faint)"
            fillOpacity={0.75}
            fontSize="9"
            fontStyle="italic"
            fontFamily="Newsreader, Georgia, serif"
          >
            outlier zone
          </text>

          {prodBits <= xMax && (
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
                Prod line
              </text>
            </g>
          )}

          {/* Hairline leaders for displaced mobile curve & milestone labels (painted below dots) */}
          {mobilePlacedList.map((pl) => {
            if (!pl.leader) return null;
            const curve = plotted.find((p) => p.curveId === pl.id);
            const isSelected = curve && activePoint?.curveId === curve.curveId;
            return (
              <line
                key={`m-leader-${pl.id}`}
                x1={pl.leader.x1}
                y1={pl.leader.y1}
                x2={pl.leader.x2}
                y2={pl.leader.y2}
                stroke={isSelected && curve ? curve.accent : "var(--ink-muted)"}
                strokeOpacity={isSelected ? 0.65 : 0.36}
                strokeWidth={0.85}
              />
            );
          })}

          {unbrokenMilestones.map((m) => {
            const cx = mxOf(m.bits);
            const cy = myOfSec(m.sec);
            const placed = mobilePlacedById.get(m.id);
            return (
              <g key={m.id} opacity={0.74}>
                <circle
                  cx={cx}
                  cy={cy}
                  r={2.8}
                  fill="var(--bg-paper)"
                  stroke={m.accent}
                  strokeWidth={1.2}
                />
                <text
                  x={placed?.x ?? cx}
                  y={placed?.y ?? cy + 12}
                  textAnchor={placed?.textAnchor ?? "middle"}
                  fill="var(--ink-muted)"
                  stroke="var(--bg-paper)"
                  strokeWidth={2.5}
                  strokeLinejoin="round"
                  paintOrder="stroke"
                  fontSize="8.5"
                  fontFamily="Archivo, sans-serif"
                >
                  {m.label}
                </text>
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

          {/* Mobile primary dots */}
          {plotted.map((p) => {
            const cx = mxOf(p.bits);
            const cy = myOfSec(p.bestSec);
            const isSelected = activePoint?.curveId === p.curveId;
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

          {/* Mobile collision-free curve labels (active label painted last on top) */}
          {[...plotted]
            .sort((a, b) =>
              a.curveId === activePoint?.curveId
                ? 1
                : b.curveId === activePoint?.curveId
                  ? -1
                  : 0
            )
            .map((p) => {
              const placed = mobilePlacedById.get(p.curveId);
              const isSelected = activePoint?.curveId === p.curveId;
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

        {offAxisHorizon && (
          <p className="text-[11px] text-ink-muted leading-snug tabular">
            <span className="font-editorial italic text-prod-line">Off-chart horizon:</span>{" "}
            {isPairing
              ? "BLS12-381 (~2¹²⁴, ~10¹⁸ yr)"
              : `${primeProdHorizon.proseRange} (${primeProdHorizon.opsRange}, ${primeProdHorizon.yearsRange})`}
          </p>
        )}
      </div>

      {/* Desktop (>= sm): Open-paper monograph SVG plot */}
      <div className="hidden sm:block overflow-x-auto">
        <svg
          viewBox={`0 0 ${w} ${h}`}
          className="w-full min-w-[640px] h-auto select-none"
          role="img"
          aria-label={`Log-log scaling chart of ${isPairing ? "pairing-friendly" : "prime"} curve break times versus expected generic algorithm times`}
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

          {/* Subtle vertical tick marks at each curve's work level */}
          {xTickCurves.map((c) => {
            const x = xOf(c.effectiveSecurityBits);
            const isSolved = recordsById.get(c.id)?.totalSolves ? true : false;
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
            y={h - 6}
            textAnchor="middle"
            fill="var(--ink-muted)"
            fontSize="10.5"
            fontFamily="Archivo, sans-serif"
          >
            {isPairing
              ? "Effective security work (log₂ op-equivalent)"
              : "Expected Pollard's rho work (log₂ operations)"}
          </text>

          {/* Subtle horizontal ~0.8s network/publish floor on Elapsed mode (placed in clean open space to the right) */}
          {includeFloor && (
            <g>
              <line
                x1={padL}
                y1={yOfSec(NETWORK_FLOOR_SEC)}
                x2={xOf(50)}
                y2={yOfSec(NETWORK_FLOOR_SEC)}
                stroke="var(--ink-faint)"
                strokeOpacity={0.35}
                strokeDasharray="2 3"
                strokeWidth={1}
              />
              <text
                x={xOf(50) + 5}
                y={yOfSec(NETWORK_FLOOR_SEC) + 3}
                fill="var(--ink-faint)"
                fontSize="9.5"
                fontStyle="italic"
                fontFamily="Newsreader, Georgia, serif"
              >
                ~0.8s publish floor
              </text>
            </g>
          )}

          {/* Shaded expected generic-algorithm corridor (10^10 to 10^13 ops/s), cleanly clipped to plot bounds */}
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

          {/* Quiet annotation along the generic corridor */}
          <text
            x={corridorLabelX - 8}
            y={corridorLabelY - 22}
            textAnchor="end"
            fill="var(--accent-oxblood)"
            fillOpacity={0.78}
            fontSize="10"
            fontStyle="italic"
            fontFamily="Newsreader, Georgia, serif"
          >
            Expected generic band (10¹⁰–10¹³ ops/s)
          </text>

          {/* Quiet callout in the empty sub-generic outlier zone */}
          <text
            x={xOf(isPairing ? 94 : 80)}
            y={yOfLog(2.4)}
            textAnchor="middle"
            fill="var(--ink-faint)"
            fillOpacity={0.72}
            fontSize="10"
            fontStyle="italic"
            fontFamily="Newsreader, Georgia, serif"
          >
            asymptotic outlier zone
          </text>

          {/* In-axis Production Use Line for Pairing track (or if Prime axis extended past 126) */}
          {prodBits <= xMax && (
            <g>
              <line
                x1={xOf(prodBits)}
                y1={padT}
                x2={xOf(prodBits)}
                y2={h - padB}
                stroke="var(--accent-prod-line)"
                strokeOpacity={0.45}
                strokeDasharray="3 3"
                strokeWidth={1.25}
              />
              <text
                x={xOf(prodBits) + 5}
                y={padT + 11}
                fill="var(--accent-prod-line)"
                fontSize="9.5"
                fontStyle="italic"
                fontFamily="Newsreader, Georgia, serif"
              >
                Production line
              </text>
            </g>
          )}

          {/* Hairline leaders for displaced desktop curve & milestone labels (painted below dots) */}
          {desktopPlacedList.map((pl) => {
            if (!pl.leader) return null;
            const curve = plotted.find((p) => p.curveId === pl.id);
            const isHovered = curve && activePoint?.curveId === curve.curveId;
            return (
              <line
                key={`leader-${pl.id}`}
                x1={pl.leader.x1}
                y1={pl.leader.y1}
                x2={pl.leader.x2}
                y2={pl.leader.y2}
                stroke={isHovered && curve ? curve.accent : "var(--ink-muted)"}
                strokeOpacity={isHovered ? 0.65 : 0.36}
                strokeWidth={0.9}
              />
            );
          })}

          {/* Unbroken future milestones along the 10^12 centerline */}
          {unbrokenMilestones.map((m) => {
            const cx = xOf(m.bits);
            const cy = yOfSec(m.sec);
            const placed = desktopPlacedById.get(m.id);
            return (
              <g key={m.id} opacity={0.74}>
                <circle
                  cx={cx}
                  cy={cy}
                  r={3.2}
                  fill="var(--bg-paper)"
                  stroke={m.accent}
                  strokeWidth={1.3}
                />
                <text
                  x={placed?.x ?? cx}
                  y={placed?.y ?? cy + 14}
                  textAnchor={placed?.textAnchor ?? "middle"}
                  fill="var(--ink-muted)"
                  stroke="var(--bg-paper)"
                  strokeWidth={2.8}
                  strokeLinejoin="round"
                  paintOrder="stroke"
                  fontSize="9.5"
                  fontFamily="Archivo, sans-serif"
                >
                  {m.label}
                </text>
              </g>
            );
          })}

          {/* Off-axis high-security horizon callout */}
          {offAxisHorizon && (
            <g>
              <line
                x1={w - padR + 10}
                y1={padT}
                x2={w - padR + 10}
                y2={h - padB}
                stroke={isPairing ? "var(--ink-faint)" : "var(--accent-prod-line)"}
                strokeOpacity={0.42}
                strokeDasharray="3 3"
                strokeWidth={1.25}
              />
              {isPairing ? (
                <>
                  <text
                    x={w - padR + 18}
                    y={padT + 14}
                    fill="var(--accent-prod-line)"
                    fontSize="10"
                    fontWeight={600}
                    fontFamily="Archivo, sans-serif"
                  >
                    Beyond chart
                  </text>
                  <text
                    x={w - padR + 18}
                    y={padT + 30}
                    fill="var(--ink-muted)"
                    fontSize="9.5"
                    fontFamily="Archivo, sans-serif"
                  >
                    BLS12-381 · ~2¹²⁴
                  </text>
                  <text
                    x={w - padR + 18}
                    y={padT + 44}
                    fill="var(--ink-faint)"
                    fontSize="9.5"
                    fontStyle="italic"
                    fontFamily="Newsreader, Georgia, serif"
                  >
                    ~10¹⁸ yr off-chart
                  </text>
                </>
              ) : (
                <>
                  <text
                    x={w - padR + 18}
                    y={padT + 14}
                    fill="var(--accent-prod-line)"
                    fontSize="10"
                    fontWeight={600}
                    fontFamily="Archivo, sans-serif"
                  >
                    Production line
                  </text>
                  <text
                    x={w - padR + 18}
                    y={padT + 31}
                    fill="var(--ink-body)"
                    fontSize="9.5"
                    fontFamily="Archivo, sans-serif"
                  >
                    {primeProdHorizon.arrowRange}
                  </text>
                  <text
                    x={w - padR + 18}
                    y={padT + 46}
                    fill="var(--ink-muted)"
                    fontSize="9.5"
                    fontFamily="Archivo, sans-serif"
                  >
                    {primeProdHorizon.opsRange}
                  </text>
                  <text
                    x={w - padR + 18}
                    y={padT + 61}
                    fill="var(--ink-faint)"
                    fontSize="9.5"
                    fontStyle="italic"
                    fontFamily="Newsreader, Georgia, serif"
                  >
                    {primeProdHorizon.yearsRange} off-chart
                  </text>
                </>
              )}
            </g>
          )}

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
            const isHovered = activePoint?.curveId === p.curveId;
            return (
              <g
                key={`dot-${p.curveId}`}
                className="cursor-pointer"
                onMouseEnter={() => setHoveredCurveId(p.curveId)}
                onMouseLeave={() => setHoveredCurveId(null)}
                onClick={() => onOpenCurve?.(p.curveId)}
              >
                {/* Invisible hit target */}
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

          {/* Observed #1 collision-free curve labels (hovered label painted last on top) */}
          {[...plotted]
            .sort((a, b) =>
              a.curveId === activePoint?.curveId
                ? 1
                : b.curveId === activePoint?.curveId
                  ? -1
                  : 0
            )
            .map((p) => {
              const placed = desktopPlacedById.get(p.curveId);
              const isHovered = activePoint?.curveId === p.curveId;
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
