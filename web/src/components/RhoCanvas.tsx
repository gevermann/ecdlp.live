import { useEffect, useRef, useState, type ReactNode } from "react";
import { RotateCcw } from "lucide-react";
import { MovWalkthroughPlate } from "@/components/MovWalkthroughPlate";
import { cn, formatCompactOps, formatDurationMs } from "@/lib/format";
import { getCanvasThemePalette, subscribeThemeChange } from "@/lib/solarTheme";
import type {
  MovTransferTelemetry,
  RhoWorkerOutbound,
  SolverMode,
} from "@/workers/rho.worker";

export type BrowserSolvableCurveId = "ecdlp-36" | "ecdlp-52" | "ss-36" | "ss-52";

export interface RhoSolvedPayload {
  scalarHex: string;
  signatureHex: string;
  ops: number;
  elapsedMs: number;
  opsPerSec: number;
  mode: SolverMode;
  transferInfo?: MovTransferTelemetry | null;
}

export interface RhoCanvasProps {
  curveId: BrowserSolvableCurveId;
  round: number;
  randomnessHex: string;
  publicKeyHex?: string;
  handle: string;
  buttonLabel?: string;
  compact?: boolean;
  leadingControl?: ReactNode;
  onSolved: (result: RhoSolvedPayload) => void;
}

const FAST_SOLVE_REPLAY_THRESHOLD_MS = 550;
const REPLAY_DURATION_MS = 920;

function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function RhoCanvas({
  curveId,
  round,
  randomnessHex,
  publicKeyHex,
  handle,
  buttonLabel,
  compact = false,
  leadingControl,
  onSolved,
}: RhoCanvasProps) {
  const supportsMov = curveId === "ss-36" || curveId === "ss-52";
  const [mode, setMode] = useState<SolverMode>(supportsMov ? "mov" : "rho");

  const defaultLabel =
    mode === "mov"
      ? curveId === "ss-36"
        ? "Run pairing MOV"
        : "Run pairing MOV (~8s)"
      : curveId === "ecdlp-36" || curveId === "ss-36"
        ? "Run Pollard's rho"
        : "Run Pollard's rho (~8s)";
  const resolvedLabel = buttonLabel ?? defaultLabel;

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const workerRef = useRef<Worker | null>(null);
  const replayRafRef = useRef<number | null>(null);
  const trailRef = useRef<[number, number, number][]>([]);
  const collisionRef = useRef<[number, number] | null>(null);
  const lastSolvedRef = useRef<RhoSolvedPayload | null>(null);

  const [running, setRunning] = useState(false);
  const [replaying, setReplaying] = useState(false);
  const [wasSlowReplayed, setWasSlowReplayed] = useState(false);
  const [ops, setOps] = useState(0);
  const [dpCount, setDpCount] = useState(0);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [opsPerSec, setOpsPerSec] = useState(0);
  const [transferInfo, setTransferInfo] = useState<MovTransferTelemetry | null>(null);
  const [movSamples, setMovSamples] = useState<[number, number, number][]>([]);
  const [movCollision, setMovCollision] = useState<[number, number] | null>(null);
  const [solvedScalar, setSolvedScalar] = useState<string | null>(null);
  const [inspectMov, setInspectMov] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const showCanvas = running || replaying || ops > 0 || solvedScalar !== null;

  function cancelReplay() {
    if (replayRafRef.current !== null) {
      window.cancelAnimationFrame(replayRafRef.current);
      replayRafRef.current = null;
    }
    setReplaying(false);
  }

  useEffect(() => {
    setMode(supportsMov ? "mov" : "rho");
  }, [curveId, supportsMov]);

  useEffect(() => {
    stopSolver();
    setOps(0);
    setDpCount(0);
    setElapsedMs(0);
    setOpsPerSec(0);
    setWasSlowReplayed(false);
    setTransferInfo(null);
    setMovSamples([]);
    setMovCollision(null);
    setSolvedScalar(null);
    setInspectMov(false);
    setError(null);
    trailRef.current = [];
    collisionRef.current = null;
    lastSolvedRef.current = null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [curveId, round, randomnessHex]);

  useEffect(() => {
    if (showCanvas && !replaying) {
      drawCanvas(trailRef.current, collisionRef.current, 1);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showCanvas, mode]);

  useEffect(() => {
    if (!showCanvas) return;
    return subscribeThemeChange(() => {
      if (!replaying) {
        drawCanvas(trailRef.current, collisionRef.current, 1);
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showCanvas, mode, replaying]);

  useEffect(() => {
    return () => {
      if (replayRafRef.current !== null) {
        window.cancelAnimationFrame(replayRafRef.current);
      }
      workerRef.current?.terminate();
      workerRef.current = null;
    };
  }, []);

  function switchMode(nextMode: SolverMode) {
    if (nextMode === mode) return;
    stopSolver();
    setMode(nextMode);
    setOps(0);
    setDpCount(0);
    setElapsedMs(0);
    setOpsPerSec(0);
    setWasSlowReplayed(false);
    setTransferInfo(null);
    setMovSamples([]);
    setMovCollision(null);
    setSolvedScalar(null);
    setInspectMov(false);
    setError(null);
    trailRef.current = [];
    collisionRef.current = null;
    lastSolvedRef.current = null;
  }

  function drawCanvas(
    points: [number, number, number][],
    collision: [number, number] | null,
    rippleProgress = 1
  ) {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(240, Math.floor(rect.width));
    const h = Math.max(150, Math.floor(rect.height));
    if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
    }

    ctx.save();
    ctx.scale(dpr, dpr);
    const pal = getCanvasThemePalette();

    ctx.fillStyle = pal.paperBg;
    ctx.fillRect(0, 0, w, h);

    // Subtle botanical drafting hairline grid
    ctx.strokeStyle = pal.gridHairline;
    ctx.lineWidth = 1;
    const cols = 8;
    const rows = 4;
    for (let i = 1; i < cols; i++) {
      const x = Math.round((w / cols) * i) + 0.5;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
    }
    for (let j = 1; j < rows; j++) {
      const y = Math.round((h / rows) * j) + 0.5;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }

    if (points.length === 0 && !collision) {
      ctx.fillStyle = pal.inkFaint;
      ctx.font = 'italic 12px "Newsreader", Georgia, serif';
      ctx.fillText(
        mode === "mov"
          ? "Evaluating Tate pairing and launching 64 field trails in WebAssembly…"
          : "Launching 128 parallel Pollard's rho trails in WebAssembly…",
        12,
        h - 14
      );
      ctx.restore();
      return;
    }

    const pad = 12;
    const plotW = w - pad * 2;
    const plotH = h - pad * 2;

    // Fine ink dots for the pseudorandom walk, ochre ink for distinguished points
    const len = points.length;
    for (let i = 0; i < len; i++) {
      const [xn, yn, isDp] = points[i];
      const px = pad + xn * plotW;
      const py = pad + (1 - yn) * plotH;
      const ageAlpha = 0.16 + 0.74 * (i / Math.max(1, len));
      if (isDp > 0.5) {
        ctx.fillStyle = `rgba(${pal.ochreRgb}, ${Math.min(0.95, ageAlpha + 0.15)})`;
        ctx.beginPath();
        ctx.arc(px, py, 2.35, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = `rgba(${pal.walkRgb}, ${ageAlpha * 0.36})`;
        ctx.fillRect(px - 1, py - 1, 2, 2);
      }
    }

    // Oxblood ink collision crosshair + soft expanding lock-on ripple
    if (collision) {
      const cx = pad + collision[0] * plotW;
      const cy = pad + (1 - collision[1]) * plotH;
      const rp = Math.max(0, Math.min(1, rippleProgress));

      if (rp < 1) {
        ctx.strokeStyle = pal.oxblood;
        ctx.globalAlpha = (1 - rp) * 0.55;
        ctx.lineWidth = 1.25;
        ctx.beginPath();
        ctx.arc(cx, cy, 8 + rp * 24, 0, Math.PI * 2);
        ctx.stroke();
        ctx.globalAlpha = 1;
      }

      ctx.strokeStyle = pal.oxbloodCrosshair;
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(cx, 0);
      ctx.lineTo(cx, h);
      ctx.moveTo(0, cy);
      ctx.lineTo(w, cy);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.strokeStyle = pal.oxblood;
      ctx.lineWidth = 1.75;
      ctx.beginPath();
      ctx.arc(cx, cy, 8.5, 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = pal.oxblood;
      ctx.beginPath();
      ctx.arc(cx, cy, 2.8, 0, Math.PI * 2);
      ctx.fill();

      ctx.font = 'italic 12px "Newsreader", Georgia, serif';
      const label = "Collision found";
      const labelW = Math.ceil(ctx.measureText(label).width) + 14;
      const labelH = 18;
      const textX =
        cx + 14 + labelW < w - 8 ? cx + 14 : Math.max(8, cx - labelW - 14);
      const textY = cy - 12 > 22 ? cy - 12 : Math.min(h - 10, cy + 22);
      ctx.fillStyle = pal.labelBg;
      ctx.fillRect(textX - 6, textY - 13, labelW, labelH);
      ctx.fillStyle = pal.oxblood;
      ctx.fillText(label, textX, textY);
    }

    ctx.restore();
  }

  function runVisualReplay(
    fullTrail: [number, number, number][],
    collision: [number, number],
    finalPayload: RhoSolvedPayload,
    finalDpCount: number,
    activeMode: SolverMode,
    notifyParentOnFinish: boolean
  ) {
    cancelReplay();
    setReplaying(true);
    setWasSlowReplayed(true);
    const startTime = performance.now();

    const frame = (now: number) => {
      const elapsed = now - startTime;
      const rawT = Math.min(1, elapsed / REPLAY_DURATION_MS);
      // Smooth ease-out progression so walk unfolds organically then snaps onto collision
      const walkT = Math.min(1, rawT / 0.82);
      const easedWalkT = 1 - Math.pow(1 - walkT, 2);
      const visibleCount = Math.max(1, Math.round(fullTrail.length * easedWalkT));
      const slice = fullTrail.slice(0, visibleCount);

      setOps(Math.round(finalPayload.ops * easedWalkT));
      setDpCount(Math.round(finalDpCount * easedWalkT));

      const showHit = rawT >= 0.82;
      const rippleT = showHit ? (rawT - 0.82) / 0.18 : 0;

      if (activeMode === "mov") {
        setMovSamples(slice);
        setMovCollision(showHit ? collision : null);
      } else {
        drawCanvas(slice, showHit ? collision : null, rippleT);
      }

      if (rawT < 1) {
        replayRafRef.current = window.requestAnimationFrame(frame);
        return;
      }

      replayRafRef.current = null;
      setOps(finalPayload.ops);
      setDpCount(finalDpCount);
      setElapsedMs(finalPayload.elapsedMs);
      setOpsPerSec(finalPayload.opsPerSec);
      setReplaying(false);
      setSolvedScalar(finalPayload.scalarHex);
      if (activeMode === "mov") {
        setMovSamples(fullTrail);
        setMovCollision(collision);
      } else {
        drawCanvas(fullTrail, collision, 1);
      }
      if (notifyParentOnFinish) {
        onSolved(finalPayload);
      }
    };

    replayRafRef.current = window.requestAnimationFrame(frame);
  }

  function replayLastWalk() {
    const payload = lastSolvedRef.current;
    const collision = collisionRef.current;
    if (!payload || !collision || running || replaying) return;
    runVisualReplay(
      trailRef.current,
      collision,
      payload,
      dpCount,
      payload.mode,
      false
    );
  }

  function stopSolver() {
    cancelReplay();
    if (workerRef.current) {
      workerRef.current.postMessage({ type: "stop" });
      workerRef.current.terminate();
      workerRef.current = null;
    }
    setRunning(false);
  }

  function startSolver() {
    if (running || replaying) return;
    stopSolver();
    setError(null);
    setSolvedScalar(null);
    setWasSlowReplayed(false);
    setOps(0);
    setDpCount(0);
    setElapsedMs(0);
    setOpsPerSec(0);
    setTransferInfo(null);
    setMovSamples([]);
    setMovCollision(null);
    trailRef.current = [];
    collisionRef.current = null;
    lastSolvedRef.current = null;
    setRunning(true);
    window.requestAnimationFrame(() => drawCanvas([], null, 1));

    const activeMode = supportsMov ? mode : "rho";
    const worker = new Worker(new URL("../workers/rho.worker.ts", import.meta.url), {
      type: "module",
    });
    workerRef.current = worker;

    worker.onmessage = (e: MessageEvent<RhoWorkerOutbound>) => {
      const data = e.data;
      if (data.type === "error") {
        setError(data.error || "WASM solver error");
        stopSolver();
        return;
      }

      if (data.transferInfo) {
        setTransferInfo(data.transferInfo);
      }

      if (data.samples.length > 0) {
        const next = trailRef.current.concat(data.samples);
        trailRef.current = next.length > 900 ? next.slice(next.length - 900) : next;
      }

      if (data.type === "solved" && data.scalarHex && data.signatureHex) {
        const collision: [number, number] = data.collisionPoint ?? [0.5, 0.5];
        collisionRef.current = collision;
        const resolvedPayload: RhoSolvedPayload = {
          scalarHex: data.scalarHex,
          signatureHex: data.signatureHex,
          ops: data.ops,
          elapsedMs: data.elapsedMs,
          opsPerSec: data.opsPerSec,
          mode: data.mode ?? activeMode,
          transferInfo: data.transferInfo ?? null,
        };
        lastSolvedRef.current = resolvedPayload;
        setRunning(false);
        worker.terminate();
        workerRef.current = null;

        const shouldReplay =
          activeMode !== "mov" &&
          data.elapsedMs < FAST_SOLVE_REPLAY_THRESHOLD_MS &&
          trailRef.current.length > 10 &&
          !prefersReducedMotion();

        if (shouldReplay) {
          setElapsedMs(data.elapsedMs);
          setOpsPerSec(data.opsPerSec);
          runVisualReplay(
            trailRef.current,
            collision,
            resolvedPayload,
            data.dpCount,
            activeMode,
            true
          );
          return;
        }

        setOps(data.ops);
        setDpCount(data.dpCount);
        setElapsedMs(data.elapsedMs);
        setOpsPerSec(data.opsPerSec);
        if (activeMode === "mov") {
          setMovSamples(trailRef.current);
          setMovCollision(collision);
        } else {
          drawCanvas(trailRef.current, collision, 1);
        }
        setSolvedScalar(data.scalarHex);
        onSolved(resolvedPayload);
        return;
      }

      setOps(data.ops);
      setDpCount(data.dpCount);
      setElapsedMs(data.elapsedMs);
      setOpsPerSec(data.opsPerSec);

      if (activeMode === "mov") {
        setMovSamples(trailRef.current);
      } else {
        drawCanvas(trailRef.current, null, 1);
      }
    };

    worker.onerror = (err) => {
      setError(err.message || "Web Worker execution error");
      stopSolver();
    };

    const seed = (Date.now() ^ Math.floor(Math.random() * 0xffffffff)) >>> 0;
    worker.postMessage({
      type: "start",
      curveId,
      round,
      randomnessHex,
      handle: handle.trim() || `anon_${seed.toString(16).padStart(8, "0")}`,
      seed,
      mode: activeMode,
    });
  }

  const isBusy = running || replaying;

  return (
    <div className="space-y-3">
      {/* Supersingular MOV vs G1 Rho mode switcher */}
      {supportsMov && (
        <div
          role="tablist"
          aria-label="In-browser attack front"
          className="flex flex-wrap items-center gap-x-5 gap-y-1.5 border-b border-ink/12 pb-2 text-xs"
        >
          <button
            type="button"
            role="tab"
            data-testid="solver-mode-mov"
            aria-selected={mode === "mov"}
            onClick={() => switchMode("mov")}
            className={cn(
              "pb-1 -mb-[9px] border-b-2 transition-colors cursor-pointer",
              mode === "mov"
                ? "border-oxblood text-ink font-semibold"
                : "border-transparent text-ink-muted hover:text-ink"
            )}
          >
            Tate pairing MOV
          </button>
          <button
            type="button"
            role="tab"
            data-testid="solver-mode-rho"
            aria-selected={mode === "rho"}
            onClick={() => switchMode("rho")}
            className={cn(
              "pb-1 -mb-[9px] border-b-2 transition-colors cursor-pointer",
              mode === "rho"
                ? "border-oxblood text-ink font-semibold"
                : "border-transparent text-ink-muted hover:text-ink"
            )}
          >
            Pollard&apos;s rho
          </button>
        </div>
      )}

      {/* Calm archival instrument control bar: fixed button width & height across every state */}
      <div className="flex flex-wrap items-center gap-3">
        {leadingControl && <div>{leadingControl}</div>}

        <button
          type="button"
          data-testid="run-browser-solver"
          onClick={running ? stopSolver : replaying ? undefined : startSolver}
          disabled={replaying}
          className={cn(
            "inline-flex items-center justify-center gap-2 rounded-[2px] font-medium text-xs transition-colors cursor-pointer select-none whitespace-nowrap shrink-0",
            compact ? "h-8 min-w-[158px] px-3.5" : "h-9 min-w-[172px] px-4",
            isBusy
              ? "border border-oxblood/45 bg-paper-lift text-oxblood hover:border-crimson hover:text-crimson disabled:cursor-default"
              : "border border-oxblood-btn bg-oxblood-btn text-oxblood-btn-text hover:opacity-92"
          )}
        >
          {isBusy ? (
            <>
              <span
                aria-hidden="true"
                className="h-1.5 w-1.5 rounded-full bg-oxblood animate-pulse"
              />
              <span>{replaying ? "Tracing walk…" : "Stop walk"}</span>
            </>
          ) : (
            <span>{solvedScalar ? "Run again" : resolvedLabel}</span>
          )}
        </button>

        {supportsMov && mode === "mov" && !showCanvas && !inspectMov && (
          <button
            type="button"
            onClick={() => setInspectMov(true)}
            className="text-xs text-ink-muted hover:text-oxblood underline underline-offset-4 decoration-ink/25 hover:decoration-oxblood transition-colors cursor-pointer"
          >
            Inspect pairing
          </button>
        )}
      </div>

      {/* Interactive dual-plane Tate pairing MOV plate */}
      {supportsMov && mode === "mov" ? (
        (showCanvas || inspectMov) && (
          <MovWalkthroughPlate
            curveId={curveId as "ss-36" | "ss-52"}
            publicKeyHex={publicKeyHex}
            running={isBusy}
            ops={ops}
            dpCount={dpCount}
            elapsedMs={elapsedMs}
            opsPerSec={opsPerSec}
            samples={movSamples}
            collisionPoint={movCollision}
            transferInfo={transferInfo}
            solvedScalar={solvedScalar}
          />
        )
      ) : (
        <>
          {/* Open-paper drafting walk plane, framed only by top/bottom hairlines */}
          {showCanvas && (
            <div className="animate-reveal space-y-2 pt-1">
              <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-xs">
                <div className="text-ink-subtle tabular">
                  {ops > 0 ? (
                    <>
                      <span>{formatCompactOps(ops)} steps</span>
                      <span className="mx-1.5 text-ink/25">·</span>
                      <span>{opsPerSec > 0 ? `${formatCompactOps(opsPerSec)}/s` : "0/s"}</span>
                      <span className="mx-1.5 text-ink/25">·</span>
                      <span>{dpCount.toLocaleString("en-US")} landmarks</span>
                      {elapsedMs > 0 && (
                        <>
                          <span className="mx-1.5 text-ink/25">·</span>
                          <span className="text-ink font-medium">{formatDurationMs(elapsedMs)}</span>
                          {wasSlowReplayed && (
                            <span className="ml-1 font-editorial italic text-ink-muted">
                              (slow-motion replay)
                            </span>
                          )}
                        </>
                      )}
                    </>
                  ) : (
                    <span className="font-editorial italic text-ink-muted">
                      Initializing Rust/WASM trails…
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-3.5 text-[11px] text-ink-muted">
                  <span className="inline-flex items-center gap-1">
                    <span className="h-1.5 w-1.5 rounded-full bg-ink/55" />
                    walk
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="h-1.5 w-1.5 rounded-full bg-ochre" />
                    landmark
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="h-1.5 w-1.5 rounded-full bg-oxblood" />
                    collision
                  </span>
                  {solvedScalar && !isBusy && trailRef.current.length > 0 && (
                    <button
                      type="button"
                      onClick={replayLastWalk}
                      className="inline-flex items-center gap-1 text-oxblood hover:underline underline-offset-2 cursor-pointer"
                    >
                      <RotateCcw className="h-3 w-3" />
                      <span>Replay</span>
                    </button>
                  )}
                </div>
              </div>

              <div className="border-y border-ink/14">
                <canvas
                  ref={canvasRef}
                  role="img"
                  className={compact ? "block h-[156px] w-full" : "block h-[180px] w-full"}
                  aria-label="Live Pollard's rho distinguished-point random walk visualization"
                />
              </div>

              <p className="text-[11.5px] text-ink-muted">
                Normalized coordinates (x/p, y/p) sampled from 128 parallel Pollard&apos;s rho
                trails running locally in WebAssembly.
              </p>
            </div>
          )}
        </>
      )}

      {error && <p className="text-xs text-crimson">{error}</p>}
    </div>
  );
}
