import { useEffect, useRef, useState } from "react";
import { Play, RotateCcw, Square, StepForward } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/format";
import { getCanvasThemePalette, subscribeThemeChange } from "@/lib/solarTheme";
import {
  renderSubexpStage,
  stageArrowsFrequencyAt,
  stagePinchStateAt,
  type StageRenderResult,
  type SubexpStageKind,
} from "@/lib/subexpStageRenderer";
import {
  buildBinarySearchTraceForSecret,
  computeContinuousNodalPhasor,
  formatToyPoint,
  LIVE_8CHILD_GRAM,
  TOY_N,
  TOY_SECRET_D,
} from "@/lib/subexpTrace";

interface MasterSequenceProps {
  secretD?: number;
  onSecretDChange?: (d: number) => void;
  pinnedH?: number | null;
  onPinnedHChange?: (h: number | null) => void;
  onMasterRunOrReset?: () => void;
}

const STAGES: readonly {
  kind: SubexpStageKind;
  numeral: string;
  label: string;
  stopLabel: string;
  summary: string;
}[] = [
  {
    kind: "halve",
    numeral: "I",
    label: "I. Halve",
    stopLabel: "Test interval",
    summary:
      "Binary search over the 19 admissible base-4 digit cells using precomputed toy Ω answers; Stages II–IV illustrate how Zhang evaluates such sums without scanning every key.",
  },
  {
    kind: "pinch",
    numeral: "II",
    label: "II. Pinch",
    stopLabel: "Pinch to node",
    summary:
      "Separate topological, real, and mod-17 views showing how pinching turns point addition into nonsingular multiplication, with a toy f(S) = 2 + 3S + S^2 lift back to S = 1.",
  },
  {
    kind: "arrows",
    numeral: "III",
    label: "III. Arrows",
    stopLabel: "Align phases",
    summary:
      "Illustrative 1D Gaussian slice (x1 = 3, x2 = 0) modulo helper prime ℓ = 29: quadratic phases cancel at h = 1 and align on this slice at h = 7.",
  },
  {
    kind: "collapse",
    numeral: "IV",
    label: "IV. Collapse",
    stopLabel: "Recover column",
    summary:
      "Gram-column identity on 8 precomputed parity pieces (s = 3, h = 1): one measured pivot (011) fixes the shared rotation and scale for all 7 siblings.",
  },
];

// Calm walkthrough pacing (~30 seconds across all 4 conceptual parts: 7.5s per part)
const TOTAL_DURATION_MS = 30000;

// Semantic narrative beats across the 0..1 global timeline (4 beats per stage)
const MASTER_STEP_STOPS = [
  0.04, 0.08, 0.16, 0.24, // Stage I: scramble -> scan -> balance -> found
  0.29, 0.38, 0.43, 0.49, // Stage II: smooth -> pinch -> clock -> k[[S]] lift
  0.53, 0.59, 0.65, 0.72, // Stage III: h=1 -> h=2 -> h=5 -> h=7 flat beam
  0.8, 0.86, 0.92, 0.99, // Stage IV: root-choke -> rigid star -> plumb-line -> tip-to-tail close
] as const;

/**
 * Panoramic top-of-page theatre running all 4 stages of Zhang's Dec 2026 algorithm
 * continuously in sequence on E/F_17 (order N = 19), with 3D pointer orbit, clickable
 * secret key & spectrum pins, and direct act switching.
 */
export function SubexpMasterSequence({
  secretD = TOY_SECRET_D,
  onSecretDChange,
  pinnedH: controlledPinnedH,
  onPinnedHChange,
  onMasterRunOrReset,
}: MasterSequenceProps) {
  const [globalProgress, setGlobalProgress] = useState<number>(0);
  const [playing, setPlaying] = useState<boolean>(false);
  const [themeRev, setThemeRev] = useState<number>(0);
  const [canvasW, setCanvasW] = useState<number>(860);
  const [orbit, setOrbit] = useState<{ yaw: number; pitch: number }>({ yaw: 0, pitch: 0 });
  const [localPinnedH, setLocalPinnedH] = useState<number | null>(null);
  const [astrolabeOffset, setAstrolabeOffset] = useState<number>(0);
  const [unlockGramTest, setUnlockGramTest] = useState<boolean>(false);

  const pinnedH = controlledPinnedH !== undefined ? controlledPinnedH : localPinnedH;
  const setPinnedH = (h: number | null) => {
    setLocalPinnedH(h);
    onPinnedHChange?.(h);
  };

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const hitRef = useRef<StageRenderResult>({});
  const dragRef = useRef<{
    active: boolean;
    mode: "orbit" | "astrolabe";
    lastX: number;
    lastY: number;
    moved: boolean;
  }>({ active: false, mode: "orbit", lastX: 0, lastY: 0, moved: false });
  const startTimeRef = useRef<number>(0);
  const startProgRef = useRef<number>(0);
  const globalProgRef = useRef<number>(0);

  useEffect(() => {
    globalProgRef.current = globalProgress;
  }, [globalProgress]);

  useEffect(() => subscribeThemeChange(() => setThemeRev((n) => n + 1)), []);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect.width;
      if (w && w > 120) setCanvasW(Math.round(w));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Derive active stage (0..3) and local 0..1 progress cleanly
  const clampedGlobal = Math.max(0, Math.min(1, globalProgress));
  const stageIdx = Math.max(0, Math.min(3, Math.floor(clampedGlobal * 4)));
  const localProgress =
    clampedGlobal >= 0.999 ? 1 : Math.max(0, Math.min(1, clampedGlobal * 4 - stageIdx));
  const activeStage = STAGES[stageIdx];

  useEffect(() => {
    if (!playing) return;
    const reduced =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (reduced) {
      globalProgRef.current = 1;
      setGlobalProgress(1);
      setPlaying(false);
      onMasterRunOrReset?.();
      return;
    }

    startTimeRef.current = performance.now();
    const cur = globalProgRef.current;
    startProgRef.current = Math.max(0, cur >= 0.99 ? 0 : cur);
    let rafId = 0;

    const tick = (now: number) => {
      const elapsed = Math.max(0, now - startTimeRef.current);
      const p = Math.max(0, startProgRef.current + elapsed / TOTAL_DURATION_MS);
      if (p >= 1) {
        globalProgRef.current = 1;
        setGlobalProgress(1);
        setPlaying(false);
        onMasterRunOrReset?.();
        return;
      }
      globalProgRef.current = p;
      setGlobalProgress(p);
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [playing, onMasterRunOrReset]);

  const compact = canvasW < 460;
  const cssH = compact ? 440 : 384;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const pal = getCanvasThemePalette();
    const cssW = Math.max(280, canvasW);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    if (canvas.width !== Math.round(cssW * dpr) || canvas.height !== Math.round(cssH * dpr)) {
      canvas.width = Math.round(cssW * dpr);
      canvas.height = Math.round(cssH * dpr);
    }

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, cssW, cssH);
    ctx.fillStyle = pal.paperBg;
    ctx.fillRect(0, 0, cssW, cssH);

    hitRef.current = renderSubexpStage(ctx, {
      kind: activeStage.kind,
      progress: localProgress,
      cssW,
      cssH,
      pal,
      orbitYaw: orbit.yaw,
      orbitPitch: orbit.pitch,
      secretD,
      pinnedH: activeStage.kind === "arrows" ? pinnedH : null,
      astrolabeOffset,
      unlockGramTest: activeStage.kind === "collapse" ? unlockGramTest : false,
      panoramic: true,
    });
    ctx.restore();
  }, [
    activeStage.kind,
    localProgress,
    themeRev,
    canvasW,
    cssH,
    orbit.yaw,
    orbit.pitch,
    secretD,
    pinnedH,
    astrolabeOffset,
    unlockGramTest,
  ]);

  const handlePlay = () => {
    if (playing) {
      setPlaying(false);
      return;
    }
    setPinnedH(null);
    setUnlockGramTest(false);
    if (globalProgRef.current >= 0.98) {
      globalProgRef.current = 0;
      startProgRef.current = 0;
      setGlobalProgress(0);
    } else {
      startProgRef.current = globalProgRef.current;
    }
    onMasterRunOrReset?.();
    setPlaying(true);
  };

  const handleStep = () => {
    setPlaying(false);
    setPinnedH(null);
    const next = MASTER_STEP_STOPS.find((s) => s > globalProgRef.current + 0.012);
    const target = next ?? MASTER_STEP_STOPS[0];
    globalProgRef.current = target;
    setGlobalProgress(target);
  };

  const handleReset = () => {
    setPlaying(false);
    setPinnedH(null);
    setUnlockGramTest(false);
    setOrbit({ yaw: 0, pitch: 0 });
    setAstrolabeOffset(0);
    globalProgRef.current = 0;
    startProgRef.current = 0;
    setGlobalProgress(0);
    onMasterRunOrReset?.();
  };

  const jumpToStage = (idx: number) => {
    setPlaying(false);
    setPinnedH(null);
    const target = idx * 0.25;
    globalProgRef.current = target;
    setGlobalProgress(target);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    // Check direct Stage III spectrum pin click
    if (activeStage.kind === "arrows" && hitRef.current.spectrumPins) {
      for (const pin of hitRef.current.spectrumPins) {
        if (x >= pin.x && x <= pin.x + pin.w && y >= pin.y && y <= pin.y + pin.hPx) {
          setPlaying(false);
          setPinnedH(pin.h);
          dragRef.current = { active: true, mode: "orbit", lastX: e.clientX, lastY: e.clientY, moved: false };
          return;
        }
      }
    }

    // Check direct Stage I secret-key ruler click
    if (activeStage.kind === "halve" && hitRef.current.secretSlots && onSecretDChange) {
      for (const slot of hitRef.current.secretSlots) {
        if (x >= slot.x && x <= slot.x + slot.w && y >= slot.y && y <= slot.y + slot.h) {
          onSecretDChange(slot.d);
          return;
        }
      }
    }

    // Check whether dragging Stage IV rigid astrolabe dial vs. 3D orbit
    let mode: "orbit" | "astrolabe" = "orbit";
    if (activeStage.kind === "collapse" && hitRef.current.astrolabeDial) {
      const d = hitRef.current.astrolabeDial;
      if (Math.hypot(x - d.cx, y - d.cy) <= d.r + 22) {
        mode = "astrolabe";
        setUnlockGramTest(true);
      }
    }

    dragRef.current = { active: true, mode, lastX: e.clientX, lastY: e.clientY, moved: false };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!dragRef.current.active) return;
    if (activeStage.kind === "arrows" && hitRef.current.spectrumPins?.length) {
      const rect = e.currentTarget.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      const first = hitRef.current.spectrumPins[0];
      if (x >= first.x && x <= first.x + first.w) {
        for (const pin of hitRef.current.spectrumPins) {
          if (y >= pin.y && y <= pin.y + pin.hPx) {
            setPinnedH(pin.h);
            return;
          }
        }
      }
    }
    const dx = e.clientX - dragRef.current.lastX;
    const dy = e.clientY - dragRef.current.lastY;
    dragRef.current.lastX = e.clientX;
    dragRef.current.lastY = e.clientY;
    if (Math.abs(dx) > 1 || Math.abs(dy) > 1) dragRef.current.moved = true;

    if (dragRef.current.mode === "astrolabe") {
      setAstrolabeOffset((a) => a + dx * 0.015);
    } else {
      setOrbit((o) => ({
        yaw: o.yaw + dx * 0.01,
        pitch: Math.max(-1.1, Math.min(1.1, o.pitch + dy * 0.008)),
      }));
    }
  };

  const handlePointerUp = () => {
    dragRef.current.active = false;
  };

  // Live synced ledger readout
  const trace = buildBinarySearchTraceForSecret(secretD);
  const liveTelemetry = (() => {
    if (activeStage.kind === "halve") {
      return `Part I/IV · secret d = ${secretD} · base-4 digits (${trace.digits.join(", ")}) · [${secretD}]G = ${formatToyPoint(trace.targetPoint)} (${trace.steps.length} rounds)`;
    }
    if (activeStage.kind === "pinch") {
      const st = stagePinchStateAt(localProgress);
      return st.returnT > 0.1
        ? `Part II/IV · toy polynomial lift f(S) = 2 + 3S + S^2 -> f(1) = 6 (mod 17)`
        : `Part II/IV · torus model S = ${st.sCurve.toFixed(2)} · exact mod-17 turns: 8×8 ≡ 13, 8×13 ≡ 2`;
    }
    if (activeStage.kind === "arrows") {
      const hNow = pinnedH ?? stageArrowsFrequencyAt(localProgress);
      const ph = computeContinuousNodalPhasor(3, 0, hNow, 2.4);
      const sign = ph.totalIm >= 0 ? "+" : "-";
      return `Part III/IV · h = ${Math.abs(hNow - Math.round(hNow)) < 0.05 ? Math.round(hNow) : hNow.toFixed(2)} · S = ${ph.totalRe.toFixed(2)} ${sign} ${Math.abs(ph.totalIm).toFixed(2)}i (|S| = ${ph.totalMag.toFixed(2)}, ℓ = 29)`;
    }
    const pSign = LIVE_8CHILD_GRAM.parentIm >= 0 ? "+" : "-";
    return `Part IV/IV · pivot ${LIVE_8CHILD_GRAM.dominantBits} (1.096 ∠ +92.2°) · parent S = ${LIVE_8CHILD_GRAM.parentRe.toFixed(2)} ${pSign} ${Math.abs(LIVE_8CHILD_GRAM.parentIm).toFixed(2)}i · identity residual ${LIVE_8CHILD_GRAM.parentErr.toExponential(1)}`;
  })();

  return (
    <section id="sequence" className="space-y-3.5 pt-6 border-t border-t-ink/24 scroll-mt-20">
      {/* Header row & full-sequence controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-0.5">
          <div className="flex flex-wrap items-baseline gap-x-2.5">
            <h2 className="font-editorial italic text-base font-medium text-ink">
              Four-part conceptual walkthrough
            </h2>
            <span className="font-sans text-xs text-ink-secondary">
              Toy examples on E/𝔽_17 (order N = 19, secret d ={" "}
              <span className="font-mono tabular text-ink">{secretD}</span>)
            </span>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <Button variant={playing ? "danger" : "primary"} size="sm" onClick={handlePlay}>
            {playing ? (
              <>
                <Square className="h-3 w-3" />
                <span>Pause</span>
              </>
            ) : (
              <>
                <Play className="h-3 w-3 fill-current" />
                <span>Play all 4 parts</span>
              </>
            )}
          </Button>
          <Button variant="outline" size="sm" onClick={handleStep}>
            <StepForward className="h-3.5 w-3.5" />
            <span>Step</span>
          </Button>
          <Button variant="outline" size="sm" onClick={handleReset} aria-label="Reset walkthrough">
            <RotateCcw className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>

      {/* Single-row hairline underline stage switcher + keyboard-accessible parameter controls */}
      <div className="flex flex-wrap items-center justify-between gap-y-2 gap-x-4 border-b border-ink/12">
        <div
          role="tablist"
          aria-label="Walkthrough parts"
          className="flex flex-nowrap items-center gap-5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {STAGES.map((st, idx) => {
            const active = idx === stageIdx;
            return (
              <button
                key={st.kind}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => jumpToStage(idx)}
                className={cn(
                  "relative pb-2 text-xs font-sans whitespace-nowrap shrink-0 transition-colors cursor-pointer",
                  active
                    ? "text-ink font-medium border-b-2 border-oxblood -mb-px"
                    : "text-ink-secondary hover:text-ink"
                )}
              >
                {st.label}
              </button>
            );
          })}
        </div>

        {/* Keyboard-operable inline parameter control for the active part */}
        {activeStage.kind === "halve" && onSecretDChange && (
          <div className="flex items-center gap-2 pb-1.5 font-sans text-xs text-ink-secondary">
            <span>Secret d:</span>
            <button
              type="button"
              onClick={() => onSecretDChange((secretD + TOY_N - 1) % TOY_N)}
              aria-label="Decrease secret key d"
              className="px-1.5 py-0.5 border border-ink/18 hover:border-ink/35 font-mono text-[11px] text-ink cursor-pointer"
            >
              −
            </button>
            <span className="font-mono text-xs text-ink font-semibold tabular w-5 text-center">
              {secretD}
            </span>
            <button
              type="button"
              onClick={() => onSecretDChange((secretD + 1) % TOY_N)}
              aria-label="Increase secret key d"
              className="px-1.5 py-0.5 border border-ink/18 hover:border-ink/35 font-mono text-[11px] text-ink cursor-pointer"
            >
              +
            </button>
          </div>
        )}
        {activeStage.kind === "arrows" && (
          <div className="flex items-center gap-1.5 pb-1.5 font-sans text-xs text-ink-secondary">
            <span>h:</span>
            {[1, 2, 3, 4, 5, 6, 7].map((hv) => {
              const activeH = Math.round(pinnedH ?? stageArrowsFrequencyAt(localProgress)) === hv;
              return (
                <button
                  key={hv}
                  type="button"
                  onClick={() => {
                    setPlaying(false);
                    setPinnedH(hv);
                  }}
                  aria-label={`Select harmonic h = ${hv}`}
                  className={cn(
                    "px-1.5 py-0.5 border font-mono text-[11px] cursor-pointer tabular",
                    activeH
                      ? "border-oxblood text-oxblood font-semibold"
                      : "border-ink/12 text-ink-secondary hover:text-ink"
                  )}
                >
                  {hv}
                </button>
              );
            })}
          </div>
        )}
        {activeStage.kind === "collapse" && (
          <div className="flex items-center gap-2 pb-1.5 font-sans text-xs">
            <button
              type="button"
              onClick={() => {
                setPlaying(false);
                setUnlockGramTest((u) => !u);
              }}
              className="text-oxblood hover:underline cursor-pointer"
            >
              {unlockGramTest ? "Lock with pivot 011 →" : "Unlock Gram ring to drag"}
            </button>
          </div>
        )}
      </div>

      {/* Panoramic 3D/2D engraved theatre canvas */}
      <div ref={wrapRef} className="overflow-hidden border-y border-ink/18 bg-paper-lift">
        <canvas
          ref={canvasRef}
          style={{ height: `${cssH}px` }}
          className="block w-full cursor-grab active:cursor-grabbing touch-pan-y"
          aria-label="Interactive four-part conceptual walkthrough illustrating key pieces of Zhang's Dec 2026 elliptic curve discrete log method on toy examples"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onDoubleClick={() => {
            setOrbit({ yaw: 0, pitch: 0 });
            setAstrolabeOffset(0);
          }}
        />
      </div>

      {/* Unified timeline scrubber with named mathematical stop label */}
      <div className="flex items-center gap-3.5 pt-0.5">
        <label
          htmlFor="subexp-master-timeline"
          className="font-sans text-xs text-ink-subtle shrink-0"
        >
          <span className="font-mono text-oxblood font-medium">{activeStage.numeral}/IV</span>{" "}
          <span className="hidden sm:inline">· {activeStage.stopLabel}</span>
        </label>
        <input
          id="subexp-master-timeline"
          type="range"
          min={0}
          max={100}
          value={Math.round(globalProgress * 100)}
          onChange={(e) => {
            setPlaying(false);
            setPinnedH(null);
            setUnlockGramTest(false);
            const next = Number(e.target.value) / 100;
            globalProgRef.current = next;
            setGlobalProgress(next);
          }}
          className="archival-range flex-1"
        />
        <span className="font-mono text-[11px] text-ink-subtle tabular shrink-0">
          {Math.round(globalProgress * 100)}%
        </span>
      </div>

      {/* Synced archival ledger caption */}
      <div className="border-l-2 border-oxblood/45 pl-3.5 py-0.5 font-mono text-[11px] space-y-0.5 tabular">
        <div className="text-ink">{liveTelemetry}</div>
        <div className="text-ink-subtle font-sans text-xs">{activeStage.summary}</div>
      </div>
    </section>
  );
}
