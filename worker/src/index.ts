import { Hono, type Context } from "hono";
import { cors } from "hono/cors";
import { bytesToHex } from "@noble/hashes/utils";
import {
  ALL_CURVES,
  canonicalMessage,
  dailyAnchorForDate,
  DRAND_QUICKNET,
  getCurveMeta,
  isBelowProductionLine,
  isCurveId,
  roundToUtcDateAnchor,
  SMALL_AND_112_PARAMS,
  todayUtcDate,
  validateHandle,
} from "./curves";
import { derivePublicKey, verifyChallengeSignature, type VerifiedBeacon } from "./crypto";
import {
  ensureDailyChallenges,
  ensureDailyChallengesBatch,
  fetchAndVerifyDailyBeacon,
  fetchAndVerifyDailyBeaconsBatch,
} from "./db/beacons";
import {
  getCurveDetailData,
  getHallOfFameData,
  getHistoryStatsForRounds,
  getLeaderboardEntries,
  getOverviewData,
  getProofBundleRecord,
  queryBreachedCanaries,
} from "./db/reads";
import { recordVerifiedSubmission } from "./db/submissions";
import { deleteSubmissionAtomically, listAdminSubmissions } from "./db/admin";
import {
  extractSubmitterTelemetry,
  pruneAgedForensics,
  recordFailedAttempt,
} from "./db/telemetry";
import type { BreachedCanaryAlert } from "./db/types";
import {
  applyImmutableBeaconCache,
  applyMutableApiCache,
  applyProofBundleCache,
  purgeSubmissionCaches,
  safeWaitUntil,
} from "./cache";

export type { BreachedCanaryAlert } from "./db/types";
export { queryBreachedCanaries } from "./db/reads";

export type Env = Pick<Cloudflare.Env, "DB"> & Partial<Omit<Cloudflare.Env, "DB">>;

export interface AppOptions {
  /** Override ONLY in automated verification tests to inject known test keypairs. */
  derivePublicKeyFn?: typeof derivePublicKey;
}

const SERVICE_VERSION = "2.7.0";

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

async function hashClientKey(req: Request, prefix: string): Promise<string> {
  const rawIp =
    req.headers.get("cf-connecting-ip")?.trim() ||
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    "unknown";
  const hashBuf = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(`${prefix}:${rawIp}`)
  );
  return bytesToHex(new Uint8Array(hashBuf)).slice(0, 32);
}

/** Edge rate limiting using Cloudflare Workers Rate Limiting binding (0 D1 queries). */
async function checkEdgeRateLimit(
  limiter: RateLimit | undefined,
  req: Request,
  prefix: string
): Promise<boolean> {
  if (!limiter) return true;
  try {
    const key = await hashClientKey(req, prefix);
    const { success } = await limiter.limit({ key });
    return success;
  } catch {
    return true;
  }
}

async function authorizeAdmin(c: Context<{ Bindings: Env }>): Promise<Response | null> {
  c.header("Cache-Control", "no-store");
  const allowed = await checkEdgeRateLimit(c.env.ADMIN_RATE_LIMITER, c.req.raw, "ecdlp:admin");
  if (!allowed) {
    c.header("Retry-After", "60");
    return c.json({ error: "Admin rate limit exceeded. Try again in 60s." }, 429);
  }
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

export function createApp(options: AppOptions = {}) {
  const derivePkFn = options.derivePublicKeyFn ?? derivePublicKey;
  const usePersistedChallenges = !options.derivePublicKeyFn;
  const app = new Hono<{ Bindings: Env }>();

  app.use("/api/*", cors());

  app.get("/api/health", async (c) => {
    c.header("Cache-Control", "no-store");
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
      version: SERVICE_VERSION,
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
        c.header("Cache-Control", "no-store");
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
      if (c.req.query("date")) {
        applyImmutableBeaconCache(c, beacon.round);
      } else {
        applyMutableApiCache(c, {
          isTodayOrDateless: true,
          tags: [`beacon:${beacon.round}`],
        });
      }
      return c.json({
        beacon,
        chainHash: DRAND_QUICKNET.chainHash,
        groupPublicKeyHex: DRAND_QUICKNET.publicKeyHex,
        nextDropSec: anchor.midnightSec + 86400,
        serverNowMs: Date.now(),
      });
    } catch (err) {
      c.header("Cache-Control", "no-store");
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
      c.header("Cache-Control", "no-store");
      return c.json({ error: "Round is not a valid daily anchor round" }, 400);
    }
    try {
      const beacon = await fetchAndVerifyDailyBeacon(
        c.env.DB,
        round,
        anchor.utcDate,
        anchor.beaconTimeSec
      );
      applyImmutableBeaconCache(c, beacon.round);
      return c.json({ beacon, serverNowMs: Date.now() });
    } catch (err) {
      c.header("Cache-Control", "no-store");
      return c.json(
        { error: err instanceof Error ? err.message : "Failed to fetch beacon" },
        400
      );
    }
  });

  app.get("/api/overview", async (c) => {
    const rawDate = c.req.query("date");
    const today = todayUtcDate();
    const dateParam = rawDate || today;
    try {
      if (dateParam < DRAND_QUICKNET.minContestDate) {
        c.header("Cache-Control", "no-store");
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
      const { totalVerifiedBreaks, breachedCanaries, curves } = await getOverviewData(
        c.env.DB,
        beacon,
        derivePkFn,
        usePersistedChallenges
      );

      applyMutableApiCache(c, {
        isTodayOrDateless: !rawDate || dateParam >= today,
        tags: ["overview", "submissions", `round:${beacon.round}`],
      });

      return c.json({
        beacon,
        nextDropSec: anchor.midnightSec + 86400,
        serverNowMs: Date.now(),
        totalVerifiedBreaks,
        breachedCanaries,
        curves,
      });
    } catch (err) {
      c.header("Cache-Control", "no-store");
      return c.json(
        { error: err instanceof Error ? err.message : "Failed to load overview" },
        500
      );
    }
  });

  /** Dedicated per-curve detail endpoint: metadata, pubkey, daily + all-time leaderboards, latest 30-day trend */
  app.get("/api/curve/:id", async (c) => {
    const curveRaw = c.req.param("id");
    if (!isCurveId(curveRaw)) {
      c.header("Cache-Control", "no-store");
      return c.json({ error: `Unknown curve: '${curveRaw}'` }, 404);
    }
    const rawDate = c.req.query("date");
    const today = todayUtcDate();
    const dateParam = rawDate || today;
    try {
      if (dateParam < DRAND_QUICKNET.minContestDate) {
        c.header("Cache-Control", "no-store");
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

      const detail = await getCurveDetailData(
        c.env.DB,
        curveRaw,
        beacon,
        derivePkFn,
        usePersistedChallenges
      );

      applyMutableApiCache(c, {
        isTodayOrDateless: !rawDate || dateParam >= today,
        tags: ["submissions", `curve:${curveRaw}`, `round:${beacon.round}`],
      });

      return c.json({
        beacon,
        nextDropSec: anchor.midnightSec + 86400,
        serverNowMs: Date.now(),
        ...detail,
      });
    } catch (err) {
      c.header("Cache-Control", "no-store");
      return c.json(
        { error: err instanceof Error ? err.message : "Failed to load curve details" },
        500
      );
    }
  });

  /** Hall of Fame: fastest record holders per curve, inaugural First Bloods, and career winners */
  app.get("/api/hall-of-fame", async (c) => {
    try {
      const hof = await getHallOfFameData(c.env.DB);
      applyMutableApiCache(c, {
        isTodayOrDateless: true,
        tags: ["hof", "submissions"],
      });
      return c.json({
        serverNowMs: Date.now(),
        ...hof,
      });
    } catch (err) {
      c.header("Cache-Control", "no-store");
      return c.json(
        { error: err instanceof Error ? err.message : "Failed to load Hall of Fame" },
        500
      );
    }
  });

  /** Daily drand quicknet history + materialized h2c-derived public key challenges */
  app.get("/api/history", async (c) => {
    const today = todayUtcDate();
    const rawEnd = c.req.query("end");
    const endParam = rawEnd || today;
    const daysParamRaw = c.req.query("days");

    try {
      dailyAnchorForDate(endParam);
      const clampedEnd = endParam > today ? today : endParam;
      if (clampedEnd < DRAND_QUICKNET.minContestDate) {
        c.header("Cache-Control", "no-store");
        return c.json(
          { error: `drand quicknet history starts at ${DRAND_QUICKNET.minContestDate}` },
          400
        );
      }

      const shiftUtcDate = (isoDate: string, deltaDays: number): string => {
        const [y, m, d] = isoDate.split("-").map(Number);
        return new Date(Date.UTC(y, m - 1, d + deltaDays)).toISOString().slice(0, 10);
      };

      let requestedDays = 7;
      if (daysParamRaw !== undefined) {
        const parsed = Number(daysParamRaw);
        if (!Number.isFinite(parsed) || parsed < 1) {
          c.header("Cache-Control", "no-store");
          return c.json({ error: "Invalid days parameter" }, 400);
        }
        requestedDays = Math.min(10, Math.max(1, Math.floor(parsed)));
      } else if (clampedEnd >= DRAND_QUICKNET.announcementDate) {
        const endSec = dailyAnchorForDate(clampedEnd).midnightSec;
        const annSec = dailyAnchorForDate(DRAND_QUICKNET.announcementDate).midnightSec;
        const span = Math.floor((endSec - annSec) / 86400) + 1;
        requestedDays = Math.min(10, Math.max(1, span));
      }

      const dates: string[] = [];
      for (let i = 0; i < requestedDays; i++) {
        const dt = shiftUtcDate(clampedEnd, -i);
        if (dt < DRAND_QUICKNET.minContestDate) break;
        dates.push(dt);
      }

      const anchors = dates.map((dt) => dailyAnchorForDate(dt));
      const [beacons, breachedCanaries] = await Promise.all([
        fetchAndVerifyDailyBeaconsBatch(c.env.DB, anchors),
        queryBreachedCanaries(c.env.DB),
      ]);

      const rounds = beacons.map((b) => b.round);
      const [challengesByRound, statsMap] = await Promise.all([
        ensureDailyChallengesBatch(c.env.DB, beacons, derivePkFn, usePersistedChallenges),
        getHistoryStatsForRounds(c.env.DB, rounds),
      ]);

      const days = beacons.map((beacon) => {
        let totalBreaks = 0;
        const roundChallenges = challengesByRound.get(beacon.round);
        const challenges = ALL_CURVES.map((meta) => {
          const publicKey =
            roundChallenges?.get(meta.id) ??
            derivePkFn(meta.id, beacon.round, beacon.randomnessHex);
          const st = statsMap.get(`${beacon.round}:${meta.id}`);
          if (st) totalBreaks += st.solveCount;
          return {
            curveId: meta.id,
            displayName: meta.displayName,
            alias: meta.alias,
            tier: meta.tier,
            bits: meta.bits,
            publicKey,
            solveCount: st?.solveCount ?? 0,
            fastestSolveMs: st?.fastestSolveMs ?? null,
            firstBloodHandle: st?.firstBloodHandle ?? null,
          };
        });

        return {
          utcDate: beacon.utcDate,
          isAnnouncementDay: beacon.utcDate === DRAND_QUICKNET.announcementDate,
          isPreAnnouncement: beacon.utcDate < DRAND_QUICKNET.announcementDate,
          beacon,
          totalBreaks,
          challenges,
        };
      });

      const oldestDate = dates[dates.length - 1];
      const candidateNext = oldestDate ? shiftUtcDate(oldestDate, -1) : null;
      const hasMore = Boolean(
        candidateNext && candidateNext >= DRAND_QUICKNET.minContestDate
      );

      applyMutableApiCache(c, {
        isTodayOrDateless: !rawEnd || clampedEnd >= today,
        tags: ["submissions", ...rounds.map((r) => `round:${r}`)],
      });

      return c.json({
        announcementDate: DRAND_QUICKNET.announcementDate,
        minContestDate: DRAND_QUICKNET.minContestDate,
        todayDate: today,
        chainHash: DRAND_QUICKNET.chainHash,
        groupPublicKeyHex: DRAND_QUICKNET.publicKeyHex,
        serverNowMs: Date.now(),
        breachedCanaries,
        days,
        nextEndDate: hasMore ? candidateNext : null,
        hasMore,
      });
    } catch (err) {
      c.header("Cache-Control", "no-store");
      return c.json(
        { error: err instanceof Error ? err.message : "Failed to load drand history" },
        400
      );
    }
  });

  /** Downloadable self-contained Offline Verification Bundle for any confirmed proof */
  app.get("/api/proof/:id/bundle", async (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id) || id < 1) {
      c.header("Cache-Control", "no-store");
      return c.json({ error: "Invalid proof ID" }, 400);
    }

    const record = await getProofBundleRecord(c.env.DB, id, usePersistedChallenges);
    if (!record || !isCurveId(record.submission.curve_id)) {
      c.header("Cache-Control", "no-store");
      return c.json({ error: `Proof #${id} not found` }, 404);
    }

    const { submission: row, beacon, challenge } = record;
    const curveId = record.submission.curve_id;
    const curveMeta = getCurveMeta(curveId);
    const derivedPk =
      challenge ?? derivePkFn(curveId, row.round, beacon.randomness_hex);
    const message = canonicalMessage(curveId, row.round, row.handle);
    const customParams =
      curveId === "ecdlp-36" ||
      curveId === "ecdlp-52" ||
      curveId === "ecdlp-64" ||
      curveId === "secp112r1" ||
      curveId === "p160" ||
      curveId === "p192"
        ? SMALL_AND_112_PARAMS[curveId]
        : null;

    const verifiedIso = new Date(row.verified_at_ms).toISOString();
    const bundle = {
      schema: "ecdlp.live/offline-verification-bundle/v1",
      exportedAtUtc: verifiedIso,
      isProductionCanaryBreach: isBelowProductionLine(curveId),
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
        verifiedAtUtc: verifiedIso,
        solveMs: row.solve_ms,
        computeMsSelfReported: row.compute_ms ?? null,
        clientMeta: row.client_meta,
      },
      offlineVerifyCommands: {
        fetchDrandBeacon: `curl -sS https://api.drand.sh/${DRAND_QUICKNET.chainHash}/public/${beacon.round}`,
        installRustCli:
          "cargo install --git https://github.com/grittygrease/ecdlp.live.git --locked ecdlp-solver",
        verifyWithRustCli: `ecdlp-solver verify --curve ${curveId} --round ${row.round} --randomness ${beacon.randomness_hex} --handle ${row.handle} --signature ${row.signature_hex}`,
      },
    };

    applyProofBundleCache(c, row.id, row.verified_at_ms);
    c.header("Content-Type", "application/json; charset=utf-8");
    c.header(
      "Content-Disposition",
      `attachment; filename="ecdlp-proof-${row.id}-${curveId}-${row.handle}.json"`
    );
    return c.body(JSON.stringify(bundle, null, 2));
  });

  app.get("/api/leaderboard", async (c) => {
    const scope = c.req.query("scope") === "alltime" ? "alltime" : "daily";
    const curve = c.req.query("curve") || "all";
    const rawDate = c.req.query("date");
    const today = todayUtcDate();
    const dateParam = rawDate || today;

    if (curve !== "all" && !isCurveId(curve)) {
      c.header("Cache-Control", "no-store");
      return c.json({ error: `Unknown curve: ${curve}` }, 400);
    }

    try {
      const anchor = scope === "daily" ? dailyAnchorForDate(dateParam) : null;
      const entries = await getLeaderboardEntries(
        c.env.DB,
        scope,
        curve,
        anchor?.round ?? null
      );

      const tags = ["submissions"];
      if (curve !== "all") tags.push(`curve:${curve}`);
      if (anchor) tags.push(`round:${anchor.round}`);

      applyMutableApiCache(c, {
        isTodayOrDateless: scope === "alltime" || !rawDate || dateParam >= today,
        tags,
      });

      return c.json({ scope, curve, utcDate: dateParam, entries });
    } catch (err) {
      c.header("Cache-Control", "no-store");
      return c.json(
        { error: err instanceof Error ? err.message : "Failed to load leaderboard" },
        400
      );
    }
  });

  app.post("/api/submissions", async (c) => {
    c.header("Cache-Control", "no-store");

    // 1. Edge rate limiting (zero D1 writes!)
    const allowed = await checkEdgeRateLimit(
      c.env.SUBMIT_RATE_LIMITER,
      c.req.raw,
      "ecdlp:submit"
    );
    if (!allowed) {
      safeWaitUntil(c, recordFailedAttempt(c.env.DB, "unknown", "rate_limited"));
      c.header("Retry-After", "60");
      return c.json({ error: "Rate limit exceeded. Try again in 60s." }, 429);
    }

    // 2. Parse and validate request payload before touching D1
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
      safeWaitUntil(c, recordFailedAttempt(c.env.DB, "unknown", "bad_payload"));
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
      safeWaitUntil(c, recordFailedAttempt(c.env.DB, "unknown", "invalid_curve"));
      return c.json({ error: `Unsupported curve_id: '${curveRaw}'` }, 400);
    }
    if (!validateHandle(handle)) {
      safeWaitUntil(c, recordFailedAttempt(c.env.DB, curveRaw, "invalid_handle"));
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
      safeWaitUntil(c, recordFailedAttempt(c.env.DB, curveRaw, "invalid_round"));
      return c.json(
        { error: `Round ${round} is not a valid daily 00:00 UTC drand anchor round` },
        400
      );
    }
    if (anchor.beaconTimeSec * 1000 > Date.now()) {
      safeWaitUntil(c, recordFailedAttempt(c.env.DB, curveRaw, "future_round"));
      return c.json(
        { error: `Round ${round} (${anchor.utcDate}) has not been emitted yet` },
        400
      );
    }

    // 3. Fetch/verify daily beacon
    let beacon: VerifiedBeacon;
    try {
      beacon = await fetchAndVerifyDailyBeacon(
        c.env.DB,
        round,
        anchor.utcDate,
        anchor.beaconTimeSec
      );
    } catch (err) {
      safeWaitUntil(c, recordFailedAttempt(c.env.DB, curveRaw, "beacon_error"));
      return c.json(
        { error: err instanceof Error ? err.message : "Failed to verify drand beacon" },
        400
      );
    }

    // 4. Authoritative cryptographic signature verification
    const verified = await verifyChallengeSignature(
      curveRaw,
      round,
      beacon.randomnessHex,
      handle,
      sigRaw,
      derivePkFn
    );

    if (!verified.valid) {
      safeWaitUntil(c, recordFailedAttempt(c.env.DB, curveRaw, "invalid_signature"));
      return c.json(
        {
          error: verified.error ?? "Signature verification failed",
          expectedMessage: verified.message,
          expectedPublicKey: verified.publicKey.compressedHex,
        },
        422
      );
    }

    // 5. Single atomic transactional batch (submissions + isolated forensics + rollups + canary_breaches)
    const verifiedAtMs = Date.now();
    const solveMs = Math.max(0, verifiedAtMs - beacon.beaconTimeSec * 1000);
    const telemetry = extractSubmitterTelemetry(c.req.raw);

    const writeResult = await recordVerifiedSubmission(c.env.DB, {
      curveId: curveRaw,
      round,
      utcDate: anchor.utcDate,
      handle,
      signatureHex: verified.normalizedSignatureHex,
      publicKeyHex: verified.publicKey.compressedHex,
      verifiedAtMs,
      solveMs,
      computeMs,
      clientMeta,
      verifiedBy: verified.verifiedBy,
      telemetry,
    });

    if (writeResult.status === "duplicate_handle") {
      safeWaitUntil(c, recordFailedAttempt(c.env.DB, curveRaw, "duplicate_handle"));
      return c.json(
        {
          error: `Handle '${handle}' already has a verified break for ${curveRaw} on ${anchor.utcDate} (round ${round})`,
          existingId: writeResult.existingId,
          existingSolveMs: writeResult.existingSolveMs,
        },
        409
      );
    }

    if (writeResult.status === "duplicate_signature") {
      safeWaitUntil(c, recordFailedAttempt(c.env.DB, curveRaw, "duplicate_signature"));
      return c.json(
        {
          error: `Signature was already recorded for ${curveRaw} on ${anchor.utcDate} (round ${round})`,
          existingId: writeResult.existingId,
          existingSolveMs: writeResult.existingSolveMs,
        },
        409
      );
    }

    if (writeResult.isProductionBreach) {
      console.error(
        JSON.stringify({
          event: "CANARY_BREACH",
          curveId: curveRaw,
          submissionId: writeResult.id,
          handle,
          round,
          utcDate: anchor.utcDate,
          solveMs,
          verifiedAtMs,
        })
      );
    }

    // 6. Synchronously purge edge cache tags before returning 201
    await purgeSubmissionCaches(c, { curveId: curveRaw, round });

    return c.json(
      {
        ok: true,
        submission: {
          id: writeResult.id,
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
        dailyRank: writeResult.dailyRank,
        isFirstBlood: writeResult.isFirstBlood,
        isAllTimeRecord: writeResult.isAllTimeRecord,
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
    const limit = Math.min(
      500,
      Math.max(1, Number.isFinite(limitRaw) ? Math.floor(limitRaw) : 100)
    );
    const offset = Math.max(0, Number.isFinite(offsetRaw) ? Math.floor(offsetRaw) : 0);

    if (curve !== "all" && !isCurveId(curve)) {
      return c.json({ error: `Unknown curve filter: ${curve}` }, 400);
    }

    const result = await listAdminSubmissions(c.env.DB, { curve, q, limit, offset });
    return c.json(result);
  });

  app.delete("/api/admin/submissions/:id", async (c) => {
    const denied = await authorizeAdmin(c);
    if (denied) return denied;

    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id) || id < 1) {
      return c.json({ error: "Invalid submission ID" }, 400);
    }

    const actorHint =
      (c.req.header("cf-ray") ? `ray:${c.req.header("cf-ray")!.slice(0, 32)}` : null) ??
      "admin-api";
    const deleted = await deleteSubmissionAtomically(c.env.DB, id, actorHint);
    if (!deleted) {
      return c.json({ error: `Submission #${id} not found` }, 404);
    }

    await purgeSubmissionCaches(c, {
      curveId: deleted.curveId,
      round: deleted.round,
      submissionId: deleted.id,
    });

    return c.json({ ok: true, deletedId: id });
  });

  app.all("*", async (c) => {
    if (c.env.ASSETS) {
      return c.env.ASSETS.fetch(c.req.raw);
    }
    return c.text("Not Found", 404);
  });

  return app;
}

/**
 * Daily 00:00 UTC scheduled maintenance:
 * 1. Pre-fetches, BLS12-381 verifies, and materializes today's drand beacon + all 10 daily_challenges keys.
 * 2. Prunes submitter network forensics older than 90 days without touching public proof records.
 */
export async function runDailyScheduledMaintenance(
  env: Env,
  controller?: Pick<ScheduledController, "scheduledTime" | "cron">
): Promise<{ round: number; utcDate: string; materializedCurves: number; prunedForensics: number }> {
  const today = todayUtcDate();
  const anchor = dailyAnchorForDate(today);

  // drand quicknet emits every 3s, so midnight's round can land up to +2s after 00:00:00 UTC
  const waitMs = Math.max(0, anchor.beaconTimeSec * 1000 + 1000 - Date.now());
  if (waitMs > 0 && waitMs <= 5000) {
    await new Promise((resolve) => setTimeout(resolve, waitMs));
  }

  const beacon = await fetchAndVerifyDailyBeacon(
    env.DB,
    anchor.round,
    anchor.utcDate,
    anchor.beaconTimeSec
  );
  const challenges = await ensureDailyChallenges(env.DB, beacon, derivePublicKey, true);
  const prunedForensics = await pruneAgedForensics(env.DB, 90);

  console.log(
    JSON.stringify({
      event: "cron_daily_hygiene",
      cron: controller?.cron ?? "manual",
      utcDate: anchor.utcDate,
      round: beacon.round,
      materializedCurves: challenges.size,
      prunedForensics,
    })
  );

  return {
    round: beacon.round,
    utcDate: anchor.utcDate,
    materializedCurves: challenges.size,
    prunedForensics,
  };
}

const app = createApp();

export default {
  fetch: app.fetch,
  async scheduled(controller: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(runDailyScheduledMaintenance(env, controller));
  },
} satisfies ExportedHandler<Env>;
