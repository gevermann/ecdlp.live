import { getCurveMeta, isBelowProductionLine, type CurveId } from "../curves";
import { getSpecialKeySpec, isSpecialKeySlug, type SpecialKeySlug } from "../specialKeys";
import { extractNonceCommitmentHex } from "./submissions";
import { curveBit, type DbClient, type SubmitterTelemetry } from "./types";

export type PendingKind = "curve" | "special";
export type PendingStatus = "pending_validation" | "approved" | "rejected";

export interface PendingValidationRow {
  id: number;
  kind: PendingKind;
  status: PendingStatus;
  curve_id: string;
  special_slug: string | null;
  round: number | null;
  utc_date: string | null;
  handle: string;
  signature_hex: string;
  nonce_r_hex: string;
  public_key_hex: string;
  submitted_at_ms: number;
  solve_ms: number | null;
  compute_ms: number | null;
  client_meta: string | null;
  verified_by: string | null;
  receipt_token_hash: string;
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
  reviewed_at_ms: number | null;
  reviewed_by: string | null;
  reviewer_note: string | null;
  accepted_submission_id: number | null;
}

function bytesToHex(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, "0");
  }
  return out;
}

export async function sha256HexUtf8(input: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
  return bytesToHex(new Uint8Array(digest));
}

export function generateReceiptToken(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return bytesToHex(bytes);
}

export async function hashReceiptTokenHex(rawToken: string): Promise<string> {
  return sha256HexUtf8(`ecdlp-pending-receipt-v1:${rawToken.trim().toLowerCase()}`);
}

export async function computePendingSignatureFingerprint(params: {
  kind: PendingKind;
  curveId: string;
  target: string | number;
  handle: string;
  publicKeyHex: string;
  signatureHex: string;
}): Promise<string> {
  return sha256HexUtf8(
    `${params.kind}|${params.curveId}|${params.target}|${params.handle}|${params.publicKeyHex.toLowerCase()}|${params.signatureHex.toLowerCase()}`
  );
}

function isMissingPendingTableError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return msg.includes("no such table: pending_validations");
}

function isUniqueConstraintError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return (
    msg.includes("UNIQUE constraint failed") ||
    msg.includes("SQLITE_CONSTRAINT_UNIQUE") ||
    msg.includes("SQLITE_CONSTRAINT")
  );
}

export interface RecordPendingCurveInput {
  curveId: CurveId;
  round: number;
  utcDate: string;
  handle: string;
  signatureHex: string;
  publicKeyHex: string;
  submittedAtMs: number;
  solveMs: number;
  computeMs: number | null;
  clientMeta: string | null;
  verifiedBy: string;
  telemetry: SubmitterTelemetry;
}

export type RecordPendingCurveResult =
  | {
      status: "pending_validation";
      pendingId: number;
      receiptToken: string;
      signatureFingerprintSha256: string;
    }
  | {
      status: "duplicate_handle";
      existingId: number;
      existingSolveMs: number;
    }
  | {
      status: "duplicate_signature";
      existingId: number;
      existingHandle: string;
      existingSolveMs: number;
    }
  | {
      status: "reused_nonce";
      existingId: number;
      existingHandle: string;
      nonceRHex: string;
    }
  | {
      status: "pending_duplicate_handle";
      pendingId: number;
      existingSolveMs: number | null;
    }
  | {
      status: "pending_duplicate_signature";
      pendingId: number;
    }
  | {
      status: "pending_reused_nonce";
      pendingId: number;
      nonceRHex: string;
    };

export async function recordPendingCurveSubmission(
  db: DbClient,
  input: RecordPendingCurveInput
): Promise<RecordPendingCurveResult> {
  const nonceRHex = extractNonceCommitmentHex(input.signatureHex);
  const receiptToken = generateReceiptToken();
  const receiptTokenHash = await hashReceiptTokenHex(receiptToken);
  const signatureFingerprintSha256 = await computePendingSignatureFingerprint({
    kind: "curve",
    curveId: input.curveId,
    target: input.round,
    handle: input.handle,
    publicKeyHex: input.publicKeyHex,
    signatureHex: input.signatureHex,
  });

  try {
    const results = await db.batch([
      db
        .prepare(
          `SELECT id, handle, solve_ms, signature_hex, nonce_r_hex
           FROM submissions
           WHERE curve_id = ? AND round = ?
             AND (handle = ? OR signature_hex = ? OR nonce_r_hex = ?)
           ORDER BY
             CASE
               WHEN handle = ? THEN 0
               WHEN signature_hex = ? THEN 1
               ELSE 2
             END
           LIMIT 1`
        )
        .bind(
          input.curveId,
          input.round,
          input.handle,
          input.signatureHex,
          nonceRHex,
          input.handle,
          input.signatureHex
        ),
      db
        .prepare(
          `INSERT INTO pending_validations (
             kind, status, curve_id, special_slug, round, utc_date, handle,
             signature_hex, nonce_r_hex, public_key_hex,
             submitted_at_ms, solve_ms, compute_ms, client_meta, verified_by, receipt_token_hash,
             submitter_ip, submitter_country, submitter_region, submitter_city,
             submitter_asn, submitter_as_org, submitter_colo, submitter_tls,
             submitter_user_agent, submitter_origin, submitter_ray_id
           )
           SELECT
             'curve', 'pending_validation', ?, NULL, ?, ?, ?,
             ?, ?, ?,
             ?, ?, ?, ?, ?, ?,
             ?, ?, ?, ?,
             ?, ?, ?, ?,
             ?, ?, ?
           WHERE NOT EXISTS (
             SELECT 1 FROM submissions
             WHERE curve_id = ? AND round = ?
               AND (handle = ? OR signature_hex = ? OR nonce_r_hex = ?)
           )
           RETURNING id`
        )
        .bind(
          input.curveId,
          input.round,
          input.utcDate,
          input.handle,
          input.signatureHex,
          nonceRHex,
          input.publicKeyHex,
          input.submittedAtMs,
          input.solveMs,
          input.computeMs,
          input.clientMeta,
          input.verifiedBy,
          receiptTokenHash,
          input.telemetry.ip,
          input.telemetry.country,
          input.telemetry.region,
          input.telemetry.city,
          input.telemetry.asn,
          input.telemetry.asOrg,
          input.telemetry.colo,
          input.telemetry.tls,
          input.telemetry.userAgent,
          input.telemetry.origin,
          input.telemetry.rayId,
          input.curveId,
          input.round,
          input.handle,
          input.signatureHex,
          nonceRHex
        ),
    ]);

    const acceptedConflict =
      ((results[0]?.results ?? [])[0] as
        | {
            id: number;
            handle: string;
            solve_ms: number;
            signature_hex: string;
            nonce_r_hex: string;
          }
        | undefined) ?? null;

    if (acceptedConflict) {
      if (acceptedConflict.handle === input.handle) {
        return {
          status: "duplicate_handle",
          existingId: acceptedConflict.id,
          existingSolveMs: acceptedConflict.solve_ms,
        };
      }
      if (acceptedConflict.signature_hex === input.signatureHex) {
        return {
          status: "duplicate_signature",
          existingId: acceptedConflict.id,
          existingHandle: acceptedConflict.handle,
          existingSolveMs: acceptedConflict.solve_ms,
        };
      }
      return {
        status: "reused_nonce",
        existingId: acceptedConflict.id,
        existingHandle: acceptedConflict.handle,
        nonceRHex,
      };
    }

    const inserted = (results[1]?.results?.[0] as { id: number } | undefined) ?? null;
    const pendingId = inserted?.id ?? (results[1]?.meta?.last_row_id as number) ?? 0;

    return {
      status: "pending_validation",
      pendingId,
      receiptToken,
      signatureFingerprintSha256,
    };
  } catch (err) {
    if (!isUniqueConstraintError(err)) {
      throw err;
    }

    const conflict = await db
      .prepare(
        `SELECT id, handle, solve_ms, signature_hex, nonce_r_hex
         FROM pending_validations
         WHERE kind = 'curve' AND status = 'pending_validation'
           AND curve_id = ? AND round = ?
           AND (handle = ? OR signature_hex = ? OR nonce_r_hex = ?)
         ORDER BY
           CASE
             WHEN handle = ? THEN 0
             WHEN signature_hex = ? THEN 1
             ELSE 2
           END
         LIMIT 1`
      )
      .bind(
        input.curveId,
        input.round,
        input.handle,
        input.signatureHex,
        nonceRHex,
        input.handle,
        input.signatureHex
      )
      .first<{
        id: number;
        handle: string;
        solve_ms: number | null;
        signature_hex: string;
        nonce_r_hex: string;
      }>();

    if (conflict && conflict.handle === input.handle) {
      return {
        status: "pending_duplicate_handle",
        pendingId: conflict.id,
        existingSolveMs: conflict.solve_ms,
      };
    }
    if (conflict && conflict.signature_hex === input.signatureHex) {
      return {
        status: "pending_duplicate_signature",
        pendingId: conflict.id,
      };
    }
    if (conflict && conflict.nonce_r_hex === nonceRHex) {
      return {
        status: "pending_reused_nonce",
        pendingId: conflict.id,
        nonceRHex,
      };
    }
    throw err;
  }
}

export interface RecordPendingSpecialInput {
  slug: SpecialKeySlug;
  curveId: CurveId;
  handle: string;
  signatureHex: string;
  publicKeyHex: string;
  submittedAtMs: number;
  clientMeta: string | null;
  verifiedBy: string;
  telemetry: SubmitterTelemetry;
}

export type RecordPendingSpecialResult =
  | {
      status: "pending_validation";
      pendingId: number;
      receiptToken: string;
      signatureFingerprintSha256: string;
    }
  | {
      status: "duplicate_handle";
      existingId: number;
    }
  | {
      status: "duplicate_signature";
      existingId: number;
      existingHandle: string;
    }
  | {
      status: "reused_nonce";
      existingId: number;
      existingHandle: string;
      nonceRHex: string;
    }
  | {
      status: "pending_duplicate_handle";
      pendingId: number;
    }
  | {
      status: "pending_duplicate_signature";
      pendingId: number;
    }
  | {
      status: "pending_reused_nonce";
      pendingId: number;
      nonceRHex: string;
    };

export async function recordPendingSpecialSubmission(
  db: DbClient,
  input: RecordPendingSpecialInput
): Promise<RecordPendingSpecialResult> {
  const nonceRHex = extractNonceCommitmentHex(input.signatureHex);
  const receiptToken = generateReceiptToken();
  const receiptTokenHash = await hashReceiptTokenHex(receiptToken);
  const signatureFingerprintSha256 = await computePendingSignatureFingerprint({
    kind: "special",
    curveId: input.curveId,
    target: input.slug,
    handle: input.handle,
    publicKeyHex: input.publicKeyHex,
    signatureHex: input.signatureHex,
  });

  try {
    const results = await db.batch([
      db
        .prepare(
          `SELECT id, handle, signature_hex, nonce_r_hex
           FROM special_submissions
           WHERE slug = ?
             AND (handle = ? OR signature_hex = ? OR nonce_r_hex = ?)
           ORDER BY
             CASE
               WHEN handle = ? THEN 0
               WHEN signature_hex = ? THEN 1
               ELSE 2
             END
           LIMIT 1`
        )
        .bind(
          input.slug,
          input.handle,
          input.signatureHex,
          nonceRHex,
          input.handle,
          input.signatureHex
        ),
      db
        .prepare(
          `INSERT INTO pending_validations (
             kind, status, curve_id, special_slug, round, utc_date, handle,
             signature_hex, nonce_r_hex, public_key_hex,
             submitted_at_ms, solve_ms, compute_ms, client_meta, verified_by, receipt_token_hash,
             submitter_ip, submitter_country, submitter_region, submitter_city,
             submitter_asn, submitter_as_org, submitter_colo, submitter_tls,
             submitter_user_agent, submitter_origin, submitter_ray_id
           )
           SELECT
             'special', 'pending_validation', ?, ?, NULL, NULL, ?,
             ?, ?, ?,
             ?, NULL, NULL, ?, ?, ?,
             ?, ?, ?, ?,
             ?, ?, ?, ?,
             ?, ?, ?
           WHERE NOT EXISTS (
             SELECT 1 FROM special_submissions
             WHERE slug = ?
               AND (handle = ? OR signature_hex = ? OR nonce_r_hex = ?)
           )
           RETURNING id`
        )
        .bind(
          input.curveId,
          input.slug,
          input.handle,
          input.signatureHex,
          nonceRHex,
          input.publicKeyHex,
          input.submittedAtMs,
          input.clientMeta,
          input.verifiedBy,
          receiptTokenHash,
          input.telemetry.ip,
          input.telemetry.country,
          input.telemetry.region,
          input.telemetry.city,
          input.telemetry.asn,
          input.telemetry.asOrg,
          input.telemetry.colo,
          input.telemetry.tls,
          input.telemetry.userAgent,
          input.telemetry.origin,
          input.telemetry.rayId,
          input.slug,
          input.handle,
          input.signatureHex,
          nonceRHex
        ),
    ]);

    const acceptedConflict =
      ((results[0]?.results ?? [])[0] as
        | {
            id: number;
            handle: string;
            signature_hex: string;
            nonce_r_hex: string;
          }
        | undefined) ?? null;

    if (acceptedConflict) {
      if (acceptedConflict.handle === input.handle) {
        return { status: "duplicate_handle", existingId: acceptedConflict.id };
      }
      if (acceptedConflict.signature_hex === input.signatureHex) {
        return {
          status: "duplicate_signature",
          existingId: acceptedConflict.id,
          existingHandle: acceptedConflict.handle,
        };
      }
      return {
        status: "reused_nonce",
        existingId: acceptedConflict.id,
        existingHandle: acceptedConflict.handle,
        nonceRHex,
      };
    }

    const inserted = (results[1]?.results?.[0] as { id: number } | undefined) ?? null;
    const pendingId = inserted?.id ?? (results[1]?.meta?.last_row_id as number) ?? 0;

    return {
      status: "pending_validation",
      pendingId,
      receiptToken,
      signatureFingerprintSha256,
    };
  } catch (err) {
    if (!isUniqueConstraintError(err)) {
      throw err;
    }

    const conflict = await db
      .prepare(
        `SELECT id, handle, signature_hex, nonce_r_hex
         FROM pending_validations
         WHERE kind = 'special' AND status = 'pending_validation'
           AND special_slug = ?
           AND (handle = ? OR signature_hex = ? OR nonce_r_hex = ?)
         ORDER BY
           CASE
             WHEN handle = ? THEN 0
             WHEN signature_hex = ? THEN 1
             ELSE 2
           END
         LIMIT 1`
      )
      .bind(
        input.slug,
        input.handle,
        input.signatureHex,
        nonceRHex,
        input.handle,
        input.signatureHex
      )
      .first<{
        id: number;
        handle: string;
        signature_hex: string;
        nonce_r_hex: string;
      }>();

    if (conflict && conflict.handle === input.handle) {
      return { status: "pending_duplicate_handle", pendingId: conflict.id };
    }
    if (conflict && conflict.signature_hex === input.signatureHex) {
      return { status: "pending_duplicate_signature", pendingId: conflict.id };
    }
    if (conflict && conflict.nonce_r_hex === nonceRHex) {
      return {
        status: "pending_reused_nonce",
        pendingId: conflict.id,
        nonceRHex,
      };
    }
    throw err;
  }
}

/**
 * Returns anonymous pending counts per curve_id and total pending special (Vault) count.
 * Gracefully returns empty results if migration 0019 has not yet been applied.
 */
export async function queryPendingValidationSummaryCounts(db: DbClient): Promise<{
  curveCounts: Map<string, number>;
  specialCounts: Map<string, number>;
  totalPendingCurves: number;
  totalPendingSpecial: number;
}> {
  const curveCounts = new Map<string, number>();
  const specialCounts = new Map<string, number>();
  let totalPendingCurves = 0;
  let totalPendingSpecial = 0;

  try {
    const res = await db
      .prepare(
        `SELECT kind, curve_id, special_slug, COUNT(*) AS cnt
         FROM pending_validations
         WHERE status = 'pending_validation'
         GROUP BY kind, curve_id, special_slug`
      )
      .all<{
        kind: PendingKind;
        curve_id: string;
        special_slug: string | null;
        cnt: number;
      }>();

    for (const row of res.results ?? []) {
      const count = Number(row.cnt ?? 0);
      if (row.kind === "curve") {
        curveCounts.set(row.curve_id, (curveCounts.get(row.curve_id) ?? 0) + count);
        totalPendingCurves += count;
      } else if (row.kind === "special" && row.special_slug) {
        specialCounts.set(row.special_slug, (specialCounts.get(row.special_slug) ?? 0) + count);
        totalPendingSpecial += count;
      }
    }
  } catch (err) {
    if (!isMissingPendingTableError(err)) {
      throw err;
    }
  }

  return { curveCounts, specialCounts, totalPendingCurves, totalPendingSpecial };
}

/**
 * Anonymous count of pending validations for a single curve (for viewed round and overall).
 */
export async function queryPendingCountForCurve(
  db: DbClient,
  curveId: CurveId,
  round: number
): Promise<{ pendingRoundCount: number; pendingCurveCount: number }> {
  try {
    const row = await db
      .prepare(
        `SELECT
           COUNT(*) AS total_cnt,
           SUM(CASE WHEN round = ? THEN 1 ELSE 0 END) AS round_cnt
         FROM pending_validations
         WHERE kind = 'curve' AND status = 'pending_validation' AND curve_id = ?`
      )
      .bind(round, curveId)
      .first<{ total_cnt: number; round_cnt: number | null }>();
    return {
      pendingCurveCount: Number(row?.total_cnt ?? 0),
      pendingRoundCount: Number(row?.round_cnt ?? 0),
    };
  } catch (err) {
    if (isMissingPendingTableError(err)) {
      return { pendingRoundCount: 0, pendingCurveCount: 0 };
    }
    throw err;
  }
}

export async function queryPendingCountForSpecialKey(
  db: DbClient,
  slug: SpecialKeySlug
): Promise<number> {
  try {
    const row = await db
      .prepare(
        `SELECT COUNT(*) AS cnt
         FROM pending_validations
         WHERE kind = 'special' AND status = 'pending_validation' AND special_slug = ?`
      )
      .bind(slug)
      .first<{ cnt: number }>();
    return Number(row?.cnt ?? 0);
  } catch (err) {
    if (isMissingPendingTableError(err)) {
      return 0;
    }
    throw err;
  }
}

export interface PendingStatusLookupResult {
  pendingId: number;
  kind: PendingKind;
  status: PendingStatus;
  curveId: CurveId;
  specialSlug: SpecialKeySlug | null;
  round: number | null;
  utcDate: string | null;
  submittedAtMs: number;
  solveMs: number | null;
  reviewedAtMs: number | null;
  acceptedSubmissionId: number | null;
  canonicalPath: string | null;
}

export async function getPendingStatusByToken(
  db: DbClient,
  rawToken: string
): Promise<PendingStatusLookupResult | null> {
  const clean = rawToken.trim().toLowerCase();
  if (!/^[0-9a-f]{32}$/.test(clean)) return null;
  const hash = await hashReceiptTokenHex(clean);
  try {
    const row = await db
      .prepare(
        `SELECT id, kind, status, curve_id, special_slug, round, utc_date,
                submitted_at_ms, solve_ms, reviewed_at_ms, accepted_submission_id
         FROM pending_validations
         WHERE receipt_token_hash = ?`
      )
      .bind(hash)
      .first<{
        id: number;
        kind: PendingKind;
        status: PendingStatus;
        curve_id: string;
        special_slug: string | null;
        round: number | null;
        utc_date: string | null;
        submitted_at_ms: number;
        solve_ms: number | null;
        reviewed_at_ms: number | null;
        accepted_submission_id: number | null;
      }>();
    if (!row) return null;

    let canonicalPath: string | null = null;
    if (row.status === "approved") {
      if (row.kind === "curve" && row.accepted_submission_id) {
        canonicalPath = `/proof/${row.accepted_submission_id}`;
      } else if (row.kind === "special" && row.special_slug) {
        canonicalPath = `/vault/${row.special_slug}`;
      }
    }

    return {
      pendingId: row.id,
      kind: row.kind,
      status: row.status,
      curveId: row.curve_id as CurveId,
      specialSlug: (row.special_slug as SpecialKeySlug | null) ?? null,
      round: row.round,
      utcDate: row.utc_date,
      submittedAtMs: row.submitted_at_ms,
      solveMs: row.solve_ms,
      reviewedAtMs: row.reviewed_at_ms,
      acceptedSubmissionId: row.accepted_submission_id,
      canonicalPath,
    };
  } catch (err) {
    if (isMissingPendingTableError(err)) {
      return null;
    }
    throw err;
  }
}

export async function getPendingValidationById(
  db: DbClient,
  kind: PendingKind,
  id: number
): Promise<PendingValidationRow | null> {
  try {
    const row = await db
      .prepare("SELECT * FROM pending_validations WHERE id = ? AND kind = ?")
      .bind(id, kind)
      .first<PendingValidationRow>();
    return row ?? null;
  } catch (err) {
    if (isMissingPendingTableError(err)) {
      return null;
    }
    throw err;
  }
}

export interface AdminPendingItem {
  id: number;
  kind: PendingKind;
  status: PendingStatus;
  curveId: CurveId;
  curveDisplayName: string;
  effectiveSecurityBits: number;
  isCanaryImpact: boolean;
  specialSlug: SpecialKeySlug | null;
  specialName: string | null;
  keyNature: string | null;
  breachInterpretation: string | null;
  round: number | null;
  utcDate: string | null;
  handle: string;
  signatureHex: string;
  publicKeyHex: string;
  submittedAtMs: number;
  solveMs: number | null;
  computeMs: number | null;
  clientMeta: string | null;
  verifiedBy: string | null;
  signatureFingerprintSha256: string;
  reviewedAtMs: number | null;
  reviewedBy: string | null;
  reviewerNote: string | null;
  acceptedSubmissionId: number | null;
  submitter: SubmitterTelemetry;
}

export async function listAdminPendingValidations(
  db: DbClient,
  opts: { status?: PendingStatus | "all"; limit?: number } = {}
): Promise<{
  counts: { pending: number; approved: number; rejected: number };
  items: AdminPendingItem[];
}> {
  const status = opts.status ?? "pending_validation";
  const limit = Math.min(200, Math.max(1, opts.limit ?? 100));

  let rows: PendingValidationRow[] = [];
  const counts = { pending: 0, approved: 0, rejected: 0 };

  try {
    const whereClause = status === "all" ? "" : "WHERE status = ?";
    const listStmt =
      status === "all"
        ? db
            .prepare(
              `SELECT * FROM pending_validations
               ORDER BY submitted_at_ms ASC, id ASC
               LIMIT ?`
            )
            .bind(limit)
        : db
            .prepare(
              `SELECT * FROM pending_validations
               ${whereClause}
               ORDER BY submitted_at_ms ASC, id ASC
               LIMIT ?`
            )
            .bind(status, limit);

    const [listRes, countRes] = await db.batch([
      listStmt,
      db.prepare("SELECT status, COUNT(*) AS cnt FROM pending_validations GROUP BY status"),
    ]);

    rows = (listRes?.results ?? []) as PendingValidationRow[];
    for (const r of (countRes?.results ?? []) as Array<{ status: PendingStatus; cnt: number }>) {
      if (r.status === "pending_validation") counts.pending = Number(r.cnt ?? 0);
      else if (r.status === "approved") counts.approved = Number(r.cnt ?? 0);
      else if (r.status === "rejected") counts.rejected = Number(r.cnt ?? 0);
    }
  } catch (err) {
    if (!isMissingPendingTableError(err)) {
      throw err;
    }
  }

  const mapped: AdminPendingItem[] = await Promise.all(
    rows.map(async (row) => {
      const curveId = row.curve_id as CurveId;
      const meta = getCurveMeta(curveId);
      const spec =
        row.kind === "special" && row.special_slug && isSpecialKeySlug(row.special_slug)
          ? getSpecialKeySpec(row.special_slug)
          : null;
      const fp = await computePendingSignatureFingerprint({
        kind: row.kind,
        curveId: row.curve_id,
        target: row.kind === "special" ? (row.special_slug ?? "") : (row.round ?? 0),
        handle: row.handle,
        publicKeyHex: row.public_key_hex,
        signatureHex: row.signature_hex,
      });

      return {
        id: row.id,
        kind: row.kind,
        status: row.status,
        curveId,
        curveDisplayName: meta.displayName,
        effectiveSecurityBits: meta.effectiveSecurityBits,
        isCanaryImpact: row.kind === "special" || meta.belowProductionLine,
        specialSlug: spec ? spec.slug : null,
        specialName: spec ? spec.name : null,
        keyNature: spec ? spec.keyNature : null,
        breachInterpretation: spec ? spec.breachInterpretation : null,
        round: row.round,
        utcDate: row.utc_date,
        handle: row.handle,
        signatureHex: row.signature_hex,
        publicKeyHex: row.public_key_hex,
        submittedAtMs: row.submitted_at_ms,
        solveMs: row.solve_ms,
        computeMs: row.compute_ms,
        clientMeta: row.client_meta,
        verifiedBy: row.verified_by,
        signatureFingerprintSha256: fp,
        reviewedAtMs: row.reviewed_at_ms,
        reviewedBy: row.reviewed_by,
        reviewerNote: row.reviewer_note,
        acceptedSubmissionId: row.accepted_submission_id,
        submitter: {
          ip: row.submitter_ip,
          country: row.submitter_country,
          region: row.submitter_region,
          city: row.submitter_city,
          asn: row.submitter_asn,
          asOrg: row.submitter_as_org,
          colo: row.submitter_colo,
          tls: row.submitter_tls,
          userAgent: row.submitter_user_agent,
          origin: row.submitter_origin,
          rayId: row.submitter_ray_id,
        },
      };
    })
  );

  // Impact order for pending review: Vault & Production canaries first, then descending security bits, then FIFO
  if (status === "pending_validation") {
    mapped.sort((a, b) => {
      if (a.isCanaryImpact !== b.isCanaryImpact) return a.isCanaryImpact ? -1 : 1;
      if (a.kind !== b.kind) return a.kind === "special" ? -1 : 1;
      if (a.effectiveSecurityBits !== b.effectiveSecurityBits) {
        return b.effectiveSecurityBits - a.effectiveSecurityBits;
      }
      return a.submittedAtMs - b.submittedAtMs || a.id - b.id;
    });
  } else {
    mapped.sort((a, b) => (b.reviewedAtMs ?? b.submittedAtMs) - (a.reviewedAtMs ?? a.submittedAtMs));
  }

  return { counts, items: mapped };
}

export type ApprovePendingCurveResult =
  | {
      status: "approved";
      submissionId: number;
      dailyRank: number;
      isFirstBlood: boolean;
      isFirstEver: boolean;
      isAllTimeRecord: boolean;
      previousRecordSolveMs: number | null;
      isProductionBreach: boolean;
    }
  | {
      status: "already_processed";
      currentStatus: PendingStatus;
      acceptedSubmissionId: number | null;
    }
  | {
      status: "conflict";
      error: string;
    };

export async function approvePendingCurveAtomically(
  db: DbClient,
  row: PendingValidationRow,
  opts: { reviewedBy: string; reviewerNote: string | null; reviewedAtMs?: number }
): Promise<ApprovePendingCurveResult> {
  const curveId = row.curve_id as CurveId;
  const round = row.round!;
  const utcDate = row.utc_date!;
  const handle = row.handle;
  const solveMs = row.solve_ms!;
  const verifiedAtMs = row.submitted_at_ms;
  const bit = curveBit(curveId);
  const isProd = isBelowProductionLine(curveId);
  const reviewedAtMs = opts.reviewedAtMs ?? Date.now();

  const stmts: D1PreparedStatement[] = [
    // [0] Pre-write daily check
    db
      .prepare("SELECT solve_count FROM daily_winners WHERE curve_id = ? AND round = ?")
      .bind(curveId, round),
    // [1] Pre-write all-time curve record check
    db
      .prepare(
        "SELECT fastest_solve_ms, fastest_verified_at_ms FROM curve_records WHERE curve_id = ?"
      )
      .bind(curveId),
    // [2] Promote into submissions ONLY IF still pending_validation (atomic double-click guard)
    db
      .prepare(
        `INSERT INTO submissions (
           curve_id, round, utc_date, handle, signature_hex, nonce_r_hex, public_key_hex,
           verified_at_ms, solve_ms, compute_ms, verified_by, client_meta
         )
         SELECT
           curve_id, round, utc_date, handle, signature_hex, nonce_r_hex, public_key_hex,
           submitted_at_ms, solve_ms, compute_ms, verified_by, client_meta
         FROM pending_validations
         WHERE id = ? AND kind = 'curve' AND status = 'pending_validation'
         RETURNING id`
      )
      .bind(row.id),
    // [3] Transfer forensics to submission_forensics guarded on status = 'pending_validation'
    db
      .prepare(
        `INSERT INTO submission_forensics (
           submission_id, submitter_ip, submitter_country, submitter_region, submitter_city,
           submitter_asn, submitter_as_org, submitter_colo, submitter_tls,
           submitter_user_agent, submitter_origin, submitter_ray_id, captured_at_ms
         )
         SELECT
           s.id, p.submitter_ip, p.submitter_country, p.submitter_region, p.submitter_city,
           p.submitter_asn, p.submitter_as_org, p.submitter_colo, p.submitter_tls,
           p.submitter_user_agent, p.submitter_origin, p.submitter_ray_id, p.submitted_at_ms
         FROM pending_validations p
         INNER JOIN submissions s
           ON s.curve_id = p.curve_id AND s.round = p.round AND s.handle = p.handle
         WHERE p.id = ? AND p.kind = 'curve' AND p.status = 'pending_validation'`
      )
      .bind(row.id),
    // [4] Dethrone prior daily winner if incoming locked solve_ms beats it (guarded on pending status)
    db
      .prepare(
        `UPDATE solver_stats
         SET daily_wins = MAX(0, daily_wins - 1)
         WHERE EXISTS (
           SELECT 1 FROM pending_validations
           WHERE id = ? AND kind = 'curve' AND status = 'pending_validation'
         )
         AND handle = (
           SELECT winner_handle
           FROM daily_winners
           WHERE curve_id = ? AND round = ?
             AND (? < fastest_solve_ms OR (? = fastest_solve_ms AND ? < winner_verified_at_ms))
         )`
      )
      .bind(row.id, curveId, round, solveMs, solveMs, verifiedAtMs),
    // [5] Upsert solver_stats guarded on status = 'pending_validation'
    db
      .prepare(
        `INSERT INTO solver_stats (
           handle, daily_wins, total_solves, curves_broken_mask,
           curves_broken_count, fastest_solve_ms, first_seen_utc_date
         )
         SELECT
           p.handle,
           CASE WHEN NOT EXISTS (
             SELECT 1 FROM daily_winners
             WHERE curve_id = p.curve_id AND round = p.round
               AND (fastest_solve_ms < p.solve_ms OR (fastest_solve_ms = p.solve_ms AND winner_verified_at_ms <= p.submitted_at_ms))
           ) THEN 1 ELSE 0 END,
           1,
           ?,
           1,
           p.solve_ms,
           p.utc_date
         FROM pending_validations p
         WHERE p.id = ? AND p.kind = 'curve' AND p.status = 'pending_validation'
         ON CONFLICT(handle) DO UPDATE SET
           daily_wins = solver_stats.daily_wins + excluded.daily_wins,
           total_solves = solver_stats.total_solves + 1,
           curves_broken_mask = solver_stats.curves_broken_mask | excluded.curves_broken_mask,
           curves_broken_count = solver_stats.curves_broken_count + CASE
             WHEN (solver_stats.curves_broken_mask & excluded.curves_broken_mask) = 0 THEN 1
             ELSE 0
           END,
           fastest_solve_ms = MIN(solver_stats.fastest_solve_ms, excluded.fastest_solve_ms),
           first_seen_utc_date = MIN(solver_stats.first_seen_utc_date, excluded.first_seen_utc_date)`
      )
      .bind(bit, row.id),
    // [6] Upsert daily_winners guarded on status = 'pending_validation'
    db
      .prepare(
        `INSERT INTO daily_winners (
           curve_id, round, utc_date, solve_count,
           winner_submission_id, winner_handle, fastest_solve_ms,
           fastest_compute_ms, winner_verified_at_ms
         )
         SELECT s.curve_id, s.round, s.utc_date, 1, s.id, s.handle, s.solve_ms, s.compute_ms, s.verified_at_ms
         FROM pending_validations p
         INNER JOIN submissions s
           ON s.curve_id = p.curve_id AND s.round = p.round AND s.handle = p.handle
         WHERE p.id = ? AND p.kind = 'curve' AND p.status = 'pending_validation'
         ON CONFLICT(curve_id, round) DO UPDATE SET
           solve_count = daily_winners.solve_count + 1,
           fastest_compute_ms = CASE
             WHEN daily_winners.fastest_compute_ms IS NULL THEN excluded.fastest_compute_ms
             WHEN excluded.fastest_compute_ms IS NULL THEN daily_winners.fastest_compute_ms
             ELSE MIN(daily_winners.fastest_compute_ms, excluded.fastest_compute_ms)
           END,
           winner_submission_id = CASE
             WHEN excluded.fastest_solve_ms < daily_winners.fastest_solve_ms
               OR (excluded.fastest_solve_ms = daily_winners.fastest_solve_ms AND excluded.winner_verified_at_ms < daily_winners.winner_verified_at_ms)
             THEN excluded.winner_submission_id
             ELSE daily_winners.winner_submission_id
           END,
           winner_handle = CASE
             WHEN excluded.fastest_solve_ms < daily_winners.fastest_solve_ms
               OR (excluded.fastest_solve_ms = daily_winners.fastest_solve_ms AND excluded.winner_verified_at_ms < daily_winners.winner_verified_at_ms)
             THEN excluded.winner_handle
             ELSE daily_winners.winner_handle
           END,
           fastest_solve_ms = CASE
             WHEN excluded.fastest_solve_ms < daily_winners.fastest_solve_ms
               OR (excluded.fastest_solve_ms = daily_winners.fastest_solve_ms AND excluded.winner_verified_at_ms < daily_winners.winner_verified_at_ms)
             THEN excluded.fastest_solve_ms
             ELSE daily_winners.fastest_solve_ms
           END,
           winner_verified_at_ms = CASE
             WHEN excluded.fastest_solve_ms < daily_winners.fastest_solve_ms
               OR (excluded.fastest_solve_ms = daily_winners.fastest_solve_ms AND excluded.winner_verified_at_ms < daily_winners.winner_verified_at_ms)
             THEN excluded.winner_verified_at_ms
             ELSE daily_winners.winner_verified_at_ms
           END`
      )
      .bind(row.id),
    // [7] Upsert curve_records with chronological first_ever_submission_id (out-of-order approval safe!)
    db
      .prepare(
        `INSERT INTO curve_records (
           curve_id, total_solves, fastest_submission_id,
           fastest_solve_ms, fastest_verified_at_ms, first_ever_submission_id
         )
         SELECT s.curve_id, 1, s.id, s.solve_ms, s.verified_at_ms, s.id
         FROM pending_validations p
         INNER JOIN submissions s
           ON s.curve_id = p.curve_id AND s.round = p.round AND s.handle = p.handle
         WHERE p.id = ? AND p.kind = 'curve' AND p.status = 'pending_validation'
         ON CONFLICT(curve_id) DO UPDATE SET
           total_solves = curve_records.total_solves + 1,
           fastest_submission_id = CASE
             WHEN curve_records.fastest_solve_ms IS NULL
               OR excluded.fastest_solve_ms < curve_records.fastest_solve_ms
               OR (excluded.fastest_solve_ms = curve_records.fastest_solve_ms AND excluded.fastest_verified_at_ms < curve_records.fastest_verified_at_ms)
             THEN excluded.fastest_submission_id
             ELSE curve_records.fastest_submission_id
           END,
           fastest_solve_ms = CASE
             WHEN curve_records.fastest_solve_ms IS NULL
               OR excluded.fastest_solve_ms < curve_records.fastest_solve_ms
               OR (excluded.fastest_solve_ms = curve_records.fastest_solve_ms AND excluded.fastest_verified_at_ms < curve_records.fastest_verified_at_ms)
             THEN excluded.fastest_solve_ms
             ELSE curve_records.fastest_solve_ms
           END,
           fastest_verified_at_ms = CASE
             WHEN curve_records.fastest_solve_ms IS NULL
               OR excluded.fastest_solve_ms < curve_records.fastest_solve_ms
               OR (excluded.fastest_solve_ms = curve_records.fastest_solve_ms AND excluded.fastest_verified_at_ms < curve_records.fastest_verified_at_ms)
             THEN excluded.fastest_verified_at_ms
             ELSE curve_records.fastest_verified_at_ms
           END,
           first_ever_submission_id = (
             SELECT e.id
             FROM submissions e
             WHERE e.curve_id = excluded.curve_id
             ORDER BY e.verified_at_ms ASC, e.id ASC
             LIMIT 1
           )`
      )
      .bind(row.id),
  ];

  // [8] Conditional: chronological canary_breaches upsert
  if (isProd) {
    stmts.push(
      db
        .prepare(
          `INSERT INTO canary_breaches (
             curve_id, submission_id, handle, round, utc_date, solve_ms, verified_at_ms
           )
           SELECT s.curve_id, s.id, s.handle, s.round, s.utc_date, s.solve_ms, s.verified_at_ms
           FROM pending_validations p
           INNER JOIN submissions s
             ON s.curve_id = p.curve_id AND s.round = p.round AND s.handle = p.handle
           WHERE p.id = ? AND p.kind = 'curve' AND p.status = 'pending_validation'
           ON CONFLICT(curve_id) DO UPDATE SET
             submission_id = excluded.submission_id,
             handle = excluded.handle,
             round = excluded.round,
             utc_date = excluded.utc_date,
             solve_ms = excluded.solve_ms,
             verified_at_ms = excluded.verified_at_ms
           WHERE excluded.verified_at_ms < canary_breaches.verified_at_ms
              OR (excluded.verified_at_ms = canary_breaches.verified_at_ms AND excluded.submission_id < canary_breaches.submission_id)`
        )
        .bind(row.id)
    );
  }

  // [finalize] Flip pending_validations -> approved LAST inside the same transaction
  const finalizeIdx = stmts.length;
  stmts.push(
    db
      .prepare(
        `UPDATE pending_validations
         SET status = 'approved',
             reviewed_at_ms = ?,
             reviewed_by = ?,
             reviewer_note = ?,
             accepted_submission_id = (
               SELECT s.id
               FROM submissions s
               WHERE s.curve_id = pending_validations.curve_id
                 AND s.round = pending_validations.round
                 AND s.handle = pending_validations.handle
             )
         WHERE id = ? AND kind = 'curve' AND status = 'pending_validation'`
      )
      .bind(reviewedAtMs, opts.reviewedBy, opts.reviewerNote, row.id)
  );

  // [rank] Authoritative daily rank
  const rankIdx = stmts.length;
  stmts.push(
    db
      .prepare(
        `SELECT COUNT(*) + 1 AS rank
         FROM submissions
         WHERE curve_id = ? AND round = ?
           AND (
             solve_ms < ?
             OR (solve_ms = ? AND verified_at_ms < ?)
             OR (
               solve_ms = ? AND verified_at_ms = ?
               AND id < (SELECT id FROM submissions WHERE curve_id = ? AND round = ? AND handle = ?)
             )
           )`
      )
      .bind(
        curveId,
        round,
        solveMs,
        solveMs,
        verifiedAtMs,
        solveMs,
        verifiedAtMs,
        curveId,
        round,
        handle
      )
  );

  try {
    const results = await db.batch(stmts);
    const finalizeChanges = Number(results[finalizeIdx]?.meta?.changes ?? 0);
    const insertedRow = (results[2]?.results?.[0] as { id: number } | undefined) ?? null;

    if (finalizeChanges === 0 || !insertedRow) {
      const latest = await getPendingValidationById(db, "curve", row.id);
      return {
        status: "already_processed",
        currentStatus: latest?.status ?? "approved",
        acceptedSubmissionId: latest?.accepted_submission_id ?? null,
      };
    }

    const prevDaily = (results[0]?.results?.[0] as { solve_count: number } | undefined) ?? null;
    const prevAllTime =
      (results[1]?.results?.[0] as
        | { fastest_solve_ms: number | null; fastest_verified_at_ms: number | null }
        | undefined) ?? null;
    const rankRow = (results[rankIdx]?.results?.[0] as { rank: number } | undefined) ?? null;

    const isFirstBlood = !prevDaily || prevDaily.solve_count === 0;
    const isFirstEver = !prevAllTime || prevAllTime.fastest_solve_ms === null;
    const isAllTimeRecord =
      isFirstEver ||
      solveMs < prevAllTime.fastest_solve_ms! ||
      (solveMs === prevAllTime.fastest_solve_ms! &&
        verifiedAtMs < (prevAllTime.fastest_verified_at_ms ?? Number.MAX_SAFE_INTEGER));

    return {
      status: "approved",
      submissionId: insertedRow.id,
      dailyRank: rankRow?.rank ?? 1,
      isFirstBlood,
      isFirstEver,
      isAllTimeRecord,
      previousRecordSolveMs: prevAllTime?.fastest_solve_ms ?? null,
      isProductionBreach: isProd,
    };
  } catch (err) {
    if (isUniqueConstraintError(err)) {
      return {
        status: "conflict",
        error:
          "Cannot approve: a conflicting accepted submission (same handle, signature, or nonce r/R) already exists in submissions.",
      };
    }
    throw err;
  }
}

export type ApprovePendingSpecialResult =
  | {
      status: "approved";
      proofId: number;
      isFirstBreak: boolean;
    }
  | {
      status: "already_processed";
      currentStatus: PendingStatus;
      acceptedSubmissionId: number | null;
    }
  | {
      status: "conflict";
      error: string;
    };

export async function approvePendingSpecialAtomically(
  db: DbClient,
  row: PendingValidationRow,
  opts: { reviewedBy: string; reviewerNote: string | null; reviewedAtMs?: number }
): Promise<ApprovePendingSpecialResult> {
  const slug = row.special_slug as SpecialKeySlug;
  const reviewedAtMs = opts.reviewedAtMs ?? Date.now();

  try {
    const results = await db.batch([
      db
        .prepare("SELECT COUNT(*) AS cnt FROM special_submissions WHERE slug = ?")
        .bind(slug),
      db
        .prepare(
          `INSERT INTO special_submissions (
             slug, curve_id, handle, signature_hex, nonce_r_hex, public_key_hex,
             verified_at_ms, client_meta, verified_by
           )
           SELECT
             special_slug, curve_id, handle, signature_hex, nonce_r_hex, public_key_hex,
             submitted_at_ms, client_meta, verified_by
           FROM pending_validations
           WHERE id = ? AND kind = 'special' AND status = 'pending_validation'
           RETURNING id`
        )
        .bind(row.id),
      db
        .prepare(
          `UPDATE pending_validations
           SET status = 'approved',
               reviewed_at_ms = ?,
               reviewed_by = ?,
               reviewer_note = ?,
               accepted_submission_id = (
                 SELECT s.id
                 FROM special_submissions s
                 WHERE s.slug = pending_validations.special_slug
                   AND s.handle = pending_validations.handle
               )
           WHERE id = ? AND kind = 'special' AND status = 'pending_validation'`
        )
        .bind(reviewedAtMs, opts.reviewedBy, opts.reviewerNote, row.id),
    ]);

    const finalizeChanges = Number(results[2]?.meta?.changes ?? 0);
    const insertedRow = (results[1]?.results?.[0] as { id: number } | undefined) ?? null;

    if (finalizeChanges === 0 || !insertedRow) {
      const latest = await getPendingValidationById(db, "special", row.id);
      return {
        status: "already_processed",
        currentStatus: latest?.status ?? "approved",
        acceptedSubmissionId: latest?.accepted_submission_id ?? null,
      };
    }

    const prevCount = ((results[0]?.results?.[0] as { cnt: number } | undefined)?.cnt ?? 0);
    return {
      status: "approved",
      proofId: insertedRow.id,
      isFirstBreak: prevCount === 0,
    };
  } catch (err) {
    if (isUniqueConstraintError(err)) {
      return {
        status: "conflict",
        error:
          "Cannot approve: a conflicting accepted Vault submission (same handle, signature, or nonce r/R) already exists.",
      };
    }
    throw err;
  }
}

export type RejectPendingResult =
  | { status: "rejected"; row: PendingValidationRow }
  | { status: "not_found" }
  | { status: "already_processed"; currentStatus: PendingStatus };

export async function rejectPendingValidation(
  db: DbClient,
  kind: PendingKind,
  id: number,
  opts: { reviewedBy: string; reviewerNote: string | null; reviewedAtMs?: number }
): Promise<RejectPendingResult> {
  const existing = await getPendingValidationById(db, kind, id);
  if (!existing) return { status: "not_found" };
  if (existing.status !== "pending_validation") {
    return { status: "already_processed", currentStatus: existing.status };
  }

  const reviewedAtMs = opts.reviewedAtMs ?? Date.now();
  const res = await db
    .prepare(
      `UPDATE pending_validations
       SET status = 'rejected',
           reviewed_at_ms = ?,
           reviewed_by = ?,
           reviewer_note = ?
       WHERE id = ? AND kind = ? AND status = 'pending_validation'`
    )
    .bind(reviewedAtMs, opts.reviewedBy, opts.reviewerNote, id, kind)
    .run();

  if (Number(res.meta?.changes ?? 0) === 0) {
    const latest = await getPendingValidationById(db, kind, id);
    return { status: "already_processed", currentStatus: latest?.status ?? "rejected" };
  }

  return {
    status: "rejected",
    row: {
      ...existing,
      status: "rejected",
      reviewed_at_ms: reviewedAtMs,
      reviewed_by: opts.reviewedBy,
      reviewer_note: opts.reviewerNote,
    },
  };
}
