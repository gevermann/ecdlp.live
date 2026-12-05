import { isBelowProductionLine, type CurveId } from "../curves";
import type { AdminSubmissionRow, DbClient } from "./types";

export interface AdminListOptions {
  curve: "all" | CurveId;
  q: string;
  limit: number;
  offset: number;
}

/**
 * Lists submissions joined with isolated `submission_forensics` and `beacons` (zero N+1)
 * plus aggregate summary and failed attempt counts.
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

  const batchRes = await db.batch([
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
         COUNT(*) AS total_submissions,
         COUNT(DISTINCT handle) AS unique_handles,
         COUNT(DISTINCT curve_id) AS curves_broken
       FROM submissions`
    ),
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
  ]);

  const rows = (batchRes[0]?.results ?? []) as AdminSubmissionRow[];
  const subSummary =
    ((batchRes[1]?.results ?? [])[0] as
      | { total_submissions: number; unique_handles: number; curves_broken: number }
      | undefined) ?? null;
  const forensicsSummary =
    ((batchRes[2]?.results ?? [])[0] as
      | { unique_ips: number; distinct_countries: number }
      | undefined) ?? null;
  const failedRows = (batchRes[3]?.results ?? []) as Array<{ reason: string; total: number }>;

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
      totalSubmissions: subSummary?.total_submissions ?? 0,
      uniqueHandles: subSummary?.unique_handles ?? 0,
      uniqueIps: forensicsSummary?.unique_ips ?? 0,
      distinctCountries: forensicsSummary?.distinct_countries ?? 0,
      curvesBroken: subSummary?.curves_broken ?? 0,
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
}

/**
 * Helper SQL to recompute a single handle's exact `solver_stats` row from `submissions`
 * and `daily_winners` (deletes the row if the handle has 0 remaining submissions).
 */
function buildRecomputeSolverStatements(db: DbClient, handle: string): D1PreparedStatement[] {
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
               WHEN 'ecdlp-36'  THEN 1
               WHEN 'ecdlp-52'  THEN 2
               WHEN 'ecdlp-64'  THEN 4
               WHEN 'secp112r1' THEN 8
               WHEN 'p160'      THEN 16
               WHEN 'p192'      THEN 32
               WHEN 'ed25519'   THEN 64
               WHEN 'secp256k1' THEN 128
               WHEN 'p256'      THEN 256
               WHEN 'p384'      THEN 512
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
 * Atomically deletes a submission, writes an audit log entry, cascades `submission_forensics`,
 * and recomputes `daily_winners`, `curve_records`, `canary_breaches`, and affected `solver_stats`.
 */
export async function deleteSubmissionAtomically(
  db: DbClient,
  id: number,
  actorHint: string | null
): Promise<DeletedSubmissionInfo | null> {
  const target = await db
    .prepare(
      `SELECT id, curve_id, round, utc_date, handle, solve_ms, verified_at_ms
       FROM submissions
       WHERE id = ?`
    )
    .bind(id)
    .first<{
      id: number;
      curve_id: CurveId;
      round: number;
      utc_date: string;
      handle: string;
      solve_ms: number;
      verified_at_ms: number;
    }>();

  if (!target) return null;

  // Identify runner-up handle for this (curve_id, round) in case deleting #1 promotes #2
  const runnerUp = await db
    .prepare(
      `SELECT handle
       FROM submissions
       WHERE curve_id = ? AND round = ? AND id != ?
       ORDER BY solve_ms ASC, verified_at_ms ASC, id ASC
       LIMIT 1`
    )
    .bind(target.curve_id, target.round, id)
    .first<{ handle: string }>();

  const affectedHandles = new Set<string>([target.handle]);
  if (runnerUp?.handle) affectedHandles.add(runnerUp.handle);

  const now = Date.now();
  const auditDetails = JSON.stringify({
    curveId: target.curve_id,
    round: target.round,
    utcDate: target.utc_date,
    handle: target.handle,
    solveMs: target.solve_ms,
    verifiedAtMs: target.verified_at_ms,
  });

  const stmts: D1PreparedStatement[] = [
    // 1. Audit log entry
    db
      .prepare(
        `INSERT INTO admin_audit_log (action, target_id, actor_hint, details_json, created_at_ms)
         VALUES ('delete_submission', ?, ?, ?, ?)`
      )
      .bind(id, actorHint, auditDetails, now),

    // 2. Release FK pointers from materialized rollup tables before deleting parent submission
    db
      .prepare("DELETE FROM daily_winners WHERE curve_id = ? AND round = ?")
      .bind(target.curve_id, target.round),

    db
      .prepare("DELETE FROM curve_records WHERE curve_id = ?")
      .bind(target.curve_id),

    db
      .prepare("DELETE FROM canary_breaches WHERE submission_id = ?")
      .bind(id),

    // 3. Delete submission (submission_forensics cascades via ON DELETE CASCADE)
    db.prepare("DELETE FROM submissions WHERE id = ?").bind(id),

    // 4. Recompute daily_winners for (curve_id, round) if remaining submissions exist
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
      .bind(target.curve_id, target.round),

    // 5. Recompute curve_records for curve_id if remaining submissions exist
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
      .bind(target.curve_id),
  ];

  // 6. Recompute canary_breaches for production curve if another validated break remains
  if (isBelowProductionLine(target.curve_id)) {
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

  // 7. Recompute solver_stats for deleted handle and any newly promoted daily winner
  for (const h of affectedHandles) {
    stmts.push(...buildRecomputeSolverStatements(db, h));
  }

  await db.batch(stmts);

  return {
    id: target.id,
    curveId: target.curve_id,
    round: target.round,
    utcDate: target.utc_date,
    handle: target.handle,
  };
}
