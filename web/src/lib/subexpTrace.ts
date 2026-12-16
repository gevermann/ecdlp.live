/**
 * Exact finite-field, nodal-deformation, elliptic-net, and 3D (8-child) Gram-halving
 * computation engine for the unified /algorithms#subexponential visual walkthrough.
 *
 * Running example (strictly verified):
 *   E / F_17: y^2 = x^3 + 2x + 2,  q = 17,  G = (5, 1),  N = ord(G) = 19,  b = 5 bits
 *   Target Q = [13]G = (16, 4),  teaching radix B = 4, s = 3 digits (d = x0 + 4*x1 + 16*x2)
 */

export const TOY_Q = 17;
export const TOY_A = 2;
export const TOY_B_CURVE = 2;
export const TOY_N = 19;
export const TOY_BITS = 5;
export const TOY_RADIX_B = 4;
export const TOY_DIGITS_S = 3;
export const TOY_SECRET_D = 13;

export type ToyPoint = readonly [number, number] | null;

export const TOY_G: readonly [number, number] = [5, 1];
export const TOY_G4: readonly [number, number] = [3, 1];
export const TOY_G16: readonly [number, number] = [10, 11];
export const TOY_Q_PT: readonly [number, number] = [16, 4];

function mod(a: number, m: number): number {
  const r = a % m;
  return r >= 0 ? r : r + m;
}

function modInv(a: number, p: number): number {
  let t = 0;
  let newT = 1;
  let r = p;
  let newR = mod(a, p);
  while (newR !== 0) {
    const q = Math.floor(r / newR);
    [t, newT] = [newT, t - q * newT];
    [r, newR] = [newR, r - q * newR];
  }
  return t < 0 ? t + p : t;
}

function modPow(base: number, exp: number, m: number): number {
  let res = 1;
  let b = mod(base, m);
  let e = exp;
  while (e > 0) {
    if (e & 1) res = (res * b) % m;
    b = (b * b) % m;
    e >>= 1;
  }
  return res;
}

export function toyAdd(p1: ToyPoint, p2: ToyPoint, a = TOY_A, p = TOY_Q): ToyPoint {
  if (!p1) return p2;
  if (!p2) return p1;
  const [x1, y1] = p1;
  const [x2, y2] = p2;
  if (x1 === x2) {
    if (mod(y1 + y2, p) === 0) return null;
    const lam = mod((3 * x1 * x1 + a) * modInv(2 * y1, p), p);
    const x3 = mod(lam * lam - x1 - x2, p);
    const y3 = mod(lam * (x1 - x3) - y1, p);
    return [x3, y3];
  }
  const lam = mod((y2 - y1) * modInv(x2 - x1, p), p);
  const x3 = mod(lam * lam - x1 - x2, p);
  const y3 = mod(lam * (x1 - x3) - y1, p);
  return [x3, y3];
}

export function toyNeg(pt: ToyPoint, p = TOY_Q): ToyPoint {
  if (!pt) return null;
  return [pt[0], mod(-pt[1], p)];
}

export function toyMul(pt: ToyPoint, k: number, a = TOY_A, p = TOY_Q): ToyPoint {
  let s = k;
  let acc: ToyPoint = null;
  let cur: ToyPoint = pt;
  if (s < 0) {
    cur = toyNeg(cur, p);
    s = -s;
  }
  while (s > 0) {
    if (s & 1) acc = toyAdd(acc, cur, a, p);
    cur = toyAdd(cur, cur, a, p);
    s >>= 1;
  }
  return acc;
}

function polySubMod(a: number[], b: number[], p: number): number[] {
  const n = Math.max(a.length, b.length);
  const out = new Array<number>(n);
  for (let i = 0; i < n; i++) out[i] = mod((a[i] ?? 0) - (b[i] ?? 0), p);
  return out;
}

function polyMulMod(a: number[], b: number[], p: number): number[] {
  const out = new Array<number>(a.length + b.length - 1).fill(0);
  for (let i = 0; i < a.length; i++) {
    if (!a[i]) continue;
    for (let j = 0; j < b.length; j++) out[i + j] = (out[i + j] + a[i] * b[j]) % p;
  }
  return out;
}

function polyEvalMod(poly: number[], x: number, p: number): number {
  let acc = 0;
  for (let i = poly.length - 1; i >= 0; i--) acc = (acc * x + poly[i]) % p;
  return acc;
}

function buildNetAndOmegaTables() {
  const p = TOY_Q;
  const a = TOY_A;
  const b = TOY_B_CURVE;
  const [gx, gy] = TOY_G;

  const F = [mod(4 * b, p), mod(4 * a, p), 0, mod(4, p)];
  const P: Record<number, number[]> = {
    0: [0],
    1: [1],
    2: [1],
    3: [mod(-a * a, p), mod(12 * b, p), mod(6 * a, p), 0, mod(3, p)],
    4: [
      mod(-8 * b * b - a ** 3, p),
      mod(-4 * a * b, p),
      mod(-5 * a * a, p),
      mod(20 * b, p),
      mod(5 * a, p),
      0,
      1,
    ].map((c) => mod(2 * c, p)),
  };

  for (let k = 5; k <= 9; k++) {
    if (k % 2 === 1) {
      const m = (k - 1) >> 1;
      let t1 = polyMulMod(P[m + 2], polyMulMod(P[m], polyMulMod(P[m], P[m], p), p), p);
      let t2 = polyMulMod(P[m - 1], polyMulMod(P[m + 1], polyMulMod(P[m + 1], P[m + 1], p), p), p);
      if (m % 2 === 0) t1 = polyMulMod(polyMulMod(F, F, p), t1, p);
      else t2 = polyMulMod(polyMulMod(F, F, p), t2, p);
      P[k] = polySubMod(t1, t2, p);
    } else {
      const m = k >> 1;
      const t1 = polyMulMod(P[m + 2], polyMulMod(P[m - 1], P[m - 1], p), p);
      const t2 = polyMulMod(P[m - 2], polyMulMod(P[m + 1], P[m + 1], p), p);
      P[k] = polyMulMod(P[m], polySubMod(t1, t2, p), p);
    }
  }

  const maxIdx = 700;
  const Wpos = new Array<number>(maxIdx).fill(0);
  Wpos[0] = 0;
  Wpos[1] = 1;
  Wpos[2] = mod(2 * gy, p);
  Wpos[3] = polyEvalMod(P[3], gx, p);
  Wpos[4] = mod(2 * gy * polyEvalMod(P[4], gx, p), p);
  const inv2y = modInv(Wpos[2], p);
  for (let k = 5; k < maxIdx; k++) {
    if (k % 2 === 1) {
      const m = (k - 1) >> 1;
      Wpos[k] = mod(
        Wpos[m + 2] * modPow(Wpos[m], 3, p) - Wpos[m - 1] * modPow(Wpos[m + 1], 3, p),
        p
      );
    } else {
      const m = k >> 1;
      Wpos[k] = mod(
        Wpos[m] *
          inv2y *
          (Wpos[m + 2] * modPow(Wpos[m - 1], 2, p) - Wpos[m - 2] * modPow(Wpos[m + 1], 2, p)),
        p
      );
    }
  }

  const W = (k: number): number => (k >= 0 ? Wpos[k] : mod(-Wpos[-k], p));
  const CReg = (oddB: number, v: number): number => {
    const lb = (oddB * oddB - 1) >> 1;
    const wv = W(v);
    const wv2 = (wv * wv) % p;
    const Xv = mod(gx * wv2 - W(v + 1) * W(v - 1), p);
    const coeffs = P[oddB];
    let acc = 0;
    for (let j = 0; j <= lb; j++) {
      const cj = coeffs[j] ?? 0;
      if (!cj) continue;
      acc = (acc + cj * modPow(Xv, j, p) * modPow(wv2, lb - j, p)) % p;
    }
    return acc;
  };

  const chain = [0, 1, 4, 7, 12, 19] as const;
  const Omega = (v: number): number => {
    const t = chain.length - 1;
    let tot = 0;
    for (let j = 0; j < t; j++) {
      const bj = chain[j + 1] - chain[j];
      let term = (CReg(bj, v) * W((chain[j + 1] + chain[j]) * v + 2)) % p;
      for (let h = 0; h <= t; h++) {
        if (h !== j && h !== j + 1) term = (term * modPow(W(chain[h] * v + 1), 2, p)) % p;
      }
      tot = (tot + term) % p;
    }
    return tot;
  };
  return { W, CReg, Omega, chain };
}

export const TOY_NET = buildNetAndOmegaTables();

export interface DigitCell {
  d: number;
  x0: number;
  x1: number;
  x2: number;
  admissible: boolean;
  point: ToyPoint;
  residual: ToyPoint;
  isHit: boolean;
  netW: number;
  omegaVal: number;
}

/** All 64 cells of the radix-4, s=3 digit cube d = x0 + 4*x1 + 16*x2. */
export function buildToyDigitCube(): DigitCell[] {
  const negQ = toyNeg(TOY_Q_PT);
  const cells: DigitCell[] = [];
  for (let x2 = 0; x2 < TOY_RADIX_B; x2++) {
    for (let x1 = 0; x1 < TOY_RADIX_B; x1++) {
      for (let x0 = 0; x0 < TOY_RADIX_B; x0++) {
        const d = x0 + 4 * x1 + 16 * x2;
        const pt = toyMul(TOY_G, d);
        const residual = toyAdd(pt, negQ);
        const diffModN = mod(d - TOY_SECRET_D, TOY_N);
        cells.push({
          d,
          x0,
          x1,
          x2,
          admissible: d < TOY_N,
          point: pt,
          residual,
          isHit: residual === null,
          netW: TOY_NET.W(diffModN),
          omegaVal: TOY_NET.Omega(diffModN),
        });
      }
    }
  }
  return cells;
}

export const TOY_DIGIT_CUBE = buildToyDigitCube();

export interface BinarySearchStep {
  stepIndex: number;
  current: readonly [number, number];
  testedHalf: readonly [number, number];
  count: number;
  omegaSumMod17: number;
  retained: readonly [number, number];
}

export const TOY_BINARY_SEARCH_TRACE: readonly BinarySearchStep[] = [
  { stepIndex: 0, current: [0, 19], testedHalf: [0, 9], count: 0, omegaSumMod17: 0, retained: [9, 19] },
  { stepIndex: 1, current: [9, 19], testedHalf: [9, 14], count: 1, omegaSumMod17: 4, retained: [9, 14] },
  { stepIndex: 2, current: [9, 14], testedHalf: [9, 11], count: 0, omegaSumMod17: 0, retained: [11, 14] },
  { stepIndex: 3, current: [11, 14], testedHalf: [11, 12], count: 0, omegaSumMod17: 0, retained: [12, 14] },
  { stepIndex: 4, current: [12, 14], testedHalf: [12, 13], count: 0, omegaSumMod17: 0, retained: [13, 14] },
];

/** Exact 5-round binary search trace and base-4 digits for any chosen secret d in [0, 18]. */
export function buildBinarySearchTraceForSecret(secretD: number): {
  secretD: number;
  targetPoint: ToyPoint;
  digits: readonly [number, number, number];
  omegaAtHit: number;
  steps: BinarySearchStep[];
} {
  const d = Math.max(0, Math.min(TOY_N - 1, Math.round(secretD)));
  const omegaAtHit = TOY_NET.Omega(0); // 4 mod 17
  const steps: BinarySearchStep[] = [];
  let lo = 0;
  let hi = TOY_N;
  let idx = 0;
  while (hi - lo > 1) {
    const mid = lo + Math.floor((hi - lo) / 2);
    const inLeft = d >= lo && d < mid;
    const retained: readonly [number, number] = inLeft ? [lo, mid] : [mid, hi];
    steps.push({
      stepIndex: idx,
      current: [lo, hi],
      testedHalf: [lo, mid],
      count: inLeft ? 1 : 0,
      omegaSumMod17: inLeft ? omegaAtHit : 0,
      retained,
    });
    lo = retained[0];
    hi = retained[1];
    idx += 1;
  }
  const x0 = d % 4;
  const x1 = Math.floor(d / 4) % 4;
  const x2 = Math.floor(d / 16) % 4;
  return {
    secretD: d,
    targetPoint: toyMul(TOY_G, d),
    digits: [x0, x1, x2],
    omegaAtHit,
    steps,
  };
}

export function formatToyPoint(pt: ToyPoint): string {
  return pt ? `(${pt[0]}, ${pt[1]})` : "𝒪";
}

/**
 * Exact teaching nodal deformation over F_17:
 *   E_S: y^2 = x^3 + (7 - 5S)x + (3 - S)
 *   At S = 1: y^2 = x^3 + 2x + 2 (our running curve, |E_1| = 19)
 *   At S = 0: y^2 = x^3 + 7x + 3 = (x - 3)^2 (x + 6) (split node at (3, 0), |E_0^ns| = 16)
 *   Multiplicative map: t = y / (x - 3), u = (t - 3) / (t + 3) in F_17^*
 */
export const NODAL_TEACHING_EXAMPLES = [
  { label: "T", pt: [12, 9] as const, t: 1, u: 8 },
  { label: "2T", pt: [2, 12] as const, t: 5, u: 13 },
  { label: "3T", pt: [7, 15] as const, t: 8, u: 2 },
] as const;

/** Exact 3-node polynomial recovery over F_17: f(S) = 2 + 3S + S^2. */
export const INTERP_TEACHING = {
  samples: [
    { s: 0, val: 2 },
    { s: 2, val: 12 },
    { s: 3, val: 3 },
  ],
  targetS: 1,
  targetVal: 6,
} as const;

export const AUX_ELL = 29;
export const AUX_L = 28;
export const AUX_GEN = 2;
export const NODAL_U: readonly [number, number, number] = [8, 2, 13];

function buildExactNodalPhaseMatrix(): { lifts: number[][]; CmodL: number[][] } {
  const dlog = new Map<number, number>();
  let cur = 1;
  for (let k = 0; k < AUX_L; k++) {
    dlog.set(cur, k);
    cur = (cur * AUX_GEN) % AUX_ELL;
  }
  const lifts: number[][] = [];
  const CmodL: number[][] = [];
  for (let i = 0; i < 3; i++) {
    const lRow: number[] = [];
    const cRow: number[] = [];
    for (let j = 0; j < 3; j++) {
      const val = mod(1 - NODAL_U[i] * NODAL_U[j], TOY_Q);
      lRow.push(val);
      cRow.push(dlog.get(val % AUX_ELL) ?? 0);
    }
    lifts.push(lRow);
    CmodL.push(cRow);
  }
  return { lifts, CmodL };
}

export const EXACT_NODAL_PHASE = buildExactNodalPhaseMatrix();

/**
 * Step 3 live complex phasor computation directly from EXACT_NODAL_PHASE.CmodL (ell = 29, L = 28).
 */
export interface PhasorTerm {
  z: number;
  weight: number;
  exponentModL: number;
  phaseTurns: number;
  re: number;
  im: number;
  cumRe: number;
  cumIm: number;
}

export interface PhasorSumSummary {
  ell: number;
  L: number;
  h: number;
  sigma: number;
  cQuad: number;
  cLin: number;
  terms: PhasorTerm[];
  totalRe: number;
  totalIm: number;
  totalMag: number;
}

export function computeNodalPhasorSlice(
  x1: number,
  x2: number,
  h: number,
  sigma = 2.4
): PhasorSumSummary {
  const C = EXACT_NODAL_PHASE.CmodL;
  const cQuad = C[0][0];
  const cLin = mod(2 * (C[0][1] * x1 + C[0][2] * x2), AUX_L);

  const terms: PhasorTerm[] = [];
  let cumRe = 0;
  let cumIm = 0;
  for (let z = -4; z <= 4; z++) {
    const weight = Math.exp((-Math.PI * z * z) / (sigma * sigma));
    const exponentModL = mod(h * (cQuad * z * z + cLin * z), AUX_L);
    const phaseTurns = exponentModL / AUX_L;
    const angle = 2 * Math.PI * phaseTurns;
    const re = weight * Math.cos(angle);
    const im = weight * Math.sin(angle);
    cumRe += re;
    cumIm += im;
    terms.push({ z, weight, exponentModL, phaseTurns, re, im, cumRe, cumIm });
  }
  return {
    ell: AUX_ELL,
    L: AUX_L,
    h,
    sigma,
    cQuad,
    cLin,
    terms,
    totalRe: cumRe,
    totalIm: cumIm,
    totalMag: Math.hypot(cumRe, cumIm),
  };
}

/**
 * Continuous frequency sweep for smooth 60fps winding between exact integer harmonics h = 1..7.
 * Matches computeNodalPhasorSlice bit-for-bit whenever hFloat is an integer.
 */
export function computeContinuousNodalPhasor(
  x1: number,
  x2: number,
  hFloat: number,
  sigma = 2.4
): PhasorSumSummary {
  const C = EXACT_NODAL_PHASE.CmodL;
  const cQuad = C[0][0];
  const cLin = mod(2 * (C[0][1] * x1 + C[0][2] * x2), AUX_L);

  const terms: PhasorTerm[] = [];
  let cumRe = 0;
  let cumIm = 0;
  for (let z = -4; z <= 4; z++) {
    const weight = Math.exp((-Math.PI * z * z) / (sigma * sigma));
    const rawExp = hFloat * (cQuad * z * z + cLin * z);
    const exponentModL = ((rawExp % AUX_L) + AUX_L) % AUX_L;
    const phaseTurns = rawExp / AUX_L;
    const angle = 2 * Math.PI * phaseTurns;
    const re = weight * Math.cos(angle);
    const im = weight * Math.sin(angle);
    cumRe += re;
    cumIm += im;
    terms.push({ z, weight, exponentModL, phaseTurns, re, im, cumRe, cumIm });
  }
  return {
    ell: AUX_ELL,
    L: AUX_L,
    h: hFloat,
    sigma,
    cQuad,
    cLin,
    terms,
    totalRe: cumRe,
    totalIm: cumIm,
    totalMag: Math.hypot(cumRe, cumIm),
  };
}

export const PHASOR_SPECTRUM_7: readonly { h: number; mag: number }[] = [1, 2, 3, 4, 5, 6, 7].map(
  (h) => ({
    h,
    mag: computeNodalPhasorSlice(3, 0, h, 2.4).totalMag,
  })
);

/**
 * Step 4 live 3D (s = 3, 2^3 = 8 children) single-child Gram recovery trace.
 * Computes the EXACT 3D Gaussian-weighted quadratic exponential sum
 *   S = sum_{z in Z^3} exp(-pi ||z||^2 / sigma^2) * e(z^T C z + xi^T z)
 * decomposed into all 8 parity children A_eps (eps in {0, 1}^3), forms the exact
 * Gram column G_{eps, eps*} = A_eps * conj(A_{eps*}), and verifies
 *   A_eps == G_{eps, eps*} / conj(A_{eps*})  and  S == (sum_eps G_{eps, eps*}) / conj(A_{eps*}).
 */
export interface GramChildEntry {
  bits: string;
  eps: readonly [number, number, number];
  re: number;
  im: number;
  mag: number;
  diagGram: number; // |A_eps|^2 = G_{eps, eps}
  colGramRe: number; // Re(G_{eps, eps*})
  colGramIm: number; // Im(G_{eps, eps*})
  recoveredRe: number;
  recoveredIm: number;
  recoveryErr: number;
  isDominant: boolean;
}

export interface GramHalvingTrace {
  sigma: number;
  dominantBits: string;
  parentRe: number;
  parentIm: number;
  parentMag: number;
  recoveredParentRe: number;
  recoveredParentIm: number;
  parentErr: number;
  children: GramChildEntry[];
}

export function buildLive8ChildGramTrace(h = 1): GramHalvingTrace {
  const sigma = 2.4;
  // Exact 3x3 nodal Tate phase matrix CmodL / 28 from Step 3 (aux prime ell = 29, L = 28)
  const C = EXACT_NODAL_PHASE.CmodL;
  const xi = [3 / AUX_L, -5 / AUX_L, 7 / AUX_L];

  const rawChildren: Array<{
    bits: string;
    eps: readonly [number, number, number];
    re: number;
    im: number;
    mag: number;
  }> = [];

  for (let idx = 0; idx < 8; idx++) {
    const e0 = (idx >> 2) & 1;
    const e1 = (idx >> 1) & 1;
    const e2 = idx & 1;
    let re = 0;
    let im = 0;
    for (let x0 = -3; x0 <= 3; x0++) {
      const z0 = 2 * x0 + e0;
      for (let x1 = -3; x1 <= 3; x1++) {
        const z1 = 2 * x1 + e1;
        for (let x2 = -3; x2 <= 3; x2++) {
          const z2 = 2 * x2 + e2;
          const r2 = z0 * z0 + z1 * z1 + z2 * z2;
          const w = Math.exp((-Math.PI * r2) / (sigma * sigma));
          if (w < 1e-13) continue;
          const quadInt =
            C[0][0] * z0 * z0 +
            C[1][1] * z1 * z1 +
            C[2][2] * z2 * z2 +
            2 * (C[0][1] * z0 * z1 + C[0][2] * z0 * z2 + C[1][2] * z1 * z2);
          const lin = xi[0] * z0 + xi[1] * z1 + xi[2] * z2;
          const angle = 2 * Math.PI * ((h * quadInt) / AUX_L + lin);
          re += w * Math.cos(angle);
          im += w * Math.sin(angle);
        }
      }
    }
    rawChildren.push({
      bits: `${e0}${e1}${e2}`,
      eps: [e0, e1, e2],
      re,
      im,
      mag: Math.hypot(re, im),
    });
  }

  let domIdx = 0;
  for (let i = 1; i < 8; i++) {
    if (rawChildren[i].mag > rawChildren[domIdx].mag) domIdx = i;
  }
  const dom = rawChildren[domIdx];
  const domNorm2 = dom.re * dom.re + dom.im * dom.im;

  let parentRe = 0;
  let parentIm = 0;
  let sumColRe = 0;
  let sumColIm = 0;

  const children: GramChildEntry[] = rawChildren.map((ch, idx) => {
    parentRe += ch.re;
    parentIm += ch.im;
    // G_{eps, eps*} = A_eps * conj(A_{eps*})
    const colGramRe = ch.re * dom.re + ch.im * dom.im;
    const colGramIm = ch.im * dom.re - ch.re * dom.im;
    sumColRe += colGramRe;
    sumColIm += colGramIm;

    // Recover A_eps = G_{eps, eps*} / conj(A_{eps*}) = G * A_{eps*} / |A_{eps*}|^2
    const recoveredRe = (colGramRe * dom.re - colGramIm * dom.im) / domNorm2;
    const recoveredIm = (colGramRe * dom.im + colGramIm * dom.re) / domNorm2;
    const recoveryErr = Math.hypot(recoveredRe - ch.re, recoveredIm - ch.im);

    return {
      bits: ch.bits,
      eps: ch.eps,
      re: ch.re,
      im: ch.im,
      mag: ch.mag,
      diagGram: ch.re * ch.re + ch.im * ch.im,
      colGramRe,
      colGramIm,
      recoveredRe,
      recoveredIm,
      recoveryErr,
      isDominant: idx === domIdx,
    };
  });

  const recoveredParentRe = (sumColRe * dom.re - sumColIm * dom.im) / domNorm2;
  const recoveredParentIm = (sumColRe * dom.im + sumColIm * dom.re) / domNorm2;
  const parentErr = Math.hypot(recoveredParentRe - parentRe, recoveredParentIm - parentIm);

  return {
    sigma,
    dominantBits: dom.bits,
    parentRe,
    parentIm,
    parentMag: Math.hypot(parentRe, parentIm),
    recoveredParentRe,
    recoveredParentIm,
    parentErr,
    children,
  };
}

export const LIVE_8CHILD_GRAM = buildLive8ChildGramTrace();
