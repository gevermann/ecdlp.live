import { Hono, type Context } from "hono";
import { cors } from "hono/cors";
import { bytesToHex } from "@noble/hashes/utils";
import {
  ALL_CURVES,
  canonicalMessage,
  CurveId,
  dailyAnchorForDate,
  DRAND_QUICKNET,
  getCurveMeta,
  isCurveId,
  roundToUtcDateAnchor,
  SMALL_AND_112_PARAMS,
  todayUtcDate,
  validateHandle,
} from "./curves";
import {
  derivePublicKey,
  verifyChallengeSignature,
  verifyDrandQuicknetBeacon,
  VerifiedBeacon,
} from "./crypto";

export interface Env {
  DB: D1Database;
  ASSETS?: Fetcher;
  ADMIN_TOKEN?: string;
}

interface BeaconRow {
  round: number;
  utc_date: string;
  beacon_time_sec: number;
  randomness_hex: string;
  signature_hex: string;
  verified_at_ms: number;
}

interface PublicSubmissionRow {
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
}

interface AdminSubmissionRow extends PublicSubmissionRow {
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

const CANARY_CURVE_IDS: readonly CurveId[] = ["secp256k1", "p256", "ed25519", "p384"];
const RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000; // 10 minutes
const RATE_LIMIT_MAX_HITS = 20;

const app = new Hono<{ Bindings: Env }>();

app.use("/api/*", cors());

/** Constant-time token comparison via SHA-256 + XOR accumulation (no length leak). */
async function timingSafeTokenEqual(provided: string, expected: string): Promise<boolean> {
  const enc = new TextEncoder();
  const [h1, h2] = await Promise.all([
    crypto.subtle.digest("SHA-256", enc.encode(provided)),
    crypto.subtle.digest("SHA-256", enc.encode(expected)),
  ]);
  const a = new Uint8Array(h1);
  const b = new Uint8Array(h2);
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

async function authorizeAdmin(c: Context<{ Bindings: Env }>): Promise<Response | null> {
  c.header("Cache-Control", "no-store");
  const expected = c.env.ADMIN_TOKEN?.trim();
  if (!expected) {
    return c.json(
      { error: "Admin console is not configured (ADMIN_TOKEN secret missing)" },
      503
    );
  }
  const authHeader = c.req.header("authorization") ?? "";
  let provided = "";
  if (authHeader.toLowerCase().startsWith("bearer ")) {
    provided = authHeader.slice(7).trim();
  } else {
    provided = (c.req.header("x-admin-token") ?? "").trim();
  }
  if (!provided || !(await timingSafeTokenEqual(provided, expected))) {
    return c.json({ error: "Unauthorized" }, 401);
  }
  return null;
}

/** Record ONLY numerical aggregate count of failed attempts (zero PII/details stored). */
async function recordFailedAttempt(
  db: D1Database,
  curveId: string,
  reason: string
): Promise<void> {
  const utcDate = todayUtcDate();
  const safeCurve = isCurveId(curveId) ? curveId : "unknown";
  const now = Date.now();
  try {
    await db
      .prepare(
        `INSERT INTO failed_attempt_stats (utc_date, curve_id, reason, attempt_count, updated_at_ms)
         VALUES (?, ?, ?, 1, ?)
         ON CONFLICT(utc_date, curve_id, reason)
         DO UPDATE SET attempt_count = attempt_count + 1, updated_at_ms = excluded.updated_at_ms`
      )
      .bind(utcDate, safeCurve, reason, now)
      .run();
  } catch {
    // Never break request flow if telemetry table hasn't migrated yet
  }
}

/** Standard per-IP fixed-window rate limiter using hashed bucket keys (no raw IP stored). */
async function checkSubmissionRateLimit(
  db: D1Database,
  req: Request
): Promise<{ allowed: boolean; retryAfterSec: number }> {
  const rawIp =
    req.headers.get("cf-connecting-ip")?.trim() ||
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    "unknown";
  const now = Date.now();
  const windowId = Math.floor(now / RATE_LIMIT_WINDOW_MS);
  const windowStartMs = windowId * RATE_LIMIT_WINDOW_MS;
  const retryAfterSec = Math.max(
    1,
    Math.ceil((windowStartMs + RATE_LIMIT_WINDOW_MS - now) / 1000)
  );

  const hashBuf = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(`ecdlp:rl:${rawIp}:${windowId}`)
  );
  const bucketKey = bytesToHex(new Uint8Array(hashBuf)).slice(0, 32);

  try {
    await db
      .prepare(
        `INSERT INTO rate_limits (bucket_key, hit_count, window_start_ms)
         VALUES (?, 1, ?)
         ON CONFLICT(bucket_key)
         DO UPDATE SET hit_count = hit_count + 1`
      )
      .bind(bucketKey, windowStartMs)
      .run();

    const row = await db
      .prepare("SELECT hit_count FROM rate_limits WHERE bucket_key = ?")
      .bind(bucketKey)
      .first<{ hit_count: number }>();

    // Opportunistically prune stale rate-limit windows
    if ((row?.hit_count ?? 0) === 1) {
      await db
        .prepare("DELETE FROM rate_limits WHERE window_start_ms < ?")
        .bind(windowStartMs - RATE_LIMIT_WINDOW_MS * 2)
        .run();
    }

    if ((row?.hit_count ?? 0) > RATE_LIMIT_MAX_HITS) {
      return { allowed: false, retryAfterSec };
    }
  } catch {
    // Allow through if rate_limits table is temporarily unavailable
  }
  return { allowed: true, retryAfterSec: 0 };
}

function extractSubmitterTelemetry(req: Request) {
  const cf = (req as Request & { cf?: IncomingRequestCfProperties }).cf;
  const cfCountry =
    typeof cf?.country === "string" ? cf.country : req.headers.get("cf-ipcountry");
  const cfRegion = typeof cf?.region === "string" ? cf.region : null;
  const cfCity = typeof cf?.city === "string" ? cf.city : null;
  const cfAsn = typeof cf?.asn === "number" ? cf.asn : null;
  const cfAsOrg = typeof cf?.asOrganization === "string" ? cf.asOrganization : null;
  const cfColo = typeof cf?.colo === "string" ? cf.colo : null;
  const tlsParts = [
    typeof cf?.tlsVersion === "string" ? cf.tlsVersion : null,
    typeof cf?.httpProtocol === "string" ? cf.httpProtocol : null,
  ].filter(Boolean);

  const ip =
    req.headers.get("cf-connecting-ip")?.trim() ||
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    null;
  const userAgent = (req.headers.get("user-agent") ?? "").trim().slice(0, 320) || null;
  const origin =
    (req.headers.get("origin") ?? req.headers.get("referer") ?? "").trim().slice(0, 240) ||
    null;
  const rayId = (req.headers.get("cf-ray") ?? "").trim().slice(0, 64) || null;

  return {
    ip,
    country: cfCountry ? cfCountry.slice(0, 8) : null,
    region: cfRegion ? cfRegion.slice(0, 80) : null,
    city: cfCity ? cfCity.slice(0, 80) : null,
    asn: cfAsn,
    asOrg: cfAsOrg ? cfAsOrg.slice(0, 120) : null,
    colo: cfColo ? cfColo.slice(0, 16) : null,
    tls: tlsParts.length > 0 ? tlsParts.join(" / ").slice(0, 48) : null,
    userAgent,
    origin,
    rayId,
  };
}

async function fetchAndVerifyDailyBeacon(
  db: D1Database,
  round: number,
  utcDate: string,
  beaconTimeSec: number
): Promise<VerifiedBeacon> {
  const cached = await db
    .prepare("SELECT * FROM beacons WHERE round = ?")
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
  await db
    .prepare(
      `INSERT OR IGNORE INTO beacons (round, utc_date, beacon_time_sec, randomness_hex, signature_hex, verified_at_ms)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
    .bind(
      round,
      utcDate,
      beaconTimeSec,
      raw.randomness.toLowerCase(),
      raw.signature.toLowerCase(),
      verifiedAtMs
    )
    .run();

  return {
    round,
    utcDate,
    beaconTimeSec,
    randomnessHex: raw.randomness.toLowerCase(),
    signatureHex: raw.signature.toLowerCase(),
    blsVerified: true,
  };
}

async function queryBreachedCanaries(db: D1Database): Promise<BreachedCanaryAlert[]> {
  const res = await db
    .prepare(
      `SELECT s.id, s.curve_id, s.handle, s.round, s.utc_date, s.solve_ms, s.verified_at_ms
       FROM submissions s
       INNER JOIN (
         SELECT curve_id, MIN(solve_ms) AS min_ms
         FROM submissions
         WHERE curve_id IN ('secp256k1', 'p256', 'ed25519', 'p384')
         GROUP BY curve_id
       ) m ON s.curve_id = m.curve_id AND s.solve_ms = m.min_ms
       ORDER BY s.verified_at_ms ASC`
    )
    .all<{
      id: number;
      curve_id: string;
      handle: string;
      round: number;
      utc_date: string;
      solve_ms: number;
      verified_at_ms: number;
    }>();

  const seen = new Set<string>();
  const alerts: BreachedCanaryAlert[] = [];
  for (const r of res.results) {
    if (seen.has(r.curve_id) || !isCurveId(r.curve_id)) continue;
    seen.add(r.curve_id);
    alerts.push({
      id: r.id,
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

const PUBLIC_SUBMISSION_COLS =
  "id, curve_id, round, utc_date, handle, signature_hex, public_key_hex, verified_at_ms, solve_ms, compute_ms, client_meta";

async function attachBeaconRandomness(
  db: D1Database,
  rows: PublicSubmissionRow[]
): Promise<Map<number, string>> {
  const rounds = [...new Set(rows.map((r) => r.round))];
  const beaconMap = new Map<number, string>();
  for (const r of rounds) {
    const b = await db
      .prepare("SELECT randomness_hex FROM beacons WHERE round = ?")
      .bind(r)
      .first<{ randomness_hex: string }>();
    if (b) beaconMap.set(r, b.randomness_hex);
  }
  return beaconMap;
}

function mapPublicEntries(
  rows: PublicSubmissionRow[],
  beaconMap: Map<number, string>
) {
  return rows.map((row, index) => ({
    rank: index + 1,
    id: row.id,
    curveId: row.curve_id as CurveId,
    round: row.round,
    utcDate: row.utc_date,
    handle: row.handle,
    signatureHex: row.signature_hex,
    publicKeyHex: row.public_key_hex,
    verifiedAtMs: row.verified_at_ms,
    solveMs: row.solve_ms,
    computeMs: row.compute_ms ?? null,
    clientMeta: row.client_meta,
    beaconRandomnessHex: beaconMap.get(row.round) ?? null,
  }));
}

app.get("/api/health", async (c) => {
  const today = todayUtcDate();
  const anchor = dailyAnchorForDate(today);
  let dbOk = false;
  try {
    await c.env.DB.prepare("SELECT 1").first();
    dbOk = true;
  } catch {
    dbOk = false;
  }
  return c.json({
    ok: dbOk,
    service: "ecdlp.live",
    version: "1.3.0",
    utcDate: today,
    dailyRound: anchor.round,
    beaconTimeSec: anchor.beaconTimeSec,
    serverNowMs: Date.now(),
  });
});

app.get("/api/beacon/daily", async (c) => {
  const dateParam = c.req.query("date") || todayUtcDate();
  try {
    if (dateParam < DRAND_QUICKNET.minContestDate) {
      return c.json(
        { error: `Contest dates start at ${DRAND_QUICKNET.minContestDate}` },
        400
      );
    }
    const anchor = dailyAnchorForDate(dateParam);
    const beacon = await fetchAndVerifyDailyBeacon(
      c.env.DB,
      anchor.round,
      anchor.utcDate,
      anchor.beaconTimeSec
    );
    return c.json({
      beacon,
      chainHash: DRAND_QUICKNET.chainHash,
      groupPublicKeyHex: DRAND_QUICKNET.publicKeyHex,
      nextDropSec: anchor.midnightSec + 86400,
      serverNowMs: Date.now(),
    });
  } catch (err) {
    return c.json(
      { error: err instanceof Error ? err.message : "Failed to fetch beacon" },
      400
    );
  }
});

app.get("/api/beacon/:round", async (c) => {
  const round = Number(c.req.param("round"));
  const anchor = roundToUtcDateAnchor(round);
  if (!anchor) {
    return c.json({ error: "Round is not a valid daily anchor round" }, 400);
  }
  try {
    const beacon = await fetchAndVerifyDailyBeacon(
      c.env.DB,
      round,
      anchor.utcDate,
      anchor.beaconTimeSec
    );
    return c.json({ beacon, serverNowMs: Date.now() });
  } catch (err) {
    return c.json(
      { error: err instanceof Error ? err.message : "Failed to fetch beacon" },
      400
    );
  }
});

app.get("/api/overview", async (c) => {
  const dateParam = c.req.query("date") || todayUtcDate();
  try {
    if (dateParam < DRAND_QUICKNET.minContestDate) {
      return c.json(
        { error: `Contest dates start at ${DRAND_QUICKNET.minContestDate}` },
        400
      );
    }
    const anchor = dailyAnchorForDate(dateParam);
    const beacon = await fetchAndVerifyDailyBeacon(
      c.env.DB,
      anchor.round,
      anchor.utcDate,
      anchor.beaconTimeSec
    );

    const [dailyRows, firstBloodRows, allTimeRows, totalCountRow, breachedCanaries] =
      await Promise.all([
        c.env.DB.prepare(
          `SELECT curve_id, COUNT(*) as solve_count, MIN(solve_ms) as fastest_ms
           FROM submissions
           WHERE round = ?
           GROUP BY curve_id`
        )
          .bind(anchor.round)
          .all<{ curve_id: string; solve_count: number; fastest_ms: number }>(),
        c.env.DB.prepare(
          `SELECT s.curve_id, s.handle, s.solve_ms, s.compute_ms, s.verified_at_ms
           FROM submissions s
           INNER JOIN (
             SELECT curve_id, MIN(solve_ms) AS min_ms
             FROM submissions
             WHERE round = ?
             GROUP BY curve_id
           ) m ON s.curve_id = m.curve_id AND s.solve_ms = m.min_ms
           WHERE s.round = ?
           ORDER BY s.verified_at_ms ASC`
        )
          .bind(anchor.round, anchor.round)
          .all<{
            curve_id: string;
            handle: string;
            solve_ms: number;
            compute_ms: number | null;
            verified_at_ms: number;
          }>(),
        c.env.DB.prepare(
          `SELECT s.id, s.curve_id, s.handle, s.solve_ms, s.compute_ms, s.round, s.utc_date, s.verified_at_ms
           FROM submissions s
           INNER JOIN (
             SELECT curve_id, MIN(solve_ms) AS min_ms
             FROM submissions
             GROUP BY curve_id
           ) m ON s.curve_id = m.curve_id AND s.solve_ms = m.min_ms
           ORDER BY s.verified_at_ms ASC`
        ).all<{
          id: number;
          curve_id: string;
          handle: string;
          solve_ms: number;
          compute_ms: number | null;
          round: number;
          utc_date: string;
          verified_at_ms: number;
        }>(),
        c.env.DB.prepare("SELECT COUNT(*) as total FROM submissions").first<{
          total: number;
        }>(),
        queryBreachedCanaries(c.env.DB),
      ]);

    const dailyMap = new Map<string, { solveCount: number; fastestMs: number }>();
    for (const r of dailyRows.results) {
      dailyMap.set(r.curve_id, { solveCount: r.solve_count, fastestMs: r.fastest_ms });
    }

    const fbMap = new Map<
      string,
      { handle: string; solveMs: number; computeMs: number | null; verifiedAtMs: number }
    >();
    for (const r of firstBloodRows.results) {
      if (!fbMap.has(r.curve_id)) {
        fbMap.set(r.curve_id, {
          handle: r.handle,
          solveMs: r.solve_ms,
          computeMs: r.compute_ms ?? null,
          verifiedAtMs: r.verified_at_ms,
        });
      }
    }

    const allTimeMap = new Map<
      string,
      {
        id: number;
        handle: string;
        solveMs: number;
        computeMs: number | null;
        round: number;
        utcDate: string;
      }
    >();
    for (const r of allTimeRows.results) {
      if (!allTimeMap.has(r.curve_id)) {
        allTimeMap.set(r.curve_id, {
          id: r.id,
          handle: r.handle,
          solveMs: r.solve_ms,
          computeMs: r.compute_ms ?? null,
          round: r.round,
          utcDate: r.utc_date,
        });
      }
    }

    const curves = ALL_CURVES.map((meta) => {
      const pubkey = derivePublicKey(meta.id, beacon.round, beacon.randomnessHex);
      const daily = dailyMap.get(meta.id);
      const firstBlood = fbMap.get(meta.id) || null;
      const allTime = allTimeMap.get(meta.id) || null;
      return {
        ...meta,
        publicKey: pubkey,
        dailySolveCount: daily?.solveCount ?? 0,
        dailyFastestMs: daily?.fastestMs ?? null,
        dailyFirstBlood: firstBlood,
        allTimeRecord: allTime,
      };
    });

    return c.json({
      beacon,
      nextDropSec: anchor.midnightSec + 86400,
      serverNowMs: Date.now(),
      totalVerifiedBreaks: totalCountRow?.total ?? 0,
      breachedCanaries,
      curves,
    });
  } catch (err) {
    return c.json(
      { error: err instanceof Error ? err.message : "Failed to load overview" },
      500
    );
  }
});

/** Dedicated per-curve detail endpoint: metadata, pubkey, daily + all-time leaderboards, historical chart series */
app.get("/api/curve/:id", async (c) => {
  const curveRaw = c.req.param("id");
  if (!isCurveId(curveRaw)) {
    return c.json({ error: `Unknown curve: '${curveRaw}'` }, 404);
  }
  const dateParam = c.req.query("date") || todayUtcDate();
  try {
    if (dateParam < DRAND_QUICKNET.minContestDate) {
      return c.json(
        { error: `Contest dates start at ${DRAND_QUICKNET.minContestDate}` },
        400
      );
    }
    const anchor = dailyAnchorForDate(dateParam);
    const beacon = await fetchAndVerifyDailyBeacon(
      c.env.DB,
      anchor.round,
      anchor.utcDate,
      anchor.beaconTimeSec
    );

    const meta = getCurveMeta(curveRaw);
    const publicKey = derivePublicKey(curveRaw, beacon.round, beacon.randomnessHex);

    const [dailyRes, allTimeRes, historyRes, totalCurveRow, breachedCanaries] =
      await Promise.all([
        c.env.DB.prepare(
          `SELECT ${PUBLIC_SUBMISSION_COLS} FROM submissions
           WHERE curve_id = ? AND round = ?
           ORDER BY solve_ms ASC, verified_at_ms ASC
           LIMIT 50`
        )
          .bind(curveRaw, anchor.round)
          .all<PublicSubmissionRow>(),
        c.env.DB.prepare(
          `SELECT ${PUBLIC_SUBMISSION_COLS} FROM submissions
           WHERE curve_id = ?
           ORDER BY solve_ms ASC, verified_at_ms ASC
           LIMIT 50`
        )
          .bind(curveRaw)
          .all<PublicSubmissionRow>(),
        c.env.DB.prepare(
          `SELECT
             s.utc_date,
             s.round,
             COUNT(*) AS solve_count,
             MIN(s.solve_ms) AS fastest_solve_ms,
             MIN(s.compute_ms) AS fastest_compute_ms,
             (
               SELECT s2.handle FROM submissions s2
               WHERE s2.curve_id = s.curve_id AND s2.round = s.round
               ORDER BY s2.solve_ms ASC, s2.verified_at_ms ASC
               LIMIT 1
             ) AS first_blood_handle
           FROM submissions s
           WHERE s.curve_id = ?
           GROUP BY s.utc_date, s.round
           ORDER BY s.utc_date ASC
           LIMIT 30`
        )
          .bind(curveRaw)
          .all<{
            utc_date: string;
            round: number;
            solve_count: number;
            fastest_solve_ms: number;
            fastest_compute_ms: number | null;
            first_blood_handle: string | null;
          }>(),
        c.env.DB.prepare("SELECT COUNT(*) as total FROM submissions WHERE curve_id = ?")
          .bind(curveRaw)
          .first<{ total: number }>(),
        queryBreachedCanaries(c.env.DB),
      ]);

    const combinedRows = [...dailyRes.results, ...allTimeRes.results];
    const beaconMap = await attachBeaconRandomness(c.env.DB, combinedRows);

    const dailyEntries = mapPublicEntries(dailyRes.results, beaconMap);
    const allTimeEntries = mapPublicEntries(allTimeRes.results, beaconMap);
    const firstDaily = dailyEntries[0] ?? null;
    const firstAllTime = allTimeEntries[0] ?? null;

    return c.json({
      beacon,
      nextDropSec: anchor.midnightSec + 86400,
      serverNowMs: Date.now(),
      breachedCanaries,
      curve: {
        ...meta,
        publicKey,
        dailySolveCount: dailyEntries.length,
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
        totalCurveSolves: totalCurveRow?.total ?? 0,
      },
      dailyEntries,
      allTimeEntries,
      history: historyRes.results.map((h) => ({
        utcDate: h.utc_date,
        round: h.round,
        solveCount: h.solve_count,
        fastestSolveMs: h.fastest_solve_ms,
        fastestComputeMs: h.fastest_compute_ms ?? null,
        firstBloodHandle: h.first_blood_handle,
      })),
    });
  } catch (err) {
    return c.json(
      { error: err instanceof Error ? err.message : "Failed to load curve details" },
      500
    );
  }
});

/** Downloadable self-contained Offline Verification Bundle for any confirmed proof */
app.get("/api/proof/:id/bundle", async (c) => {
  const id = Number(c.req.param("id"));
  if (!Number.isInteger(id) || id < 1) {
    return c.json({ error: "Invalid proof ID" }, 400);
  }

  const row = await c.env.DB.prepare(
    `SELECT ${PUBLIC_SUBMISSION_COLS} FROM submissions WHERE id = ?`
  )
    .bind(id)
    .first<PublicSubmissionRow>();

  if (!row || !isCurveId(row.curve_id)) {
    return c.json({ error: `Proof #${id} not found` }, 404);
  }

  const beacon = await c.env.DB.prepare("SELECT * FROM beacons WHERE round = ?")
    .bind(row.round)
    .first<BeaconRow>();

  if (!beacon) {
    return c.json({ error: `Beacon for round ${row.round} not found` }, 404);
  }

  const curveMeta = getCurveMeta(row.curve_id);
  const derivedPk = derivePublicKey(row.curve_id, row.round, beacon.randomness_hex);
  const message = canonicalMessage(row.curve_id, row.round, row.handle);
  const customParams =
    row.curve_id === "ecdlp-36" ||
    row.curve_id === "ecdlp-52" ||
    row.curve_id === "ecdlp-64" ||
    row.curve_id === "secp112r1" ||
    row.curve_id === "p192"
      ? SMALL_AND_112_PARAMS[row.curve_id]
      : null;

  const bundle = {
    schema: "ecdlp.live/offline-verification-bundle/v1",
    exportedAtUtc: new Date().toISOString(),
    isProductionCanaryBreach: CANARY_CURVE_IDS.includes(row.curve_id),
    drand: {
      network: "quicknet",
      scheme: "bls-unchained-g1-rfc9380",
      chainHash: DRAND_QUICKNET.chainHash,
      groupPublicKeyHex: DRAND_QUICKNET.publicKeyHex,
      round: beacon.round,
      utcDate: beacon.utc_date,
      beaconTimeSec: beacon.beacon_time_sec,
      randomnessHex: beacon.randomness_hex,
      signatureHex: beacon.signature_hex,
    },
    curve: {
      id: curveMeta.id,
      displayName: curveMeta.displayName,
      alias: curveMeta.alias,
      bits: curveMeta.bits,
      sigScheme: curveMeta.sigScheme,
      parametersHex: customParams
        ? {
            p: "0x" + customParams.p.toString(16),
            a: "0x" + customParams.a.toString(16),
            b: "0x" + customParams.b.toString(16),
            n: "0x" + customParams.n.toString(16),
            gx: "0x" + customParams.gx.toString(16),
            gy: "0x" + customParams.gy.toString(16),
          }
        : "standard-named-curve",
      derivedPublicKey: derivedPk,
    },
    proof: {
      id: row.id,
      handle: row.handle,
      canonicalMessage: message,
      signatureHex: row.signature_hex,
      verifiedAtMs: row.verified_at_ms,
      verifiedAtUtc: new Date(row.verified_at_ms).toISOString(),
      solveMs: row.solve_ms,
      computeMsSelfReported: row.compute_ms ?? null,
      clientMeta: row.client_meta,
    },
    offlineVerifyCommands: {
      fetchDrandBeacon: `curl -sS https://api.drand.sh/${DRAND_QUICKNET.chainHash}/public/${beacon.round}`,
      verifyWithRustCli: `cargo run --release -p ecdlp-solver -- verify --curve ${row.curve_id} --round ${row.round} --randomness ${beacon.randomness_hex} --handle ${row.handle} --signature ${row.signature_hex}`,
    },
  };

  c.header("Content-Type", "application/json; charset=utf-8");
  c.header(
    "Content-Disposition",
    `attachment; filename="ecdlp-proof-${row.id}-${row.curve_id}-${row.handle}.json"`
  );
  return c.body(JSON.stringify(bundle, null, 2));
});

app.get("/api/leaderboard", async (c) => {
  const scope = c.req.query("scope") === "alltime" ? "alltime" : "daily";
  const curve = c.req.query("curve") || "all";
  const dateParam = c.req.query("date") || todayUtcDate();

  if (curve !== "all" && !isCurveId(curve)) {
    return c.json({ error: `Unknown curve: ${curve}` }, 400);
  }

  try {
    let rows: PublicSubmissionRow[];
    if (scope === "daily") {
      const anchor = dailyAnchorForDate(dateParam);
      if (curve === "all") {
        const res = await c.env.DB.prepare(
          `SELECT ${PUBLIC_SUBMISSION_COLS} FROM submissions
           WHERE round = ?
           ORDER BY solve_ms ASC, verified_at_ms ASC
           LIMIT 50`
        )
          .bind(anchor.round)
          .all<PublicSubmissionRow>();
        rows = res.results;
      } else {
        const res = await c.env.DB.prepare(
          `SELECT ${PUBLIC_SUBMISSION_COLS} FROM submissions
           WHERE round = ? AND curve_id = ?
           ORDER BY solve_ms ASC, verified_at_ms ASC
           LIMIT 50`
        )
          .bind(anchor.round, curve)
          .all<PublicSubmissionRow>();
        rows = res.results;
      }
    } else {
      if (curve === "all") {
        const res = await c.env.DB.prepare(
          `SELECT ${PUBLIC_SUBMISSION_COLS} FROM submissions
           ORDER BY solve_ms ASC, verified_at_ms ASC
           LIMIT 50`
        ).all<PublicSubmissionRow>();
        rows = res.results;
      } else {
        const res = await c.env.DB.prepare(
          `SELECT ${PUBLIC_SUBMISSION_COLS} FROM submissions
           WHERE curve_id = ?
           ORDER BY solve_ms ASC, verified_at_ms ASC
           LIMIT 50`
        )
          .bind(curve)
          .all<PublicSubmissionRow>();
        rows = res.results;
      }
    }

    const beaconMap = await attachBeaconRandomness(c.env.DB, rows);
    const entries = mapPublicEntries(rows, beaconMap);

    return c.json({ scope, curve, utcDate: dateParam, entries });
  } catch (err) {
    return c.json(
      { error: err instanceof Error ? err.message : "Failed to load leaderboard" },
      400
    );
  }
});

app.post("/api/submissions", async (c) => {
  // Standard fixed-window rate limiting
  const rl = await checkSubmissionRateLimit(c.env.DB, c.req.raw);
  if (!rl.allowed) {
    await recordFailedAttempt(c.env.DB, "unknown", "rate_limited");
    c.header("Retry-After", String(rl.retryAfterSec));
    return c.json(
      { error: `Rate limit exceeded. Try again in ${rl.retryAfterSec}s.` },
      429
    );
  }

  let body: {
    curve_id?: string;
    curveId?: string;
    round?: number;
    handle?: string;
    signature_hex?: string;
    signatureHex?: string;
    client_meta?: string;
    clientMeta?: string;
    compute_ms?: number;
    computeMs?: number;
  };
  try {
    body = await c.req.json();
  } catch {
    await recordFailedAttempt(c.env.DB, "unknown", "bad_payload");
    return c.json({ error: "Invalid JSON payload" }, 400);
  }

  const curveRaw = body.curve_id ?? body.curveId ?? "";
  const handle = (body.handle ?? "").trim();
  const sigRaw = body.signature_hex ?? body.signatureHex ?? "";
  const round = Number(body.round);
  const clientMeta = (body.client_meta ?? body.clientMeta ?? "").slice(0, 140) || null;

  const rawCompute = body.compute_ms ?? body.computeMs;
  const computeMs =
    typeof rawCompute === "number" &&
    Number.isFinite(rawCompute) &&
    rawCompute >= 0 &&
    rawCompute <= 31_536_000_000
      ? Math.round(rawCompute)
      : null;

  if (!isCurveId(curveRaw)) {
    await recordFailedAttempt(c.env.DB, "unknown", "invalid_curve");
    return c.json({ error: `Unsupported curve_id: '${curveRaw}'` }, 400);
  }
  if (!validateHandle(handle)) {
    await recordFailedAttempt(c.env.DB, curveRaw, "invalid_handle");
    return c.json(
      {
        error:
          "Handle must match Twitter/X rules: 1–15 ASCII letters, digits, or underscores ([A-Za-z0-9_])",
      },
      400
    );
  }
  const anchor = roundToUtcDateAnchor(round);
  if (!anchor) {
    await recordFailedAttempt(c.env.DB, curveRaw, "invalid_round");
    return c.json(
      { error: `Round ${round} is not a valid daily 00:00 UTC drand anchor round` },
      400
    );
  }

  let beacon: VerifiedBeacon;
  try {
    beacon = await fetchAndVerifyDailyBeacon(
      c.env.DB,
      round,
      anchor.utcDate,
      anchor.beaconTimeSec
    );
  } catch (err) {
    await recordFailedAttempt(c.env.DB, curveRaw, "beacon_error");
    return c.json(
      { error: err instanceof Error ? err.message : "Failed to verify drand beacon" },
      400
    );
  }

  const verified = await verifyChallengeSignature(
    curveRaw,
    round,
    beacon.randomnessHex,
    handle,
    sigRaw
  );

  if (!verified.valid) {
    await recordFailedAttempt(c.env.DB, curveRaw, "invalid_signature");
    return c.json(
      {
        error: verified.error ?? "Signature verification failed",
        expectedMessage: verified.message,
        expectedPublicKey: verified.publicKey.compressedHex,
      },
      422
    );
  }

  const existing = await c.env.DB.prepare(
    "SELECT id, solve_ms FROM submissions WHERE curve_id = ? AND round = ? AND handle = ?"
  )
    .bind(curveRaw, round, handle)
    .first<{ id: number; solve_ms: number }>();

  if (existing) {
    await recordFailedAttempt(c.env.DB, curveRaw, "duplicate_handle");
    return c.json(
      {
        error: `Handle '${handle}' already has a verified break for ${curveRaw} on ${anchor.utcDate} (round ${round})`,
        existingId: existing.id,
        existingSolveMs: existing.solve_ms,
      },
      409
    );
  }

  const verifiedAtMs = Date.now();
  const solveMs = Math.max(0, verifiedAtMs - beacon.beaconTimeSec * 1000);
  const meta = extractSubmitterTelemetry(c.req.raw);

  const prevDailyBest = await c.env.DB.prepare(
    "SELECT MIN(solve_ms) as best FROM submissions WHERE curve_id = ? AND round = ?"
  )
    .bind(curveRaw, round)
    .first<{ best: number | null }>();

  const prevAllTimeBest = await c.env.DB.prepare(
    "SELECT MIN(solve_ms) as best FROM submissions WHERE curve_id = ?"
  )
    .bind(curveRaw)
    .first<{ best: number | null }>();

  const isFirstBlood = prevDailyBest?.best === null || prevDailyBest?.best === undefined;
  const isAllTimeRecord =
    prevAllTimeBest?.best === null ||
    prevAllTimeBest?.best === undefined ||
    solveMs < prevAllTimeBest.best;

  // Store full submitter account ONLY on verified success
  const insert = await c.env.DB.prepare(
    `INSERT INTO submissions (
      curve_id, round, utc_date, handle, signature_hex, public_key_hex,
      verified_at_ms, solve_ms, compute_ms, client_meta,
      verified_by, submitter_ip, submitter_country, submitter_region, submitter_city,
      submitter_asn, submitter_as_org, submitter_colo, submitter_tls,
      submitter_user_agent, submitter_origin, submitter_ray_id
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(
      curveRaw,
      round,
      anchor.utcDate,
      handle,
      verified.normalizedSignatureHex,
      verified.publicKey.compressedHex,
      verifiedAtMs,
      solveMs,
      computeMs,
      clientMeta,
      verified.verifiedBy,
      meta.ip,
      meta.country,
      meta.region,
      meta.city,
      meta.asn,
      meta.asOrg,
      meta.colo,
      meta.tls,
      meta.userAgent,
      meta.origin,
      meta.rayId
    )
    .run();

  const rankRow = await c.env.DB.prepare(
    `SELECT COUNT(*) + 1 as rank FROM submissions
     WHERE curve_id = ? AND round = ? AND (solve_ms < ? OR (solve_ms = ? AND verified_at_ms < ?))`
  )
    .bind(curveRaw, round, solveMs, solveMs, verifiedAtMs)
    .first<{ rank: number }>();

  return c.json(
    {
      ok: true,
      submission: {
        id: insert.meta.last_row_id,
        curveId: curveRaw,
        round,
        utcDate: anchor.utcDate,
        handle,
        signatureHex: verified.normalizedSignatureHex,
        publicKeyHex: verified.publicKey.compressedHex,
        verifiedAtMs,
        solveMs,
        computeMs,
        verifiedBy: verified.verifiedBy,
      },
      dailyRank: rankRow?.rank ?? 1,
      isFirstBlood,
      isAllTimeRecord,
    },
    201
  );
});

// ================= PROTECTED ADMIN API =================

app.get("/api/admin/submissions", async (c) => {
  const denied = await authorizeAdmin(c);
  if (denied) return denied;

  const curve = c.req.query("curve") || "all";
  const q = (c.req.query("q") || "").trim();
  const limitRaw = Number(c.req.query("limit") || 100);
  const offsetRaw = Number(c.req.query("offset") || 0);
  const limit = Math.min(500, Math.max(1, Number.isFinite(limitRaw) ? Math.floor(limitRaw) : 100));
  const offset = Math.max(0, Number.isFinite(offsetRaw) ? Math.floor(offsetRaw) : 0);

  if (curve !== "all" && !isCurveId(curve)) {
    return c.json({ error: `Unknown curve filter: ${curve}` }, 400);
  }

  const whereParts: string[] = [];
  const binds: (string | number)[] = [];

  if (curve !== "all") {
    whereParts.push("curve_id = ?");
    binds.push(curve);
  }
  if (q.length > 0) {
    const pat = `%${q}%`;
    whereParts.push(
      "(handle LIKE ? OR COALESCE(submitter_ip, '') LIKE ? OR COALESCE(submitter_country, '') LIKE ? OR COALESCE(submitter_city, '') LIKE ? OR COALESCE(submitter_as_org, '') LIKE ? OR COALESCE(submitter_ray_id, '') LIKE ? OR COALESCE(submitter_user_agent, '') LIKE ?)"
    );
    binds.push(pat, pat, pat, pat, pat, pat, pat);
  }

  const whereClause = whereParts.length > 0 ? `WHERE ${whereParts.join(" AND ")}` : "";

  const [rowsRes, summaryRow, failedRowsRes] = await Promise.all([
    c.env.DB.prepare(
      `SELECT * FROM submissions ${whereClause}
       ORDER BY verified_at_ms DESC, id DESC
       LIMIT ? OFFSET ?`
    )
      .bind(...binds, limit, offset)
      .all<AdminSubmissionRow>(),
    c.env.DB.prepare(
      `SELECT
        COUNT(*) AS total_submissions,
        COUNT(DISTINCT handle) AS unique_handles,
        COUNT(DISTINCT submitter_ip) AS unique_ips,
        COUNT(DISTINCT submitter_country) AS distinct_countries,
        COUNT(DISTINCT curve_id) AS curves_broken
       FROM submissions`
    ).first<{
      total_submissions: number;
      unique_handles: number;
      unique_ips: number;
      distinct_countries: number;
      curves_broken: number;
    }>(),
    c.env.DB.prepare(
      `SELECT reason, SUM(attempt_count) as total
       FROM failed_attempt_stats
       GROUP BY reason
       ORDER BY total DESC`
    )
      .all<{ reason: string; total: number }>()
      .catch(() => ({ results: [] as { reason: string; total: number }[] })),
  ]);

  const rows = rowsRes.results;
  const beaconMap = await attachBeaconRandomness(c.env.DB, rows);

  const failedByReason: Record<string, number> = {};
  let totalFailedAttempts = 0;
  for (const f of failedRowsRes.results) {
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
    beaconRandomnessHex: beaconMap.get(r.round) ?? null,
    submitter: {
      ip: r.submitter_ip,
      country: r.submitter_country,
      region: r.submitter_region,
      city: r.submitter_city,
      asn: r.submitter_asn,
      asOrg: r.submitter_as_org,
      colo: r.submitter_colo,
      tls: r.submitter_tls,
      userAgent: r.submitter_user_agent,
      origin: r.submitter_origin,
      rayId: r.submitter_ray_id,
    },
  }));

  return c.json({
    summary: {
      totalSubmissions: summaryRow?.total_submissions ?? 0,
      uniqueHandles: summaryRow?.unique_handles ?? 0,
      uniqueIps: summaryRow?.unique_ips ?? 0,
      distinctCountries: summaryRow?.distinct_countries ?? 0,
      curvesBroken: summaryRow?.curves_broken ?? 0,
      totalFailedAttempts,
      failedByReason,
    },
    limit,
    offset,
    submissions,
  });
});

app.delete("/api/admin/submissions/:id", async (c) => {
  const denied = await authorizeAdmin(c);
  if (denied) return denied;

  const id = Number(c.req.param("id"));
  if (!Number.isInteger(id) || id < 1) {
    return c.json({ error: "Invalid submission ID" }, 400);
  }

  const res = await c.env.DB.prepare("DELETE FROM submissions WHERE id = ?")
    .bind(id)
    .run();

  if ((res.meta.changes ?? 0) === 0) {
    return c.json({ error: `Submission #${id} not found` }, 404);
  }

  return c.json({ ok: true, deletedId: id });
});

app.all("*", async (c) => {
  if (c.env.ASSETS) {
    return c.env.ASSETS.fetch(c.req.raw);
  }
  return c.text("Not Found", 404);
});

export default app;
