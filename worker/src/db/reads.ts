import {
  ALL_CURVES,
  getCurveMeta,
  isBelowProductionLine,
  isCurveId,
  type CurveId,
} from "../curves";
import { derivePublicKey, type DerivedPublicKey, type VerifiedBeacon } from "../crypto";
import { ensureDailyChallenges, ensureSingleDailyChallenge } from "./beacons";
import {
  decodeCurveBitmask,
  mapPublicSubmissionRow,
  type BeaconRow,
  type BreachedCanaryAlert,
  type DailyChallengeRow,
  type DbClient,
  type PublicLeaderboardEntry,
  type PublicSubmissionRow,
} from "./types";

const PUBLIC_SUBMISSION_JOIN_COLS = `
  s.id, s.curve_id, s.round, s.utc_date, s.handle,
  s.signature_hex, s.public_key_hex, s.verified_at_ms,
  s.solve_ms, s.compute_ms, s.client_meta,
  b.randomness_hex AS beacon_randomness_hex
`;

/**
 * Returns the FIRST validated break for each breached curve below the Production Use Line
 * (ed25519, secp256k1, p256, p384) directly from the 0–4 row `canary_breaches` table.
 */
export async function queryBreachedCanaries(db: DbClient): Promise<BreachedCanaryAlert[]> {
  const res = await db
    .prepare(
      `SELECT submission_id, curve_id, handle, round, utc_date, solve_ms, verified_at_ms
       FROM canary_breaches
       ORDER BY verified_at_ms ASC, submission_id ASC`
    )
    .all<{
      submission_id: number;
      curve_id: string;
      handle: string;
      round: number;
      utc_date: string;
      solve_ms: number;
      verified_at_ms: number;
    }>();

  const alerts: BreachedCanaryAlert[] = [];
  for (const r of res.results) {
    if (!isCurveId(r.curve_id) || !isBelowProductionLine(r.curve_id)) continue;
    alerts.push({
      id: r.submission_id,
      curveId: r.curve_id,
      displayName: getCurveMeta(r.curve_id).displayName,
      handle: r.handle,
      round: r.round,
      utcDate: r.utc_date,
      solveMs: r.solve_ms,
      verifiedAtMs: r.verified_at_ms,
    });
  }
  return alerts;
}

/**
 * Loads `/api/overview` using materialized `daily_challenges`, `daily_winners`,
 * `curve_records`, and `canary_breaches` in a single D1 batch (<= 34 rows read, zero full-table scans).
 */
export async function getOverviewData(
  db: DbClient,
  beacon: VerifiedBeacon,
  derivePkFn: typeof derivePublicKey = derivePublicKey,
  usePersisted = true
) {
  const [challengeMap, batchRes] = await Promise.all([
    ensureDailyChallenges(db, beacon, derivePkFn, usePersisted),
    db.batch([
      db
        .prepare(
          `SELECT
             dw.curve_id, dw.solve_count, dw.winner_handle,
             dw.fastest_solve_ms, ws.compute_ms AS winner_compute_ms,
             dw.winner_verified_at_ms
           FROM daily_winners dw
           INNER JOIN submissions ws ON ws.id = dw.winner_submission_id
           WHERE dw.round = ?`
        )
        .bind(beacon.round),
      db.prepare(
        `SELECT
           cr.curve_id, cr.total_solves,
           fs.id AS fastest_id, fs.handle AS fastest_handle,
           fs.solve_ms AS fastest_solve_ms, fs.compute_ms AS fastest_compute_ms,
           fs.round AS fastest_round, fs.utc_date AS fastest_utc_date
         FROM curve_records cr
         LEFT JOIN submissions fs ON fs.id = cr.fastest_submission_id`
      ),
      db.prepare(
        `SELECT submission_id, curve_id, handle, round, utc_date, solve_ms, verified_at_ms
         FROM canary_breaches
         ORDER BY verified_at_ms ASC, submission_id ASC`
      ),
    ]),
  ]);

  const dailyWinnerRows = (batchRes[0]?.results ?? []) as Array<{
    curve_id: string;
    solve_count: number;
    winner_handle: string;
    fastest_solve_ms: number;
    winner_compute_ms: number | null;
    winner_verified_at_ms: number;
  }>;

  const curveRecordRows = (batchRes[1]?.results ?? []) as Array<{
    curve_id: string;
    total_solves: number;
    fastest_id: number | null;
    fastest_handle: string | null;
    fastest_solve_ms: number | null;
    fastest_compute_ms: number | null;
    fastest_round: number | null;
    fastest_utc_date: string | null;
  }>;

  const breachRows = (batchRes[2]?.results ?? []) as Array<{
    submission_id: number;
    curve_id: string;
    handle: string;
    round: number;
    utc_date: string;
    solve_ms: number;
    verified_at_ms: number;
  }>;

  const dailyMap = new Map(dailyWinnerRows.map((r) => [r.curve_id, r]));
  const allTimeMap = new Map(curveRecordRows.map((r) => [r.curve_id, r]));

  let totalVerifiedBreaks = 0;
  for (const r of curveRecordRows) {
    totalVerifiedBreaks += r.total_solves;
  }

  const breachedCanaries: BreachedCanaryAlert[] = [];
  for (const r of breachRows) {
    if (!isCurveId(r.curve_id) || !isBelowProductionLine(r.curve_id)) continue;
    breachedCanaries.push({
      id: r.submission_id,
      curveId: r.curve_id,
      displayName: getCurveMeta(r.curve_id).displayName,
      handle: r.handle,
      round: r.round,
      utcDate: r.utc_date,
      solveMs: r.solve_ms,
      verifiedAtMs: r.verified_at_ms,
    });
  }

  const curves = ALL_CURVES.map((meta) => {
    const pubkey =
      challengeMap.get(meta.id) ?? derivePkFn(meta.id, beacon.round, beacon.randomnessHex);
    const daily = dailyMap.get(meta.id);
    const rec = allTimeMap.get(meta.id);

    const dailyFirstBlood = daily
      ? {
          handle: daily.winner_handle,
          solveMs: daily.fastest_solve_ms,
          computeMs: daily.winner_compute_ms ?? null,
          verifiedAtMs: daily.winner_verified_at_ms,
        }
      : null;

    const allTimeRecord =
      rec && rec.fastest_id !== null && rec.fastest_handle !== null && rec.fastest_solve_ms !== null
        ? {
            id: rec.fastest_id,
            handle: rec.fastest_handle,
            solveMs: rec.fastest_solve_ms,
            computeMs: rec.fastest_compute_ms ?? null,
            round: rec.fastest_round!,
            utcDate: rec.fastest_utc_date!,
          }
        : null;

    return {
      ...meta,
      publicKey: pubkey,
      dailySolveCount: daily?.solve_count ?? 0,
      dailyFastestMs: daily?.fastest_solve_ms ?? null,
      dailyFirstBlood,
      allTimeRecord,
    };
  });

  return { totalVerifiedBreaks, breachedCanaries, curves };
}

/**
 * Loads `/api/curve/:id` using indexed JOINs + materialized `daily_winners` / `curve_records`
 * in 1 D1 batch (zero N+1 beacon queries, true dailySolveCount even when >50, latest 30 active days).
 */
export async function getCurveDetailData(
  db: DbClient,
  curveId: CurveId,
  beacon: VerifiedBeacon,
  derivePkFn: typeof derivePublicKey = derivePublicKey,
  usePersisted = true
) {
  const [publicKey, batchRes] = await Promise.all([
    ensureSingleDailyChallenge(db, beacon, curveId, derivePkFn, usePersisted),
    db.batch([
      db
        .prepare(
          `SELECT ${PUBLIC_SUBMISSION_JOIN_COLS}
           FROM submissions s
           INNER JOIN beacons b ON b.round = s.round
           WHERE s.curve_id = ? AND s.round = ?
           ORDER BY s.solve_ms ASC, s.verified_at_ms ASC
           LIMIT 50`
        )
        .bind(curveId, beacon.round),
      db
        .prepare(
          `SELECT ${PUBLIC_SUBMISSION_JOIN_COLS}
           FROM submissions s
           INNER JOIN beacons b ON b.round = s.round
           WHERE s.curve_id = ?
           ORDER BY s.solve_ms ASC, s.verified_at_ms ASC
           LIMIT 50`
        )
        .bind(curveId),
      db
        .prepare(
          `SELECT solve_count
           FROM daily_winners
           WHERE curve_id = ? AND round = ?`
        )
        .bind(curveId, beacon.round),
      db
        .prepare(
          `SELECT utc_date, round, solve_count, fastest_solve_ms, fastest_compute_ms, winner_handle
           FROM daily_winners
           WHERE curve_id = ?
           ORDER BY round DESC
           LIMIT 30`
        )
        .bind(curveId),
      db
        .prepare(
          `SELECT total_solves
           FROM curve_records
           WHERE curve_id = ?`
        )
        .bind(curveId),
      db.prepare(
        `SELECT submission_id, curve_id, handle, round, utc_date, solve_ms, verified_at_ms
         FROM canary_breaches
         ORDER BY verified_at_ms ASC, submission_id ASC`
      ),
    ]),
  ]);

  const dailyRows = (batchRes[0]?.results ?? []) as PublicSubmissionRow[];
  const allTimeRows = (batchRes[1]?.results ?? []) as PublicSubmissionRow[];
  const dailyMeta = ((batchRes[2]?.results ?? [])[0] as { solve_count: number } | undefined) ?? null;
  const historyRowsDesc = (batchRes[3]?.results ?? []) as Array<{
    utc_date: string;
    round: number;
    solve_count: number;
    fastest_solve_ms: number;
    fastest_compute_ms: number | null;
    winner_handle: string;
  }>;
  const curveRecRow = ((batchRes[4]?.results ?? [])[0] as { total_solves: number } | undefined) ?? null;
  const breachRows = (batchRes[5]?.results ?? []) as Array<{
    submission_id: number;
    curve_id: string;
    handle: string;
    round: number;
    utc_date: string;
    solve_ms: number;
    verified_at_ms: number;
  }>;

  const dailyEntries = dailyRows.map((row, idx) => mapPublicSubmissionRow(row, idx + 1));
  const allTimeEntries = allTimeRows.map((row, idx) => mapPublicSubmissionRow(row, idx + 1));
  const firstDaily = dailyEntries[0] ?? null;
  const firstAllTime = allTimeEntries[0] ?? null;

  const breachedCanaries: BreachedCanaryAlert[] = [];
  for (const r of breachRows) {
    if (!isCurveId(r.curve_id) || !isBelowProductionLine(r.curve_id)) continue;
    breachedCanaries.push({
      id: r.submission_id,
      curveId: r.curve_id,
      displayName: getCurveMeta(r.curve_id).displayName,
      handle: r.handle,
      round: r.round,
      utcDate: r.utc_date,
      solveMs: r.solve_ms,
      verifiedAtMs: r.verified_at_ms,
    });
  }

  // Latest 30 active days sorted chronologically ascending for chart plotting
  const history = [...historyRowsDesc].reverse().map((h) => ({
    utcDate: h.utc_date,
    round: h.round,
    solveCount: h.solve_count,
    fastestSolveMs: h.fastest_solve_ms,
    fastestComputeMs: h.fastest_compute_ms ?? null,
    firstBloodHandle: h.winner_handle,
  }));

  const meta = getCurveMeta(curveId);

  return {
    breachedCanaries,
    curve: {
      ...meta,
      publicKey,
      dailySolveCount: dailyMeta?.solve_count ?? dailyEntries.length,
      dailyFastestMs: firstDaily?.solveMs ?? null,
      dailyFirstBlood: firstDaily
        ? {
            handle: firstDaily.handle,
            solveMs: firstDaily.solveMs,
            computeMs: firstDaily.computeMs,
            verifiedAtMs: firstDaily.verifiedAtMs,
          }
        : null,
      allTimeRecord: firstAllTime
        ? {
            id: firstAllTime.id,
            handle: firstAllTime.handle,
            solveMs: firstAllTime.solveMs,
            computeMs: firstAllTime.computeMs,
            round: firstAllTime.round,
            utcDate: firstAllTime.utcDate,
          }
        : null,
      totalCurveSolves: curveRecRow?.total_solves ?? allTimeEntries.length,
    },
    dailyEntries,
    allTimeEntries,
    history,
  };
}

/**
 * Loads `/api/hall-of-fame` directly from materialized `curve_records`, `solver_stats`,
 * and `canary_breaches` in 1 D1 batch (<= 90 rows read total — zero full-table scans!).
 */
export async function getHallOfFameData(db: DbClient) {
  const batchRes = await db.batch([
    db.prepare(
      `SELECT
         cr.curve_id, cr.total_solves,
         fs.id AS f_id, fs.round AS f_round, fs.utc_date AS f_utc_date,
         fs.handle AS f_handle, fs.signature_hex AS f_signature_hex,
         fs.public_key_hex AS f_public_key_hex, fs.verified_at_ms AS f_verified_at_ms,
         fs.solve_ms AS f_solve_ms, fs.compute_ms AS f_compute_ms,
         fs.client_meta AS f_client_meta, fb.randomness_hex AS f_randomness_hex,
         fe.id AS e_id, fe.round AS e_round, fe.utc_date AS e_utc_date,
         fe.handle AS e_handle, fe.signature_hex AS e_signature_hex,
         fe.public_key_hex AS e_public_key_hex, fe.verified_at_ms AS e_verified_at_ms,
         fe.solve_ms AS e_solve_ms, fe.compute_ms AS e_compute_ms,
         fe.client_meta AS e_client_meta, eb.randomness_hex AS e_randomness_hex
       FROM curve_records cr
       LEFT JOIN submissions fs ON fs.id = cr.fastest_submission_id
       LEFT JOIN beacons fb ON fb.round = fs.round
       LEFT JOIN submissions fe ON fe.id = cr.first_ever_submission_id
       LEFT JOIN beacons eb ON eb.round = fe.round`
    ),
    db.prepare(
      `SELECT
         handle, daily_wins, total_solves, curves_broken_mask,
         curves_broken_count, fastest_solve_ms, first_seen_utc_date
       FROM solver_stats
       ORDER BY daily_wins DESC, curves_broken_count DESC, total_solves DESC, fastest_solve_ms ASC
       LIMIT 50`
    ),
    db.prepare("SELECT COUNT(*) AS unique_solvers FROM solver_stats"),
    db.prepare(
      `SELECT submission_id, curve_id, handle, round, utc_date, solve_ms, verified_at_ms
       FROM canary_breaches
       ORDER BY verified_at_ms ASC, submission_id ASC`
    ),
  ]);

  type CurveRecordJoined = {
    curve_id: string;
    total_solves: number;
    f_id: number | null;
    f_round: number | null;
    f_utc_date: string | null;
    f_handle: string | null;
    f_signature_hex: string | null;
    f_public_key_hex: string | null;
    f_verified_at_ms: number | null;
    f_solve_ms: number | null;
    f_compute_ms: number | null;
    f_client_meta: string | null;
    f_randomness_hex: string | null;
    e_id: number | null;
    e_round: number | null;
    e_utc_date: string | null;
    e_handle: string | null;
    e_signature_hex: string | null;
    e_public_key_hex: string | null;
    e_verified_at_ms: number | null;
    e_solve_ms: number | null;
    e_compute_ms: number | null;
    e_client_meta: string | null;
    e_randomness_hex: string | null;
  };

  const recRows = (batchRes[0]?.results ?? []) as CurveRecordJoined[];
  const solverRows = (batchRes[1]?.results ?? []) as Array<{
    handle: string;
    daily_wins: number;
    total_solves: number;
    curves_broken_mask: number;
    curves_broken_count: number;
    fastest_solve_ms: number;
    first_seen_utc_date: string;
  }>;
  const uniqueRow =
    ((batchRes[2]?.results ?? [])[0] as { unique_solvers: number } | undefined) ?? null;
  const breachRows = (batchRes[3]?.results ?? []) as Array<{
    submission_id: number;
    curve_id: string;
    handle: string;
    round: number;
    utc_date: string;
    solve_ms: number;
    verified_at_ms: number;
  }>;

  const recByCurve = new Map(recRows.map((r) => [r.curve_id, r]));

  let totalVerifiedBreaks = 0;
  const curveRecords = ALL_CURVES.map((meta) => {
    const r = recByCurve.get(meta.id);
    if (!r || r.total_solves === 0) {
      return {
        curveId: meta.id,
        displayName: meta.displayName,
        alias: meta.alias,
        tier: meta.tier,
        bits: meta.bits,
        totalSolves: 0,
        fastestRecord: null as PublicLeaderboardEntry | null,
        firstEverBreak: null as PublicLeaderboardEntry | null,
      };
    }

    totalVerifiedBreaks += r.total_solves;

    const fastestRecord: PublicLeaderboardEntry | null =
      r.f_id !== null
        ? {
            rank: 1,
            id: r.f_id,
            curveId: meta.id,
            round: r.f_round!,
            utcDate: r.f_utc_date!,
            handle: r.f_handle!,
            signatureHex: r.f_signature_hex!,
            publicKeyHex: r.f_public_key_hex!,
            verifiedAtMs: r.f_verified_at_ms!,
            solveMs: r.f_solve_ms!,
            computeMs: r.f_compute_ms ?? null,
            clientMeta: r.f_client_meta,
            beaconRandomnessHex: r.f_randomness_hex ?? null,
          }
        : null;

    const firstEverBreak: PublicLeaderboardEntry | null =
      r.e_id !== null
        ? {
            rank: 1,
            id: r.e_id,
            curveId: meta.id,
            round: r.e_round!,
            utcDate: r.e_utc_date!,
            handle: r.e_handle!,
            signatureHex: r.e_signature_hex!,
            publicKeyHex: r.e_public_key_hex!,
            verifiedAtMs: r.e_verified_at_ms!,
            solveMs: r.e_solve_ms!,
            computeMs: r.e_compute_ms ?? null,
            clientMeta: r.e_client_meta,
            beaconRandomnessHex: r.e_randomness_hex ?? null,
          }
        : null;

    return {
      curveId: meta.id,
      displayName: meta.displayName,
      alias: meta.alias,
      tier: meta.tier,
      bits: meta.bits,
      totalSolves: r.total_solves,
      fastestRecord,
      firstEverBreak,
    };
  });

  const topSolvers = solverRows.map((s, idx) => ({
    rank: idx + 1,
    handle: s.handle,
    dailyWins: s.daily_wins,
    totalSolves: s.total_solves,
    curvesBroken: decodeCurveBitmask(s.curves_broken_mask),
    fastestSolveMs: s.fastest_solve_ms,
    firstSeenUtcDate: s.first_seen_utc_date,
  }));

  const breachedCanaries: BreachedCanaryAlert[] = [];
  for (const r of breachRows) {
    if (!isCurveId(r.curve_id) || !isBelowProductionLine(r.curve_id)) continue;
    breachedCanaries.push({
      id: r.submission_id,
      curveId: r.curve_id,
      displayName: getCurveMeta(r.curve_id).displayName,
      handle: r.handle,
      round: r.round,
      utcDate: r.utc_date,
      solveMs: r.solve_ms,
      verifiedAtMs: r.verified_at_ms,
    });
  }

  return {
    breachedCanaries,
    totals: {
      totalVerifiedBreaks,
      uniqueSolvers: uniqueRow?.unique_solvers ?? topSolvers.length,
      curvesEverBroken: curveRecords.filter((r) => r.totalSolves > 0).length,
      totalCurves: ALL_CURVES.length,
    },
    curveRecords,
    topSolvers,
  };
}

/**
 * Fetches materialized daily summary rows for `/api/history` in 1 indexed query (zero correlated subqueries).
 */
export async function getHistoryStatsForRounds(
  db: DbClient,
  rounds: readonly number[]
): Promise<
  Map<string, { solveCount: number; fastestSolveMs: number; firstBloodHandle: string }>
> {
  const statsMap = new Map<
    string,
    { solveCount: number; fastestSolveMs: number; firstBloodHandle: string }
  >();
  if (rounds.length === 0) return statsMap;

  const placeholders = rounds.map(() => "?").join(", ");
  const res = await db
    .prepare(
      `SELECT round, curve_id, solve_count, fastest_solve_ms, winner_handle
       FROM daily_winners
       WHERE round IN (${placeholders})`
    )
    .bind(...rounds)
    .all<{
      round: number;
      curve_id: string;
      solve_count: number;
      fastest_solve_ms: number;
      winner_handle: string;
    }>();

  for (const r of res.results) {
    statsMap.set(`${r.round}:${r.curve_id}`, {
      solveCount: r.solve_count,
      fastestSolveMs: r.fastest_solve_ms,
      firstBloodHandle: r.winner_handle,
    });
  }
  return statsMap;
}

/**
 * Fetches leaderboard entries using exact ordered indexes + JOIN beacons (zero N+1, zero temp B-tree).
 */
export async function getLeaderboardEntries(
  db: DbClient,
  scope: "daily" | "alltime",
  curve: "all" | CurveId,
  anchorRound: number | null
): Promise<PublicLeaderboardEntry[]> {
  let rows: PublicSubmissionRow[];

  if (scope === "daily") {
    if (anchorRound === null) return [];
    if (curve === "all") {
      const res = await db
        .prepare(
          `SELECT ${PUBLIC_SUBMISSION_JOIN_COLS}
           FROM submissions s
           INNER JOIN beacons b ON b.round = s.round
           WHERE s.round = ?
           ORDER BY s.solve_ms ASC, s.verified_at_ms ASC
           LIMIT 50`
        )
        .bind(anchorRound)
        .all<PublicSubmissionRow>();
      rows = res.results;
    } else {
      const res = await db
        .prepare(
          `SELECT ${PUBLIC_SUBMISSION_JOIN_COLS}
           FROM submissions s
           INNER JOIN beacons b ON b.round = s.round
           WHERE s.curve_id = ? AND s.round = ?
           ORDER BY s.solve_ms ASC, s.verified_at_ms ASC
           LIMIT 50`
        )
        .bind(curve, anchorRound)
        .all<PublicSubmissionRow>();
      rows = res.results;
    }
  } else {
    if (curve === "all") {
      const res = await db
        .prepare(
          `SELECT ${PUBLIC_SUBMISSION_JOIN_COLS}
           FROM submissions s
           INNER JOIN beacons b ON b.round = s.round
           ORDER BY s.solve_ms ASC, s.verified_at_ms ASC
           LIMIT 50`
        )
        .all<PublicSubmissionRow>();
      rows = res.results;
    } else {
      const res = await db
        .prepare(
          `SELECT ${PUBLIC_SUBMISSION_JOIN_COLS}
           FROM submissions s
           INNER JOIN beacons b ON b.round = s.round
           WHERE s.curve_id = ?
           ORDER BY s.solve_ms ASC, s.verified_at_ms ASC
           LIMIT 50`
        )
        .bind(curve)
        .all<PublicSubmissionRow>();
      rows = res.results;
    }
  }

  return rows.map((row, idx) => mapPublicSubmissionRow(row, idx + 1));
}

export interface ProofBundleRecord {
  submission: PublicSubmissionRow;
  beacon: BeaconRow;
  challenge: DerivedPublicKey | null;
}

/**
 * Single 3-way PK lookup for `/api/proof/:id/bundle`.
 */
export async function getProofBundleRecord(
  db: DbClient,
  id: number,
  usePersistedChallenge = true
): Promise<ProofBundleRecord | null> {
  const row = await db
    .prepare(
      `SELECT
         s.id, s.curve_id, s.round, s.utc_date, s.handle,
         s.signature_hex, s.public_key_hex, s.verified_at_ms,
         s.solve_ms, s.compute_ms, s.client_meta,
         b.utc_date AS b_utc_date, b.beacon_time_sec AS b_beacon_time_sec,
         b.randomness_hex AS b_randomness_hex, b.signature_hex AS b_signature_hex,
         b.verified_at_ms AS b_verified_at_ms,
         dc.counter AS dc_counter, dc.compressed_hex AS dc_compressed_hex,
         dc.uncompressed_hex AS dc_uncompressed_hex, dc.x_hex AS dc_x_hex,
         dc.y_hex AS dc_y_hex, dc.x25519_u_hex AS dc_x25519_u_hex
       FROM submissions s
       INNER JOIN beacons b ON b.round = s.round
       LEFT JOIN daily_challenges dc ON dc.round = s.round AND dc.curve_id = s.curve_id
       WHERE s.id = ?`
    )
    .bind(id)
    .first<{
      id: number;
      curve_id: string;
      round: number;
      utc_date: string;
      handle: string;
      signature_hex: string;
      public_key_hex: string;
      verified_at_ms: number;
      solve_ms: number;
      compute_ms: number | null;
      client_meta: string | null;
      b_utc_date: string;
      b_beacon_time_sec: number;
      b_randomness_hex: string;
      b_signature_hex: string;
      b_verified_at_ms: number;
      dc_counter: number | null;
      dc_compressed_hex: string | null;
      dc_uncompressed_hex: string | null;
      dc_x_hex: string | null;
      dc_y_hex: string | null;
      dc_x25519_u_hex: string | null;
    }>();

  if (!row || !isCurveId(row.curve_id)) return null;

  let challenge: DerivedPublicKey | null = null;
  if (
    usePersistedChallenge &&
    row.dc_compressed_hex !== null &&
    row.dc_x_hex !== null &&
    row.dc_counter !== null
  ) {
    challenge = {
      curveId: row.curve_id,
      round: row.round,
      counter: row.dc_counter,
      compressedHex: row.dc_compressed_hex,
      uncompressedHex: row.dc_uncompressed_hex,
      xHex: row.dc_x_hex,
      yHex: row.dc_y_hex,
      x25519UHex: row.dc_x25519_u_hex,
    };
  }

  return {
    submission: {
      id: row.id,
      curve_id: row.curve_id,
      round: row.round,
      utc_date: row.utc_date,
      handle: row.handle,
      signature_hex: row.signature_hex,
      public_key_hex: row.public_key_hex,
      verified_at_ms: row.verified_at_ms,
      solve_ms: row.solve_ms,
      compute_ms: row.compute_ms ?? null,
      client_meta: row.client_meta,
      beacon_randomness_hex: row.b_randomness_hex,
    },
    beacon: {
      round: row.round,
      utc_date: row.b_utc_date,
      beacon_time_sec: row.b_beacon_time_sec,
      randomness_hex: row.b_randomness_hex,
      signature_hex: row.b_signature_hex,
      verified_at_ms: row.b_verified_at_ms,
    },
    challenge,
  };
}
