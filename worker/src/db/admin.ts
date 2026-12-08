import { isBelowProductionLine, isCurveId, type CurveId } from "../curves";
import { CURVE_BITMASK, type AdminSubmissionRow, type DbClient } from "./types";
import { queryPendingValidationSummaryCounts } from "./pending";

export interface AdminListOptions {
  curve: "all" | CurveId;
  q: string;
  limit: number;
  offset: number;
}

/**
 * Lists submissions joined with isolated `submission_forensics` and `beacons` (zero N+1)
 * plus aggregate summary read from materialized `curve_records` & `solver_stats`.
 */
export async function listAdminSubmissions(db: DbClient, opts: AdminListOptions) {
  const whereParts: string[] = [];
  const binds: (string | number)[] = [];

  if (opts.curve !== "all") {
    whereParts.push("s.curve_id = ?");
    binds.push(opts.curve);
  }
  if (opts.q.length > 0) {
    const pat = `%${opts.q}%`;
    whereParts.push(
      `(s.handle LIKE ?
        OR COALESCE(f.submitter_ip, '') LIKE ?
        OR COALESCE(f.submitter_country, '') LIKE ?
        OR COALESCE(f.submitter_city, '') LIKE ?
        OR COALESCE(f.submitter_as_org, '') LIKE ?
        OR COALESCE(f.submitter_ray_id, '') LIKE ?
        OR COALESCE(f.submitter_user_agent, '') LIKE ?)`
    );
    binds.push(pat, pat, pat, pat, pat, pat, pat);
  }

  const whereClause = whereParts.length > 0 ? `WHERE ${whereParts.join(" AND ")}` : "";

  const [batchRes, pendingSummary] = await Promise.all([
    db.batch([
    db
      .prepare(
        `SELECT
           s.id, s.curve_id, s.round, s.utc_date, s.handle,
           s.signature_hex, s.public_key_hex, s.verified_at_ms,
           s.solve_ms, s.compute_ms, s.client_meta, s.verified_by,
           b.randomness_hex AS beacon_randomness_hex,
           f.submitter_ip, f.submitter_country, f.submitter_region, f.submitter_city,
           f.submitter_asn, f.submitter_as_org, f.submitter_colo, f.submitter_tls,
           f.submitter_user_agent, f.submitter_origin, f.submitter_ray_id
         FROM submissions s
         INNER JOIN beacons b ON b.round = s.round
         LEFT JOIN submission_forensics f ON f.submission_id = s.id
         ${whereClause}
         ORDER BY s.verified_at_ms DESC, s.id DESC
         LIMIT ? OFFSET ?`
      )
      .bind(...binds, opts.limit, opts.offset),
    db.prepare(
      `SELECT
         COALESCE(SUM(total_solves), 0) AS total_submissions,
         COUNT(*) AS curves_broken
       FROM curve_records
       WHERE total_solves > 0`
    ),
    db.prepare("SELECT COUNT(*) AS unique_handles FROM solver_stats"),
    db.prepare(
      `SELECT
         COUNT(DISTINCT submitter_ip) AS unique_ips,
         COUNT(DISTINCT submitter_country) AS distinct_countries
       FROM submission_forensics`
    ),
      db.prepare(
      `SELECT reason, SUM(attempt_count) AS total
       FROM failed_attempt_stats
       GROUP BY reason
       ORDER BY total DESC`
    ),
  ]),
    queryPendingValidationSummaryCounts(db),
  ]);

  const rows = (batchRes[0]?.results ?? []) as AdminSubmissionRow[];
  const curveSummary =
    ((batchRes[1]?.results ?? [])[0] as
      | { total_submissions: number; curves_broken: number }
      | undefined) ?? null;
  const solverSummary =
    ((batchRes[2]?.results ?? [])[0] as { unique_handles: number } | undefined) ?? null;
  const forensicsSummary =
    ((batchRes[3]?.results ?? [])[0] as
      | { unique_ips: number; distinct_countries: number }
      | undefined) ?? null;
  const failedRows = (batchRes[4]?.results ?? []) as Array<{ reason: string; total: number }>;

  const failedByReason: Record<string, number> = {};
  let totalFailedAttempts = 0;
  for (const f of failedRows) {
    failedByReason[f.reason] = f.total;
    totalFailedAttempts += f.total;
  }

  const submissions = rows.map((r) => ({
    id: r.id,
    curveId: r.curve_id as CurveId,
    round: r.round,
    utcDate: r.utc_date,
    handle: r.handle,
    signatureHex: r.signature_hex,
    publicKeyHex: r.public_key_hex,
    verifiedAtMs: r.verified_at_ms,
    solveMs: r.solve_ms,
    computeMs: r.compute_ms ?? null,
    clientMeta: r.client_meta,
    verifiedBy: r.verified_by,
    beaconRandomnessHex: r.beacon_randomness_hex ?? null,
    submitter: {
      ip: r.submitter_ip ?? null,
      country: r.submitter_country ?? null,
      region: r.submitter_region ?? null,
      city: r.submitter_city ?? null,
      asn: r.submitter_asn ?? null,
      asOrg: r.submitter_as_org ?? null,
      colo: r.submitter_colo ?? null,
      tls: r.submitter_tls ?? null,
      userAgent: r.submitter_user_agent ?? null,
      origin: r.submitter_origin ?? null,
      rayId: r.submitter_ray_id ?? null,
    },
  }));

  return {
    summary: {
      totalSubmissions: curveSummary?.total_submissions ?? 0,
      uniqueHandles: solverSummary?.unique_handles ?? 0,
      uniqueIps: forensicsSummary?.unique_ips ?? 0,
      distinctCountries: forensicsSummary?.distinct_countries ?? 0,
      curvesBroken: curveSummary?.curves_broken ?? 0,
      pendingValidationCount:
        pendingSummary.totalPendingCurves + pendingSummary.totalPendingSpecial,
      totalFailedAttempts,
      failedByReason,
    },
    limit: opts.limit,
    offset: opts.offset,
    submissions,
  };
}

export interface DeletedSubmissionInfo {
  id: number;
  curveId: CurveId;
  round: number;
  utcDate: string;
  handle: string;
  isProductionCurve: boolean;
}

/**
 * Recomputes a single handle's `solver_stats` row from authoritative `submissions` + `daily_winners`.
 */
function buildRecomputeHandleSql(db: DbClient, handle: string): D1PreparedStatement[] {
  const caseWhenClauses = (Object.entries(CURVE_BITMASK) as Array<[CurveId, number]>)
    .map(([cid, bit]) => `WHEN '${cid}' THEN ${bit}`)
    .join("\n               ");
  return [
    db.prepare("DELETE FROM solver_stats WHERE handle = ?").bind(handle),
    db
      .prepare(
        `INSERT INTO solver_stats (
          handle, daily_wins, total_solves, curves_broken_mask,
          curves_broken_count, fastest_solve_ms, first_seen_utc_date
         )
         WITH curve_bits AS (
           SELECT
             CASE curve_id
               ${caseWhenClauses}
               ELSE 0
             END AS bit_val
           FROM submissions
           WHERE handle = ?
           GROUP BY curve_id
         )
         SELECT
           s.handle,
           (SELECT COUNT(*) FROM daily_winners dw WHERE dw.winner_handle = s.handle),
           COUNT(*),
           COALESCE((SELECT SUM(bit_val) FROM curve_bits), 0),
           COALESCE((SELECT COUNT(*) FROM curve_bits), 0),
           MIN(s.solve_ms),
           MIN(s.utc_date)
         FROM submissions s
         WHERE s.handle = ?
         GROUP BY s.handle`
      )
      .bind(handle, handle),
  ];
}

/**
 * Atomically deletes a submission without TOCTOU races:
 * - Inserts `admin_audit_log` conditionally via `INSERT ... SELECT FROM submissions WHERE id = ?`
 *   inside the transaction so concurrent deletes never write duplicate audit entries.
 * - Checks `DELETE` row count (`changes === 0`) so concurrent deletes return `null` (`404`).
 * - Recomputes `daily_winners`, `curve_records`, `canary_breaches`, the deleted handle's
 *   `solver_stats`, AND whatever handle is now promoted into `daily_winners` inside the SAME batch.
 */
export async function deleteSubmissionAtomically(
  db: DbClient,
  id: number,
  actorHint: string | null
): Promise<DeletedSubmissionInfo | null> {
  const target = await db
    .prepare("SELECT id, curve_id, round, utc_date, handle FROM submissions WHERE id = ?")
    .bind(id)
    .first<{
      id: number;
      curve_id: CurveId;
      round: number;
      utc_date: string;
      handle: string;
    }>();

  if (!target) return null;

  const isProd = isCurveId(target.curve_id) && isBelowProductionLine(target.curve_id);
  const now = Date.now();

  const stmts: D1PreparedStatement[] = [
    // [0] Conditional audit insert — inserts 0 rows if a concurrent delete already removed :id
    db
      .prepare(
        `INSERT INTO admin_audit_log (action, target_id, actor_hint, details_json, created_at_ms)
         SELECT
           'delete_submission',
           id,
           ?,
           json_object(
             'curveId', curve_id,
             'round', round,
             'utcDate', utc_date,
             'handle', handle,
             'solveMs', solve_ms,
             'verifiedAtMs', verified_at_ms
           ),
           ?
         FROM submissions
         WHERE id = ?`
      )
      .bind(actorHint ?? null, now, id),

    // [1] Release FK pointers in rollup tables before deleting parent row
    db
      .prepare("DELETE FROM daily_winners WHERE curve_id = ? AND round = ?")
      .bind(target.curve_id, target.round),

    db.prepare("DELETE FROM curve_records WHERE curve_id = ?").bind(target.curve_id),

    db.prepare("DELETE FROM canary_breaches WHERE submission_id = ?").bind(id),
  ];

  // [4] Authoritative parent delete (submission_forensics cascades via ON DELETE CASCADE)
  const delIdx = stmts.length;
  stmts.push(db.prepare("DELETE FROM submissions WHERE id = ?").bind(id));

  // [5] Recompute daily_winners for (curve_id, round) from remaining submissions
  stmts.push(
    db
      .prepare(
        `INSERT INTO daily_winners (
          curve_id, round, utc_date, solve_count,
          winner_submission_id, winner_handle, fastest_solve_ms,
          fastest_compute_ms, winner_verified_at_ms
         )
         SELECT
           s.curve_id, s.round, s.utc_date,
           (SELECT COUNT(*) FROM submissions c WHERE c.curve_id = s.curve_id AND c.round = s.round),
           s.id, s.handle, s.solve_ms,
           (SELECT MIN(c.compute_ms) FROM submissions c WHERE c.curve_id = s.curve_id AND c.round = s.round),
           s.verified_at_ms
         FROM submissions s
         WHERE s.curve_id = ? AND s.round = ?
         ORDER BY s.solve_ms ASC, s.verified_at_ms ASC, s.id ASC
         LIMIT 1`
      )
      .bind(target.curve_id, target.round)
  );

  // [6] Recompute curve_records for curve_id
  stmts.push(
    db
      .prepare(
        `INSERT INTO curve_records (
          curve_id, total_solves, fastest_submission_id,
          fastest_solve_ms, fastest_verified_at_ms, first_ever_submission_id
         )
         SELECT
           f.curve_id,
           (SELECT COUNT(*) FROM submissions c WHERE c.curve_id = f.curve_id),
           f.id,
           f.solve_ms,
           f.verified_at_ms,
           (SELECT e.id FROM submissions e WHERE e.curve_id = f.curve_id ORDER BY e.verified_at_ms ASC, e.id ASC LIMIT 1)
         FROM submissions f
         WHERE f.curve_id = ?
         ORDER BY f.solve_ms ASC, f.verified_at_ms ASC, f.id ASC
         LIMIT 1`
      )
      .bind(target.curve_id)
  );

  if (isProd) {
    stmts.push(
      db
        .prepare(
          `INSERT OR IGNORE INTO canary_breaches (
            curve_id, submission_id, handle, round, utc_date, solve_ms, verified_at_ms
           )
           SELECT curve_id, id, handle, round, utc_date, solve_ms, verified_at_ms
           FROM submissions
           WHERE curve_id = ?
           ORDER BY verified_at_ms ASC, id ASC
           LIMIT 1`
        )
        .bind(target.curve_id)
    );
  }

  // Recompute solver_stats for deleted handle
  stmts.push(...buildRecomputeHandleSql(db, target.handle));

  // Recompute solver_stats for whichever handle is NOW the daily winner for (curve_id, round)
  // inside the SAME transaction (eliminating pre-batch runnerUp TOCTOU drift!)
  stmts.push(
    db
      .prepare(
        `UPDATE solver_stats
         SET daily_wins = (SELECT COUNT(*) FROM daily_winners dw WHERE dw.winner_handle = solver_stats.handle)
         WHERE handle = (SELECT winner_handle FROM daily_winners WHERE curve_id = ? AND round = ?)`
      )
      .bind(target.curve_id, target.round)
  );

  const results = await db.batch(stmts);
  const deletedRows = Number(results[delIdx]?.meta?.changes ?? 0);
  if (deletedRows === 0) {
    return null;
  }

  return {
    id: target.id,
    curveId: target.curve_id,
    round: target.round,
    utcDate: target.utc_date,
    handle: target.handle,
    isProductionCurve: isProd,
  };
}
