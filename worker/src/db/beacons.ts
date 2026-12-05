import { ALL_CURVES, DRAND_QUICKNET, isCurveId, type CurveId } from "../curves";
import {
  derivePublicKey,
  verifyDrandQuicknetBeacon,
  type DerivedPublicKey,
  type VerifiedBeacon,
} from "../crypto";
import type { BeaconRow, DailyChallengeRow, DbClient } from "./types";

function challengeRowToDerivedPublicKey(row: DailyChallengeRow): DerivedPublicKey {
  return {
    curveId: row.curve_id as CurveId,
    round: row.round,
    counter: row.counter,
    compressedHex: row.compressed_hex,
    uncompressedHex: row.uncompressed_hex,
    xHex: row.x_hex,
    yHex: row.y_hex,
    x25519UHex: row.x25519_u_hex,
  };
}

/**
 * Fetch, BLS12-381-verify, and permanently cache a daily 00:00 UTC drand quicknet beacon.
 */
export async function fetchAndVerifyDailyBeacon(
  db: DbClient,
  round: number,
  utcDate: string,
  beaconTimeSec: number
): Promise<VerifiedBeacon> {
  const cached = await db
    .prepare(
      "SELECT round, utc_date, beacon_time_sec, randomness_hex, signature_hex, verified_at_ms FROM beacons WHERE round = ?"
    )
    .bind(round)
    .first<BeaconRow>();

  if (cached) {
    return {
      round: cached.round,
      utcDate: cached.utc_date,
      beaconTimeSec: cached.beacon_time_sec,
      randomnessHex: cached.randomness_hex,
      signatureHex: cached.signature_hex,
      blsVerified: true,
    };
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (beaconTimeSec > nowSec + 5) {
    throw new Error(`Daily round ${round} (${utcDate}) has not been emitted yet`);
  }

  let raw: { round: number; randomness: string; signature: string } | null = null;
  let lastError = "";
  for (const base of DRAND_QUICKNET.endpoints) {
    try {
      const resp = await fetch(`${base}/public/${round}`, {
        headers: { accept: "application/json" },
      });
      if (!resp.ok) {
        lastError = `${base}: HTTP ${resp.status}`;
        continue;
      }
      raw = (await resp.json()) as {
        round: number;
        randomness: string;
        signature: string;
      };
      break;
    } catch (e) {
      lastError = `${base}: ${e instanceof Error ? e.message : String(e)}`;
    }
  }

  if (!raw) {
    throw new Error(`Unable to fetch drand quicknet round ${round}: ${lastError}`);
  }
  if (raw.round !== round) {
    throw new Error(`drand returned unexpected round ${raw.round} (expected ${round})`);
  }

  const ok = verifyDrandQuicknetBeacon(raw.round, raw.randomness, raw.signature);
  if (!ok) {
    throw new Error(`BLS12-381 verification failed for drand round ${round}`);
  }

  const verifiedAtMs = Date.now();
  const randomnessHex = raw.randomness.toLowerCase();
  const signatureHex = raw.signature.toLowerCase();

  await db
    .prepare(
      `INSERT OR IGNORE INTO beacons (round, utc_date, beacon_time_sec, randomness_hex, signature_hex, verified_at_ms)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
    .bind(round, utcDate, beaconTimeSec, randomnessHex, signatureHex, verifiedAtMs)
    .run();

  return {
    round,
    utcDate,
    beaconTimeSec,
    randomnessHex,
    signatureHex,
    blsVerified: true,
  };
}

/**
 * Batch-fetches beacons for multiple daily anchors in 1 D1 query, falling back to
 * upstream drand fetch+BLS verification only for uncached rounds.
 */
export async function fetchAndVerifyDailyBeaconsBatch(
  db: DbClient,
  anchors: ReadonlyArray<{ round: number; utcDate: string; beaconTimeSec: number }>
): Promise<VerifiedBeacon[]> {
  if (anchors.length === 0) return [];
  const rounds = anchors.map((a) => a.round);
  const placeholders = rounds.map(() => "?").join(", ");
  const cachedRes = await db
    .prepare(
      `SELECT round, utc_date, beacon_time_sec, randomness_hex, signature_hex, verified_at_ms
       FROM beacons
       WHERE round IN (${placeholders})`
    )
    .bind(...rounds)
    .all<BeaconRow>();

  const cachedMap = new Map<number, VerifiedBeacon>();
  for (const row of cachedRes.results) {
    cachedMap.set(row.round, {
      round: row.round,
      utcDate: row.utc_date,
      beaconTimeSec: row.beacon_time_sec,
      randomnessHex: row.randomness_hex,
      signatureHex: row.signature_hex,
      blsVerified: true,
    });
  }

  return Promise.all(
    anchors.map((a) => {
      const hit = cachedMap.get(a.round);
      if (hit) return Promise.resolve(hit);
      return fetchAndVerifyDailyBeacon(db, a.round, a.utcDate, a.beaconTimeSec);
    })
  );
}

/**
 * Returns all 10 immutable NUMS public keys for a daily beacon, reading from
 * materialized `daily_challenges` rows and lazily persisting any missing curves in 1 batch.
 *
 * When `usePersisted` is false (e.g., automated tests injecting synthetic keypairs),
 * derives directly via `derivePkFn` without reading or mutating `daily_challenges`.
 */
export async function ensureDailyChallenges(
  db: DbClient,
  beacon: VerifiedBeacon,
  derivePkFn: typeof derivePublicKey = derivePublicKey,
  usePersisted = true
): Promise<Map<CurveId, DerivedPublicKey>> {
  const result = new Map<CurveId, DerivedPublicKey>();

  if (!usePersisted) {
    for (const meta of ALL_CURVES) {
      result.set(meta.id, derivePkFn(meta.id, beacon.round, beacon.randomnessHex));
    }
    return result;
  }

  const existingRes = await db
    .prepare(
      `SELECT round, curve_id, counter, compressed_hex, uncompressed_hex, x_hex, y_hex, x25519_u_hex, derived_at_ms
       FROM daily_challenges
       WHERE round = ?`
    )
    .bind(beacon.round)
    .all<DailyChallengeRow>();

  for (const row of existingRes.results) {
    if (isCurveId(row.curve_id)) {
      result.set(row.curve_id, challengeRowToDerivedPublicKey(row));
    }
  }

  const missing = ALL_CURVES.filter((meta) => !result.has(meta.id));
  if (missing.length === 0) {
    return result;
  }

  const now = Date.now();
  const insertStmt = db.prepare(
    `INSERT OR IGNORE INTO daily_challenges (
      round, curve_id, counter, compressed_hex, uncompressed_hex,
      x_hex, y_hex, x25519_u_hex, derived_at_ms
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );

  const batchStmts: D1PreparedStatement[] = [];
  for (const meta of missing) {
    const pk = derivePkFn(meta.id, beacon.round, beacon.randomnessHex);
    result.set(meta.id, pk);
    batchStmts.push(
      insertStmt.bind(
        beacon.round,
        meta.id,
        pk.counter,
        pk.compressedHex,
        pk.uncompressedHex ?? null,
        pk.xHex,
        pk.yHex ?? null,
        pk.x25519UHex ?? null,
        now
      )
    );
  }

  if (batchStmts.length > 0) {
    await db.batch(batchStmts);
  }
  return result;
}

/**
 * Returns the immutable NUMS public key for a single `(round, curveId)` pair,
 * reading from `daily_challenges` (PK lookup) and persisting on first miss.
 */
export async function ensureSingleDailyChallenge(
  db: DbClient,
  beacon: VerifiedBeacon,
  curveId: CurveId,
  derivePkFn: typeof derivePublicKey = derivePublicKey,
  usePersisted = true
): Promise<DerivedPublicKey> {
  if (!usePersisted) {
    return derivePkFn(curveId, beacon.round, beacon.randomnessHex);
  }

  const row = await db
    .prepare(
      `SELECT round, curve_id, counter, compressed_hex, uncompressed_hex, x_hex, y_hex, x25519_u_hex, derived_at_ms
       FROM daily_challenges
       WHERE round = ? AND curve_id = ?`
    )
    .bind(beacon.round, curveId)
    .first<DailyChallengeRow>();

  if (row) {
    return challengeRowToDerivedPublicKey(row);
  }

  const pk = derivePkFn(curveId, beacon.round, beacon.randomnessHex);
  await db
    .prepare(
      `INSERT OR IGNORE INTO daily_challenges (
        round, curve_id, counter, compressed_hex, uncompressed_hex,
        x_hex, y_hex, x25519_u_hex, derived_at_ms
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      beacon.round,
      curveId,
      pk.counter,
      pk.compressedHex,
      pk.uncompressedHex ?? null,
      pk.xHex,
      pk.yHex ?? null,
      pk.x25519UHex ?? null,
      Date.now()
    )
    .run();

  return pk;
}

/**
 * Batch-loads all `daily_challenges` rows for up to 10 historical beacons in 1 PK query,
 * deriving and persisting any missing `(round, curve_id)` keys in a single `db.batch()`.
 */
export async function ensureDailyChallengesBatch(
  db: DbClient,
  beacons: readonly VerifiedBeacon[],
  derivePkFn: typeof derivePublicKey = derivePublicKey,
  usePersisted = true
): Promise<Map<number, Map<CurveId, DerivedPublicKey>>> {
  const byRound = new Map<number, Map<CurveId, DerivedPublicKey>>();
  for (const b of beacons) {
    byRound.set(b.round, new Map<CurveId, DerivedPublicKey>());
  }

  if (beacons.length === 0) return byRound;

  if (!usePersisted) {
    for (const b of beacons) {
      const curveMap = byRound.get(b.round)!;
      for (const meta of ALL_CURVES) {
        curveMap.set(meta.id, derivePkFn(meta.id, b.round, b.randomnessHex));
      }
    }
    return byRound;
  }

  const rounds = beacons.map((b) => b.round);
  const placeholders = rounds.map(() => "?").join(", ");
  const existingRes = await db
    .prepare(
      `SELECT round, curve_id, counter, compressed_hex, uncompressed_hex, x_hex, y_hex, x25519_u_hex, derived_at_ms
       FROM daily_challenges
       WHERE round IN (${placeholders})`
    )
    .bind(...rounds)
    .all<DailyChallengeRow>();

  for (const row of existingRes.results) {
    if (isCurveId(row.curve_id)) {
      byRound.get(row.round)?.set(row.curve_id, challengeRowToDerivedPublicKey(row));
    }
  }

  const now = Date.now();
  const insertStmt = db.prepare(
    `INSERT OR IGNORE INTO daily_challenges (
      round, curve_id, counter, compressed_hex, uncompressed_hex,
      x_hex, y_hex, x25519_u_hex, derived_at_ms
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  const batchStmts: D1PreparedStatement[] = [];

  for (const b of beacons) {
    const curveMap = byRound.get(b.round)!;
    for (const meta of ALL_CURVES) {
      if (!curveMap.has(meta.id)) {
        const pk = derivePkFn(meta.id, b.round, b.randomnessHex);
        curveMap.set(meta.id, pk);
        batchStmts.push(
          insertStmt.bind(
            b.round,
            meta.id,
            pk.counter,
            pk.compressedHex,
            pk.uncompressedHex ?? null,
            pk.xHex,
            pk.yHex ?? null,
            pk.x25519UHex ?? null,
            now
          )
        );
      }
    }
  }

  if (batchStmts.length > 0) {
    await db.batch(batchStmts);
  }
  return byRound;
}
