import type { CurveId } from "@worker/curves";
import { cn } from "@/lib/format";

export type CurveFamilyId =
  | "weierstrass_a3"
  | "weierstrass_general"
  | "edwards"
  | "fourq_fp2"
  | "koblitz_j0"
  | "supersingular_k2"
  | "cp3_k3"
  | "mnt4_k4"
  | "mnt6_k6"
  | "bn_bls12";

export interface CurveFamilyMeta {
  id: CurveFamilyId;
  label: string;
  equation: string;
  tooltip: string;
}

const CURVE_FAMILIES: Record<CurveFamilyId, CurveFamilyMeta> = {
  weierstrass_a3: {
    id: "weierstrass_a3",
    label: "Short Weierstrass (a = −3)",
    equation: "y² = x³ − 3x + b",
    tooltip: "Short Weierstrass (a = −3): y² = x³ − 3x + b",
  },
  weierstrass_general: {
    id: "weierstrass_general",
    label: "General Weierstrass (a ≠ −3)",
    equation: "y² = x³ + ax + b",
    tooltip: "General Weierstrass (a ≠ −3, Δ > 0): y² = x³ + ax + b",
  },
  edwards: {
    id: "edwards",
    label: "Twisted Edwards / Montgomery",
    equation: "−x² + y² = 1 + dx²y²",
    tooltip: "Twisted Edwards / Montgomery: −x² + y² = 1 + dx²y²",
  },
  fourq_fp2: {
    id: "fourq_fp2",
    label: "Twisted Edwards Q-curve over GF(p²)",
    equation: "−x² + y² = 1 + dx²y² over GF((2¹²⁷ − 1)²)",
    tooltip: "FourQ twisted Edwards Q-curve over GF(p²) (4D GLV-GLS, h = 392)",
  },
  koblitz_j0: {
    id: "koblitz_j0",
    label: "Zero j-invariant (j = 0, GLV)",
    equation: "y² = x³ + 7",
    tooltip: "Zero j-invariant (j = 0, order-3 GLV): y² = x³ + 7",
  },
  supersingular_k2: {
    id: "supersingular_k2",
    label: "Supersingular (j = 1728, k = 2)",
    equation: "y² = x³ + x",
    tooltip: "Supersingular pairing curve (j = 1728, k = 2): y² = x³ + x",
  },
  cp3_k3: {
    id: "cp3_k3",
    label: "Cocks-Pinch pairing curve (D = 7, k = 3)",
    equation: "y² = x³ − 35x + 98 (k = 3)",
    tooltip: "Ordinary Cocks-Pinch pairing curve (D = 7, k = 3): y² = x³ − 35x + 98",
  },
  mnt4_k4: {
    id: "mnt4_k4",
    label: "MNT4 pairing curve (k = 4)",
    equation: "y² = x³ − 3x + b (k = 4)",
    tooltip: "Ordinary MNT4 pairing curve (a = −3, k = 4): y² = x³ − 3x + b",
  },
  mnt6_k6: {
    id: "mnt6_k6",
    label: "MNT6 pairing curve (k = 6)",
    equation: "y² = x³ + ax + b (k = 6)",
    tooltip: "Ordinary MNT6 pairing curve (composite k = 6): y² = x³ + ax + b",
  },
  bn_bls12: {
    id: "bn_bls12",
    label: "BN / BLS pairing curve (j = 0, k = 12 or 24)",
    equation: "y² = x³ + b (j = 0)",
    tooltip: "BN / BLS pairing curve (j = 0, k = 12 or 24): y² = x³ + b",
  },
};

const CURVE_TO_FAMILY: Record<CurveId, CurveFamilyId> = {
  "ecdlp-36": "weierstrass_a3",
  "ecdlp-52": "weierstrass_a3",
  "ecdlp-64": "weierstrass_a3",
  "ecdlp-80": "weierstrass_a3",
  "ecdlp-96": "weierstrass_a3",
  "eccp-109": "weierstrass_general",
  secp112r1: "weierstrass_a3",
  curve125: "edwards",
  "eccp-131": "weierstrass_general",
  secp144k1: "koblitz_j0",
  p160: "weierstrass_a3",
  p192: "weierstrass_a3",
  fourq: "fourq_fp2",
  ed25519: "edwards",
  secp256k1: "koblitz_j0",
  p256: "weierstrass_a3",
  brainpoolp256r1: "weierstrass_general",
  p384: "weierstrass_a3",
  ed448: "edwards",
  p521: "weierstrass_a3",
  "ss-36": "supersingular_k2",
  "ss-52": "supersingular_k2",
  "ss-68": "supersingular_k2",
  "ss-128": "supersingular_k2",
  "ss-192": "supersingular_k2",
  "ss-224": "supersingular_k2",
  "bn-96": "bn_bls12",
  "ss-256": "supersingular_k2",
  "mnt4-126": "mnt4_k4",
  "mnt6-124": "mnt6_k6",
  "ss-320": "supersingular_k2",
  "cp3-240": "cp3_k3",
  "mnt6-159": "mnt6_k6",
  "ss-384": "supersingular_k2",
  "bls12-184": "bn_bls12",
  "bn-128": "bn_bls12",
  "ss-512": "supersingular_k2",
  "mnt4-298": "mnt4_k4",
  "bls12-256": "bn_bls12",
  bn254: "bn_bls12",
  "bls12-381": "bn_bls12",
  "bls24-509": "bn_bls12",
};

export function getCurveFamilyMeta(curveId: CurveId): CurveFamilyMeta {
  return CURVE_FAMILIES[CURVE_TO_FAMILY[curveId]];
}

function findRealRoot(a: number, b: number, lo: number, hi: number): number {
  let l = lo;
  let h = hi;
  for (let i = 0; i < 40; i++) {
    const mid = 0.5 * (l + h);
    if (mid * mid * mid + a * mid + b < 0) {
      l = mid;
    } else {
      h = mid;
    }
  }
  return h;
}

/**
 * Plot a real Weierstrass branch y = ±√(x³ + ax + b) into a 16×16 viewBox.
 * Power-law sampling (u^1.5) clusters vertices near the vertical tangent at x = xRoot
 * while keeping smooth resolution across any pinched waist.
 */
function plotWeierstrassPath(
  a: number,
  b: number,
  xRoot: number,
  xMax: number,
  scaleX: number,
  scaleY: number,
  cx: number,
  cy: number,
  steps = 26
): string {
  const upper: string[] = [];
  const lower: string[] = [];
  for (let i = 0; i <= steps; i++) {
    const u = i / steps;
    const x = xRoot + Math.pow(u, 1.5) * (xMax - xRoot);
    const rhs = Math.max(0, x * x * x + a * x + b);
    const y = Math.sqrt(rhs);
    const px = (cx + x * scaleX).toFixed(2);
    const pyU = (cy - y * scaleY).toFixed(2);
    const pyL = (cy + y * scaleY).toFixed(2);
    upper.push(`${px} ${pyU}`);
    if (i > 0) {
      lower.unshift(`${px} ${pyL}`);
    }
  }
  return `M ${lower.join(" L ")} L ${upper.join(" L ")}`;
}

// Precomputed real E(ℝ) silhouettes on 16×16 viewBox (evaluated once at module load)
// 1. Canonical a = -3 Weierstrass waist: y² = x³ - 3x + 2.35
const PATH_WEIERSTRASS_WAIST = plotWeierstrassPath(
  -3,
  2.35,
  findRealRoot(-3, 2.35, -3, -1),
  2.25,
  2.9,
  1.9,
  8.2,
  8
);
// 2. Two-component Weierstrass (Δ > 0): isolated oval + open branch y² = x³ - 3x + 1
const PATH_WEIERSTRASS_OVAL =
  "M 2.3 8 C 2.3 5.7 5.5 5.4 6.5 8 C 5.5 10.6 2.3 10.3 2.3 8 Z";
const PATH_WEIERSTRASS_BRANCH = plotWeierstrassPath(
  -3,
  1.0,
  findRealRoot(-3, 1.0, 1.2, 2.0),
  2.65,
  4.1,
  1.95,
  2.6,
  8
);
// 3. Zero j-invariant unpinched pure cubic: y² = x³ + 2.4
const PATH_J0_CUBIC = plotWeierstrassPath(
  0,
  2.4,
  findRealRoot(0, 2.4, -2, 0),
  2.1,
  3.6,
  1.8,
  7.2,
  8
);
// 4. Supersingular j = 1728 sharp origin nose: y² = x³ + x (exact root at x = 0)
const PATH_SS_ORIGIN = plotWeierstrassPath(1, 0, 0, 2.05, 5.2, 1.95, 3.4, 8);
/**
 * Plot the real Edwards curve x² + y² = 1 - c·x²y² in polar coordinates around (8, 8).
 * Produces smooth rounded 4-fold lobes at axes and pinched waists on the diagonals.
 */
function plotEdwardsPath(c: number, radius: number, cx: number, cy: number, steps = 40): string {
  const pts: string[] = [];
  for (let i = 0; i < steps; i++) {
    const theta = (i / steps) * Math.PI * 2;
    const s = Math.sin(theta);
    const co = Math.cos(theta);
    const k = c * s * s * co * co;
    const r2 = k < 1e-9 ? 1 : (-1 + Math.sqrt(1 + 4 * k)) / (2 * k);
    const r = Math.sqrt(r2) * radius;
    pts.push(`${(cx + r * co).toFixed(2)} ${(cy + r * s).toFixed(2)}`);
  }
  return `M ${pts.join(" L ")} Z`;
}

// 5. Real Edwards 4-fold rounded clover: x² + y² = 1 - 18x²y²
const PATH_EDWARDS_REAL = plotEdwardsPath(18, 6.1, 8, 8);

interface CurveGlyphProps {
  curveId: CurveId;
  color?: string;
  size?: number;
  className?: string;
  /** Attach a hover title describing the curve's algebraic family and equation. */
  showTooltip?: boolean;
}

export function CurveGlyph({
  curveId,
  color = "currentColor",
  size = 14,
  className,
  showTooltip = true,
}: CurveGlyphProps) {
  const family = getCurveFamilyMeta(curveId);

  return (
    <span
      className={cn("inline-flex items-center justify-center shrink-0 leading-none", className)}
      style={{ width: size, height: size }}
      title={showTooltip ? family.tooltip : undefined}
      aria-hidden="true"
      data-curve-family={family.id}
    >
      <svg
        viewBox="0 0 16 16"
        width={size}
        height={size}
        className="block overflow-visible"
        focusable="false"
      >
        {family.id === "weierstrass_a3" && (
          <path
            d={PATH_WEIERSTRASS_WAIST}
            fill="none"
            stroke={color}
            strokeWidth="1.55"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}

        {family.id === "weierstrass_general" && (
          <>
            <path d={PATH_WEIERSTRASS_OVAL} fill="none" stroke={color} strokeWidth="1.45" />
            <path
              d={PATH_WEIERSTRASS_BRANCH}
              fill="none"
              stroke={color}
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </>
        )}

        {family.id === "edwards" && (
          <path
            d={PATH_EDWARDS_REAL}
            fill="none"
            stroke={color}
            strokeWidth="1.45"
            strokeLinejoin="round"
          />
        )}

        {family.id === "fourq_fp2" && (
          <>
            <path
              d={PATH_EDWARDS_REAL}
              fill="none"
              stroke={color}
              strokeWidth="1.45"
              strokeLinejoin="round"
            />
            <polygon points="8,5.7 10.3,8 8,10.3 5.7,8" fill={color} />
          </>
        )}

        {family.id === "koblitz_j0" && (
          <>
            <path
              d={PATH_J0_CUBIC}
              fill="none"
              stroke={color}
              strokeWidth="1.55"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <circle cx="9.6" cy="8" r="1.35" fill={color} />
          </>
        )}

        {family.id === "supersingular_k2" && (
          <>
            <path
              d={PATH_SS_ORIGIN}
              fill="none"
              stroke={color}
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d="M 8.5 5.2 A 2.8 2.8 0 0 1 8.5 10.8"
              fill="none"
              stroke={color}
              strokeWidth="1.2"
              strokeDasharray="1.6 1.6"
              strokeLinecap="round"
            />
          </>
        )}

        {family.id === "cp3_k3" && (
          <>
            <path
              d={PATH_WEIERSTRASS_WAIST}
              fill="none"
              stroke={color}
              strokeWidth="1.45"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <polygon points="10.2,6.0 12.1,9.5 8.3,9.5" fill={color} />
          </>
        )}

        {family.id === "mnt4_k4" && (
          <>
            <path
              d={PATH_WEIERSTRASS_WAIST}
              fill="none"
              stroke={color}
              strokeWidth="1.45"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <rect
              x="8.8"
              y="6.6"
              width="2.8"
              height="2.8"
              transform="rotate(45 10.2 8)"
              fill={color}
            />
          </>
        )}

        {family.id === "mnt6_k6" && (
          <>
            <path
              d={PATH_WEIERSTRASS_WAIST}
              fill="none"
              stroke={color}
              strokeWidth="1.45"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <polygon points="10.2,5.9 12.0,7.0 12.0,9.0 10.2,10.1 8.4,9.0 8.4,7.0" fill={color} />
          </>
        )}

        {family.id === "bn_bls12" && (
          <>
            <path
              d={PATH_J0_CUBIC}
              fill="none"
              stroke={color}
              strokeWidth="1.45"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d="M 13.6 5.2 C 9.4 5.8 8.4 7 8.4 8 C 8.4 9 9.4 10.2 13.6 10.8"
              fill="none"
              stroke={color}
              strokeWidth="1.25"
              strokeLinecap="round"
              opacity="0.78"
            />
          </>
        )}
      </svg>
    </span>
  );
}
