import {
  ALL_CURVES,
  DRAND_QUICKNET,
  getActiveCurves,
  H2C_DERIVATION_VERSION,
  isCurveActiveOnDate,
  isCurveId,
  type CurveId,
} from "../curves";
import { derivePublicKey, type DerivedPublicKey, type VerifiedBeacon } from "../crypto";
import { verifyDrandQuicknetBeacon } from "../drandVerify";
import type { BeaconRow, DailyChallengeRow, DbClient } from "./types";

export function challengeRowToDerivedPublicKey(row: DailyChallengeRow): DerivedPublicKey {
  return {
    curveId: row.curve_id as CurveId,
    round: row.round,
    derivationVersion: row.derivation_version ?? H2C_DERIVATION_VERSION,
    counter: row.counter,
    compressedHex: row.compressed_hex,
    uncompressedHex: row.uncompressed_hex,
    xHex: row.x_hex,
    yHex: row.y_hex,
    x25519UHex: row.x25519_u_hex,
  };
}

export function beaconRowToVerified(row: BeaconRow): VerifiedBeacon {
  return {
    round: row.round,
    utcDate: row.utc_date,
    beaconTimeSec: row.beacon_time_sec,
    randomnessHex: row.randomness_hex,
    signatureHex: row.signature_hex,
    blsVerified: true,
  };
}

/**
 * Fetches an uncached drand quicknet beacon from upstream endpoints with bounded timeouts
 * and full BLS12-381 verification INSIDE the failover loop (so bad primary JSON/signatures
 * cleanly fail over to secondary endpoints), then persists to D1.
 */
export async function fetchRemoteAndPersistBeacon(
  db: DbClient,
  round: number,
  utcDate: string,
  beaconTimeSec: number
): Promise<VerifiedBeacon> {
  const nowSec = Math.floor(Date.now() / 1000);
  if (beaconTimeSec > nowSec + 5) {
    throw new Error(`Daily round ${round} (${utcDate}) has not been emitted yet`);
  }

  let verifiedRaw: { randomnessHex: string; signatureHex: string } | null = null;
  let lastError = "";
  for (const base of DRAND_QUICKNET.endpoints) {
    try {
      const resp = await fetch(`${base}/public/${round}`, {
        headers: { accept: "application/json" },
        signal: AbortSignal.timeout(5000),
      });
      if (!resp.ok) {
        lastError = `${base}: HTTP ${resp.status}`;
        continue;
      }
      const raw = (await resp.json()) as {
        round?: unknown;
        randomness?: unknown;
        signature?: unknown;
      };
      if (
        raw.round !== round ||
        typeof raw.randomness !== "string" ||
        typeof raw.signature !== "string"
      ) {
        lastError = `${base}: malformed beacon payload for round ${round}`;
        continue;
      }
      if (!verifyDrandQuicknetBeacon(round, raw.randomness, raw.signature)) {
        lastError = `${base}: BLS12-381 verification failed for round ${round}`;
        continue;
      }
      verifiedRaw = {
        randomnessHex: raw.randomness.toLowerCase(),
        signatureHex: raw.signature.toLowerCase(),
      };
      break;
    } catch (e) {
      lastError = `${base}: ${e instanceof Error ? e.message : String(e)}`;
    }
  }

  if (!verifiedRaw) {
    throw new Error(`Unable to verify drand quicknet round ${round}: ${lastError}`);
  }

  const verifiedAtMs = Date.now();
  await db
    .prepare(
      `INSERT OR IGNORE INTO beacons (round, utc_date, beacon_time_sec, randomness_hex, signature_hex, verified_at_ms)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
    .bind(
      round,
      utcDate,
      beaconTimeSec,
      verifiedRaw.randomnessHex,
      verifiedRaw.signatureHex,
      verifiedAtMs
    )
    .run();

  return {
    round,
    utcDate,
    beaconTimeSec,
    randomnessHex: verifiedRaw.randomnessHex,
    signatureHex: verifiedRaw.signatureHex,
    blsVerified: true,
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
    return beaconRowToVerified(cached);
  }

  return fetchRemoteAndPersistBeacon(db, round, utcDate, beaconTimeSec);
}

/**
 * Single PK-join lookup for `POST /api/submissions`: retrieves both the verified beacon
 * and the persisted `daily_challenges` public key in 1 D1 RTT (eliminating hash-to-curve
 * key re-derivation on every submission).
 */
export async function fetchBeaconAndChallenge(
  db: DbClient,
  round: number,
  utcDate: string,
  beaconTimeSec: number,
  curveId: CurveId,
  derivePkFn: typeof derivePublicKey = derivePublicKey,
  usePersisted = true
): Promise<{ beacon: VerifiedBeacon; publicKey: DerivedPublicKey }> {
  const row = await db
    .prepare(
      `SELECT
         b.round, b.utc_date, b.beacon_time_sec, b.randomness_hex, b.signature_hex, b.verified_at_ms,
         dc.derivation_version AS dc_derivation_version,
         dc.counter AS dc_counter, dc.compressed_hex AS dc_compressed_hex,
         dc.uncompressed_hex AS dc_uncompressed_hex, dc.x_hex AS dc_x_hex,
         dc.y_hex AS dc_y_hex, dc.x25519_u_hex AS dc_x25519_u_hex,
         dc.derived_at_ms AS dc_derived_at_ms
       FROM beacons b
       LEFT JOIN daily_challenges dc ON dc.round = b.round AND dc.curve_id = ?
       WHERE b.round = ?`
    )
    .bind(curveId, round)
    .first<{
      round: number;
      utc_date: string;
      beacon_time_sec: number;
      randomness_hex: string;
      signature_hex: string;
      verified_at_ms: number;
      dc_derivation_version?: string | null;
      dc_counter: number | null;
      dc_compressed_hex: string | null;
      dc_uncompressed_hex: string | null;
      dc_x_hex: string | null;
      dc_y_hex: string | null;
      dc_x25519_u_hex: string | null;
      dc_derived_at_ms: number | null;
    }>();

  const beacon = row
    ? beaconRowToVerified(row)
    : await fetchRemoteAndPersistBeacon(db, round, utcDate, beaconTimeSec);

  const versionMatches =
    !row?.dc_derivation_version || row.dc_derivation_version === H2C_DERIVATION_VERSION;

  if (
    usePersisted &&
    row &&
    versionMatches &&
    row.dc_compressed_hex !== null &&
    row.dc_x_hex !== null &&
    row.dc_counter !== null
  ) {
    return {
      beacon,
      publicKey: {
        curveId,
        round,
        derivationVersion: row.dc_derivation_version ?? H2C_DERIVATION_VERSION,
        counter: row.dc_counter,
        compressedHex: row.dc_compressed_hex,
        uncompressedHex: row.dc_uncompressed_hex,
        xHex: row.dc_x_hex,
        yHex: row.dc_y_hex,
        x25519UHex: row.dc_x25519_u_hex,
      },
    };
  }

  const publicKey = derivePkFn(curveId, beacon.round, beacon.randomnessHex);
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
  return { beacon, publicKey };
}

export class UncachedBeaconLimitError extends Error {
  constructor(limit: number) {
    super(`Too many uncached historical drand rounds requested (max ${limit} per request)`);
    this.name = "UncachedBeaconLimitError";
  }
}

/**
 * Batch-fetches beacons for multiple daily anchors, optionally reusing pre-fetched rows
 * from a combined `db.batch()`, and capping uncached remote BLS12-381 fetches to prevent
 * unauthenticated CPU/D1 write DoS on historical pagination.
 */
export async function resolveBeaconsForAnchors(
  db: DbClient,
  anchors: ReadonlyArray<{ round: number; utcDate: string; beaconTimeSec: number }>,
  prefetchedRows?: readonly BeaconRow[],
  maxUncachedFetches?: number
): Promise<VerifiedBeacon[]> {
  if (anchors.length === 0) return [];

  let cachedRows: readonly BeaconRow[];
  if (prefetchedRows) {
    cachedRows = prefetchedRows;
  } else {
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
    cachedRows = cachedRes.results;
  }

  const cachedMap = new Map<number, VerifiedBeacon>();
  for (const row of cachedRows) {
    cachedMap.set(row.round, beaconRowToVerified(row));
  }

  const missingAnchors = anchors.filter((a) => !cachedMap.has(a.round));
  if (
    maxUncachedFetches !== undefined &&
    missingAnchors.length > maxUncachedFetches
  ) {
    throw new UncachedBeaconLimitError(maxUncachedFetches);
  }

  if (missingAnchors.length > 0) {
    const fetched = await Promise.all(
      missingAnchors.map((a) =>
        fetchRemoteAndPersistBeacon(db, a.round, a.utcDate, a.beaconTimeSec)
      )
    );
    for (const b of fetched) {
      cachedMap.set(b.round, b);
    }
  }

  return anchors.map((a) => cachedMap.get(a.round)!);
}

/**
 * Persists any missing `daily_challenges` keys for the provided beacons (accepting
 * pre-fetched `DailyChallengeRow[]` to avoid a second D1 roundtrip).
 */
export async function ensureDailyChallengesBatch(
  db: DbClient,
  beacons: readonly VerifiedBeacon[],
  derivePkFn: typeof derivePublicKey = derivePublicKey,
  usePersisted = true,
  prefetchedRows?: readonly DailyChallengeRow[],
  ignoreStartDate = false
): Promise<Map<number, Map<CurveId, DerivedPublicKey>>> {
  const byRound = new Map<number, Map<CurveId, DerivedPublicKey>>();
  const beaconDateByRound = new Map<number, string>();
  for (const b of beacons) {
    byRound.set(b.round, new Map<CurveId, DerivedPublicKey>());
    beaconDateByRound.set(b.round, b.utcDate);
  }
  if (beacons.length === 0) return byRound;

  if (!usePersisted) {
    for (const b of beacons) {
      const curveMap = byRound.get(b.round)!;
      const activeCurves = ignoreStartDate ? ALL_CURVES : getActiveCurves(b.utcDate);
      for (const meta of activeCurves) {
        curveMap.set(meta.id, derivePkFn(meta.id, b.round, b.randomnessHex));
      }
    }
    return byRound;
  }

  let existingRows: readonly DailyChallengeRow[];
  if (prefetchedRows) {
    existingRows = prefetchedRows;
  } else {
    const rounds = beacons.map((b) => b.round);
    const placeholders = rounds.map(() => "?").join(", ");
    const existingRes = await db
      .prepare(
        `SELECT round, curve_id, derivation_version, counter, compressed_hex, uncompressed_hex, x_hex, y_hex, x25519_u_hex, derived_at_ms
         FROM daily_challenges
         WHERE round IN (${placeholders})`
      )
      .bind(...rounds)
      .all<DailyChallengeRow>();
    existingRows = existingRes.results;
  }

  for (const row of existingRows) {
    const rowUtcDate = beaconDateByRound.get(row.round);
    if (
      isCurveId(row.curve_id) &&
      (ignoreStartDate || !rowUtcDate || isCurveActiveOnDate(row.curve_id, rowUtcDate)) &&
      (!row.derivation_version || row.derivation_version === H2C_DERIVATION_VERSION)
    ) {
      byRound.get(row.round)?.set(row.curve_id, challengeRowToDerivedPublicKey(row));
    }
  }

  const now = Date.now();
  const upsertStmt = db.prepare(
    `INSERT OR REPLACE INTO daily_challenges (
      round, curve_id, derivation_version, counter, compressed_hex, uncompressed_hex,
      x_hex, y_hex, x25519_u_hex, derived_at_ms
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  const batchStmts: D1PreparedStatement[] = [];

  for (const b of beacons) {
    const curveMap = byRound.get(b.round)!;
    const activeCurves = ignoreStartDate ? ALL_CURVES : getActiveCurves(b.utcDate);
    for (const meta of activeCurves) {
      if (!curveMap.has(meta.id)) {
        const pk = derivePkFn(meta.id, b.round, b.randomnessHex);
        curveMap.set(meta.id, pk);
        batchStmts.push(
          upsertStmt.bind(
            b.round,
            meta.id,
            pk.derivationVersion ?? H2C_DERIVATION_VERSION,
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

/**
 * Convenience wrapper delegating single-beacon materialization to `ensureDailyChallengesBatch`.
 */
export async function ensureDailyChallenges(
  db: DbClient,
  beacon: VerifiedBeacon,
  derivePkFn: typeof derivePublicKey = derivePublicKey,
  usePersisted = true,
  ignoreStartDate = false
): Promise<Map<CurveId, DerivedPublicKey>> {
  const map = await ensureDailyChallengesBatch(
    db,
    [beacon],
    derivePkFn,
    usePersisted,
    undefined,
    ignoreStartDate
  );
  return map.get(beacon.round) ?? new Map<CurveId, DerivedPublicKey>();
}
