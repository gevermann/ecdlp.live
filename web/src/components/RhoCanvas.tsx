import { useEffect, useRef, useState, type ReactNode } from "react";
import { Play, Square } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatCompactOps, formatDurationMs } from "@/lib/format";
import type { RhoWorkerOutbound } from "@/workers/rho.worker";

export interface RhoSolvedPayload {
  scalarHex: string;
  signatureHex: string;
  ops: number;
  elapsedMs: number;
  opsPerSec: number;
}

export interface RhoCanvasProps {
  curveId: "ecdlp-36" | "ecdlp-52";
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
  const defaultLabel =
    curveId === "ecdlp-36"
      ? "Run Pollard's rho"
      : "Run Pollard's rho (~1–2m)";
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
  const [solvedScalar, setSolvedScalar] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const showCanvas = running || ops > 0 || solvedScalar !== null;

  useEffect(() => {
    stopSolver();
    setOps(0);
    setDpCount(0);
    setElapsedMs(0);
    setOpsPerSec(0);
    setSolvedScalar(null);
    setError(null);
    trailRef.current = [];
    collisionRef.current = null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [round, randomnessHex]);

  useEffect(() => {
    if (showCanvas) {
      drawCanvas(trailRef.current, collisionRef.current);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showCanvas]);

  useEffect(() => {
    return () => {
      workerRef.current?.terminate();
      workerRef.current = null;
    };
  }, []);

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
        "Waiting for walk · 128 parallel Pollard's rho trails in Rust/WASM",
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
    trailRef.current = [];
    collisionRef.current = null;
    drawCanvas([], null);
    setRunning(true);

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
    });
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <div>{leadingControl}</div>

        {running ? (
          <Button variant="danger" size="sm" onClick={stopSolver}>
            <Square className="h-3 w-3" />
            <span>Stop</span>
          </Button>
        ) : (
          <Button variant="primary" size={compact ? "sm" : "md"} onClick={startSolver}>
            <Play className="h-3.5 w-3.5 fill-current" />
            <span>{solvedScalar ? "Run again" : resolvedLabel}</span>
          </Button>
        )}
      </div>

      {ops > 0 && (
        <div className="text-xs text-[#5E504C] font-mono tabular">
          <span>{formatCompactOps(ops)} steps</span>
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
              aria-label="Live Pollard's rho distinguished-point random walk visualization"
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
            Live plot of normalized curve coordinates <code className="font-mono text-[#1B1414]">(x/p, y/p)</code> sampled directly from your browser&apos;s Rust/WASM Pollard&apos;s rho walk (128 parallel trails).
          </p>
        </div>
      )}

      {error && (
        <p className="font-mono text-xs text-[#A61C1C]">{error}</p>
      )}
    </div>
  );
}
