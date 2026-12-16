import { useEffect, useRef, useState } from "react";
import { Play, RotateCcw, Square, StepForward } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { getCanvasThemePalette, subscribeThemeChange } from "@/lib/solarTheme";
import {
  LIVE_8CHILD_GRAM,
  NODAL_TEACHING_EXAMPLES,
  TOY_BINARY_SEARCH_TRACE,
  TOY_SECRET_D,
  computeNodalPhasorSlice,
} from "@/lib/subexpTrace";

export type SubexpPlateKind = "halve" | "pinch" | "arrows" | "collapse";

interface SubexpPlateProps {
  kind: SubexpPlateKind;
  numeral: string;
  caption: string;
  ariaLabel: string;
  initialProgress?: number;
  onProgressChange?: (p: number) => void;
}

const DURATION_MS: Record<SubexpPlateKind, number> = {
  halve: 5200,
  pinch: 4800,
  arrows: 5400,
  collapse: 5000,
};

function easeInOut(x: number): number {
  const t = Math.max(0, Math.min(1, x));
  return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
}

/**
 * Engraved open-paper interactive specimen plate matching EcdlpTutorial's exact
 * style-guide grammar: Play / Step / Reset buttons, border-y bg-paper-lift canvas,
 * and a single .archival-range slider.
 */
export function SubexpInteractivePlate({
  kind,
  numeral,
  caption,
  ariaLabel,
  initialProgress = 0.78,
  onProgressChange,
}: SubexpPlateProps) {
  const [progress, setProgress] = useState<number>(initialProgress);
  const [playing, setPlaying] = useState<boolean>(false);
  const [themeRev, setThemeRev] = useState<number>(0);
  const [canvasW, setCanvasW] = useState<number>(520);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const startTimeRef = useRef<number>(0);
  const startProgRef = useRef<number>(0);

  useEffect(() => subscribeThemeChange(() => setThemeRev((n) => n + 1)), []);

  useEffect(() => {
    onProgressChange?.(progress);
  }, [progress, onProgressChange]);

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

  useEffect(() => {
    if (!playing) return;
    const reduced =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (reduced) {
      setProgress(1);
      setPlaying(false);
      return;
    }

    startTimeRef.current = performance.now();
    startProgRef.current = progress >= 0.99 ? 0 : progress;
    const dur = DURATION_MS[kind];
    let rafId = 0;

    const tick = (now: number) => {
      const p = startProgRef.current + (now - startTimeRef.current) / dur;
      if (p >= 1) {
        setProgress(1);
        setPlaying(false);
        return;
      }
      setProgress(p);
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [playing, kind]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const pal = getCanvasThemePalette();
    const compact = canvasW < 420;
    const cssW = Math.max(280, canvasW);
    const cssH = 296;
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

    const padX = compact ? 12 : 16;
    const mono = (sz: number, w = "400") => `${w} ${sz}px "IBM Plex Mono", monospace`;

    // -------------------------------------------------------------------------
    // PLATE I: BINARY SEARCH ("20 QUESTIONS") ON 19-POINT CURVE E/F_17
    // -------------------------------------------------------------------------
    if (kind === "halve") {
      const stepFloat = progress * TOY_BINARY_SEARCH_TRACE.length;
      const done = progress >= 0.96;
      const stepIdx = Math.min(TOY_BINARY_SEARCH_TRACE.length - 1, Math.floor(stepFloat));
      const subT = stepFloat - Math.floor(stepFloat);
      const row = TOY_BINARY_SEARCH_TRACE[stepIdx];
      const activeRange: readonly [number, number] = done ? [13, 14] : row.current;
      const testedRange: readonly [number, number] = row.testedHalf;
      const reveal = done || subT > 0.4;

      ctx.font = mono(11, "600");
      ctx.fillStyle = done ? pal.moss : pal.inkPrimary;
      ctx.textAlign = "left";
      ctx.fillText(
        done
          ? "Found d = 13  ([13]G = (16, 4) = Q)"
          : `Round ${stepIdx + 1}/5 · test [${testedRange[0]}, ${testedRange[1]}) in [${activeRange[0]}, ${activeRange[1]})`,
        padX,
        22
      );

      // 19 scalar markers along a clean hairline number track (zero heavy boxes)
      const cols = compact ? 10 : 19;
      const gap = 3;
      const cellW = (cssW - padX * 2 - gap * (cols - 1)) / cols;
      const cellH = compact ? 30 : 38;
      const topY = 38;

      for (let d = 0; d < 19; d++) {
        const r = Math.floor(d / cols);
        const c = d % cols;
        const x = padX + c * (cellW + gap);
        const y = topY + r * (cellH + gap);
        const inActive = d >= activeRange[0] && d < activeRange[1];
        const inTested = !done && d >= testedRange[0] && d < testedRange[1];
        const isHit = done && d === TOY_SECRET_D;

        if (isHit) {
          ctx.fillStyle = pal.moss + "28";
          ctx.fillRect(x, y, cellW, cellH);
          ctx.strokeStyle = pal.moss;
          ctx.lineWidth = 1.6;
          ctx.strokeRect(x, y, cellW, cellH);
        } else if (inTested) {
          const hitHalf = row.count === 1 && reveal;
          ctx.fillStyle = hitHalf ? pal.moss + "22" : pal.oxblood + "1c";
          ctx.fillRect(x, y, cellW, cellH);
          ctx.strokeStyle = hitHalf ? pal.moss : pal.oxblood;
          ctx.lineWidth = 1.4;
          ctx.strokeRect(x, y, cellW, cellH);
        } else if (inActive) {
          ctx.strokeStyle = pal.axisHairline;
          ctx.lineWidth = 1;
          ctx.strokeRect(x, y, cellW, cellH);
        } else {
          ctx.strokeStyle = pal.gridHairline;
          ctx.lineWidth = 0.75;
          ctx.strokeRect(x, y, cellW, cellH);
        }

        ctx.font = mono(11, isHit || inTested ? "600" : "400");
        ctx.fillStyle = isHit
          ? pal.moss
          : inTested
            ? row.count === 1 && reveal
              ? pal.moss
              : pal.oxblood
            : inActive
              ? pal.inkPrimary
              : pal.inkFaint;
        ctx.textAlign = "center";
        ctx.fillText(String(d), x + cellW / 2, y + cellH / 2 + 4);
      }

      // 5 horizontal narrowing spans beneath
      const funnelY = compact ? 118 : 98;
      const spanW = cssW - padX * 2;
      const barH = 24;
      const barGap = 8;

      TOY_BINARY_SEARCH_TRACE.forEach((tr, idx) => {
        const y = funnelY + idx * (barH + barGap);
        const reached = done || idx <= stepIdx;
        const isCur = !done && idx === stepIdx;

        ctx.fillStyle = pal.gridHairline;
        ctx.fillRect(padX, y, spanW, barH);

        if (reached) {
          const cx = padX + (tr.current[0] / 19) * spanW;
          const cw = ((tr.current[1] - tr.current[0]) / 19) * spanW;
          ctx.fillStyle = pal.axisHairline;
          ctx.fillRect(cx, y, cw, barH);

          const tx = padX + (tr.testedHalf[0] / 19) * spanW;
          const tw = ((tr.testedHalf[1] - tr.testedHalf[0]) / 19) * spanW;
          const showRes = done || idx < stepIdx || reveal;
          const found = showRes && tr.count === 1;
          ctx.fillStyle = found ? pal.moss + "42" : pal.oxblood + "32";
          ctx.fillRect(tx, y, tw, barH);
          ctx.strokeStyle = found ? pal.moss : pal.oxblood;
          ctx.lineWidth = isCur ? 1.4 : 0.9;
          ctx.strokeRect(tx, y, tw, barH);

          ctx.font = mono(11, isCur ? "600" : "400");
          ctx.fillStyle = found ? pal.moss : pal.inkPrimary;
          ctx.textAlign = "left";
          const line = showRes
            ? `[${tr.testedHalf[0]},${tr.testedHalf[1]}) -> count ${tr.count} -> keep [${tr.retained[0]},${tr.retained[1]})`
            : `testing [${tr.testedHalf[0]},${tr.testedHalf[1]})...`;
          ctx.fillText(line, padX + 6, y + 16);
        } else {
          ctx.font = mono(11);
          ctx.fillStyle = pal.inkFaint;
          ctx.textAlign = "left";
          ctx.fillText(`round ${idx + 1} · pending`, padX + 6, y + 16);
        }
      });

      ctx.font = mono(11);
      ctx.fillStyle = pal.inkFaint;
      ctx.textAlign = "left";
      ctx.fillText("Net zero-test: Ω = 0 on misses, Ω = 4 at d = 13 (mod 17)", padX, cssH - 12);
    }

    // -------------------------------------------------------------------------
    // PLATE II: PINCHING SMOOTH CURVE INTO CROSSING LOOP -> MULTIPLICATION
    // -------------------------------------------------------------------------
    if (kind === "pinch") {
      const morphT = easeInOut(Math.min(1, progress / 0.65));
      const sVal = Math.max(0, 1 - morphT);
      const pinched = sVal < 0.05;

      const splitX = Math.round(cssW * 0.54);
      const leftW = splitX - padX - 10;
      const topY = 38;
      const plotH = cssH - 68;

      ctx.font = mono(11, "600");
      ctx.fillStyle = pinched ? pal.oxblood : pal.inkPrimary;
      ctx.textAlign = "left";
      ctx.fillText(
        pinched ? "S = 0.00 · crossed loop (nodal curve)" : `S = ${sVal.toFixed(2)} · pinching curve`,
        padX,
        22
      );

      const xMin = -1.75;
      const xMax = 1.75;
      const yMin = -2.0;
      const yMax = 2.0;
      const mapX = (x: number) => padX + ((x - xMin) / (xMax - xMin)) * leftW;
      const mapY = (y: number) => topY + plotH - ((y - yMin) / (yMax - yMin)) * plotH;
      const rhs = (x: number, s: number) => (x - 0.15) * (x - 0.15) * (x + 1.45) + 0.55 * s;

      ctx.strokeStyle = pal.gridHairline;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padX, mapY(0));
      ctx.lineTo(padX + leftW, mapY(0));
      ctx.moveTo(mapX(0), topY);
      ctx.lineTo(mapX(0), topY + plotH);
      ctx.stroke();

      const drawCubic = (s: number, stroke: string, width: number, dashed = false) => {
        const N = 300;
        const up: Array<[number, number]> = [];
        const lo: Array<[number, number]> = [];
        let pX = xMin;
        let pV = rhs(pX, s);
        for (let i = 0; i <= N; i++) {
          const x = xMin + ((xMax - xMin) * i) / N;
          const v = rhs(x, s);
          if (i > 0 && pV < 0 && v >= 0) {
            let a = pX;
            let b = x;
            for (let k = 0; k < 14; k++) {
              const mid = 0.5 * (a + b);
              if (rhs(mid, s) < 0) a = mid;
              else b = mid;
            }
            const rx = mapX(b);
            const ry = mapY(0);
            up.push([rx, ry]);
            lo.push([rx, ry]);
          }
          if (v >= 0) {
            const y = Math.sqrt(v);
            if (y <= yMax) {
              up.push([mapX(x), mapY(y)]);
              lo.push([mapX(x), mapY(-y)]);
            }
          }
          pX = x;
          pV = v;
        }
        ctx.save();
        ctx.strokeStyle = stroke;
        ctx.lineWidth = width;
        if (dashed) ctx.setLineDash([4, 3]);
        for (const pts of [up, lo]) {
          if (pts.length < 2) continue;
          ctx.beginPath();
          ctx.moveTo(pts[0][0], pts[0][1]);
          for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
          ctx.stroke();
        }
        ctx.restore();
      };

      if (sVal < 0.92) drawCubic(1, pal.subtlePoint, 1.0, true);
      drawCubic(sVal, pinched ? pal.oxblood : pal.inkPrimary, 2.0, false);

      const tx = -0.68;
      const ty = Math.sqrt(Math.max(0, rhs(tx, sVal)));
      const t2x = 0.94;
      const t2y = Math.sqrt(Math.max(0, rhs(t2x, sVal)));

      ctx.save();
      ctx.strokeStyle = pal.ochre;
      ctx.lineWidth = 1.2;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(mapX(tx), mapY(ty));
      ctx.lineTo(mapX(t2x), mapY(t2y));
      ctx.stroke();
      ctx.restore();

      const dot = (x: number, y: number, col: string, lbl: string) => {
        ctx.beginPath();
        ctx.arc(x, y, 4.5, 0, Math.PI * 2);
        ctx.fillStyle = col;
        ctx.fill();
        ctx.strokeStyle = pal.paperBg;
        ctx.lineWidth = 1.4;
        ctx.stroke();
        ctx.font = mono(11, "600");
        ctx.fillStyle = col;
        ctx.textAlign = "center";
        ctx.fillText(lbl, x, y - 9);
      };
      dot(mapX(tx), mapY(ty), pal.moss, "T");
      dot(mapX(t2x), mapY(t2y), pal.oxblood, "2T");

      if (sVal < 0.45) {
        const nx = mapX(0.15);
        const ny = mapY(0);
        ctx.beginPath();
        ctx.arc(nx, ny, 4.5, 0, Math.PI * 2);
        ctx.fillStyle = pinched ? pal.oxblood : pal.ochre;
        ctx.fill();
      }

      // Divider
      ctx.strokeStyle = pal.gridHairline;
      ctx.beginPath();
      ctx.moveTo(splitX, 34);
      ctx.lineTo(splitX, cssH - 28);
      ctx.stroke();

      // Right pane: multiplicative mod-17 clock
      const rx = splitX + 10;
      const rw = cssW - rx - padX;
      const cx = rx + rw / 2;
      const cy = 148;
      const rad = Math.min(68, rw * 0.36);

      ctx.save();
      ctx.globalAlpha = 0.25 + 0.75 * morphT;

      ctx.font = mono(11, "600");
      ctx.fillStyle = pal.inkPrimary;
      ctx.textAlign = "center";
      ctx.fillText("mod 17 multiplication", cx, 22);

      ctx.strokeStyle = pal.axisHairline;
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.arc(cx, cy, rad, 0, Math.PI * 2);
      ctx.stroke();

      const pow3: number[] = [];
      let cur = 1;
      for (let k = 0; k < 16; k++) {
        pow3.push(cur);
        cur = (cur * 3) % 17;
      }
      const posOf = (u: number): [number, number] => {
        const idx = pow3.indexOf(u);
        const ang = -Math.PI / 2 + (idx / 16) * Math.PI * 2;
        return [cx + Math.cos(ang) * rad, cy + Math.sin(ang) * rad];
      };

      for (let k = 0; k < 16; k++) {
        const [px, py] = posOf(pow3[k]);
        ctx.beginPath();
        ctx.arc(px, py, 2.2, 0, Math.PI * 2);
        ctx.fillStyle = pal.subtlePoint;
        ctx.fill();
      }

      const hops = [
        { from: 1, to: 8, col: pal.moss, lbl: "u=8" },
        { from: 8, to: 13, col: pal.oxblood, lbl: "u=13" },
        { from: 13, to: 2, col: pal.ochre, lbl: "u=2" },
      ];
      hops.forEach((h, i) => {
        const hStart = 0.16 + i * 0.2;
        const frac = Math.max(0, Math.min(1, (progress - hStart) / 0.2));
        if (frac <= 0) return;
        const [x1, y1] = posOf(h.from);
        const [x2, y2] = posOf(h.to);
        ctx.strokeStyle = h.col;
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x1 + (x2 - x1) * frac, y1 + (y2 - y1) * frac);
        ctx.stroke();
        if (frac > 0.85) {
          ctx.beginPath();
          ctx.arc(x2, y2, 4.2, 0, Math.PI * 2);
          ctx.fillStyle = h.col;
          ctx.fill();
          ctx.font = mono(11, "600");
          ctx.fillStyle = h.col;
          ctx.textAlign = x2 >= cx ? "left" : "right";
          ctx.fillText(h.lbl, x2 + (x2 >= cx ? 7 : -7), y2 + 4);
        }
      });

      ctx.font = mono(11, "600");
      ctx.fillStyle = pal.moss;
      ctx.textAlign = "center";
      ctx.fillText(
        `${NODAL_TEACHING_EXAMPLES[0].u}×${NODAL_TEACHING_EXAMPLES[0].u}≡${NODAL_TEACHING_EXAMPLES[1].u} · ${NODAL_TEACHING_EXAMPLES[0].u}×${NODAL_TEACHING_EXAMPLES[1].u}≡${NODAL_TEACHING_EXAMPLES[2].u}`,
        cx,
        cssH - 34
      );
      ctx.restore();

      ctx.font = mono(11);
      ctx.fillStyle = pal.inkFaint;
      ctx.textAlign = "left";
      ctx.fillText("Real-plane sketch; formal series recover S = 1 before dividing", padX, cssH - 10);
    }

    // -------------------------------------------------------------------------
    // PLATE III: BELL-WEIGHTED SPINNING PHASE ARROWS & TIP-TO-TAIL SUM
    // -------------------------------------------------------------------------
    if (kind === "arrows") {
      const freqList = [1, 2, 5, 7] as const;
      const fIdx = Math.min(3, Math.floor(progress * 4));
      const activeH = freqList[fIdx];
      const localT = (progress * 4) % 1 || (progress >= 0.99 ? 1 : 0.05);
      const phasor = computeNodalPhasorSlice(3, 0, activeH, 2.4);
      const count = Math.max(1, Math.min(phasor.terms.length, Math.ceil(localT * phasor.terms.length + 0.25)));

      ctx.font = mono(11, "600");
      ctx.fillStyle = pal.inkPrimary;
      ctx.textAlign = "left";
      ctx.fillText(`Frequency h = ${activeH} · arrows spin and cancel`, padX, 22);

      const splitX = Math.round(cssW * 0.48);
      const leftCx = padX + (splitX - padX) / 2;
      const cy = 148;
      const rad = Math.min(78, (splitX - padX) * 0.37);

      ctx.save();
      ctx.strokeStyle = pal.axisHairline;
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.arc(leftCx, cy, rad, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();

      ctx.strokeStyle = pal.gridHairline;
      ctx.beginPath();
      ctx.moveTo(leftCx - rad - 10, cy);
      ctx.lineTo(leftCx + rad + 10, cy);
      ctx.moveTo(leftCx, cy - rad - 10);
      ctx.lineTo(leftCx, cy + rad + 10);
      ctx.stroke();

      phasor.terms.slice(0, count).forEach((t) => {
        const x2 = leftCx + t.re * rad;
        const y2 = cy - t.im * rad;
        const col = t.z === 0 ? pal.oxblood : t.z === 1 ? pal.moss : pal.ochre;
        ctx.strokeStyle = col;
        ctx.lineWidth = t.z === 0 || t.z === 1 ? 2.2 : 1.4;
        ctx.globalAlpha = Math.max(0.35, t.weight);
        ctx.beginPath();
        ctx.moveTo(leftCx, cy);
        ctx.lineTo(x2, y2);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(x2, y2, t.z === 0 || t.z === 1 ? 3.8 : 2.3, 0, Math.PI * 2);
        ctx.fillStyle = col;
        ctx.fill();
      });
      ctx.globalAlpha = 1;

      ctx.font = mono(11);
      ctx.fillStyle = pal.inkFaint;
      ctx.textAlign = "center";
      ctx.fillText("Bell-weighted arrows", leftCx, cssH - 14);

      // Divider
      ctx.strokeStyle = pal.gridHairline;
      ctx.beginPath();
      ctx.moveTo(splitX, 34);
      ctx.lineTo(splitX, cssH - 28);
      ctx.stroke();

      // Right: Tip-to-tail sum
      const rightL = splitX + 12;
      const rightW = cssW - rightL - padX;
      const ox = rightL + rightW * 0.46;
      const oy = cy;

      ctx.strokeStyle = pal.gridHairline;
      ctx.beginPath();
      ctx.moveTo(rightL, oy);
      ctx.lineTo(rightL + rightW, oy);
      ctx.moveTo(ox, 40);
      ctx.lineTo(ox, cssH - 34);
      ctx.stroke();

      const maxExt = Math.max(1.5, ...phasor.terms.map((t) => Math.max(Math.abs(t.cumRe), Math.abs(t.cumIm))));
      const sc = Math.min(58, (rightW * 0.42) / maxExt);
      let pRe = 0;
      let pIm = 0;
      let cRe = 0;
      let cIm = 0;
      phasor.terms.slice(0, count).forEach((t) => {
        ctx.strokeStyle = pal.ochre;
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.moveTo(ox + pRe * sc, oy - pIm * sc);
        ctx.lineTo(ox + t.cumRe * sc, oy - t.cumIm * sc);
        ctx.stroke();
        pRe = t.cumRe;
        pIm = t.cumIm;
        cRe = t.cumRe;
        cIm = t.cumIm;
      });

      ctx.strokeStyle = pal.oxblood;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(ox, oy);
      ctx.lineTo(ox + cRe * sc, oy - cIm * sc);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(ox + cRe * sc, oy - cIm * sc, 4.5, 0, Math.PI * 2);
      ctx.fillStyle = pal.oxblood;
      ctx.fill();

      ctx.font = mono(11, "600");
      ctx.fillStyle = pal.oxblood;
      ctx.textAlign = "center";
      ctx.fillText(`Tip-to-tail |S| = ${Math.hypot(cRe, cIm).toFixed(2)}`, rightL + rightW / 2, cssH - 14);
    }

    // -------------------------------------------------------------------------
    // PLATE IV: EXPONENTIAL TREE vs. SINGLE-CHILD GRAM COLLAPSE
    // -------------------------------------------------------------------------
    if (kind === "collapse") {
      const children = LIVE_8CHILD_GRAM.children;
      const maxMag = Math.max(...children.map((c) => c.mag));
      const lvl1T = Math.min(1, progress / 0.34);
      const lvl2T = Math.max(0, Math.min(1, (progress - 0.25) / 0.38));
      const scanT = Math.min(1, progress / 0.3);
      const diveT = Math.max(0, Math.min(1, (progress - 0.3) / 0.38));
      const recT = Math.max(0, Math.min(1, (progress - 0.68) / 0.28));

      const splitX = Math.round(cssW * 0.42);

      ctx.font = mono(11, "600");
      ctx.fillStyle = recT > 0.7 ? pal.moss : pal.inkPrimary;
      ctx.textAlign = "left";
      ctx.fillText(
        recT > 0.7 ? "1 branch replaces tree -> [13]G = Q ✓" : "Naive tree explodes vs. Gram follows 1 child",
        padX,
        22
      );

      // Left: naive 1 -> 8 -> 32 blowup
      const leftCx = padX + (splitX - padX - 8) / 2;
      const leftSpan = splitX - padX - 20;
      const y0 = 56;
      const y1 = 128;
      const y2 = 216;

      ctx.font = mono(11);
      ctx.fillStyle = pal.inkFaint;
      ctx.textAlign = "center";
      ctx.fillText("Naive: 8^k branches", leftCx, 42);

      for (let i = 0; i < 8; i++) {
        const x1 = leftCx - leftSpan / 2 + (i / 7) * leftSpan;
        ctx.strokeStyle = pal.oxblood + "55";
        ctx.lineWidth = 1.0;
        ctx.beginPath();
        ctx.moveTo(leftCx, y0);
        ctx.lineTo(leftCx + (x1 - leftCx) * lvl1T, y0 + (y1 - y0) * lvl1T);
        ctx.stroke();
        if (lvl2T > 0) {
          for (let j = 0; j < 4; j++) {
            const x2 = x1 + (j - 1.5) * (leftSpan / 28);
            ctx.strokeStyle = pal.oxblood + "33";
            ctx.beginPath();
            ctx.moveTo(x1, y1);
            ctx.lineTo(x1 + (x2 - x1) * lvl2T, y1 + (y2 - y1) * lvl2T);
            ctx.stroke();
          }
        }
      }
      ctx.beginPath();
      ctx.arc(leftCx, y0, 4.2, 0, Math.PI * 2);
      ctx.fillStyle = pal.inkPrimary;
      ctx.fill();

      ctx.font = mono(11);
      ctx.fillStyle = pal.oxblood;
      ctx.fillText("O(N) blowup", leftCx, cssH - 16);

      // Divider
      ctx.strokeStyle = pal.gridHairline;
      ctx.beginPath();
      ctx.moveTo(splitX, 34);
      ctx.lineTo(splitX, cssH - 22);
      ctx.stroke();

      // Right: 8 real Gram bars -> 1 oxblood descent line -> moss arcs
      const rx = splitX + 14;
      const rw = cssW - rx - padX;
      ctx.font = mono(11, "600");
      ctx.fillStyle = pal.moss;
      ctx.textAlign = "left";
      ctx.fillText("Gram: measure 8, follow 011", rx, 42);

      const barGap = 4;
      const barW = (rw - barGap * 7) / 8;
      const barBaseY = 120;
      const barMaxH = 54;
      let domCx = rx;

      children.forEach((ch, idx) => {
        const bx = rx + idx * (barW + barGap);
        const h = Math.max(5, (ch.mag / maxMag) * barMaxH * scanT);
        const isDom = ch.isDominant;
        if (isDom) domCx = bx + barW / 2;
        ctx.fillStyle = isDom ? pal.oxblood : recT > 0.2 ? pal.moss : pal.subtlePoint;
        ctx.fillRect(bx, barBaseY - h, barW, h);

        if (!compact || isDom || idx === 0 || idx === 7) {
          ctx.font = mono(11, isDom ? "600" : "400");
          ctx.fillStyle = isDom ? pal.oxblood : pal.inkFaint;
          ctx.textAlign = "center";
          ctx.fillText(ch.bits, bx + barW / 2, barBaseY + 14);
        }
      });

      const levels = [
        { y: barBaseY + 38, lbl: "σ" },
        { y: barBaseY + 72, lbl: "σ/2" },
        { y: barBaseY + 106, lbl: "σ/4" },
        { y: barBaseY + 140, lbl: "base" },
      ];
      if (diveT > 0) {
        const endY = levels[0].y + (levels[3].y - levels[0].y) * diveT;
        ctx.strokeStyle = pal.oxblood;
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.moveTo(domCx, barBaseY + 20);
        ctx.lineTo(domCx, endY);
        ctx.stroke();

        levels.forEach((lv, i) => {
          if (endY + 2 >= lv.y) {
            ctx.beginPath();
            ctx.arc(domCx, lv.y, i === 3 ? 4.8 : 3.5, 0, Math.PI * 2);
            ctx.fillStyle = i === 3 ? pal.moss : pal.oxblood;
            ctx.fill();
            ctx.font = mono(11, i === 3 ? "600" : "400");
            ctx.fillStyle = i === 3 ? pal.moss : pal.inkPrimary;
            ctx.textAlign = "left";
            ctx.fillText(lv.lbl, domCx + 10, lv.y + 4);
          }
        });
      }

      if (recT > 0) {
        ctx.save();
        ctx.strokeStyle = pal.moss;
        ctx.lineWidth = 1.25;
        ctx.globalAlpha = recT * 0.85;
        children.forEach((ch, idx) => {
          if (ch.isDominant) return;
          const bx = rx + idx * (barW + barGap) + barW / 2;
          ctx.beginPath();
          ctx.moveTo(domCx, barBaseY + 20);
          ctx.quadraticCurveTo((domCx + bx) / 2, barBaseY + 30, bx, barBaseY + 18);
          ctx.stroke();
        });
        ctx.restore();

        ctx.font = mono(11, "600");
        ctx.fillStyle = pal.moss;
        ctx.textAlign = "right";
        ctx.fillText("7 siblings recovered", rx + rw, cssH - 14);
      }
    }

    ctx.restore();
  }, [kind, progress, themeRev, canvasW]);

  const handlePlay = () => {
    if (playing) {
      setPlaying(false);
      return;
    }
    if (progress >= 0.98) setProgress(0);
    setPlaying(true);
  };

  const handleStep = () => {
    setPlaying(false);
    setProgress((p) => (p >= 0.95 ? 0.2 : Math.min(1, p + 0.22)));
  };

  const handleReset = () => {
    setPlaying(false);
    setProgress(0);
  };

  return (
    <div className="space-y-3">
      {/* Top plate header & Play/Step/Reset controls (exact EcdlpTutorial grammar) */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-baseline gap-x-2 text-xs">
          <span className="font-editorial italic text-ink-muted">Plate {numeral}</span>
          <span className="font-mono text-xs text-ink-secondary">{caption}</span>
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
                <span>Play</span>
              </>
            )}
          </Button>
          <Button variant="outline" size="sm" onClick={handleStep}>
            <StepForward className="h-3.5 w-3.5" />
            <span>Step</span>
          </Button>
          <Button variant="outline" size="sm" onClick={handleReset} aria-label={`Reset Plate ${numeral}`}>
            <RotateCcw className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>

      {/* Engraved open-paper canvas frame (identical to EcdlpTutorial Plates I-IV) */}
      <div ref={wrapRef} className="overflow-hidden border-y border-ink/18 bg-paper-lift">
        <canvas ref={canvasRef} className="block h-[296px] w-full" aria-label={ariaLabel} />
      </div>

      {/* Archival scrub slider (exact EcdlpTutorial pattern) */}
      <div className="flex items-center gap-3.5 pt-0.5">
        <label
          htmlFor={`subexp-plate-${kind}`}
          className="font-mono text-xs text-ink-subtle tabular shrink-0"
        >
          Frame <span className="text-oxblood font-medium">{Math.round(progress * 100)}%</span>
        </label>
        <input
          id={`subexp-plate-${kind}`}
          type="range"
          min={0}
          max={100}
          value={Math.round(progress * 100)}
          onChange={(e) => {
            setPlaying(false);
            setProgress(Number(e.target.value) / 100);
          }}
          className="archival-range flex-1"
        />
      </div>
    </div>
  );
}
