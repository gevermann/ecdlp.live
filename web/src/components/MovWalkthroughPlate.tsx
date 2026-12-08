import { useEffect, useMemo, useRef, useState } from "react";
import { CheckCircle2, Play, RotateCcw, Square, StepForward } from "lucide-react";
import { Sub, Sup } from "@/components/MathText";
import { Button } from "@/components/ui/button";
import { cn, formatCompactOps, formatDurationMs } from "@/lib/format";
import {
  decompressSupersingularPoint,
  formatShortHex,
  normalizeCoord,
  traceTatePairing,
  type TracedTatePairing,
} from "@/lib/movTrace";
import { getCanvasThemePalette, subscribeThemeChange } from "@/lib/solarTheme";
import { SMALL_AND_112_PARAMS } from "@worker/curves";
import type { MovTransferTelemetry } from "@/workers/rho.worker";

export type MovStage = "curve" | "miller" | "finalexp" | "walk";

interface MovWalkthroughPlateProps {
  curveId: "ss-36" | "ss-52";
  publicKeyHex?: string;
  running: boolean;
  ops: number;
  dpCount: number;
  elapsedMs: number;
  opsPerSec: number;
  samples: [number, number, number][];
  collisionPoint: [number, number] | null;
  transferInfo: MovTransferTelemetry | null;
  solvedScalar: string | null;
}

const STAGE_TABS: Array<{ id: MovStage; num: string; label: string }> = [
  { id: "curve", num: "1", label: "Curve & ψ" },
  { id: "miller", num: "2", label: "Miller loop" },
  { id: "finalexp", num: "3", label: "Final exp → μᵣ" },
  { id: "walk", num: "4", label: "Conjugate walk" },
];

export function MovWalkthroughPlate({
  curveId,
  publicKeyHex,
  running,
  ops,
  dpCount,
  elapsedMs,
  opsPerSec,
  samples,
  collisionPoint,
  transferInfo,
  solvedScalar,
}: MovWalkthroughPlateProps) {
  const params = SMALL_AND_112_PARAMS[curveId];
  const gPt = useMemo(() => ({ x: params.gx, y: params.gy }), [params.gx, params.gy]);

  const liveTrace = useMemo<{
    qPt: { x: bigint; y: bigint };
    gTrace: TracedTatePairing;
    hTrace: TracedTatePairing;
  } | null>(() => {
    if (!publicKeyHex) return null;
    const qPt = decompressSupersingularPoint(publicKeyHex, params.p);
    if (!qPt) return null;
    try {
      const gTrace = traceTatePairing(params.p, params.n, gPt, gPt);
      const hTrace = traceTatePairing(params.p, params.n, qPt, gPt);
      return { qPt, gTrace, hTrace };
    } catch {
      return null;
    }
  }, [publicKeyHex, params.p, params.n, gPt]);

  const totalMillerSteps = liveTrace ? liveTrace.hTrace.steps.length : params.n.toString(2).length - 1;

  const [stage, setStage] = useState<MovStage>("curve");
  const [millerCursor, setMillerCursor] = useState<number>(1);
  const [finalSubStep, setFinalSubStep] = useState<0 | 1 | 2>(2);
  const [playingTour, setPlayingTour] = useState<boolean>(false);
  const [replayRatio, setReplayRatio] = useState<number>(1);
  const [themeRev, setThemeRev] = useState<number>(0);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const prevSolvedRef = useRef<string | null>(null);
  const replayRafRef = useRef<number>(0);

  useEffect(() => {
    return () => {
      if (replayRafRef.current) cancelAnimationFrame(replayRafRef.current);
    };
  }, []);

  useEffect(() => subscribeThemeChange(() => setThemeRev((n) => n + 1)), []);

  // Reset inspection cursors when switching curve or daily key
  useEffect(() => {
    setStage("curve");
    setMillerCursor(1);
    setFinalSubStep(2);
    setPlayingTour(false);
    setReplayRatio(1);
    prevSolvedRef.current = null;
  }, [curveId, publicKeyHex]);

  // Switch cleanly to Stage 4 whenever the live WASM solver starts
  useEffect(() => {
    if (running) {
      setPlayingTour(false);
      setStage("walk");
      setReplayRatio(1);
    }
  }, [running]);

  // Smooth visual unfurl of the captured WASM walk when a fast solve (<350ms) finishes,
  // without ever delaying proof availability or submission.
  useEffect(() => {
    if (solvedScalar && prevSolvedRef.current !== solvedScalar) {
      prevSolvedRef.current = solvedScalar;
      setStage("walk");
      if (samples.length > 8 && elapsedMs < 500) {
        let raf = 0;
        const start = performance.now();
        const dur = 680;
        setReplayRatio(0.06);
        const frame = (now: number) => {
          const t = Math.min(1, (now - start) / dur);
          // Smooth cubic ease-out so collision locks crisply at the end
          const eased = 1 - Math.pow(1 - t, 3);
          setReplayRatio(eased);
          if (t < 1) {
            raf = requestAnimationFrame(frame);
          }
        };
        raf = requestAnimationFrame(frame);
        return () => cancelAnimationFrame(raf);
      } else {
        setReplayRatio(1);
      }
    }
  }, [solvedScalar, samples.length, elapsedMs]);

  // Guided multi-stage walkthrough player (Curve -> Miller bits -> Final exp -> Walk)
  useEffect(() => {
    if (!playingTour) return;
    const tickMs = stage === "miller" ? (curveId === "ss-52" ? 130 : 170) : 1150;
    const timer = window.setTimeout(() => {
      if (stage === "curve") {
        setStage("miller");
        setMillerCursor(1);
      } else if (stage === "miller") {
        if (millerCursor < totalMillerSteps) {
          setMillerCursor((c) => c + 1);
        } else {
          setStage("finalexp");
          setFinalSubStep(0);
        }
      } else if (stage === "finalexp") {
        if (finalSubStep < 2) {
          setFinalSubStep((s) => (s + 1) as 0 | 1 | 2);
        } else {
          setStage("walk");
          setPlayingTour(false);
        }
      } else {
        setPlayingTour(false);
      }
    }, tickMs);
    return () => window.clearTimeout(timer);
  }, [playingTour, stage, millerCursor, totalMillerSteps, finalSubStep, curveId]);

  function handleStepForward() {
    setPlayingTour(false);
    if (stage === "curve") {
      setStage("miller");
      setMillerCursor(1);
    } else if (stage === "miller") {
      if (millerCursor < totalMillerSteps) {
        setMillerCursor((c) => c + 1);
      } else {
        setStage("finalexp");
        setFinalSubStep(0);
      }
    } else if (stage === "finalexp") {
      if (finalSubStep < 2) {
        setFinalSubStep((s) => (s + 1) as 0 | 1 | 2);
      } else {
        setStage("walk");
      }
    } else {
      setStage("curve");
      setMillerCursor(1);
      setFinalSubStep(0);
    }
  }

  function handleToggleTour() {
    if (playingTour) {
      setPlayingTour(false);
      return;
    }
    if (stage === "walk") {
      setStage("curve");
      setMillerCursor(1);
      setFinalSubStep(0);
    }
    setPlayingTour(true);
  }

  // Draw the dual-plane archival MOV plate (Left: E(F_p) | Bridge: e(·, G1) | Right: F_{p^2}* / mu_r)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(320, Math.floor(rect.width));
    const h = Math.max(248, Math.floor(rect.height));
    if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
    }

    ctx.save();
    ctx.scale(dpr, dpr);
    const pal = getCanvasThemePalette();
    const isNarrow = w < 560;

    // Ground
    ctx.fillStyle = pal.paperBg;
    ctx.fillRect(0, 0, w, h);

    const padX = isNarrow ? 10 : 16;
    const topY = 26;
    const botY = h - 22;
    const plotH = botY - topY;
    const bridgeW = isNarrow ? 54 : 88;
    const paneW = Math.floor((w - padX * 2 - bridgeW) / 2);
    const leftX = padX;
    const rightX = padX + paneW + bridgeW;

    const drawSubGrid = (ox: number, title: string, xAxis: string, yAxis: string) => {
      ctx.fillStyle = pal.paperBg;
      ctx.fillRect(ox, topY, paneW, plotH);

      // Subtle drafting grid
      ctx.strokeStyle = pal.gridHairline;
      ctx.lineWidth = 1;
      for (let i = 1; i < 4; i++) {
        const gx = Math.round(ox + (paneW / 4) * i) + 0.5;
        ctx.beginPath();
        ctx.moveTo(gx, topY);
        ctx.lineTo(gx, botY);
        ctx.stroke();
      }
      for (let j = 1; j < 4; j++) {
        const gy = Math.round(topY + (plotH / 4) * j) + 0.5;
        ctx.beginPath();
        ctx.moveTo(ox, gy);
        ctx.lineTo(ox + paneW, gy);
        ctx.stroke();
      }

      // Crisp frame
      ctx.strokeStyle = pal.frameBorder;
      ctx.strokeRect(ox + 0.5, topY + 0.5, paneW - 1, plotH - 1);

      // Header & axis captions
      ctx.fillStyle = pal.inkPrimary;
      ctx.font = '600 10.5px "Archivo", sans-serif';
      ctx.fillText(title, ox + 2, topY - 8);

      ctx.fillStyle = pal.inkFaint;
      ctx.font = '10px "IBM Plex Mono", monospace';
      ctx.fillText(xAxis, ox + paneW - ctx.measureText(xAxis).width - 4, botY + 13);
      ctx.fillText(yAxis, ox + 4, botY + 13);
    };

    drawSubGrid(
      leftX,
      "Source curve E(Fp): y² = x³ + x",
      "x / p",
      "y / p"
    );
    drawSubGrid(
      rightX,
      "Target ring μr ⊂ Fp²* (k = 2)",
      "Re / p",
      "Im / p"
    );

    const mapLeft = (xn: number, yn: number): [number, number] => [
      leftX + 10 + xn * (paneW - 20),
      botY - 10 - yn * (plotH - 20),
    ];
    const mapRight = (rn: number, in_: number): [number, number] => [
      rightX + 10 + rn * (paneW - 20),
      botY - 10 - in_ * (plotH - 20),
    ];

    // Watermark supersingular real curve silhouette y^2 = x^3 + x on left plane
    ctx.save();
    ctx.strokeStyle = `rgba(${pal.walkRgb}, 0.11)`;
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    const ssMidY = topY + plotH / 2;
    const ssRootX = leftX + paneW * 0.28;
    const ssScaleX = paneW * 0.28;
    const ssScaleY = plotH * 0.14;
    for (let i = 20; i >= 0; i--) {
      const u = i / 20;
      const rx = Math.pow(u, 1.5) * 2.1;
      const ry = Math.sqrt(rx * rx * rx + rx);
      const px = ssRootX + rx * ssScaleX;
      const py = ssMidY + ry * ssScaleY;
      if (i === 20) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    for (let i = 1; i <= 20; i++) {
      const u = i / 20;
      const rx = Math.pow(u, 1.5) * 2.1;
      const ry = Math.sqrt(rx * rx * rx + rx);
      ctx.lineTo(ssRootX + rx * ssScaleX, ssMidY - ry * ssScaleY);
    }
    ctx.stroke();
    ctx.restore();

    // Right plane horizontal conjugation-fold symmetry axis (Im = p / 2)
    const foldY = Math.round(topY + plotH / 2) + 0.5;
    ctx.save();
    ctx.strokeStyle = pal.ochre;
    ctx.globalAlpha = stage === "walk" ? 0.52 : 0.28;
    ctx.setLineDash([4, 4]);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(rightX + 2, foldY);
    ctx.lineTo(rightX + paneW - 2, foldY);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.font = '500 9.5px "IBM Plex Mono", monospace';
    const foldLabel = "z ↔ z̄ = z⁻¹";
    const foldW = ctx.measureText(foldLabel).width;
    const foldX = rightX + paneW - foldW - 6;
    ctx.globalAlpha = 0.88;
    ctx.fillStyle = pal.labelBg;
    ctx.fillRect(foldX - 3, foldY - 13, foldW + 6, 11);
    ctx.fillStyle = pal.ochre;
    ctx.globalAlpha = stage === "walk" ? 0.92 : 0.65;
    ctx.fillText(foldLabel, foldX, foldY - 4);
    ctx.restore();

    // Coordinates for G1, Q, psi(G1), g, h
    const gCoord = mapLeft(normalizeCoord(gPt.x, params.p), normalizeCoord(gPt.y, params.p));
    const qCoord = liveTrace
      ? mapLeft(normalizeCoord(liveTrace.qPt.x, params.p), normalizeCoord(liveTrace.qPt.y, params.p))
      : mapLeft(0.68, 0.72);
    const psiCoord = liveTrace
      ? mapLeft(
          normalizeCoord(liveTrace.hTrace.distortedQx, params.p),
          normalizeCoord(liveTrace.hTrace.distortedQy, params.p)
        )
      : mapLeft(0.84, 0.3);

    const gGtCoord = liveTrace
      ? mapRight(liveTrace.gTrace.valueNorm[0], liveTrace.gTrace.valueNorm[1])
      : mapRight(0.28, 0.34);
    const hGtCoord = liveTrace
      ? mapRight(liveTrace.hTrace.valueNorm[0], liveTrace.hTrace.valueNorm[1])
      : mapRight(0.74, 0.66);

    // Draw Center Bridge: curved Tate pairing map arcs e(G1, G1) -> g and e(Q, G1) -> h
    const bridgeMidX = leftX + paneW + bridgeW / 2;
    const bridgeActive = stage === "miller" || stage === "finalexp" || stage === "walk";
    const drawBridgeArc = (
      yStart: number,
      yEnd: number,
      color: string,
      alpha: number,
      dashed: boolean
    ) => {
      ctx.save();
      ctx.strokeStyle = color;
      ctx.globalAlpha = alpha;
      ctx.lineWidth = 1.4;
      if (dashed) ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(leftX + paneW + 3, yStart);
      ctx.bezierCurveTo(
        bridgeMidX,
        yStart,
        bridgeMidX,
        yEnd,
        rightX - 5,
        yEnd
      );
      ctx.stroke();
      ctx.setLineDash([]);
      // Arrowhead
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(rightX - 2, yEnd);
      ctx.lineTo(rightX - 8, yEnd - 3.5);
      ctx.lineTo(rightX - 8, yEnd + 3.5);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    };

    const gArcY = topY + plotH * 0.33;
    const hArcY = topY + plotH * 0.67;
    drawBridgeArc(gArcY, gArcY, pal.moss, bridgeActive ? 0.78 : 0.42, stage === "curve");
    drawBridgeArc(hArcY, hArcY, pal.oxblood, bridgeActive ? 0.88 : 0.52, stage === "curve");

    // Bridge caption pill
    ctx.save();
    ctx.fillStyle = pal.paperBg;
    ctx.fillRect(bridgeMidX - (isNarrow ? 24 : 36), topY + plotH / 2 - 19, isNarrow ? 48 : 72, 38);
    ctx.textAlign = "center";
    ctx.fillStyle = pal.oxblood;
    ctx.font = 'italic 500 11.5px "Newsreader", Georgia, serif';
    ctx.fillText("e(·, G₁)", bridgeMidX, topY + plotH / 2 - 3);
    ctx.fillStyle = pal.inkFaint;
    ctx.font = '500 9.5px "IBM Plex Mono", monospace';
    const subTag =
      stage === "curve"
        ? "ψ(x,y)"
        : stage === "miller"
          ? `bit ${millerCursor}/${totalMillerSteps}`
          : stage === "finalexp"
            ? "f^4(p-1)"
            : solvedScalar
              ? "d found"
              : "g^d = h";
    ctx.fillText(subTag, bridgeMidX, topY + plotH / 2 + 12);
    ctx.restore();

    // Helper: crisp point marker with non-overlapping label
    const drawPoint = (
      pt: [number, number],
      color: string,
      label: string,
      opts?: { hollow?: boolean; radius?: number; paneRightEdge?: number; labelBelow?: boolean }
    ) => {
      const r = opts?.radius ?? 4.2;
      ctx.save();
      if (opts?.hollow) {
        ctx.fillStyle = pal.paperBg;
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.arc(pt[0], pt[1], r, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      } else {
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(pt[0], pt[1], r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.font = '600 10.5px "IBM Plex Mono", monospace';
      const tw = ctx.measureText(label).width;
      const maxRight = opts?.paneRightEdge ?? w - 8;
      const lx = pt[0] + r + 5 + tw < maxRight ? pt[0] + r + 5 : pt[0] - r - tw - 5;
      const ly = opts?.labelBelow ? Math.min(botY - 6, pt[1] + 13) : Math.max(topY + 13, pt[1] - 4);
      ctx.fillStyle = pal.labelBg;
      ctx.fillRect(lx - 2, ly - 10, tw + 4, 13);
      ctx.fillStyle = color;
      ctx.fillText(label, lx, ly);
      ctx.restore();
    };

    // ----- LEFT PLANE CONTENT BY STAGE -----
    if (stage === "curve" || stage === "finalexp" || stage === "walk") {
      // Distortion lift vector G1 -> psi(G1) = (-x, i*y)
      ctx.save();
      ctx.strokeStyle = pal.ochre;
      ctx.globalAlpha = stage === "curve" ? 0.85 : 0.35;
      ctx.setLineDash([3, 3]);
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(gCoord[0], gCoord[1]);
      ctx.lineTo(psiCoord[0], psiCoord[1]);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();

      drawPoint(psiCoord, pal.ochre, "ψ(G₁)", {
        hollow: true,
        radius: 3.8,
        paneRightEdge: leftX + paneW - 4,
      });
    }

    if (stage === "miller" && liveTrace) {
      const steps = liveTrace.hTrace.steps;
      const count = Math.min(millerCursor, steps.length);
      // Draw Miller curve point trajectory T_0 -> T_1 -> ... -> T_k
      ctx.save();
      let prevPt: [number, number] | null = qCoord;
      for (let i = 0; i < count; i++) {
        const st = steps[i];
        const nextPt = st.tAfter
          ? mapLeft(normalizeCoord(st.tAfter.x, params.p), normalizeCoord(st.tAfter.y, params.p))
          : null;
        if (prevPt && nextPt) {
          const isCurrent = i === count - 1;
          ctx.strokeStyle = isCurrent ? pal.oxblood : `rgba(${pal.walkRgb}, 0.22)`;
          ctx.lineWidth = isCurrent ? 1.5 : 0.9;
          if (isCurrent) ctx.setLineDash([3, 2]);
          ctx.beginPath();
          ctx.moveTo(prevPt[0], prevPt[1]);
          ctx.lineTo(nextPt[0], nextPt[1]);
          ctx.stroke();
          ctx.setLineDash([]);
        }
        if (nextPt) {
          ctx.fillStyle = i === count - 1 ? pal.ochre : `rgba(${pal.walkRgb}, 0.35)`;
          ctx.beginPath();
          ctx.arc(nextPt[0], nextPt[1], i === count - 1 ? 4.4 : 2.1, 0, Math.PI * 2);
          ctx.fill();
        }
        prevPt = nextPt;
      }
      ctx.restore();

      const activeStep = steps[count - 1];
      if (activeStep?.tAfter) {
        const curT = mapLeft(
          normalizeCoord(activeStep.tAfter.x, params.p),
          normalizeCoord(activeStep.tAfter.y, params.p)
        );
        drawPoint(curT, pal.ochre, `T[${count}]`, {
          radius: 4.5,
          paneRightEdge: leftX + paneW - 4,
        });
      }
    }

    drawPoint(gCoord, pal.moss, "G₁", {
      radius: 4.4,
      paneRightEdge: leftX + paneW - 4,
    });
    drawPoint(qCoord, pal.oxblood, "Q", {
      radius: 4.6,
      paneRightEdge: leftX + paneW - 4,
      labelBelow: Math.abs(qCoord[1] - gCoord[1]) < 16,
    });

    if (solvedScalar) {
      ctx.save();
      ctx.fillStyle = pal.moss;
      ctx.font = '600 10px "IBM Plex Mono", monospace';
      ctx.fillText("[d]G₁ = Q ✓", leftX + 7, topY + 14);
      ctx.restore();
    }

    // ----- RIGHT PLANE CONTENT BY STAGE -----
    if (stage === "curve") {
      drawPoint(gGtCoord, pal.moss, "g", {
        hollow: true,
        radius: 4.4,
        paneRightEdge: rightX + paneW - 4,
      });
      drawPoint(hGtCoord, pal.oxblood, "h = g^d", {
        hollow: true,
        radius: 4.6,
        paneRightEdge: rightX + paneW - 4,
      });
    } else if (stage === "miller" && liveTrace) {
      const steps = liveTrace.hTrace.steps;
      const count = Math.min(millerCursor, steps.length);
      ctx.save();
      for (let i = 0; i < count; i++) {
        const cur = mapRight(steps[i].fNorm[0], steps[i].fNorm[1]);
        if (i > 0) {
          const prev = mapRight(steps[i - 1].fNorm[0], steps[i - 1].fNorm[1]);
          ctx.strokeStyle =
            i === count - 1 ? pal.oxblood : `rgba(${pal.walkRgb}, ${0.14 + 0.35 * (i / count)})`;
          ctx.lineWidth = i === count - 1 ? 1.5 : 0.9;
          ctx.beginPath();
          ctx.moveTo(prev[0], prev[1]);
          ctx.lineTo(cur[0], cur[1]);
          ctx.stroke();
        }
        ctx.fillStyle =
          i === count - 1
            ? pal.oxblood
            : steps[i].bit === 1
              ? `rgba(${pal.ochreRgb}, 0.8)`
              : `rgba(${pal.walkRgb}, 0.42)`;
        ctx.beginPath();
        ctx.arc(cur[0], cur[1], i === count - 1 ? 4.4 : 2.3, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
      const curF = mapRight(steps[count - 1].fNorm[0], steps[count - 1].fNorm[1]);
      drawPoint(curF, pal.oxblood, `f[${count}]`, {
        radius: 4.5,
        paneRightEdge: rightX + paneW - 4,
      });
    } else if (stage === "finalexp" && liveTrace) {
      const rawCoord = mapRight(liveTrace.hTrace.fRawNorm[0], liveTrace.hTrace.fRawNorm[1]);
      const easyCoord = mapRight(liveTrace.hTrace.fEasyNorm[0], liveTrace.hTrace.fEasyNorm[1]);

      // Faint trail of raw Miller steps
      ctx.save();
      for (const st of liveTrace.hTrace.steps) {
        const pt = mapRight(st.fNorm[0], st.fNorm[1]);
        ctx.fillStyle = `rgba(${pal.walkRgb}, 0.14)`;
        ctx.fillRect(pt[0] - 1, pt[1] - 1, 2, 2);
      }
      ctx.restore();

      const drawHop = (a: [number, number], b: [number, number], color: string) => {
        ctx.save();
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.6;
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.moveTo(a[0], a[1]);
        ctx.lineTo(b[0], b[1]);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();
      };

      drawPoint(rawCoord, pal.inkFaint, "f_raw", {
        hollow: true,
        radius: 4.2,
        paneRightEdge: rightX + paneW - 4,
      });

      if (finalSubStep >= 1) {
        drawHop(rawCoord, easyCoord, pal.ochre);
        drawPoint(easyCoord, pal.ochre, "f^(p-1)", {
          hollow: finalSubStep > 1,
          radius: 4.4,
          paneRightEdge: rightX + paneW - 4,
        });
      }
      if (finalSubStep >= 2) {
        drawHop(easyCoord, hGtCoord, pal.oxblood);
        drawPoint(gGtCoord, pal.moss, "g", {
          radius: 4.3,
          paneRightEdge: rightX + paneW - 4,
        });
        drawPoint(hGtCoord, pal.oxblood, "h = g^d", {
          radius: 4.8,
          paneRightEdge: rightX + paneW - 4,
          labelBelow: Math.abs(hGtCoord[1] - gGtCoord[1]) < 16,
        });
      }
    } else if (stage === "walk") {
      // Live / replayed Rust/WASM 64-trail conjugation-map walk in mu_r
      const visibleCount = Math.max(
        0,
        Math.min(samples.length, Math.round(samples.length * replayRatio))
      );

      if (visibleCount === 0 && !collisionPoint) {
        drawPoint(gGtCoord, pal.moss, "g", {
          radius: 4.2,
          paneRightEdge: rightX + paneW - 4,
        });
        drawPoint(hGtCoord, pal.oxblood, "h = g^d", {
          radius: 4.5,
          paneRightEdge: rightX + paneW - 4,
        });
        ctx.fillStyle = pal.inkFaint;
        ctx.font = '10.5px "Archivo", sans-serif';
        ctx.fillText(
          running
            ? "Running 64 parallel conjugation-map trails…"
            : "Click Run Tate pairing MOV to launch live trails",
          rightX + 8,
          topY + 16
        );
      } else {
        // Faint hairlines tracing the final 28 sampled steps into the collision
        const trailStart = Math.max(0, visibleCount - 28);
        if (visibleCount - trailStart > 2) {
          ctx.save();
          ctx.strokeStyle = `rgba(${pal.walkRgb}, 0.16)`;
          ctx.lineWidth = 0.85;
          ctx.beginPath();
          for (let i = trailStart; i < visibleCount; i++) {
            const [px, py] = mapRight(samples[i][0], samples[i][1]);
            if (i === trailStart) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          ctx.stroke();
          ctx.restore();
        }

        for (let i = 0; i < visibleCount; i++) {
          const [rn, in_, isDp] = samples[i];
          const [px, py] = mapRight(rn, in_);
          const ageAlpha = 0.22 + 0.72 * (i / Math.max(1, visibleCount));
          if (isDp > 0.5) {
            ctx.fillStyle = `rgba(${pal.ochreRgb}, ${Math.min(0.95, ageAlpha + 0.15)})`;
            ctx.beginPath();
            ctx.arc(px, py, 2.4, 0, Math.PI * 2);
            ctx.fill();
            // Subtle mirror tick across conjugation fold z <-> conj(z)
            const [, mirrorY] = mapRight(rn, 1 - in_);
            ctx.fillStyle = `rgba(${pal.ochreRgb}, 0.18)`;
            ctx.fillRect(px - 0.75, mirrorY - 0.75, 1.5, 1.5);
          } else {
            ctx.fillStyle = `rgba(${pal.walkRgb}, ${ageAlpha * 0.48})`;
            ctx.fillRect(px - 1.1, py - 1.1, 2.2, 2.2);
          }
        }

        drawPoint(gGtCoord, pal.moss, "g", {
          hollow: true,
          radius: 3.8,
          paneRightEdge: rightX + paneW - 4,
        });
        drawPoint(hGtCoord, pal.oxblood, "h", {
          hollow: true,
          radius: 3.8,
          paneRightEdge: rightX + paneW - 4,
        });

        if (collisionPoint && replayRatio >= 0.96) {
          const [cx, cy] = mapRight(collisionPoint[0], collisionPoint[1]);
          ctx.save();
          ctx.strokeStyle = pal.oxbloodCrosshair;
          ctx.lineWidth = 1;
          ctx.setLineDash([3, 3]);
          ctx.beginPath();
          ctx.moveTo(cx, topY);
          ctx.lineTo(cx, botY);
          ctx.moveTo(rightX, cy);
          ctx.lineTo(rightX + paneW, cy);
          ctx.stroke();
          ctx.setLineDash([]);

          ctx.strokeStyle = pal.oxblood;
          ctx.lineWidth = 1.7;
          ctx.beginPath();
          ctx.arc(cx, cy, 8, 0, Math.PI * 2);
          ctx.stroke();

          ctx.fillStyle = pal.oxblood;
          ctx.beginPath();
          ctx.arc(cx, cy, 2.8, 0, Math.PI * 2);
          ctx.fill();

          const label = "Collision";
          ctx.font = '600 10.5px "Archivo", sans-serif';
          const lw = ctx.measureText(label).width + 10;
          const tx = cx + 12 + lw < rightX + paneW - 4 ? cx + 12 : Math.max(rightX + 6, cx - lw - 10);
          const ty = cy - 10 > topY + 18 ? cy - 10 : Math.min(botY - 8, cy + 20);
          ctx.fillStyle = pal.labelBg;
          ctx.fillRect(tx - 4, ty - 12, lw, 16);
          ctx.strokeStyle = pal.oxbloodStroke;
          ctx.lineWidth = 1;
          ctx.strokeRect(tx - 4, ty - 12, lw, 16);
          ctx.fillStyle = pal.oxblood;
          ctx.fillText(label, tx + 1, ty);
          ctx.restore();
        }
      }
    }

    ctx.restore();
  }, [
    stage,
    millerCursor,
    finalSubStep,
    samples,
    collisionPoint,
    replayRatio,
    running,
    solvedScalar,
    liveTrace,
    gPt,
    params.p,
    totalMillerSteps,
    themeRev,
  ]);

  const activeMillerStep =
    liveTrace && millerCursor >= 1
      ? liveTrace.hTrace.steps[Math.min(millerCursor - 1, liveTrace.hTrace.steps.length - 1)]
      : null;

  return (
    <div
      data-testid="mov-transfer-readout"
      className="animate-reveal space-y-2.5 pt-1"
    >
      {/* 4-stage MOV pipeline tabs + Play/Step walkthrough controls */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ink/12 pb-1.5">
        <div role="tablist" aria-label="Tate pairing MOV stages" className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
          {STAGE_TABS.map((tab) => {
            const active = stage === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  setPlayingTour(false);
                  setStage(tab.id);
                }}
                className={cn(
                  "pb-1 -mb-[7px] border-b-2 transition-colors cursor-pointer whitespace-nowrap",
                  active
                    ? "border-oxblood text-ink font-semibold"
                    : "border-transparent text-ink-muted hover:text-ink"
                )}
              >
                <span className="font-mono text-[10.5px] opacity-65 mr-1">{tab.num}.</span>
                {tab.label}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-1.5">
          <Button
            variant={playingTour ? "danger" : "outline"}
            size="sm"
            onClick={handleToggleTour}
            className="h-7 px-2.5 text-[11.5px]"
          >
            {playingTour ? (
              <>
                <Square className="h-2.5 w-2.5" />
                <span>Pause</span>
              </>
            ) : (
              <>
                <Play className="h-2.5 w-2.5 fill-current" />
                <span>Walkthrough</span>
              </>
            )}
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={handleStepForward}
            className="h-7 px-2 text-[11.5px]"
            title="Advance to next MOV step"
          >
            <StepForward className="h-3 w-3" />
            <span>Step</span>
          </Button>
          {stage === "walk" && solvedScalar && samples.length > 8 && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                if (replayRafRef.current) cancelAnimationFrame(replayRafRef.current);
                const start = performance.now();
                setReplayRatio(0.05);
                const step = (now: number) => {
                  const t = Math.min(1, (now - start) / 720);
                  setReplayRatio(1 - Math.pow(1 - t, 3));
                  if (t < 1) {
                    replayRafRef.current = requestAnimationFrame(step);
                  } else {
                    replayRafRef.current = 0;
                  }
                };
                replayRafRef.current = requestAnimationFrame(step);
              }}
              className="h-7 px-2 text-[11.5px]"
              title="Replay captured WASM walk"
            >
              <RotateCcw className="h-3 w-3" />
              <span>Replay</span>
            </Button>
          )}
        </div>
      </div>

      {/* Dual-plane archival MOV diagram canvas */}
      <div className="relative overflow-hidden border-y border-ink/20 bg-paper-lift">
        <canvas
          ref={canvasRef}
          role="img"
          className="block h-[258px] w-full"
          aria-label="Interactive dual-plane Tate pairing MOV visualization from supersingular curve E(F_p) into target subgroup mu_r in F_{p^2}*"
        />
        {stage === "walk" && (ops > 0 || running) && (
          <div className="pointer-events-none absolute right-[18px] top-[5px] flex items-center gap-2.5 text-[10px] text-ink-secondary">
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
          </div>
        )}
      </div>

      {/* Stage-specific scrubber & cryptographic equation readout */}
      {stage === "miller" && liveTrace && activeMillerStep && (
        <div className="space-y-2">
          <div className="flex items-center gap-3">
            <label htmlFor={`miller-slider-${curveId}`} className="font-mono text-[11px] text-ink-subtle tabular shrink-0">
              Bit <span className="text-oxblood font-semibold">{millerCursor}</span> / {totalMillerSteps}
              <span className="ml-2 text-ink-faint">
                ({activeMillerStep.bit === 1 ? "double + add" : "double"})
              </span>
            </label>
            <input
              id={`miller-slider-${curveId}`}
              type="range"
              min={1}
              max={totalMillerSteps}
              value={millerCursor}
              onChange={(e) => {
                setPlayingTour(false);
                setMillerCursor(Number(e.target.value));
              }}
              className="archival-range flex-1"
            />
          </div>
          <div className="border-l-2 border-oxblood/45 pl-3 py-0.5 font-mono text-[11px] space-y-1 text-ink-body tabular">
            <div className="flex flex-wrap justify-between gap-2">
              <span className="text-ink-muted">
                Binary r ({liveTrace.hTrace.rBinary.length}b):{" "}
                <span className="text-ink">
                  {liveTrace.hTrace.rBinary.slice(0, millerCursor)}
                  <span className="bg-oxblood/15 text-oxblood font-semibold px-0.5">
                    {liveTrace.hTrace.rBinary[millerCursor] ?? ""}
                  </span>
                  <span className="text-ink-faint">{liveTrace.hTrace.rBinary.slice(millerCursor + 1)}</span>
                </span>
              </span>
              {activeMillerStep.doubleSlope !== null && (
                <span className="text-ochre">
                  λ = {formatShortHex(activeMillerStep.doubleSlope)}
                </span>
              )}
            </div>
            <div className="truncate">
              <span className="text-ink-muted">f[{millerCursor}] = </span>
              <span className="text-ink">
                {formatShortHex(activeMillerStep.fAfter.re)} + {formatShortHex(activeMillerStep.fAfter.im)}·i
              </span>
              {activeMillerStep.verticalAdd && (
                <span className="ml-2 text-moss">(vertical chord cancels in final exp)</span>
              )}
            </div>
          </div>
        </div>
      )}

      {stage === "curve" && liveTrace && (
        <div className="border-l-2 border-oxblood/45 pl-3 py-0.5 text-xs space-y-1 text-ink-body">
          <p className="leading-relaxed">
            Supersingular{" "}
            <code className="font-mono text-[11px] text-ink">
              y<Sup>2</Sup> = x<Sup>3</Sup> + x
            </code>{" "}
            over <code className="font-mono text-[11px] text-ink">p ≡ 3 (mod 4)</code> admits the
            distortion map{" "}
            <code className="font-mono text-[11px] text-ochre">ψ(x, y) = (−x, i·y)</code> into{" "}
            <code className="font-mono text-[11px] text-ink">
              E(𝔽<Sub>p²</Sub>)
            </code>
            , giving a non-degenerate Tate pairing into the order-
            <code className="font-mono text-[11px] text-ink">r</code> ring{" "}
            <code className="font-mono text-[11px] text-oxblood">
              μ<Sub>r</Sub> ⊂ 𝔽<Sub>p²</Sub><Sup>*</Sup>
            </code>
            .
          </p>
          <div className="flex flex-wrap gap-x-5 gap-y-0.5 font-mono text-[11px] text-ink-muted tabular">
            <span>
              G<Sub>1</Sub> = ({formatShortHex(gPt.x)}, {formatShortHex(gPt.y)})
            </span>
            <span>
              Q = ({formatShortHex(liveTrace.qPt.x)}, {formatShortHex(liveTrace.qPt.y)})
            </span>
            <span className="text-ochre">
              ψ(G<Sub>1</Sub>) = ({formatShortHex(liveTrace.hTrace.distortedQx)},{" "}
              {formatShortHex(liveTrace.hTrace.distortedQy)}·i)
            </span>
          </div>
        </div>
      )}

      {stage === "finalexp" && liveTrace && (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2 text-[11px]">
            {[
              {
                idx: 0 as const,
                label: (
                  <>
                    Raw f<Sub>r,Q</Sub>
                  </>
                ),
              },
              {
                idx: 1 as const,
                label: (
                  <>
                    f<Sup>p−1</Sup> = f<Sup>p</Sup>·f<Sup>−1</Sup> (norm 1)
                  </>
                ),
              },
              {
                idx: 2 as const,
                label: (
                  <>
                    (f<Sup>p−1</Sup>)<Sup>4</Sup> ∈ μ<Sub>r</Sub>
                  </>
                ),
              },
            ].map((s) => (
              <button
                key={s.idx}
                type="button"
                onClick={() => {
                  setPlayingTour(false);
                  setFinalSubStep(s.idx);
                }}
                className={cn(
                  "rounded-[2px] border px-2 py-0.5 font-mono transition-colors cursor-pointer",
                  finalSubStep === s.idx
                    ? "border-oxblood/45 bg-oxblood/8 text-oxblood font-medium"
                    : "border-ink/12 text-ink-muted hover:text-ink"
                )}
              >
                {s.label}
              </button>
            ))}
          </div>
          <div className="border-l-2 border-oxblood/45 pl-3 py-0.5 font-mono text-[11px] space-y-1 tabular">
            <div className="flex flex-wrap items-center justify-between gap-2 text-ink-body">
              <span>
                g = e(G<Sub>1</Sub>, G<Sub>1</Sub>) = {formatShortHex(liveTrace.gTrace.value.re)} +{" "}
                {formatShortHex(liveTrace.gTrace.value.im)}·i
              </span>
              <span className="inline-flex items-center gap-1 font-sans text-xs font-medium text-moss">
                <CheckCircle2 className="h-3 w-3" />
                <span>
                  norm ≡ 1 · g<Sup>r</Sup> = 1
                </span>
              </span>
            </div>
            <div className="text-oxblood">
              h = e(Q, G<Sub>1</Sub>) = g<Sup>d</Sup> = {formatShortHex(liveTrace.hTrace.value.re)} +{" "}
              {formatShortHex(liveTrace.hTrace.value.im)}·i
            </div>
          </div>
        </div>
      )}

      {stage === "walk" && (
        <div className="border-l-2 border-oxblood/45 pl-3 py-0.5 space-y-1 text-[11px] font-mono tabular">
          <div className="flex flex-wrap items-center justify-between gap-2 font-sans text-xs">
            <span className="text-ink-body">
              {ops > 0 ? (
                <>
                  <span className="text-ink font-medium">{formatCompactOps(ops)}</span> field steps
                  <span className="mx-1.5 text-ink/25">·</span>
                  <span>{opsPerSec > 0 ? `${formatCompactOps(opsPerSec)}/s` : "—"}</span>
                  <span className="mx-1.5 text-ink/25">·</span>
                  <span>{dpCount.toLocaleString("en-US")} landmarks</span>
                  {elapsedMs > 0 && (
                    <>
                      <span className="mx-1.5 text-ink/25">·</span>
                      <span className="text-ink font-medium">{formatDurationMs(elapsedMs)}</span>
                    </>
                  )}
                </>
              ) : (
                "64 parallel conjugation-map walks in μᵣ (zero modular inversions per step)"
              )}
            </span>
            {transferInfo && (
              <span className="inline-flex items-center gap-1 text-moss font-medium">
                <CheckCircle2 className="h-3 w-3" />
                paired in {transferInfo.transferMs}ms
              </span>
            )}
          </div>
          {(transferInfo || liveTrace) && (
            <div className="flex flex-wrap gap-x-5 gap-y-0.5 text-ink-muted">
              <span>
                g ={" "}
                {transferInfo
                  ? `0x${transferInfo.gReHex} + 0x${transferInfo.gImHex}·i`
                  : `${formatShortHex(liveTrace!.gTrace.value.re)} + ${formatShortHex(liveTrace!.gTrace.value.im)}·i`}
              </span>
              <span className="text-oxblood">
                h ={" "}
                {transferInfo
                  ? `0x${transferInfo.hReHex} + 0x${transferInfo.hImHex}·i`
                  : `${formatShortHex(liveTrace!.hTrace.value.re)} + ${formatShortHex(liveTrace!.hTrace.value.im)}·i`}
              </span>
              {solvedScalar && (
                <span className="text-moss font-medium">d = 0x{solvedScalar} ✓</span>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
