import { useEffect, useRef, useState } from "react";
import { Play, Square, Zap, CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatCompactOps, formatDurationMs } from "@/lib/format";
import type { RhoWorkerOutbound } from "@/workers/rho.worker";

interface RhoCanvasProps {
  curveId: "ecdlp-36";
  round: number;
  randomnessHex: string;
  handle: string;
  onSolved: (result: {
    scalarHex: string;
    signatureHex: string;
    ops: number;
    elapsedMs: number;
    opsPerSec: number;
  }) => void;
}

export function RhoCanvas({
  curveId,
  round,
  randomnessHex,
  handle,
  onSolved,
}: RhoCanvasProps) {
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

  // Reset state when target round changes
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
    drawCanvas([], null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [round, randomnessHex]);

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

    // Obsidian field plane
    ctx.fillStyle = "#070809";
    ctx.fillRect(0, 0, w, h);

    // Precision coordinate ticks (representing F_p x F_p plane)
    ctx.strokeStyle = "#161C19";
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

    // Idle baseline label when empty
    if (points.length === 0 && !collision) {
      ctx.fillStyle = "#526057";
      ctx.font = '11px "JetBrains Mono", monospace';
      ctx.fillText("F_p × F_p  ·  32 parallel Montgomery walks ready", 12, h - 12);
      ctx.restore();
      return;
    }

    const pad = 10;
    const plotW = w - pad * 2;
    const plotH = h - pad * 2;

    // Draw walk trajectory dots & distinguished points
    const len = points.length;
    for (let i = 0; i < len; i++) {
      const [xn, yn, isDp] = points[i];
      const px = pad + xn * plotW;
      const py = pad + (1 - yn) * plotH;
      const ageAlpha = 0.2 + 0.8 * (i / Math.max(1, len));
      if (isDp > 0.5) {
        ctx.fillStyle = `rgba(245, 166, 35, ${Math.min(1, ageAlpha + 0.15)})`;
        ctx.fillRect(px - 2, py - 2, 4, 4);
      } else {
        ctx.fillStyle = `rgba(156, 169, 160, ${ageAlpha * 0.45})`;
        ctx.fillRect(px - 1, py - 1, 2, 2);
      }
    }

    // Draw birthday collision crosshair
    if (collision) {
      const cx = pad + collision[0] * plotW;
      const cy = pad + (1 - collision[1]) * plotH;

      ctx.strokeStyle = "rgba(184, 255, 0, 0.45)";
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(cx, 0);
      ctx.lineTo(cx, h);
      ctx.moveTo(0, cy);
      ctx.lineTo(w, cy);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.strokeStyle = "#B8FF00";
      ctx.lineWidth = 1.75;
      ctx.beginPath();
      ctx.arc(cx, cy, 8, 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = "#B8FF00";
      ctx.beginPath();
      ctx.arc(cx, cy, 2.5, 0, Math.PI * 2);
      ctx.fill();

      ctx.font = '600 11px "JetBrains Mono", monospace';
      const label = "DP COLLISION LOCKED";
      const labelW = 142;
      const labelH = 18;
      let textX = cx + 14 + labelW < w - 8 ? cx + 14 : Math.max(8, cx - labelW - 14);
      let textY = cy - 12 > 34 ? cy - 12 : Math.min(h - 10, cy + 24);
      // Avoid top-right legend pill (top 28px, right 175px)
      if (textX + labelW > w - 180 && textY < 42) {
        textY = 44;
      }
      ctx.fillStyle = "rgba(7, 8, 9, 0.92)";
      ctx.fillRect(textX - 4, textY - 13, labelW + 4, labelH);
      ctx.strokeStyle = "rgba(184, 255, 0, 0.55)";
      ctx.lineWidth = 1;
      ctx.strokeRect(textX - 4, textY - 13, labelW + 4, labelH);
      ctx.fillStyle = "#B8FF00";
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
      handle: handle.trim() || "browser_anon",
      seed,
    });
  }

  return (
    <div className="rounded-[4px] border border-[#232B27] bg-[#070809] p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Zap className="h-4 w-4 text-[#B8FF00] shrink-0" />
            <h3 className="text-sm font-semibold text-[#EEF2ED]">
              In-Browser Pollard&apos;s Rho (Rust / WASM)
            </h3>
          </div>
          <p className="text-xs text-[#9CA9A0] mt-0.5">
            Recovers today&apos;s 36-bit private key locally via distinguished-point birthday collision, then signs your handle.
          </p>
        </div>

        {running ? (
          <Button variant="danger" size="sm" onClick={stopSolver}>
            <Square className="h-3.5 w-3.5" />
            <span>Stop</span>
          </Button>
        ) : (
          <Button variant="primary" size="sm" onClick={startSolver}>
            <Play className="h-3.5 w-3.5 fill-current" />
            <span>{solvedScalar ? "Run again" : "Solve 36-bit in browser"}</span>
          </Button>
        )}
      </div>

      {/* Live F_p x F_p random walk canvas */}
      <div className="relative overflow-hidden rounded-[2px] border border-[#232B27]">
        <canvas
          ref={canvasRef}
          className="block h-[168px] w-full"
          aria-label="Live Pollard's rho distinguished-point random walk visualization"
        />
        <div className="pointer-events-none absolute right-2 top-2 flex items-center gap-3 rounded-[2px] bg-[#070809]/90 border border-[#232B27] px-2 py-0.5 font-mono text-[10px] text-[#9CA9A0]">
          <span className="inline-flex items-center gap-1">
            <span className="h-1.5 w-1.5 rounded-full bg-[#9CA9A0]/70" />
            walk
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-1.5 w-1.5 bg-[#F5A623]" />
            DP
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-1.5 w-1.5 rounded-full bg-[#B8FF00]" />
            collision
          </span>
        </div>
      </div>

      {/* Telemetry readout */}
      <div className="mt-2.5 grid grid-cols-3 gap-2 border-t border-[#232B27] pt-2.5 font-mono text-xs tabular">
        <div>
          <div className="text-[10px] text-[#69776E]">GROUP OPS</div>
          <div className="text-[#EEF2ED] font-medium">
            {ops > 0 ? formatCompactOps(ops) : "0"}
          </div>
        </div>
        <div>
          <div className="text-[10px] text-[#69776E]">THROUGHPUT</div>
          <div className="text-[#EEF2ED] font-medium">
            {opsPerSec > 0 ? `${formatCompactOps(opsPerSec)}/s` : "—"}
          </div>
        </div>
        <div>
          <div className="text-[10px] text-[#69776E]">DPs / TIME</div>
          <div className="text-[#EEF2ED] font-medium">
            {dpCount.toLocaleString("en-US")} · {elapsedMs > 0 ? formatDurationMs(elapsedMs) : "—"}
          </div>
        </div>
      </div>

      {solvedScalar && (
        <div className="animate-reveal mt-3 flex items-start gap-2 rounded-[2px] border border-[#B8FF00]/40 bg-[#B8FF00]/10 px-3 py-2 text-xs">
          <CheckCircle2 className="h-4 w-4 text-[#B8FF00] shrink-0 mt-0.5" />
          <div className="min-w-0">
            <div className="font-medium text-[#B8FF00]">
              Discrete log recovered in {formatDurationMs(elapsedMs)} — signature populated below
            </div>
            <div className="mt-0.5 font-mono text-[11px] text-[#EEF2ED] break-all">
              d = 0x{solvedScalar} <span className="text-[#9CA9A0]">(kept local; never transmitted)</span>
            </div>
          </div>
        </div>
      )}

      {error && (
        <div className="mt-3 rounded-[2px] border border-[#FF3B3B]/50 bg-[#FF3B3B]/10 px-3 py-2 font-mono text-xs text-[#FF6B6B]">
          {error}
        </div>
      )}
    </div>
  );
}
