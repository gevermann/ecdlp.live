import { useMemo, useState } from "react";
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

function rhoLog2(b: number): number {
  return 0.5 * b;
}

function zhangGeneralLeadLog2(b: number): number {
  return SQRT_12 * Math.sqrt(b * Math.log2(b));
}

function zhangSpecialLeadLog2(b: number): number {
  return SQRT_6 * Math.sqrt(b * Math.log2(b));
}

// Mobile compact SVG viewport (360px wide -> 11-unit text renders at ~10.7px on 390px screens!)
const MOB_W = 360;
const MOB_H = 264;
const MOB_L = 36;
const MOB_R = 14;
const MOB_T = 24;
const MOB_B = 34;
const MOB_PW = MOB_W - MOB_L - MOB_R;
const MOB_PH = MOB_H - MOB_T - MOB_B;

function xMobDep(b: number): number {
  return MOB_L + ((b - DEP_B_MIN) / (DEP_B_MAX - DEP_B_MIN)) * MOB_PW;
}
function yMobDep(val: number): number {
  const c = Math.max(DEP_Y_MIN, Math.min(DEP_Y_MAX, val));
  return MOB_T + MOB_PH - ((c - DEP_Y_MIN) / (DEP_Y_MAX - DEP_Y_MIN)) * MOB_PH;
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
    const v = fn(b);
    if (v > DEP_Y_MAX + 20) continue;
    pts.push(`${xMobDep(b).toFixed(1)},${yMobDep(v).toFixed(1)}`);
  }
  return pts.join(" ");
}
function buildMobFarLine(fn: (b: number) => number, steps = 72): string {
  const pts: string[] = [];
  for (let i = 0; i <= steps; i++) {
    const b = Math.pow(2, FAR_LOG_B_MIN + ((FAR_LOG_B_MAX - FAR_LOG_B_MIN) * i) / steps);
    pts.push(`${xMobFar(b).toFixed(1)},${yMobFar(fn(b)).toFixed(1)}`);
  }
  return pts.join(" ");
}

// Verified crossings of the bare leading asymptotic terms against b/2:
// sqrt(12) * sqrt(b log2 b) = b/2 at b ≈ 417.94
// sqrt(6)  * sqrt(b log2 b) = b/2 at b ≈ 187.58
const GENERAL_LEAD_CROSS_B = 417.94;
const SPECIAL_LEAD_CROSS_B = 187.58;

interface DeployedCurveSpec {
  id: string;
  name: string;
  bits: number;
  family: "cm6" | "general";
  rhoNote?: string;
  context: string;
}

const DEPLOYED_CURVES: readonly DeployedCurveSpec[] = [
  {
    id: "p192",
    name: "P-192",
    bits: 192,
    family: "general",
    context:
      "Retired NIST prime curve (random CM discriminant, general √12 family): generic Pollard’s rho (96.0) sits far below the bare √12 leading term (132.2).",
  },
  {
    id: "ed25519",
    name: "Ed25519",
    bits: 253,
    family: "general",
    context:
      "253-bit prime subgroup inside a 255-bit field (random CM discriminant, general √12 family): Pollard’s rho (126.5) sits well below the bare √12 leading term (155.7) even before lower-order overhead.",
  },
  {
    id: "secp256k1",
    name: "secp256k1",
    bits: 256,
    family: "cm6",
    rhoNote: "126.7 GLV",
    context:
      "Koblitz curve (p >= 5, j = 0, fundamental discriminant D_K = 3, endomorphism-ring conductor 1): satisfies the hypotheses of Zhang’s published c <= √6 small-CM theorem (110.9 bare leading exponent vs. 128.0 generic / ~126.7 GLV rho). These leading terms omit finite-size overhead needed for a runtime comparison.",
  },
  {
    id: "p256",
    name: "P-256",
    bits: 256,
    family: "general",
    context:
      "NIST prime curve (random CM discriminant, general √12 family): even the bare √12 leading term (156.8) sits above Pollard’s rho (128.0) before adding lower-order overhead.",
  },
  {
    id: "p384",
    name: "P-384",
    bits: 384,
    family: "general",
    context:
      "NIST prime curve (general √12 family): the bare √12 leading term (198.9) sits just above Pollard’s rho (192.0), and omitted lower-order terms widen the gap further.",
  },
  {
    id: "ed448",
    name: "Ed448",
    bits: 446,
    family: "general",
    context:
      "446-bit prime subgroup inside a 448-bit Goldilocks field (general √12 family): the bare √12 leading term (217.0) dips just below b/2 (223.0), while omitted lower-order overhead still keeps Pollard’s rho faster.",
  },
  {
    id: "p521",
    name: "P-521",
    bits: 521,
    family: "general",
    context:
      "Largest standard prime curve (general √12 family): the bare √12 leading term (237.5) sits below b/2 (260.5), yet omitted lower-order overhead still favors Pollard’s rho.",
  },
];

interface BitStop {
  bits: number;
  label: string;
  curveId?: string;
  context: string;
}

const FAR_STOPS: readonly BitStop[] = [
  {
    bits: 128,
    label: "128 bits",
    context: "Warm-up and legacy range: Pollard’s rho is faster even before counting lower-order overhead.",
  },
  { bits: 192, label: "192 bits (P-192)", curveId: "p192", context: DEPLOYED_CURVES[0].context },
  { bits: 253, label: "253 bits (Ed25519)", curveId: "ed25519", context: DEPLOYED_CURVES[1].context },
  { bits: 256, label: "256 bits (secp256k1)", curveId: "secp256k1", context: DEPLOYED_CURVES[2].context },
  { bits: 384, label: "384 bits (P-384)", curveId: "p384", context: DEPLOYED_CURVES[4].context },
  { bits: 446, label: "446 bits (Ed448)", curveId: "ed448", context: DEPLOYED_CURVES[5].context },
  { bits: 521, label: "521 bits (P-521)", curveId: "p521", context: DEPLOYED_CURVES[6].context },
  { bits: 1024, label: "1,024 bits", context: "Hypothetical 1,024-bit prime curve: both sublinear leading terms separate below b/2." },
  { bits: 4096, label: "4,096 bits", context: "Far above deployed curve sizes: the √(b log_2 b) line flattens to half the log-log slope of b/2." },
  { bits: 65536, label: "65,536 bits", context: "Asymptotic regime: both published leading terms sit an order of magnitude below Pollard’s rho in the exponent." },
  { bits: 1048576, label: "1,048,576 bits", context: "Million-bit asymptotic scale showing why L_q[1/2] beats exponential search in the limit." },
  { bits: 4194304, label: "4,194,304 bits", context: "Far horizon: Pollard’s rho climbs past 2M in the exponent while the leading L_q[1/2] terms stay near 24k–33k." },
];

const DEPLOYED_STOPS: readonly BitStop[] = FAR_STOPS.slice(0, 7);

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

const DEP_B_MIN = 64;
const DEP_B_MAX = 640;
const DEP_Y_MIN = 0;
const DEP_Y_MAX = 360;
const DEP_X_TICKS = [128, 192, 256, 384, 521, 640] as const;
const DEP_Y_TICKS = [0, 90, 180, 270, 360] as const;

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

function xDep(b: number): number {
  return PAD_L + ((b - DEP_B_MIN) / (DEP_B_MAX - DEP_B_MIN)) * PLOT_W;
}

function yDep(val: number): number {
  const c = Math.max(DEP_Y_MIN, Math.min(DEP_Y_MAX, val));
  return PAD_T + PLOT_H - ((c - DEP_Y_MIN) / (DEP_Y_MAX - DEP_Y_MIN)) * PLOT_H;
}

function buildDepLine(fn: (b: number) => number, steps = 96): string {
  const pts: string[] = [];
  for (let i = 0; i <= steps; i++) {
    const b = DEP_B_MIN + ((DEP_B_MAX - DEP_B_MIN) * i) / steps;
    const v = fn(b);
    if (v > DEP_Y_MAX + 20) continue;
    pts.push(`${xDep(b).toFixed(1)},${yDep(v).toFixed(1)}`);
  }
  return pts.join(" ");
}

function fmtExp(val: number): string {
  if (val >= 1_000_000) return `${(val / 1_000_000).toFixed(2)}M`;
  if (val >= 10_000) return `${(val / 1_000).toFixed(1)}k`;
  if (val >= 1_000) return Math.round(val).toLocaleString("en-US");
  return val.toFixed(1);
}

export function SubexponentialPage() {
  const [secretD, setSecretD] = useState<number>(TOY_SECRET_D);
  const [pinnedH, setPinnedH] = useState<number | null>(null);
  const [p1, setP1] = useState<number>(0.86);
  const [p2, setP2] = useState<number>(0.72);
  const [p3, setP3] = useState<number>(0.9);
  const [p4, setP4] = useState<number>(0.86);

  const [horizonView, setHorizonView] = useState<HorizonView>("deployed");
  const [stopIdx, setStopIdx] = useState<number>(3); // 256 bits (secp256k1) default
  const [selectedCurveId, setSelectedCurveId] = useState<string | null>("secp256k1");

  const activeStops = horizonView === "far" ? FAR_STOPS : DEPLOYED_STOPS;
  const clampedIdx = Math.min(stopIdx, activeStops.length - 1);
  const activeStop = activeStops[clampedIdx] ?? FAR_STOPS[3];
  const selectedCurve = useMemo(
    () => (selectedCurveId ? DEPLOYED_CURVES.find((c) => c.id === selectedCurveId) ?? null : null),
    [selectedCurveId]
  );
  const b = selectedCurve ? selectedCurve.bits : activeStop.bits;

  const selectDeployedCurve = (curve: DeployedCurveSpec, focusDeployed = false) => {
    setSelectedCurveId(curve.id);
    const idx = FAR_STOPS.findIndex((s) => s.bits === curve.bits);
    if (idx >= 0) setStopIdx(idx);
    if (focusDeployed) setHorizonView("deployed");
  };

  const farLines = useMemo(
    () => ({
      rho: buildFarLine(rhoLog2),
      gen: buildFarLine(zhangGeneralLeadLog2),
      spec: buildFarLine(zhangSpecialLeadLog2),
    }),
    []
  );
  const depLines = useMemo(
    () => ({
      rho: buildDepLine(rhoLog2),
      gen: buildDepLine(zhangGeneralLeadLog2),
      spec: buildDepLine(zhangSpecialLeadLog2),
    }),
    []
  );
  const mobDepLines = useMemo(
    () => ({
      rho: buildMobDepLine(rhoLog2),
      gen: buildMobDepLine(zhangGeneralLeadLog2),
      spec: buildMobDepLine(zhangSpecialLeadLog2),
    }),
    []
  );
  const mobFarLines = useMemo(
    () => ({
      rho: buildMobFarLine(rhoLog2),
      gen: buildMobFarLine(zhangGeneralLeadLog2),
      spec: buildMobFarLine(zhangSpecialLeadLog2),
    }),
    []
  );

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

  const rhoVal = rhoLog2(b);
  const genVal = zhangGeneralLeadLog2(b);
  const specVal = zhangSpecialLeadLog2(b);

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
            initialProgress={0.86}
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
              {p1Done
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
            initialProgress={0.72}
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
            initialProgress={0.9}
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
            initialProgress={0.86}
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
            <div className="text-ink-subtle">
              {p4Recovered
                ? `Parent sum S = ${LIVE_8CHILD_GRAM.parentRe.toFixed(2)} + ${LIVE_8CHILD_GRAM.parentIm.toFixed(2)}i (|S| = ${LIVE_8CHILD_GRAM.parentMag.toFixed(2)})`
                : "Balancing digit count against base yields leading constant √12 ≈ 3.464"}
            </div>
          </div>
        </div>
      </section>

      {/* ========================================================================
          PLATE V: ASYMPTOTIC SCALING IN CONTEXT (STRICTLY PUBLIC FORMULAS ONLY)
         ======================================================================== */}
      <section id="scaling" className="space-y-5 pt-6 border-t border-t-ink/24 scroll-mt-20">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-2">
          <div className="max-w-[64ch] space-y-1.5">
            <h2 className="font-editorial text-[22px] font-medium tracking-[-0.015em] text-ink leading-tight">
              Does this threaten deployed 256-bit curves?
            </h2>
            <p className="text-sm leading-relaxed text-ink-body">
              These leading-term plots do not establish a practical attack on deployed curves: they
              omit the lower-order polynomial clearing, modular-prime, and lattice overhead needed
              for a finite-size runtime comparison. Zhang’s theorem scales with field size{" "}
              <code className="font-mono text-xs text-ink">q</code> (plotted here against subgroup
              bit length <code className="font-mono text-xs text-ink">b</code>, which differs
              slightly for cofactor curves Ed25519 and Ed448), while Pollard’s rho counts group
              operations rather than bit time.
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
                  setHorizonView(mode);
                  if (mode === "deployed" && stopIdx >= DEPLOYED_STOPS.length) {
                    setStopIdx(3);
                    setSelectedCurveId("secp256k1");
                  }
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
          <span className="pb-2 font-mono text-[11px] text-ink-muted whitespace-nowrap shrink-0">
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
                  "pb-2 -mb-px border-b-2 font-mono text-xs transition-colors cursor-pointer whitespace-nowrap shrink-0",
                  active
                    ? isCm
                      ? "border-ochre text-ochre font-semibold"
                      : "border-oxblood text-ink font-semibold"
                    : "border-transparent text-ink-secondary hover:text-ink"
                )}
              >
                {c.name}
                {isCm && (
                  <span className="ml-1 text-[11px] text-ochre font-normal">(√6)</span>
                )}
              </button>
            );
          })}
        </div>

        {/* Engraved open-paper SVG plotting ONLY strictly public formulas (Desktop 860px + dedicated readable Mobile 360px!) */}
        <div className="border-y border-ink/18 bg-paper-lift py-2">
          {/* Desktop SVG (>=640px) */}
          <svg
            viewBox={`0 0 ${VB_W} ${VB_H}`}
            role="img"
            aria-label={
              horizonView === "far"
                ? "Far-horizon log-log plot comparing Pollard's rho against the published leading asymptotic terms L_q[1/2, sqrt(12)] and L_q[1/2, sqrt(6)] for small-CM curves like secp256k1 from 64 bits to 4 million bits"
                : "Linear-scale plot comparing Pollard's rho against the published leading asymptotic terms L_q[1/2, sqrt(12)] and L_q[1/2, sqrt(6)] for small-CM curves like secp256k1 across deployed curves from 64 to 640 bits"
            }
            className="hidden sm:block w-full h-auto"
          >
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
                <line
                  x1={xFar(b)}
                  y1={PAD_T}
                  x2={xFar(b)}
                  y2={PAD_T + PLOT_H}
                  stroke={selectedCurve?.family === "cm6" ? "var(--accent-ochre)" : "var(--accent-oxblood)"}
                  strokeWidth="1.1"
                  strokeDasharray="3 3"
                  opacity="0.65"
                />
                <text
                  x={(xFar(64) + xFar(521)) / 2}
                  y={PAD_T + 14}
                  textAnchor="middle"
                  fontSize="11"
                  fontFamily="IBM Plex Mono, monospace"
                  fill="var(--accent-oxblood)"
                  paintOrder="stroke"
                  stroke="var(--bg-paper-lift)"
                  strokeWidth="4"
                >
                  deployed (64–521b)
                </text>
                <polyline
                  points={farLines.gen}
                  fill="none"
                  stroke="var(--accent-oxblood)"
                  strokeWidth="1.9"
                  strokeDasharray="6 4"
                />
                <polyline
                  points={farLines.spec}
                  fill="none"
                  stroke="var(--accent-ochre)"
                  strokeWidth="1.9"
                  strokeDasharray="3 3"
                />
                <polyline
                  points={farLines.rho}
                  fill="none"
                  stroke="var(--ink-primary)"
                  strokeWidth="2.3"
                />
                {/* Bare √6 crossover (~188b) */}
                <circle
                  cx={xFar(SPECIAL_LEAD_CROSS_B)}
                  cy={yFar(rhoLog2(SPECIAL_LEAD_CROSS_B))}
                  r="3.8"
                  fill="var(--bg-paper-lift)"
                  stroke="var(--accent-ochre)"
                  strokeWidth="2"
                />
                <text
                  x={xFar(SPECIAL_LEAD_CROSS_B) + 8}
                  y={yFar(rhoLog2(SPECIAL_LEAD_CROSS_B)) + 18}
                  fontSize="11"
                  fontFamily="IBM Plex Mono, monospace"
                  fontWeight="600"
                  fill="var(--accent-ochre)"
                  paintOrder="stroke"
                  stroke="var(--bg-paper-lift)"
                  strokeWidth="4"
                >
                  bare √6 (~188b)
                </text>
                {/* Bare √12 crossover (~418b) */}
                <circle
                  cx={xFar(GENERAL_LEAD_CROSS_B)}
                  cy={yFar(rhoLog2(GENERAL_LEAD_CROSS_B))}
                  r="4"
                  fill="var(--bg-paper-lift)"
                  stroke="var(--accent-oxblood)"
                  strokeWidth="2"
                />
                <text
                  x={xFar(GENERAL_LEAD_CROSS_B) - 6}
                  y={yFar(rhoLog2(GENERAL_LEAD_CROSS_B)) - 16}
                  textAnchor="end"
                  fontSize="11"
                  fontFamily="IBM Plex Mono, monospace"
                  fontWeight="600"
                  fill="var(--accent-oxblood)"
                  paintOrder="stroke"
                  stroke="var(--bg-paper-lift)"
                  strokeWidth="4"
                >
                  bare √12 (~418b)
                </text>
                {/* Live dots on the active bit length b */}
                <circle
                  cx={xFar(b)}
                  cy={yFar(rhoVal)}
                  r="4"
                  fill="var(--ink-primary)"
                  stroke="var(--bg-paper-lift)"
                  strokeWidth="1.5"
                />
                <circle
                  cx={xFar(b)}
                  cy={yFar(selectedCurve?.family === "cm6" ? specVal : genVal)}
                  r="4.5"
                  fill={selectedCurve?.family === "cm6" ? "var(--accent-ochre)" : "var(--accent-oxblood)"}
                  stroke="var(--bg-paper-lift)"
                  strokeWidth="1.5"
                />
                <text
                  x={PAD_L + PLOT_W + 10}
                  y={yFar(rhoLog2(4194304)) + 4}
                  fontSize="11"
                  fontFamily="IBM Plex Mono, monospace"
                  fill="var(--ink-primary)"
                >
                  Pollard’s ρ (b/2)
                </text>
                <text
                  x={PAD_L + PLOT_W + 10}
                  y={yFar(zhangGeneralLeadLog2(4194304)) - 3}
                  fontSize="11"
                  fontFamily="IBM Plex Mono, monospace"
                  fill="var(--accent-oxblood)"
                >
                  General √12 (P-256…)
                </text>
                <text
                  x={PAD_L + PLOT_W + 10}
                  y={yFar(zhangSpecialLeadLog2(4194304)) + 13}
                  fontSize="11"
                  fontFamily="IBM Plex Mono, monospace"
                  fill="var(--accent-ochre)"
                >
                  Small-CM √6 (secp256k1)
                </text>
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
                {b <= DEP_B_MAX && (
                  <line
                    x1={xDep(b)}
                    y1={PAD_T}
                    x2={xDep(b)}
                    y2={PAD_T + PLOT_H}
                    stroke={selectedCurve?.family === "cm6" ? "var(--accent-ochre)" : "var(--accent-oxblood)"}
                    strokeWidth="1.2"
                    strokeDasharray="3 3"
                    opacity="0.7"
                  />
                )}
                <text
                  x={(xDep(64) + xDep(521)) / 2}
                  y={PAD_T + 14}
                  textAnchor="middle"
                  fontSize="11"
                  fontFamily="IBM Plex Mono, monospace"
                  fill="var(--accent-oxblood)"
                  paintOrder="stroke"
                  stroke="var(--bg-paper-lift)"
                  strokeWidth="4"
                >
                  deployed curves (64–521b)
                </text>
                <polyline
                  points={depLines.gen}
                  fill="none"
                  stroke="var(--accent-oxblood)"
                  strokeWidth="2.0"
                  strokeDasharray="6 4"
                />
                <polyline
                  points={depLines.spec}
                  fill="none"
                  stroke="var(--accent-ochre)"
                  strokeWidth="2.0"
                  strokeDasharray="3 3"
                />
                <polyline
                  points={depLines.rho}
                  fill="none"
                  stroke="var(--ink-primary)"
                  strokeWidth="2.4"
                />
                {/* Bare √6 crossover (~188b) */}
                <circle
                  cx={xDep(SPECIAL_LEAD_CROSS_B)}
                  cy={yDep(rhoLog2(SPECIAL_LEAD_CROSS_B))}
                  r="4"
                  fill="var(--bg-paper-lift)"
                  stroke="var(--accent-ochre)"
                  strokeWidth="2"
                />
                <text
                  x={xDep(SPECIAL_LEAD_CROSS_B) - 4}
                  y={yDep(rhoLog2(SPECIAL_LEAD_CROSS_B)) + 22}
                  textAnchor="middle"
                  fontSize="11"
                  fontFamily="IBM Plex Mono, monospace"
                  fontWeight="600"
                  fill="var(--accent-ochre)"
                  paintOrder="stroke"
                  stroke="var(--bg-paper-lift)"
                  strokeWidth="4"
                >
                  bare √6 (~188b)
                </text>
                {/* Bare √12 crossover (~418b) */}
                <circle
                  cx={xDep(GENERAL_LEAD_CROSS_B)}
                  cy={yDep(rhoLog2(GENERAL_LEAD_CROSS_B))}
                  r="4"
                  fill="var(--bg-paper-lift)"
                  stroke="var(--accent-oxblood)"
                  strokeWidth="2"
                />
                <text
                  x={xDep(GENERAL_LEAD_CROSS_B) - 8}
                  y={yDep(rhoLog2(GENERAL_LEAD_CROSS_B)) - 12}
                  textAnchor="end"
                  fontSize="11"
                  fontFamily="IBM Plex Mono, monospace"
                  fontWeight="600"
                  fill="var(--accent-oxblood)"
                  paintOrder="stroke"
                  stroke="var(--bg-paper-lift)"
                  strokeWidth="4"
                >
                  bare √12 (~418b)
                </text>

                {/* Interactive clickable markers for every deployed curve right on the chart */}
                {DEPLOYED_CURVES.map((c) => {
                  const isActive = selectedCurve?.id === c.id;
                  const cx = xDep(c.bits);
                  const cyTarget = yDep(
                    c.family === "cm6" ? zhangSpecialLeadLog2(c.bits) : zhangGeneralLeadLog2(c.bits)
                  );
                  const cyRho = yDep(rhoLog2(c.bits));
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
                      {/* Generous invisible click target */}
                      <circle cx={cx} cy={cyTarget} r="12" fill="transparent" />
                      {/* Connector between rho and applicable Zhang curve when selected */}
                      {isActive && (
                        <>
                          <line
                            x1={cx}
                            y1={cyRho}
                            x2={cx}
                            y2={cyTarget}
                            stroke={strokeCol}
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
                          <circle
                            cx={cx}
                            cy={cyTarget}
                            r="8.5"
                            fill="none"
                            stroke={strokeCol}
                            strokeWidth="1.2"
                            opacity="0.6"
                          />
                        </>
                      )}
                      <circle
                        cx={cx}
                        cy={cyTarget}
                        r={isActive ? 5 : 3.3}
                        fill={isActive ? strokeCol : "var(--bg-paper-lift)"}
                        stroke={strokeCol}
                        strokeWidth={isActive ? 1.8 : 1.5}
                      />
                    </g>
                  );
                })}

                {/* Direct on-chart callout for the currently selected deployed curve */}
                {selectedCurve && b <= DEP_B_MAX && (() => {
                  const isCm = selectedCurve.family === "cm6";
                  const cx = xDep(b);
                  const targetVal = isCm ? specVal : genVal;
                  const cyTarget = yDep(targetVal);
                  const col = isCm ? "var(--accent-ochre)" : "var(--accent-oxblood)";
                  const placeLeft = !isCm && b <= 300 && b >= 240;
                  const placeBelowRight = isCm || b >= 440;
                  const anchorRight = !placeBelowRight && (placeLeft || cx > PAD_L + PLOT_W * 0.62);
                  const lx = anchorRight ? cx - 12 : cx + 12;
                  const ly = placeBelowRight ? cyTarget + 18 : cyTarget - 14;
                  return (
                    <text
                      x={lx}
                      y={ly}
                      textAnchor={anchorRight ? "end" : "start"}
                      fontSize="11"
                      fontFamily="IBM Plex Mono, monospace"
                      fontWeight="600"
                      fill={col}
                      paintOrder="stroke"
                      stroke="var(--bg-paper-lift)"
                      strokeWidth="4.5"
                    >
                      {`${selectedCurve.name}: ${isCm ? "√6" : "√12"} ${fmtExp(targetVal)} vs ρ ${fmtExp(rhoVal)}`}
                    </text>
                  );
                })()}

                <text
                  x={PAD_L + PLOT_W + 10}
                  y={yDep(rhoLog2(DEP_B_MAX)) + 4}
                  fontSize="11"
                  fontFamily="IBM Plex Mono, monospace"
                  fill="var(--ink-primary)"
                >
                  Pollard’s ρ (b/2)
                </text>
                <text
                  x={PAD_L + PLOT_W + 10}
                  y={yDep(zhangGeneralLeadLog2(DEP_B_MAX)) + 4}
                  fontSize="11"
                  fontFamily="IBM Plex Mono, monospace"
                  fill="var(--accent-oxblood)"
                >
                  General √12 (P-256…)
                </text>
                <text
                  x={PAD_L + PLOT_W + 10}
                  y={yDep(zhangSpecialLeadLog2(DEP_B_MAX)) + 4}
                  fontSize="11"
                  fontFamily="IBM Plex Mono, monospace"
                  fill="var(--accent-ochre)"
                >
                  Small-CM √6 (secp256k1)
                </text>
              </>
            )}
            <text
              x={PAD_L + PLOT_W}
              y={PAD_T - 8}
              textAnchor="end"
              fontSize="11"
              fontFamily="IBM Plex Mono, monospace"
              fill="var(--ink-muted)"
            >
              Leading terms only (omits + o(1) finite-size overhead)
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
              Formal leading exponent (log2)
            </text>
          </svg>

          {/* Dedicated mobile SVG (<640px): 360-unit viewBox keeps all labels >= 11px rendered! */}
          <div className="block sm:hidden px-1 space-y-2">
            <svg
              viewBox={`0 0 ${MOB_W} ${MOB_H}`}
              role="img"
              aria-label="Mobile scaling chart comparing formal leading exponents for Pollard's rho, general sqrt(12), and small-CM sqrt(6)"
              className="w-full h-auto block"
            >
              <text
                x={MOB_L + MOB_PW}
                y={14}
                textAnchor="end"
                fontSize="11"
                fontFamily="IBM Plex Mono, monospace"
                fill="var(--ink-muted)"
              >
                Leading terms only (omits + o(1))
              </text>
              {horizonView === "deployed" ? (
                <>
                  {[0, 180, 360].map((w) => (
                    <g key={w}>
                      <line x1={MOB_L} y1={yMobDep(w)} x2={MOB_L + MOB_PW} y2={yMobDep(w)} stroke="var(--rule-hairline)" strokeWidth="1" />
                      <text x={MOB_L - 6} y={yMobDep(w) + 4} textAnchor="end" fontSize="11" fontFamily="IBM Plex Mono, monospace" fill="var(--ink-muted)">{w}</text>
                    </g>
                  ))}
                  {[128, 256, 384, 521].map((tk) => (
                    <g key={tk}>
                      <line x1={xMobDep(tk)} y1={MOB_T} x2={xMobDep(tk)} y2={MOB_T + MOB_PH} stroke="var(--rule-hairline)" strokeWidth="1" />
                      <text x={xMobDep(tk)} y={MOB_T + MOB_PH + 16} textAnchor="middle" fontSize="11" fontFamily="IBM Plex Mono, monospace" fill="var(--ink-muted)">{tk}b</text>
                    </g>
                  ))}
                  {b <= DEP_B_MAX && (
                    <line
                      x1={xMobDep(b)}
                      y1={MOB_T}
                      x2={xMobDep(b)}
                      y2={MOB_T + MOB_PH}
                      stroke={selectedCurve?.family === "cm6" ? "var(--accent-ochre)" : "var(--accent-oxblood)"}
                      strokeWidth="1.2"
                      strokeDasharray="3 3"
                    />
                  )}
                  <polyline points={mobDepLines.gen} fill="none" stroke="var(--accent-oxblood)" strokeWidth="2" strokeDasharray="6 4" />
                  <polyline points={mobDepLines.spec} fill="none" stroke="var(--accent-ochre)" strokeWidth="2" strokeDasharray="3 3" />
                  <polyline points={mobDepLines.rho} fill="none" stroke="var(--ink-primary)" strokeWidth="2.3" />
                  {b <= DEP_B_MAX && (
                    <>
                      <circle cx={xMobDep(b)} cy={yMobDep(rhoVal)} r="4" fill="var(--ink-primary)" stroke="var(--bg-paper-lift)" strokeWidth="1.4" />
                      <circle
                        cx={xMobDep(b)}
                        cy={yMobDep(selectedCurve?.family === "cm6" ? specVal : genVal)}
                        r="5"
                        fill={selectedCurve?.family === "cm6" ? "var(--accent-ochre)" : "var(--accent-oxblood)"}
                        stroke="var(--bg-paper-lift)"
                        strokeWidth="1.5"
                      />
                    </>
                  )}
                  <text x={xMobDep(SPECIAL_LEAD_CROSS_B)} y={yMobDep(rhoLog2(SPECIAL_LEAD_CROSS_B)) + 19} textAnchor="middle" fontSize="11" fontFamily="IBM Plex Mono, monospace" fontWeight="600" fill="var(--accent-ochre)" paintOrder="stroke" stroke="var(--bg-paper-lift)" strokeWidth="3.5">
                    √6 (~188b)
                  </text>
                  <text x={xMobDep(GENERAL_LEAD_CROSS_B) - 6} y={yMobDep(rhoLog2(GENERAL_LEAD_CROSS_B)) - 10} textAnchor="end" fontSize="11" fontFamily="IBM Plex Mono, monospace" fontWeight="600" fill="var(--accent-oxblood)" paintOrder="stroke" stroke="var(--bg-paper-lift)" strokeWidth="3.5">
                    √12 (~418b)
                  </text>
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
                  <line x1={xMobFar(b)} y1={MOB_T} x2={xMobFar(b)} y2={MOB_T + MOB_PH} stroke={selectedCurve?.family === "cm6" ? "var(--accent-ochre)" : "var(--accent-oxblood)"} strokeWidth="1.2" strokeDasharray="3 3" />
                  <polyline points={mobFarLines.gen} fill="none" stroke="var(--accent-oxblood)" strokeWidth="2" strokeDasharray="6 4" />
                  <polyline points={mobFarLines.spec} fill="none" stroke="var(--accent-ochre)" strokeWidth="2" strokeDasharray="3 3" />
                  <polyline points={mobFarLines.rho} fill="none" stroke="var(--ink-primary)" strokeWidth="2.3" />
                  <circle cx={xMobFar(b)} cy={yMobFar(rhoVal)} r="4" fill="var(--ink-primary)" stroke="var(--bg-paper-lift)" strokeWidth="1.4" />
                  <circle cx={xMobFar(b)} cy={yMobFar(selectedCurve?.family === "cm6" ? specVal : genVal)} r="4.8" fill={selectedCurve?.family === "cm6" ? "var(--accent-ochre)" : "var(--accent-oxblood)"} stroke="var(--bg-paper-lift)" strokeWidth="1.4" />
                </>
              )}
              <text x={MOB_L + MOB_PW / 2} y={MOB_H - 3} textAnchor="middle" fontSize="11" fontFamily="Archivo, sans-serif" fill="var(--ink-secondary)">
                Subgroup bit length b
              </text>
            </svg>
            {/* Stacked readable HTML legend below mobile SVG */}
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-2 pb-1 font-mono text-[11px]">
              <span className="text-ink">━ Pollard’s ρ (b/2)</span>
              <span className="text-oxblood">╌ General √12</span>
              <span className="text-ochre">┄ Small-CM √6 (secp256k1)</span>
            </div>
          </div>
        </div>

        {/* Native archival-range key-size scrub slider synced with clicked curves */}
        <div className="flex items-center gap-3.5">
          <label
            htmlFor="subexp-bits-slider"
            className="font-mono text-xs text-ink-subtle tabular shrink-0"
          >
            Key size:{" "}
            <span className="text-oxblood font-medium">
              {selectedCurve ? `${selectedCurve.name} (${selectedCurve.bits} bits)` : activeStop.label}
            </span>
          </label>
          <input
            id="subexp-bits-slider"
            type="range"
            min={0}
            max={activeStops.length - 1}
            step={1}
            value={clampedIdx}
            onChange={(e) => {
              const nextIdx = Number(e.target.value);
              setStopIdx(nextIdx);
              const st = activeStops[nextIdx];
              setSelectedCurveId(st?.curveId ?? null);
            }}
            className="archival-range flex-1"
          />
        </div>

        {/* Clean booktabs table with fixed column widths so values never reflow */}
        <div className="overflow-x-auto">
          <table className="w-full sm:table-fixed text-left border-collapse text-xs border-t border-t-ink/24 border-b border-b-ink/12">
            <thead>
              <tr className="border-b border-ink/12 text-[11px] text-ink-muted">
                <th className="py-2 pr-3 font-medium sm:w-[22%]">Curve / model</th>
                <th className="py-2 px-3 font-medium sm:w-[22%]">Published formula</th>
                <th className="py-2 px-3 font-medium text-right sm:w-[19%] whitespace-nowrap">
                  At b = {b.toLocaleString("en-US")}
                </th>
                <th className="py-2 pl-3 font-medium sm:w-[37%]">Scope</th>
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
                  Generic group ops; fastest practical attack on 64–521-bit prime curves
                </td>
              </tr>
              <tr className={selectedCurve?.family === "general" ? "bg-paper-lift" : undefined}>
                <td className="py-2 pr-3 font-sans font-semibold text-oxblood">
                  Zhang general lead
                </td>
                <td className="py-2 px-3 text-oxblood">
                  √12 · √(b log<Sub>2</Sub> b)
                </td>
                <td className="py-2 px-3 text-right text-oxblood">{fmtExp(genVal)}</td>
                <td className="py-2 pl-3 font-sans text-ink-body">
                  {selectedCurve?.family === "general"
                    ? `Applies to ${selectedCurve.name}; published leading term only (drops + o(1) overhead)`
                    : "General prime curves (P-256, Ed25519, P-384, Ed448, P-521); drops + o(1) overhead"}
                </td>
              </tr>
              <tr className={selectedCurve?.family === "cm6" ? "bg-paper-lift" : undefined}>
                <td className="py-2 pr-3 font-sans font-semibold text-ochre">
                  Zhang small-CM / GLV lead
                </td>
                <td className="py-2 px-3 text-ochre">
                  √6 · √(b log<Sub>2</Sub> b)
                </td>
                <td className="py-2 px-3 text-right text-ochre">{fmtExp(specVal)}</td>
                <td className="py-2 pl-3 font-sans text-ink-body">
                  {selectedCurve?.family === "cm6"
                    ? `Applies to ${selectedCurve.name} (j = 0, D_K = 3, order-3 GLV); bare lead omits + o(1) overhead`
                    : "Small-discriminant CM curves with smooth conductor (such as secp256k1, D_K = 3); omits + o(1) overhead"}
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <p className="text-xs leading-relaxed text-ink-body">
          {selectedCurve ? selectedCurve.context : activeStop.context}
          {selectedCurve && (
            <>
              {" "}
              <Link
                to={`/curve/${selectedCurve.id}`}
                className="font-mono text-[11px] text-oxblood hover:underline whitespace-nowrap"
              >
                Inspect live {selectedCurve.name} challenge →
              </Link>
            </>
          )}
        </p>

        {/* Quiet archival footer note linking to pairing curves & Shor without arbitrary constants */}
        <div className="border-t border-ink/12 pt-3.5 text-xs text-ink-muted">
          <p className="max-w-[68ch] leading-relaxed">
            <span className="font-editorial italic text-ink">Other attack models:</span> on a future
            fault-tolerant quantum computer, Shor’s algorithm scales polynomially in key length (
            <code className="font-mono text-[11px] text-ink">
              O(b<Sup>3</Sup>)
            </code>{" "}
            logical gates, before error correction). For pairing-friendly curves whose bilinear map
            lands in a small extension field (small embedding degree), see{" "}
            <Link to="/algorithms#pairings" className="editorial-link text-oxblood">
              pairing attacks on /algorithms
            </Link>
            .
          </p>
        </div>
      </section>
    </main>
  );
}
