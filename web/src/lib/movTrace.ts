/**
 * Exact BigInt Tate pairing & step-by-step Miller loop tracer for supersingular k = 2
 * curves E/F_p: y^2 = x^3 + x (p ≡ 3 mod 4, #E(F_p) = p + 1 = 4 * r).
 *
 * Powers both:
 *  - Plate IV ("Pairing transfer (MOV)") in EcdlpTutorial on E(F_283), r = 71
 *  - Live bit-by-bit Miller loop & final-exponentiation walkthrough on /curve/ss-36 and /curve/ss-52
 *
 * Uses distortion map psi(x, y) = (-x, i*y) into E(F_{p^2}) where F_{p^2} = F_p[i]/(i^2 + 1),
 * and evaluates the reduced modified Tate pairing:
 *   e(P, Q) = f_{r, P}(psi(Q))^{(p^2 - 1) / r} = (conj(f) * f^{-1})^4 in mu_r subset F_{p^2}^*.
 */

export interface Fp2Big {
  re: bigint;
  im: bigint;
}

export interface CurvePtBig {
  x: bigint;
  y: bigint;
}

export interface MillerBitStep {
  /** 1-based Miller iteration index (1 .. bitLen - 1) */
  step: number;
  /** Bit value of subgroup order r processed in this iteration */
  bit: 0 | 1;
  /** Point T on E(F_p) entering this iteration */
  tBefore: CurvePtBig | null;
  /** Point 2T after doubling (before optional +P) */
  tAfterDouble: CurvePtBig | null;
  /** Point T after optional +P */
  tAfter: CurvePtBig | null;
  /** Tangent slope lambda for doubling */
  doubleSlope: bigint | null;
  /** Secant slope lambda when bit === 1 (null if vertical line to O) */
  addSlope: bigint | null;
  /** True when bit === 1 hits the vertical line T + P = O (vanishes in final exp) */
  verticalAdd: boolean;
  /** Line evaluation l_{T,T}(psi(Q)) in F_{p^2}* */
  doubleLine: Fp2Big;
  /** Line evaluation l_{2T,P}(psi(Q)) when bit === 1 */
  addLine: Fp2Big | null;
  /** Running Miller accumulator f in F_{p^2}* after this bit */
  fAfter: Fp2Big;
  /** Normalized [re/p, im/p] in [0, 1]^2 for plotting */
  fNorm: [number, number];
}

export interface TracedTatePairing {
  p: bigint;
  r: bigint;
  rBinary: string;
  pPt: CurvePtBig;
  qPt: CurvePtBig;
  /** Distortion lift psi(Q) = (-qx mod p, i * qy) */
  distortedQx: bigint;
  distortedQy: bigint;
  /** Full bit-by-bit Miller loop history */
  steps: MillerBitStep[];
  /** Raw Miller output f_{r,P}(psi(Q)) before final exponentiation */
  fRaw: Fp2Big;
  fRawNorm: [number, number];
  /** Norm (re^2 + im^2 mod p) of raw Miller output (generally != 1) */
  fRawModNorm: bigint;
  /** After easy part f^{p-1} = conj(f) * f^{-1} (norm === 1 mod p, order divides p + 1 = 4r) */
  fEasy: Fp2Big;
  fEasyNorm: [number, number];
  /** Final reduced Tate value (f^{p-1})^4 in mu_r (norm === 1, val^r === 1) */
  value: Fp2Big;
  valueNorm: [number, number];
  /** Algebraic self-checks */
  normIsOne: boolean;
  orderDividesR: boolean;
}

export function modP(a: bigint, p: bigint): bigint {
  const m = a % p;
  return m >= 0n ? m : m + p;
}

export function modPow(base: bigint, exp: bigint, p: bigint): bigint {
  let res = 1n;
  let b = modP(base, p);
  let e = exp;
  while (e > 0n) {
    if (e & 1n) res = (res * b) % p;
    b = (b * b) % p;
    e >>= 1n;
  }
  return res;
}

export function modInv(a: bigint, p: bigint): bigint {
  let t = 0n;
  let newT = 1n;
  let r = p;
  let newR = modP(a, p);
  while (newR !== 0n) {
    const q = r / newR;
    [t, newT] = [newT, t - q * newT];
    [r, newR] = [newR, r - q * newR];
  }
  if (r !== 1n) throw new Error("Non-invertible residue mod p");
  return t < 0n ? t + p : t;
}

export function fp2Mul(a: Fp2Big, b: Fp2Big, p: bigint): Fp2Big {
  return {
    re: modP(a.re * b.re - a.im * b.im, p),
    im: modP(a.re * b.im + a.im * b.re, p),
  };
}

export function fp2Square(a: Fp2Big, p: bigint): Fp2Big {
  return {
    re: modP((a.re + a.im) * (a.re - a.im), p),
    im: modP(2n * a.re * a.im, p),
  };
}

export function fp2Conj(a: Fp2Big, p: bigint): Fp2Big {
  return { re: a.re, im: modP(-a.im, p) };
}

export function fp2Norm(a: Fp2Big, p: bigint): bigint {
  return modP(a.re * a.re + a.im * a.im, p);
}

export function fp2Inv(a: Fp2Big, p: bigint): Fp2Big {
  const invN = modInv(fp2Norm(a, p), p);
  return {
    re: modP(a.re * invN, p),
    im: modP(-a.im * invN, p),
  };
}

export function fp2Pow(base: Fp2Big, exp: bigint, p: bigint): Fp2Big {
  let res: Fp2Big = { re: 1n, im: 0n };
  let b = base;
  let e = exp;
  while (e > 0n) {
    if (e & 1n) res = fp2Mul(res, b, p);
    b = fp2Square(b, p);
    e >>= 1n;
  }
  return res;
}

export function normalizeCoord(val: bigint, p: bigint): number {
  // Keep precision even for 52-bit primes by shifting down if needed
  const bits = p.toString(2).length;
  if (bits <= 48) {
    return Number(val) / Number(p);
  }
  const shift = BigInt(bits - 44);
  return Number(val >> shift) / Number(p >> shift);
}

export function normalizeFp2(v: Fp2Big, p: bigint): [number, number] {
  return [normalizeCoord(v.re, p), normalizeCoord(v.im, p)];
}

export function ssAdd(p1: CurvePtBig | null, p2: CurvePtBig | null, p: bigint): CurvePtBig | null {
  if (!p1) return p2;
  if (!p2) return p1;
  if (p1.x === p2.x) {
    if (modP(p1.y + p2.y, p) === 0n) return null;
    const lam = modP((3n * p1.x * p1.x + 1n) * modInv(2n * p1.y, p), p);
    const x3 = modP(lam * lam - 2n * p1.x, p);
    const y3 = modP(lam * (p1.x - x3) - p1.y, p);
    return { x: x3, y: y3 };
  }
  const lam = modP((p2.y - p1.y) * modInv(p2.x - p1.x, p), p);
  const x3 = modP(lam * lam - p1.x - p2.x, p);
  const y3 = modP(lam * (p1.x - x3) - p1.y, p);
  return { x: x3, y: y3 };
}

export function ssMul(k: bigint, pt: CurvePtBig | null, p: bigint): CurvePtBig | null {
  if (!pt || k === 0n) return null;
  let acc: CurvePtBig | null = null;
  let cur: CurvePtBig | null = pt;
  let e = k;
  while (e > 0n) {
    if (e & 1n) acc = ssAdd(acc, cur, p);
    cur = ssAdd(cur, cur, p);
    e >>= 1n;
  }
  return acc;
}

/**
 * Decompresses a SEC1 compressed point (02/03 || x) on supersingular y^2 = x^3 + x (p ≡ 3 mod 4).
 */
export function decompressSupersingularPoint(
  compressedHex: string,
  p: bigint
): CurvePtBig | null {
  const clean = compressedHex.trim().replace(/^0x/i, "").toLowerCase();
  if (clean.length < 4) return null;
  const prefix = clean.slice(0, 2);
  if (prefix !== "02" && prefix !== "03") return null;
  const x = BigInt("0x" + clean.slice(2));
  if (x >= p) return null;
  const rhs = modP(x * x * x + x, p);
  let y = modPow(rhs, (p + 1n) / 4n, p);
  if (modP(y * y, p) !== rhs) return null;
  const wantOdd = prefix === "03";
  if ((y & 1n) === 1n !== wantOdd) {
    y = modP(-y, p);
  }
  return { x, y };
}

/**
 * Traces the full modified Tate pairing e(P, Q) = f_{r,P}(psi(Q))^{4(p-1)} in mu_r subset F_{p^2}*
 * on any supersingular curve y^2 = x^3 + x (p ≡ 3 mod 4, p + 1 = 4r).
 */
export function traceTatePairing(
  p: bigint,
  r: bigint,
  pPt: CurvePtBig,
  qPt: CurvePtBig
): TracedTatePairing {
  const qx = modP(-qPt.x, p);
  const qy = modP(qPt.y, p);
  const rBinary = r.toString(2);
  const bits = rBinary.slice(1);

  let t: CurvePtBig | null = pPt;
  let f: Fp2Big = { re: 1n, im: 0n };
  const steps: MillerBitStep[] = [];

  for (let i = 0; i < bits.length; i++) {
    const bit: 0 | 1 = bits[i] === "1" ? 1 : 0;
    const tBefore = t;
    let doubleSlope: bigint | null = null;
    let doubleLine: Fp2Big = { re: 1n, im: 0n };

    if (t) {
      doubleSlope = modP((3n * t.x * t.x + 1n) * modInv(2n * t.y, p), p);
      doubleLine = { re: modP(-t.y - doubleSlope * (qx - t.x), p), im: qy };
      f = fp2Mul(fp2Square(f, p), doubleLine, p);
      const x3 = modP(doubleSlope * doubleSlope - 2n * t.x, p);
      const y3 = modP(doubleSlope * (t.x - x3) - t.y, p);
      t = { x: x3, y: y3 };
    } else {
      f = fp2Square(f, p);
    }

    const tAfterDouble = t;
    let addSlope: bigint | null = null;
    let addLine: Fp2Big | null = null;
    let verticalAdd = false;

    if (bit === 1) {
      if (t) {
        if (t.x === pPt.x && modP(t.y + pPt.y, p) === 0n) {
          verticalAdd = true;
          t = null;
        } else {
          addSlope = modP((pPt.y - t.y) * modInv(pPt.x - t.x, p), p);
          addLine = { re: modP(-t.y - addSlope * (qx - t.x), p), im: qy };
          f = fp2Mul(f, addLine, p);
          const x3 = modP(addSlope * addSlope - t.x - pPt.x, p);
          const y3 = modP(addSlope * (t.x - x3) - t.y, p);
          t = { x: x3, y: y3 };
        }
      } else {
        t = pPt;
      }
    }

    steps.push({
      step: i + 1,
      bit,
      tBefore,
      tAfterDouble,
      tAfter: t,
      doubleSlope,
      addSlope,
      verticalAdd,
      doubleLine,
      addLine,
      fAfter: f,
      fNorm: normalizeFp2(f, p),
    });
  }

  const fRaw = f;
  const fRawModNorm = fp2Norm(fRaw, p);
  // Easy part: f^{p-1} = conj(f) * f^{-1} kills all F_p* factors and lands on norm-1 circle
  const fEasy = fp2Mul(fp2Conj(fRaw, p), fp2Inv(fRaw, p), p);
  // Cofactor clear: (f^{p-1})^4 lands in prime-order subgroup mu_r
  const value = fp2Square(fp2Square(fEasy, p), p);
  const normIsOne = fp2Norm(value, p) === 1n;
  const vr = fp2Pow(value, r, p);
  const orderDividesR = vr.re === 1n && vr.im === 0n;

  return {
    p,
    r,
    rBinary,
    pPt,
    qPt,
    distortedQx: qx,
    distortedQy: qy,
    steps,
    fRaw,
    fRawNorm: normalizeFp2(fRaw, p),
    fRawModNorm,
    fEasy,
    fEasyNorm: normalizeFp2(fEasy, p),
    value,
    valueNorm: normalizeFp2(value, p),
    normIsOne,
    orderDividesR,
  };
}

// ---------- Monograph Plate IV Curve: E(F_283): y^2 = x^3 + x (order 284 = 4 * 71) ----------
export const MOV_PLATE_P = 283n;
export const MOV_PLATE_R = 71n;
export const MOV_PLATE_G: CurvePtBig = { x: 159n, y: 39n };

export interface MovPlateData {
  allG1Points: CurvePtBig[];
  allMuRPoints: Fp2Big[];
  secretD: number;
  qPt: CurvePtBig;
  gTrace: TracedTatePairing;
  hTrace: TracedTatePairing;
  /** Conjugation-map Pollard rho walk inside mu_71 recovering d */
  gtWalk: {
    trail: Array<{ val: Fp2Big; a: bigint; b: bigint; step: number; conjugated: boolean }>;
    collisionA: { val: Fp2Big; a: bigint; b: bigint; step: number };
    collisionB: { val: Fp2Big; a: bigint; b: bigint; step: number };
    recoveredD: number;
    aDiff: number;
    bDiff: number;
  };
  /** Independent bilinearity check: e(Q, G) == e(G, G)^d */
  bilinearityMatches: boolean;
}

let cachedPlateSubgroups: {
  allG1Points: CurvePtBig[];
  allMuRPoints: Fp2Big[];
  gTrace: TracedTatePairing;
} | null = null;

function getPlateSubgroups() {
  if (cachedPlateSubgroups) return cachedPlateSubgroups;
  const gTrace = traceTatePairing(MOV_PLATE_P, MOV_PLATE_R, MOV_PLATE_G, MOV_PLATE_G);
  const allG1Points: CurvePtBig[] = [];
  const allMuRPoints: Fp2Big[] = [];
  let curP: CurvePtBig | null = MOV_PLATE_G;
  let curG: Fp2Big = gTrace.value;
  for (let k = 1; k < Number(MOV_PLATE_R); k++) {
    if (curP) allG1Points.push(curP);
    allMuRPoints.push(curG);
    curP = ssAdd(curP, MOV_PLATE_G, MOV_PLATE_P);
    curG = fp2Mul(curG, gTrace.value, MOV_PLATE_P);
  }
  cachedPlateSubgroups = { allG1Points, allMuRPoints, gTrace };
  return cachedPlateSubgroups;
}

function runToyGtConjugationRho(
  g: Fp2Big,
  h: Fp2Big,
  targetD: bigint,
  seedOffset: number
): MovPlateData["gtWalk"] {
  const p = MOV_PLATE_P;
  const r = MOV_PLATE_R;

  const canonical = (v: Fp2Big, a: bigint, b: bigint) => {
    if (v.im > p / 2n) {
      return { val: fp2Conj(v, p), a: modP(-a, r), b: modP(-b, r), conjugated: true };
    }
    return { val: v, a, b, conjugated: false };
  };

  for (let attempt = 0; attempt < 80; attempt++) {
    // Re-seed the 8-branch partition each attempt so negation-map 2-cycles are always escaped
    const branchSeed = seedOffset * 13 + attempt * 29;
    const branches: Array<{ val: Fp2Big; alpha: bigint; beta: bigint }> = [];
    for (let i = 0; i < 8; i++) {
      const alpha = modP(BigInt((5 + (attempt % 7)) * i + 3 + branchSeed), r - 1n) + 1n;
      const beta = modP(BigInt((11 + (attempt % 5)) * i + 7 + branchSeed * 2), r - 1n) + 1n;
      const val = fp2Mul(fp2Pow(g, alpha, p), fp2Pow(h, beta, p), p);
      branches.push({ val, alpha, beta });
    }

    let a = modP(BigInt(13 + attempt * 17 + seedOffset * 7), r - 1n) + 1n;
    let b = modP(BigInt(19 + attempt * 11 + seedOffset * 13), r - 1n) + 1n;
    let cur = fp2Mul(fp2Pow(g, a, p), fp2Pow(h, b, p), p);
    const seen = new Map<string, { val: Fp2Big; a: bigint; b: bigint; step: number }>();
    const trail: Array<{ val: Fp2Big; a: bigint; b: bigint; step: number; conjugated: boolean }> = [];

    for (let step = 0; step < 64; step++) {
      const c = canonical(cur, a, b);
      cur = c.val;
      a = c.a;
      b = c.b;
      const key = `${cur.re}:${cur.im}`;
      const rec = { val: cur, a, b, step };
      const prev = seen.get(key);
      if (prev) {
        const bDiff = modP(prev.b - b, r);
        const aDiff = modP(a - prev.a, r);
        if (bDiff !== 0n) {
          const recD = modP(aDiff * modInv(bDiff, r), r);
          const niceLength = attempt >= 24 || (trail.length >= 4 && trail.length <= 22);
          if (recD === targetD && niceLength) {
            trail.push({ ...rec, conjugated: c.conjugated });
            return {
              trail,
              collisionA: prev,
              collisionB: rec,
              recoveredD: Number(recD),
              aDiff: Number(aDiff),
              bDiff: Number(bDiff),
            };
          }
        }
        break;
      }
      seen.set(key, rec);
      trail.push({ ...rec, conjugated: c.conjugated });
      const idx = Number((cur.re + cur.im * 3n) & 7n);
      const br = branches[idx];
      cur = fp2Mul(cur, br.val, p);
      a = modP(a + br.alpha, r);
      b = modP(b + br.beta, r);
    }
  }
  throw new Error("Toy G_T conjugation rho did not collide");
}

export function buildMovPlateData(rawSecretD: number, seedOffset = 1): MovPlateData {
  const secretD = ((rawSecretD - 1) % 70 + 70) % 70 + 1;
  const dBig = BigInt(secretD);
  const { allG1Points, allMuRPoints, gTrace } = getPlateSubgroups();
  const qPt = ssMul(dBig, MOV_PLATE_G, MOV_PLATE_P)!;
  const hTrace = traceTatePairing(MOV_PLATE_P, MOV_PLATE_R, qPt, MOV_PLATE_G);
  const gd = fp2Pow(gTrace.value, dBig, MOV_PLATE_P);
  const bilinearityMatches =
    hTrace.value.re === gd.re && hTrace.value.im === gd.im;
  const gtWalk = runToyGtConjugationRho(gTrace.value, hTrace.value, dBig, seedOffset);
  return {
    allG1Points,
    allMuRPoints,
    secretD,
    qPt,
    gTrace,
    hTrace,
    gtWalk,
    bilinearityMatches,
  };
}

export function formatShortHex(v: bigint, maxDigits = 10): string {
  const s = v.toString(16);
  if (s.length <= maxDigits) return `0x${s}`;
  return `0x${s.slice(0, 5)}\u2026${s.slice(-4)}`;
}
