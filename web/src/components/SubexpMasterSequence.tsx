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
  formatToyPoint,
  LIVE_8CHILD_GRAM,
  TOY_SECRET_D,
} from "@/lib/subexpTrace";

interface MasterSequenceProps {
  secretD?: number;
  onSecretDChange?: (d: number) => void;
}

const STAGES: readonly {
  kind: SubexpStageKind;
  numeral: string;
  label: string;
  summary: string;
}[] = [
  {
    kind: "halve",
    numeral: "I",
    label: "I. Halve",
    summary: "Weigh half-intervals of the 3D base-4 digit cube via the elliptic-net spike Ω.",
  },
  {
    kind: "pinch",
    numeral: "II",
    label: "II. Pinch",
    summary: "Pinch the 3D elliptic torus into a crossed node so adding turns into mod-17 gear turns, then lift back in k[[S]].",
  },
  {
    kind: "arrows",
    numeral: "III",
    label: "III. Arrows",
    summary: "Unwind the 3D Gaussian phase corkscrew into a tip-to-tail watchspring; at h = 7 all 9 needles lock flat.",
  },
  {
    kind: "collapse",
    numeral: "IV",
    label: "IV. Collapse",
    summary: "Weld 8 parity pieces into one rigid Gram astrolabe, halve one 3D bell shaft (011), and turn all 7 siblings into place.",
  },
];

// Full-sequence duration (~24 seconds across all 4 stages: 6s per stage)
const TOTAL_DURATION_MS = 24000;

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
}: MasterSequenceProps) {
  // Mount at Stage I mid-balance resting frame so the canvas looks alive immediately,
  // while first-click Play cleanly rewinds to 0.00 to play the entire 4-stage film!
  const [globalProgress, setGlobalProgress] = useState<number>(0.15);
  const [atRestingThumb, setAtRestingThumb] = useState<boolean>(true);
  const [playing, setPlaying] = useState<boolean>(false);
  const [themeRev, setThemeRev] = useState<number>(0);
  const [canvasW, setCanvasW] = useState<number>(860);
  const [orbit, setOrbit] = useState<{ yaw: number; pitch: number }>({ yaw: 0, pitch: 0 });
  const [pinnedH, setPinnedH] = useState<number | null>(null);
  const [astrolabeOffset, setAstrolabeOffset] = useState<number>(0);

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
      setGlobalProgress(1);
      setAtRestingThumb(false);
      setPlaying(false);
      return;
    }

    startTimeRef.current = performance.now();
    startProgRef.current = Math.max(0, globalProgress >= 0.995 ? 0 : globalProgress);
    let rafId = 0;

    const tick = (now: number) => {
      const elapsed = Math.max(0, now - startTimeRef.current);
      const p = Math.max(0, startProgRef.current + elapsed / TOTAL_DURATION_MS);
      if (p >= 1) {
        setGlobalProgress(1);
        setPlaying(false);
        return;
      }
      setGlobalProgress(p);
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [playing]);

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
  ]);

  const handlePlay = () => {
    if (playing) {
      setPlaying(false);
      return;
    }
    setPinnedH(null);
    if (atRestingThumb || globalProgress >= 0.99) {
      setGlobalProgress(0);
      setAtRestingThumb(false);
    }
    setPlaying(true);
  };

  const handleStep = () => {
    setPlaying(false);
    setAtRestingThumb(false);
    setPinnedH(null);
    const next = MASTER_STEP_STOPS.find((s) => s > globalProgress + 0.012);
    setGlobalProgress(next ?? MASTER_STEP_STOPS[0]);
  };

  const handleReset = () => {
    setPlaying(false);
    setAtRestingThumb(false);
    setPinnedH(null);
    setOrbit({ yaw: 0, pitch: 0 });
    setAstrolabeOffset(0);
    setGlobalProgress(0);
  };

  const jumpToStage = (idx: number) => {
    setPlaying(false);
    setAtRestingThumb(false);
    setPinnedH(null);
    setGlobalProgress(idx * 0.25 + 0.03);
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
          setAtRestingThumb(false);
          setPinnedH(pin.h);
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
      }
    }

    dragRef.current = { active: true, mode, lastX: e.clientX, lastY: e.clientY, moved: false };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!dragRef.current.active) return;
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
      return `Stage I/IV · secret d = ${secretD} · base-4 digits (${trace.digits.join(", ")}) · [${secretD}]G = ${formatToyPoint(trace.targetPoint)}`;
    }
    if (activeStage.kind === "pinch") {
      const st = stagePinchStateAt(localProgress);
      return st.returnT > 0.1
        ? `Stage II/IV · k[[S]] lift S = ${st.returnT.toFixed(2)} -> evaluating cleared polynomial at S = 1`
        : `Stage II/IV · torus pinch S = ${st.sCurve.toFixed(2)} · 8×8 ≡ 13, 8×13 ≡ 2 (mod 17)`;
    }
    if (activeStage.kind === "arrows") {
      const hNow = pinnedH ?? stageArrowsFrequencyAt(localProgress);
      return `Stage III/IV · harmonic h = ${Math.abs(hNow - Math.round(hNow)) < 0.05 ? Math.round(hNow) : hNow.toFixed(2)} · helper prime ℓ = 29 (28 angle steps)`;
    }
    return `Stage IV/IV · pivot child ${LIVE_8CHILD_GRAM.dominantBits} (1.096 ∠ +92.2°) · Gram check err ${LIVE_8CHILD_GRAM.parentErr.toExponential(1)}`;
  })();

  return (
    <section id="sequence" className="space-y-3.5 pt-6 border-t border-t-ink/24 scroll-mt-20">
      {/* Header row & full-sequence controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-0.5">
          <div className="flex flex-wrap items-baseline gap-x-2.5">
            <h2 className="font-editorial italic text-base font-medium text-ink">
              Full four-stage sequence
            </h2>
            <span className="font-mono text-xs text-ink-secondary">
              E/𝔽_17 (order N = 19, secret d = {secretD})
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
                <span>Play all 4 stages</span>
              </>
            )}
          </Button>
          <Button variant="outline" size="sm" onClick={handleStep}>
            <StepForward className="h-3.5 w-3.5" />
            <span>Step</span>
          </Button>
          <Button variant="outline" size="sm" onClick={handleReset} aria-label="Reset full sequence">
            <RotateCcw className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>

      {/* Single-row hairline underline stage switcher (strict ecdlp.live tablist invariant) */}
      <div
        role="tablist"
        aria-label="Algorithm stages"
        className="flex flex-nowrap items-center gap-5 overflow-x-auto border-b border-ink/12 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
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
                "relative pb-2 text-xs font-mono whitespace-nowrap shrink-0 transition-colors cursor-pointer",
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

      {/* Panoramic 3D/2D engraved theatre canvas */}
      <div ref={wrapRef} className="overflow-hidden border-y border-ink/18 bg-paper-lift">
        <canvas
          ref={canvasRef}
          style={{ height: `${cssH}px` }}
          className="block w-full cursor-grab active:cursor-grabbing touch-pan-y"
          aria-label="Interactive four-stage sequence animating Zhang's Dec 2026 subexponential elliptic curve algorithm on a 19-point curve"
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

      {/* Unified timeline scrubber with 4-stage visual progress */}
      <div className="flex items-center gap-3.5 pt-0.5">
        <label
          htmlFor="subexp-master-timeline"
          className="font-mono text-xs text-ink-subtle tabular shrink-0"
        >
          Stage <span className="text-oxblood font-medium">{activeStage.numeral}/IV</span>
        </label>
        <input
          id="subexp-master-timeline"
          type="range"
          min={0}
          max={100}
          value={Math.round(globalProgress * 100)}
          onChange={(e) => {
            setPlaying(false);
            setAtRestingThumb(false);
            setPinnedH(null);
            setGlobalProgress(Number(e.target.value) / 100);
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
