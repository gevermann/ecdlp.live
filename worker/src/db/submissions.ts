import { isBelowProductionLine, type CurveId } from "../curves";
import { curveBit, type DbClient, type SubmitterTelemetry } from "./types";

export interface RecordSubmissionInput {
  curveId: CurveId;
  round: number;
  utcDate: string;
  handle: string;
  signatureHex: string;
  publicKeyHex: string;
  verifiedAtMs: number;
  solveMs: number;
  computeMs: number | null;
  clientMeta: string | null;
  verifiedBy: string;
  telemetry: SubmitterTelemetry;
}

export type RecordSubmissionResult =
  | {
      status: "created";
      id: number;
      dailyRank: number;
      isFirstBlood: boolean;
      isFirstEver: boolean;
      isAllTimeRecord: boolean;
      previousRecordSolveMs: number | null;
      isProductionBreach: boolean;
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
    };

/**
 * Extracts the fixed-width nonce commitment hex from a canonical signature:
 * - ECDSA (all 9 short-Weierstrass curves, IEEE P1363 r||s): first half = r
 * - Ed25519 (RFC 8032 R||S, 64 bytes): first half = compressed point R
 */
export function extractNonceCommitmentHex(normalizedSignatureHex: string): string {
  const clean = normalizedSignatureHex.trim().toLowerCase();
  return clean.slice(0, Math.floor(clean.length / 2));
}

function isUniqueConstraintError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return (
    msg.includes("UNIQUE constraint failed") ||
    msg.includes("SQLITE_CONSTRAINT_UNIQUE") ||
    msg.includes("SQLITE_CONSTRAINT")
  );
}

/**
 * Atomically inserts a verified submission, stores submitter network forensics in the
 * isolated `submission_forensics` table, updates all materialized rollups (`solver_stats`,
 * `daily_winners`, `curve_records`, and `canary_breaches`), and computes rank in 1 D1 batch.
 *
 * Eliminates TOCTOU duplicate races and ensures rollups never drift on constraint failures.
 */
export async function recordVerifiedSubmission(
  db: DbClient,
  input: RecordSubmissionInput
): Promise<RecordSubmissionResult> {
  const {
    curveId,
    round,
    utcDate,
    handle,
    signatureHex,
    publicKeyHex,
    verifiedAtMs,
    solveMs,
    computeMs,
    clientMeta,
    verifiedBy,
    telemetry,
  } = input;

  const bit = curveBit(curveId);
  const isProd = isBelowProductionLine(curveId);
  const nonceRHex = extractNonceCommitmentHex(signatureHex);

  const stmts: D1PreparedStatement[] = [
    // [0] Pre-write check: is this the first break for (curve_id, round)?
    db
      .prepare("SELECT solve_count FROM daily_winners WHERE curve_id = ? AND round = ?")
      .bind(curveId, round),

    // [1] Pre-write check: does this beat the all-time curve record (exact solve_ms + verified_at_ms tie parity)?
    db
      .prepare(
        "SELECT fastest_solve_ms, fastest_verified_at_ms FROM curve_records WHERE curve_id = ?"
      )
      .bind(curveId),

    // [2] Authoritative lean public submission insert with RETURNING id
    // (enforces UNIQUE handle, UNIQUE signature, and UNIQUE r/R nonce commitment per curve+round)
    db
      .prepare(
        `INSERT INTO submissions (
          curve_id, round, utc_date, handle, signature_hex, nonce_r_hex, public_key_hex,
          verified_at_ms, solve_ms, compute_ms, verified_by, client_meta
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         RETURNING id`
      )
      .bind(
        curveId,
        round,
        utcDate,
        handle,
        signatureHex,
        nonceRHex,
        publicKeyHex,
        verifiedAtMs,
        solveMs,
        computeMs,
        verifiedBy,
        clientMeta
      ),

    // [3] Isolated PII / network forensics insert (ON DELETE CASCADE from submissions)
    db
      .prepare(
        `INSERT INTO submission_forensics (
          submission_id, submitter_ip, submitter_country, submitter_region, submitter_city,
          submitter_asn, submitter_as_org, submitter_colo, submitter_tls,
          submitter_user_agent, submitter_origin, submitter_ray_id, captured_at_ms
         )
         SELECT id, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
         FROM submissions
         WHERE curve_id = ? AND round = ? AND handle = ?`
      )
      .bind(
        telemetry.ip,
        telemetry.country,
        telemetry.region,
        telemetry.city,
        telemetry.asn,
        telemetry.asOrg,
        telemetry.colo,
        telemetry.tls,
        telemetry.userAgent,
        telemetry.origin,
        telemetry.rayId,
        verifiedAtMs,
        curveId,
        round,
        handle
      ),

    // [4] Dethrone prior daily winner's daily_wins count if incoming beats existing daily_winners row
    db
      .prepare(
        `UPDATE solver_stats
         SET daily_wins = MAX(0, daily_wins - 1)
         WHERE handle = (
           SELECT winner_handle
           FROM daily_winners
           WHERE curve_id = ? AND round = ?
             AND (? < fastest_solve_ms OR (? = fastest_solve_ms AND ? < winner_verified_at_ms))
         )`
      )
      .bind(curveId, round, solveMs, solveMs, verifiedAtMs),

    // [5] Upsert incoming solver's career stats (evaluated BEFORE daily_winners is mutated)
    db
      .prepare(
        `INSERT INTO solver_stats (
          handle, daily_wins, total_solves, curves_broken_mask,
          curves_broken_count, fastest_solve_ms, first_seen_utc_date
         )
         VALUES (
           ?,
           CASE WHEN NOT EXISTS (
             SELECT 1 FROM daily_winners
             WHERE curve_id = ? AND round = ?
               AND (fastest_solve_ms < ? OR (fastest_solve_ms = ? AND winner_verified_at_ms <= ?))
           ) THEN 1 ELSE 0 END,
           1,
           ?,
           1,
           ?,
           ?
         )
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
      .bind(
        handle,
        curveId,
        round,
        solveMs,
        solveMs,
        verifiedAtMs,
        bit,
        solveMs,
        utcDate
      ),

    // [6] Upsert daily_winners for (curve_id, round)
    db
      .prepare(
        `INSERT INTO daily_winners (
          curve_id, round, utc_date, solve_count,
          winner_submission_id, winner_handle, fastest_solve_ms,
          fastest_compute_ms, winner_verified_at_ms
         )
         SELECT curve_id, round, utc_date, 1, id, handle, solve_ms, compute_ms, verified_at_ms
         FROM submissions
         WHERE curve_id = ? AND round = ? AND handle = ?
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
      .bind(curveId, round, handle),

    // [7] Upsert curve_records for curve_id (preserves inaugural first_ever_submission_id)
    db
      .prepare(
        `INSERT INTO curve_records (
          curve_id, total_solves, fastest_submission_id,
          fastest_solve_ms, fastest_verified_at_ms, first_ever_submission_id
         )
         SELECT curve_id, 1, id, solve_ms, verified_at_ms, id
         FROM submissions
         WHERE curve_id = ? AND round = ? AND handle = ?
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
      .bind(curveId, round, handle),
  ];

  // [8] Conditional: record FIRST chronological validated signature for production curves
  if (isProd) {
    stmts.push(
      db
        .prepare(
          `INSERT INTO canary_breaches (
            curve_id, submission_id, handle, round, utc_date, solve_ms, verified_at_ms
           )
           SELECT curve_id, id, handle, round, utc_date, solve_ms, verified_at_ms
           FROM submissions
           WHERE curve_id = ? AND round = ? AND handle = ?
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
        .bind(curveId, round, handle)
    );
  }

  // [last] Authoritative daily rank with full (solve_ms, verified_at_ms, id) tie-breaker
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
    const prevDaily = (results[0]?.results?.[0] as { solve_count: number } | undefined) ?? null;
    const prevAllTime =
      (results[1]?.results?.[0] as
        | { fastest_solve_ms: number | null; fastest_verified_at_ms: number | null }
        | undefined) ?? null;
    const insertedRow = (results[2]?.results?.[0] as { id: number } | undefined) ?? null;
    const rankRow = (results[rankIdx]?.results?.[0] as { rank: number } | undefined) ?? null;

    const insertedId = insertedRow?.id ?? (results[2]?.meta?.last_row_id as number) ?? 0;
    const isFirstBlood = prevDaily === null;
    const isFirstEver = prevAllTime === null || prevAllTime.fastest_solve_ms === null;
    const previousRecordSolveMs = prevAllTime?.fastest_solve_ms ?? null;
    const isAllTimeRecord =
      isFirstEver ||
      solveMs < prevAllTime!.fastest_solve_ms! ||
      (solveMs === prevAllTime!.fastest_solve_ms &&
        prevAllTime!.fastest_verified_at_ms !== null &&
        verifiedAtMs < prevAllTime!.fastest_verified_at_ms);

    return {
      status: "created",
      id: insertedId,
      dailyRank: rankRow?.rank ?? 1,
      isFirstBlood,
      isFirstEver,
      isAllTimeRecord,
      previousRecordSolveMs,
      isProductionBreach: isProd,
    };
  } catch (err) {
    if (!isUniqueConstraintError(err)) {
      throw err;
    }

    // Batch transaction rolled back cleanly; classify exact UNIQUE conflict
    // Prioritize same-handle > exact-signature > reused r/R nonce commitment.
    const conflict = await db
      .prepare(
        `SELECT id, handle, solve_ms, signature_hex, nonce_r_hex
         FROM submissions
         WHERE curve_id = ? AND round = ? AND (handle = ? OR signature_hex = ? OR nonce_r_hex = ?)
         ORDER BY
           CASE
             WHEN handle = ? THEN 0
             WHEN signature_hex = ? THEN 1
             ELSE 2
           END
         LIMIT 1`
      )
      .bind(curveId, round, handle, signatureHex, nonceRHex, handle, signatureHex)
      .first<{
        id: number;
        handle: string;
        solve_ms: number;
        signature_hex: string;
        nonce_r_hex: string | null;
      }>();

    if (conflict && conflict.handle === handle) {
      return {
        status: "duplicate_handle",
        existingId: conflict.id,
        existingSolveMs: conflict.solve_ms,
      };
    }

    if (conflict && conflict.signature_hex === signatureHex) {
      return {
        status: "duplicate_signature",
        existingId: conflict.id,
        existingHandle: conflict.handle,
        existingSolveMs: conflict.solve_ms,
      };
    }

    if (conflict && conflict.nonce_r_hex === nonceRHex) {
      return {
        status: "reused_nonce",
        existingId: conflict.id,
        existingHandle: conflict.handle,
        nonceRHex,
      };
    }

    throw err;
  }
}
