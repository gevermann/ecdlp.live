import { ALL_CURVES, type CurveId } from "../curves";
import type { SpecialKeyNature, SpecialKeySlug } from "../specialKeys";

/**
 * Session-ready D1 handle: accepts either the primary D1Database binding or a
 * D1DatabaseSession if D1 Read Replication is enabled in the future.
 */
export type DbClient = Pick<D1Database, "prepare" | "batch">;

export interface BeaconRow {
  round: number;
  utc_date: string;
  beacon_time_sec: number;
  randomness_hex: string;
  signature_hex: string;
  verified_at_ms: number;
}

export interface DailyChallengeRow {
  round: number;
  curve_id: string;
  derivation_version?: string;
  counter: number;
  compressed_hex: string;
  uncompressed_hex: string | null;
  x_hex: string;
  y_hex: string | null;
  x25519_u_hex: string | null;
  derived_at_ms: number;
}

export interface PublicSubmissionRow {
  id: number;
  curve_id: string;
  round: number;
  utc_date: string;
  handle: string;
  binding?: string | null;
  signature_hex: string;
  public_key_hex: string;
  verified_at_ms: number;
  solve_ms: number;
  compute_ms: number | null;
  client_meta: string | null;
  beacon_randomness_hex?: string | null;
}

export interface AdminSubmissionRow extends PublicSubmissionRow {
  verified_by: string | null;
  submitter_ip: string | null;
  submitter_country: string | null;
  submitter_region: string | null;
  submitter_city: string | null;
  submitter_asn: number | null;
  submitter_as_org: string | null;
  submitter_colo: string | null;
  submitter_tls: string | null;
  submitter_user_agent: string | null;
  submitter_origin: string | null;
  submitter_ray_id: string | null;
}

export interface SubmitterTelemetry {
  ip: string | null;
  country: string | null;
  region: string | null;
  city: string | null;
  asn: number | null;
  asOrg: string | null;
  colo: string | null;
  tls: string | null;
  userAgent: string | null;
  origin: string | null;
  rayId: string | null;
}

export interface BreachedCanaryAlert {
  id: number;
  curveId: CurveId;
  displayName: string;
  handle: string;
  round: number;
  utcDate: string;
  solveMs: number;
  verifiedAtMs: number;
}

export interface BreachedSpecialKeyAlert {
  id: number;
  slug: SpecialKeySlug;
  name: string;
  curveId: CurveId;
  keyNature: SpecialKeyNature;
  breachInterpretation: string;
  handle: string;
  verifiedAtMs: number;
}

export interface SpecialSubmissionRow {
  id: number;
  slug: string;
  curve_id: string;
  handle: string;
  binding?: string | null;
  signature_hex: string;
  nonce_r_hex: string;
  public_key_hex: string;
  verified_at_ms: number;
  client_meta: string | null;
  verified_by: string | null;
}

export interface PublicSpecialSubmissionEntry {
  id: number;
  slug: SpecialKeySlug;
  curveId: CurveId;
  handle: string;
  binding?: string | null;
  signatureHex: string;
  publicKeyHex: string;
  verifiedAtMs: number;
  clientMeta: string | null;
  verifiedBy: string | null;
}

export interface PublicLeaderboardEntry {
  rank: number;
  id: number;
  curveId: CurveId;
  round: number;
  utcDate: string;
  handle: string;
  binding?: string | null;
  signatureHex: string;
  publicKeyHex: string;
  verifiedAtMs: number;
  solveMs: number;
  computeMs: number | null;
  clientMeta: string | null;
  beaconRandomnessHex: string | null;
}

/**
 * Append-only curve bitmask (NEVER renumber existing bits 0..23 in persisted solver_stats rows).
 */
export const CURVE_BITMASK: Readonly<Record<CurveId, number>> = {
  "ecdlp-36": 1,
  "ecdlp-52": 2,
  "ecdlp-64": 4,
  secp112r1: 8,
  p160: 16,
  p192: 32,
  ed25519: 64,
  secp256k1: 128,
  p256: 256,
  p384: 512,
  "ecdlp-80": 1024,
  "ecdlp-96": 2048,
  "ss-36": 4096,
  "ss-52": 8192,
  "ss-128": 16384,
  "bn-128": 32768,
  bn254: 65536,
  "bls12-381": 131072,
  "eccp-109": 262144,
  "ss-192": 524288,
  "ss-256": 1048576,
  "mnt4-126": 2097152,
  "ss-320": 4194304,
  "ss-384": 8388608,
  curve125: 16777216,
  "eccp-131": 33554432,
  secp144k1: 67108864,
  ed448: 134217728,
  p521: 268435456,
  brainpoolp256r1: 536870912,
  "cp3-240": 1073741824,
  "mnt6-159": 2147483648,
  fourq: 4294967296,
  "bn-96": 8589934592,
  "mnt4-298": 17179869184,
  "bls12-256": 34359738368,
  "mnt6-124": 68719476736,
  "bls24-509": 137438953472,
  "bls12-184": 274877906944,
  "ss-512": 549755813888,
  "ss-68": 1099511627776,
  "ss-224": 2199023255552,
};

export function curveBit(curveId: CurveId): number {
  return CURVE_BITMASK[curveId];
}

export function decodeCurveBitmask(mask: number): CurveId[] {
  const bigMask = BigInt(mask);
  const result: CurveId[] = [];
  for (const meta of ALL_CURVES) {
    if ((bigMask & BigInt(CURVE_BITMASK[meta.id])) !== 0n) {
      result.push(meta.id);
    }
  }
  return result;
}

export function isUniqueConstraintError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return (
    msg.includes("UNIQUE constraint failed") ||
    msg.includes("SQLITE_CONSTRAINT_UNIQUE") ||
    msg.includes("SQLITE_CONSTRAINT")
  );
}

export function mapPublicSubmissionRow(
  row: PublicSubmissionRow,
  rank: number
): PublicLeaderboardEntry {
  return {
    rank,
    id: row.id,
    curveId: row.curve_id as CurveId,
    round: row.round,
    utcDate: row.utc_date,
    handle: row.handle,
    ...(row.binding ? { binding: row.binding } : {}),
    signatureHex: row.signature_hex,
    publicKeyHex: row.public_key_hex,
    verifiedAtMs: row.verified_at_ms,
    solveMs: row.solve_ms,
    computeMs: row.compute_ms ?? null,
    clientMeta: row.client_meta,
    beaconRandomnessHex: row.beacon_randomness_hex ?? null,
  };
}
