import { useCallback, useMemo, useState } from "react";
import { Link } from "react-router";
import { ArrowLeft, ExternalLink } from "@/components/icons";
import { Sub, Sup } from "@/components/MathText";
import { SubexpMasterSequence } from "@/components/SubexpMasterSequence";
import { SubexpStagePlate } from "@/components/SubexpStagePlate";
import { cn } from "@/lib/format";
import { stageArrowsFrequencyAt, stagePinchStateAt } from "@/lib/subexpStageRenderer";
import {
  buildBinarySearchTraceForSecret,
  computeContinuousNodalPhasor,
  formatToyPoint,
  LIVE_8CHILD_GRAM,
  TOY_SECRET_D,
} from "@/lib/subexpTrace";

type HorizonView = "far" | "deployed";

const SQRT_12 = Math.sqrt(12);
const SQRT_6 = Math.sqrt(6);
const DEFAULT_LOWER_COEFF_K = 20;
const LOWER_COEFF_PRESETS = [0, 10, 20, 40, 60] as const;

function rhoLog2(b: number): number {
  return 0.5 * b;
}

function zhangGeneralLeadLog2(b: number): number {
  return SQRT_12 * Math.sqrt(b * Math.log2(b));
}

function zhangSpecialLeadLog2(b: number): number {
  return SQRT_6 * Math.sqrt(b * Math.log2(b));
}

function zhangWithOverheadLog2(b: number, leadC: number, k: number): number {
  return leadC * Math.sqrt(b * Math.log2(b)) + k * Math.sqrt(b);
}

function solveCrossoverBits(leadC: number, k: number): number {
  let lo = 16;
  let hi = 1e9;
  for (let i = 0; i < 72; i++) {
    const mid = (lo + hi) * 0.5;
    if (zhangWithOverheadLog2(mid, leadC, k) > rhoLog2(mid)) {
      lo = mid;
    } else {
      hi = mid;
    }
  }
  return (lo + hi) * 0.5;
}

const DEP_B_MIN = 64;
const DEP_B_MAX = 640;
const DEP_Y_MIN = 0;
const DEP_Y_MAX = 800;
const DEP_X_TICKS = [128, 192, 256, 384, 521, 640] as const;
const DEP_Y_TICKS = [0, 200, 400, 600, 800] as const;
const MOB_DEP_Y_TICKS = [0, 400, 800] as const;

const VB_W = 860;
const VB_H = 368;
const PAD_L = 56;
const PAD_R = 206;
const PAD_T = 28;
const PAD_B = 46;
const PLOT_W = VB_W - PAD_L - PAD_R;
const PLOT_H = VB_H - PAD_T - PAD_B;

const FAR_LOG_B_MIN = 6;
const FAR_LOG_B_MAX = 22;
const FAR_LOG_Y_MIN = 4;
const FAR_LOG_Y_MAX = 21;

const FAR_X_TICKS = [
  { b: 64, label: "64b" },
  { b: 256, label: "256b" },
  { b: 1024, label: "1k" },
  { b: 4096, label: "4k" },
  { b: 16384, label: "16k" },
  { b: 65536, label: "64k" },
  { b: 262144, label: "256k" },
  { b: 1048576, label: "1M" },
  { b: 4194304, label: "4M" },
] as const;

const FAR_Y_TICKS = [
  { w: 32, label: "32" },
  { w: 128, label: "128" },
  { w: 1024, label: "1k" },
  { w: 8192, label: "8k" },
  { w: 65536, label: "64k" },
  { w: 524288, label: "512k" },
  { w: 2097152, label: "2M" },
] as const;

function resolveLegendPositions<T extends { id: string; rawY: number }>(
  items: readonly T[],
  minY: number,
  maxY: number,
  minGap = 15
): Array<T & { y: number }> {
  const sorted = [...items].sort((a, b) => a.rawY - b.rawY).map((it) => ({ ...it, y: Math.max(minY, Math.min(maxY, it.rawY)) }));
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i].y - sorted[i - 1].y < minGap) {
      sorted[i].y = sorted[i - 1].y + minGap;
    }
  }
  if (sorted.length > 0 && sorted[sorted.length - 1].y > maxY) {
    sorted[sorted.length - 1].y = maxY;
    for (let i = sorted.length - 2; i >= 0; i--) {
      if (sorted[i + 1].y - sorted[i].y < minGap) {
        sorted[i].y = sorted[i + 1].y - minGap;
      }
    }
  }
  return sorted;
}

// Mobile compact SVG viewport (360px wide -> 11-unit text renders at ~10.7px on 390px screens!)
const MOB_W = 360;
const MOB_H = 264;
const MOB_L = 42;
const MOB_R = 14;
const MOB_T = 24;
const MOB_B = 34;
const MOB_PW = MOB_W - MOB_L - MOB_R;
const MOB_PH = MOB_H - MOB_T - MOB_B;

function xMobDep(b: number): number {
  return MOB_L + ((b - DEP_B_MIN) / (DEP_B_MAX - DEP_B_MIN)) * MOB_PW;
}
function yMobDepRaw(val: number): number {
  return MOB_T + MOB_PH - ((val - DEP_Y_MIN) / (DEP_Y_MAX - DEP_Y_MIN)) * MOB_PH;
}
function yMobDep(val: number): number {
  const c = Math.max(DEP_Y_MIN, Math.min(DEP_Y_MAX, val));
  return yMobDepRaw(c);
}
function xMobFar(b: number): number {
  const lb = Math.max(FAR_LOG_B_MIN, Math.min(FAR_LOG_B_MAX, Math.log2(b)));
  return MOB_L + ((lb - FAR_LOG_B_MIN) / (FAR_LOG_B_MAX - FAR_LOG_B_MIN)) * MOB_PW;
}
function yMobFar(val: number): number {
  const ly = Math.max(FAR_LOG_Y_MIN, Math.min(FAR_LOG_Y_MAX, Math.log2(Math.max(16, val))));
  return MOB_T + MOB_PH - ((ly - FAR_LOG_Y_MIN) / (FAR_LOG_Y_MAX - FAR_LOG_Y_MIN)) * MOB_PH;
}
function buildMobDepLine(fn: (b: number) => number, steps = 64): string {
  const pts: string[] = [];
  for (let i = 0; i <= steps; i++) {
    const b = DEP_B_MIN + ((DEP_B_MAX - DEP_B_MIN) * i) / steps;
    pts.push(`${xMobDep(b).toFixed(1)},${yMobDepRaw(fn(b)).toFixed(1)}`);
  }
  return pts.join(" ");
}
function buildMobDepBand(
  lowFn: (b: number) => number,
  highFn: (b: number) => number,
  steps = 64
): string {
  const top: string[] = [];
  const bot: string[] = [];
  for (let i = 0; i <= steps; i++) {
    const b = DEP_B_MIN + ((DEP_B_MAX - DEP_B_MIN) * i) / steps;
    const x = xMobDep(b).toFixed(1);
    top.push(`${x},${yMobDepRaw(highFn(b)).toFixed(1)}`);
    bot.push(`${x},${yMobDepRaw(lowFn(b)).toFixed(1)}`);
  }
  return [...top, ...bot.reverse()].join(" ");
}
function buildMobFarLine(fn: (b: number) => number, steps = 72): string {
  const pts: string[] = [];
  for (let i = 0; i <= steps; i++) {
    const b = Math.pow(2, FAR_LOG_B_MIN + ((FAR_LOG_B_MAX - FAR_LOG_B_MIN) * i) / steps);
    pts.push(`${xMobFar(b).toFixed(1)},${yMobFar(fn(b)).toFixed(1)}`);
  }
  return pts.join(" ");
}
function buildMobFarBand(lowFn: (b: number) => number, highFn: (b: number) => number, steps = 72): string {
  const top: string[] = [];
  const bot: string[] = [];
  for (let i = 0; i <= steps; i++) {
    const b = Math.pow(2, FAR_LOG_B_MIN + ((FAR_LOG_B_MAX - FAR_LOG_B_MIN) * i) / steps);
    const x = xMobFar(b).toFixed(1);
    top.push(`${x},${yMobFar(highFn(b)).toFixed(1)}`);
    bot.push(`${x},${yMobFar(lowFn(b)).toFixed(1)}`);
  }
  return [...top, ...bot.reverse()].join(" ");
}

// Exact bare leading-term crossings against b/2:
// sqrt(12) * sqrt(b log2 b) = b/2  <=>  b = 48 log2 b  =>  b ≈ 417.94
// sqrt(6)  * sqrt(b log2 b) = b/2  <=>  b = 24 log2 b  =>  b ≈ 179.76
const GENERAL_LEAD_CROSS_B = solveCrossoverBits(SQRT_12, 0);
const SPECIAL_LEAD_CROSS_B = solveCrossoverBits(SQRT_6, 0);

interface DeployedCurveSpec {
  id: string;
  name: string;
  bits: number;
  family: "cm6" | "general";
  rhoNote?: string;
  summary: string;
}

const DEPLOYED_CURVES: readonly DeployedCurveSpec[] = [
  {
    id: "p192",
    name: "P-192",
    bits: 192,
    family: "general",
    summary: "Retired NIST prime curve with random CM discriminant (general √12 family).",
  },
  {
    id: "ed25519",
    name: "Ed25519",
    bits: 253,
    family: "general",
    summary: "253-bit prime subgroup inside a 255-bit field with random CM discriminant (general √12 family).",
  },
  {
    id: "secp256k1",
    name: "secp256k1",
    bits: 256,
    family: "cm6",
    rhoNote: "126.7 GLV",
    summary:
      "Koblitz curve (p >= 5, j = 0, fundamental discriminant D_K = 3, conductor 1): satisfies Zhang’s published c <= √6 small-CM theorem.",
  },
  {
    id: "p256",
    name: "P-256",
    bits: 256,
    family: "general",
    summary: "NIST prime curve with random CM discriminant (general √12 family).",
  },
  {
    id: "p384",
    name: "P-384",
    bits: 384,
    family: "general",
    summary: "NIST prime curve with random CM discriminant (general √12 family).",
  },
  {
    id: "ed448",
    name: "Ed448",
    bits: 446,
    family: "general",
    summary: "446-bit prime subgroup inside a 448-bit Goldilocks field (general √12 family).",
  },
  {
    id: "p521",
    name: "P-521",
    bits: 521,
    family: "general",
    summary: "Largest standard prime curve (general √12 family).",
  },
];

function xFar(b: number): number {
  const lb = Math.max(FAR_LOG_B_MIN, Math.min(FAR_LOG_B_MAX, Math.log2(b)));
  return PAD_L + ((lb - FAR_LOG_B_MIN) / (FAR_LOG_B_MAX - FAR_LOG_B_MIN)) * PLOT_W;
}

function yFar(val: number): number {
  const ly = Math.max(FAR_LOG_Y_MIN, Math.min(FAR_LOG_Y_MAX, Math.log2(Math.max(16, val))));
  return PAD_T + PLOT_H - ((ly - FAR_LOG_Y_MIN) / (FAR_LOG_Y_MAX - FAR_LOG_Y_MIN)) * PLOT_H;
}

function buildFarLine(fn: (b: number) => number, steps = 112): string {
  const pts: string[] = [];
  for (let i = 0; i <= steps; i++) {
    const b = Math.pow(2, FAR_LOG_B_MIN + ((FAR_LOG_B_MAX - FAR_LOG_B_MIN) * i) / steps);
    pts.push(`${xFar(b).toFixed(1)},${yFar(fn(b)).toFixed(1)}`);
  }
  return pts.join(" ");
}

function buildFarBand(lowFn: (b: number) => number, highFn: (b: number) => number, steps = 112): string {
  const top: string[] = [];
  const bot: string[] = [];
  for (let i = 0; i <= steps; i++) {
    const b = Math.pow(2, FAR_LOG_B_MIN + ((FAR_LOG_B_MAX - FAR_LOG_B_MIN) * i) / steps);
    const x = xFar(b).toFixed(1);
    top.push(`${x},${yFar(highFn(b)).toFixed(1)}`);
    bot.push(`${x},${yFar(lowFn(b)).toFixed(1)}`);
  }
  return [...top, ...bot.reverse()].join(" ");
}

function xDep(b: number): number {
  return PAD_L + ((b - DEP_B_MIN) / (DEP_B_MAX - DEP_B_MIN)) * PLOT_W;
}

function yDepRaw(val: number): number {
  return PAD_T + PLOT_H - ((val - DEP_Y_MIN) / (DEP_Y_MAX - DEP_Y_MIN)) * PLOT_H;
}

function yDep(val: number): number {
  const c = Math.max(DEP_Y_MIN, Math.min(DEP_Y_MAX, val));
  return yDepRaw(c);
}

function buildDepLine(fn: (b: number) => number, steps = 96): string {
  const pts: string[] = [];
  for (let i = 0; i <= steps; i++) {
    const b = DEP_B_MIN + ((DEP_B_MAX - DEP_B_MIN) * i) / steps;
    pts.push(`${xDep(b).toFixed(1)},${yDepRaw(fn(b)).toFixed(1)}`);
  }
  return pts.join(" ");
}

function buildDepBand(
  lowFn: (b: number) => number,
  highFn: (b: number) => number,
  steps = 96
): string {
  const top: string[] = [];
  const bot: string[] = [];
  for (let i = 0; i <= steps; i++) {
    const b = DEP_B_MIN + ((DEP_B_MAX - DEP_B_MIN) * i) / steps;
    const x = xDep(b).toFixed(1);
    top.push(`${x},${yDepRaw(highFn(b)).toFixed(1)}`);
    bot.push(`${x},${yDepRaw(lowFn(b)).toFixed(1)}`);
  }
  return [...top, ...bot.reverse()].join(" ");
}

// Precompute static reference polylines once at module load so slider drags never rebuild them
const STATIC_DEP_RHO = buildDepLine(rhoLog2);
const STATIC_DEP_BARE_GEN = buildDepLine(zhangGeneralLeadLog2);
const STATIC_DEP_BARE_SPEC = buildDepLine(zhangSpecialLeadLog2);
const STATIC_MOB_DEP_RHO = buildMobDepLine(rhoLog2);
const STATIC_MOB_DEP_BARE_GEN = buildMobDepLine(zhangGeneralLeadLog2);
const STATIC_MOB_DEP_BARE_SPEC = buildMobDepLine(zhangSpecialLeadLog2);

const STATIC_FAR_RHO = buildFarLine(rhoLog2);
const STATIC_FAR_BARE_GEN = buildFarLine(zhangGeneralLeadLog2);
const STATIC_FAR_BARE_SPEC = buildFarLine(zhangSpecialLeadLog2);
const STATIC_MOB_FAR_RHO = buildMobFarLine(rhoLog2);
const STATIC_MOB_FAR_BARE_GEN = buildMobFarLine(zhangGeneralLeadLog2);
const STATIC_MOB_FAR_BARE_SPEC = buildMobFarLine(zhangSpecialLeadLog2);

function fmtExp(val: number): string {
  if (val >= 1_000_000) return `${(val / 1_000_000).toFixed(2)}M`;
  if (val >= 10_000) return `${(val / 1_000).toFixed(1)}k`;
  if (val >= 1_000) return Math.round(val).toLocaleString("en-US");
  return val.toFixed(1);
}

function fmtBitsShort(val: number): string {
  if (val >= 1_000_000) return `${(val / 1_000_000).toFixed(1)}M`;
  if (val >= 1_000) return `${(val / 1_000).toFixed(1)}k`;
  return `${Math.round(val)}b`;
}

export function SubexponentialPage() {
  const isOgShowcase =
    typeof window !== "undefined" &&
    new URLSearchParams(window.location.search).get("og") === "1";

  const [secretD, setSecretD] = useState<number>(TOY_SECRET_D);
  const [pinnedH, setPinnedH] = useState<number | null>(null);
  const [platesResetNonce, setPlatesResetNonce] = useState<number>(0);
  const [p1, setP1] = useState<number>(isOgShowcase ? 0.86 : 0);
  const [p2, setP2] = useState<number>(isOgShowcase ? 0.72 : 0);
  const [p3, setP3] = useState<number>(isOgShowcase ? 0.9 : 0);
  const [p4, setP4] = useState<number>(isOgShowcase ? 0.86 : 0);

  const handleMasterRunOrReset = useCallback(() => {
    setPinnedH(null);
    setPlatesResetNonce((n) => n + 1);
  }, []);

  // Live telemetry readouts synchronized to each plate's Play progress (and pinnedH!)
  const p1Trace = useMemo(() => buildBinarySearchTraceForSecret(secretD), [secretD]);
  const p1SearchP = Math.max(0, Math.min(1, (p1 - 0.3) / 0.6));
  const p1RoundIdx = Math.min(
    p1Trace.steps.length - 1,
    Math.floor(p1SearchP * p1Trace.steps.length)
  );
  const p1Row = p1Trace.steps[p1RoundIdx];
  const p1Done = p1 >= 0.92;

  const p2State = stagePinchStateAt(p2);
  const p3Freq = pinnedH ?? stageArrowsFrequencyAt(p3);
  const p3Phasor = useMemo(() => computeContinuousNodalPhasor(3, 0, p3Freq, 2.4), [p3Freq]);
  const p4Recovered = p4 > 0.72;

  return (
    <main className="mx-auto w-full max-w-[920px] flex-1 px-5 sm:px-8 pt-7 pb-14 space-y-12">
      {/* Header aligned strictly to the 920px architectural spine */}
      <section className="grid grid-cols-1 sm:grid-cols-[auto_1fr] items-center gap-y-3 sm:gap-x-6">
        <div className="order-1 text-xs">
          <Link
            to="/algorithms"
            className="inline-flex items-center gap-1.5 py-1.5 text-ink-secondary hover:text-oxblood transition-colors"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Back to algorithms</span>
          </Link>
        </div>

        <div className="order-2 sm:order-3 sm:col-span-2 space-y-2.5 pt-0.5 sm:pt-1 max-w-[68ch]">
          <h1 className="font-editorial text-[28px] sm:text-[34px] font-medium tracking-[-0.02em] text-ink leading-[1.08]">
            How the Dec 2026 subexponential elliptic curve attack works
          </h1>
          <p className="text-sm leading-relaxed text-ink-body">
            Breaking an elliptic curve key means finding the hidden multiplier{" "}
            <code className="font-mono text-xs text-ink">d</code> that turns a public base point{" "}
            <code className="font-mono text-xs text-ink">G</code> into a target point{" "}
            <code className="font-mono text-xs text-ink">Q = [d]G</code> (the discrete logarithm).
            For forty years, every general attack scaled exponentially in key length: both
            randomized Pollard’s rho and deterministic baby-step giant-step take roughly{" "}
            <code className="font-mono text-xs text-ink">√N</code> steps in a group of{" "}
            <code className="font-mono text-xs text-ink">N</code> points.
          </p>
          <p className="text-sm leading-relaxed text-ink-body">
            In December 2026, Kaiyi Zhang posted a preprint (
            <a
              href="https://github.com/kzoacn/math"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-0.5 text-oxblood hover:underline"
            >
              <span>ec-dlog</span>
              <ExternalLink className="h-2.5 w-2.5 shrink-0" />
            </a>
            , still under independent review) claiming a subexponential method. Its step count grows
            slower than any fixed fraction of the key length in the exponent, with leading term{" "}
            <code className="font-mono text-xs text-oxblood">
              L<Sub>q</Sub>[1/2, √12] = 2
              <Sup>
                (√12 + o(1))√(b log
                <sub className="text-[0.82em] leading-none relative top-[0.18em] align-baseline">
                  2
                </sub>{" "}
                b)
              </Sup>
            </code>{" "}
            for a <code className="font-mono text-xs text-ink">b</code>-bit key over a field of size{" "}
            <code className="font-mono text-xs text-ink">q</code>.
          </p>
          <p className="text-sm leading-relaxed text-ink-body">
            <span className="font-editorial italic text-ink">Does it run on a toy curve?</span>{" "}
            Each piece can be checked individually on small fields below (and Zhang tests individual
            routines on small parameters), though running the full algebraic pipeline carries far
            too much overhead to beat checking 19 points directly. Press{" "}
            <span className="font-medium text-ink">Play all 4 parts</span> below to step through
            four conceptual toy examples, or inspect and drag each plate on its own.
          </p>
        </div>

        <nav
          aria-label="Page sections"
          className="order-3 sm:order-2 sm:justify-self-end flex flex-nowrap sm:flex-wrap items-center gap-x-4 gap-y-1 overflow-x-auto max-w-full pt-0.5 sm:pt-0 text-xs text-ink-secondary [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          <a href="#sequence" className="text-ink font-medium hover:text-oxblood whitespace-nowrap shrink-0">
            Sequence
          </a>
          <a href="#plate-halve" className="hover:text-oxblood whitespace-nowrap shrink-0">
            I. Halve
          </a>
          <a href="#plate-pinch" className="hover:text-oxblood whitespace-nowrap shrink-0">
            II. Pinch
          </a>
          <a href="#plate-arrows" className="hover:text-oxblood whitespace-nowrap shrink-0">
            III. Arrows
          </a>
          <a href="#plate-collapse" className="hover:text-oxblood whitespace-nowrap shrink-0">
            IV. Collapse
          </a>
          <a href="#scaling" className="text-oxblood hover:underline whitespace-nowrap shrink-0">
            V. Scaling
          </a>
        </nav>
      </section>

      {/* ========================================================================
          TOP PANORAMIC RUNNER: ALL 4 STAGES IN CONTINUOUS SEQUENCE
         ======================================================================== */}
      <SubexpMasterSequence
        secretD={secretD}
        onSecretDChange={setSecretD}
        pinnedH={pinnedH}
        onPinnedHChange={setPinnedH}
        onMasterRunOrReset={handleMasterRunOrReset}
      />

      {/* ========================================================================
          PLATE I: BINARY SEARCH ("20 QUESTIONS") & ZERO TEST
         ======================================================================== */}
      <section
        id="plate-halve"
        className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-start pt-6 border-t border-ink/12 scroll-mt-20"
      >
        <div className="lg:col-span-7">
          <SubexpStagePlate
            kind="halve"
            numeral="I"
            caption="3D base-4 digit cube & balance on E/𝔽_17 (order N = 19)"
            ariaLabel="Interactive 3D base-4 digit cube and brass balance halving the range 0 to 18 on a 19-point elliptic curve to pinpoint the secret multiplier"
            initialProgress={isOgShowcase ? 0.86 : 0}
            resetNonce={platesResetNonce}
            onProgressChange={setP1}
            secretD={secretD}
            onSecretDChange={setSecretD}
          />
        </div>

        <div className="lg:col-span-5 space-y-4 lg:pt-7">
          <h2 className="font-editorial italic text-base font-medium tracking-[-0.01em] text-ink leading-snug">
            Play 20 Questions instead of walking randomly
          </h2>
          <p className="text-sm leading-[1.68] text-ink-body">
            Instead of testing keys one by one, suppose an oracle answers one question for any
            range of numbers: does the hidden key sit in the left half or the right half? Cutting
            the range in half at each round (binary search) pinpoints a key out of 19 candidates in
            at most 5 questions, or out of a 256-bit group in 256 questions. The balance shows
            precomputed toy interval answers; Plates II–IV illustrate how Zhang evaluates such sums
            without scanning every key.
          </p>
          <p className="text-sm leading-[1.68] text-ink-body">
            To test a whole half at once, Zhang writes the unknown key as{" "}
            <code className="font-mono text-xs text-ink">s</code> base-
            <code className="font-mono text-xs text-ink">B</code> digits (here 3 base-4 digits cover
            0 to 18) and replaces point equality with a polynomial rule called an{" "}
            <span className="text-ink font-medium">elliptic net</span>. Its spike function{" "}
            <code className="font-mono text-xs text-ink">Ω</code> returns{" "}
            <code className="font-mono text-xs text-ink">0</code> on every wrong key and a nonzero
            value (<code className="font-mono text-xs text-ink">4 mod 17</code>) on the true key, so
            summing <code className="font-mono text-xs text-ink">Ω</code> across a half-interval
            tells you whether the key sits inside.
          </p>
          <div className="border-l-2 border-oxblood/45 pl-3.5 py-0.5 font-mono text-[11px] space-y-1 tabular">
            <div className="text-ink">
              Toy curve: y<Sup>2</Sup> = x<Sup>3</Sup> + 2x + 2 over 𝔽<Sub>17</Sub> · G = (5, 1), Q
              = {formatToyPoint(p1Trace.targetPoint)}
            </div>
            <div className="text-ink-subtle">
              {p1 < 0.05
                ? `Start: [0, 19) · 19 candidates ready for 5 binary-search rounds`
                : p1Done
                  ? `Result: [${secretD}, ${secretD + 1}) -> d = ${secretD} verified ([${secretD}]G = Q)`
                  : `Round ${p1RoundIdx + 1}/${p1Trace.steps.length}: test [${p1Row.testedHalf[0]}, ${p1Row.testedHalf[1]}) -> count ${p1Row.count}, keep [${p1Row.retained[0]}, ${p1Row.retained[1]})`}
            </div>
          </div>
        </div>
      </section>

      {/* ========================================================================
          PLATE II: PINCHING THE CURVE INTO A CROSSING LOOP (NODAL CURVE)
         ======================================================================== */}
      <section
        id="plate-pinch"
        className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-start pt-6 border-t border-ink/12 scroll-mt-20"
      >
        <div className="lg:col-span-7">
          <SubexpStagePlate
            kind="pinch"
            numeral="II"
            caption="Pinching 3D torus E_1 (S = 1) to crossed node E_0 (S = 0)"
            ariaLabel="Interactive 3D torus pinching into a self-crossing nodal curve where point addition turns into equal mod-17 clockwork arcs, then lifting back in k[[S]]"
            initialProgress={isOgShowcase ? 0.72 : 0}
            resetNonce={platesResetNonce}
            onProgressChange={setP2}
          />
        </div>

        <div className="lg:col-span-5 space-y-4 lg:pt-7">
          <h2 className="font-editorial italic text-base font-medium tracking-[-0.01em] text-ink leading-snug">
            Pinch the smooth curve until adding turns into multiplying
          </h2>
          <p className="text-sm leading-[1.68] text-ink-body">
            Summing an elliptic net over many candidates is hard on a smooth curve because the
            geometric chord-and-tangent rule for adding points scrambles coordinates. Zhang adds a
            slider variable <code className="font-mono text-xs text-ink">S</code> that smoothly
            pinches the curve from the real input (
            <code className="font-mono text-xs text-ink">S = 1</code>) into a self-crossing loop
            called a <span className="text-ink font-medium">nodal curve</span> (
            <code className="font-mono text-xs text-oxblood">S = 0</code>).
          </p>
          <p className="text-sm leading-[1.68] text-ink-body">
            On the nonsingular points of that pinched loop (excluding the crossing point), adding
            points turns into ordinary multiplication modulo 17. Because the 19-point curve does not
            map directly into the 16-element loop, the algorithm expands the net as a power series
            in <code className="font-mono text-xs text-ink">S</code> (written{" "}
            <code className="font-mono text-xs text-ink">k[[S]]</code>). It clears the shared
            denominator to get a polynomial in{" "}
            <code className="font-mono text-xs text-ink">S</code>, then evaluates back at{" "}
            <code className="font-mono text-xs text-ink">S = 1</code> before dividing.
          </p>
          <div className="border-l-2 border-oxblood/45 pl-3.5 py-0.5 font-mono text-[11px] space-y-1 tabular">
            <div className="text-ink">
              {p2State.returnT > 0.1
                ? `k[[S]] return lift S = ${p2State.returnT.toFixed(2)} (evaluating cleared polynomial)`
                : `Deformation variable S = ${p2State.sCurve.toFixed(2)} ${p2State.pinched ? "(crossed node)" : "(smooth torus)"}`}
            </div>
            <div className="text-ink-subtle">
              On node: T = (12, 9) ↦ u = 8 · 2T ↦ 8 × 8 ≡ 13 · 3T ↦ 8 × 13 ≡ 2 (mod 17)
            </div>
          </div>
        </div>
      </section>

      {/* ========================================================================
          PLATE III: SPINNING ARROWS (BELL-WEIGHTED PHASE SUMS)
         ======================================================================== */}
      <section
        id="plate-arrows"
        className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-start pt-6 border-t border-ink/12 scroll-mt-20"
      >
        <div className="lg:col-span-7">
          <SubexpStagePlate
            kind="arrows"
            numeral="III"
            caption="Gaussian-weighted phases & tip-to-tail sum (mod 29)"
            ariaLabel="Interactive 3D Gaussian-weighted phase slice unwinding across harmonics into a tip-to-tail complex sum"
            initialProgress={isOgShowcase ? 0.9 : 0}
            resetNonce={platesResetNonce}
            onProgressChange={setP3}
            pinnedH={pinnedH}
            onPinnedHChange={setPinnedH}
          />
        </div>

        <div className="lg:col-span-5 space-y-4 lg:pt-7">
          <h2 className="font-editorial italic text-base font-medium tracking-[-0.01em] text-ink leading-snug">
            Turn products into spinning arrows that cancel noise
          </h2>
          <p className="text-sm leading-[1.68] text-ink-body">
            Once the pinched curve turns point addition into products, a tiny lookup table of
            discrete logarithms modulo a small helper prime{" "}
            <code className="font-mono text-xs text-ink">ℓ</code> (here{" "}
            <code className="font-mono text-xs text-ink">ℓ = 29</code>) turns those products into
            angles around a circle. Each candidate gets a smooth{" "}
            <span className="text-ink font-medium">bell-curve weight</span> (a Gaussian) and a
            rotation angle quadratic in its digits, forming a{" "}
            <span className="text-ink font-medium">phase sum</span>.
          </p>
          <p className="text-sm leading-[1.68] text-ink-body">
            Watch the arrows chain tip-to-tail on the right: misaligned phases fold back on
            themselves, while special frequencies such as{" "}
            <code className="font-mono text-xs text-ink">h = 7</code> align on this illustrative 1D
            slice. Evaluating the full complex totals across frequencies{" "}
            <code className="font-mono text-xs text-ink">h</code> recovers remainders modulo each
            small prime <code className="font-mono text-xs text-ink">ℓ</code>; combining enough
            small primes (the Chinese Remainder Theorem) reconstructs the exact integer count.
          </p>
          <div className="border-l-2 border-oxblood/45 pl-3.5 py-0.5 font-mono text-[11px] space-y-1 tabular">
            <div className="text-ink">
              Harmonic h ={" "}
              {Math.abs(p3Freq - Math.round(p3Freq)) < 0.05 ? Math.round(p3Freq) : p3Freq.toFixed(2)}{" "}
              · S = {p3Phasor.totalRe.toFixed(2)} {p3Phasor.totalIm >= 0 ? "+" : "-"}{" "}
              {Math.abs(p3Phasor.totalIm).toFixed(2)}i (|S| = {p3Phasor.totalMag.toFixed(2)})
            </div>
            <div className="text-ink-subtle">
              1D slice (x1 = 3, x2 = 0) · ℓ = 29 (28 steps) · σ = 2.4
            </div>
          </div>
        </div>
      </section>

      {/* ========================================================================
          PLATE IV: COLLAPSING THE TREE (SINGLE-CHILD GRAM HALVING)
         ======================================================================== */}
      <section
        id="plate-collapse"
        className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-start pt-6 border-t border-ink/12 scroll-mt-20"
      >
        <div className="lg:col-span-7">
          <SubexpStagePlate
            kind="collapse"
            numeral="IV"
            caption="8^k branching vs. Gram-column recovery (s = 3)"
            ariaLabel="Side-by-side animation contrasting an 8-way branching tree against Gram-column recovery from one measured pivot branch"
            initialProgress={isOgShowcase ? 0.86 : 0}
            resetNonce={platesResetNonce}
            onProgressChange={setP4}
          />
        </div>

        <div className="lg:col-span-5 space-y-4 lg:pt-7">
          <h2 className="font-editorial italic text-base font-medium tracking-[-0.01em] text-ink leading-snug">
            Shrink the bell curve down one line instead of a branching tree
          </h2>
          <p className="text-sm leading-[1.68] text-ink-body">
            Adding every arrow directly would still take as long as checking every key. Splitting
            each of the <code className="font-mono text-xs text-ink">s</code> digits into even and
            odd values halves the bell width (
            <code className="font-mono text-xs text-ink">σ → σ/2</code>) into{" "}
            <code className="font-mono text-xs text-ink">
              2<Sup>s</Sup>
            </code>{" "}
            smaller sums (8 pieces for our 3 digits), which naively explodes into an exponential
            tree (left).
          </p>
          <p className="text-sm leading-[1.68] text-ink-body">
            Zhang’s main step pairs every piece with the complex conjugate of another piece to form
            a <span className="text-ink font-medium">Gram matrix</span>. Using transformed
            variables, parity constraints, and Poisson summation, the paper evaluates those Gram
            entries via linear-phase routines without recursing on all 8 children. It then follows
            only one large pivot branch (
            <code className="font-mono text-xs text-oxblood">
              {LIVE_8CHILD_GRAM.dominantBits}
            </code>
            , with a fallback if all pivots are tiny) down to base width, and divides its Gram
            column to recover the other 7 pieces. The plate demonstrates that recovery identity on 8
            precomputed children.
          </p>
          <div className="border-l-2 border-oxblood/45 pl-3.5 py-0.5 font-mono text-[11px] space-y-1 tabular">
            <div className="text-ink">
              Pivot child ε* = {LIVE_8CHILD_GRAM.dominantBits} (1.096 ∠ +92.2°) · identity residual{" "}
              {LIVE_8CHILD_GRAM.parentErr.toExponential(1)}
            </div>
            <div className={p4Recovered ? "text-ink-subtle" : "font-sans text-xs text-ink-subtle"}>
              {p4Recovered
                ? `Parent sum S = ${LIVE_8CHILD_GRAM.parentRe.toFixed(2)} + ${LIVE_8CHILD_GRAM.parentIm.toFixed(2)}i (|S| = ${LIVE_8CHILD_GRAM.parentMag.toFixed(2)})`
                : "Balancing digit count against base yields leading constant √12 ≈ 3.464"}
            </div>
          </div>
        </div>
      </section>

      {/* ========================================================================
          PLATE V: ASYMPTOTIC SCALING IN CONTEXT (STRICTLY PUBLIC FORMULAS ONLY)
          Isolated in its own component so slider drags never reconcile the 3D canvases above.
         ======================================================================== */}
      <SubexpScalingSection />
    </main>
  );
}

function SubexpScalingSection() {
  const [horizonView, setHorizonView] = useState<HorizonView>("deployed");
  const [depBits, setDepBits] = useState<number>(256);
  const [farLog100, setFarLog100] = useState<number>(800); // log2(256) * 100
  const [selectedCurveId, setSelectedCurveId] = useState<string | null>("secp256k1");
  const [activeFamily, setActiveFamily] = useState<"cm6" | "general">("cm6");
  const [lowerCoeffK, setLowerCoeffK] = useState<number>(DEFAULT_LOWER_COEFF_K);

  const selectedCurve = useMemo(
    () => (selectedCurveId ? DEPLOYED_CURVES.find((c) => c.id === selectedCurveId) ?? null : null),
    [selectedCurveId]
  );

  const b =
    selectedCurve != null
      ? selectedCurve.bits
      : horizonView === "deployed"
        ? depBits
        : Math.max(64, Math.min(4_194_304, Math.round(Math.pow(2, farLog100 / 100))));

  const isCmActive = activeFamily === "cm6";

  const selectDeployedCurve = (curve: DeployedCurveSpec, focusDeployed = false) => {
    setSelectedCurveId(curve.id);
    setActiveFamily(curve.family);
    setDepBits(curve.bits);
    setFarLog100(Math.round(Math.log2(curve.bits) * 100));
    if (focusDeployed) setHorizonView("deployed");
  };

  const genCrossB = useMemo(() => solveCrossoverBits(SQRT_12, lowerCoeffK), [lowerCoeffK]);
  const specCrossB = useMemo(() => solveCrossoverBits(SQRT_6, lowerCoeffK), [lowerCoeffK]);

  // Compute ONLY shifted polylines for the currently visible horizon so scrubbing stays light
  const depShifted = useMemo(() => {
    if (horizonView !== "deployed" || lowerCoeffK === 0) return null;
    const genK = (x: number) => zhangWithOverheadLog2(x, SQRT_12, lowerCoeffK);
    const specK = (x: number) => zhangWithOverheadLog2(x, SQRT_6, lowerCoeffK);
    return {
      gen: buildDepLine(genK),
      spec: buildDepLine(specK),
      genBand: buildDepBand(zhangGeneralLeadLog2, genK),
      specBand: buildDepBand(zhangSpecialLeadLog2, specK),
      mobGen: buildMobDepLine(genK),
      mobSpec: buildMobDepLine(specK),
      mobGenBand: buildMobDepBand(zhangGeneralLeadLog2, genK),
      mobSpecBand: buildMobDepBand(zhangSpecialLeadLog2, specK),
    };
  }, [horizonView, lowerCoeffK]);

  const farShifted = useMemo(() => {
    if (horizonView !== "far" || lowerCoeffK === 0) return null;
    const genK = (x: number) => zhangWithOverheadLog2(x, SQRT_12, lowerCoeffK);
    const specK = (x: number) => zhangWithOverheadLog2(x, SQRT_6, lowerCoeffK);
    return {
      gen: buildFarLine(genK),
      spec: buildFarLine(specK),
      genBand: buildFarBand(zhangGeneralLeadLog2, genK),
      specBand: buildFarBand(zhangSpecialLeadLog2, specK),
      mobGen: buildMobFarLine(genK),
      mobSpec: buildMobFarLine(specK),
      mobGenBand: buildMobFarBand(zhangGeneralLeadLog2, genK),
      mobSpecBand: buildMobFarBand(zhangSpecialLeadLog2, specK),
    };
  }, [horizonView, lowerCoeffK]);

  const depLegendItems = useMemo(() => {
    const items: Array<{ id: string; rawY: number; label: string; fill: string }> = [
      {
        id: "rho",
        rawY: yDep(rhoLog2(DEP_B_MAX)) + 4,
        label: "Pollard’s ρ (b/2)",
        fill: "var(--ink-primary)",
      },
      {
        id: "gen",
        rawY: yDep(zhangWithOverheadLog2(DEP_B_MAX, SQRT_12, lowerCoeffK)) + 4,
        label: lowerCoeffK > 0 ? `General √12 + ${lowerCoeffK}√b` : "General √12 (P-256…)",
        fill: "var(--accent-oxblood)",
      },
      {
        id: "spec",
        rawY: yDep(zhangWithOverheadLog2(DEP_B_MAX, SQRT_6, lowerCoeffK)) + 4,
        label: lowerCoeffK > 0 ? `Small-CM √6 + ${lowerCoeffK}√b` : "Small-CM √6 (secp256k1)",
        fill: "var(--accent-ochre)",
      },
    ];
    if (lowerCoeffK > 0) {
      items.push({
        id: "bare",
        rawY: yDep(zhangSpecialLeadLog2(DEP_B_MAX)) + 4,
        label: "Bare floors (k = 0)",
        fill: "var(--ink-muted)",
      });
    }
    return resolveLegendPositions(items, PAD_T + 10, PAD_T + PLOT_H - 4, 15);
  }, [lowerCoeffK]);

  const farLegendItems = useMemo(() => {
    const items: Array<{ id: string; rawY: number; label: string; fill: string }> = [
      {
        id: "rho",
        rawY: yFar(rhoLog2(4194304)) + 4,
        label: "Pollard’s ρ (b/2)",
        fill: "var(--ink-primary)",
      },
      {
        id: "gen",
        rawY: yFar(zhangWithOverheadLog2(4194304, SQRT_12, lowerCoeffK)) + 4,
        label: lowerCoeffK > 0 ? `General √12 + ${lowerCoeffK}√b` : "General √12 (P-256…)",
        fill: "var(--accent-oxblood)",
      },
      {
        id: "spec",
        rawY: yFar(zhangWithOverheadLog2(4194304, SQRT_6, lowerCoeffK)) + 4,
        label: lowerCoeffK > 0 ? `Small-CM √6 + ${lowerCoeffK}√b` : "Small-CM √6 (secp256k1)",
        fill: "var(--accent-ochre)",
      },
    ];
    if (lowerCoeffK > 0) {
      items.push({
        id: "bare",
        rawY: yFar(zhangSpecialLeadLog2(4194304)) + 16,
        label: "Bare floors (k = 0)",
        fill: "var(--ink-muted)",
      });
    }
    return resolveLegendPositions(items, PAD_T + 10, PAD_T + PLOT_H - 4, 16);
  }, [lowerCoeffK]);

  const rhoVal = rhoLog2(b);
  const bareGenVal = zhangGeneralLeadLog2(b);
  const bareSpecVal = zhangSpecialLeadLog2(b);
  const genVal = zhangWithOverheadLog2(b, SQRT_12, lowerCoeffK);
  const specVal = zhangWithOverheadLog2(b, SQRT_6, lowerCoeffK);
  const activeTargetVal = isCmActive ? specVal : genVal;
  const activeBareVal = isCmActive ? bareSpecVal : bareGenVal;
  const activeCrossB = isCmActive ? specCrossB : genCrossB;
  const activeCol = isCmActive ? "var(--accent-ochre)" : "var(--accent-oxblood)";

  return (
    <section id="scaling" className="space-y-5 pt-6 border-t border-t-ink/24 scroll-mt-20">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-2">
        <div className="max-w-[64ch] space-y-1.5">
          <h2 className="font-editorial text-[22px] font-medium tracking-[-0.015em] text-ink leading-tight">
            Does this threaten deployed 256-bit curves?
          </h2>
          <p className="text-sm leading-relaxed text-ink-body">
            No. Zhang’s theorem bounds bit time by{" "}
            <code className="font-mono text-xs text-ink">
              2
              <Sup>
                (c + o(1))√(b log
                <Sub className="text-[0.82em] top-[0.18em]">2</Sub> b)
              </Sup>
            </code>
            , where the omitted{" "}
            <code className="font-mono text-xs text-ink">o(1)</code> hides{" "}
            <code className="font-mono text-xs text-ink">
              2<Sup>O(√b)</Sup>
            </code>{" "}
            factors from ordinate branches, lattice dimension, and degree-
            <code className="font-mono text-xs text-ink">K</code> interpolation alongside
            polynomial bit arithmetic. Because{" "}
            <code className="font-mono text-xs text-ink">√b / √(b log<Sub>2</Sub> b)</code>{" "}
            shrinks slowly, even a modest{" "}
            <code className="font-mono text-xs text-ink">+k√b</code> term lifts finite-size costs
            well above Pollard’s rho on every deployed curve while still bending beneath it at
            larger bit lengths. The paper leaves{" "}
            <code className="font-mono text-xs text-ink">k</code> unpinned, so the control below
            sweeps illustrative{" "}
            <code className="font-mono text-xs text-ink">+k√b</code> terms against the bare{" "}
            <code className="font-mono text-xs text-ink">k = 0</code> floors.
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Complexity horizon view"
          className="flex flex-nowrap items-center gap-x-5 overflow-x-auto max-w-full border-b border-ink/12 text-xs shrink-0 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {(
            [
              ["deployed", "Deployed curves (64b–640b, linear)"],
              ["far", "Far horizon (64b–4M, log-log)"],
            ] as const
          ).map(([mode, lbl]) => (
            <button
              key={mode}
              role="tab"
              type="button"
              aria-selected={horizonView === mode}
              onClick={() => {
                if (mode === horizonView) return;
                if (mode === "far") {
                  setFarLog100(Math.round(Math.log2(b) * 100));
                } else if (b <= DEP_B_MAX) {
                  setDepBits(Math.max(DEP_B_MIN, b));
                } else {
                  setDepBits(256);
                  setSelectedCurveId("secp256k1");
                  setActiveFamily("cm6");
                }
                setHorizonView(mode);
              }}
              className={cn(
                "pb-2 -mb-px border-b-2 transition-colors cursor-pointer whitespace-nowrap shrink-0",
                horizonView === mode
                  ? "border-oxblood text-ink font-medium"
                  : "border-transparent text-ink-secondary hover:text-ink"
              )}
            >
              {lbl}
            </button>
          ))}
        </div>
      </div>

      {/* Clickable deployed curve selector (single-row hairline underline bar) */}
      <div
        role="tablist"
        aria-label="Inspect deployed curves on the scaling chart"
        className="flex flex-nowrap items-center gap-x-4 overflow-x-auto max-w-full border-b border-ink/12 text-xs [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        <span className="pb-2 font-sans text-xs text-ink-muted whitespace-nowrap shrink-0">
          Click curve:
        </span>
        {DEPLOYED_CURVES.map((c) => {
          const active = selectedCurve?.id === c.id;
          const isCm = c.family === "cm6";
          return (
            <button
              key={c.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => selectDeployedCurve(c, horizonView === "far")}
              className={cn(
                "pb-2 -mb-px border-b-2 font-sans text-xs transition-colors cursor-pointer whitespace-nowrap shrink-0",
                active
                  ? isCm
                    ? "border-ochre text-ochre font-semibold"
                    : "border-oxblood text-ink font-semibold"
                  : "border-transparent text-ink-secondary hover:text-ink"
              )}
            >
              {c.name}
              {isCm && (
                <span className="ml-1 font-mono text-[11px] text-ochre font-normal">(√6)</span>
              )}
            </button>
          );
        })}
      </div>

      {/* Engraved open-paper SVG with fixed vertical axis and smooth clip-path overflow */}
      <div className="border-y border-ink/18 bg-paper-lift py-2">
        {/* Desktop SVG (>=640px) */}
        <svg
          viewBox={`0 0 ${VB_W} ${VB_H}`}
          role="img"
          aria-label={
            horizonView === "far"
              ? `Far-horizon log-log plot comparing Pollard's rho against Zhang's L_q[1/2] general and small-CM curves with illustrative +${lowerCoeffK} sqrt(b) lower-order overhead from 64 bits to 4 million bits`
              : `Linear-scale plot comparing Pollard's rho against Zhang's L_q[1/2] general and small-CM curves with illustrative +${lowerCoeffK} sqrt(b) lower-order overhead across deployed curves from 64 to 640 bits`
          }
          className="hidden sm:block w-full h-auto"
        >
          <defs>
            <clipPath id="subexp-dep-clip">
              <rect x={PAD_L} y={PAD_T} width={PLOT_W} height={PLOT_H} />
            </clipPath>
          </defs>
          {horizonView === "far" ? (
            <>
              <rect
                x={xFar(64)}
                y={PAD_T}
                width={xFar(521) - xFar(64)}
                height={PLOT_H}
                fill="var(--accent-oxblood)"
                opacity="0.045"
              />
              {FAR_Y_TICKS.map((tk) => (
                <g key={tk.w}>
                  <line
                    x1={PAD_L}
                    y1={yFar(tk.w)}
                    x2={PAD_L + PLOT_W}
                    y2={yFar(tk.w)}
                    stroke="var(--rule-hairline)"
                    strokeWidth="1"
                  />
                  <text
                    x={PAD_L - 8}
                    y={yFar(tk.w) + 4}
                    textAnchor="end"
                    fontSize="11"
                    fontFamily="IBM Plex Mono, monospace"
                    fill="var(--ink-muted)"
                  >
                    {tk.label}
                  </text>
                </g>
              ))}
              {FAR_X_TICKS.map((tk) => (
                <g key={tk.b}>
                  <line
                    x1={xFar(tk.b)}
                    y1={PAD_T}
                    x2={xFar(tk.b)}
                    y2={PAD_T + PLOT_H}
                    stroke="var(--rule-hairline)"
                    strokeWidth="1"
                  />
                  <text
                    x={xFar(tk.b)}
                    y={PAD_T + PLOT_H + 17}
                    textAnchor="middle"
                    fontSize="11"
                    fontFamily="IBM Plex Mono, monospace"
                    fill="var(--ink-muted)"
                  >
                    {tk.label}
                  </text>
                </g>
              ))}
              {farShifted && (
                <polygon
                  points={isCmActive ? farShifted.specBand : farShifted.genBand}
                  fill={activeCol}
                  opacity={isCmActive ? 0.095 : 0.075}
                />
              )}
              <line
                x1={xFar(b)}
                y1={PAD_T}
                x2={xFar(b)}
                y2={PAD_T + PLOT_H}
                stroke={activeCol}
                strokeWidth="1.1"
                strokeDasharray="3 3"
                opacity="0.65"
              />
              <text
                x={(xFar(64) + xFar(521)) / 2}
                y={PAD_T + 14}
                textAnchor="middle"
                fontSize="11"
                fontFamily="Newsreader, Georgia, serif"
                fontStyle="italic"
                fill="var(--accent-oxblood)"
                paintOrder="stroke"
                stroke="var(--bg-paper-lift)"
                strokeWidth="4"
              >
                deployed (64–521b)
              </text>
              {/* Bare leading floors (k = 0) */}
              <polyline
                points={STATIC_FAR_BARE_GEN}
                fill="none"
                stroke="var(--accent-oxblood)"
                strokeWidth={lowerCoeffK > 0 ? "1.2" : "2.0"}
                strokeDasharray="5 4"
                opacity={lowerCoeffK > 0 ? "0.48" : "1"}
              />
              <polyline
                points={STATIC_FAR_BARE_SPEC}
                fill="none"
                stroke="var(--accent-ochre)"
                strokeWidth={lowerCoeffK > 0 ? "1.2" : "2.0"}
                strokeDasharray="3 3"
                opacity={lowerCoeffK > 0 ? "0.52" : "1"}
              />
              {/* Shifted curves with +k√b lower-order coefficient */}
              {farShifted && (
                <>
                  <polyline
                    points={farShifted.gen}
                    fill="none"
                    stroke="var(--accent-oxblood)"
                    strokeWidth="2.1"
                  />
                  <polyline
                    points={farShifted.spec}
                    fill="none"
                    stroke="var(--accent-ochre)"
                    strokeWidth="2.1"
                  />
                </>
              )}
              <polyline
                points={STATIC_FAR_RHO}
                fill="none"
                stroke="var(--ink-primary)"
                strokeWidth="2.3"
              />
              {/* Live √6 crossover */}
              <circle
                cx={xFar(specCrossB)}
                cy={yFar(rhoLog2(specCrossB))}
                r="4"
                fill="var(--bg-paper-lift)"
                stroke="var(--accent-ochre)"
                strokeWidth="2"
              />
              <text
                x={xFar(specCrossB) + 9}
                y={yFar(rhoLog2(specCrossB)) + 16}
                textAnchor="start"
                fontSize="11"
                fontFamily="Archivo, sans-serif"
                fontWeight="600"
                fill="var(--accent-ochre)"
                paintOrder="stroke"
                stroke="var(--bg-paper-lift)"
                strokeWidth="4"
              >
                {lowerCoeffK > 0
                  ? `√6 + ${lowerCoeffK}√b (~${fmtBitsShort(specCrossB)})`
                  : `bare √6 (~${fmtBitsShort(specCrossB)})`}
              </text>
              {/* Live √12 crossover */}
              <circle
                cx={xFar(genCrossB)}
                cy={yFar(rhoLog2(genCrossB))}
                r="4"
                fill="var(--bg-paper-lift)"
                stroke="var(--accent-oxblood)"
                strokeWidth="2"
              />
              <text
                x={xFar(genCrossB) - 7}
                y={yFar(rhoLog2(genCrossB)) - 11}
                textAnchor="end"
                fontSize="11"
                fontFamily="Archivo, sans-serif"
                fontWeight="600"
                fill="var(--accent-oxblood)"
                paintOrder="stroke"
                stroke="var(--bg-paper-lift)"
                strokeWidth="4"
              >
                {lowerCoeffK > 0
                  ? `√12 + ${lowerCoeffK}√b (~${fmtBitsShort(genCrossB)})`
                  : `bare √12 (~${fmtBitsShort(genCrossB)})`}
              </text>
              {/* Live dots on active bit length b */}
              <circle
                cx={xFar(b)}
                cy={yFar(rhoVal)}
                r="4"
                fill="var(--ink-primary)"
                stroke="var(--bg-paper-lift)"
                strokeWidth="1.5"
              />
              {lowerCoeffK > 0 && (
                <circle
                  cx={xFar(b)}
                  cy={yFar(activeBareVal)}
                  r="3.2"
                  fill="var(--bg-paper-lift)"
                  stroke={activeCol}
                  strokeWidth="1.3"
                  opacity="0.7"
                />
              )}
              <circle
                cx={xFar(b)}
                cy={yFar(activeTargetVal)}
                r="4.5"
                fill={activeCol}
                stroke="var(--bg-paper-lift)"
                strokeWidth="1.5"
              />
              {farLegendItems.map((it) => (
                <text
                  key={it.id}
                  x={PAD_L + PLOT_W + 10}
                  y={it.y}
                  fontSize="11"
                  fontFamily="Archivo, sans-serif"
                  fontWeight={it.id === "rho" ? "600" : "500"}
                  fill={it.fill}
                >
                  {it.label}
                </text>
              ))}
            </>
          ) : (
            <>
              <rect
                x={xDep(64)}
                y={PAD_T}
                width={xDep(521) - xDep(64)}
                height={PLOT_H}
                fill="var(--accent-oxblood)"
                opacity="0.04"
              />
              {DEP_Y_TICKS.map((w) => (
                <g key={w}>
                  <line
                    x1={PAD_L}
                    y1={yDep(w)}
                    x2={PAD_L + PLOT_W}
                    y2={yDep(w)}
                    stroke="var(--rule-hairline)"
                    strokeWidth="1"
                  />
                  <text
                    x={PAD_L - 8}
                    y={yDep(w) + 4}
                    textAnchor="end"
                    fontSize="11"
                    fontFamily="IBM Plex Mono, monospace"
                    fill="var(--ink-muted)"
                  >
                    {w}
                  </text>
                </g>
              ))}
              {DEP_X_TICKS.map((tk) => (
                <g key={tk}>
                  <line
                    x1={xDep(tk)}
                    y1={PAD_T}
                    x2={xDep(tk)}
                    y2={PAD_T + PLOT_H}
                    stroke="var(--rule-hairline)"
                    strokeWidth="1"
                  />
                  <text
                    x={xDep(tk)}
                    y={PAD_T + PLOT_H + 17}
                    textAnchor="middle"
                    fontSize="11"
                    fontFamily="IBM Plex Mono, monospace"
                    fill="var(--ink-muted)"
                  >
                    {tk}b
                  </text>
                </g>
              ))}

              {/* Clipped curves & shaded overhead band so high +k√b rises cleanly past 800 without snapping the y-axis */}
              <g clipPath="url(#subexp-dep-clip)">
                {depShifted && (
                  <polygon
                    points={isCmActive ? depShifted.specBand : depShifted.genBand}
                    fill={activeCol}
                    opacity={isCmActive ? 0.095 : 0.075}
                  />
                )}
                {/* Bare leading floors (k = 0) */}
                <polyline
                  points={STATIC_DEP_BARE_GEN}
                  fill="none"
                  stroke="var(--accent-oxblood)"
                  strokeWidth={lowerCoeffK > 0 ? "1.2" : "2.0"}
                  strokeDasharray="5 4"
                  opacity={lowerCoeffK > 0 ? "0.48" : "1"}
                />
                <polyline
                  points={STATIC_DEP_BARE_SPEC}
                  fill="none"
                  stroke="var(--accent-ochre)"
                  strokeWidth={lowerCoeffK > 0 ? "1.2" : "2.0"}
                  strokeDasharray="3 3"
                  opacity={lowerCoeffK > 0 ? "0.52" : "1"}
                />
                {/* Shifted curves with +k√b lower-order coefficient */}
                {depShifted && (
                  <>
                    <polyline
                      points={depShifted.gen}
                      fill="none"
                      stroke="var(--accent-oxblood)"
                      strokeWidth="2.1"
                    />
                    <polyline
                      points={depShifted.spec}
                      fill="none"
                      stroke="var(--accent-ochre)"
                      strokeWidth="2.1"
                    />
                  </>
                )}
                <polyline
                  points={STATIC_DEP_RHO}
                  fill="none"
                  stroke="var(--ink-primary)"
                  strokeWidth="2.4"
                />
              </g>

              {lowerCoeffK >= 8 && (() => {
                const bandOnLeft = b >= 360;
                const bandB = bandOnLeft ? 130 : 610;
                const leadC = isCmActive ? SQRT_6 : SQRT_12;
                const bareAtBand = leadC * Math.sqrt(bandB * Math.log2(bandB));
                const shiftedAtBand = Math.min(
                  DEP_Y_MAX - 20,
                  zhangWithOverheadLog2(bandB, leadC, lowerCoeffK)
                );
                const midVal = 0.45 * bareAtBand + 0.55 * shiftedAtBand;
                const labelY = Math.max(PAD_T + 38, Math.min(PAD_T + PLOT_H - 12, yDep(midVal) + 4));
                return (
                  <text
                    x={bandOnLeft ? xDep(76) : xDep(630)}
                    y={labelY}
                    textAnchor={bandOnLeft ? "start" : "end"}
                    fontSize="11"
                    fontFamily="Newsreader, Georgia, serif"
                    fontStyle="italic"
                    fill={activeCol}
                    opacity="0.92"
                    paintOrder="stroke"
                    stroke="var(--bg-paper-lift)"
                    strokeWidth="3.5"
                  >
                    {`+${lowerCoeffK}√b overhead`}
                  </text>
                );
              })()}

              {b <= DEP_B_MAX && (
                <line
                  x1={xDep(b)}
                  y1={PAD_T}
                  x2={xDep(b)}
                  y2={PAD_T + PLOT_H}
                  stroke={activeCol}
                  strokeWidth="1.2"
                  strokeDasharray="3 3"
                  opacity="0.7"
                />
              )}
              <text
                x={xDep(514)}
                y={PAD_T + PLOT_H - 9}
                textAnchor="end"
                fontSize="11"
                fontFamily="Newsreader, Georgia, serif"
                fontStyle="italic"
                fill="var(--accent-oxblood)"
                paintOrder="stroke"
                stroke="var(--bg-paper-lift)"
                strokeWidth="4"
              >
                deployed curves (64–521b)
              </text>

              {/* Smoothly sliding crossover markers whenever crossing falls within 64–640b */}
              {specCrossB <= DEP_B_MAX && (
                <>
                  <circle
                    cx={xDep(specCrossB)}
                    cy={yDep(rhoLog2(specCrossB))}
                    r="4"
                    fill="var(--bg-paper-lift)"
                    stroke="var(--accent-ochre)"
                    strokeWidth="2"
                  />
                  <text
                    x={specCrossB > 500 ? xDep(specCrossB) - 8 : xDep(specCrossB)}
                    y={yDep(rhoLog2(specCrossB)) + 20}
                    textAnchor={specCrossB > 500 ? "end" : "middle"}
                    fontSize="11"
                    fontFamily="Archivo, sans-serif"
                    fontWeight="600"
                    fill="var(--accent-ochre)"
                    paintOrder="stroke"
                    stroke="var(--bg-paper-lift)"
                    strokeWidth="4"
                  >
                    {lowerCoeffK === 0
                      ? `bare √6 (~${fmtBitsShort(specCrossB)})`
                      : `√6 + ${lowerCoeffK}√b (~${fmtBitsShort(specCrossB)})`}
                  </text>
                </>
              )}
              {genCrossB <= DEP_B_MAX && (
                <>
                  <circle
                    cx={xDep(genCrossB)}
                    cy={yDep(rhoLog2(genCrossB))}
                    r="4"
                    fill="var(--bg-paper-lift)"
                    stroke="var(--accent-oxblood)"
                    strokeWidth="2"
                  />
                  <text
                    x={xDep(genCrossB) - 8}
                    y={yDep(rhoLog2(genCrossB)) - 12}
                    textAnchor="end"
                    fontSize="11"
                    fontFamily="Archivo, sans-serif"
                    fontWeight="600"
                    fill="var(--accent-oxblood)"
                    paintOrder="stroke"
                    stroke="var(--bg-paper-lift)"
                    strokeWidth="4"
                  >
                    {lowerCoeffK === 0
                      ? `bare √12 (~${fmtBitsShort(genCrossB)})`
                      : `√12 + ${lowerCoeffK}√b (~${fmtBitsShort(genCrossB)})`}
                  </text>
                </>
              )}

              {/* Interactive clickable markers for every deployed curve right on the chart */}
              {DEPLOYED_CURVES.map((c) => {
                const isActive = selectedCurve?.id === c.id;
                const leadC = c.family === "cm6" ? SQRT_6 : SQRT_12;
                const cx = xDep(c.bits);
                const rawTargetVal = zhangWithOverheadLog2(c.bits, leadC, lowerCoeffK);
                const isOffScale = rawTargetVal > DEP_Y_MAX;
                const cyTarget = isOffScale ? PAD_T + 4 : yDep(rawTargetVal);
                const strokeCol =
                  c.family === "cm6" ? "var(--accent-ochre)" : "var(--accent-oxblood)";

                return (
                  <g
                    key={c.id}
                    role="button"
                    tabIndex={0}
                    aria-label={`Select ${c.name} (${c.bits} bits)`}
                    onClick={() => selectDeployedCurve(c)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        selectDeployedCurve(c);
                      }
                    }}
                    className="cursor-pointer"
                  >
                    <circle cx={cx} cy={cyTarget} r="12" fill="transparent" />
                    {isOffScale ? (
                      <polygon
                        points={`${cx},${PAD_T + 1} ${cx - 4},${PAD_T + 8} ${cx + 4},${PAD_T + 8}`}
                        fill={isActive ? strokeCol : "var(--bg-paper-lift)"}
                        stroke={strokeCol}
                        strokeWidth={isActive ? 1.5 : 1.2}
                      />
                    ) : (
                      <circle
                        cx={cx}
                        cy={cyTarget}
                        r={isActive ? 5 : 3.3}
                        fill={isActive ? strokeCol : "var(--bg-paper-lift)"}
                        stroke={strokeCol}
                        strokeWidth={isActive ? 1.8 : 1.5}
                      />
                    )}
                  </g>
                );
              })}

              {/* Live continuous cursor tracking ANY bit length b in [64, 640] */}
              {b <= DEP_B_MAX && (() => {
                const cx = xDep(b);
                const isOffScale = activeTargetVal > DEP_Y_MAX;
                const cyTarget = isOffScale ? PAD_T + 4 : yDep(activeTargetVal);
                const cyBare = yDep(activeBareVal);
                const cyRho = yDep(rhoVal);
                const anchorRight = cx > PAD_L + PLOT_W * 0.54;
                const placeBelow =
                  isOffScale ||
                  isCmActive ||
                  cyTarget < PAD_T + 38 ||
                  (lowerCoeffK === 0 && b >= 380 && b <= 460);
                const lx = anchorRight ? cx - 12 : cx + 12;
                const ly = isOffScale
                  ? PAD_T + 26
                  : placeBelow
                    ? Math.max(cyTarget + 21, PAD_T + 26)
                    : cyTarget - 13;
                const prefix = selectedCurve
                  ? selectedCurve.name
                  : `${b}b ${isCmActive ? "√6" : "√12"}`;

                return (
                  <g className="pointer-events-none">
                    <line
                      x1={cx}
                      y1={cyRho}
                      x2={cx}
                      y2={cyTarget}
                      stroke={activeCol}
                      strokeWidth="1.6"
                    />
                    <circle
                      cx={cx}
                      cy={cyRho}
                      r="4.2"
                      fill="var(--ink-primary)"
                      stroke="var(--bg-paper-lift)"
                      strokeWidth="1.5"
                    />
                    {lowerCoeffK > 0 && (
                      <circle
                        cx={cx}
                        cy={cyBare}
                        r="3.2"
                        fill="var(--bg-paper-lift)"
                        stroke={activeCol}
                        strokeWidth="1.3"
                        opacity="0.72"
                      />
                    )}
                    {isOffScale ? (
                      <polygon
                        points={`${cx},${PAD_T} ${cx - 5.2},${PAD_T + 9} ${cx + 5.2},${PAD_T + 9}`}
                        fill={activeCol}
                        stroke="var(--bg-paper-lift)"
                        strokeWidth="1.4"
                      />
                    ) : (
                      <>
                        <circle
                          cx={cx}
                          cy={cyTarget}
                          r="8.5"
                          fill="none"
                          stroke={activeCol}
                          strokeWidth="1.2"
                          opacity="0.6"
                        />
                        <circle
                          cx={cx}
                          cy={cyTarget}
                          r="5"
                          fill={activeCol}
                          stroke="var(--bg-paper-lift)"
                          strokeWidth="1.8"
                        />
                      </>
                    )}
                    <text
                      x={lx}
                      y={ly}
                      textAnchor={anchorRight ? "end" : "start"}
                      fontSize="11"
                      fontFamily="Archivo, sans-serif"
                      fontWeight="600"
                      fill={activeCol}
                      paintOrder="stroke"
                      stroke="var(--bg-paper-lift)"
                      strokeWidth="4.5"
                    >
                      {lowerCoeffK > 0
                        ? `${prefix}: ${fmtExp(activeTargetVal)} (+${lowerCoeffK}√b${isOffScale ? ", >800" : ""}) vs ρ ${fmtExp(rhoVal)}`
                        : `${prefix}: bare ${isCmActive ? "√6" : "√12"} ${fmtExp(activeTargetVal)} vs ρ ${fmtExp(rhoVal)}`}
                    </text>
                  </g>
                );
              })()}

              {depLegendItems.map((it) => (
                <text
                  key={it.id}
                  x={PAD_L + PLOT_W + 10}
                  y={it.y}
                  fontSize="11"
                  fontFamily="Archivo, sans-serif"
                  fontWeight={it.id === "rho" ? "600" : "500"}
                  fill={it.fill}
                >
                  {it.label}
                </text>
              ))}
            </>
          )}
          <text
            x={PAD_L + PLOT_W}
            y={PAD_T - 8}
            textAnchor="end"
            fontSize="11"
            fontFamily="Archivo, sans-serif"
            fill="var(--ink-muted)"
          >
            {lowerCoeffK > 0
              ? `Illustrative +${lowerCoeffK}√b sweep · crosses b/2 near ${fmtBitsShort(specCrossB)} (√6) / ${fmtBitsShort(genCrossB)} (√12)`
              : "Bare leading terms (k = 0; omits + o(1) lower-order overhead)"}
          </text>
          <text
            x={PAD_L + PLOT_W / 2}
            y={VB_H - 8}
            textAnchor="middle"
            fontSize="11"
            fontFamily="Archivo, sans-serif"
            fill="var(--ink-secondary)"
          >
            Subgroup bit length b = ⌈log2 N⌉ (approximates log2 q)
          </text>
          <text
            x="16"
            y={PAD_T + PLOT_H / 2}
            textAnchor="middle"
            fontSize="11"
            fontFamily="Archivo, sans-serif"
            fill="var(--ink-secondary)"
            transform={`rotate(-90 16 ${PAD_T + PLOT_H / 2})`}
          >
            {lowerCoeffK > 0 ? "Modeled exponent (log2)" : "Bare leading exponent (log2)"}
          </text>
        </svg>

        {/* Dedicated mobile SVG (<640px): 360-unit viewBox keeps all labels >= 11px rendered! */}
        <div className="block sm:hidden px-1 space-y-2">
          <svg
            viewBox={`0 0 ${MOB_W} ${MOB_H}`}
            role="img"
            aria-label={`Mobile scaling chart comparing Pollard's rho against Zhang general sqrt(12) and small-CM sqrt(6) with illustrative +${lowerCoeffK} sqrt(b) overhead`}
            className="w-full h-auto block"
          >
            <defs>
              <clipPath id="subexp-mob-dep-clip">
                <rect x={MOB_L} y={MOB_T} width={MOB_PW} height={MOB_PH} />
              </clipPath>
            </defs>
            <text
              x={MOB_L + MOB_PW}
              y={14}
              textAnchor="end"
              fontSize="11"
              fontFamily="Archivo, sans-serif"
              fill="var(--ink-muted)"
            >
              {lowerCoeffK > 0
                ? `+${lowerCoeffK}√b · crosses ~${fmtBitsShort(specCrossB)} / ~${fmtBitsShort(genCrossB)}`
                : "Bare leads (k = 0; omits + o(1))"}
            </text>
            {horizonView === "deployed" ? (
              <>
                {MOB_DEP_Y_TICKS.map((w) => (
                  <g key={w}>
                    <line
                      x1={MOB_L}
                      y1={yMobDep(w)}
                      x2={MOB_L + MOB_PW}
                      y2={yMobDep(w)}
                      stroke="var(--rule-hairline)"
                      strokeWidth="1"
                    />
                    <text
                      x={MOB_L - 6}
                      y={yMobDep(w) + 4}
                      textAnchor="end"
                      fontSize="11"
                      fontFamily="IBM Plex Mono, monospace"
                      fill="var(--ink-muted)"
                    >
                      {w}
                    </text>
                  </g>
                ))}
                {[128, 256, 384, 521].map((tk) => (
                  <g key={tk}>
                    <line
                      x1={xMobDep(tk)}
                      y1={MOB_T}
                      x2={xMobDep(tk)}
                      y2={MOB_T + MOB_PH}
                      stroke="var(--rule-hairline)"
                      strokeWidth="1"
                    />
                    <text
                      x={xMobDep(tk)}
                      y={MOB_T + MOB_PH + 16}
                      textAnchor="middle"
                      fontSize="11"
                      fontFamily="IBM Plex Mono, monospace"
                      fill="var(--ink-muted)"
                    >
                      {tk}b
                    </text>
                  </g>
                ))}
                <g clipPath="url(#subexp-mob-dep-clip)">
                  {depShifted && (
                    <polygon
                      points={isCmActive ? depShifted.mobSpecBand : depShifted.mobGenBand}
                      fill={activeCol}
                      opacity={isCmActive ? 0.1 : 0.08}
                    />
                  )}
                  <polyline
                    points={STATIC_MOB_DEP_BARE_GEN}
                    fill="none"
                    stroke="var(--accent-oxblood)"
                    strokeWidth={lowerCoeffK > 0 ? "1.2" : "2"}
                    strokeDasharray="5 4"
                    opacity={lowerCoeffK > 0 ? "0.48" : "1"}
                  />
                  <polyline
                    points={STATIC_MOB_DEP_BARE_SPEC}
                    fill="none"
                    stroke="var(--accent-ochre)"
                    strokeWidth={lowerCoeffK > 0 ? "1.2" : "2"}
                    strokeDasharray="3 3"
                    opacity={lowerCoeffK > 0 ? "0.52" : "1"}
                  />
                  {depShifted && (
                    <>
                      <polyline points={depShifted.mobGen} fill="none" stroke="var(--accent-oxblood)" strokeWidth="2.1" />
                      <polyline points={depShifted.mobSpec} fill="none" stroke="var(--accent-ochre)" strokeWidth="2.1" />
                    </>
                  )}
                  <polyline points={STATIC_MOB_DEP_RHO} fill="none" stroke="var(--ink-primary)" strokeWidth="2.3" />
                </g>
                {b <= DEP_B_MAX && (
                  <>
                    <line
                      x1={xMobDep(b)}
                      y1={MOB_T}
                      x2={xMobDep(b)}
                      y2={MOB_T + MOB_PH}
                      stroke={activeCol}
                      strokeWidth="1.2"
                      strokeDasharray="3 3"
                    />
                    <circle cx={xMobDep(b)} cy={yMobDep(rhoVal)} r="4" fill="var(--ink-primary)" stroke="var(--bg-paper-lift)" strokeWidth="1.4" />
                    {activeTargetVal > DEP_Y_MAX ? (
                      <polygon
                        points={`${xMobDep(b)},${MOB_T} ${xMobDep(b) - 4.8},${MOB_T + 8.5} ${xMobDep(b) + 4.8},${MOB_T + 8.5}`}
                        fill={activeCol}
                        stroke="var(--bg-paper-lift)"
                        strokeWidth="1.4"
                      />
                    ) : (
                      <circle
                        cx={xMobDep(b)}
                        cy={yMobDep(activeTargetVal)}
                        r="5"
                        fill={activeCol}
                        stroke="var(--bg-paper-lift)"
                        strokeWidth="1.5"
                      />
                    )}
                  </>
                )}
                {lowerCoeffK === 0 && (
                  <>
                    <text
                      x={xMobDep(SPECIAL_LEAD_CROSS_B)}
                      y={yMobDep(rhoLog2(SPECIAL_LEAD_CROSS_B)) + 19}
                      textAnchor="middle"
                      fontSize="11"
                      fontFamily="Archivo, sans-serif"
                      fontWeight="600"
                      fill="var(--accent-ochre)"
                      paintOrder="stroke"
                      stroke="var(--bg-paper-lift)"
                      strokeWidth="3.5"
                    >
                      {`√6 (~${fmtBitsShort(SPECIAL_LEAD_CROSS_B)})`}
                    </text>
                    <text
                      x={xMobDep(GENERAL_LEAD_CROSS_B) - 6}
                      y={yMobDep(rhoLog2(GENERAL_LEAD_CROSS_B)) - 10}
                      textAnchor="end"
                      fontSize="11"
                      fontFamily="Archivo, sans-serif"
                      fontWeight="600"
                      fill="var(--accent-oxblood)"
                      paintOrder="stroke"
                      stroke="var(--bg-paper-lift)"
                      strokeWidth="3.5"
                    >
                      {`√12 (~${fmtBitsShort(GENERAL_LEAD_CROSS_B)})`}
                    </text>
                  </>
                )}
              </>
            ) : (
              <>
                {[
                  { w: 32, l: "32" },
                  { w: 1024, l: "1k" },
                  { w: 65536, l: "64k" },
                  { w: 2097152, l: "2M" },
                ].map((tk) => (
                  <g key={tk.w}>
                    <line x1={MOB_L} y1={yMobFar(tk.w)} x2={MOB_L + MOB_PW} y2={yMobFar(tk.w)} stroke="var(--rule-hairline)" strokeWidth="1" />
                    <text x={MOB_L - 6} y={yMobFar(tk.w) + 4} textAnchor="end" fontSize="11" fontFamily="IBM Plex Mono, monospace" fill="var(--ink-muted)">{tk.l}</text>
                  </g>
                ))}
                {[
                  { b: 64, l: "64b" },
                  { b: 1024, l: "1k" },
                  { b: 65536, l: "64k" },
                  { b: 4194304, l: "4M" },
                ].map((tk) => (
                  <g key={tk.b}>
                    <line x1={xMobFar(tk.b)} y1={MOB_T} x2={xMobFar(tk.b)} y2={MOB_T + MOB_PH} stroke="var(--rule-hairline)" strokeWidth="1" />
                    <text x={xMobFar(tk.b)} y={MOB_T + MOB_PH + 16} textAnchor="middle" fontSize="11" fontFamily="IBM Plex Mono, monospace" fill="var(--ink-muted)">{tk.l}</text>
                  </g>
                ))}
                {farShifted && (
                  <polygon
                    points={isCmActive ? farShifted.mobSpecBand : farShifted.mobGenBand}
                    fill={activeCol}
                    opacity={isCmActive ? 0.1 : 0.08}
                  />
                )}
                <line x1={xMobFar(b)} y1={MOB_T} x2={xMobFar(b)} y2={MOB_T + MOB_PH} stroke={activeCol} strokeWidth="1.2" strokeDasharray="3 3" />
                <polyline
                  points={STATIC_MOB_FAR_BARE_GEN}
                  fill="none"
                  stroke="var(--accent-oxblood)"
                  strokeWidth={lowerCoeffK > 0 ? "1.2" : "2"}
                  strokeDasharray="5 4"
                  opacity={lowerCoeffK > 0 ? "0.48" : "1"}
                />
                <polyline
                  points={STATIC_MOB_FAR_BARE_SPEC}
                  fill="none"
                  stroke="var(--accent-ochre)"
                  strokeWidth={lowerCoeffK > 0 ? "1.2" : "2"}
                  strokeDasharray="3 3"
                  opacity={lowerCoeffK > 0 ? "0.52" : "1"}
                />
                {farShifted && (
                  <>
                    <polyline points={farShifted.mobGen} fill="none" stroke="var(--accent-oxblood)" strokeWidth="2.1" />
                    <polyline points={farShifted.mobSpec} fill="none" stroke="var(--accent-ochre)" strokeWidth="2.1" />
                  </>
                )}
                <polyline points={STATIC_MOB_FAR_RHO} fill="none" stroke="var(--ink-primary)" strokeWidth="2.3" />
                <circle cx={xMobFar(specCrossB)} cy={yMobFar(rhoLog2(specCrossB))} r="3.5" fill="var(--bg-paper-lift)" stroke="var(--accent-ochre)" strokeWidth="1.8" />
                <circle cx={xMobFar(genCrossB)} cy={yMobFar(rhoLog2(genCrossB))} r="3.5" fill="var(--bg-paper-lift)" stroke="var(--accent-oxblood)" strokeWidth="1.8" />
                <circle cx={xMobFar(b)} cy={yMobFar(rhoVal)} r="4" fill="var(--ink-primary)" stroke="var(--bg-paper-lift)" strokeWidth="1.4" />
                <circle cx={xMobFar(b)} cy={yMobFar(activeTargetVal)} r="4.8" fill={activeCol} stroke="var(--bg-paper-lift)" strokeWidth="1.4" />
              </>
            )}
            <text x={MOB_L + MOB_PW / 2} y={MOB_H - 3} textAnchor="middle" fontSize="11" fontFamily="Archivo, sans-serif" fill="var(--ink-secondary)">
              Subgroup bit length b
            </text>
          </svg>
          {/* Stacked readable HTML legend below mobile SVG */}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-2 pb-1 font-sans text-[11px]">
            <span className="text-ink font-medium">━ Pollard’s ρ (b/2)</span>
            <span className="text-oxblood">
              {lowerCoeffK > 0 ? `━ √12 + ${lowerCoeffK}√b` : "╌ Bare √12"}
            </span>
            <span className="text-ochre">
              {lowerCoeffK > 0 ? `━ √6 + ${lowerCoeffK}√b (secp256k1)` : "┄ Bare √6 (secp256k1)"}
            </span>
            {lowerCoeffK > 0 && <span className="text-ink-muted">╌ Bare floors (k = 0)</span>}
          </div>
        </div>
      </div>

      {/* Synchronized continuous archival-range controls: 1:1 with the active x-axis + 1-unit +k√b sweep */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-3">
        <div className="space-y-1.5">
          <label
            htmlFor="subexp-bits-slider"
            className="block font-sans text-xs text-ink-subtle"
          >
            Key size:{" "}
            <span className="text-oxblood font-medium tabular">
              {selectedCurve
                ? `${selectedCurve.name} (${selectedCurve.bits} bits)`
                : `${b.toLocaleString("en-US")} bits`}
            </span>
          </label>
          {horizonView === "deployed" ? (
            <input
              id="subexp-bits-slider"
              type="range"
              min={DEP_B_MIN}
              max={DEP_B_MAX}
              step={1}
              value={Math.max(DEP_B_MIN, Math.min(DEP_B_MAX, b))}
              onChange={(e) => {
                const nextBits = Number(e.target.value);
                setDepBits(nextBits);
                setFarLog100(Math.round(Math.log2(nextBits) * 100));
                const match = DEPLOYED_CURVES.find(
                  (c) => c.bits === nextBits && c.family === activeFamily
                );
                setSelectedCurveId(match?.id ?? null);
              }}
              className="archival-range w-full"
            />
          ) : (
            <input
              id="subexp-bits-slider"
              type="range"
              min={FAR_LOG_B_MIN * 100}
              max={FAR_LOG_B_MAX * 100}
              step={1}
              value={farLog100}
              onChange={(e) => {
                const nextLog100 = Number(e.target.value);
                setFarLog100(nextLog100);
                const nextBits = Math.max(
                  64,
                  Math.min(4_194_304, Math.round(Math.pow(2, nextLog100 / 100)))
                );
                if (nextBits <= DEP_B_MAX) setDepBits(nextBits);
                const match = DEPLOYED_CURVES.find(
                  (c) => c.bits === nextBits && c.family === activeFamily
                );
                setSelectedCurveId(match?.id ?? null);
              }}
              className="archival-range w-full"
            />
          )}
        </div>

        <div className="space-y-1.5">
          <div className="flex items-baseline justify-between gap-2 text-xs">
            <label htmlFor="subexp-coeff-slider" className="font-sans text-ink-subtle">
              Lower-order{" "}
              {lowerCoeffK === 0 ? (
                <>
                  <span className="font-mono text-ink font-medium tabular">k = 0</span>{" "}
                  <span className="text-ink-muted">(bare floor)</span>
                </>
              ) : (
                <span className="font-mono text-ink font-medium tabular">+{lowerCoeffK}√b</span>
              )}
            </label>
            <div className="flex items-center gap-2 font-mono text-[11px] tabular">
              {LOWER_COEFF_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setLowerCoeffK(preset)}
                  aria-pressed={lowerCoeffK === preset}
                  className={cn(
                    "border-b pb-0.5 transition-colors cursor-pointer",
                    lowerCoeffK === preset
                      ? "border-oxblood text-ink font-semibold"
                      : "border-transparent text-ink-muted hover:text-ink"
                  )}
                >
                  {preset === 0 ? "0" : `+${preset}`}
                </button>
              ))}
            </div>
          </div>
          <input
            id="subexp-coeff-slider"
            type="range"
            min={0}
            max={60}
            step={1}
            value={lowerCoeffK}
            onChange={(e) => setLowerCoeffK(Number(e.target.value))}
            className="archival-range w-full"
          />
        </div>
      </div>

      {/* Clean booktabs table with fixed column widths and locked 2-line cells so values never reflow */}
      <div className="overflow-x-auto">
        <table className="w-full sm:table-fixed text-left border-collapse text-xs border-t border-t-ink/24 border-b border-b-ink/12">
          <thead>
            <tr className="border-b border-ink/12 text-[11px] text-ink-muted">
              <th className="py-2 pr-3 font-medium sm:w-[21%]">Curve / model</th>
              <th className="py-2 px-3 font-medium sm:w-[26%]">Exponent model</th>
              <th className="py-2 px-3 font-medium text-right sm:w-[19%] whitespace-nowrap">
                At b = {b.toLocaleString("en-US")}
              </th>
              <th className="py-2 pl-3 font-medium sm:w-[34%]">Crossing and scope</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-ink/12 font-mono text-[11px] tabular">
            <tr>
              <td className="py-2 pr-3 font-sans font-semibold text-ink">Pollard’s ρ</td>
              <td className="py-2 px-3 text-ink">b / 2</td>
              <td className="py-2 px-3 text-right text-ink whitespace-nowrap">
                {fmtExp(rhoVal)}
                {selectedCurve?.rhoNote ? ` (${selectedCurve.rhoNote})` : ""}
              </td>
              <td className="py-2 pl-3 font-sans text-ink-body">
                Generic group ops (omits per-op bit cost); fastest practical attack on 64–521b curves
              </td>
            </tr>
            <tr className={!isCmActive ? "bg-paper-lift" : undefined}>
              <td className="py-2 pr-3 font-sans font-semibold text-oxblood">
                Zhang general
              </td>
              <td className="py-2 px-3 text-oxblood">
                √12 · √(b log<Sub>2</Sub> b){lowerCoeffK > 0 ? ` + ${lowerCoeffK}√b` : ""}
              </td>
              <td className="py-2 px-3 text-right text-oxblood whitespace-nowrap">
                {fmtExp(genVal)}
                <span className="block text-ink-muted font-normal">
                  {lowerCoeffK > 0 ? `bare ${fmtExp(bareGenVal)}` : "bare floor"}
                </span>
              </td>
              <td className="py-2 pl-3 font-sans text-ink-body">
                {lowerCoeffK > 0
                  ? `Crosses b/2 near ${fmtBitsShort(genCrossB)} (bare floor ~${fmtBitsShort(GENERAL_LEAD_CROSS_B)}); illustrative +${lowerCoeffK}√b sweep`
                  : `Bare leading term only; crosses b/2 near ~${fmtBitsShort(GENERAL_LEAD_CROSS_B)} (omits + o(1) overhead)`}
              </td>
            </tr>
            <tr className={isCmActive ? "bg-paper-lift" : undefined}>
              <td className="py-2 pr-3 font-sans font-semibold text-ochre">
                Zhang small-CM / GLV
              </td>
              <td className="py-2 px-3 text-ochre">
                √6 · √(b log<Sub>2</Sub> b){lowerCoeffK > 0 ? ` + ${lowerCoeffK}√b` : ""}
              </td>
              <td className="py-2 px-3 text-right text-ochre whitespace-nowrap">
                {fmtExp(specVal)}
                <span className="block text-ink-muted font-normal">
                  {lowerCoeffK > 0 ? `bare ${fmtExp(bareSpecVal)}` : "bare floor"}
                </span>
              </td>
              <td className="py-2 pl-3 font-sans text-ink-body">
                {lowerCoeffK > 0
                  ? `Applies to secp256k1 (j = 0, D_K = 3); crosses b/2 near ${fmtBitsShort(specCrossB)} (bare ~${fmtBitsShort(SPECIAL_LEAD_CROSS_B)})`
                  : `Applies to secp256k1 (j = 0, D_K = 3); bare lead crosses b/2 near ~${fmtBitsShort(SPECIAL_LEAD_CROSS_B)} (omits + o(1))`}
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <p className="text-xs leading-relaxed text-ink-body sm:min-h-[3.75rem]">
        {selectedCurve ? (
          <>
            {selectedCurve.summary}{" "}
            {lowerCoeffK > 0 ? (
              <>
                With the illustrative{" "}
                <code className="font-mono text-[11px] text-ink">+{lowerCoeffK}√b</code> term, its
                modeled exponent is{" "}
                <span className="font-medium text-ink tabular">{fmtExp(activeTargetVal)}</span>, up
                from the{" "}
                <span className="font-medium text-ink tabular">{fmtExp(activeBareVal)}</span> bare
                floor, versus{" "}
                <span className="font-medium text-ink tabular">{fmtExp(rhoVal)}</span> for generic
                Pollard’s rho. That pushes the crossover past{" "}
                <span className="font-medium text-ink tabular">{fmtBitsShort(activeCrossB)}</span>{" "}
                bits before adding polynomial bit-time factors.
              </>
            ) : (
              <>
                Setting <code className="font-mono text-[11px] text-ink">k = 0</code> plots only the
                bare asymptotic floor (
                <span className="font-medium text-ink tabular">{fmtExp(activeBareVal)}</span> versus{" "}
                <span className="font-medium text-ink tabular">{fmtExp(rhoVal)}</span> for Pollard’s
                rho) and omits the{" "}
                <code className="font-mono text-[11px] text-ink">
                  2<Sup>O(√b)</Sup>
                </code>{" "}
                and polynomial factors needed for a finite-size runtime comparison.
              </>
            )}{" "}
            <Link
              to={`/curve/${selectedCurve.id}`}
              className="font-sans text-xs font-medium text-oxblood hover:underline whitespace-nowrap"
            >
              Inspect live {selectedCurve.name} challenge →
            </Link>
          </>
        ) : (
          <>
            At{" "}
            <span className="font-medium text-ink tabular">
              {b.toLocaleString("en-US")} bits
            </span>
            ,{" "}
            {lowerCoeffK > 0 ? (
              <>
                the illustrative{" "}
                <code className="font-mono text-[11px] text-ink">+{lowerCoeffK}√b</code>{" "}
                {isCmActive ? "small-CM √6" : "general √12"} sweep sits at{" "}
                <span className="font-medium text-ink tabular">{fmtExp(activeTargetVal)}</span>{" "}
                (bare floor{" "}
                <span className="font-medium text-ink tabular">{fmtExp(activeBareVal)}</span>)
                versus <span className="font-medium text-ink tabular">{fmtExp(rhoVal)}</span> for
                generic Pollard’s rho:{" "}
                {activeTargetVal >= rhoVal ? (
                  <>
                    Pollard’s rho still stays lower until roughly{" "}
                    <span className="font-medium text-ink tabular">
                      {fmtBitsShort(activeCrossB)}
                    </span>{" "}
                    bits.
                  </>
                ) : (
                  <>
                    past the{" "}
                    <span className="font-medium text-ink tabular">
                      {fmtBitsShort(activeCrossB)}
                    </span>{" "}
                    crossing, the sublinear √(b log<Sub>2</Sub> b) slope bends below b / 2.
                  </>
                )}
              </>
            ) : (
              <>
                the bare <code className="font-mono text-[11px] text-ink">k = 0</code>{" "}
                {isCmActive ? "small-CM √6" : "general √12"} floor sits at{" "}
                <span className="font-medium text-ink tabular">{fmtExp(activeBareVal)}</span> versus{" "}
                <span className="font-medium text-ink tabular">{fmtExp(rhoVal)}</span> for Pollard’s
                rho (crossing near{" "}
                <span className="font-medium text-ink tabular">{fmtBitsShort(activeCrossB)}</span>
                ), omitting{" "}
                <code className="font-mono text-[11px] text-ink">
                  2<Sup>O(√b)</Sup>
                </code>{" "}
                and polynomial bit-time factors.
              </>
            )}
          </>
        )}
      </p>

      {/* Quiet archival footer note covering unit caveat, Shor, and pairings */}
      <div className="border-t border-ink/12 pt-3.5 space-y-2 text-xs text-ink-muted">
        <p className="max-w-[68ch] leading-relaxed">
          <span className="font-editorial italic text-ink">Units and scope:</span> Zhang’s bound
          counts bit operations in terms of field size{" "}
          <code className="font-mono text-[11px] text-ink">q</code>, plotted here against subgroup
          bit length <code className="font-mono text-[11px] text-ink">b</code>, which differs
          slightly for cofactor curves Ed25519 and Ed448. Pollard’s rho instead counts elliptic
          curve group operations, and real bit-time runtimes also include polynomial{" "}
          <code className="font-mono text-[11px] text-ink">
            b<Sup>O(1)</Sup>
          </code>{" "}
          factors omitted from both curves above.
        </p>
        <p className="max-w-[68ch] leading-relaxed">
          <span className="font-editorial italic text-ink">Other attack models:</span> on a future
          fault-tolerant quantum computer, Shor’s algorithm scales polynomially in key length at{" "}
          <code className="font-mono text-[11px] text-ink">
            O(b<Sup>3</Sup>)
          </code>{" "}
          logical gates before error correction. For pairing-friendly curves whose bilinear map
          lands in a small extension field with small embedding degree, see{" "}
          <Link to="/algorithms#pairings" className="editorial-link text-oxblood">
            pairing attacks on /algorithms
          </Link>
          .
        </p>
      </div>
    </section>
  );
}
