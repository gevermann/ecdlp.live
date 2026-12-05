import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowRight, Play, RotateCcw, Shuffle, Square, StepForward } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/format";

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

interface EcdlpTutorialProps {
  onJumpToArena36: () => void;
}

export function EcdlpTutorial({ onJumpToArena36 }: EcdlpTutorialProps) {
  const [stage, setStage] = useState<"real" | "field" | "rho">("real");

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
    ctx.fillStyle = "#FAF7F1";
    ctx.fillRect(0, 0, w, h);

    const xMin = -2.6;
    const xMax = 4.6;
    const yMin = -7.8;
    const yMax = 7.8;
    const toX = (x: number) => ((x - xMin) / (xMax - xMin)) * w;
    const toY = (y: number) => h - ((y - yMin) / (yMax - yMin)) * h;

    ctx.strokeStyle = "rgba(27, 20, 20, 0.065)";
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

    ctx.strokeStyle = "rgba(27, 20, 20, 0.18)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, Math.round(toY(0)) + 0.5);
    ctx.lineTo(w, Math.round(toY(0)) + 0.5);
    ctx.moveTo(Math.round(toX(0)) + 0.5, 0);
    ctx.lineTo(Math.round(toX(0)) + 0.5, h);
    ctx.stroke();

    const rootX = -2.195823345;
    ctx.strokeStyle = "#1B1414";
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

      ctx.strokeStyle = "rgba(138, 90, 25, 0.85)";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(toX(xMin), toY(yAtMin));
      ctx.lineTo(toX(xMax), toY(yAtMax));
      ctx.stroke();

      ctx.strokeStyle = "rgba(109, 34, 34, 0.72)";
      ctx.lineWidth = 1.25;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(toX(active.negPoint[0]), toY(active.negPoint[1]));
      ctx.lineTo(toX(active.point[0]), toY(active.point[1]));
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.strokeStyle = "#8A5A19";
      ctx.fillStyle = "#FAF7F1";
      ctx.lineWidth = 1.75;
      ctx.beginPath();
      ctx.arc(toX(active.negPoint[0]), toY(active.negPoint[1]), 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = "#8A5A19";
      ctx.font = '500 11px "IBM Plex Mono", monospace';
      ctx.fillText(
        `-${active.k}G`,
        toX(active.negPoint[0]) + 8,
        toY(active.negPoint[1]) + (active.negPoint[1] > 0 ? -6 : 14)
      );
    }

    for (let i = 0; i < realK - 1; i++) {
      const s = realSteps[i];
      const cx = toX(s.point[0]);
      const cy = toY(s.point[1]);
      const isG = s.k === 1;
      const isPrev = s.k === realK - 1;
      ctx.fillStyle = isG ? "#27543E" : isPrev ? "#8A5A19" : "#84736D";
      ctx.beginPath();
      ctx.arc(cx, cy, isG || isPrev ? 4.5 : 3, 0, Math.PI * 2);
      ctx.fill();

      if (isG || isPrev) {
        ctx.font = '500 11px "IBM Plex Mono", monospace';
        ctx.fillText(
          isG ? "G" : `${s.k}G`,
          cx + 8,
          cy + (s.point[1] >= 0 ? -8 : 14)
        );
      }
    }

    const [ax, ay] = active.point;
    const acx = toX(ax);
    const acy = toY(ay);
    ctx.strokeStyle = "#6D2222";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(acx, acy, 9, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = "#6D2222";
    ctx.beginPath();
    ctx.arc(acx, acy, 4, 0, Math.PI * 2);
    ctx.fill();

    ctx.font = '500 12px "IBM Plex Mono", monospace';
    const label = active.k === 1 ? "G (k=1)" : `${active.k}G`;
    const lx = acx + 12 + 48 < w ? acx + 12 : acx - 48;
    const ly = acy + (ay >= 0 ? -10 : 18);
    ctx.fillText(label, lx, ly);

    ctx.restore();
  }, [stage, realK, realSteps]);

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
    ctx.fillStyle = "#FAF7F1";
    ctx.fillRect(0, 0, w, h);

    const pad = 24;
    const pw = w - pad * 2;
    const ph = h - pad * 2;
    const toX = (x: number) => pad + (x / (F_P - 1)) * pw;
    const toY = (y: number) => pad + (1 - y / (F_P - 1)) * ph;

    ctx.strokeStyle = "rgba(27, 20, 20, 0.14)";
    ctx.lineWidth = 1;
    ctx.strokeRect(pad + 0.5, pad + 0.5, pw, ph);
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(pad, toY(F_P / 2));
    ctx.lineTo(w - pad, toY(F_P / 2));
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = "rgba(27, 20, 20, 0.2)";
    for (const [x, y] of allF97Points) {
      ctx.fillRect(toX(x) - 1.5, toY(y) - 1.5, 3, 3);
    }

    const startIdx = Math.max(0, fieldD - 7);
    for (let i = startIdx; i < fieldD - 1; i++) {
      const [x1, y1] = f97Sequence[i];
      const [x2, y2] = f97Sequence[i + 1];
      const alpha = 0.2 + 0.65 * ((i - startIdx + 1) / Math.max(1, fieldD - startIdx));
      ctx.strokeStyle = `rgba(138, 90, 25, ${alpha})`;
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.moveTo(toX(x1), toY(y1));
      ctx.lineTo(toX(x2), toY(y2));
      ctx.stroke();

      ctx.fillStyle = `rgba(138, 90, 25, ${alpha})`;
      ctx.beginPath();
      ctx.arc(toX(x1), toY(y1), 2.5, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.fillStyle = "#27543E";
    ctx.beginPath();
    ctx.arc(toX(F_G[0]), toY(F_G[1]), 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.font = '500 11px "IBM Plex Mono", monospace';
    ctx.fillText("G", toX(F_G[0]) + 8, toY(F_G[1]) + 4);

    const [qx, qy] = f97Sequence[fieldD - 1];
    const qcx = toX(qx);
    const qcy = toY(qy);
    ctx.strokeStyle = "#6D2222";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(qcx, qcy, 8.5, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = "#6D2222";
    ctx.beginPath();
    ctx.arc(qcx, qcy, 3.5, 0, Math.PI * 2);
    ctx.fill();

    const lbl = `[${fieldD}]G=(${qx},${qy})`;
    const lx = qcx + 12 + 112 < w - 8 ? qcx + 12 : Math.max(8, qcx - 120);
    const ly = qcy - 10 > 18 ? qcy - 10 : qcy + 20;
    ctx.fillStyle = "rgba(250, 247, 241, 0.94)";
    ctx.fillRect(lx - 3, ly - 11, 116, 16);
    ctx.fillStyle = "#6D2222";
    ctx.fillText(lbl, lx, ly);

    ctx.fillStyle = "#84736D";
    ctx.font = '10px "IBM Plex Mono", monospace';
    ctx.fillText("0", pad - 12, h - pad + 4);
    ctx.fillText("x ∈ F_97 (96)", w - pad - 78, h - 7);
    ctx.fillText("y = 96", pad + 4, pad - 7);

    ctx.restore();
  }, [stage, fieldD, allF97Points, f97Sequence]);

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
    ctx.fillStyle = "#FAF7F1";
    ctx.fillRect(0, 0, w, h);

    const pad = 24;
    const pw = w - pad * 2;
    const ph = h - pad * 2;
    const toX = (x: number) => pad + (x / (F_P - 1)) * pw;
    const toY = (y: number) => pad + (1 - y / (F_P - 1)) * ph;

    ctx.strokeStyle = "rgba(27, 20, 20, 0.14)";
    ctx.lineWidth = 1;
    ctx.strokeRect(pad + 0.5, pad + 0.5, pw, ph);

    ctx.fillStyle = "rgba(27, 20, 20, 0.16)";
    for (const [x, y] of allF97Points) {
      ctx.fillRect(toX(x) - 1.5, toY(y) - 1.5, 3, 3);
    }

    const visible = rhoData.trail.slice(0, rhoStepCursor + 1);
    const collided = rhoStepCursor >= rhoData.trail.length - 1;

    for (let i = 0; i < visible.length - 1; i++) {
      const [x1, y1] = visible[i].pt;
      const [x2, y2] = visible[i + 1].pt;
      const inCycle = i >= rhoData.collisionA.step;
      ctx.strokeStyle = inCycle
        ? "rgba(138, 90, 25, 0.85)"
        : "rgba(39, 84, 62, 0.65)";
      ctx.lineWidth = inCycle ? 1.75 : 1.25;
      ctx.beginPath();
      ctx.moveTo(toX(x1), toY(y1));
      ctx.lineTo(toX(x2), toY(y2));
      ctx.stroke();
    }

    for (let i = 0; i < visible.length; i++) {
      const [x, y] = visible[i].pt;
      const inCycle = i >= rhoData.collisionA.step;
      ctx.fillStyle = inCycle ? "#8A5A19" : "#27543E";
      ctx.beginPath();
      ctx.arc(toX(x), toY(y), i === 0 ? 4 : 2.8, 0, Math.PI * 2);
      ctx.fill();
    }

    if (collided) {
      const [cx, cy] = rhoData.collisionB.pt;
      const px = toX(cx);
      const py = toY(cy);
      ctx.strokeStyle = "rgba(109, 34, 34, 0.42)";
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(px, pad);
      ctx.lineTo(px, h - pad);
      ctx.moveTo(pad, py);
      ctx.lineTo(w - pad, py);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.strokeStyle = "#6D2222";
      ctx.lineWidth = 1.75;
      ctx.beginPath();
      ctx.arc(px, py, 9, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = "#6D2222";
      ctx.beginPath();
      ctx.arc(px, py, 3.5, 0, Math.PI * 2);
      ctx.fill();

      const lbl = `COLLISION @ STEP ${rhoData.collisionB.step}`;
      const lx = px + 12 + 142 < w - 8 ? px + 12 : Math.max(8, px - 148);
      const ly = py - 10 > 26 ? py - 10 : py + 22;
      ctx.fillStyle = "rgba(250, 247, 241, 0.94)";
      ctx.fillRect(lx - 4, ly - 12, 144, 17);
      ctx.strokeStyle = "rgba(109, 34, 34, 0.45)";
      ctx.strokeRect(lx - 4, ly - 12, 144, 17);
      ctx.fillStyle = "#6D2222";
      ctx.font = '500 10.5px "IBM Plex Mono", monospace';
      ctx.fillText(lbl, lx, ly);
    }

    ctx.fillStyle = "#84736D";
    ctx.font = '10px "IBM Plex Mono", monospace';
    ctx.fillText("moss = tail · ochre = loop · oxblood = collision", pad + 2, h - 7);
    ctx.restore();
  }, [stage, rhoData, rhoStepCursor, allF97Points]);

  const activeReal = realSteps[realK - 1];
  const activeFieldPt = f97Sequence[fieldD - 1];
  const rhoReachedCollision = rhoStepCursor >= rhoData.trail.length - 1;

  return (
    <section id="ecdlp-tutorial" className="space-y-6">
      <div className="flex flex-wrap items-baseline justify-between gap-4 border-b border-[#1B1414]/20 pb-3">
        <div>
          <h2 className="font-display text-2xl font-semibold uppercase tracking-[0.02em] text-[#1B1414]">
            Interactive visual guide: the one-way curve
          </h2>
          <p className="mt-1 text-xs text-[#5E504C]">
            Going forward (<code className="font-mono text-[#1B1414]">Q = [d]G</code>) takes microseconds. Going backward takes <code className="font-mono text-[#6D2222]">O(√n)</code> work.
          </p>
        </div>

        <div
          role="tablist"
          aria-label="ECDLP tutorial stages"
          className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs"
        >
          {(
            [
              ["real", "1. Bouncing a point (ℝ)"],
              ["field", "2. Scrambling on a grid (𝔽₉₇)"],
              ["rho", "3. Cracking via collision (ρ)"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              role="tab"
              type="button"
              aria-selected={stage === id}
              onClick={() => {
                setStage(id);
                setPlayingField(false);
                setPlayingRho(false);
              }}
              className={cn(
                "cursor-pointer transition-colors whitespace-nowrap",
                stage === id
                  ? "text-[#6D2222] font-medium underline underline-offset-4 decoration-[#6D2222]"
                  : "text-[#84736D] hover:text-[#1B1414]"
              )}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Canvas */}
        <div className="lg:col-span-7 space-y-3">
          {stage === "real" && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono text-xs text-[#84736D]">
                  y² = x³ − 3x + 4 · G = (−1.50, 2.26)
                </span>
                <div className="flex items-center gap-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => setRealK((k) => (k >= 6 ? 1 : k + 1))}
                  >
                    <StepForward className="h-3.5 w-3.5" />
                    <span>{realK >= 6 ? "Reset to 1G" : `Step to ${realK + 1}G`}</span>
                  </Button>
                  <Button variant="outline" size="sm" onClick={() => setRealK(1)} aria-label="Reset">
                    <RotateCcw className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>

              <div className="overflow-hidden rounded-[3px] border border-[#1B1414]/12 bg-[#FAF7F1]">
                <canvas
                  ref={realCanvasRef}
                  className="block h-[290px] w-full"
                  aria-label="Continuous elliptic curve point addition diagram"
                />
              </div>

              <div className="flex items-center gap-3 pt-1">
                <label htmlFor="real-k-slider" className="font-mono text-xs text-[#5E504C] tabular">
                  Scalar k = <span className="text-[#6D2222] font-medium">{realK}</span>
                </label>
                <input
                  id="real-k-slider"
                  type="range"
                  min={1}
                  max={6}
                  value={realK}
                  onChange={(e) => setRealK(Number(e.target.value))}
                  className="flex-1 accent-[#6D2222] cursor-pointer"
                />
              </div>
            </>
          )}

          {stage === "field" && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono text-xs text-[#84736D]">
                  y² ≡ x³ − 3x + 6 (mod 97) · order n = 107
                </span>
                <div className="flex items-center gap-2">
                  <Button
                    variant={playingField ? "danger" : "primary"}
                    size="sm"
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
                        <span>Animate +G</span>
                      </>
                    )}
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setPlayingField(false);
                      setFieldD((d) => (d >= F_N - 1 ? 1 : d + 1));
                    }}
                  >
                    <StepForward className="h-3.5 w-3.5" />
                    <span>+G</span>
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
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

              <div className="overflow-hidden rounded-[3px] border border-[#1B1414]/12 bg-[#FAF7F1]">
                <canvas
                  ref={fieldCanvasRef}
                  className="block h-[290px] w-full"
                  aria-label="Finite field F_97 elliptic curve scalar multiplication scatter"
                />
              </div>

              <div className="flex items-center gap-3 pt-1">
                <label htmlFor="field-d-slider" className="font-mono text-xs text-[#5E504C] tabular">
                  Secret d = <span className="text-[#6D2222] font-medium">{fieldD}</span> / 106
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
                  className="flex-1 accent-[#6D2222] cursor-pointer"
                />
              </div>
            </>
          )}

          {stage === "rho" && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono text-xs text-[#84736D]">
                  Target Q = [{rhoTargetD}]G on 𝔽₉₇ · √(πn/2) ≈ 13 steps
                </span>
                <div className="flex items-center gap-2">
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
                    variant="secondary"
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

              <div className="overflow-hidden rounded-[3px] border border-[#1B1414]/12 bg-[#FAF7F1]">
                <canvas
                  ref={rhoCanvasRef}
                  className="block h-[290px] w-full"
                  aria-label="Pollard's rho birthday collision trajectory on F_97"
                />
              </div>

              <div className="flex items-center gap-3 pt-1">
                <label htmlFor="rho-step-slider" className="font-mono text-xs text-[#5E504C] tabular">
                  Step <span className="text-[#6D2222] font-medium">{rhoStepCursor}</span> /{" "}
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
                  className="flex-1 accent-[#6D2222] cursor-pointer"
                />
              </div>
            </>
          )}
        </div>

        {/* Plain-English + Math Explanation */}
        <div className="lg:col-span-5 flex flex-col justify-between gap-6">
          {stage === "real" && (
            <div className="space-y-3.5">
              <h3 className="text-base font-medium text-[#1B1414]">
                Step 1: Drawing lines to bounce a point
              </h3>
              <p className="text-sm leading-relaxed text-[#5E504C]">
                Start at a known base point <code className="font-mono text-xs text-[#1B1414]">G</code>. Draw a straight line through two points on the curve, find the third spot it hits, and flip vertically across the center line. Repeat <code className="font-mono text-xs text-[#1B1414]">d</code> times to reach <code className="font-mono text-xs text-[#6D2222]">Q = [d]G</code>.
              </p>

              <div className="border-t border-b border-[#1B1414]/12 py-3 font-mono text-xs space-y-1 tabular">
                <div className="text-[#84736D] text-[11px]">
                  {activeReal.k === 1
                    ? "Base point"
                    : activeReal.isDoubling
                      ? "Tangent doubling (G + G)"
                      : `Secant addition (${activeReal.k - 1}G + G)`}
                </div>
                {activeReal.slope !== null && (
                  <div className="text-[#8A5A19]">λ = {activeReal.slope.toFixed(4)}</div>
                )}
                <div className="text-[#6D2222] font-medium">
                  {activeReal.k}G = ({activeReal.point[0].toFixed(3)}, {activeReal.point[1].toFixed(3)})
                </div>
              </div>

              <p className="text-xs leading-relaxed text-[#5E504C]">
                Using binary doubling, even a 256-bit secret scalar <code className="font-mono text-[#1B1414]">d</code> reaches <code className="font-mono text-[#1B1414]">Q</code> in under 512 hops—taking microseconds.
              </p>
            </div>
          )}

          {stage === "field" && (
            <div className="space-y-3.5">
              <h3 className="text-base font-medium text-[#1B1414]">
                Step 2: Wrapping onto a finite grid erases the trail
              </h3>
              <p className="text-sm leading-relaxed text-[#5E504C]">
                Real cryptography does the exact same arithmetic modulo a prime <code className="font-mono text-xs text-[#1B1414]">p</code>. Every line wraps around the edges like an arcade screen, scattering consecutive points unpredictably across the grid.
              </p>

              <dl className="border-t border-b border-[#1B1414]/12 py-3 font-mono text-xs space-y-1.5 tabular">
                <div className="flex justify-between">
                  <dt className="text-[#84736D]">Target point Q</dt>
                  <dd className="text-[#6D2222] font-medium">
                    ({activeFieldPt[0]}, {activeFieldPt[1]}) mod 97
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-[#84736D]">Secret scalar d</dt>
                  <dd className="text-[#1B1414]">
                    {fieldD} (binary {fieldD.toString(2)})
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-[#84736D]">Forward cost</dt>
                  <dd className="text-[#27543E]">
                    {fieldD.toString(2).length - 1} dbl +{" "}
                    {fieldD.toString(2).replace(/0/g, "").length - 1} add
                  </dd>
                </div>
              </dl>

              <p className="text-xs leading-relaxed text-[#5E504C]">
                Given only <code className="font-mono text-[#1B1414]">G</code> and <code className="font-mono text-[#1B1414]">Q</code>, finding how many hops <code className="font-mono text-[#1B1414]">d</code> it took is the <strong className="text-[#1B1414]">Elliptic Curve Discrete Logarithm Problem (ECDLP)</strong>.
              </p>
            </div>
          )}

          {stage === "rho" && (
            <div className="space-y-3.5">
              <h3 className="text-base font-medium text-[#1B1414]">
                Step 3: Cracking it via birthday collisions
              </h3>
              <p className="text-sm leading-relaxed text-[#5E504C]">
                Pollard&apos;s rho takes a pseudorandom walk <code className="font-mono text-xs text-[#1B1414]">Pᵢ = aᵢG + bᵢQ</code>. By the birthday paradox, the path crosses itself after roughly <code className="font-mono text-xs text-[#6D2222]">√(πn / 2)</code> steps—letting simple modular division solve for <code className="font-mono text-xs text-[#1B1414]">d</code>.
              </p>

              <div className="border-t border-b border-[#1B1414]/12 py-3 font-mono text-[11px] space-y-1 tabular">
                {rhoReachedCollision ? (
                  <>
                    <div className="text-[#27543E] font-medium">
                      Collision solved in {rhoData.collisionB.step} steps (n = {F_N})
                    </div>
                    <div className="text-[#5E504C]">
                      P[{rhoData.collisionA.step}] = {rhoData.collisionA.a}G + {rhoData.collisionA.b}Q
                    </div>
                    <div className="text-[#5E504C]">
                      P[{rhoData.collisionB.step}] = {rhoData.collisionB.a}G + {rhoData.collisionB.b}Q
                    </div>
                    <div className="pt-1 text-[#6D2222] font-medium">
                      d ≡ {rhoData.aDiff} · {rhoData.bDiff}⁻¹ ≡ {rhoData.recoveredD} (mod 107) ✓
                    </div>
                  </>
                ) : (
                  <div className="text-[#8A5A19]">
                    Step {rhoStepCursor}: P = {rhoData.trail[rhoStepCursor].a}G +{" "}
                    {rhoData.trail[rhoStepCursor].b}Q = (
                    {rhoData.trail[rhoStepCursor].pt[0]}, {rhoData.trail[rhoStepCursor].pt[1]})
                  </div>
                )}
              </div>

              <p className="text-xs leading-relaxed text-[#5E504C]">
                On a 36-bit curve, √n is ~2¹⁸ steps—under a second in your browser. On Bitcoin&apos;s 256-bit curve, √n is ~2¹²⁸—far beyond all computers on Earth.
              </p>
            </div>
          )}

          <div className="border-t border-[#1B1414]/12 pt-4 flex flex-wrap items-center justify-between gap-3">
            <span className="font-mono text-[11px] text-[#84736D] tabular">
              𝔽₉₇ (~2⁴) → 36b (~2¹⁸) → 256b (~2¹²⁸)
            </span>
            <Button variant="primary" size="sm" onClick={onJumpToArena36}>
              <span>Crack today&apos;s 36-bit lock</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>
      </div>
    </section>
  );
}
