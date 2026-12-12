import {
  ALL_CURVES,
  DIFFICULTY_ORDER,
  DRAND_QUICKNET,
  getActiveCurves,
  getCurveMeta,
  getWeierstrassBigIntParams,
  H2C_DERIVATION_VERSION,
  isBelowProductionLine,
  isCurveActiveOnDate,
  isCurveId,
  isLedgerFastestOnlyCurve,
  LEDGER_FASTEST_ONLY_CURVE_IDS,
  RFC9380_SPECS,
  todayUtcDate,
  type CurveId,
} from "../curves";
import { FOURQ_COFACTOR, FOURQ_D, FOURQ_G, FOURQ_N, FOURQ_P } from "../fourq";
import { derivePublicKey, type DerivedPublicKey, type VerifiedBeacon } from "../crypto";
import {
  beaconRowToVerified,
  challengeRowToDerivedPublicKey,
  ensureDailyChallengesBatch,
  fetchRemoteAndPersistBeacon,
  resolveBeaconsForAnchors,
} from "./beacons";
import {
  decodeCurveBitmask,
  mapPublicSubmissionRow,
  type BeaconRow,
  type BreachedCanaryAlert,
  type BreachedSpecialKeyAlert,
  type DailyChallengeRow,
  type DbClient,
  type PublicLeaderboardEntry,
  type PublicSubmissionRow,
} from "./types";
import {
  queryBreachedSpecialKeys,
  queryHallOfFameSpecialKeyRecords,
} from "./special";
import {
  queryPendingCountForCurve,
  queryPendingValidationSummaryCounts,
} from "./pending";

const PUBLIC_SUBMISSION_JOIN_COLS_LEGACY = `
  s.id, s.curve_id, s.round, s.utc_date, s.handle,
  s.signature_hex, s.public_key_hex, s.verified_at_ms,
  s.solve_ms, s.compute_ms, s.client_meta,
  b.randomness_hex AS beacon_randomness_hex
`;

const PUBLIC_SUBMISSION_JOIN_COLS = `
  s.id, s.curve_id, s.round, s.utc_date, s.handle, s.binding,
  s.signature_hex, s.public_key_hex, s.verified_at_ms,
  s.solve_ms, s.compute_ms, s.client_meta,
  b.randomness_hex AS beacon_randomness_hex
`;

function isMissingBindingColumnErr(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return /no such column/i.test(msg) && /binding/i.test(msg);
}

async function withSubmissionColsFallback<T>(run: (cols: string) => Promise<T>): Promise<T> {
  try {
    return await run(PUBLIC_SUBMISSION_JOIN_COLS);
  } catch (err) {
    if (!isMissingBindingColumnErr(err)) throw err;
    return await run(PUBLIC_SUBMISSION_JOIN_COLS_LEGACY);
  }
}

const CANARY_BREACHES_SQL = `
  SELECT submission_id, curve_id, handle, round, utc_date, solve_ms, verified_at_ms
  FROM canary_breaches
  ORDER BY verified_at_ms ASC, submission_id ASC
`;

interface RawCanaryBreachRow {
  submission_id: number;
  curve_id: string;
  handle: string;
  round: number;
  utc_date: string;
  solve_ms: number;
  verified_at_ms: number;
}

function mapBreachRows(rows: readonly RawCanaryBreachRow[]): BreachedCanaryAlert[] {
  const alerts: BreachedCanaryAlert[] = [];
  for (const r of rows) {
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
 * Returns the FIRST validated break for each breached curve below the Production Use Line
 * (ed25519, secp256k1, p256, p384) directly from the 0–4 row `canary_breaches` table.
 */
export async function queryBreachedCanaries(db: DbClient): Promise<BreachedCanaryAlert[]> {
  const res = await db.prepare(CANARY_BREACHES_SQL).all<RawCanaryBreachRow>();
  return mapBreachRows(res.results);
}

/**
 * Loads `/api/overview` in 1 single D1 batch RTT (beacon + daily_winners + curve_records +
 * canary_breaches) and returns slim curve rows (-70% JSON payload vs full CurveMetadata + publicKey).
 */
export async function getOverviewData(
  db: DbClient,
  anchor: { round: number; utcDate: string; beaconTimeSec: number },
  ignoreStartDate = false
) {
  const [batchRes, breachedSpecialKeys, pendingSummary] = await Promise.all([
    db.batch([
      db
        .prepare(
          "SELECT round, utc_date, beacon_time_sec, randomness_hex, signature_hex, verified_at_ms FROM beacons WHERE round = ?"
        )
        .bind(anchor.round),
      db
        .prepare(
          `SELECT
             curve_id, solve_count, winner_handle,
             fastest_solve_ms, fastest_compute_ms, winner_verified_at_ms
           FROM daily_winners
           WHERE round = ?`
        )
        .bind(anchor.round),
      db.prepare(
        `SELECT
           cr.curve_id, cr.total_solves,
           fs.id AS fastest_id, fs.handle AS fastest_handle,
           fs.solve_ms AS fastest_solve_ms, fs.compute_ms AS fastest_compute_ms,
           fs.round AS fastest_round, fs.utc_date AS fastest_utc_date,
           fs.verified_at_ms AS fastest_verified_at_ms
         FROM curve_records cr
         LEFT JOIN submissions fs ON fs.id = cr.fastest_submission_id`
      ),
      db.prepare(CANARY_BREACHES_SQL),
    ]),
    queryBreachedSpecialKeys(db),
    queryPendingValidationSummaryCounts(db),
  ]);

  const beaconRow = ((batchRes[0]?.results ?? [])[0] as BeaconRow | undefined) ?? null;
  const beacon: VerifiedBeacon = beaconRow
    ? beaconRowToVerified(beaconRow)
    : await fetchRemoteAndPersistBeacon(
        db,
        anchor.round,
        anchor.utcDate,
        anchor.beaconTimeSec
      );

  const dailyWinnerRows = (batchRes[1]?.results ?? []) as Array<{
    curve_id: string;
    solve_count: number;
    winner_handle: string;
    fastest_solve_ms: number;
    fastest_compute_ms: number | null;
    winner_verified_at_ms: number;
  }>;

  const curveRecordRows = (batchRes[2]?.results ?? []) as Array<{
    curve_id: string;
    total_solves: number;
    fastest_id: number | null;
    fastest_handle: string | null;
    fastest_solve_ms: number | null;
    fastest_compute_ms: number | null;
    fastest_round: number | null;
    fastest_utc_date: string | null;
    fastest_verified_at_ms: number | null;
  }>;

  const breachedCanaries = mapBreachRows((batchRes[3]?.results ?? []) as RawCanaryBreachRow[]);

  const dailyMap = new Map(dailyWinnerRows.map((r) => [r.curve_id, r]));
  const allTimeMap = new Map(curveRecordRows.map((r) => [r.curve_id, r]));

  const activeCurves = ignoreStartDate ? ALL_CURVES : getActiveCurves(anchor.utcDate);
  const activeCurveIds = new Set<CurveId>(activeCurves.map((c) => c.id));

  let totalVerifiedBreaks = 0;
  for (const r of curveRecordRows) {
    if (isCurveId(r.curve_id) && activeCurveIds.has(r.curve_id)) {
      totalVerifiedBreaks += r.total_solves;
    }
  }

  const curves = activeCurves.map((meta) => {
    const daily = dailyMap.get(meta.id);
    const rec = allTimeMap.get(meta.id);

    return {
      id: meta.id,
      displayName: meta.displayName,
      track: meta.track,
      bits: meta.bits,
      effectiveSecurityBits: meta.effectiveSecurityBits,
      belowProductionLine: meta.belowProductionLine,
      ...(meta.auxiliary ? { auxiliary: true } : {}),
      ...(meta.startDate ? { startDate: meta.startDate } : {}),
      expectedRhoOps: meta.expectedRhoOps,
      ...(meta.embeddingDegree !== undefined ? { embeddingDegree: meta.embeddingDegree } : {}),
      ...(meta.targetFieldBits !== undefined ? { targetFieldBits: meta.targetFieldBits } : {}),
      ...(meta.limitingFront !== undefined ? { limitingFront: meta.limitingFront } : {}),
      dailySolveCount: daily?.solve_count ?? 0,
      dailyFastestMs: daily?.fastest_solve_ms ?? null,
      dailyFirstBlood: daily
        ? {
            handle: daily.winner_handle,
            solveMs: daily.fastest_solve_ms,
            computeMs: daily.fastest_compute_ms ?? null,
            verifiedAtMs: daily.winner_verified_at_ms,
          }
        : null,
      allTimeRecord:
        rec &&
        rec.fastest_id !== null &&
        rec.fastest_handle !== null &&
        rec.fastest_solve_ms !== null
          ? {
              id: rec.fastest_id,
              handle: rec.fastest_handle,
              solveMs: rec.fastest_solve_ms,
              computeMs: rec.fastest_compute_ms ?? null,
              round: rec.fastest_round!,
              utcDate: rec.fastest_utc_date!,
              verifiedAtMs: rec.fastest_verified_at_ms ?? undefined,
            }
          : null,
      totalCurveSolves: rec?.total_solves ?? 0,
      ...(pendingSummary.curveCounts.get(meta.id)
        ? { pendingValidationCount: pendingSummary.curveCounts.get(meta.id) }
        : {}),
    };
  });

  return {
    beacon,
    totalVerifiedBreaks,
    breachedCanaries,
    breachedSpecialKeys,
    ...(pendingSummary.totalPendingSpecial > 0
      ? { pendingSpecialValidationCount: pendingSummary.totalPendingSpecial }
      : {}),
    curves,
  };
}

/**
 * Loads `/api/curve/:id` in 1 single D1 batch RTT on cache hit (beacon + daily_challenges +
 * daily/all-time submissions + daily_winners + curve_records + canary_breaches).
 */
export async function getCurveDetailData(
  db: DbClient,
  curveId: CurveId,
  anchor: { round: number; utcDate: string; beaconTimeSec: number },
  derivePkFn: typeof derivePublicKey = derivePublicKey,
  usePersisted = true
) {
  const [batchRes, breachedSpecialKeys, pendingCounts] = await Promise.all([
    withSubmissionColsFallback((cols) =>
      db.batch([
        db
          .prepare(
            "SELECT round, utc_date, beacon_time_sec, randomness_hex, signature_hex, verified_at_ms FROM beacons WHERE round = ?"
          )
          .bind(anchor.round),
        db
          .prepare(
            `SELECT round, curve_id, derivation_version, counter, compressed_hex, uncompressed_hex, x_hex, y_hex, x25519_u_hex, derived_at_ms
             FROM daily_challenges
             WHERE round = ? AND curve_id = ?`
          )
          .bind(anchor.round, curveId),
        db
          .prepare(
            `SELECT ${cols}
             FROM submissions s
             INNER JOIN beacons b ON b.round = s.round
             WHERE s.curve_id = ? AND s.round = ?
             ORDER BY s.solve_ms ASC, s.verified_at_ms ASC
             LIMIT 50`
          )
          .bind(curveId, anchor.round),
        db
          .prepare(
            `SELECT ${cols}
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
          .bind(curveId, anchor.round),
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
          .prepare("SELECT total_solves FROM curve_records WHERE curve_id = ?")
          .bind(curveId),
        db.prepare(CANARY_BREACHES_SQL),
      ])
    ),
    queryBreachedSpecialKeys(db),
    queryPendingCountForCurve(db, curveId, anchor.round),
  ]);

  const beaconRow = ((batchRes[0]?.results ?? [])[0] as BeaconRow | undefined) ?? null;
  const beacon: VerifiedBeacon = beaconRow
    ? beaconRowToVerified(beaconRow)
    : await fetchRemoteAndPersistBeacon(
        db,
        anchor.round,
        anchor.utcDate,
        anchor.beaconTimeSec
      );

  const challengeRow =
    ((batchRes[1]?.results ?? [])[0] as DailyChallengeRow | undefined) ?? null;
  let publicKey: DerivedPublicKey;
  const challengeVersionOk =
    challengeRow &&
    (!challengeRow.derivation_version ||
      challengeRow.derivation_version === H2C_DERIVATION_VERSION);
  if (usePersisted && challengeVersionOk) {
    publicKey = challengeRowToDerivedPublicKey(challengeRow);
  } else {
    publicKey = derivePkFn(curveId, beacon.round, beacon.randomnessHex);
    if (usePersisted) {
      await db
        .prepare(
          `INSERT OR REPLACE INTO daily_challenges (
            round, curve_id, derivation_version, counter, compressed_hex, uncompressed_hex,
            x_hex, y_hex, x25519_u_hex, derived_at_ms
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          beacon.round,
          curveId,
          publicKey.derivationVersion ?? H2C_DERIVATION_VERSION,
          publicKey.counter,
          publicKey.compressedHex,
          publicKey.uncompressedHex ?? null,
          publicKey.xHex,
          publicKey.yHex ?? null,
          publicKey.x25519UHex ?? null,
          Date.now()
        )
        .run();
    }
  }

  const dailyRows = (batchRes[2]?.results ?? []) as PublicSubmissionRow[];
  const allTimeRows = (batchRes[3]?.results ?? []) as PublicSubmissionRow[];
  const dailyMeta =
    ((batchRes[4]?.results ?? [])[0] as { solve_count: number } | undefined) ?? null;
  const historyRowsDesc = (batchRes[5]?.results ?? []) as Array<{
    utc_date: string;
    round: number;
    solve_count: number;
    fastest_solve_ms: number;
    fastest_compute_ms: number | null;
    winner_handle: string;
  }>;
  const curveRecRow =
    ((batchRes[6]?.results ?? [])[0] as { total_solves: number } | undefined) ?? null;
  const breachedCanaries = mapBreachRows((batchRes[7]?.results ?? []) as RawCanaryBreachRow[]);

  const dailyEntries = dailyRows.map((row, idx) => mapPublicSubmissionRow(row, idx + 1));
  const allTimeEntries = allTimeRows.map((row, idx) => mapPublicSubmissionRow(row, idx + 1));
  const firstDaily = dailyEntries[0] ?? null;
  const firstAllTime = allTimeEntries[0] ?? null;

  const history = [...historyRowsDesc].reverse().map((h) => ({
    utcDate: h.utc_date,
    round: h.round,
    solveCount: h.solve_count,
    fastestSolveMs: h.fastest_solve_ms,
    fastestComputeMs: h.fastest_compute_ms ?? null,
    firstBloodHandle: h.winner_handle,
  }));

  const meta = getCurveMeta(curveId);
  const customParams = getWeierstrassBigIntParams(curveId);
  const parametersHex =
    curveId === "fourq"
      ? {
          equation: "-x^2 + y^2 = 1 + d*x^2*y^2 over GF(p^2), i^2 = -1",
          p: "0x" + FOURQ_P.toString(16),
          d0: "0x" + FOURQ_D[0].toString(16),
          d1: "0x" + FOURQ_D[1].toString(16),
          n: "0x" + FOURQ_N.toString(16),
          h: "0x" + FOURQ_COFACTOR.toString(16),
          gx0: "0x" + FOURQ_G.x[0].toString(16),
          gx1: "0x" + FOURQ_G.x[1].toString(16),
          gy0: "0x" + FOURQ_G.y[0].toString(16),
          gy1: "0x" + FOURQ_G.y[1].toString(16),
        }
      : customParams
        ? {
            p: "0x" + customParams.p.toString(16),
            a: "0x" + customParams.a.toString(16),
            b: "0x" + customParams.b.toString(16),
            n: "0x" + customParams.n.toString(16),
            ...(customParams.h > 1n ? { h: "0x" + customParams.h.toString(16) } : {}),
            gx: "0x" + customParams.gx.toString(16),
            gy: "0x" + customParams.gy.toString(16),
          }
        : "standard-named-curve";

  return {
    beacon,
    breachedCanaries,
    breachedSpecialKeys,
    curve: {
      ...meta,
      rfc9380: RFC9380_SPECS[curveId],
      parametersHex,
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
      pendingValidationCount: pendingCounts.pendingCurveCount,
      pendingRoundValidationCount: pendingCounts.pendingRoundCount,
    },
    dailyEntries,
    allTimeEntries,
    history,
  };
}

/**
 * Loads `/api/history` in 1 single D1 batch RTT (beacons + daily_challenges + daily_winners +
 * canary_breaches) with an uncached-beacon fetch cap to block unauthenticated BLS DoS.
 */
export async function getHistoryPageData(
  db: DbClient,
  anchors: ReadonlyArray<{ round: number; utcDate: string; beaconTimeSec: number }>,
  derivePkFn: typeof derivePublicKey = derivePublicKey,
  usePersisted = true,
  maxUncachedFetches = 2,
  ignoreStartDate = false
) {
  const rounds = anchors.map((a) => a.round);
  if (rounds.length === 0) {
    const [breachedCanaries, breachedSpecialKeys] = await Promise.all([
      queryBreachedCanaries(db),
      queryBreachedSpecialKeys(db),
    ]);
    return {
      beacons: [] as VerifiedBeacon[],
      challengesByRound: new Map<number, Map<CurveId, DerivedPublicKey>>(),
      statsMap: new Map<
        string,
        { solveCount: number; fastestSolveMs: number; firstBloodHandle: string }
      >(),
      breachedCanaries,
      breachedSpecialKeys,
    };
  }

  const placeholders = rounds.map(() => "?").join(", ");
  const [batchRes, breachedSpecialKeys] = await Promise.all([
    db.batch([
      db
        .prepare(
          `SELECT round, utc_date, beacon_time_sec, randomness_hex, signature_hex, verified_at_ms
           FROM beacons
           WHERE round IN (${placeholders})`
        )
        .bind(...rounds),
      db
        .prepare(
          `SELECT round, curve_id, derivation_version, counter, compressed_hex, uncompressed_hex, x_hex, y_hex, x25519_u_hex, derived_at_ms
           FROM daily_challenges
           WHERE round IN (${placeholders})`
        )
        .bind(...rounds),
      db
        .prepare(
          `SELECT round, curve_id, solve_count, fastest_solve_ms, winner_handle
           FROM daily_winners
           WHERE round IN (${placeholders})`
        )
        .bind(...rounds),
      db.prepare(CANARY_BREACHES_SQL),
    ]),
    queryBreachedSpecialKeys(db),
  ]);

  const prefetchedBeacons = (batchRes[0]?.results ?? []) as BeaconRow[];
  const prefetchedChallenges = (batchRes[1]?.results ?? []) as DailyChallengeRow[];
  const winnerRows = (batchRes[2]?.results ?? []) as Array<{
    round: number;
    curve_id: string;
    solve_count: number;
    fastest_solve_ms: number;
    winner_handle: string;
  }>;
  const breachedCanaries = mapBreachRows((batchRes[3]?.results ?? []) as RawCanaryBreachRow[]);

  const beacons = await resolveBeaconsForAnchors(
    db,
    anchors,
    prefetchedBeacons,
    maxUncachedFetches
  );
  const challengesByRound = await ensureDailyChallengesBatch(
    db,
    beacons,
    derivePkFn,
    usePersisted,
    prefetchedChallenges,
    ignoreStartDate
  );

  const statsMap = new Map<
    string,
    { solveCount: number; fastestSolveMs: number; firstBloodHandle: string }
  >();
  for (const r of winnerRows) {
    statsMap.set(`${r.round}:${r.curve_id}`, {
      solveCount: r.solve_count,
      fastestSolveMs: r.fastest_solve_ms,
      firstBloodHandle: r.winner_handle,
    });
  }

  return { beacons, challengesByRound, statsMap, breachedCanaries, breachedSpecialKeys };
}

/**
 * Loads `/api/hall-of-fame` directly from materialized `curve_records`, `solver_stats`,
 * and `canary_breaches` in 1 D1 batch (<= 90 rows read total — zero full-table scans!).
 */
export async function getHallOfFameData(
  db: DbClient,
  utcDate: string = todayUtcDate(),
  ignoreStartDate = false
) {
  const runHofBatch = (includeBinding: boolean) =>
    db.batch([
      db.prepare(
        `SELECT
           cr.curve_id, cr.total_solves,
           fs.id AS f_id, fs.round AS f_round, fs.utc_date AS f_utc_date,
           fs.handle AS f_handle${includeBinding ? ", fs.binding AS f_binding" : ""}, fs.signature_hex AS f_signature_hex,
           fs.public_key_hex AS f_public_key_hex, fs.verified_at_ms AS f_verified_at_ms,
           fs.solve_ms AS f_solve_ms, fs.compute_ms AS f_compute_ms,
           fs.client_meta AS f_client_meta, fb.randomness_hex AS f_randomness_hex,
           fe.id AS e_id, fe.round AS e_round, fe.utc_date AS e_utc_date,
           fe.handle AS e_handle${includeBinding ? ", fe.binding AS e_binding" : ""}, fe.signature_hex AS e_signature_hex,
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
      db.prepare(CANARY_BREACHES_SQL),
      db.prepare(
        `SELECT id, curve_id, round, utc_date, handle${includeBinding ? ", binding" : ""}, signature_hex, public_key_hex,
                verified_at_ms, solve_ms, compute_ms, client_meta, randomness_hex, rn
         FROM (
           SELECT
             s.id, s.curve_id, s.round, s.utc_date, s.handle${includeBinding ? ", s.binding" : ""}, s.signature_hex, s.public_key_hex,
             s.verified_at_ms, s.solve_ms, s.compute_ms, s.client_meta, b.randomness_hex,
             ROW_NUMBER() OVER (
               PARTITION BY s.curve_id
               ORDER BY s.solve_ms ASC, s.verified_at_ms ASC, s.id ASC
             ) AS rn
           FROM submissions s
           LEFT JOIN beacons b ON b.round = s.round
         )
         WHERE rn <= 5
         ORDER BY curve_id ASC, rn ASC`
      ),
      db
        .prepare(
          `SELECT
             winner_handle AS handle,
             COUNT(*) AS daily_wins,
             COUNT(DISTINCT curve_id) AS curves_won,
             MIN(fastest_solve_ms) AS fastest_solve_ms
           FROM daily_winners
           WHERE utc_date >= ?
           GROUP BY winner_handle
           ORDER BY daily_wins DESC, curves_won DESC, fastest_solve_ms ASC
           LIMIT 15`
        )
        .bind(DRAND_QUICKNET.announcementDate),
    ]);

  const [batchRes, breachedSpecialKeys, pendingSummary] = await Promise.all([
    runHofBatch(true).catch((err) => {
      if (isMissingBindingColumnErr(err)) return runHofBatch(false);
      throw err;
    }),
    queryBreachedSpecialKeys(db),
    queryPendingValidationSummaryCounts(db),
  ]);

  type CurveRecordJoined = {
    curve_id: string;
    total_solves: number;
    f_id: number | null;
    f_round: number | null;
    f_utc_date: string | null;
    f_handle: string | null;
    f_binding?: string | null;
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
    e_binding?: string | null;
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
  const breachedCanaries = mapBreachRows((batchRes[3]?.results ?? []) as RawCanaryBreachRow[]);
  const rankedRows = (batchRes[4]?.results ?? []) as Array<{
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
    randomness_hex: string | null;
    rn: number;
  }>;
  const contestDailyRows = (batchRes[5]?.results ?? []) as Array<{
    handle: string;
    daily_wins: number;
    curves_won: number;
    fastest_solve_ms: number;
  }>;

  const topByCurve = new Map<string, PublicLeaderboardEntry[]>();
  for (const row of rankedRows) {
    const list = topByCurve.get(row.curve_id) ?? [];
    list.push({
      rank: row.rn,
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
      beaconRandomnessHex: row.randomness_hex ?? null,
    });
    topByCurve.set(row.curve_id, list);
  }

  const recByCurve = new Map(recRows.map((r) => [r.curve_id, r]));

  const specialKeyRecords = await queryHallOfFameSpecialKeyRecords(
    db,
    pendingSummary.specialCounts
  );

  const activeCurves = ignoreStartDate ? ALL_CURVES : getActiveCurves(utcDate);
  const activeCurveIds = new Set<CurveId>(activeCurves.map((c) => c.id));

  let totalVerifiedBreaks = 0;
  const curveRecords = activeCurves.map((meta) => {
    const r = recByCurve.get(meta.id);
    const topRecords = topByCurve.get(meta.id) ?? [];
    if (!r || r.total_solves === 0) {
      return {
        curveId: meta.id,
        displayName: meta.displayName,
        alias: meta.alias,
        track: meta.track,
        tier: meta.tier,
        auxiliary: Boolean(meta.auxiliary),
        bits: meta.bits,
        effectiveSecurityBits: meta.effectiveSecurityBits,
        totalSolves: 0,
        pendingValidationCount: pendingSummary.curveCounts.get(meta.id) ?? 0,
        fastestRecord: null as PublicLeaderboardEntry | null,
        firstEverBreak: null as PublicLeaderboardEntry | null,
        topRecords,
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
            ...(r.f_binding ? { binding: r.f_binding } : {}),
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
            ...(r.e_binding ? { binding: r.e_binding } : {}),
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
      track: meta.track,
      tier: meta.tier,
      auxiliary: Boolean(meta.auxiliary),
      bits: meta.bits,
      effectiveSecurityBits: meta.effectiveSecurityBits,
      totalSolves: r.total_solves,
      pendingValidationCount: pendingSummary.curveCounts.get(meta.id) ?? 0,
      fastestRecord,
      firstEverBreak,
      topRecords,
    };
  });

  const topSolvers = solverRows.map((s, idx) => ({
    rank: idx + 1,
    handle: s.handle,
    dailyWins: s.daily_wins,
    totalSolves: s.total_solves,
    curvesBroken: decodeCurveBitmask(s.curves_broken_mask).filter((id) => activeCurveIds.has(id)),
    fastestSolveMs: s.fastest_solve_ms,
    firstSeenUtcDate: s.first_seen_utc_date,
  }));

  const contestDailyLeaders = contestDailyRows.map((row) => ({
    handle: row.handle,
    dailyWins: row.daily_wins,
    curvesWon: row.curves_won,
    fastestSolveMs: row.fastest_solve_ms,
  }));

  return {
    breachedCanaries,
    breachedSpecialKeys,
    totals: {
      totalVerifiedBreaks,
      uniqueSolvers: uniqueRow?.unique_solvers ?? topSolvers.length,
      curvesEverBroken: curveRecords.filter((r) => r.totalSolves > 0).length,
      totalCurves: activeCurves.length,
    },
    curveRecords,
    specialKeyRecords,
    topSolvers,
    contestDailyLeaders,
  };
}

const DIFFICULTY_RANK_BY_ID = new Map<string, number>(
  DIFFICULTY_ORDER.map((id, idx) => [id, idx])
);

const FASTEST_ONLY_IN_LIST = LEDGER_FASTEST_ONLY_CURVE_IDS.map((id) => `'${id}'`).join(", ");
const ISOLATED_STEPPING_CURVE_IDS: readonly CurveId[] = ALL_CURVES.filter(
  (c) => c.effectiveSecurityBits > 32 && c.effectiveSecurityBits <= 64
).map((c) => c.id);
const HIGH_DIFFICULTY_BEYOND_112_IN_LIST = ALL_CURVES.filter(
  (c) => c.effectiveSecurityBits > 64
)
  .map((c) => `'${c.id}'`)
  .join(", ");

/**
 * Fetches scalable Verified Proof Ledger entries without scanning high-volume small-curve rows:
 * - Curves <= 64 bits (ecdlp-36, ecdlp-52, ecdlp-64): fastest verified proof only, read in O(1)
 *   directly from materialized `daily_winners` (daily) or `curve_records` (all-time).
 * - Curves 65..112 bits (ecdlp-80, ecdlp-96, secp112r1): each gets an isolated LIMIT 100 bucket
 *   in the same single D1 batch RTT so 80-bit GPU solves never crowd out 96-bit, secp112r1, or canaries.
 * - Curves > 112 bits (P-160 .. P-384): all verified proofs up to LIMIT 250.
 *
 * Results are ordered hardest curve first, then fastest solve within each curve, with per-curve rank.
 */
export async function getLeaderboardEntries(
  db: DbClient,
  scope: "daily" | "alltime",
  curve: "all" | CurveId,
  anchorRound: number | null,
  utcDate: string = todayUtcDate(),
  ignoreStartDate = false
): Promise<PublicLeaderboardEntry[]> {
  if (scope === "daily" && anchorRound === null) return [];

  const rows: PublicSubmissionRow[] = await withSubmissionColsFallback(async (cols) => {
    if (curve !== "all") {
      if (isLedgerFastestOnlyCurve(curve)) {
        if (scope === "daily") {
          const res = await db
            .prepare(
              `SELECT ${cols}
               FROM daily_winners dw
               INNER JOIN submissions s ON s.id = dw.winner_submission_id
               INNER JOIN beacons b ON b.round = s.round
               WHERE dw.curve_id = ? AND dw.round = ?`
            )
            .bind(curve, anchorRound)
            .all<PublicSubmissionRow>();
          return res.results;
        }
        const res = await db
          .prepare(
            `SELECT ${cols}
             FROM curve_records cr
             INNER JOIN submissions s ON s.id = cr.fastest_submission_id
             INNER JOIN beacons b ON b.round = s.round
             WHERE cr.curve_id = ? AND cr.fastest_submission_id IS NOT NULL`
          )
          .bind(curve)
          .all<PublicSubmissionRow>();
        return res.results;
      }
      if (scope === "daily") {
        const res = await db
          .prepare(
            `SELECT ${cols}
             FROM submissions s
             INNER JOIN beacons b ON b.round = s.round
             WHERE s.curve_id = ? AND s.round = ?
             ORDER BY s.solve_ms ASC, s.verified_at_ms ASC, s.id ASC
             LIMIT 250`
          )
          .bind(curve, anchorRound)
          .all<PublicSubmissionRow>();
        return res.results;
      }
      const res = await db
        .prepare(
          `SELECT ${cols}
           FROM submissions s
           INNER JOIN beacons b ON b.round = s.round
           WHERE s.curve_id = ?
           ORDER BY s.solve_ms ASC, s.verified_at_ms ASC, s.id ASC
           LIMIT 250`
        )
        .bind(curve)
        .all<PublicSubmissionRow>();
      return res.results;
    }
    if (scope === "daily") {
      const batchRes = await db.batch([
        db
          .prepare(
            `SELECT ${cols}
             FROM daily_winners dw
             INNER JOIN submissions s ON s.id = dw.winner_submission_id
             INNER JOIN beacons b ON b.round = s.round
             WHERE dw.round = ? AND dw.curve_id IN (${FASTEST_ONLY_IN_LIST})`
          )
          .bind(anchorRound),
        ...ISOLATED_STEPPING_CURVE_IDS.map((cid) =>
          db
            .prepare(
              `SELECT ${cols}
               FROM submissions s
               INNER JOIN beacons b ON b.round = s.round
               WHERE s.curve_id = ? AND s.round = ?
               ORDER BY s.solve_ms ASC, s.verified_at_ms ASC, s.id ASC
               LIMIT 100`
            )
            .bind(cid, anchorRound)
        ),
        db
          .prepare(
            `SELECT ${cols}
             FROM submissions s
             INNER JOIN beacons b ON b.round = s.round
             WHERE s.curve_id IN (${HIGH_DIFFICULTY_BEYOND_112_IN_LIST}) AND s.round = ?
             ORDER BY s.curve_id ASC, s.solve_ms ASC, s.verified_at_ms ASC
             LIMIT 250`
          )
          .bind(anchorRound),
      ]);
      return batchRes.flatMap((r) => (r?.results ?? []) as PublicSubmissionRow[]);
    }
    const batchRes = await db.batch([
      db.prepare(
        `SELECT ${cols}
         FROM curve_records cr
         INNER JOIN submissions s ON s.id = cr.fastest_submission_id
         INNER JOIN beacons b ON b.round = s.round
         WHERE cr.fastest_submission_id IS NOT NULL
           AND cr.curve_id IN (${FASTEST_ONLY_IN_LIST})`
      ),
      ...ISOLATED_STEPPING_CURVE_IDS.map((cid) =>
        db
          .prepare(
            `SELECT ${cols}
             FROM submissions s
             INNER JOIN beacons b ON b.round = s.round
             WHERE s.curve_id = ?
             ORDER BY s.solve_ms ASC, s.verified_at_ms ASC, s.id ASC
             LIMIT 100`
          )
          .bind(cid)
      ),
      db.prepare(
        `SELECT ${cols}
         FROM submissions s
         INNER JOIN beacons b ON b.round = s.round
         WHERE s.curve_id IN (${HIGH_DIFFICULTY_BEYOND_112_IN_LIST})
         ORDER BY s.curve_id ASC, s.solve_ms ASC, s.verified_at_ms ASC
         LIMIT 250`
      ),
    ]);
    return batchRes.flatMap((r) => (r?.results ?? []) as PublicSubmissionRow[]);
  });

  const filteredRows = ignoreStartDate
    ? rows
    : rows.filter((r) => isCurveId(r.curve_id) && isCurveActiveOnDate(r.curve_id, utcDate));

  filteredRows.sort((a, b) => {
    const diffA = DIFFICULTY_RANK_BY_ID.get(a.curve_id) ?? -1;
    const diffB = DIFFICULTY_RANK_BY_ID.get(b.curve_id) ?? -1;
    if (diffB !== diffA) return diffB - diffA;
    if (a.solve_ms !== b.solve_ms) return a.solve_ms - b.solve_ms;
    if (a.verified_at_ms !== b.verified_at_ms) return a.verified_at_ms - b.verified_at_ms;
    return a.id - b.id;
  });

  const perCurveRank = new Map<string, number>();
  return filteredRows.map((row) => {
    const nextRank = (perCurveRank.get(row.curve_id) ?? 0) + 1;
    perCurveRank.set(row.curve_id, nextRank);
    return mapPublicSubmissionRow(row, nextRank);
  });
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
  type RawBundleRow = {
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
    b_utc_date: string;
    b_beacon_time_sec: number;
    b_randomness_hex: string;
    b_signature_hex: string;
    b_verified_at_ms: number;
    dc_derivation_version?: string | null;
    dc_counter: number | null;
    dc_compressed_hex: string | null;
    dc_uncompressed_hex: string | null;
    dc_x_hex: string | null;
    dc_y_hex: string | null;
    dc_x25519_u_hex: string | null;
  };
  let row: RawBundleRow | null;
  try {
    row = await db
      .prepare(
        `SELECT
           s.id, s.curve_id, s.round, s.utc_date, s.handle, s.binding,
           s.signature_hex, s.public_key_hex, s.verified_at_ms,
           s.solve_ms, s.compute_ms, s.client_meta,
           b.utc_date AS b_utc_date, b.beacon_time_sec AS b_beacon_time_sec,
           b.randomness_hex AS b_randomness_hex, b.signature_hex AS b_signature_hex,
           b.verified_at_ms AS b_verified_at_ms,
           dc.derivation_version AS dc_derivation_version,
           dc.counter AS dc_counter, dc.compressed_hex AS dc_compressed_hex,
           dc.uncompressed_hex AS dc_uncompressed_hex, dc.x_hex AS dc_x_hex,
           dc.y_hex AS dc_y_hex, dc.x25519_u_hex AS dc_x25519_u_hex
         FROM submissions s
         INNER JOIN beacons b ON b.round = s.round
         LEFT JOIN daily_challenges dc ON dc.round = s.round AND dc.curve_id = s.curve_id
         WHERE s.id = ?`
      )
      .bind(id)
      .first<RawBundleRow>();
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (!msg.includes("no such column") || !msg.includes("binding")) {
      throw err;
    }
    row = await db
      .prepare(
        `SELECT
           s.id, s.curve_id, s.round, s.utc_date, s.handle,
           s.signature_hex, s.public_key_hex, s.verified_at_ms,
           s.solve_ms, s.compute_ms, s.client_meta,
           b.utc_date AS b_utc_date, b.beacon_time_sec AS b_beacon_time_sec,
           b.randomness_hex AS b_randomness_hex, b.signature_hex AS b_signature_hex,
           b.verified_at_ms AS b_verified_at_ms,
           dc.derivation_version AS dc_derivation_version,
           dc.counter AS dc_counter, dc.compressed_hex AS dc_compressed_hex,
           dc.uncompressed_hex AS dc_uncompressed_hex, dc.x_hex AS dc_x_hex,
           dc.y_hex AS dc_y_hex, dc.x25519_u_hex AS dc_x25519_u_hex
         FROM submissions s
         INNER JOIN beacons b ON b.round = s.round
         LEFT JOIN daily_challenges dc ON dc.round = s.round AND dc.curve_id = s.curve_id
         WHERE s.id = ?`
      )
      .bind(id)
      .first<RawBundleRow>();
  }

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
      derivationVersion: row.dc_derivation_version ?? H2C_DERIVATION_VERSION,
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
      binding: row.binding ?? null,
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

export interface FeedSubmissionItem {
  id: number;
  curveId: CurveId;
  round: number;
  utcDate: string;
  handle: string;
  verifiedAtMs: number;
  solveMs: number;
  computeMs: number | null;
  clientMeta: string | null;
  isFirstBlood: boolean;
  isAllTimeRecord: boolean;
  isFirstEver: boolean;
  isProductionBreach: boolean;
}

/**
 * Fetches recent high-signal verified proofs for `/feed.xml` (Atom 1.0):
 * all production canary breaches, all >=64-bit prime / >=128-bit pairing breaks,
 * all daily First Blood winners, and all all-time curve records.
 */
export async function getRecentFeedItems(
  db: DbClient,
  limit = 30,
  utcDate: string = todayUtcDate(),
  ignoreStartDate = false
): Promise<FeedSubmissionItem[]> {
  const safeLimit = Math.min(50, Math.max(1, Math.floor(limit)));
  const nonTrivialCurveIds = ALL_CURVES.filter((c) => c.bits >= 64).map((c) => c.id);
  const inPlaceholders = nonTrivialCurveIds.map(() => "?").join(", ");

  const res = await db
    .prepare(
      `SELECT
         s.id,
         s.curve_id,
         s.round,
         s.utc_date,
         s.handle,
         s.verified_at_ms,
         s.solve_ms,
         s.compute_ms,
         s.client_meta,
         CASE WHEN dw.winner_submission_id = s.id THEN 1 ELSE 0 END AS is_first_blood,
         CASE WHEN cr.fastest_submission_id = s.id THEN 1 ELSE 0 END AS is_all_time_record,
         CASE WHEN cr.first_ever_submission_id = s.id THEN 1 ELSE 0 END AS is_first_ever,
         CASE WHEN cb.submission_id IS NOT NULL THEN 1 ELSE 0 END AS is_canary_breach
       FROM submissions s
       LEFT JOIN daily_winners dw
         ON dw.curve_id = s.curve_id AND dw.round = s.round AND dw.winner_submission_id = s.id
       LEFT JOIN curve_records cr
         ON cr.curve_id = s.curve_id
         AND (cr.fastest_submission_id = s.id OR cr.first_ever_submission_id = s.id)
       LEFT JOIN canary_breaches cb
         ON cb.submission_id = s.id
       WHERE
         cb.submission_id IS NOT NULL
         OR dw.winner_submission_id IS NOT NULL
         OR cr.fastest_submission_id IS NOT NULL
         OR cr.first_ever_submission_id IS NOT NULL
         OR s.curve_id IN (${inPlaceholders})
       ORDER BY s.verified_at_ms DESC, s.id DESC
       LIMIT ?`
    )
    .bind(...nonTrivialCurveIds, safeLimit)
    .all<{
      id: number;
      curve_id: string;
      round: number;
      utc_date: string;
      handle: string;
      verified_at_ms: number;
      solve_ms: number;
      compute_ms: number | null;
      client_meta: string | null;
      is_first_blood: number;
      is_all_time_record: number;
      is_first_ever: number;
      is_canary_breach: number;
    }>();

  const items: FeedSubmissionItem[] = [];
  for (const row of res.results ?? []) {
    if (!isCurveId(row.curve_id)) continue;
    if (!ignoreStartDate && !isCurveActiveOnDate(row.curve_id, utcDate)) continue;
    items.push({
      id: row.id,
      curveId: row.curve_id,
      round: row.round,
      utcDate: row.utc_date,
      handle: row.handle,
      verifiedAtMs: row.verified_at_ms,
      solveMs: row.solve_ms,
      computeMs: row.compute_ms ?? null,
      clientMeta: row.client_meta ?? null,
      isFirstBlood: row.is_first_blood === 1,
      isAllTimeRecord: row.is_all_time_record === 1,
      isFirstEver: row.is_first_ever === 1,
      isProductionBreach: row.is_canary_breach === 1 || isBelowProductionLine(row.curve_id),
    });
  }
  return items;
}

export interface SolverCurveBest {
  curveId: CurveId;
  solveCount: number;
  fastestProofId: number;
  fastestSolveMs: number;
  fastestComputeMs: number | null;
  fastestUtcDate: string;
  lastUtcDate: string;
  holdsAllTimeRecord: boolean;
  isFirstEver: boolean;
}

export interface SolverHistoryData {
  handle: string;
  totalSolves: number;
  dailyWins: number;
  curvesBrokenCount: number;
  firstSeenUtcDate: string;
  lastSeenUtcDate: string;
  curveBests: SolverCurveBest[];
  entries: PublicLeaderboardEntry[];
  hasMore: boolean;
  breachedCanaries: BreachedCanaryAlert[];
  breachedSpecialKeys: BreachedSpecialKeyAlert[];
}

export interface SolverMetaSummary {
  handle: string;
  totalSolves: number;
  dailyWins: number;
  curvesBrokenCount: number;
  firstSeenUtcDate: string;
}

interface SolverStatsLookupRow {
  handle: string;
  daily_wins: number;
  total_solves: number;
  curves_broken_count: number;
  fastest_solve_ms: number;
  first_seen_utc_date: string;
}

/**
 * Resolves a route handle to one `solver_stats` row with at least one solve. An exact match
 * always wins. A case-folded match is accepted only when it identifies a single row, so
 * `/solver/GUNNAR` returns no profile when both `gunnar` and `Gunnar` exist. Zero-solve rows
 * are skipped so they can never block or shadow an active solver.
 */
async function resolveSolverStatsRow(
  db: DbClient,
  rawHandle: string
): Promise<SolverStatsLookupRow | null> {
  const exact = await db
    .prepare(
      `SELECT handle, daily_wins, total_solves, curves_broken_count, fastest_solve_ms, first_seen_utc_date
       FROM solver_stats
       WHERE handle = ? AND total_solves > 0`
    )
    .bind(rawHandle)
    .first<SolverStatsLookupRow>();
  if (exact) return exact;

  const folded = await db
    .prepare(
      `SELECT handle, daily_wins, total_solves, curves_broken_count, fastest_solve_ms, first_seen_utc_date
       FROM solver_stats
       WHERE LOWER(handle) = LOWER(?) AND total_solves > 0
       LIMIT 2`
    )
    .bind(rawHandle)
    .all<SolverStatsLookupRow>();
  const rows = folded.results ?? [];
  return rows.length === 1 ? rows[0] : null;
}

export async function getSolverMetaSummary(
  db: DbClient,
  rawHandle: string
): Promise<SolverMetaSummary | null> {
  const row = await resolveSolverStatsRow(db, rawHandle);
  if (!row || row.total_solves <= 0) return null;
  return {
    handle: row.handle,
    totalSolves: row.total_solves,
    dailyWins: row.daily_wins,
    curvesBrokenCount: row.curves_broken_count,
    firstSeenUtcDate: row.first_seen_utc_date,
  };
}

/**
 * Loads `/api/solver/:handle` using `solver_stats` + `idx_submissions_handle` (zero table scans).
 * Returns `null` when the handle has no verified breaks.
 */
export async function getSolverHistoryData(
  db: DbClient,
  rawHandle: string,
  opts?: {
    curveId?: CurveId;
    limit?: number;
    offset?: number;
    utcDate?: string;
    ignoreStartDate?: boolean;
  }
): Promise<SolverHistoryData | null> {
  const statsRow = await resolveSolverStatsRow(db, rawHandle);
  if (!statsRow || statsRow.total_solves <= 0) {
    return null;
  }

  const handle = statsRow.handle;
  const safeLimit = Math.min(200, Math.max(1, Math.floor(opts?.limit ?? 100)));
  const safeOffset = Math.min(10_000, Math.max(0, Math.floor(opts?.offset ?? 0)));
  const curveFilter = opts?.curveId;

  const buildHistoryStmt = (cols: string) =>
    curveFilter
      ? db
          .prepare(
            `SELECT ${cols}
             FROM submissions s
             INNER JOIN beacons b ON b.round = s.round
             WHERE s.handle = ? AND s.curve_id = ?
             ORDER BY s.verified_at_ms DESC, s.id DESC
             LIMIT ? OFFSET ?`
          )
          .bind(handle, curveFilter, safeLimit + 1, safeOffset)
      : db
          .prepare(
            `SELECT ${cols}
             FROM submissions s
             INNER JOIN beacons b ON b.round = s.round
             WHERE s.handle = ?
             ORDER BY s.verified_at_ms DESC, s.id DESC
             LIMIT ? OFFSET ?`
          )
          .bind(handle, safeLimit + 1, safeOffset);

  const [batchRes, breachedSpecialKeys] = await Promise.all([
    withSubmissionColsFallback((cols) =>
      db.batch([
        db
          .prepare(
            `SELECT curve_id, id AS fastest_proof_id, solve_ms AS fastest_solve_ms,
                    compute_ms AS fastest_compute_ms, utc_date AS fastest_utc_date,
                    solve_count, last_utc_date
             FROM (
               SELECT
                 curve_id, id, solve_ms, compute_ms, utc_date,
                 COUNT(*) OVER (PARTITION BY curve_id) AS solve_count,
                 MAX(utc_date) OVER (PARTITION BY curve_id) AS last_utc_date,
                 ROW_NUMBER() OVER (PARTITION BY curve_id ORDER BY solve_ms ASC, verified_at_ms ASC, id ASC) AS rn
               FROM submissions
               WHERE handle = ?
             )
             WHERE rn = 1`
          )
          .bind(handle),
        db.prepare(
          `SELECT cr.curve_id, fs.handle AS fastest_handle, fe.handle AS first_ever_handle
           FROM curve_records cr
           LEFT JOIN submissions fs ON fs.id = cr.fastest_submission_id
           LEFT JOIN submissions fe ON fe.id = cr.first_ever_submission_id`
        ),
        buildHistoryStmt(cols),
        db.prepare(CANARY_BREACHES_SQL),
      ])
    ),
    queryBreachedSpecialKeys(db),
  ]);

  const bestRows = (batchRes[0]?.results ?? []) as Array<{
    curve_id: string;
    fastest_proof_id: number;
    fastest_solve_ms: number;
    fastest_compute_ms: number | null;
    fastest_utc_date: string;
    solve_count: number;
    last_utc_date: string;
  }>;

  const recordRows = (batchRes[1]?.results ?? []) as Array<{
    curve_id: string;
    fastest_handle: string | null;
    first_ever_handle: string | null;
  }>;

  const historyRows = (batchRes[2]?.results ?? []) as PublicSubmissionRow[];
  const breachedCanaries = mapBreachRows((batchRes[3]?.results ?? []) as RawCanaryBreachRow[]);

  const recordMap = new Map(recordRows.map((r) => [r.curve_id, r]));

  const activeUtcDate = opts?.utcDate ?? todayUtcDate();
  const ignoreStartDate = Boolean(opts?.ignoreStartDate);
  const curveBests: SolverCurveBest[] = [];
  let lastSeenUtcDate = statsRow.first_seen_utc_date;
  for (const r of bestRows) {
    if (!isCurveId(r.curve_id)) continue;
    if (!ignoreStartDate && !isCurveActiveOnDate(r.curve_id, activeUtcDate)) continue;
    const rec = recordMap.get(r.curve_id);
    if (r.last_utc_date > lastSeenUtcDate) {
      lastSeenUtcDate = r.last_utc_date;
    }
    curveBests.push({
      curveId: r.curve_id,
      solveCount: r.solve_count,
      fastestProofId: r.fastest_proof_id,
      fastestSolveMs: r.fastest_solve_ms,
      fastestComputeMs: r.fastest_compute_ms ?? null,
      fastestUtcDate: r.fastest_utc_date,
      lastUtcDate: r.last_utc_date,
      holdsAllTimeRecord: rec?.fastest_handle === handle,
      isFirstEver: rec?.first_ever_handle === handle,
    });
  }

  // Order hardest -> easiest so the solver's peak achievements sit at the top
  curveBests.sort((a, b) => {
    const ma = getCurveMeta(a.curveId);
    const mb = getCurveMeta(b.curveId);
    if (ma.belowProductionLine !== mb.belowProductionLine) {
      return ma.belowProductionLine ? -1 : 1;
    }
    if (ma.effectiveSecurityBits !== mb.effectiveSecurityBits) {
      return mb.effectiveSecurityBits - ma.effectiveSecurityBits;
    }
    return mb.bits - ma.bits;
  });

  const hasMore = historyRows.length > safeLimit;
  const pageRows = hasMore ? historyRows.slice(0, safeLimit) : historyRows;
  const entries = pageRows
    .filter((r) => isCurveId(r.curve_id) && (ignoreStartDate || isCurveActiveOnDate(r.curve_id, activeUtcDate)))
    .map((r, i) => mapPublicSubmissionRow(r, safeOffset + i + 1));

  return {
    handle,
    totalSolves: statsRow.total_solves,
    dailyWins: statsRow.daily_wins,
    curvesBrokenCount: curveBests.length || statsRow.curves_broken_count,
    firstSeenUtcDate: statsRow.first_seen_utc_date,
    lastSeenUtcDate,
    curveBests,
    entries,
    hasMore,
    breachedCanaries,
    breachedSpecialKeys,
  };
}
