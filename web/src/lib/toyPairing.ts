/**
 * Real, mathematically exact in-browser Tate pairing & MOV transfer engine
 * over small supersingular curves E/F_p: y^2 = x^3 + x (p ≡ 3 mod 4, k = 2).
 *
 * Uses distortion map psi(x, y) = (-x, i*y) into E(F_{p^2}) where F_{p^2} = F_p[i]/(i^2 + 1),
 * yielding a symmetric non-degenerate bilinear pairing:
 *   e(P, Q) = f_{r, P}(psi(Q))^((p^2 - 1) / r) in mu_r subset F_{p^2}^*.
 * Because k = 2 is even, vertical-line denominators lie in F_p^* and vanish under
 * the final exponentiation ((p - 1)(p + 1) / r).
 */

export interface Fp2 {
  re: bigint;
  im: bigint;
}

export interface ToyPoint {
  x: bigint;
  y: bigint;
}

export interface ToyPairingCurve {
  id: "ss-16" | "ss-20" | "ss-24";
  label: string;
  subgroupBits: number;
  fieldBits: number;
  p: bigint;
  r: bigint;
  cofactor: bigint;
  generator: ToyPoint;
  expectedSqrtOps: number;
}

export const TOY_PAIRING_CURVES: readonly ToyPairingCurve[] = [
  {
    id: "ss-16",
    label: "16-bit subgroup (21-bit p)",
    subgroupBits: 16,
    fieldBits: 21,
    p: 1966259n,
    r: 32771n,
    cofactor: 60n,
    generator: { x: 1720364n, y: 1364010n },
    expectedSqrtOps: 182,
  },
  {
    id: "ss-20",
    label: "20-bit subgroup (24-bit p)",
    subgroupBits: 20,
    fieldBits: 24,
    p: 14680651n,
    r: 524309n,
    cofactor: 28n,
    generator: { x: 6440787n, y: 33505n },
    expectedSqrtOps: 725,
  },
  {
    id: "ss-24",
    label: "24-bit subgroup (26-bit p)",
    subgroupBits: 24,
    fieldBits: 26,
    p: 33554467n,
    r: 8388617n,
    cofactor: 4n,
    generator: { x: 564967n, y: 31023575n },
    expectedSqrtOps: 2897,
  },
] as const;

function mod(a: bigint, p: bigint): bigint {
  const m = a % p;
  return m >= 0n ? m : m + p;
}

function modInv(a: bigint, p: bigint): bigint {
  let t = 0n;
  let newT = 1n;
  let r = p;
  let newR = mod(a, p);
  while (newR !== 0n) {
    const q = r / newR;
    [t, newT] = [newT, t - q * newT];
    [r, newR] = [newR, r - q * newR];
  }
  if (r !== 1n) throw new Error("Non-invertible element mod p");
  return t < 0n ? t + p : t;
}

export function fp2Mul(a: Fp2, b: Fp2, p: bigint): Fp2 {
  return {
    re: mod(a.re * b.re - a.im * b.im, p),
    im: mod(a.re * b.im + a.im * b.re, p),
  };
}

export function fp2Inv(a: Fp2, p: bigint): Fp2 {
  const norm = mod(a.re * a.re + a.im * a.im, p);
  const invNorm = modInv(norm, p);
  return {
    re: mod(a.re * invNorm, p),
    im: mod(-a.im * invNorm, p),
  };
}

export function fp2Pow(base: Fp2, exp: bigint, p: bigint): Fp2 {
  let res: Fp2 = { re: 1n, im: 0n };
  let b = base;
  let e = exp;
  while (e > 0n) {
    if (e & 1n) res = fp2Mul(res, b, p);
    b = fp2Mul(b, b, p);
    e >>= 1n;
  }
  return res;
}

export function fp2Eq(a: Fp2, b: Fp2): boolean {
  return a.re === b.re && a.im === b.im;
}

export function formatFp2(v: Fp2): string {
  return `${v.re.toString()} + ${v.im.toString()}i`;
}

export function ecAdd(P: ToyPoint | null, Q: ToyPoint | null, p: bigint): ToyPoint | null {
  if (!P) return Q;
  if (!Q) return P;
  if (P.x === Q.x) {
    if (mod(P.y + Q.y, p) === 0n) return null;
    const lam = mod((3n * P.x * P.x + 1n) * modInv(2n * P.y, p), p);
    const x3 = mod(lam * lam - 2n * P.x, p);
    const y3 = mod(lam * (P.x - x3) - P.y, p);
    return { x: x3, y: y3 };
  }
  const lam = mod((Q.y - P.y) * modInv(Q.x - P.x, p), p);
  const x3 = mod(lam * lam - P.x - Q.x, p);
  const y3 = mod(lam * (P.x - x3) - P.y, p);
  return { x: x3, y: y3 };
}

export function ecNeg(P: ToyPoint | null, p: bigint): ToyPoint | null {
  if (!P) return null;
  return { x: P.x, y: mod(-P.y, p) };
}

export function ecMul(k: bigint, P: ToyPoint | null, p: bigint): ToyPoint | null {
  if (!P || k === 0n) return null;
  let res: ToyPoint | null = null;
  let addend: ToyPoint | null = P;
  let e = k;
  while (e > 0n) {
    if (e & 1n) res = ecAdd(res, addend, p);
    addend = ecAdd(addend, addend, p);
    e >>= 1n;
  }
  return res;
}

export interface PairingEvalResult {
  value: Fp2;
  millerSteps: number;
  millerMs: number;
  finalExpMs: number;
  totalMs: number;
}

/**
 * Evaluates the symmetric reduced Tate pairing e(P, Q) = f_{r,P}(psi(Q))^((p^2 - 1)/r)
 * on E/F_p: y^2 = x^3 + x using Miller's algorithm with even-k denominator elimination.
 */
export function tatePairing(
  P: ToyPoint,
  Q: ToyPoint,
  curve: ToyPairingCurve
): PairingEvalResult {
  const { p, r } = curve;
  const qx = mod(-Q.x, p);
  const qy = mod(Q.y, p);

  const t0 = performance.now();
  let T: ToyPoint | null = P;
  let f: Fp2 = { re: 1n, im: 0n };
  const bits = r.toString(2).slice(1);
  let millerSteps = 0;

  for (const bit of bits) {
    millerSteps++;
    if (T) {
      const lam = mod((3n * T.x * T.x + 1n) * modInv(2n * T.y, p), p);
      const line: Fp2 = { re: mod(-T.y - lam * (qx - T.x), p), im: qy };
      f = fp2Mul(fp2Mul(f, f, p), line, p);
      T = ecAdd(T, T, p);
    } else {
      f = fp2Mul(f, f, p);
    }

    if (bit === "1") {
      if (T) {
        if (T.x === P.x && mod(T.y + P.y, p) === 0n) {
          // Vertical line x - P.x lies in F_p^* and cancels in final exponentiation
          T = null;
        } else {
          const lam = mod((P.y - T.y) * modInv(P.x - T.x, p), p);
          const line: Fp2 = { re: mod(-T.y - lam * (qx - T.x), p), im: qy };
          f = fp2Mul(f, line, p);
          T = ecAdd(T, P, p);
        }
      } else {
        T = P;
      }
    }
  }
  const t1 = performance.now();
  const finalExp = (p * p - 1n) / r;
  const value = fp2Pow(f, finalExp, p);
  const t2 = performance.now();

  return {
    value,
    millerSteps,
    millerMs: t1 - t0,
    finalExpMs: t2 - t1,
    totalMs: t2 - t0,
  };
}

export interface BilinearityResult {
  a: bigint;
  b: bigint;
  aP: ToyPoint;
  bQ: ToyPoint;
  ePQ: Fp2;
  eAPbQ: Fp2;
  ePQab: Fp2;
  matches: boolean;
  nonDegenerate: boolean;
  evalMs: number;
}

export function verifyBilinearity(
  curve: ToyPairingCurve,
  rawA: bigint,
  rawB: bigint
): BilinearityResult {
  const a = mod(rawA, curve.r - 1n) + 1n;
  const b = mod(rawB, curve.r - 1n) + 1n;
  const P = curve.generator;
  const aP = ecMul(a, P, curve.p)!;
  const bQ = ecMul(b, P, curve.p)!;

  const t0 = performance.now();
  const baseEval = tatePairing(P, P, curve);
  const lhsEval = tatePairing(aP, bQ, curve);
  const rhs = fp2Pow(baseEval.value, (a * b) % curve.r, curve.p);
  const t1 = performance.now();

  return {
    a,
    b,
    aP,
    bQ,
    ePQ: baseEval.value,
    eAPbQ: lhsEval.value,
    ePQab: rhs,
    matches: fp2Eq(lhsEval.value, rhs),
    nonDegenerate: !(baseEval.value.re === 1n && baseEval.value.im === 0n),
    evalMs: t1 - t0,
  };
}

function pointKey(P: ToyPoint | null): string {
  return P ? `${P.x}:${P.y}` : "INF";
}

function fp2Key(v: Fp2): string {
  return `${v.re}:${v.im}`;
}

export interface MovBenchmarkResult {
  curve: ToyPairingCurve;
  secretD: bigint;
  challengeQ: ToyPoint;
  g: Fp2;
  h: Fp2;
  pairingTransferMs: number;
  g1Solve: {
    recoveredD: bigint;
    groupOps: number;
    elapsedMs: number;
  };
  gtSolve: {
    recoveredD: bigint;
    fieldOps: number;
    elapsedMs: number;
  };
  exactMatch: boolean;
}

/**
 * Runs a real side-by-side MOV transfer experiment on E(F_p)[r] vs G_T subset F_{p^2}^*:
 * 1. Constructs challenge Q = [d]P in G1.
 * 2. Solves Q = [d]P directly in G1 via Baby-Step Giant-Step (counting real EC additions).
 * 3. Transfers the instance via e(P, P) -> g and e(Q, P) -> h = g^d in F_{p^2}^*,
 *    then solves h = g^d in G_T via BSGS (counting real F_{p^2} multiplications).
 */
export function runMovTransferBenchmark(
  curve: ToyPairingCurve,
  rawSecretD: bigint
): MovBenchmarkResult {
  const { p, r, generator: P } = curve;
  const secretD = mod(rawSecretD, r - 1n) + 1n;
  const Q = ecMul(secretD, P, p)!;

  const m = BigInt(Math.ceil(Math.sqrt(Number(r))));

  // Front 1: Solve Q = [d]P directly in G1 (elliptic curve group)
  const g1Start = performance.now();
  const g1Baby = new Map<string, bigint>();
  let curP: ToyPoint | null = null;
  let g1Ops = 0;
  for (let j = 0n; j < m; j++) {
    g1Baby.set(pointKey(curP), j);
    curP = ecAdd(curP, P, p);
    g1Ops++;
  }
  const negMP = ecNeg(ecMul(m, P, p), p);
  let gammaP: ToyPoint | null = Q;
  let recoveredG1 = -1n;
  for (let i = 0n; i <= m; i++) {
    const hit = g1Baby.get(pointKey(gammaP));
    if (hit !== undefined) {
      recoveredG1 = i * m + hit;
      break;
    }
    gammaP = ecAdd(gammaP, negMP, p);
    g1Ops++;
  }
  const g1End = performance.now();

  // Front 2: Transfer via Tate pairing into G_T subset F_{p^2}^*, then solve in F_{p^2}^*
  const pairStart = performance.now();
  const gEval = tatePairing(P, P, curve);
  const hEval = tatePairing(Q, P, curve);
  const pairEnd = performance.now();

  const gtStart = performance.now();
  const gtBaby = new Map<string, bigint>();
  let curG: Fp2 = { re: 1n, im: 0n };
  let gtOps = 0;
  for (let j = 0n; j < m; j++) {
    gtBaby.set(fp2Key(curG), j);
    curG = fp2Mul(curG, gEval.value, p);
    gtOps++;
  }
  const gInvM = fp2Inv(fp2Pow(gEval.value, m, p), p);
  let gammaG = hEval.value;
  let recoveredGT = -1n;
  for (let i = 0n; i <= m; i++) {
    const hit = gtBaby.get(fp2Key(gammaG));
    if (hit !== undefined) {
      recoveredGT = i * m + hit;
      break;
    }
    gammaG = fp2Mul(gammaG, gInvM, p);
    gtOps++;
  }
  const gtEnd = performance.now();

  return {
    curve,
    secretD,
    challengeQ: Q,
    g: gEval.value,
    h: hEval.value,
    pairingTransferMs: pairEnd - pairStart,
    g1Solve: {
      recoveredD: recoveredG1,
      groupOps: g1Ops,
      elapsedMs: g1End - g1Start,
    },
    gtSolve: {
      recoveredD: recoveredGT,
      fieldOps: gtOps,
      elapsedMs: gtEnd - gtStart,
    },
    exactMatch: recoveredG1 === secretD && recoveredGT === secretD,
  };
}
