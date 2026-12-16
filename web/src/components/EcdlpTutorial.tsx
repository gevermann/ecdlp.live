import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router";
import { Play, RotateCcw, Shuffle, Square, StepForward } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Pow2, Sub, Sup } from "@/components/MathText";
import { cn } from "@/lib/format";
import {
  buildMovPlateData,
  MOV_PLATE_G,
  MOV_PLATE_P,
  MOV_PLATE_R,
} from "@/lib/movTrace";
import { getCanvasThemePalette, subscribeThemeChange } from "@/lib/solarTheme";

// ---------- 1. Continuous Curve over R: y^2 = x^3 - 3x + 4 ----------
const REAL_A = -3;
const REAL_B = 4;
const REAL_G: [number, number] = [-1.5, Math.sqrt((-1.5) ** 3 + REAL_A * -1.5 + REAL_B)];

interface RealStep {
  k: number;
  prev: [number, number] | null;
  point: [number, number];
  negPoint: [number, number] | null;
  slope: number | null;
  isDoubling: boolean;
}

function buildRealSteps(maxK: number): RealStep[] {
  const steps: RealStep[] = [
    { k: 1, prev: null, point: REAL_G, negPoint: null, slope: null, isDoubling: false },
  ];
  let cur = REAL_G;
  for (let k = 2; k <= maxK; k++) {
    const isDoubling = k === 2;
    const [x1, y1] = cur;
    const [x2, y2] = REAL_G;
    const lam = isDoubling
      ? (3 * x1 * x1 + REAL_A) / (2 * y1)
      : (y2 - y1) / (x2 - x1);
    const x3 = lam * lam - x1 - x2;
    const y3 = lam * (x1 - x3) - y1;
    steps.push({
      k,
      prev: cur,
      point: [x3, y3],
      negPoint: [x3, -y3],
      slope: lam,
      isDoubling,
    });
    cur = [x3, y3];
  }
  return steps;
}

// ---------- 2. Prime-order Finite-Field Curve over F_97 ----------
// y^2 ≡ x^3 - 3x + 6 (mod 97), exact prime order n = 107, G = (0, 43)
const F_P = 97;
const F_A = 94;
const F_B = 6;
const F_N = 107;
const F_G: [number, number] = [0, 43];

function fMod(v: number, m: number): number {
  const r = v % m;
  return r >= 0 ? r : r + m;
}

function fInv(a: number, m: number): number {
  let t = 0;
  let newt = 1;
  let r = m;
  let newr = fMod(a, m);
  while (newr !== 0) {
    const q = Math.floor(r / newr);
    [t, newt] = [newt, t - q * newt];
    [r, newr] = [newr, r - q * newr];
  }
  return t < 0 ? t + m : t;
}

type FPt = [number, number] | null;

function fAdd(p1: FPt, p2: FPt): FPt {
  if (!p1) return p2;
  if (!p2) return p1;
  const [x1, y1] = p1;
  const [x2, y2] = p2;
  if (x1 === x2) {
    if (fMod(y1 + y2, F_P) === 0) return null;
    const lam = fMod((3 * x1 * x1 + F_A) * fInv(2 * y1, F_P), F_P);
    const x3 = fMod(lam * lam - x1 - x2, F_P);
    const y3 = fMod(lam * (x1 - x3) - y1, F_P);
    return [x3, y3];
  }
  const lam = fMod((y2 - y1) * fInv(x2 - x1, F_P), F_P);
  const x3 = fMod(lam * lam - x1 - x2, F_P);
  const y3 = fMod(lam * (x1 - x3) - y1, F_P);
  return [x3, y3];
}

function fMul(pt: FPt, k: number): FPt {
  let s = fMod(k, F_N);
  let acc: FPt = null;
  let cur = pt;
  while (s > 0) {
    if (s & 1) acc = fAdd(acc, cur);
    cur = fAdd(cur, cur);
    s >>= 1;
  }
  return acc;
}

function enumerateF97Points(): [number, number][] {
  const pts: [number, number][] = [];
  for (let x = 0; x < F_P; x++) {
    const rhs = fMod(x * x * x + F_A * x + F_B, F_P);
    for (let y = 0; y < F_P; y++) {
      if (fMod(y * y, F_P) === rhs) {
        pts.push([x, y]);
      }
    }
  }
  return pts;
}

interface RhoStepResult {
  trail: { pt: [number, number]; a: number; b: number; step: number }[];
  collisionA: { pt: [number, number]; a: number; b: number; step: number };
  collisionB: { pt: [number, number]; a: number; b: number; step: number };
  recoveredD: number;
  aDiff: number;
  bDiff: number;
}

function runToyPollardRho(targetD: number, seedOffset: number): RhoStepResult {
  const q = fMul(F_G, targetD)!;
  const branches: { pt: [number, number]; alpha: number; beta: number }[] = [];
  for (let i = 0; i < 8; i++) {
    const alpha = fMod(7 * i + 5 + seedOffset * 3, F_N - 1) + 1;
    const beta = fMod(13 * i + 11 + seedOffset * 5, F_N - 1) + 1;
    const pt = fAdd(fMul(F_G, alpha), fMul(q, beta))!;
    branches.push({ pt, alpha, beta });
  }

  for (let attempt = 0; attempt < 25; attempt++) {
    let a = fMod(17 + attempt * 19 + seedOffset * 7, F_N - 1) + 1;
    let b = fMod(23 + attempt * 11 + seedOffset * 13, F_N - 1) + 1;
    let cur = fAdd(fMul(F_G, a), fMul(q, b))!;
    const seen = new Map<string, { pt: [number, number]; a: number; b: number; step: number }>();
    const trail: { pt: [number, number]; a: number; b: number; step: number }[] = [];

    for (let step = 0; step < 80; step++) {
      const key = `${cur[0]},${cur[1]}`;
      const rec = { pt: cur, a, b, step };
      const prev = seen.get(key);
      if (prev) {
        const bDiff = fMod(prev.b - b, F_N);
        const aDiff = fMod(a - prev.a, F_N);
        if (bDiff !== 0) {
          const recoveredD = fMod(aDiff * fInv(bDiff, F_N), F_N);
          if (recoveredD === targetD) {
            trail.push(rec);
            return {
              trail,
              collisionA: prev,
              collisionB: rec,
              recoveredD,
              aDiff,
              bDiff,
            };
          }
        }
        break;
      }
      seen.set(key, rec);
      trail.push(rec);
      const idx = cur[0] & 7;
      const br = branches[idx];
      const next = fAdd(cur, br.pt);
      if (!next) break;
      cur = next;
      a = fMod(a + br.alpha, F_N);
      b = fMod(b + br.beta, F_N);
    }
  }
  throw new Error("Toy Pollard's rho did not collide");
}

export function EcdlpTutorial() {
  const [stage, setStage] = useState<"real" | "field" | "rho" | "mov">("real");
  const [themeRev, setThemeRev] = useState<number>(0);

  useEffect(() => subscribeThemeChange(() => setThemeRev((n) => n + 1)), []);

  const realSteps = useMemo(() => buildRealSteps(6), []);
  const [realK, setRealK] = useState<number>(2);
  const realCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const allF97Points = useMemo(() => enumerateF97Points(), []);
  const f97Sequence = useMemo(() => {
    const seq: [number, number][] = [];
    let cur: FPt = F_G;
    for (let k = 1; k < F_N; k++) {
      seq.push(cur!);
      cur = fAdd(cur, F_G);
    }
    return seq;
  }, []);
  const [fieldD, setFieldD] = useState<number>(17);
  const [playingField, setPlayingField] = useState<boolean>(false);
  const fieldCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const [rhoTargetD, setRhoTargetD] = useState<number>(61);
  const [rhoSeed, setRhoSeed] = useState<number>(1);
  const rhoData = useMemo(() => runToyPollardRho(rhoTargetD, rhoSeed), [rhoTargetD, rhoSeed]);
  const [rhoStepCursor, setRhoStepCursor] = useState<number>(rhoData.trail.length - 1);
  const [playingRho, setPlayingRho] = useState<boolean>(false);
  const rhoCanvasRef = useRef<HTMLCanvasElement | null>(null);

  // Stage 4: Supersingular Tate pairing MOV transfer on E(F_283), r = 71
  const [movSecretD, setMovSecretD] = useState<number>(47);
  const [movSeed, setMovSeed] = useState<number>(1);
  const movData = useMemo(() => buildMovPlateData(movSecretD, movSeed), [movSecretD, movSeed]);
  // 0 = Curve & psi, 1..6 = Miller bits 1..6, 7 = f^(p-1), 8 = (f^(p-1))^4 in mu_71, 9 = Conjugate walk collision
  const [movCursor, setMovCursor] = useState<number>(8);
  const [playingMov, setPlayingMov] = useState<boolean>(false);
  const movCanvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    setMovCursor(8);
    setPlayingMov(false);
  }, [movData]);

  useEffect(() => {
    if (!playingMov || stage !== "mov") return;
    const id = window.setInterval(() => {
      setMovCursor((cur) => {
        if (cur >= 9) {
          setPlayingMov(false);
          return cur;
        }
        return cur + 1;
      });
    }, 620);
    return () => window.clearInterval(id);
  }, [playingMov, stage]);

  useEffect(() => {
    setRhoStepCursor(rhoData.trail.length - 1);
    setPlayingRho(false);
  }, [rhoData]);

  useEffect(() => {
    if (!playingField || stage !== "field") return;
    const id = window.setInterval(() => {
      setFieldD((d) => (d >= F_N - 1 ? 1 : d + 1));
    }, 340);
    return () => window.clearInterval(id);
  }, [playingField, stage]);

  useEffect(() => {
    if (!playingRho || stage !== "rho") return;
    const id = window.setInterval(() => {
      setRhoStepCursor((cur) => {
        if (cur >= rhoData.trail.length - 1) {
          setPlayingRho(false);
          return cur;
        }
        return cur + 1;
      });
    }, 240);
    return () => window.clearInterval(id);
  }, [playingRho, stage, rhoData.trail.length]);

  // Stage 1: Real curve chord-and-tangent on warm archival rag paper
  useEffect(() => {
    if (stage !== "real") return;
    const canvas = realCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(280, Math.floor(rect.width));
    const h = Math.max(260, Math.floor(rect.height));
    if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
    }

    ctx.save();
    ctx.scale(dpr, dpr);
    const pal = getCanvasThemePalette();
    ctx.fillStyle = pal.paperBg;
    ctx.fillRect(0, 0, w, h);

    const xMin = -2.6;
    const xMax = 4.6;
    const yMin = -8.8;
    const yMax = 8.8;
    const toX = (x: number) => ((x - xMin) / (xMax - xMin)) * w;
    const toY = (y: number) => h - ((y - yMin) / (yMax - yMin)) * h;

    ctx.strokeStyle = pal.gridHairline;
    ctx.lineWidth = 1;
    for (let gx = -2; gx <= 4; gx++) {
      const px = Math.round(toX(gx)) + 0.5;
      ctx.beginPath();
      ctx.moveTo(px, 0);
      ctx.lineTo(px, h);
      ctx.stroke();
    }
    for (let gy = -6; gy <= 6; gy += 2) {
      const py = Math.round(toY(gy)) + 0.5;
      ctx.beginPath();
      ctx.moveTo(0, py);
      ctx.lineTo(w, py);
      ctx.stroke();
    }

    ctx.strokeStyle = pal.axisHairline;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, Math.round(toY(0)) + 0.5);
    ctx.lineTo(w, Math.round(toY(0)) + 0.5);
    ctx.moveTo(Math.round(toX(0)) + 0.5, 0);
    ctx.lineTo(Math.round(toX(0)) + 0.5, h);
    ctx.stroke();

    const rootX = -2.195823345;
    ctx.strokeStyle = pal.inkPrimary;
    ctx.lineWidth = 1.75;
    for (const sign of [1, -1]) {
      ctx.beginPath();
      let started = false;
      for (let i = 0; i <= 400; i++) {
        const x = rootX + (i / 400) * (xMax - rootX);
        const rhs = x * x * x + REAL_A * x + REAL_B;
        if (rhs < 0) continue;
        const y = sign * Math.sqrt(rhs);
        const px = toX(x);
        const py = toY(y);
        if (!started) {
          ctx.moveTo(px, py);
          started = true;
        } else {
          ctx.lineTo(px, py);
        }
      }
      ctx.stroke();
    }

    const active = realSteps[realK - 1];

    if (active.prev && active.negPoint && active.slope !== null) {
      const [px1, py1] = active.prev;
      const m = active.slope;
      const yAtMin = py1 + m * (xMin - px1);
      const yAtMax = py1 + m * (xMax - px1);

      ctx.strokeStyle = `rgba(${pal.ochreRgb}, 0.85)`;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(toX(xMin), toY(yAtMin));
      ctx.lineTo(toX(xMax), toY(yAtMax));
      ctx.stroke();

      ctx.strokeStyle = pal.oxbloodStroke;
      ctx.lineWidth = 1.25;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(toX(active.negPoint[0]), toY(active.negPoint[1]));
      ctx.lineTo(toX(active.point[0]), toY(active.point[1]));
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.strokeStyle = pal.ochre;
      ctx.fillStyle = pal.paperBg;
      ctx.lineWidth = 1.75;
      ctx.beginPath();
      ctx.arc(toX(active.negPoint[0]), toY(active.negPoint[1]), 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = pal.ochre;
      ctx.font = '500 11px "IBM Plex Mono", monospace';
      const negLabel = `−${active.k}G`;
      const negW = ctx.measureText(negLabel).width;
      const negPx = toX(active.negPoint[0]);
      const negPy = toY(active.negPoint[1]);
      const negOnLeft = active.negPoint[0] > 2.0;
      const negX = negOnLeft
        ? Math.max(8, negPx - negW - 10)
        : Math.min(w - negW - 8, Math.max(8, negPx + 9));
      const negY = Math.min(
        h - 12,
        Math.max(16, negPy + (active.negPoint[1] > 0 ? -9 : 16))
      );
      ctx.fillText(negLabel, negX, negY);
    }

    for (let i = 0; i < realK - 1; i++) {
      const s = realSteps[i];
      const cx = toX(s.point[0]);
      const cy = toY(s.point[1]);
      const isG = s.k === 1;
      const isPrev = s.k === realK - 1;
      ctx.fillStyle = isG ? pal.moss : isPrev ? pal.ochre : pal.inkFaint;
      ctx.beginPath();
      ctx.arc(cx, cy, isG || isPrev ? 4.5 : 3, 0, Math.PI * 2);
      ctx.fill();

      if (isG || isPrev) {
        ctx.font = '500 11px "IBM Plex Mono", monospace';
        const ptLabel = isG ? "G" : `${s.k}G`;
        const ptX = Math.min(w - 30, Math.max(8, cx + 8));
        const ptY = Math.min(h - 12, Math.max(16, cy + (s.point[1] >= 0 ? -9 : 15)));
        ctx.fillText(ptLabel, ptX, ptY);
      }
    }

    const [ax, ay] = active.point;
    const acx = toX(ax);
    const acy = toY(ay);
    ctx.strokeStyle = pal.oxblood;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(acx, acy, 9, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = pal.oxblood;
    ctx.beginPath();
    ctx.arc(acx, acy, 4, 0, Math.PI * 2);
    ctx.fill();

    ctx.font = '500 11.5px "IBM Plex Mono", monospace';
    const label = active.k === 1 ? "G (k = 1)" : `${active.k}G`;
    const labelW = ctx.measureText(label).width;
    const placeLeft = ax > 2.0 || acx + 13 + labelW >= w - 8;
    const lx = placeLeft ? Math.max(8, acx - labelW - 14) : acx + 13;
    const ly = placeLeft
      ? Math.min(h - 12, Math.max(16, acy + (ay >= 0 ? -12 : 16)))
      : Math.min(h - 12, Math.max(16, acy + (ay >= 0 ? -11 : 18)));
    ctx.fillText(label, lx, ly);

    ctx.restore();
  }, [stage, realK, realSteps, themeRev]);

  // Stage 2: Finite-Field F_97 Scramble
  useEffect(() => {
    if (stage !== "field") return;
    const canvas = fieldCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(280, Math.floor(rect.width));
    const h = Math.max(260, Math.floor(rect.height));
    if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
    }

    ctx.save();
    ctx.scale(dpr, dpr);
    const pal = getCanvasThemePalette();
    ctx.fillStyle = pal.paperBg;
    ctx.fillRect(0, 0, w, h);

    const pad = 24;
    const pw = w - pad * 2;
    const ph = h - pad * 2;
    const toX = (x: number) => pad + (x / (F_P - 1)) * pw;
    const toY = (y: number) => pad + (1 - y / (F_P - 1)) * ph;

    ctx.strokeStyle = pal.frameBorder;
    ctx.lineWidth = 1;
    ctx.strokeRect(pad + 0.5, pad + 0.5, pw, ph);
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(pad, toY(F_P / 2));
    ctx.lineTo(w - pad, toY(F_P / 2));
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = pal.subtlePoint;
    for (const [x, y] of allF97Points) {
      ctx.fillRect(toX(x) - 1.5, toY(y) - 1.5, 3, 3);
    }

    const startIdx = Math.max(0, fieldD - 7);
    for (let i = startIdx; i < fieldD - 1; i++) {
      const [x1, y1] = f97Sequence[i];
      const [x2, y2] = f97Sequence[i + 1];
      const alpha = 0.2 + 0.65 * ((i - startIdx + 1) / Math.max(1, fieldD - startIdx));
      ctx.strokeStyle = `rgba(${pal.ochreRgb}, ${alpha})`;
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.moveTo(toX(x1), toY(y1));
      ctx.lineTo(toX(x2), toY(y2));
      ctx.stroke();

      ctx.fillStyle = `rgba(${pal.ochreRgb}, ${alpha})`;
      ctx.beginPath();
      ctx.arc(toX(x1), toY(y1), 2.5, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.fillStyle = pal.moss;
    ctx.beginPath();
    ctx.arc(toX(F_G[0]), toY(F_G[1]), 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.font = '500 11px "IBM Plex Mono", monospace';
    ctx.fillText("G", toX(F_G[0]) + 8, toY(F_G[1]) + 4);

    const [qx, qy] = f97Sequence[fieldD - 1];
    const qcx = toX(qx);
    const qcy = toY(qy);
    ctx.strokeStyle = pal.oxblood;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(qcx, qcy, 8.5, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = pal.oxblood;
    ctx.beginPath();
    ctx.arc(qcx, qcy, 3.5, 0, Math.PI * 2);
    ctx.fill();

    const lbl = `[${fieldD}]G = (${qx}, ${qy})`;
    ctx.font = '500 11px "IBM Plex Mono", monospace';
    const lblW = ctx.measureText(lbl).width;
    const lx = qcx + 12 + lblW < w - 10 ? qcx + 12 : Math.max(10, qcx - lblW - 12);
    const ly = qcy - 10 > 20 ? qcy - 10 : Math.min(h - 14, qcy + 20);
    ctx.fillStyle = pal.labelBg;
    ctx.fillRect(lx - 4, ly - 11, lblW + 8, 16);
    ctx.fillStyle = pal.oxblood;
    ctx.fillText(lbl, lx, ly);

    ctx.fillStyle = pal.inkFaint;
    ctx.font = '10px "IBM Plex Mono", monospace';
    ctx.fillText("0", pad - 12, h - pad + 4);
    ctx.fillText("x = 96", w - pad - 38, h - 7);
    ctx.fillText("y = 96", pad + 4, pad - 7);

    ctx.restore();
  }, [stage, fieldD, allF97Points, f97Sequence, themeRev]);

  // Stage 3: Pollard's Rho Birthday Collision on F_97
  useEffect(() => {
    if (stage !== "rho") return;
    const canvas = rhoCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(280, Math.floor(rect.width));
    const h = Math.max(260, Math.floor(rect.height));
    if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
    }

    ctx.save();
    ctx.scale(dpr, dpr);
    const pal = getCanvasThemePalette();
    ctx.fillStyle = pal.paperBg;
    ctx.fillRect(0, 0, w, h);

    const pad = 24;
    const pw = w - pad * 2;
    const ph = h - pad * 2;
    const toX = (x: number) => pad + (x / (F_P - 1)) * pw;
    const toY = (y: number) => pad + (1 - y / (F_P - 1)) * ph;

    ctx.strokeStyle = pal.frameBorder;
    ctx.lineWidth = 1;
    ctx.strokeRect(pad + 0.5, pad + 0.5, pw, ph);

    ctx.fillStyle = pal.subtlePointLight;
    for (const [x, y] of allF97Points) {
      ctx.fillRect(toX(x) - 1.5, toY(y) - 1.5, 3, 3);
    }

    const visible = rhoData.trail.slice(0, rhoStepCursor + 1);
    const collided = rhoStepCursor >= rhoData.trail.length - 1;

    for (let i = 0; i < visible.length - 1; i++) {
      const [x1, y1] = visible[i].pt;
      const [x2, y2] = visible[i + 1].pt;
      const inCycle = i >= rhoData.collisionA.step;
      ctx.strokeStyle = inCycle ? `rgba(${pal.ochreRgb}, 0.85)` : pal.mossStroke;
      ctx.lineWidth = inCycle ? 1.75 : 1.25;
      ctx.beginPath();
      ctx.moveTo(toX(x1), toY(y1));
      ctx.lineTo(toX(x2), toY(y2));
      ctx.stroke();
    }

    for (let i = 0; i < visible.length; i++) {
      const [x, y] = visible[i].pt;
      const inCycle = i >= rhoData.collisionA.step;
      ctx.fillStyle = inCycle ? pal.ochre : pal.moss;
      ctx.beginPath();
      ctx.arc(toX(x), toY(y), i === 0 ? 4 : 2.8, 0, Math.PI * 2);
      ctx.fill();
    }

    if (collided) {
      const [cx, cy] = rhoData.collisionB.pt;
      const px = toX(cx);
      const py = toY(cy);
      ctx.strokeStyle = pal.oxbloodCrosshair;
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(px, pad);
      ctx.lineTo(px, h - pad);
      ctx.moveTo(pad, py);
      ctx.lineTo(w - pad, py);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.strokeStyle = pal.oxblood;
      ctx.lineWidth = 1.75;
      ctx.beginPath();
      ctx.arc(px, py, 9, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = pal.oxblood;
      ctx.beginPath();
      ctx.arc(px, py, 3.5, 0, Math.PI * 2);
      ctx.fill();

      const lbl = `Collision · step ${rhoData.collisionB.step}`;
      ctx.font = '500 10.5px "IBM Plex Mono", monospace';
      const lblW = ctx.measureText(lbl).width;
      const lx = px + 12 + lblW < w - 10 ? px + 12 : Math.max(10, px - lblW - 14);
      const ly = py - 10 > 26 ? py - 10 : Math.min(h - 22, py + 22);
      ctx.fillStyle = pal.labelBg;
      ctx.fillRect(lx - 5, ly - 12, lblW + 10, 17);
      ctx.strokeStyle = pal.oxbloodStroke;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(lx - 5, ly + 5);
      ctx.lineTo(lx + lblW + 5, ly + 5);
      ctx.stroke();
      ctx.fillStyle = pal.oxblood;
      ctx.fillText(lbl, lx, ly);
    }

    ctx.font = '10px "IBM Plex Mono", monospace';
    const legend: [string, string][] = [
      [pal.moss, "tail"],
      [pal.ochre, "cycle"],
      [pal.oxblood, "collision"],
    ];
    let legX = pad + 4;
    const legY = h - 7;
    for (const [color, text] of legend) {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(legX, legY - 3.5, 2.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = pal.inkFaint;
      ctx.fillText(text, legX + 7, legY);
      legX += 7 + ctx.measureText(text).width + 16;
    }
    ctx.restore();
  }, [stage, rhoData, rhoStepCursor, allF97Points, themeRev]);

  // Stage 4: Tate pairing MOV transfer on E(F_283): y^2 = x^3 + x (r = 71) -> mu_71 subset F_{283^2}*
  useEffect(() => {
    if (stage !== "mov") return;
    const canvas = movCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(320, Math.floor(rect.width));
    const h = Math.max(260, Math.floor(rect.height));
    if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
    }

    ctx.save();
    ctx.scale(dpr, dpr);
    const pal = getCanvasThemePalette();
    ctx.fillStyle = pal.paperBg;
    ctx.fillRect(0, 0, w, h);

    const pNum = Number(MOV_PLATE_P);
    const isNarrow = w < 520;
    const padX = isNarrow ? 10 : 14;
    const topY = 26;
    const botY = h - 22;
    const plotH = botY - topY;
    const bridgeW = isNarrow ? 50 : 76;
    const paneW = Math.floor((w - padX * 2 - bridgeW) / 2);
    const leftX = padX;
    const rightX = padX + paneW + bridgeW;

    const drawPane = (ox: number, title: string, xLbl: string, yLbl: string) => {
      ctx.strokeStyle = pal.gridHairline;
      ctx.lineWidth = 1;
      for (let i = 1; i < 4; i++) {
        const gx = Math.round(ox + (paneW / 4) * i) + 0.5;
        ctx.beginPath();
        ctx.moveTo(gx, topY);
        ctx.lineTo(gx, botY);
        ctx.stroke();
        const gy = Math.round(topY + (plotH / 4) * i) + 0.5;
        ctx.beginPath();
        ctx.moveTo(ox, gy);
        ctx.lineTo(ox + paneW, gy);
        ctx.stroke();
      }
      ctx.strokeStyle = pal.frameBorder;
      ctx.strokeRect(ox + 0.5, topY + 0.5, paneW - 1, plotH - 1);

      ctx.fillStyle = pal.inkPrimary;
      ctx.font = '600 10.5px "Archivo", sans-serif';
      ctx.fillText(title, ox + 2, topY - 8);
      ctx.fillStyle = pal.inkFaint;
      ctx.font = '9.5px "IBM Plex Mono", monospace';
      ctx.fillText(yLbl, ox + 4, botY + 13);
      ctx.fillText(xLbl, ox + paneW - ctx.measureText(xLbl).width - 4, botY + 13);
    };

    drawPane(leftX, "E(𝔽₂₈₃)[71]: y² = x³ + x", "x ∈ [0,282]", "y");
    drawPane(rightX, "μ₇₁ ⊂ 𝔽₂₈₃²* (norm 1)", "Re", "Im");

    const mapL = (x: bigint, y: bigint): [number, number] => [
      leftX + 8 + (Number(x) / pNum) * (paneW - 16),
      botY - 8 - (Number(y) / pNum) * (plotH - 16),
    ];
    const mapR = (re: bigint, im: bigint): [number, number] => [
      rightX + 8 + (Number(re) / pNum) * (paneW - 16),
      botY - 8 - (Number(im) / pNum) * (plotH - 16),
    ];

    // Plot all 70 subgroup points of E(F_283)[71] and all 70 elements of mu_71
    ctx.fillStyle = pal.subtlePoint;
    for (const pt of movData.allG1Points) {
      const [px, py] = mapL(pt.x, pt.y);
      ctx.beginPath();
      ctx.arc(px, py, 1.9, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = movCursor >= 8 ? pal.mossStroke : pal.subtlePointLight;
    for (const el of movData.allMuRPoints) {
      const [px, py] = mapR(el.re, el.im);
      ctx.beginPath();
      ctx.arc(px, py, movCursor >= 8 ? 2.1 : 1.7, 0, Math.PI * 2);
      ctx.fill();
    }

    // Conjugation fold line Im = p/2 on right pane
    const foldY = Math.round(topY + plotH / 2) + 0.5;
    ctx.save();
    ctx.strokeStyle = pal.ochre;
    ctx.globalAlpha = movCursor === 9 ? 0.62 : 0.28;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(rightX + 2, foldY);
    ctx.lineTo(rightX + paneW - 2, foldY);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = pal.ochre;
    ctx.globalAlpha = movCursor === 9 ? 0.9 : 0.5;
    ctx.font = '500 9px "IBM Plex Mono", monospace';
    ctx.fillText("z ↔ z̄", rightX + paneW - 36, foldY - 4);
    ctx.restore();

    // Center pairing arcs
    const midX = leftX + paneW + bridgeW / 2;
    const drawArc = (yPos: number, color: string, alpha: number) => {
      ctx.save();
      ctx.strokeStyle = color;
      ctx.globalAlpha = alpha;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(leftX + paneW + 3, yPos);
      ctx.lineTo(rightX - 6, yPos);
      ctx.stroke();
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(rightX - 2, yPos);
      ctx.lineTo(rightX - 8, yPos - 3.5);
      ctx.lineTo(rightX - 8, yPos + 3.5);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    };
    drawArc(topY + plotH * 0.34, pal.moss, movCursor >= 1 ? 0.72 : 0.35);
    drawArc(topY + plotH * 0.66, pal.oxblood, movCursor >= 1 ? 0.85 : 0.45);

    ctx.save();
    ctx.fillStyle = pal.paperBg;
    ctx.fillRect(midX - 24, topY + plotH / 2 - 16, 48, 32);
    ctx.textAlign = "center";
    ctx.fillStyle = pal.oxblood;
    ctx.font = 'italic 500 11px "Newsreader", Georgia, serif';
    ctx.fillText("e(·,G₁)", midX, topY + plotH / 2 - 2);
    ctx.fillStyle = pal.inkFaint;
    ctx.font = '500 9px "IBM Plex Mono", monospace';
    const bTag =
      movCursor === 0
        ? "ψ lift"
        : movCursor <= 6
          ? `bit ${movCursor}/6`
          : movCursor === 7
            ? "f^(p-1)"
            : movCursor === 8
              ? "(·)⁴"
              : "d=" + movData.secretD;
    ctx.fillText(bTag, midX, topY + plotH / 2 + 11);
    ctx.restore();

    const drawTaggedDot = (
      pt: [number, number],
      color: string,
      label: string,
      paneRight: number,
      hollow = false
    ) => {
      ctx.save();
      if (hollow) {
        ctx.fillStyle = pal.paperBg;
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.7;
        ctx.beginPath();
        ctx.arc(pt[0], pt[1], 4.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      } else {
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(pt[0], pt[1], 4.4, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.font = '600 10px "IBM Plex Mono", monospace';
      const tw = ctx.measureText(label).width;
      const lx = pt[0] + 8 + tw < paneRight ? pt[0] + 8 : pt[0] - 8 - tw;
      const ly = Math.max(topY + 12, pt[1] - 4);
      ctx.fillStyle = pal.labelBg;
      ctx.fillRect(lx - 2, ly - 10, tw + 4, 12);
      ctx.fillStyle = color;
      ctx.fillText(label, lx, ly);
      ctx.restore();
    };

    const gC = mapL(MOV_PLATE_G.x, MOV_PLATE_G.y);
    const qC = mapL(movData.qPt.x, movData.qPt.y);
    const psiC = mapL(movData.hTrace.distortedQx, movData.hTrace.distortedQy);
    const gGt = mapR(movData.gTrace.value.re, movData.gTrace.value.im);
    const hGt = mapR(movData.hTrace.value.re, movData.hTrace.value.im);

    // Left pane: distortion vector or Miller steps T_k
    if (movCursor === 0) {
      ctx.save();
      ctx.strokeStyle = pal.ochre;
      ctx.setLineDash([3, 3]);
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.moveTo(gC[0], gC[1]);
      ctx.lineTo(psiC[0], psiC[1]);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
      drawTaggedDot(psiC, pal.ochre, "ψ(G₁)", leftX + paneW - 4, true);
    } else if (movCursor >= 1 && movCursor <= 6) {
      const steps = movData.hTrace.steps;
      let prevP: [number, number] | null = qC;
      for (let i = 0; i < movCursor; i++) {
        const st = steps[i];
        const nextP = st.tAfter ? mapL(st.tAfter.x, st.tAfter.y) : null;
        if (prevP && nextP) {
          ctx.strokeStyle = i === movCursor - 1 ? pal.oxblood : `rgba(${pal.walkRgb}, 0.24)`;
          ctx.lineWidth = i === movCursor - 1 ? 1.5 : 0.9;
          ctx.beginPath();
          ctx.moveTo(prevP[0], prevP[1]);
          ctx.lineTo(nextP[0], nextP[1]);
          ctx.stroke();
        }
        prevP = nextP;
      }
      const curT = steps[movCursor - 1].tAfter;
      if (curT) {
        drawTaggedDot(mapL(curT.x, curT.y), pal.ochre, `T[${movCursor}]`, leftX + paneW - 4);
      }
    }
    drawTaggedDot(gC, pal.moss, "G₁", leftX + paneW - 4);
    drawTaggedDot(qC, pal.oxblood, "Q", leftX + paneW - 4);

    // Right pane by movCursor
    if (movCursor === 0) {
      drawTaggedDot(gGt, pal.moss, "g", rightX + paneW - 4, true);
      drawTaggedDot(hGt, pal.oxblood, "h", rightX + paneW - 4, true);
    } else if (movCursor >= 1 && movCursor <= 6) {
      const steps = movData.hTrace.steps;
      for (let i = 0; i < movCursor; i++) {
        const pt = mapR(steps[i].fAfter.re, steps[i].fAfter.im);
        if (i > 0) {
          const prev = mapR(steps[i - 1].fAfter.re, steps[i - 1].fAfter.im);
          ctx.strokeStyle = i === movCursor - 1 ? pal.oxblood : `rgba(${pal.walkRgb}, 0.28)`;
          ctx.lineWidth = i === movCursor - 1 ? 1.5 : 1;
          ctx.beginPath();
          ctx.moveTo(prev[0], prev[1]);
          ctx.lineTo(pt[0], pt[1]);
          ctx.stroke();
        }
        ctx.fillStyle = i === movCursor - 1 ? pal.oxblood : pal.ochre;
        ctx.beginPath();
        ctx.arc(pt[0], pt[1], i === movCursor - 1 ? 4.3 : 2.5, 0, Math.PI * 2);
        ctx.fill();
      }
      const curF = steps[movCursor - 1].fAfter;
      drawTaggedDot(mapR(curF.re, curF.im), pal.oxblood, `f[${movCursor}]`, rightX + paneW - 4);
    } else if (movCursor === 7 || movCursor === 8) {
      const fRaw = mapR(movData.hTrace.fRaw.re, movData.hTrace.fRaw.im);
      const fEasy = mapR(movData.hTrace.fEasy.re, movData.hTrace.fEasy.im);
      ctx.save();
      ctx.setLineDash([4, 3]);
      ctx.strokeStyle = pal.ochre;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(fRaw[0], fRaw[1]);
      ctx.lineTo(fEasy[0], fEasy[1]);
      ctx.stroke();
      if (movCursor === 8) {
        ctx.strokeStyle = pal.oxblood;
        ctx.beginPath();
        ctx.moveTo(fEasy[0], fEasy[1]);
        ctx.lineTo(hGt[0], hGt[1]);
        ctx.stroke();
      }
      ctx.setLineDash([]);
      ctx.restore();
      drawTaggedDot(fRaw, pal.inkFaint, "f₆", rightX + paneW - 4, true);
      drawTaggedDot(fEasy, pal.ochre, "f^(p-1)", rightX + paneW - 4, movCursor === 8);
      if (movCursor === 8) {
        drawTaggedDot(gGt, pal.moss, "g", rightX + paneW - 4);
        drawTaggedDot(hGt, pal.oxblood, "h=g^d", rightX + paneW - 4);
      }
    } else if (movCursor === 9) {
      const trail = movData.gtWalk.trail;
      for (let i = 1; i < trail.length; i++) {
        const a = mapR(trail[i - 1].val.re, trail[i - 1].val.im);
        const b = mapR(trail[i].val.re, trail[i].val.im);
        ctx.strokeStyle =
          i === trail.length - 1 ? pal.oxblood : `rgba(${pal.walkRgb}, ${0.18 + 0.42 * (i / trail.length)})`;
        ctx.lineWidth = i === trail.length - 1 ? 1.6 : 1;
        ctx.beginPath();
        ctx.moveTo(a[0], a[1]);
        ctx.lineTo(b[0], b[1]);
        ctx.stroke();
      }
      for (let i = 0; i < trail.length; i++) {
        const pt = mapR(trail[i].val.re, trail[i].val.im);
        ctx.fillStyle = i === trail.length - 1 ? pal.oxblood : pal.ochre;
        ctx.beginPath();
        ctx.arc(pt[0], pt[1], i === trail.length - 1 ? 4.4 : 2.3, 0, Math.PI * 2);
        ctx.fill();
      }
      const colPt = mapR(movData.gtWalk.collisionB.val.re, movData.gtWalk.collisionB.val.im);
      ctx.strokeStyle = pal.oxblood;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(colPt[0], colPt[1], 8, 0, Math.PI * 2);
      ctx.stroke();
      drawTaggedDot(gGt, pal.moss, "g", rightX + paneW - 4, true);
      drawTaggedDot(hGt, pal.oxblood, "h", rightX + paneW - 4, true);
    }

    ctx.restore();
  }, [stage, movCursor, movData, themeRev]);

  const activeReal = realSteps[realK - 1];
  const activeFieldPt = f97Sequence[fieldD - 1];
  const rhoReachedCollision = rhoStepCursor >= rhoData.trail.length - 1;

  return (
    <section id="ecdlp-tutorial" className="space-y-6 scroll-mt-20">
      <div className="space-y-4">
        <div className="max-w-[70ch] space-y-1.5">
          <h2 className="font-editorial text-[22px] font-medium tracking-[-0.015em] text-ink leading-tight">
            The elliptic curve group law &amp; discrete logarithm
          </h2>
          <p className="text-sm leading-relaxed text-ink-body">
            In a prime-order elliptic curve subgroup of order{" "}
            <code className="font-mono text-xs text-ink">N</code>, scalar multiplication{" "}
            <code className="font-mono text-xs text-ink">d ↦ [d]G</code> acts as a candidate
            one-way function: computing{" "}
            <code className="font-mono text-xs text-ink">Q = [d]G</code> takes at most{" "}
            <code className="font-mono text-xs text-ink">
              2⌊log<Sub>2</Sub> N⌋
            </code>{" "}
            group operations by double-and-add, while recovering{" "}
            <code className="font-mono text-xs text-ink">d</code> from{" "}
            <code className="font-mono text-xs text-ink">G</code> and{" "}
            <code className="font-mono text-xs text-ink">Q</code> requires{" "}
            <code className="font-mono text-xs text-oxblood">O(√N)</code> operations in generic
            groups (remaining the fastest practical classical attack on 64–521-bit curves; for Dec
            2026’s non-generic{" "}
            <Link to="/subexponential" className="editorial-link text-oxblood">
              L<Sub>q</Sub>[1/2] visual demo →
            </Link>
            ).
          </p>
        </div>

        {/* Plate switcher: single-row hairline track so active oxblood underline never wraps on mobile */}
        <div
          role="tablist"
          aria-label="ECDLP visual plates"
          className="flex flex-nowrap items-center gap-x-5 sm:gap-x-6 overflow-x-auto max-w-full border-b border-ink/12 text-xs sm:text-sm [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {(
            [
              ["real", "I.", "Chord-and-tangent over ℝ"],
              [
                "field",
                "II.",
                <>
                  Finite-field lattice over 𝔽<Sub>97</Sub>
                </>,
              ],
              ["rho", "III.", "Pollard’s ρ collision walk"],
              ["mov", "IV.", "Tate pairing transfer (MOV)"],
            ] as const
          ).map(([id, numeral, label]) => (
            <button
              key={id}
              role="tab"
              type="button"
              aria-selected={stage === id}
              onClick={() => {
                setStage(id);
                setPlayingField(false);
                setPlayingRho(false);
                setPlayingMov(false);
              }}
              className={cn(
                "inline-flex items-baseline gap-1.5 pb-2 -mb-px border-b-2 transition-colors cursor-pointer whitespace-nowrap shrink-0",
                stage === id
                  ? "border-oxblood text-ink font-medium"
                  : "border-transparent text-ink-secondary hover:text-ink"
              )}
            >
              <span className="font-editorial italic text-oxblood/90">{numeral}</span>
              <span>{label}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-start">
        {/* Engraved interactive specimen plate — open top/bottom hairlines, zero SaaS card box */}
        <div className="lg:col-span-7 space-y-3">
          {stage === "real" && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-baseline gap-x-2 text-xs">
                  <span className="font-editorial italic text-ink-muted">Plate I</span>
                  <span className="font-mono text-xs text-ink-secondary">
                    E(ℝ): y<Sup>2</Sup> = x<Sup>3</Sup> − 3x + 4 · G = (−1.50, 2.26)
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setRealK((k) => (k >= 6 ? 1 : k + 1))}
                  >
                    <StepForward className="h-3.5 w-3.5" />
                    <span>{realK >= 6 ? "Reset to G" : `Add G → ${realK + 1}G`}</span>
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => setRealK(1)} aria-label="Reset">
                    <RotateCcw className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>

              <div className="overflow-hidden border-y border-ink/18 bg-paper-lift">
                <canvas
                  ref={realCanvasRef}
                  className="block h-[296px] w-full"
                  aria-label="Continuous elliptic curve chord-and-tangent point addition diagram"
                />
              </div>

              <div className="flex items-center gap-3.5 pt-0.5">
                <label htmlFor="real-k-slider" className="font-mono text-xs text-ink-subtle tabular shrink-0">
                  Scalar k = <span className="text-oxblood font-medium">{realK}</span>
                </label>
                <input
                  id="real-k-slider"
                  type="range"
                  min={1}
                  max={6}
                  value={realK}
                  onChange={(e) => setRealK(Number(e.target.value))}
                  className="archival-range flex-1"
                />
              </div>
            </>
          )}

          {stage === "field" && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-baseline gap-x-2 text-xs">
                  <span className="font-editorial italic text-ink-muted">Plate II</span>
                  <span className="font-mono text-xs text-ink-secondary">
                    E(𝔽<Sub>97</Sub>): y<Sup>2</Sup> ≡ x<Sup>3</Sup> − 3x + 6 · n = 107
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <Button
                    variant={playingField ? "danger" : "primary"}
                    size="sm"
                    className="px-2.5"
                    onClick={() => setPlayingField((p) => !p)}
                  >
                    {playingField ? (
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
                  <Button
                    variant="outline"
                    size="sm"
                    className="px-2.5"
                    onClick={() => {
                      setPlayingField(false);
                      setFieldD((d) => (d >= F_N - 1 ? 1 : d + 1));
                    }}
                  >
                    <StepForward className="h-3.5 w-3.5" />
                    <span>+G</span>
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="px-2"
                    onClick={() => {
                      setPlayingField(false);
                      setFieldD(Math.floor(Math.random() * (F_N - 2)) + 2);
                    }}
                  >
                    <Shuffle className="h-3.5 w-3.5" />
                    <span>Random</span>
                  </Button>
                </div>
              </div>

              <div className="overflow-hidden border-y border-ink/18 bg-paper-lift">
                <canvas
                  ref={fieldCanvasRef}
                  className="block h-[296px] w-full"
                  aria-label="Finite field F_97 elliptic curve scalar multiplication lattice"
                />
              </div>

              <div className="flex items-center gap-3.5 pt-0.5">
                <label htmlFor="field-d-slider" className="font-mono text-xs text-ink-subtle tabular shrink-0">
                  Secret d = <span className="text-oxblood font-medium">{fieldD}</span> / 106
                </label>
                <input
                  id="field-d-slider"
                  type="range"
                  min={1}
                  max={F_N - 1}
                  value={fieldD}
                  onChange={(e) => {
                    setPlayingField(false);
                    setFieldD(Number(e.target.value));
                  }}
                  className="archival-range flex-1"
                />
              </div>
            </>
          )}

          {stage === "rho" && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-baseline gap-x-2 text-xs">
                  <span className="font-editorial italic text-ink-muted">Plate III</span>
                  <span className="font-mono text-xs text-ink-secondary">
                    Q = [{rhoTargetD}]G on E(𝔽<Sub>97</Sub>) · √(πn/2) ≈ 13 steps
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <Button
                    variant={playingRho ? "danger" : "primary"}
                    size="sm"
                    onClick={() => {
                      if (playingRho) {
                        setPlayingRho(false);
                      } else {
                        setRhoStepCursor(0);
                        setPlayingRho(true);
                      }
                    }}
                  >
                    {playingRho ? (
                      <>
                        <Square className="h-3 w-3" />
                        <span>Pause</span>
                      </>
                    ) : (
                      <>
                        <Play className="h-3 w-3 fill-current" />
                        <span>Replay walk</span>
                      </>
                    )}
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setRhoTargetD(Math.floor(Math.random() * (F_N - 3)) + 2);
                      setRhoSeed((s) => s + 1);
                    }}
                  >
                    <Shuffle className="h-3.5 w-3.5" />
                    <span>New secret</span>
                  </Button>
                </div>
              </div>

              <div className="overflow-hidden border-y border-ink/18 bg-paper-lift">
                <canvas
                  ref={rhoCanvasRef}
                  className="block h-[296px] w-full"
                  aria-label="Pollard's rho birthday collision trajectory on F_97"
                />
              </div>

              <div className="flex items-center gap-3.5 pt-0.5">
                <label htmlFor="rho-step-slider" className="font-mono text-xs text-ink-subtle tabular shrink-0">
                  Step <span className="text-oxblood font-medium">{rhoStepCursor}</span> /{" "}
                  {rhoData.trail.length - 1}
                </label>
                <input
                  id="rho-step-slider"
                  type="range"
                  min={0}
                  max={rhoData.trail.length - 1}
                  value={rhoStepCursor}
                  onChange={(e) => {
                    setPlayingRho(false);
                    setRhoStepCursor(Number(e.target.value));
                  }}
                  className="archival-range flex-1"
                />
              </div>
            </>
          )}

          {stage === "mov" && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-baseline gap-x-2 text-xs">
                  <span className="font-editorial italic text-ink-muted">Plate IV</span>
                  <span className="font-mono text-xs text-ink-secondary">
                    Q = [{movSecretD}]G<Sub>1</Sub> on E(𝔽<Sub>283</Sub>) · r = 71
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <Button
                    variant={playingMov ? "danger" : "primary"}
                    size="sm"
                    onClick={() => {
                      if (playingMov) {
                        setPlayingMov(false);
                      } else {
                        setMovCursor(0);
                        setPlayingMov(true);
                      }
                    }}
                  >
                    {playingMov ? (
                      <>
                        <Square className="h-3 w-3" />
                        <span>Pause</span>
                      </>
                    ) : (
                      <>
                        <Play className="h-3 w-3 fill-current" />
                        <span>Replay MOV</span>
                      </>
                    )}
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setMovSecretD(Math.floor(Math.random() * 68) + 2);
                      setMovSeed((s) => s + 1);
                    }}
                  >
                    <Shuffle className="h-3.5 w-3.5" />
                    <span>New secret</span>
                  </Button>
                </div>
              </div>

              <div className="overflow-hidden border-y border-ink/18 bg-paper-lift">
                <canvas
                  ref={movCanvasRef}
                  className="block h-[296px] w-full"
                  aria-label="Interactive Tate pairing MOV transfer from E(F_283) into mu_71 in F_{283^2}*"
                />
              </div>

              <div className="flex items-center gap-3.5 pt-0.5">
                <label htmlFor="mov-stage-slider" className="font-mono text-xs text-ink-subtle tabular shrink-0">
                  Stage <span className="text-oxblood font-medium">{movCursor}</span> / 9
                  <span className="ml-2 text-ink-faint">
                    {movCursor === 0
                      ? "Curve & ψ"
                      : movCursor <= 6
                        ? `Miller bit ${movCursor}/6`
                        : movCursor === 7
                          ? (
                              <>
                                f<Sup>p−1</Sup>
                              </>
                            )
                          : movCursor === 8
                            ? (
                                <>
                                  μ<Sub>71</Sub> transfer
                                </>
                              )
                            : "d recovered"}
                  </span>
                </label>
                <input
                  id="mov-stage-slider"
                  type="range"
                  min={0}
                  max={9}
                  value={movCursor}
                  onChange={(e) => {
                    setPlayingMov(false);
                    setMovCursor(Number(e.target.value));
                  }}
                  className="archival-range flex-1"
                />
              </div>
            </>
          )}
        </div>

        {/* Cryptographically precise monograph commentary */}
        <div className="lg:col-span-5 flex flex-col justify-between gap-6 lg:pt-7">
          {stage === "real" && (
            <div className="space-y-4">
              <h3 className="font-editorial italic text-base font-medium tracking-[-0.01em] text-ink leading-snug">
                The chord-and-tangent group law
              </h3>
              <p className="text-sm leading-[1.68] text-ink-body">
                Over the reals, the points of a smooth Weierstrass curve{" "}
                <code className="font-mono text-xs text-ink">
                  E: y<Sup>2</Sup> = x<Sup>3</Sup> + ax + b
                </code>{" "}
                together with the point at infinity <code className="font-mono text-xs text-ink">𝒪</code> form an
                abelian group. For non-inverse points, the secant through{" "}
                <code className="font-mono text-xs text-ink">P</code> and{" "}
                <code className="font-mono text-xs text-ink">Q</code> (or the tangent when{" "}
                <code className="font-mono text-xs text-ink">P = Q</code>) meets{" "}
                <code className="font-mono text-xs text-ink">E</code> at a unique third point{" "}
                <code className="font-mono text-xs text-ink">R</code>; reflecting{" "}
                <code className="font-mono text-xs text-ink">R</code> across the{" "}
                <em className="font-editorial italic">x</em>-axis defines{" "}
                <code className="font-mono text-xs text-oxblood">P + Q = −R</code> (while a
                vertical line through <code className="font-mono text-xs text-ink">P</code> and{" "}
                <code className="font-mono text-xs text-ink">−P</code> meets{" "}
                <code className="font-mono text-xs text-ink">E</code> at{" "}
                <code className="font-mono text-xs text-ink">𝒪</code>, giving{" "}
                <code className="font-mono text-xs text-ink">P + (−P) = 𝒪</code>).
              </p>

              <dl className="border-l-2 border-oxblood/45 pl-3.5 py-0.5 font-mono text-xs space-y-1.5 tabular">
                <div className="flex justify-between gap-3">
                  <dt className="text-ink-faint">Operation</dt>
                  <dd className="text-ink">
                    {activeReal.k === 1
                      ? "Generator G"
                      : activeReal.isDoubling
                        ? "Tangent doubling (G + G)"
                        : `Secant addition (${activeReal.k - 1}G + G)`}
                  </dd>
                </div>
                {activeReal.slope !== null && (
                  <div className="flex justify-between gap-3">
                    <dt className="text-ink-faint">Slope λ</dt>
                    <dd className="text-ochre">{activeReal.slope.toFixed(4)}</dd>
                  </div>
                )}
                <div className="flex justify-between gap-3">
                  <dt className="text-ink-faint">Result</dt>
                  <dd className="text-oxblood font-medium">
                    {activeReal.k}G = ({activeReal.point[0].toFixed(3)}, {activeReal.point[1].toFixed(3)})
                  </dd>
                </div>
              </dl>

              <p className="text-xs leading-[1.65] text-ink-muted">
                Binary double-and-add computes <code className="font-mono text-ink">[d]G</code> in{" "}
                <code className="font-mono text-ink">
                  ⌊log<Sub>2</Sub> d⌋
                </code>{" "}
                doublings and at most{" "}
                <code className="font-mono text-ink">
                  ⌊log<Sub>2</Sub> d⌋
                </code>{" "}
                additions, or at most 510 group operations (~383 on average) even for a 256-bit
                scalar <code className="font-mono text-ink">d</code>.
              </p>
            </div>
          )}

          {stage === "field" && (
            <div className="space-y-4">
              <h3 className="font-editorial italic text-base font-medium tracking-[-0.01em] text-ink leading-snug">
                Reduction modulo a prime p
              </h3>
              <p className="text-sm leading-[1.68] text-ink-body">
                Cryptographic curves evaluate the same rational chord-and-tangent formulas over a
                finite prime field{" "}
                <code className="font-mono text-xs text-ink">
                  𝔽<Sub>p</Sub>
                </code>
                , replacing real division with modular inversion modulo{" "}
                <code className="font-mono text-xs text-ink">p</code>. The algebra remains an
                abelian group of finite order <code className="font-mono text-xs text-ink">n</code>,
                yet modular reduction destroys real-valued ordering and metric proximity: adjacent
                multiples <code className="font-mono text-xs text-ink">[k]G</code> and{" "}
                <code className="font-mono text-xs text-ink">[k + 1]G</code> appear
                pseudorandomly scattered across the{" "}
                <code className="font-mono text-xs text-ink">
                  𝔽<Sub>p</Sub> × 𝔽<Sub>p</Sub>
                </code>{" "}
                grid, offering no geometric gradient toward{" "}
                <code className="font-mono text-xs text-ink">k</code>.
              </p>

              <dl className="border-l-2 border-oxblood/45 pl-3.5 py-0.5 font-mono text-xs space-y-1.5 tabular">
                <div className="flex justify-between gap-3">
                  <dt className="text-ink-faint">Target point Q</dt>
                  <dd className="text-oxblood font-medium">
                    ({activeFieldPt[0]}, {activeFieldPt[1]}) mod 97
                  </dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-ink-faint">Secret scalar d</dt>
                  <dd className="text-ink">
                    {fieldD} (binary {fieldD.toString(2)})
                  </dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-ink-faint">Double-and-add cost</dt>
                  <dd className="text-moss">
                    {fieldD.toString(2).length - 1} dbl +{" "}
                    {fieldD.toString(2).replace(/0/g, "").length - 1} add
                  </dd>
                </div>
              </dl>

              <p className="text-xs leading-[1.65] text-ink-muted">
                Given a generator <code className="font-mono text-ink">G</code> of prime order{" "}
                <code className="font-mono text-ink">n</code> and a non-identity point{" "}
                <code className="font-mono text-ink">Q ∈ ⟨G⟩</code>, finding the unique scalar{" "}
                <code className="font-mono text-ink">d ∈ [1, n − 1]</code> satisfying{" "}
                <code className="font-mono text-ink">Q = [d]G</code> is the{" "}
                <strong className="font-medium text-ink">
                  Elliptic Curve Discrete Logarithm Problem (ECDLP)
                </strong>.
              </p>
            </div>
          )}

          {stage === "rho" && (
            <div className="space-y-4">
              <h3 className="font-editorial italic text-base font-medium tracking-[-0.01em] text-ink leading-snug">
                Pollard’s ρ collision search
              </h3>
              <p className="text-sm leading-[1.68] text-ink-body">
                Pollard’s rho iterates a deterministic partition map{" "}
                <code className="font-mono text-xs text-ink">
                  P<Sub>i+1</Sub> = f(P<Sub>i</Sub>)
                </code>{" "}
                while tracking each state as{" "}
                <code className="font-mono text-xs text-ink">
                  P<Sub>i</Sub> = [a<Sub>i</Sub>]G + [b<Sub>i</Sub>]Q
                </code>
                . By the birthday bound in a group of order{" "}
                <code className="font-mono text-xs text-ink">n</code>, the walk collides after an
                expected <code className="font-mono text-xs text-oxblood">√(πn / 2)</code> steps,
                giving{" "}
                <code className="font-mono text-xs text-ink">
                  a<Sub>i</Sub> + b<Sub>i</Sub>d ≡ a<Sub>j</Sub> + b<Sub>j</Sub>d (mod n)
                </code>{" "}
                and recovering <code className="font-mono text-xs text-ink">d</code> whenever{" "}
                <code className="font-mono text-xs text-ink">
                  b<Sub>i</Sub> ≢ b<Sub>j</Sub> (mod n)
                </code>
                .
              </p>

              <div className="border-l-2 border-oxblood/45 pl-3.5 py-0.5 font-mono text-[11px] space-y-1.5 tabular">
                {rhoReachedCollision ? (
                  <>
                    <div className="text-moss font-medium">
                      Collision at step {rhoData.collisionB.step} (group order n = {F_N})
                    </div>
                    <div className="text-ink-subtle">
                      P[{rhoData.collisionA.step}] = {rhoData.collisionA.a}G + {rhoData.collisionA.b}Q
                    </div>
                    <div className="text-ink-subtle">
                      P[{rhoData.collisionB.step}] = {rhoData.collisionB.a}G + {rhoData.collisionB.b}Q
                    </div>
                    <div className="pt-1 text-oxblood font-medium">
                      d ≡ ({rhoData.aDiff}) · ({rhoData.bDiff})<Sup>−1</Sup> ≡ {rhoData.recoveredD} (mod 107) ✓
                    </div>
                  </>
                ) : (
                  <div className="text-ochre">
                    Step {rhoStepCursor}: P = {rhoData.trail[rhoStepCursor].a}G +{" "}
                    {rhoData.trail[rhoStepCursor].b}Q = (
                    {rhoData.trail[rhoStepCursor].pt[0]}, {rhoData.trail[rhoStepCursor].pt[1]})
                  </div>
                )}
              </div>

              <p className="text-xs leading-[1.65] text-ink-muted">
                On a 36-bit subgroup, <code className="font-mono text-ink">√n ≈</code>{" "}
                <Pow2 exp={18} /> steps finish in milliseconds in WASM; on a 256-bit production curve,{" "}
                <Pow2 exp={128} approx /> operations remain classically infeasible. Parallel walks
                reporting distinguished points (van Oorschot–Wiener) achieve linear speedup across
                CPU cores and GPUs.
              </p>
            </div>
          )}

          {stage === "mov" && (
            <div className="space-y-4">
              <h3 className="font-editorial italic text-base font-medium tracking-[-0.01em] text-ink leading-snug">
                The Tate pairing &amp; MOV reduction
              </h3>
              <p className="text-sm leading-[1.68] text-ink-body">
                When embedding degree <code className="font-mono text-xs text-ink">k</code> is
                small (here supersingular{" "}
                <code className="font-mono text-xs text-ink">
                  y<Sup>2</Sup> = x<Sup>3</Sup> + x
                </code>{" "}
                over <code className="font-mono text-xs text-ink">p = 283</code> with{" "}
                <code className="font-mono text-xs text-ink">k = 2</code>), the distortion map{" "}
                <code className="font-mono text-xs text-ochre">ψ(x, y) = (−x, iy)</code> and
                Miller’s algorithm evaluate a bilinear pairing{" "}
                <code className="font-mono text-xs text-oxblood">
                  e(Q, G<Sub>1</Sub>) = e(G<Sub>1</Sub>, G<Sub>1</Sub>)<Sup>d</Sup>
                </code>{" "}
                into the order-<code className="font-mono text-xs text-ink">71</code> subgroup{" "}
                <code className="font-mono text-xs text-ink">
                  μ<Sub>71</Sub> ⊂ 𝔽<Sub>283<sup className="text-[0.82em] leading-none relative -top-[0.32em] align-baseline ml-[0.5px]">2</sup></Sub><Sup>*</Sup>
                </code>
                .
              </p>

              <div className="border-l-2 border-oxblood/45 pl-3.5 py-0.5 font-mono text-[11px] space-y-1.5 tabular">
                {movCursor === 0 && (
                  <>
                    <div className="text-ink">
                      G<Sub>1</Sub> = ({MOV_PLATE_G.x.toString()}, {MOV_PLATE_G.y.toString()}) · Q = [{movSecretD}]G<Sub>1</Sub> = ({movData.qPt.x.toString()}, {movData.qPt.y.toString()})
                    </div>
                    <div className="text-ochre">
                      ψ(G<Sub>1</Sub>) = ({movData.hTrace.distortedQx.toString()},{" "}
                      {movData.hTrace.distortedQy.toString()}·i) ∈ E(𝔽
                      <Sub>
                        283
                        <sup className="text-[0.82em] leading-none relative -top-[0.32em] align-baseline ml-[0.5px]">
                          2
                        </sup>
                      </Sub>
                      )
                    </div>
                  </>
                )}
                {movCursor >= 1 && movCursor <= 6 && (
                  <>
                    <div className="text-ochre">
                      Miller bit {movCursor}/6 of r = 71 (1000111<Sub>2</Sub>):{" "}
                      bit = {movData.hTrace.steps[movCursor - 1].bit} (
                      {movData.hTrace.steps[movCursor - 1].bit === 1 ? "double + add" : "double"})
                    </div>
                    <div className="text-ink">
                      f[{movCursor}] = {movData.hTrace.steps[movCursor - 1].fAfter.re.toString()} +{" "}
                      {movData.hTrace.steps[movCursor - 1].fAfter.im.toString()}·i
                    </div>
                  </>
                )}
                {movCursor === 7 && (
                  <>
                    <div className="text-ink-subtle">
                      f<Sub>raw</Sub> norm = {movData.hTrace.fRawModNorm.toString()} (mod 283){" "}
                      {movData.hTrace.fRawModNorm === 1n ? "≡ 1" : "≢ 1"}
                    </div>
                    <div className="text-ochre">
                      f<Sup>p−1</Sup> = f̄·f<Sup>−1</Sup> = {movData.hTrace.fEasy.re.toString()} +{" "}
                      {movData.hTrace.fEasy.im.toString()}·i (norm ≡ 1 ✓)
                    </div>
                  </>
                )}
                {movCursor === 8 && (
                  <>
                    <div className="text-moss">
                      g = e(G<Sub>1</Sub>, G<Sub>1</Sub>) = {movData.gTrace.value.re.toString()} +{" "}
                      {movData.gTrace.value.im.toString()}·i
                    </div>
                    <div className="text-oxblood font-medium">
                      h = e(Q, G<Sub>1</Sub>) = {movData.hTrace.value.re.toString()} +{" "}
                      {movData.hTrace.value.im.toString()}·i = g<Sup>{movSecretD}</Sup> ✓
                    </div>
                  </>
                )}
                {movCursor === 9 && (
                  <>
                    <div className="text-moss font-medium">
                      Conjugation-map collision at step {movData.gtWalk.collisionB.step} in μ<Sub>71</Sub> (zero inversions)
                    </div>
                    <div className="text-ink-subtle">
                      g<Sup>{movData.gtWalk.collisionA.a.toString()}</Sup>h<Sup>{movData.gtWalk.collisionA.b.toString()}</Sup> = g<Sup>{movData.gtWalk.collisionB.a.toString()}</Sup>h<Sup>{movData.gtWalk.collisionB.b.toString()}</Sup>
                    </div>
                    <div className="text-oxblood font-medium">
                      d ≡ ({movData.gtWalk.aDiff}) · ({movData.gtWalk.bDiff})<Sup>−1</Sup> ≡ {movData.gtWalk.recoveredD} (mod 71) ✓
                    </div>
                  </>
                )}
              </div>

              <p className="text-xs leading-[1.65] text-ink-muted">
                Every element in{" "}
                <code className="font-mono text-ink">
                  μ<Sub>r</Sub>
                </code>{" "}
                has norm <code className="font-mono text-ink">1</code>, so inversion is free
                conjugation (
                <code className="font-mono text-ink">
                  z<Sup>−1</Sup> = z̄
                </code>
                ). More critically,
                once inside{" "}
                <code className="font-mono text-ink">
                  𝔽
                  <Sub>
                    p
                    <sup className="text-[0.82em] leading-none relative -top-[0.32em] align-baseline ml-[0.5px]">
                      2
                    </sup>
                  </Sub>
                  <Sup>*</Sup>
                </code>
                , sub-exponential finite-field index calculus (NFS) replaces{" "}
                <code className="font-mono text-ink">O(√r)</code> curve search, collapsing{" "}
                <code className="font-mono text-ink">SS-256</code> from <Pow2 exp={127} /> curve ops
                down to <Pow2 exp={49} approx suffix="NFS" /> precomputation (and minutes of
                per-key descent).
              </p>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
