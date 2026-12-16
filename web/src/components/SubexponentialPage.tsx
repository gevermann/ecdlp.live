import { useMemo, useState } from "react";
import { Link } from "react-router";
import { ArrowLeft, ExternalLink } from "@/components/icons";
import { Pow2, Sub, Sup } from "@/components/MathText";
import { SubexpMasterSequence } from "@/components/SubexpMasterSequence";
import { SubexpStagePlate } from "@/components/SubexpStagePlate";
import { cn } from "@/lib/format";
import { stageArrowsFrequencyAt, stagePinchStateAt } from "@/lib/subexpStageRenderer";
import {
  buildBinarySearchTraceForSecret,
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

function shorLogicalLog2(b: number): number {
  return 3 * Math.log2(b) + 8;
}

// Verified crossings of the bare leading asymptotic terms against b/2:
// sqrt(12) * sqrt(b log2 b) = b/2 at b ≈ 417.94
// sqrt(6)  * sqrt(b log2 b) = b/2 at b ≈ 187.58
const GENERAL_LEAD_CROSS_B = 417.94;
const SPECIAL_LEAD_CROSS_B = 187.58;

interface BitStop {
  bits: number;
  label: string;
  context: string;
}

const FAR_STOPS: readonly BitStop[] = [
  { bits: 128, label: "128 bits", context: "Warm-up and legacy range: Pollard’s rho is faster even before counting lower-order overhead." },
  { bits: 192, label: "192 bits (P-192)", context: "Retired NIST P-192: generic rho stays below the general leading term." },
  {
    bits: 256,
    label: "256 bits (secp256k1 / P-256)",
    context:
      "Production 256-bit curves (Ed25519 has ceiling bit length b = 253 inside a 255-bit field): even the bare general leading term sits above Pollard’s rho before adding lower-order overhead.",
  },
  { bits: 384, label: "384 bits (P-384)", context: "The bare general leading term nears b/2, while omitted lower-order terms keep Pollard’s rho faster." },
  { bits: 521, label: "521 bits (P-521)", context: "Largest standard prime curve: the bare leading term dips below b/2, yet concrete lower-order overhead still favors Pollard’s rho." },
  { bits: 1024, label: "1,024 bits", context: "Hypothetical 1,024-bit prime curve: the sublinear curve separates below b/2." },
  { bits: 4096, label: "4,096 bits", context: "Far above deployed curve sizes: the √(b log_2 b) line flattens to half the log-log slope of b/2." },
  { bits: 65536, label: "65,536 bits", context: "Asymptotic regime: both published leading terms sit an order of magnitude below Pollard’s rho in the exponent." },
  { bits: 1048576, label: "1,048,576 bits", context: "Million-bit asymptotic scale showing why L_q[1/2] beats exponential search in the limit." },
  { bits: 4194304, label: "4,194,304 bits", context: "Far horizon: Pollard’s rho climbs past 2M in the exponent while the leading L_q[1/2] terms stay near 24k–33k." },
];

const DEPLOYED_STOPS: readonly BitStop[] = FAR_STOPS.slice(0, 6);

const VB_W = 860;
const VB_H = 356;
const PAD_L = 56;
const PAD_R = 192;
const PAD_T = 26;
const PAD_B = 44;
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
const DEP_B_MAX = 1024;
const DEP_Y_MIN = 0;
const DEP_Y_MAX = 600;
const DEP_X_TICKS = [128, 256, 384, 521, 768, 1024] as const;
const DEP_Y_TICKS = [0, 128, 256, 384, 512] as const;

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
  const [p1, setP1] = useState<number>(0.86);
  const [p2, setP2] = useState<number>(0.72);
  const [p3, setP3] = useState<number>(0.9);
  const [p4, setP4] = useState<number>(0.86);

  const [horizonView, setHorizonView] = useState<HorizonView>("far");
  const [stopIdx, setStopIdx] = useState<number>(2); // 256 bits default

  const activeStops = horizonView === "far" ? FAR_STOPS : DEPLOYED_STOPS;
  const clampedIdx = Math.min(stopIdx, activeStops.length - 1);
  const activeStop = activeStops[clampedIdx] ?? FAR_STOPS[2];
  const b = activeStop.bits;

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

  // Live telemetry readouts synchronized to each plate's Play progress
  const p1Trace = useMemo(() => buildBinarySearchTraceForSecret(secretD), [secretD]);
  const p1SearchP = Math.max(0, Math.min(1, (p1 - 0.3) / 0.6));
  const p1RoundIdx = Math.min(
    p1Trace.steps.length - 1,
    Math.floor(p1SearchP * p1Trace.steps.length)
  );
  const p1Row = p1Trace.steps[p1RoundIdx];
  const p1Done = p1 >= 0.92;

  const p2State = stagePinchStateAt(p2);
  const p3Freq = stageArrowsFrequencyAt(p3);
  const p4Recovered = p4 > 0.72;

  const rhoVal = rhoLog2(b);
  const genVal = zhangGeneralLeadLog2(b);
  const specVal = zhangSpecialLeadLog2(b);
  const shorVal = shorLogicalLog2(b);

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
            For forty years, every general attack relied on wandering randomly through curve points
            until two trails meet: Pollard’s rho takes roughly{" "}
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
            , still under independent review) claiming a subexponential method: its step count
            grows slower than any fixed fraction of the key length in the exponent, with leading
            term{" "}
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
            Each algebraic step can be checked live on a small 19-point curve below (and Zhang
            verifies individual pieces on small fields), though running the full algebraic pipeline
            carries far too much overhead to beat checking 19 points directly. Press{" "}
            <span className="font-medium text-ink">Play all 4 stages</span> below to watch the full
            sequence end to end, or inspect and drag each plate on its own.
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
      <SubexpMasterSequence secretD={secretD} onSecretDChange={setSecretD} />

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
            5 questions, or out of a 256-bit group in 256 questions.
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
            On that pinched loop, adding points turns into ordinary multiplication modulo 17 (shown
            on the right clock). The 19-point curve does not map directly into the 16-element loop,
            so the algorithm expands the net as a power series in{" "}
            <code className="font-mono text-xs text-ink">S</code> (written{" "}
            <code className="font-mono text-xs text-ink">k[[S]]</code>), multiplies through by the
            shared denominator to obtain a plain polynomial in{" "}
            <code className="font-mono text-xs text-ink">S</code>, and evaluates back at{" "}
            <code className="font-mono text-xs text-ink">S = 1</code> before dividing (avoiding
            division by zero at the pinched node).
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
            caption="3D Gaussian phase corkscrew & watchspring sum (mod 29)"
            ariaLabel="Interactive 3D Gaussian phase corkscrew unwinding across harmonics into a flat aligned watchspring beam"
            initialProgress={0.9}
            onProgressChange={setP3}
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
            Watch the arrows chain tip-to-tail on the right: misaligned angles fold back on
            themselves and cancel out. Spinning the arrows across several frequencies{" "}
            <code className="font-mono text-xs text-ink">h</code> and recombining the complex totals
            yields an exact remainder modulo each small prime{" "}
            <code className="font-mono text-xs text-ink">ℓ</code>; combining enough small primes
            (the Chinese Remainder Theorem) recovers the exact integer count.
          </p>
          <div className="border-l-2 border-oxblood/45 pl-3.5 py-0.5 font-mono text-[11px] space-y-1 tabular">
            <div className="text-ink">
              Active frequency h ={" "}
              {Math.abs(p3Freq - Math.round(p3Freq)) < 0.05 ? Math.round(p3Freq) : p3Freq.toFixed(2)}{" "}
              · helper prime ℓ = 29 (28 angle steps)
            </div>
            <div className="text-ink-subtle">
              Bell width σ = 2.4 · outer tails |z| &gt; 4 drop below 10<Sup>−3.8</Sup>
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
            caption="512-twig root choke vs. rigid Gram astrolabe (s = 3)"
            ariaLabel="Side-by-side animation contrasting a 512-twig branching explosion against a rigid 8-arm Gram astrolabe locked by one 3D bell-halving plumb-line"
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
            Zhang’s main step multiplies every piece by every other piece with its angle flipped
            upside down (its complex conjugate), forming a{" "}
            <span className="text-ink font-medium">Gram matrix</span>. In each product, the
            quadratic phase cancels into a linear shift, so all 8 magnitudes can be computed
            directly without recursing. The algorithm follows only the single largest branch (
            <code className="font-mono text-xs text-oxblood">
              {LIVE_8CHILD_GRAM.dominantBits}
            </code>
            ) down to base width, then divides its Gram column to recover the other 7 pieces
            instantly.
          </p>
          <div className="border-l-2 border-oxblood/45 pl-3.5 py-0.5 font-mono text-[11px] space-y-1 tabular">
            <div className="text-ink">
              Pivot child ε* = {LIVE_8CHILD_GRAM.dominantBits} · algebraic check err{" "}
              {LIVE_8CHILD_GRAM.parentErr.toExponential(1)}
            </div>
            <div className="text-ink-subtle">
              {p4Recovered
                ? "Loop closed: Ω-sum = 4 ≠ 0 on [13, 14) -> d = 13 ([13]G = Q)"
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
              No. The dashed lines below plot only the{" "}
              <span className="text-ink font-medium">asymptotic</span> leading terms published in
              Zhang’s preprint (how cost grows as key size increases without bound), omitting all
              lower-order polynomial clearing, modular-prime, and lattice overhead. Those omitted
              terms keep Pollard’s rho faster across every deployed 64–521-bit curve.
            </p>
          </div>

          <div
            role="tablist"
            aria-label="Complexity horizon view"
            className="flex flex-nowrap items-center gap-x-5 overflow-x-auto max-w-full border-b border-ink/12 text-xs shrink-0 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          >
            {(
              [
                ["far", "Far horizon (64b–4M, log-log)"],
                ["deployed", "Deployed zoom (64b–1,024b, linear)"],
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
                    setStopIdx(2);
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

        {/* Engraved open-paper SVG plotting ONLY strictly public formulas */}
        <div className="border-y border-ink/18 bg-paper-lift py-2">
          <svg
            viewBox={`0 0 ${VB_W} ${VB_H}`}
            role="img"
            aria-label={
              horizonView === "far"
                ? "Far-horizon log-log plot comparing Pollard's rho against the published leading asymptotic terms L_q[1/2, sqrt(12)] and L_q[1/2, sqrt(6)] from 64 bits to 4 million bits"
                : "Linear-scale plot comparing Pollard's rho against the published leading asymptotic terms L_q[1/2, sqrt(12)] and L_q[1/2, sqrt(6)] from 64 to 1,024 bits"
            }
            className="w-full h-auto block"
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
                  stroke="var(--accent-oxblood)"
                  strokeWidth="1"
                  strokeDasharray="3 3"
                  opacity="0.55"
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
                  strokeWidth="1.7"
                  strokeDasharray="3 3"
                />
                <polyline
                  points={farLines.rho}
                  fill="none"
                  stroke="var(--ink-primary)"
                  strokeWidth="2.3"
                />
                <circle
                  cx={xFar(GENERAL_LEAD_CROSS_B)}
                  cy={yFar(rhoLog2(GENERAL_LEAD_CROSS_B))}
                  r="4"
                  fill="var(--bg-paper-lift)"
                  stroke="var(--accent-oxblood)"
                  strokeWidth="2"
                />
                <text
                  x={xFar(GENERAL_LEAD_CROSS_B) + 8}
                  y={yFar(rhoLog2(GENERAL_LEAD_CROSS_B)) + 16}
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
                  y={yFar(zhangGeneralLeadLog2(4194304)) - 2}
                  fontSize="11"
                  fontFamily="IBM Plex Mono, monospace"
                  fill="var(--accent-oxblood)"
                >
                  General lead √12 (dashed)
                </text>
                <text
                  x={PAD_L + PLOT_W + 10}
                  y={yFar(zhangSpecialLeadLog2(4194304)) + 12}
                  fontSize="11"
                  fontFamily="IBM Plex Mono, monospace"
                  fill="var(--accent-ochre)"
                >
                  Special lead √6 (dotted)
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
                  opacity="0.045"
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
                    stroke="var(--accent-oxblood)"
                    strokeWidth="1"
                    strokeDasharray="3 3"
                    opacity="0.55"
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
                  strokeWidth="1.9"
                  strokeDasharray="6 4"
                />
                <polyline
                  points={depLines.spec}
                  fill="none"
                  stroke="var(--accent-ochre)"
                  strokeWidth="1.7"
                  strokeDasharray="3 3"
                />
                <polyline
                  points={depLines.rho}
                  fill="none"
                  stroke="var(--ink-primary)"
                  strokeWidth="2.3"
                />
                <circle
                  cx={xDep(GENERAL_LEAD_CROSS_B)}
                  cy={yDep(rhoLog2(GENERAL_LEAD_CROSS_B))}
                  r="4"
                  fill="var(--bg-paper-lift)"
                  stroke="var(--accent-oxblood)"
                  strokeWidth="2"
                />
                <text
                  x={xDep(GENERAL_LEAD_CROSS_B) + 8}
                  y={yDep(rhoLog2(GENERAL_LEAD_CROSS_B)) + 16}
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
                <circle
                  cx={xDep(SPECIAL_LEAD_CROSS_B)}
                  cy={yDep(rhoLog2(SPECIAL_LEAD_CROSS_B))}
                  r="3.5"
                  fill="var(--bg-paper-lift)"
                  stroke="var(--accent-ochre)"
                  strokeWidth="1.8"
                />
                <text
                  x={PAD_L + PLOT_W + 10}
                  y={yDep(rhoLog2(1024)) + 4}
                  fontSize="11"
                  fontFamily="IBM Plex Mono, monospace"
                  fill="var(--ink-primary)"
                >
                  Pollard’s ρ (b/2)
                </text>
                <text
                  x={PAD_L + PLOT_W + 10}
                  y={yDep(zhangGeneralLeadLog2(1024)) + 4}
                  fontSize="11"
                  fontFamily="IBM Plex Mono, monospace"
                  fill="var(--accent-oxblood)"
                >
                  General lead √12 (dashed)
                </text>
                <text
                  x={PAD_L + PLOT_W + 10}
                  y={yDep(zhangSpecialLeadLog2(1024)) + 4}
                  fontSize="11"
                  fontFamily="IBM Plex Mono, monospace"
                  fill="var(--accent-ochre)"
                >
                  Special lead √6 (dotted)
                </text>
              </>
            )}
            <text
              x={PAD_L + PLOT_W / 2}
              y={VB_H - 8}
              textAnchor="middle"
              fontSize="11"
              fontFamily="Archivo, sans-serif"
              fill="var(--ink-secondary)"
            >
              Subgroup bit length b = ⌈log2 N⌉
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
              Leading exponent log2(ops)
            </text>
          </svg>
        </div>

        {/* Native archival-range key-size scrub slider (zero off-spec pill bars) */}
        <div className="flex items-center gap-3.5">
          <label
            htmlFor="subexp-bits-slider"
            className="font-mono text-xs text-ink-subtle tabular shrink-0"
          >
            Key size: <span className="text-oxblood font-medium">{activeStop.label}</span>
          </label>
          <input
            id="subexp-bits-slider"
            type="range"
            min={0}
            max={activeStops.length - 1}
            step={1}
            value={clampedIdx}
            onChange={(e) => setStopIdx(Number(e.target.value))}
            className="archival-range flex-1"
          />
        </div>

        {/* Clean booktabs table of strictly public formulas */}
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs border-t border-t-ink/24 border-b border-b-ink/12">
            <thead>
              <tr className="border-b border-ink/12 text-[11px] text-ink-muted">
                <th className="py-2 pr-3 font-medium">Curve / model</th>
                <th className="py-2 px-3 font-medium">Published formula</th>
                <th className="py-2 px-3 font-medium text-right">
                  At b = {b.toLocaleString("en-US")}
                </th>
                <th className="py-2 pl-3 font-medium">Scope</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-ink/12 font-mono text-[11px] tabular">
              <tr>
                <td className="py-2 pr-3 font-sans font-semibold text-ink">Pollard’s ρ</td>
                <td className="py-2 px-3 text-ink">b / 2</td>
                <td className="py-2 px-3 text-right text-ink">{fmtExp(rhoVal)}</td>
                <td className="py-2 pl-3 font-sans text-ink-body">
                  Generic group ops; fastest practical attack on 64–521-bit prime curves
                </td>
              </tr>
              <tr>
                <td className="py-2 pr-3 font-sans font-semibold text-oxblood">
                  Zhang general lead
                </td>
                <td className="py-2 px-3 text-oxblood">
                  √12 · √(b log<Sub>2</Sub> b)
                </td>
                <td className="py-2 px-3 text-right text-oxblood">{fmtExp(genVal)}</td>
                <td className="py-2 pl-3 font-sans text-ink-body">
                  Published leading term only (drops + o(1) lower-order overhead)
                </td>
              </tr>
              <tr>
                <td className="py-2 pr-3 font-sans font-semibold text-ochre">
                  Zhang special-family lead
                </td>
                <td className="py-2 px-3 text-ochre">
                  √6 · √(b log<Sub>2</Sub> b)
                </td>
                <td className="py-2 px-3 text-right text-ochre">{fmtExp(specVal)}</td>
                <td className="py-2 pl-3 font-sans text-ink-body">
                  Restricted families in preprint notes (char 2/3, subfields, smooth CM)
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <p className="text-xs leading-relaxed text-ink-body">{activeStop.context}</p>

        {/* Quiet archival footer note linking to pairing curves & Shor without leaking unrelated metrics */}
        <div className="border-t border-ink/12 pt-3.5 text-xs text-ink-muted">
          <p className="max-w-[68ch] leading-relaxed">
            <span className="font-editorial italic text-ink">Other attack models:</span> on a future
            fault-tolerant quantum computer, Shor’s algorithm scales as{" "}
            <code className="font-mono text-[11px] text-ink">
              O(b<Sup>3</Sup>)
            </code>{" "}
            logical gates (<Pow2 exp={Math.round(shorVal)} approx suffix="logical gates" /> at{" "}
            <code className="font-mono text-[11px] text-ink">b = {b.toLocaleString("en-US")}</code>
            , before error correction). For pairing-friendly curves whose bilinear map lands in a
            small extension field (small embedding degree), see{" "}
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
