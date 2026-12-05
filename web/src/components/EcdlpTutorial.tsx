import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowRight, Play, RotateCcw, Shuffle, Square, StepForward, Zap } from "lucide-react";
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
const F_A = 94; // -3 mod 97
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
  // 8 deterministic r-adding branches M_i = alpha_i*G + beta_i*Q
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

  // Stage 1 state
  const realSteps = useMemo(() => buildRealSteps(6), []);
  const [realK, setRealK] = useState<number>(2);
  const realCanvasRef = useRef<HTMLCanvasElement | null>(null);

  // Stage 2 state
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

  // Stage 3 state
  const [rhoTargetD, setRhoTargetD] = useState<number>(61);
  const [rhoSeed, setRhoSeed] = useState<number>(1);
  const rhoData = useMemo(() => runToyPollardRho(rhoTargetD, rhoSeed), [rhoTargetD, rhoSeed]);
  const [rhoStepCursor, setRhoStepCursor] = useState<number>(rhoData.trail.length - 1);
  const [playingRho, setPlayingRho] = useState<boolean>(false);
  const rhoCanvasRef = useRef<HTMLCanvasElement | null>(null);

  // Keep cursor synced when target changes
  useEffect(() => {
    setRhoStepCursor(rhoData.trail.length - 1);
    setPlayingRho(false);
  }, [rhoData]);

  // Auto-step timer for Stage 2
  useEffect(() => {
    if (!playingField || stage !== "field") return;
    const id = window.setInterval(() => {
      setFieldD((d) => (d >= F_N - 1 ? 1 : d + 1));
    }, 340);
    return () => window.clearInterval(id);
  }, [playingField, stage]);

  // Auto-step timer for Stage 3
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

  // Draw Stage 1: Real curve chord-and-tangent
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
    ctx.fillStyle = "#070809";
    ctx.fillRect(0, 0, w, h);

    const xMin = -2.6;
    const xMax = 4.6;
    const yMin = -7.8;
    const yMax = 7.8;
    const toX = (x: number) => ((x - xMin) / (xMax - xMin)) * w;
    const toY = (y: number) => h - ((y - yMin) / (yMax - yMin)) * h;

    // Subtle coordinate grid
    ctx.strokeStyle = "#141A17";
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

    // Principal axes
    ctx.strokeStyle = "#2A342F";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, Math.round(toY(0)) + 0.5);
    ctx.lineTo(w, Math.round(toY(0)) + 0.5);
    ctx.moveTo(Math.round(toX(0)) + 0.5, 0);
    ctx.lineTo(Math.round(toX(0)) + 0.5, h);
    ctx.stroke();

    // Curve y^2 = x^3 - 3x + 4 (real root around x = -2.1958)
    const rootX = -2.195823345;
    ctx.strokeStyle = "#9CA9A0";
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

    // Draw tangent/secant line & vertical reflection for k >= 2
    if (active.prev && active.negPoint && active.slope !== null) {
      const [px1, py1] = active.prev;
      const m = active.slope;
      const yAtMin = py1 + m * (xMin - px1);
      const yAtMax = py1 + m * (xMax - px1);

      ctx.strokeStyle = "rgba(245, 166, 35, 0.85)";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(toX(xMin), toY(yAtMin));
      ctx.lineTo(toX(xMax), toY(yAtMax));
      ctx.stroke();

      // Dashed reflection line from -(kG) to kG
      ctx.strokeStyle = "rgba(184, 255, 0, 0.7)";
      ctx.lineWidth = 1.25;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(toX(active.negPoint[0]), toY(active.negPoint[1]));
      ctx.lineTo(toX(active.point[0]), toY(active.point[1]));
      ctx.stroke();
      ctx.setLineDash([]);

      // Draw hollow ring at third intersection -(kG)
      ctx.strokeStyle = "#F5A623";
      ctx.fillStyle = "#070809";
      ctx.lineWidth = 1.75;
      ctx.beginPath();
      ctx.arc(toX(active.negPoint[0]), toY(active.negPoint[1]), 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = "#F5A623";
      ctx.font = '500 11px "JetBrains Mono", monospace';
      ctx.fillText(
        `-${active.k}G`,
        toX(active.negPoint[0]) + 8,
        toY(active.negPoint[1]) + (active.negPoint[1] > 0 ? -6 : 14)
      );
    }

    // Draw earlier trail points 1G .. (k-1)G
    for (let i = 0; i < realK - 1; i++) {
      const s = realSteps[i];
      const cx = toX(s.point[0]);
      const cy = toY(s.point[1]);
      const isG = s.k === 1;
      const isPrev = s.k === realK - 1;
      ctx.fillStyle = isG ? "#38BDF8" : isPrev ? "#F5A623" : "#69776E";
      ctx.beginPath();
      ctx.arc(cx, cy, isG || isPrev ? 4.5 : 3, 0, Math.PI * 2);
      ctx.fill();

      if (isG || isPrev) {
        ctx.font = '600 11px "JetBrains Mono", monospace';
        ctx.fillText(
          isG ? "G" : `${s.k}G`,
          cx + 8,
          cy + (s.point[1] >= 0 ? -8 : 14)
        );
      }
    }

    // Highlight active result Q = kG
    const [ax, ay] = active.point;
    const acx = toX(ax);
    const acy = toY(ay);
    ctx.strokeStyle = "#B8FF00";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(acx, acy, 9, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = "#B8FF00";
    ctx.beginPath();
    ctx.arc(acx, acy, 4, 0, Math.PI * 2);
    ctx.fill();

    ctx.font = '600 12px "JetBrains Mono", monospace';
    const label = active.k === 1 ? "G (k=1)" : `${active.k}G`;
    const lx = acx + 12 + 42 < w ? acx + 12 : acx - 42;
    const ly = acy + (ay >= 0 ? -10 : 18);
    ctx.fillText(label, lx, ly);

    ctx.restore();
  }, [stage, realK, realSteps]);

  // Draw Stage 2: Finite-Field F_97 Scramble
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
    ctx.fillStyle = "#070809";
    ctx.fillRect(0, 0, w, h);

    const pad = 24;
    const pw = w - pad * 2;
    const ph = h - pad * 2;
    const toX = (x: number) => pad + (x / (F_P - 1)) * pw;
    const toY = (y: number) => pad + (1 - y / (F_P - 1)) * ph;

    // Grid border & horizontal symmetry axis y = p/2
    ctx.strokeStyle = "#1A221E";
    ctx.lineWidth = 1;
    ctx.strokeRect(pad + 0.5, pad + 0.5, pw, ph);
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(pad, toY(F_P / 2));
    ctx.lineTo(w - pad, toY(F_P / 2));
    ctx.stroke();
    ctx.setLineDash([]);

    // All 106 curve points in F_97
    ctx.fillStyle = "#2E3A34";
    for (const [x, y] of allF97Points) {
      ctx.fillRect(toX(x) - 1.5, toY(y) - 1.5, 3, 3);
    }

    // Recent jump trail (last 6 steps) to show chaotic wrapping across torus
    const startIdx = Math.max(0, fieldD - 7);
    for (let i = startIdx; i < fieldD - 1; i++) {
      const [x1, y1] = f97Sequence[i];
      const [x2, y2] = f97Sequence[i + 1];
      const alpha = 0.18 + 0.62 * ((i - startIdx + 1) / Math.max(1, fieldD - startIdx));
      ctx.strokeStyle = `rgba(245, 166, 35, ${alpha})`;
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.moveTo(toX(x1), toY(y1));
      ctx.lineTo(toX(x2), toY(y2));
      ctx.stroke();

      ctx.fillStyle = `rgba(245, 166, 35, ${alpha})`;
      ctx.beginPath();
      ctx.arc(toX(x1), toY(y1), 2.5, 0, Math.PI * 2);
      ctx.fill();
    }

    // Generator G
    ctx.fillStyle = "#38BDF8";
    ctx.beginPath();
    ctx.arc(toX(F_G[0]), toY(F_G[1]), 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.font = '600 11px "JetBrains Mono", monospace';
    ctx.fillText("G", toX(F_G[0]) + 8, toY(F_G[1]) + 4);

    // Target Q = [d]G
    const [qx, qy] = f97Sequence[fieldD - 1];
    const qcx = toX(qx);
    const qcy = toY(qy);
    ctx.strokeStyle = "#B8FF00";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(qcx, qcy, 8.5, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = "#B8FF00";
    ctx.beginPath();
    ctx.arc(qcx, qcy, 3.5, 0, Math.PI * 2);
    ctx.fill();

    const lbl = `[${fieldD}]G=(${qx},${qy})`;
    const lx = qcx + 12 + 108 < w - 8 ? qcx + 12 : Math.max(8, qcx - 118);
    const ly = qcy - 10 > 18 ? qcy - 10 : qcy + 20;
    ctx.fillStyle = "rgba(7,8,9,0.9)";
    ctx.fillRect(lx - 3, ly - 11, 112, 16);
    ctx.fillStyle = "#B8FF00";
    ctx.fillText(lbl, lx, ly);

    // Axis markers
    ctx.fillStyle = "#69776E";
    ctx.font = '10px "JetBrains Mono", monospace';
    ctx.fillText("0", pad - 12, h - pad + 4);
    ctx.fillText("x ∈ F_97 (96)", w - pad - 76, h - 7);
    ctx.fillText("y = 96", pad + 4, pad - 7);

    ctx.restore();
  }, [stage, fieldD, allF97Points, f97Sequence]);

  // Draw Stage 3: Pollard's Rho Birthday Collision on F_97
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
    ctx.fillStyle = "#070809";
    ctx.fillRect(0, 0, w, h);

    const pad = 24;
    const pw = w - pad * 2;
    const ph = h - pad * 2;
    const toX = (x: number) => pad + (x / (F_P - 1)) * pw;
    const toY = (y: number) => pad + (1 - y / (F_P - 1)) * ph;

    ctx.strokeStyle = "#1A221E";
    ctx.lineWidth = 1;
    ctx.strokeRect(pad + 0.5, pad + 0.5, pw, ph);

    // Background curve points
    ctx.fillStyle = "#232C27";
    for (const [x, y] of allF97Points) {
      ctx.fillRect(toX(x) - 1.5, toY(y) - 1.5, 3, 3);
    }

    const visible = rhoData.trail.slice(0, rhoStepCursor + 1);
    const collided = rhoStepCursor >= rhoData.trail.length - 1;

    // Draw walk segments
    for (let i = 0; i < visible.length - 1; i++) {
      const [x1, y1] = visible[i].pt;
      const [x2, y2] = visible[i + 1].pt;
      const inCycle = i >= rhoData.collisionA.step;
      ctx.strokeStyle = inCycle
        ? "rgba(245, 166, 35, 0.85)"
        : "rgba(56, 189, 248, 0.65)";
      ctx.lineWidth = inCycle ? 1.75 : 1.25;
      ctx.beginPath();
      ctx.moveTo(toX(x1), toY(y1));
      ctx.lineTo(toX(x2), toY(y2));
      ctx.stroke();
    }

    // Draw walk nodes
    for (let i = 0; i < visible.length; i++) {
      const [x, y] = visible[i].pt;
      const inCycle = i >= rhoData.collisionA.step;
      ctx.fillStyle = inCycle ? "#F5A623" : "#38BDF8";
      ctx.beginPath();
      ctx.arc(toX(x), toY(y), i === 0 ? 4 : 2.8, 0, Math.PI * 2);
      ctx.fill();
    }

    // Highlight collision point when reached
    if (collided) {
      const [cx, cy] = rhoData.collisionB.pt;
      const px = toX(cx);
      const py = toY(cy);
      ctx.strokeStyle = "rgba(184, 255, 0, 0.45)";
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(px, pad);
      ctx.lineTo(px, h - pad);
      ctx.moveTo(pad, py);
      ctx.lineTo(w - pad, py);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.strokeStyle = "#B8FF00";
      ctx.lineWidth = 1.75;
      ctx.beginPath();
      ctx.arc(px, py, 9, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = "#B8FF00";
      ctx.beginPath();
      ctx.arc(px, py, 3.5, 0, Math.PI * 2);
      ctx.fill();

      const lbl = `COLLISION @ STEP ${rhoData.collisionB.step}`;
      const lx = px + 12 + 135 < w - 8 ? px + 12 : Math.max(8, px - 142);
      const ly = py - 10 > 26 ? py - 10 : py + 22;
      ctx.fillStyle = "rgba(7,8,9,0.92)";
      ctx.fillRect(lx - 4, ly - 12, 138, 17);
      ctx.strokeStyle = "rgba(184,255,0,0.5)";
      ctx.strokeRect(lx - 4, ly - 12, 138, 17);
      ctx.fillStyle = "#B8FF00";
      ctx.font = '600 11px "JetBrains Mono", monospace';
      ctx.fillText(lbl, lx, ly);
    }

    ctx.fillStyle = "#69776E";
    ctx.font = '10px "JetBrains Mono", monospace';
    ctx.fillText("blue = ρ tail · amber = ρ loop · lime = collision", pad + 2, h - 7);
    ctx.restore();
  }, [stage, rhoData, rhoStepCursor, allF97Points]);

  const activeReal = realSteps[realK - 1];
  const activeFieldPt = f97Sequence[fieldD - 1];
  const rhoReachedCollision = rhoStepCursor >= rhoData.trail.length - 1;

  return (
    <section
      id="ecdlp-tutorial"
      className="rounded-[4px] border border-[#232B27] bg-[#0D100F] overflow-hidden"
    >
      {/* Header + 3-stage interactive selector */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#232B27] px-5 py-4">
        <div className="min-w-0">
          <h2 className="text-base font-semibold tracking-[-0.015em] text-[#EEF2ED]">
            Interactive Visual Tutorial: The Elliptic Curve Discrete Logarithm Problem
          </h2>
          <p className="mt-0.5 text-xs text-[#9CA9A0]">
            Given generator <code className="font-mono text-[#EEF2ED]">G</code> and target{" "}
            <code className="font-mono text-[#EEF2ED]">Q = [d]G</code>, multiplying forward takes{" "}
            <code className="font-mono text-[#EEF2ED]">O(log n)</code> steps — recovering{" "}
            <code className="font-mono text-[#EEF2ED]">d</code> takes{" "}
            <code className="font-mono text-[#B8FF00]">O(√n)</code>.
          </p>
        </div>

        <div
          role="tablist"
          aria-label="ECDLP tutorial stages"
          className="inline-flex flex-wrap rounded-[4px] border border-[#232B27] bg-[#070809] p-0.5 gap-0.5"
        >
          {(
            [
              ["real", "1. Chord & Tangent (ℝ)"],
              ["field", "2. Finite-Field Scramble (𝔽₉₇)"],
              ["rho", "3. Pollard's Rho (√n)"],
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
                "px-2.5 py-1.5 text-xs font-medium rounded-[2px] cursor-pointer whitespace-nowrap",
                stage === id
                  ? "bg-[#1A221E] text-[#B8FF00]"
                  : "text-[#9CA9A0] hover:text-[#EEF2ED]"
              )}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Stage body */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-0 divide-y lg:divide-y-0 lg:divide-x divide-[#232B27]">
        {/* Interactive Canvas Column */}
        <div className="lg:col-span-7 p-4 sm:p-5 bg-[#070809] space-y-3">
          {stage === "real" && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono text-xs text-[#9CA9A0]">
                  E(ℝ): y² = x³ − 3x + 4 · G = (−1.50, 2.26)
                </span>
                <div className="flex items-center gap-1.5">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => setRealK((k) => (k >= 6 ? 1 : k + 1))}
                  >
                    <StepForward className="h-3.5 w-3.5" />
                    <span>{realK >= 6 ? "Wrap to 1G" : `Step to ${realK + 1}G`}</span>
                  </Button>
                  <Button variant="outline" size="sm" onClick={() => setRealK(1)}>
                    <RotateCcw className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>

              <div className="overflow-hidden rounded-[2px] border border-[#232B27]">
                <canvas
                  ref={realCanvasRef}
                  className="block h-[290px] w-full"
                  aria-label="Continuous elliptic curve point addition diagram"
                />
              </div>

              <div className="flex items-center gap-3 pt-1">
                <label
                  htmlFor="real-k-slider"
                  className="font-mono text-xs text-[#9CA9A0] whitespace-nowrap tabular"
                >
                  Scalar k = <span className="text-[#B8FF00]">{realK}</span>
                </label>
                <input
                  id="real-k-slider"
                  type="range"
                  min={1}
                  max={6}
                  value={realK}
                  onChange={(e) => setRealK(Number(e.target.value))}
                  className="flex-1 accent-[#B8FF00] cursor-pointer"
                />
              </div>
            </>
          )}

          {stage === "field" && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono text-xs text-[#9CA9A0]">
                  E(𝔽₉₇): y² ≡ x³ − 3x + 6 (mod 97) · prime order n = 107
                </span>
                <div className="flex items-center gap-1.5">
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
                    <span>Random d</span>
                  </Button>
                </div>
              </div>

              <div className="overflow-hidden rounded-[2px] border border-[#232B27]">
                <canvas
                  ref={fieldCanvasRef}
                  className="block h-[290px] w-full"
                  aria-label="Finite field F_97 elliptic curve scalar multiplication scatter"
                />
              </div>

              <div className="flex items-center gap-3 pt-1">
                <label
                  htmlFor="field-d-slider"
                  className="font-mono text-xs text-[#9CA9A0] whitespace-nowrap tabular"
                >
                  Secret d = <span className="text-[#B8FF00]">{fieldD}</span> / 106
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
                  className="flex-1 accent-[#B8FF00] cursor-pointer"
                />
              </div>
            </>
          )}

          {stage === "rho" && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono text-xs text-[#9CA9A0]">
                  Target Q = [{rhoTargetD}]G on E(𝔽₉₇) · n = 107 · √(πn/2) ≈ 13 ops
                </span>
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
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setRhoTargetD(Math.floor(Math.random() * (F_N - 3)) + 2);
                      setRhoSeed((s) => s + 1);
                    }}
                  >
                    <Shuffle className="h-3.5 w-3.5" />
                    <span>New secret Q</span>
                  </Button>
                </div>
              </div>

              <div className="overflow-hidden rounded-[2px] border border-[#232B27]">
                <canvas
                  ref={rhoCanvasRef}
                  className="block h-[290px] w-full"
                  aria-label="Pollard's rho birthday collision trajectory on F_97"
                />
              </div>

              <div className="flex items-center gap-3 pt-1">
                <label
                  htmlFor="rho-step-slider"
                  className="font-mono text-xs text-[#9CA9A0] whitespace-nowrap tabular"
                >
                  Walk step <span className="text-[#B8FF00]">{rhoStepCursor}</span> /{" "}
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
                  className="flex-1 accent-[#B8FF00] cursor-pointer"
                />
              </div>
            </>
          )}
        </div>

        {/* Mathematical Explanation & Live Telemetry Column */}
        <div className="lg:col-span-5 p-4 sm:p-5 flex flex-col justify-between gap-4">
          {stage === "real" && (
            <div className="space-y-3.5">
              <h3 className="text-sm font-semibold text-[#EEF2ED]">
                Forward Direction: Group Addition &amp; Double-and-Add
              </h3>
              <p className="text-xs leading-relaxed text-[#9CA9A0]">
                Elliptic curve points form an abelian group under the chord-and-tangent rule. To compute{" "}
                <code className="font-mono text-[#EEF2ED]">P + G</code>, draw the line through{" "}
                <code className="font-mono text-[#EEF2ED]">P</code> and{" "}
                <code className="font-mono text-[#EEF2ED]">G</code> (or the tangent line when{" "}
                <code className="font-mono text-[#EEF2ED]">P = G</code>), locate its third intersection{" "}
                <code className="font-mono text-[#F5A623]">−(P + G)</code>, and reflect across the{" "}
                <code className="font-mono text-[#EEF2ED]">x</code>-axis.
              </p>

              <div className="rounded-[2px] border border-[#232B27] bg-[#070809] p-3 font-mono text-xs space-y-1.5 tabular">
                <div className="text-[#69776E] text-[10px]">
                  {activeReal.k === 1
                    ? "BASE POINT"
                    : activeReal.isDoubling
                      ? "TANGENT DOUBLING (G + G)"
                      : `SECANT ADDITION (${activeReal.k - 1}G + G)`}
                </div>
                {activeReal.slope !== null && (
                  <div className="text-[#F5A623]">
                    λ = {activeReal.slope.toFixed(4)}
                  </div>
                )}
                <div className="text-[#B8FF00]">
                  {activeReal.k}G = ({activeReal.point[0].toFixed(3)},{" "}
                  {activeReal.point[1].toFixed(3)})
                </div>
              </div>

              <p className="text-xs leading-relaxed text-[#9CA9A0]">
                Using binary double-and-add, computing{" "}
                <code className="font-mono text-[#EEF2ED]">Q = [d]G</code> takes at most{" "}
                <code className="font-mono text-[#EEF2ED]">2·log₂(d)</code> point operations — even for a 256-bit secret key, forward multiplication finishes in microseconds.
              </p>
            </div>
          )}

          {stage === "field" && (
            <div className="space-y-3.5">
              <h3 className="text-sm font-semibold text-[#EEF2ED]">
                Reverse Direction: Modular Wrap Destroys Geometry
              </h3>
              <p className="text-xs leading-relaxed text-[#9CA9A0]">
                Cryptographic curves replace real numbers with a finite prime field{" "}
                <code className="font-mono text-[#EEF2ED]">𝔽_p</code>. The exact same algebraic formulas for{" "}
                <code className="font-mono text-[#EEF2ED]">λ</code>,{" "}
                <code className="font-mono text-[#EEF2ED]">x₃</code>, and{" "}
                <code className="font-mono text-[#EEF2ED]">y₃</code> apply modulo{" "}
                <code className="font-mono text-[#EEF2ED]">p</code> — except lines wrap around the torus and scatter consecutive multiples pseudorandomly across the grid.
              </p>

              <div className="rounded-[2px] border border-[#232B27] bg-[#070809] p-3 font-mono text-xs space-y-1.5 tabular">
                <div className="flex justify-between">
                  <span className="text-[#69776E]">TARGET POINT Q</span>
                  <span className="text-[#B8FF00]">
                    ({activeFieldPt[0]}, {activeFieldPt[1]}) mod 97
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#69776E]">SECRET SCALAR d</span>
                  <span className="text-[#EEF2ED]">
                    {fieldD} (binary {fieldD.toString(2)})
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#69776E]">FORWARD COST</span>
                  <span className="text-[#38BDF8]">
                    {fieldD.toString(2).length - 1} dbl +{" "}
                    {fieldD.toString(2).replace(/0/g, "").length - 1} add
                  </span>
                </div>
              </div>

              <p className="text-xs leading-relaxed text-[#9CA9A0]">
                Notice that moving from <code className="font-mono text-[#EEF2ED]">[{fieldD}]G</code> to{" "}
                <code className="font-mono text-[#EEF2ED]">[{fieldD === 106 ? 1 : fieldD + 1}]G</code> gives no directional hint. Finding{" "}
                <code className="font-mono text-[#EEF2ED]">d</code> from{" "}
                <code className="font-mono text-[#EEF2ED]">Q</code> is the{" "}
                <strong className="text-[#EEF2ED]">Elliptic Curve Discrete Logarithm Problem (ECDLP)</strong>.
              </p>
            </div>
          )}

          {stage === "rho" && (
            <div className="space-y-3.5">
              <h3 className="text-sm font-semibold text-[#EEF2ED]">
                Pollard&apos;s Rho: Solving ECDLP via Birthday Collisions
              </h3>
              <p className="text-xs leading-relaxed text-[#9CA9A0]">
                Instead of testing every <code className="font-mono text-[#EEF2ED]">d</code> linearly in{" "}
                <code className="font-mono text-[#EEF2ED]">O(n)</code>, Pollard&apos;s rho defines a deterministic walk{" "}
                <code className="font-mono text-[#EEF2ED]">Pᵢ = aᵢG + bᵢQ</code> where the next step depends only on{" "}
                <code className="font-mono text-[#EEF2ED]">Pᵢ.x</code>. By the birthday paradox, two distinct paths collide after{" "}
                <code className="font-mono text-[#B8FF00]">≈ √(πn / 2)</code> steps.
              </p>

              <div className="rounded-[2px] border border-[#232B27] bg-[#070809] p-3 font-mono text-[11px] space-y-1.5 tabular">
                {rhoReachedCollision ? (
                  <>
                    <div className="text-[#B8FF00] font-semibold">
                      COLLISION SOLVED IN {rhoData.collisionB.step} STEPS (n = {F_N})
                    </div>
                    <div className="text-[#9CA9A0]">
                      P[{rhoData.collisionA.step}] = {rhoData.collisionA.a}G + {rhoData.collisionA.b}Q
                    </div>
                    <div className="text-[#9CA9A0]">
                      P[{rhoData.collisionB.step}] = {rhoData.collisionB.a}G + {rhoData.collisionB.b}Q
                    </div>
                    <div className="border-t border-[#232B27] pt-1.5 text-[#EEF2ED]">
                      d ≡ ({rhoData.collisionB.a} − {rhoData.collisionA.a}) · (
                      {rhoData.collisionA.b} − {rhoData.collisionB.b})⁻¹ mod 107
                    </div>
                    <div className="text-[#B8FF00] font-semibold">
                      d ≡ {rhoData.aDiff} · {rhoData.bDiff}⁻¹ ≡ {rhoData.recoveredD} (mod 107) ✓
                    </div>
                  </>
                ) : (
                  <div className="text-[#F5A623]">
                    Walking… step {rhoStepCursor}: P = {rhoData.trail[rhoStepCursor].a}G +{" "}
                    {rhoData.trail[rhoStepCursor].b}Q = (
                    {rhoData.trail[rhoStepCursor].pt[0]}, {rhoData.trail[rhoStepCursor].pt[1]})
                  </div>
                )}
              </div>

              <p className="text-xs leading-relaxed text-[#9CA9A0]">
                In <code className="font-mono text-[#EEF2ED]">ecdlp.live</code>, both our browser WASM worker and multi-threaded Rust CLI store only{" "}
                <strong className="text-[#EEF2ED]">Distinguished Points</strong> (points whose x-coordinate ends in{" "}
                <code className="font-mono text-[#EEF2ED]">k</code> zero bits) across parallel Montgomery-batched walks, enabling linear multi-core speedup with tiny memory overhead.
              </p>
            </div>
          )}

          {/* Bottom scale callout */}
          <div className="border-t border-[#232B27] pt-3.5 flex flex-wrap items-center justify-between gap-2">
            <div className="font-mono text-[11px] text-[#69776E] tabular">
              F_97: ~13 ops → 36b: 3.3×10⁵ → 52b: 8.4×10⁷ → 256b: 2¹²⁸
            </div>
            <Button variant="primary" size="sm" onClick={onJumpToArena36}>
              <Zap className="h-3.5 w-3.5" />
              <span>Run live 36-bit WASM rho</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>
      </div>
    </section>
  );
}
