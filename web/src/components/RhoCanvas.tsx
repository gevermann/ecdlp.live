import { useEffect, useRef, useState, type ReactNode } from "react";
import { CheckCircle2, Play, Square } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn, formatCompactOps, formatDurationMs } from "@/lib/format";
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
  handle: string;
  buttonLabel?: string;
  compact?: boolean;
  leadingControl?: ReactNode;
  onSolved: (result: RhoSolvedPayload) => void;
}

export function RhoCanvas({
  curveId,
  round,
  randomnessHex,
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
        ? "Transfer via Tate pairing & solve in G_T"
        : "Run MOV solver in G_T (~5–15s)"
      : curveId === "ecdlp-36" || curveId === "ss-36"
        ? "Run Pollard's rho"
        : "Run Pollard's rho (~5–15s)";
  const resolvedLabel = buttonLabel ?? defaultLabel;

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const workerRef = useRef<Worker | null>(null);
  const trailRef = useRef<[number, number, number][]>([]);
  const collisionRef = useRef<[number, number] | null>(null);

  const [running, setRunning] = useState(false);
  const [ops, setOps] = useState(0);
  const [dpCount, setDpCount] = useState(0);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [opsPerSec, setOpsPerSec] = useState(0);
  const [transferInfo, setTransferInfo] = useState<MovTransferTelemetry | null>(null);
  const [solvedScalar, setSolvedScalar] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const showCanvas = running || ops > 0 || solvedScalar !== null;

  useEffect(() => {
    setMode(supportsMov ? "mov" : "rho");
  }, [curveId, supportsMov]);

  useEffect(() => {
    stopSolver();
    setOps(0);
    setDpCount(0);
    setElapsedMs(0);
    setOpsPerSec(0);
    setTransferInfo(null);
    setSolvedScalar(null);
    setError(null);
    trailRef.current = [];
    collisionRef.current = null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [curveId, round, randomnessHex]);

  useEffect(() => {
    if (showCanvas) {
      drawCanvas(trailRef.current, collisionRef.current);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showCanvas, mode]);

  useEffect(() => {
    return () => {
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
    setTransferInfo(null);
    setSolvedScalar(null);
    setError(null);
    trailRef.current = [];
    collisionRef.current = null;
  }

  function drawCanvas(
    points: [number, number, number][],
    collision: [number, number] | null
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

    // Warm archival rag paper ground
    ctx.fillStyle = "#FAF7F1";
    ctx.fillRect(0, 0, w, h);

    // Subtle botanical / drafting hairline grid
    ctx.strokeStyle = "rgba(27, 20, 20, 0.065)";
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
      ctx.fillStyle = "#6D5D57";
      ctx.font = '11px "IBM Plex Mono", monospace';
      ctx.fillText(
        mode === "mov"
          ? "Evaluating Tate pairing e(Q, G1) -> F_(p^2)* and starting 64 GT trails in Rust/WASM"
          : "Waiting for walk · 128 parallel Pollard's rho trails in Rust/WASM",
        12,
        h - 12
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
      const ageAlpha = 0.16 + 0.72 * (i / Math.max(1, len));
      if (isDp > 0.5) {
        ctx.fillStyle = `rgba(138, 90, 25, ${Math.min(0.95, ageAlpha + 0.15)})`;
        ctx.beginPath();
        ctx.arc(px, py, 2.3, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = `rgba(27, 20, 20, ${ageAlpha * 0.34})`;
        ctx.fillRect(px - 1, py - 1, 2, 2);
      }
    }

    // Oxblood ink collision crosshair
    if (collision) {
      const cx = pad + collision[0] * plotW;
      const cy = pad + (1 - collision[1]) * plotH;

      ctx.strokeStyle = "rgba(109, 34, 34, 0.38)";
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(cx, 0);
      ctx.lineTo(cx, h);
      ctx.moveTo(0, cy);
      ctx.lineTo(w, cy);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.strokeStyle = "#6D2222";
      ctx.lineWidth = 1.75;
      ctx.beginPath();
      ctx.arc(cx, cy, 8.5, 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = "#6D2222";
      ctx.beginPath();
      ctx.arc(cx, cy, 2.8, 0, Math.PI * 2);
      ctx.fill();

      ctx.font = '500 10.5px "IBM Plex Mono", monospace';
      const label = "COLLISION FOUND";
      const labelW = 114;
      const labelH = 18;
      const textX =
        cx + 14 + labelW < w - 8 ? cx + 14 : Math.max(8, cx - labelW - 14);
      let textY = cy - 12 > 34 ? cy - 12 : Math.min(h - 10, cy + 24);
      if (textX + labelW > w - 165 && textY < 42) {
        textY = 44;
      }
      ctx.fillStyle = "rgba(250, 247, 241, 0.94)";
      ctx.fillRect(textX - 4, textY - 13, labelW + 4, labelH);
      ctx.strokeStyle = "rgba(109, 34, 34, 0.45)";
      ctx.lineWidth = 1;
      ctx.strokeRect(textX - 4, textY - 13, labelW + 4, labelH);
      ctx.fillStyle = "#6D2222";
      ctx.fillText(label, textX, textY);
    }

    ctx.restore();
  }

  function stopSolver() {
    if (workerRef.current) {
      workerRef.current.postMessage({ type: "stop" });
      workerRef.current.terminate();
      workerRef.current = null;
    }
    setRunning(false);
  }

  function startSolver() {
    if (running) return;
    stopSolver();
    setError(null);
    setSolvedScalar(null);
    setOps(0);
    setDpCount(0);
    setElapsedMs(0);
    setOpsPerSec(0);
    setTransferInfo(null);
    trailRef.current = [];
    collisionRef.current = null;
    drawCanvas([], null);
    setRunning(true);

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

      setOps(data.ops);
      setDpCount(data.dpCount);
      setElapsedMs(data.elapsedMs);
      setOpsPerSec(data.opsPerSec);

      if (data.samples.length > 0) {
        const next = trailRef.current.concat(data.samples);
        trailRef.current = next.length > 900 ? next.slice(next.length - 900) : next;
      }

      if (data.type === "solved" && data.scalarHex && data.signatureHex) {
        collisionRef.current = data.collisionPoint ?? [0.5, 0.5];
        drawCanvas(trailRef.current, collisionRef.current);
        setSolvedScalar(data.scalarHex);
        setRunning(false);
        worker.terminate();
        workerRef.current = null;
        onSolved({
          scalarHex: data.scalarHex,
          signatureHex: data.signatureHex,
          ops: data.ops,
          elapsedMs: data.elapsedMs,
          opsPerSec: data.opsPerSec,
          mode: data.mode ?? activeMode,
          transferInfo: data.transferInfo ?? null,
        });
        return;
      }

      drawCanvas(trailRef.current, null);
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

  return (
    <div className="space-y-3">
      {/* Supersingular MOV vs G1 Rho mode switcher */}
      {supportsMov && (
        <div
          role="tablist"
          aria-label="In-browser attack front"
          className="flex flex-wrap items-center gap-x-5 gap-y-1.5 border-b border-[#1B1414]/12 pb-2 text-xs"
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
                ? "border-[#6D2222] text-[#1B1414] font-semibold"
                : "border-transparent text-[#574A45] hover:text-[#1B1414]"
            )}
          >
            Front 2: MOV attack in G_T (Tate pairing → F_(p²)*)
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
                ? "border-[#6D2222] text-[#1B1414] font-semibold"
                : "border-transparent text-[#574A45] hover:text-[#1B1414]"
            )}
          >
            Front 1: G₁ Pollard&apos;s rho
          </button>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <div>{leadingControl}</div>

        {running ? (
          <Button variant="danger" size="sm" onClick={stopSolver}>
            <Square className="h-3 w-3" />
            <span>Stop</span>
          </Button>
        ) : (
          <Button
            variant="primary"
            size={compact ? "sm" : "md"}
            data-testid="run-browser-solver"
            onClick={startSolver}
          >
            <Play className="h-3.5 w-3.5 fill-current" />
            <span>{solvedScalar ? "Run again" : resolvedLabel}</span>
          </Button>
        )}
      </div>

      {/* Live Tate pairing transfer readout when running MOV mode */}
      {mode === "mov" && transferInfo && (
        <div
          data-testid="mov-transfer-readout"
          className="animate-reveal rounded-[3px] border border-[#1B1414]/14 bg-[#FAF7F1] px-3.5 py-2.5 space-y-1 font-mono text-[11px] text-[#4C3F3B] tabular"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 pb-1 border-b border-[#1B1414]/10 font-sans text-xs">
            <span className="font-medium text-[#1B1414]">
              Tate pairing transfer into G_T = μ_r ⊂ F_(p²)*
            </span>
            <span className="inline-flex items-center gap-1 font-mono text-[11px] text-[#27543E]">
              <CheckCircle2 className="h-3 w-3" />
              {transferInfo.bilinearityOk ? "μ_r order verified" : "transferred"} ·{" "}
              {transferInfo.transferMs}ms
            </span>
          </div>
          <div className="truncate">
            <span className="text-[#574A45]">g = e(G₁, G₁) = </span>
            <span className="text-[#1B1414]">
              0x{transferInfo.gReHex} + 0x{transferInfo.gImHex}·i
            </span>
          </div>
          <div className="truncate">
            <span className="text-[#574A45]">h = e(Q, G₁) = g^d = </span>
            <span className="text-[#6D2222]">
              0x{transferInfo.hReHex} + 0x{transferInfo.hImHex}·i
            </span>
          </div>
        </div>
      )}

      {ops > 0 && (
        <div className="text-xs text-[#5E504C] font-mono tabular">
          <span>
            {formatCompactOps(ops)} {mode === "mov" ? "F_(p²) steps" : "steps"}
          </span>
          <span className="mx-1.5 text-[#1B1414]/25">·</span>
          <span>{opsPerSec > 0 ? `${formatCompactOps(opsPerSec)}/s` : "—"}</span>
          <span className="mx-1.5 text-[#1B1414]/25">·</span>
          <span>{dpCount.toLocaleString("en-US")} landmarks</span>
          {elapsedMs > 0 && (
            <>
              <span className="mx-1.5 text-[#1B1414]/25">·</span>
              <span className="text-[#1B1414] font-medium">
                {formatDurationMs(elapsedMs)}
              </span>
            </>
          )}
        </div>
      )}

      {/* Archival ink-on-cream random walk plane — revealed only once a walk starts */}
      {showCanvas && (
        <div className="animate-reveal space-y-1.5">
          <div className="relative overflow-hidden rounded-[3px] border border-[#1B1414]/12 bg-[#FAF7F1]">
            <canvas
              ref={canvasRef}
              role="img"
              className={compact ? "block h-[156px] w-full" : "block h-[180px] w-full"}
              aria-label={
                mode === "mov"
                  ? "Live MOV target-group G_T distinguished-point random walk visualization"
                  : "Live Pollard's rho distinguished-point random walk visualization"
              }
            />
            <div className="pointer-events-none absolute right-2.5 top-2 flex items-center gap-3 rounded-[2px] border border-[#1B1414]/10 bg-[#FAF7F1]/95 px-2 py-0.5 font-mono text-[11px] text-[#524541]">
              <span className="inline-flex items-center gap-1">
                <span className="h-1.5 w-1.5 rounded-full bg-[#1B1414]/55" />
                walk
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-1.5 w-1.5 rounded-full bg-[#8A5A19]" />
                landmark
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-1.5 w-1.5 rounded-full bg-[#6D2222]" />
                collision
              </span>
            </div>
          </div>
          <p className="text-[11.5px] text-[#574A45]">
            {mode === "mov" ? (
              <>
                Live plot of normalized target-field coordinates{" "}
                <code className="font-mono text-[#1B1414]">(Re/p, Im/p)</code> inside{" "}
                <code className="font-mono text-[#1B1414]">G_T = μ_r ⊂ F_(p²)*</code> from your
                browser&apos;s Rust/WASM conjugation-map rho walk (64 parallel trails, zero modular
                inversions), recovering <code className="font-mono text-[#1B1414]">d</code> to sign
                a valid G₁ ECDSA proof.
              </>
            ) : (
              <>
                Live plot of normalized curve coordinates{" "}
                <code className="font-mono text-[#1B1414]">(x/p, y/p)</code> sampled directly from
                your browser&apos;s Rust/WASM Pollard&apos;s rho walk (128 parallel trails).
              </>
            )}
          </p>
        </div>
      )}

      {error && (
        <p className="font-mono text-xs text-[#A61C1C]">{error}</p>
      )}
    </div>
  );
}
