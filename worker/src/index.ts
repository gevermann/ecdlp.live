import { Hono, type Context } from "hono";
import { cors } from "hono/cors";
import packageJson from "../../package.json";
import { bodyLimit } from "hono/body-limit";
import { bytesToHex } from "@noble/hashes/utils";
import {
  ALL_CURVES,
  canonicalMessage,
  dailyAnchorForDate,
  DRAND_QUICKNET,
  getActiveCurves,
  getCurveMeta,
  getPublicKeyEncodingSpec,
  getWeierstrassBigIntParams,
  H2C_DERIVATION_VERSION,
  isBelowProductionLine,
  isBlockedBinding,
  isBlockedClientMeta,
  isBlockedHandle,
  isCurveActiveOnDate,
  isCurveId,
  isValidHexInput,
  parseOptionalBinding,
  requiresOfflineValidation,
  RFC9380_SPECS,
  roundToUtcDateAnchor,
  sanitizeClientMeta,
  SMALL_AND_112_PARAMS,
  todayUtcDate,
  validateHandle,
  type CurveId,
} from "./curves";
import { buildLlmsFullTxt, buildLlmsTxt, buildSitemapXml } from "./crawlDocs";
import {
  FOURQ_COFACTOR,
  FOURQ_D,
  FOURQ_G,
  FOURQ_N,
  FOURQ_P,
} from "./fourq";
import { resolveRouteMetaTags, rewriteHtmlWithMeta } from "./ogMeta";
import { escapeXml } from "./xml";
import { resolveSolarThemeFromRequest } from "./solar";
import {
  sendPendingValidationEmail,
  sendSolutionNotificationEmail,
  sendSpecialKeyBreachEmail,
  shouldNotifyByEmail,
} from "./notify";
import {
  composeUpcomingChallengeDraft,
  countPostedXPostsLast30Days,
  dispatchXPost,
  ensureDailyDropPostedFirst,
  extractXConfig,
  getUnsolvedNonBrowserCurves,
  listRecentXPosts,
  maybePostDailyDropToX,
  maybePostSubmissionToX,
  maybePostUpcomingReminderToX,
  queueSpecialKeyBreachXDraft,
  resolveNextUtcDate,
  resolveXAuthStatus,
  retryXPostById,
  X_FREE_TIER_MONTHLY_LIMIT,
  X_MAX_WEIGHTED_CHARS,
  xWeightedLength,
  type UpcomingReminderLead,
} from "./social";
import {
  getSpecialKeySpec,
  isSpecialKeySlug,
  requiresSpecialOfflineValidation,
  specialCanonicalMessage,
  type SpecialKeySlug,
} from "./specialKeys";
import {
  derivePublicKey,
  parsePublicKeyHex,
  verifySignatureWithPublicKey,
  type DerivedPublicKey,
  type VerifiedBeacon,
} from "./crypto";
import {
  ensureDailyChallenges,
  fetchAndVerifyDailyBeacon,
  fetchBeaconAndChallenge,
  fetchVerifiedLiveQuicknetBeacon,
  UncachedBeaconLimitError,
} from "./db/beacons";
import {
  getCurveDetailData,
  getHallOfFameData,
  getHistoryPageData,
  getLeaderboardEntries,
  getOverviewData,
  getProofBundleRecord,
  getRecentFeedItems,
  getSolverHistoryData,
  queryBreachedCanaries,
} from "./db/reads";
import {
  getSpecialKeyDetail,
  getSpecialKeyPublicKey,
  getSpecialProofById,
  listSpecialKeyStatuses,
  recordSpecialSubmission,
} from "./db/special";
import { recordVerifiedSubmission } from "./db/submissions";
import {
  approvePendingCurveAtomically,
  approvePendingSpecialAtomically,
  computePendingSignatureFingerprint,
  getPendingStatusByToken,
  getPendingValidationById,
  listAdminPendingValidations,
  recordPendingCurveSubmission,
  recordPendingSpecialSubmission,
  rejectPendingValidation,
  type PendingKind,
  type PendingStatus,
} from "./db/pending";
import { deleteSubmissionAtomically, listAdminSubmissions } from "./db/admin";
import {
  formatDurationMs,
  formatExactDurationMs,
} from "./durationFormat";
import {
  extractSubmitterTelemetry,
  pruneAgedForensics,
  recordFailedAttempt,
} from "./db/telemetry";
import {
  appendPublicTlogLeaf,
  appendQuarantineTlogLeaf,
  getBundleTransparencyLogProof,
  getQuarantineOpeningForPending,
  getTlogBucketProof,
  getTlogLandmarkPayload,
  getTlogStatusSummary,
  ingestExternalRoughtimeAnchor,
  listTlogLandmarks,
  sealTransparencyLandmark,
  type BundleTransparencyLogProof,
} from "./db/tlog";
import {
  deriveMtlKeypairFromSeedHex,
  type MtlKeypair,
} from "./transparencyLog";
import {
  applyDatelessDailyBeaconCache,
  applyImmutableBeaconCache,
  applyMutableApiCache,
  applyProofBundleCache,
  applyProofOgImageCache,
  applySolverOgImageCache,
  applySpecialProofBundleCache,
  purgeSpecialSubmissionCaches,
  purgeSubmissionCaches,
  safeWaitUntil,
  secUntilNextUtcMidnight,
} from "./cache";
import {
  loadProofOgFontsFromAssets,
  PROOF_OG_TEMPLATE_VERSION,
  renderProofOgPng,
} from "./proofOgImage";
import {
  computeSolverOgFingerprint,
  renderSolverOgPng,
  SOLVER_OG_TEMPLATE_VERSION,
} from "./solverOgImage";

export type { BreachedCanaryAlert, BreachedSpecialKeyAlert } from "./db/types";
export { queryBreachedCanaries } from "./db/reads";
export { queryBreachedSpecialKeys } from "./db/special";

export type Env = Pick<Cloudflare.Env, "DB"> &
  Partial<
    Omit<
      Cloudflare.Env,
      | "DB"
      | "ENVIRONMENT"
      | "PUBLIC_ORIGIN"
      | "NOTIFY_EMAIL_ENABLED"
      | "NOTIFY_EMAIL_TO"
      | "X_POSTING_ENABLED"
      | "X_ACCOUNT_HANDLE"
    >
  > & {
    ENVIRONMENT?: string;
    PUBLIC_ORIGIN?: string;
    NOTIFY_EMAIL_ENABLED?: string;
    NOTIFY_EMAIL_TO?: string;
    ANON_HANDLE_SECRET?: string;
    X_POSTING_ENABLED?: string;
    X_ACCOUNT_HANDLE?: string;
    X_API_KEY?: string;
    X_API_SECRET?: string;
    X_ACCESS_TOKEN?: string;
    X_ACCESS_SECRET?: string;
    X_OAUTH2_CLIENT_ID?: string;
    X_OAUTH2_CLIENT_SECRET?: string;
    TLOG_MLDSA_SEED_HEX?: string;
    TLOG_ROUGHTIME_ENABLED?: string;
  };

export interface AppOptions {
  /** Override ONLY in automated verification tests to inject known test keypairs. */
  derivePublicKeyFn?: typeof derivePublicKey;
  /** Override ONLY in automated verification tests to inject known test keypairs for famous keys. */
  resolveSpecialPublicKeyFn?: (slug: SpecialKeySlug) => DerivedPublicKey;
  /** Override ONLY in automated verification tests to stub outbound X API calls. */
  xFetchFn?: typeof fetch;
  /** Override ONLY in automated verification tests to supply local OG TTF buffers without ASSETS. */
  loadProofOgFontsFn?: () => Promise<Uint8Array[]>;
  /** Override ONLY in automated verification tests to simulate UTC clocks & midnight rollovers. */
  nowFn?: () => number;
  /** Override ONLY in legacy historical-round crypto vector tests; NEVER enabled in production. */
  ignoreCurveStartDate?: boolean;
  /** Override ONLY in automated verification tests to supply a deterministic 32-byte ML-DSA-65 seed. */
  tlogSeedHex?: string;
  /** Override ONLY in automated verification tests to supply a verified drand quicknet beacon offline. */
  tlogFetchDrandLatestFn?: (
    db: D1Database,
    nowMs: number
  ) => Promise<{ round: number; randomnessHex: string; signatureHex: string } | null>;
}

const SERVICE_VERSION = packageJson.version;
const PUBLIC_CORS = cors();

const TRANSIENT_D1_ERROR_RE =
  /\b(?:D1_ERROR|network connection lost|storage reset|overloaded|internal error|temporarily unavailable|connection reset|sqlite_busy|database is locked)\b/i;

/**
 * Performs at most one fast bounded retry on transient Cloudflare D1 read blips
 * (never retrying validation errors or explicit rate-limit errors).
 */
export async function withD1ReadRetry<T>(
  routeLabel: string,
  fn: () => Promise<T>,
  retryDelayMs = 40
): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof UncachedBeaconLimitError) {
      throw err;
    }
    const msg = err instanceof Error ? err.message : String(err);
    if (!TRANSIENT_D1_ERROR_RE.test(msg)) {
      throw err;
    }
    console.warn(
      JSON.stringify({
        event: "d1_read_retry",
        route: routeLabel,
        error: msg,
      })
    );
    if (retryDelayMs > 0) {
      await new Promise<void>((resolve) => setTimeout(resolve, retryDelayMs));
    }
    return await fn();
  }
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

type ValidatedDateAnchorResult =
  | { ok: true; anchor: ReturnType<typeof dailyAnchorForDate> }
  | { ok: false; status: 400 | 425; retryAfterSec?: number; body: Record<string, unknown> };

function resolveValidatedDateAnchor(
  dateParam: string,
  nowMs: number = Date.now()
): ValidatedDateAnchorResult {
  if (!ISO_DATE_RE.test(dateParam)) {
    return {
      ok: false,
      status: 400,
      body: { error: "Invalid date format. Expected YYYY-MM-DD (UTC)." },
    };
  }
  let anchor: ReturnType<typeof dailyAnchorForDate>;
  try {
    anchor = dailyAnchorForDate(dateParam);
  } catch (err) {
    return {
      ok: false,
      status: 400,
      body: { error: err instanceof Error ? err.message : "Invalid UTC date" },
    };
  }
  if (anchor.utcDate !== dateParam) {
    return {
      ok: false,
      status: 400,
      body: { error: `Invalid calendar date: '${dateParam}'` },
    };
  }
  if (dateParam < DRAND_QUICKNET.minContestDate) {
    return {
      ok: false,
      status: 400,
      body: { error: `Contest dates start at ${DRAND_QUICKNET.minContestDate}` },
    };
  }
  const waitMs = anchor.beaconTimeSec * 1000 - nowMs;
  if (waitMs > 0) {
    const retryAfterSec = Math.max(1, Math.ceil(waitMs / 1000));
    return {
      ok: false,
      status: 425,
      retryAfterSec,
      body: {
        error: `Daily drand beacon for ${anchor.utcDate} (round ${anchor.round}) has not been emitted yet`,
        utcDate: anchor.utcDate,
        round: anchor.round,
        beaconTimeSec: anchor.beaconTimeSec,
        retryAfterSec,
      },
    };
  }
  return { ok: true, anchor };
}

function isStagingEnv(env: Env, url?: URL): boolean {
  return env.ENVIRONMENT === "staging" || url?.hostname === "staging.ecdlp.live";
}

function resolvePublicOrigin(env: Env, url?: URL): string {
  if (env.PUBLIC_ORIGIN?.trim()) return env.PUBLIC_ORIGIN.trim().replace(/\/+$/, "");
  if (isStagingEnv(env, url)) return "https://staging.ecdlp.live";
  return "https://ecdlp.live";
}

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

async function deriveAnonHandleForRequest(req: Request, secret?: string): Promise<string> {
  const rawIp =
    req.headers.get("cf-connecting-ip")?.trim() ||
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    "";
  if (!rawIp) {
    const rnd = new Uint8Array(4);
    crypto.getRandomValues(rnd);
    return `anon_${bytesToHex(rnd)}`;
  }
  const enc = new TextEncoder();
  const keyMaterial = await crypto.subtle.digest(
    "SHA-256",
    enc.encode(`ecdlp.live:anon-handle-key:v1:${secret?.trim() || "ecdlp-dev-anon-salt"}`)
  );
  const hmacKey = await crypto.subtle.importKey(
    "raw",
    keyMaterial,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const mac = await crypto.subtle.sign(
    "HMAC",
    hmacKey,
    enc.encode(`ecdlp.live:anon-handle:v1:${rawIp}`)
  );
  return `anon_${bytesToHex(new Uint8Array(mac)).slice(0, 8)}`;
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
  prefix: string,
  failClosed = false
): Promise<"ok" | "denied" | "error"> {
  if (!limiter) return "ok";
  try {
    const key = await hashClientKey(req, prefix);
    const { success } = await limiter.limit({ key });
    return success ? "ok" : "denied";
  } catch (err) {
    console.error(
      JSON.stringify({
        event: "rate_limiter_error",
        prefix,
        error: err instanceof Error ? err.message : String(err),
      })
    );
    return failClosed ? "error" : "ok";
  }
}

async function authorizeAdmin(c: Context<{ Bindings: Env }>): Promise<Response | null> {
  c.header("Cache-Control", "no-store");
  const rl = await checkEdgeRateLimit(c.env.ADMIN_RATE_LIMITER, c.req.raw, "ecdlp:admin", true);
  if (rl === "denied") {
    c.header("Retry-After", "60");
    return c.json({ error: "Admin rate limit exceeded. Try again in 60s." }, 429);
  }
  if (rl === "error") {
    return c.json({ error: "Admin rate limiter unavailable" }, 503);
  }

  const expected = c.env.ADMIN_TOKEN?.trim();
  const authHeader = c.req.header("authorization") ?? "";
  const provided = authHeader.toLowerCase().startsWith("bearer ")
    ? authHeader.slice(7).trim()
    : "";

  // Return uniform 401 without leaking whether ADMIN_TOKEN is configured
  if (!expected || !provided || !(await timingSafeTokenEqual(provided, expected))) {
    return c.json({ error: "Unauthorized" }, 401);
  }
  return null;
}

export function createApp(options: AppOptions = {}) {
  const derivePkFn = options.derivePublicKeyFn ?? derivePublicKey;
  const resolveSpecialPkFn = options.resolveSpecialPublicKeyFn ?? getSpecialKeyPublicKey;
  const xFetchFn = options.xFetchFn ?? fetch;
  const usePersistedChallenges = !options.derivePublicKeyFn;
  const getNowMs = () => (options.nowFn ? options.nowFn() : Date.now());
  const getToday = () => todayUtcDate(getNowMs());
  const ignoreStartDate = Boolean(options.ignoreCurveStartDate);
  const reqIncludesScheduled = (env: Env, reqUrl?: string) =>
    ignoreStartDate || isStagingEnv(env, reqUrl ? new URL(reqUrl) : undefined);
  const isCurveActive = (id: CurveId, utcDate: string, includeScheduled = ignoreStartDate) =>
    includeScheduled || isCurveActiveOnDate(id, utcDate);
  const resolveTlogKeypair = (env: Env): MtlKeypair | null => {
    const seed = options.tlogSeedHex?.trim() || env.TLOG_MLDSA_SEED_HEX?.trim();
    if (!seed || !/^[0-9a-fA-F]{64}$/.test(seed)) return null;
    try {
      return deriveMtlKeypairFromSeedHex(seed);
    } catch {
      return null;
    }
  };
  const fetchTlogDrandBeacon = (db: D1Database, nowMs: number) =>
    options.tlogFetchDrandLatestFn
      ? options.tlogFetchDrandLatestFn(db, nowMs)
      : fetchVerifiedLiveQuicknetBeacon(db, nowMs);
  const triggerTlogSealIfDue = async (
    env: Env,
    opts: { respectSchedule?: boolean; forceIfEmpty?: boolean; enableTcpRoughtime?: boolean } = {}
  ) => {
    const keypair = resolveTlogKeypair(env);
    if (!keypair) return null;
    const nowMs = getNowMs();
    const drandBeacon = await fetchTlogDrandBeacon(env.DB, nowMs);
    if (!drandBeacon) return null;
    return sealTransparencyLandmark(env.DB, {
      keypair,
      drandBeacon,
      nowMs,
      respectSchedule: opts.respectSchedule ?? true,
      forceIfEmpty: opts.forceIfEmpty ?? false,
      enableTcpRoughtime: opts.enableTcpRoughtime ?? env.TLOG_ROUGHTIME_ENABLED === "true",
    });
  };
  const app = new Hono<{ Bindings: Env }>();

  // Global staging anti-indexing header across all routes
  app.use("*", async (c, next) => {
    await next();
    if (isStagingEnv(c.env, new URL(c.req.url))) {
      c.header("X-Robots-Tag", "noindex, nofollow");
    }
  });

  // Global security headers on all /api/* responses
  app.use("/api/*", async (c, next) => {
    await next();
    c.header("X-Content-Type-Options", "nosniff");
    c.header("X-Frame-Options", "DENY");
    c.header("Referrer-Policy", "strict-origin-when-cross-origin");
    c.header("Strict-Transport-Security", "max-age=31536000; includeSubDomains; preload");
  });

  // Strict same-origin guard on /api/admin/* (NEVER exposed via wildcard CORS)
  app.use("/api/admin/*", async (c, next) => {
    const origin = c.req.header("origin");
    if (origin) {
      const reqOrigin = new URL(c.req.url).origin;
      if (origin !== reqOrigin) {
        c.header("Cache-Control", "no-store");
        return c.json({ error: "Cross-origin admin access forbidden" }, 403);
      }
    }
    await next();
  });

  // Public CORS only on non-admin API routes
  app.use("/api/*", async (c, next) => {
    if (c.req.path.startsWith("/api/admin/")) {
      await next();
      return;
    }
    return PUBLIC_CORS(c, next);
  });

  app.onError((err, c) => {
    console.error(
      JSON.stringify({
        event: "unhandled_worker_error",
        path: c.req.path,
        method: c.req.method,
        error: err instanceof Error ? err.message : String(err),
      })
    );
    c.header("Cache-Control", "no-store");
    return c.json({ error: "Internal server error" }, 500);
  });

  app.get("/api/health", async (c) => {
    c.header("Cache-Control", "no-store");
    const nowMs = getNowMs();
    const today = todayUtcDate(nowMs);
    const anchor = dailyAnchorForDate(today);
    const includeScheduled = reqIncludesScheduled(c.env, c.req.url);
    const activeCurves = getActiveCurves(today, includeScheduled);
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
      environment: c.env.ENVIRONMENT ?? "production",
      curveCount: activeCurves.length,
      utcDate: today,
      dailyRound: anchor.round,
      beaconTimeSec: anchor.beaconTimeSec,
      serverNowMs: nowMs,
    });
  });

  app.get("/api/anon-handle", async (c) => {
    c.header("Cache-Control", "no-store, private");
    c.header("Vary", "CF-Connecting-IP");
    const handle = await deriveAnonHandleForRequest(
      c.req.raw,
      c.env.ANON_HANDLE_SECRET?.trim() || c.env.ADMIN_TOKEN
    );
    return c.json({ handle });
  });

  /**
   * IP-based astronomical solar state for automatic nocturnal dark mode.
   * Coordinates from `request.cf` never leave the edge; only day/night and
   * next sunrise/sunset timestamp are returned.
   */
  app.get("/api/solar", (c) => {
    c.header("Cache-Control", "no-store, private");
    c.header("Vary", "CF-Connecting-IP");
    const nowMs = Date.now();
    const solar = resolveSolarThemeFromRequest(c.req.raw, nowMs);
    return c.json({
      theme: solar.theme,
      sunUp: solar.sunUp,
      nextTransitionMs: solar.nextTransitionMs,
      source: solar.source,
      serverNowMs: nowMs,
    });
  });

  app.get("/api/beacon/daily", async (c) => {
    const rawDate = c.req.query("date");
    const nowMs = getNowMs();
    const dateParam = rawDate || todayUtcDate(nowMs);
    const resolved = resolveValidatedDateAnchor(dateParam, nowMs);
    if (!resolved.ok) {
      c.header("Cache-Control", "no-store");
      if (resolved.retryAfterSec) c.header("Retry-After", String(resolved.retryAfterSec));
      return c.json(resolved.body, resolved.status);
    }
    const { anchor } = resolved;
    try {
      const beacon = await fetchAndVerifyDailyBeacon(
        c.env.DB,
        anchor.round,
        anchor.utcDate,
        anchor.beaconTimeSec
      );
      if (rawDate) {
        applyImmutableBeaconCache(c, beacon.round);
      } else {
        applyDatelessDailyBeaconCache(c, beacon.round, nowMs);
      }
      return c.json({
        beacon,
        chainHash: DRAND_QUICKNET.chainHash,
        groupPublicKeyHex: DRAND_QUICKNET.publicKeyHex,
        nextDropSec: anchor.midnightSec + 86400,
      });
    } catch (err) {
      c.header("Cache-Control", "no-store");
      return c.json(
        { error: err instanceof Error ? err.message : "Failed to fetch beacon" },
        502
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
    const waitMs = anchor.beaconTimeSec * 1000 - getNowMs();
    if (waitMs > 0) {
      const retryAfterSec = Math.max(1, Math.ceil(waitMs / 1000));
      c.header("Cache-Control", "no-store");
      c.header("Retry-After", String(retryAfterSec));
      return c.json(
        {
          error: `Round ${round} (${anchor.utcDate}) has not been emitted yet`,
          utcDate: anchor.utcDate,
          round,
          beaconTimeSec: anchor.beaconTimeSec,
          retryAfterSec,
        },
        425
      );
    }
    try {
      const beacon = await fetchAndVerifyDailyBeacon(
        c.env.DB,
        round,
        anchor.utcDate,
        anchor.beaconTimeSec
      );
      applyImmutableBeaconCache(c, beacon.round);
      return c.json({ beacon });
    } catch (err) {
      c.header("Cache-Control", "no-store");
      return c.json(
        { error: err instanceof Error ? err.message : "Failed to fetch beacon" },
        502
      );
    }
  });

  app.get("/api/overview", async (c) => {
    const rawDate = c.req.query("date");
    const nowMs = getNowMs();
    const today = todayUtcDate(nowMs);
    const dateParam = rawDate || today;
    const resolved = resolveValidatedDateAnchor(dateParam, nowMs);
    if (!resolved.ok) {
      c.header("Cache-Control", "no-store");
      if (resolved.retryAfterSec) c.header("Retry-After", String(resolved.retryAfterSec));
      return c.json(resolved.body, resolved.status);
    }
    const { anchor } = resolved;
    try {
      const {
        beacon,
        totalVerifiedBreaks,
        breachedCanaries,
        breachedSpecialKeys,
        pendingSpecialValidationCount,
        curves,
      } = await withD1ReadRetry("/api/overview", () =>
        getOverviewData(c.env.DB, anchor, reqIncludesScheduled(c.env, c.req.url))
      );

      applyMutableApiCache(c, {
        isTodayOrDateless: !rawDate || dateParam >= today,
        tags: ["overview", `round:${beacon.round}`, "canary"],
        nowMs,
      });

      return c.json({
        beacon,
        nextDropSec: anchor.midnightSec + 86400,
        serverNowMs: nowMs,
        totalVerifiedBreaks,
        breachedCanaries,
        breachedSpecialKeys,
        pendingSpecialValidationCount,
        curves,
      });
    } catch (err) {
      console.error(
        JSON.stringify({
          event: "api_route_error",
          route: "/api/overview",
          date: dateParam,
          error: err instanceof Error ? err.message : String(err),
        })
      );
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
    const nowMs = getNowMs();
    const today = todayUtcDate(nowMs);
    const includeScheduled = reqIncludesScheduled(c.env, c.req.url);
    if (!isCurveId(curveRaw) || !isCurveActive(curveRaw, today, includeScheduled)) {
      c.header("Cache-Control", "no-store");
      return c.json({ error: `Unknown curve: '${curveRaw}'` }, 404);
    }
    const rawDate = c.req.query("date");
    const dateParam = rawDate || today;
    const resolved = resolveValidatedDateAnchor(dateParam, nowMs);
    if (!resolved.ok) {
      c.header("Cache-Control", "no-store");
      if (resolved.retryAfterSec) c.header("Retry-After", String(resolved.retryAfterSec));
      return c.json(resolved.body, resolved.status);
    }
    const { anchor } = resolved;
    if (!isCurveActive(curveRaw, anchor.utcDate, includeScheduled)) {
      const meta = getCurveMeta(curveRaw);
      c.header("Cache-Control", "no-store");
      return c.json(
        { error: `${meta.displayName} challenges start on ${meta.startDate} UTC` },
        400
      );
    }
    try {
      const detail = await withD1ReadRetry(`/api/curve/${curveRaw}`, () =>
        getCurveDetailData(
          c.env.DB,
          curveRaw,
          anchor,
          derivePkFn,
          usePersistedChallenges
        )
      );

      applyMutableApiCache(c, {
        isTodayOrDateless: !rawDate || dateParam >= today,
        tags: [`curve:${curveRaw}`, "canary"],
        nowMs,
      });

      return c.json({
        nextDropSec: anchor.midnightSec + 86400,
        serverNowMs: nowMs,
        ...detail,
      });
    } catch (err) {
      console.error(
        JSON.stringify({
          event: "api_route_error",
          route: `/api/curve/${curveRaw}`,
          date: dateParam,
          error: err instanceof Error ? err.message : String(err),
        })
      );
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
      const nowMs = getNowMs();
      const today = todayUtcDate(nowMs);
      const hof = await withD1ReadRetry("/api/hall-of-fame", () =>
        getHallOfFameData(c.env.DB, today, reqIncludesScheduled(c.env, c.req.url))
      );
      applyMutableApiCache(c, {
        isTodayOrDateless: true,
        tags: ["hof", "canary"],
        nowMs,
      });
      return c.json({
        ...hof,
        utcDate: today,
        serverNowMs: nowMs,
      });
    } catch (err) {
      console.error(
        JSON.stringify({
          event: "api_route_error",
          route: "/api/hall-of-fame",
          error: err instanceof Error ? err.message : String(err),
        })
      );
      c.header("Cache-Control", "no-store");
      return c.json(
        { error: err instanceof Error ? err.message : "Failed to load Hall of Fame" },
        500
      );
    }
  });

  /** Daily drand quicknet history + slim materialized h2c-derived public keys */
  app.get("/api/history", async (c) => {
    const nowMs = getNowMs();
    const today = todayUtcDate(nowMs);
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
      const includeScheduled = reqIncludesScheduled(c.env, c.req.url);
      const { beacons, challengesByRound, statsMap, breachedCanaries, breachedSpecialKeys } =
        await withD1ReadRetry("/api/history", () =>
          getHistoryPageData(
            c.env.DB,
            anchors,
            derivePkFn,
            usePersistedChallenges,
            3,
            includeScheduled
          )
        );

      const rounds = beacons.map((b) => b.round);
      const days = beacons.map((beacon) => {
        let totalBreaks = 0;
        const roundChallenges = challengesByRound.get(beacon.round);
        const dayCurves = getActiveCurves(beacon.utcDate, includeScheduled);
        const challenges = dayCurves.map((meta) => {
          const pk =
            roundChallenges?.get(meta.id) ??
            derivePkFn(meta.id, beacon.round, beacon.randomnessHex);
          const st = statsMap.get(`${beacon.round}:${meta.id}`);
          if (st) totalBreaks += st.solveCount;
          return {
            curveId: meta.id,
            displayName: meta.displayName,
            track: meta.track,
            bits: meta.bits,
            publicKey: {
              counter: pk.counter,
              compressedHex: pk.compressedHex,
              x25519UHex: pk.x25519UHex,
            },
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
        tags: [...rounds.map((r) => `round:${r}`), "canary"],
        nowMs,
      });

      return c.json({
        announcementDate: DRAND_QUICKNET.announcementDate,
        minContestDate: DRAND_QUICKNET.minContestDate,
        todayDate: today,
        chainHash: DRAND_QUICKNET.chainHash,
        groupPublicKeyHex: DRAND_QUICKNET.publicKeyHex,
        breachedCanaries,
        breachedSpecialKeys,
        days,
        nextEndDate: hasMore ? candidateNext : null,
        hasMore,
      });
    } catch (err) {
      c.header("Cache-Control", "no-store");
      if (err instanceof UncachedBeaconLimitError) {
        c.header("Retry-After", "10");
        return c.json({ error: err.message }, 429);
      }
      console.error(
        JSON.stringify({
          event: "api_route_error",
          route: "/api/history",
          end: endParam,
          error: err instanceof Error ? err.message : String(err),
        })
      );
      return c.json(
        { error: err instanceof Error ? err.message : "Failed to load drand history" },
        400
      );
    }
  });

  /** Minimal per-handle verified break history */
  app.get("/api/solver/:handle", async (c) => {
    const rawHandle = (c.req.param("handle") ?? "").trim();
    if (!validateHandle(rawHandle)) {
      c.header("Cache-Control", "no-store");
      return c.json({ error: "Invalid handle" }, 400);
    }

    const nowMs = getNowMs();
    const today = todayUtcDate(nowMs);
    const rawCurve = c.req.query("curve")?.trim();
    let curveFilter: CurveId | undefined;
    const includeScheduled = reqIncludesScheduled(c.env, c.req.url);
    if (rawCurve && rawCurve !== "all") {
      if (!isCurveId(rawCurve) || !isCurveActive(rawCurve, today, includeScheduled)) {
        c.header("Cache-Control", "no-store");
        return c.json({ error: "Unsupported curve filter" }, 400);
      }
      curveFilter = rawCurve;
    }

    const rawLimit = c.req.query("limit");
    const rawOffset = c.req.query("offset");
    const limit = rawLimit !== undefined ? Number(rawLimit) : 100;
    const offset = rawOffset !== undefined ? Number(rawOffset) : 0;

    const data = await getSolverHistoryData(c.env.DB, rawHandle, {
      curveId: curveFilter,
      limit: Number.isFinite(limit) ? limit : 100,
      offset: Number.isFinite(offset) ? offset : 0,
      utcDate: today,
      ignoreStartDate: includeScheduled,
    });

    if (!data) {
      c.header("Cache-Control", "no-store");
      return c.json({ error: "No verified breaks found for this handle" }, 404);
    }

    applyMutableApiCache(c, {
      isTodayOrDateless: true,
      tags: [`solver:${data.handle.toLowerCase()}`, "canary"],
      nowMs,
    });

    return c.json(data);
  });

  /** Custom 1200x630 archival-editorial Open Graph / share PNG for any solver's history page */
  app.get("/api/solver/:handle/og.png", async (c) => {
    const rawHandle = (c.req.param("handle") ?? "").trim();
    if (!validateHandle(rawHandle)) {
      c.header("Cache-Control", "no-store");
      return c.text("Invalid solver handle", 400);
    }

    const nowMs = getNowMs();
    const today = todayUtcDate(nowMs);
    const includeScheduled = reqIncludesScheduled(c.env, c.req.url);
    const data = await getSolverHistoryData(c.env.DB, rawHandle, {
      limit: 1,
      offset: 0,
      utcDate: today,
      ignoreStartDate: includeScheduled,
    });
    if (!data) {
      c.header("Cache-Control", "no-store");
      return c.text("Solver not found", 404);
    }

    const reqUrl = new URL(c.req.url);
    const publicOrigin = resolvePublicOrigin(c.env, reqUrl);
    const cardInput = {
      handle: data.handle,
      totalSolves: data.totalSolves,
      dailyWins: data.dailyWins,
      curvesBrokenCount: data.curvesBrokenCount,
      firstSeenUtcDate: data.firstSeenUtcDate,
      lastSeenUtcDate: data.lastSeenUtcDate,
      curveBests: data.curveBests,
      publicOrigin,
      totalCurves: getActiveCurves(today, includeScheduled).length,
    };

    const fingerprint = computeSolverOgFingerprint(cardInput);
    const etag = applySolverOgImageCache(
      c,
      data.handle,
      fingerprint,
      `${SOLVER_OG_TEMPLATE_VERSION}-${SERVICE_VERSION}`,
      nowMs
    );

    const ifNoneMatch = c.req.header("if-none-match");
    if (ifNoneMatch && (ifNoneMatch.trim() === etag || ifNoneMatch.includes(etag))) {
      return c.body(null, 304);
    }

    let fontBuffers: Uint8Array[];
    try {
      if (options.loadProofOgFontsFn) {
        fontBuffers = await options.loadProofOgFontsFn();
      } else if (c.env.ASSETS) {
        fontBuffers = await loadProofOgFontsFromAssets(c.env.ASSETS, reqUrl.origin);
      } else {
        c.header("Cache-Control", "no-store");
        return c.text("OG font assets unavailable", 503);
      }
    } catch (err) {
      console.error(
        JSON.stringify({
          event: "solver_og_font_load_error",
          handle: data.handle,
          error: err instanceof Error ? err.message : String(err),
        })
      );
      c.header("Cache-Control", "no-store");
      return c.text("Failed to load preview fonts", 500);
    }

    let png: Uint8Array;
    try {
      png = await renderSolverOgPng(cardInput, fontBuffers);
    } catch (err) {
      console.error(
        JSON.stringify({
          event: "solver_og_render_error",
          handle: data.handle,
          error: err instanceof Error ? err.message : String(err),
        })
      );
      c.header("Cache-Control", "no-store");
      return c.text("Failed to render solver preview", 500);
    }

    const download = reqUrl.searchParams.get("download") === "1";
    const filename = `ecdlp-solver-${data.handle}.png`;
    c.header("Content-Type", "image/png");
    c.header(
      "Content-Disposition",
      `${download ? "attachment" : "inline"}; filename="${filename}"`
    );
    c.header("X-Content-Type-Options", "nosniff");
    if (isStagingEnv(c.env, reqUrl)) {
      c.header("X-Robots-Tag", "noindex, nofollow");
    }
    const bodyBuf = png.buffer.slice(
      png.byteOffset,
      png.byteOffset + png.byteLength
    ) as ArrayBuffer;
    return c.body(bodyBuf, 200);
  });

  /** Custom 1200x630 archival-editorial Open Graph / share PNG for any verified proof */
  app.get("/api/proof/:id/og.png", async (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id) || id < 1) {
      c.header("Cache-Control", "no-store");
      return c.text("Invalid proof ID", 400);
    }

    const record = await getProofBundleRecord(c.env.DB, id, usePersistedChallenges);
    const includeScheduled = reqIncludesScheduled(c.env, c.req.url);
    if (!record || !isCurveId(record.submission.curve_id) || !isCurveActive(record.submission.curve_id, getToday(), includeScheduled)) {
      c.header("Cache-Control", "no-store");
      return c.text("Proof not found", 404);
    }

    const { submission: row, beacon, challenge } = record;
    const curveId = record.submission.curve_id;
    const etag = applyProofOgImageCache(
      c,
      row.id,
      row.verified_at_ms,
      `${PROOF_OG_TEMPLATE_VERSION}-${SERVICE_VERSION}`
    );

    const ifNoneMatch = c.req.header("if-none-match");
    if (ifNoneMatch && (ifNoneMatch.trim() === etag || ifNoneMatch.includes(etag))) {
      return c.body(null, 304);
    }

    const reqUrl = new URL(c.req.url);
    const publicOrigin = resolvePublicOrigin(c.env, reqUrl);
    const derivedPk =
      challenge ?? derivePkFn(curveId, row.round, beacon.randomness_hex);

    let fontBuffers: Uint8Array[];
    try {
      if (options.loadProofOgFontsFn) {
        fontBuffers = await options.loadProofOgFontsFn();
      } else if (c.env.ASSETS) {
        fontBuffers = await loadProofOgFontsFromAssets(c.env.ASSETS, reqUrl.origin);
      } else {
        c.header("Cache-Control", "no-store");
        return c.text("OG font assets unavailable", 503);
      }
    } catch (err) {
      console.error(
        JSON.stringify({
          event: "proof_og_font_load_error",
          proofId: row.id,
          error: err instanceof Error ? err.message : String(err),
        })
      );
      c.header("Cache-Control", "no-store");
      return c.text("Failed to load preview fonts", 500);
    }

    let png: Uint8Array;
    try {
      png = await renderProofOgPng(
        {
          proofId: row.id,
          curveId,
          handle: row.handle,
          utcDate: row.utc_date,
          round: row.round,
          solveMs: row.solve_ms,
          computeMs: row.compute_ms,
          publicKeyHex: derivedPk.compressedHex || row.public_key_hex,
          signatureHex: row.signature_hex,
          publicOrigin,
        },
        fontBuffers
      );
    } catch (err) {
      console.error(
        JSON.stringify({
          event: "proof_og_render_error",
          proofId: row.id,
          error: err instanceof Error ? err.message : String(err),
        })
      );
      c.header("Cache-Control", "no-store");
      return c.text("Failed to render proof preview", 500);
    }

    const download = reqUrl.searchParams.get("download") === "1";
    const filename = `ecdlp-proof-${row.id}-${curveId}-${row.handle}.png`;
    c.header("Content-Type", "image/png");
    c.header(
      "Content-Disposition",
      `${download ? "attachment" : "inline"}; filename="${filename}"`
    );
    c.header("X-Content-Type-Options", "nosniff");
    if (isStagingEnv(c.env, reqUrl)) {
      c.header("X-Robots-Tag", "noindex, nofollow");
    }
    const bodyBuf = png.buffer.slice(
      png.byteOffset,
      png.byteOffset + png.byteLength
    ) as ArrayBuffer;
    return c.body(bodyBuf, 200);
  });

  function buildCurveVerificationBundle(params: {
    id: number;
    curveId: CurveId;
    round: number;
    handle: string;
    binding?: string | null;
    signatureHex: string;
    verifiedAtMs: number;
    solveMs: number;
    computeMs: number | null;
    clientMeta: string | null;
    beacon: {
      round: number;
      utcDate: string;
      beaconTimeSec: number;
      randomnessHex: string;
      signatureHex: string;
    };
    derivedPk: DerivedPublicKey;
    publicOrigin: string;
    validation?: {
      status: PendingStatus;
      pendingId: number;
      submittedAtUtc: string;
      signatureFingerprintSha256: string;
    };
    transparencyLog?: BundleTransparencyLogProof | null;
  }) {
    const curveMeta = getCurveMeta(params.curveId);
    const normalizedBinding = params.binding?.trim() ? params.binding.trim() : null;
    const message = canonicalMessage(params.curveId, params.round, params.handle, normalizedBinding);
    const customParams = getWeierstrassBigIntParams(params.curveId);
    const verifiedIso = new Date(params.verifiedAtMs).toISOString();
    const h2cSpec = RFC9380_SPECS[params.curveId];
    const pubkeyEncoding = getPublicKeyEncodingSpec(params.curveId);
    const bundleFile = params.validation
      ? `ecdlp-pending-curve-${params.validation.pendingId}-${params.curveId}-${params.handle}.json`
      : `ecdlp-proof-${params.id}-${params.curveId}-${params.handle}.json`;

    return {
      schema: "ecdlp.live/offline-verification-bundle/v1",
      canonicalUrl: params.validation
        ? `${params.publicOrigin}/curve/${params.curveId}?date=${params.beacon.utcDate}`
        : `${params.publicOrigin}/proof/${params.id}`,
      exportedAtUtc: verifiedIso,
      isProductionCanaryBreach: isBelowProductionLine(params.curveId),
      ...(params.validation ? { validation: params.validation } : {}),
      derivation: {
        version: params.derivedPk.derivationVersion ?? H2C_DERIVATION_VERSION,
        suiteId: h2cSpec.suiteId,
        dst: h2cSpec.dst,
        rfcSection: h2cSpec.rfcSection,
        hash: h2cSpec.hash,
        map: h2cSpec.map,
        L: h2cSpec.L,
        zSigned: h2cSpec.zSigned,
      },
      publicKeyEncoding: pubkeyEncoding,
      drand: {
        network: "quicknet",
        scheme: "bls-unchained-g1-rfc9380",
        chainHash: DRAND_QUICKNET.chainHash,
        groupPublicKeyHex: DRAND_QUICKNET.publicKeyHex,
        round: params.beacon.round,
        utcDate: params.beacon.utcDate,
        beaconTimeSec: params.beacon.beaconTimeSec,
        randomnessHex: params.beacon.randomnessHex,
        signatureHex: params.beacon.signatureHex,
      },
      curve: {
        id: curveMeta.id,
        displayName: curveMeta.displayName,
        alias: curveMeta.alias,
        bits: curveMeta.bits,
        sigScheme: curveMeta.sigScheme,
        parametersHex:
          curveMeta.id === "fourq"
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
              : "standard-named-curve",
        derivedPublicKey: params.derivedPk,
      },
      proof: {
        id: params.id,
        curveId: params.curveId,
        handle: params.handle,
        ...(normalizedBinding ? { binding: normalizedBinding } : {}),
        canonicalMessage: message,
        signatureHex: params.signatureHex,
        verifiedAtMs: params.verifiedAtMs,
        verifiedAtUtc: verifiedIso,
        solveMs: params.solveMs,
        computeMsSelfReported: params.computeMs ?? null,
        clientMeta: params.clientMeta,
      },
      ...(params.transparencyLog ? { transparencyLog: params.transparencyLog } : {}),
      offlineVerifyCommands: {
        fetchDrandBeacon: `curl -sS https://api.drand.sh/${DRAND_QUICKNET.chainHash}/public/${params.beacon.round}`,
        downloadPrebuiltBinaries: `https://github.com/grittygrease/ecdlp.live/releases/tag/v${SERVICE_VERSION}`,
        installRustCli: `cargo install --git https://github.com/grittygrease/ecdlp.live.git --tag v${SERVICE_VERSION} --locked ecdlp-solver`,
        verifyBundleWithRustCli: `ecdlp-solver verify --bundle ${bundleFile}`,
        verifyWithRustCli: `ecdlp-solver verify --curve ${params.curveId} --round ${params.round} --randomness ${params.beacon.randomnessHex} --beacon-signature ${params.beacon.signatureHex} --handle ${params.handle}${normalizedBinding ? ` --binding ${normalizedBinding}` : ""} --signature ${params.signatureHex}`,
      },
    };
  }

  function buildSpecialVerificationBundle(params: {
    id: number;
    slug: SpecialKeySlug;
    handle: string;
    binding?: string | null;
    signatureHex: string;
    publicKeyHex: string;
    verifiedAtMs: number;
    clientMeta: string | null;
    verifiedBy: string | null;
    publicOrigin: string;
    validation?: {
      status: PendingStatus;
      pendingId: number;
      submittedAtUtc: string;
      signatureFingerprintSha256: string;
    };
    transparencyLog?: BundleTransparencyLogProof | null;
  }) {
    const spec = getSpecialKeySpec(params.slug);
    const curveMeta = getCurveMeta(spec.curveId);
    const publicKey = resolveSpecialPkFn(spec.slug);
    const normalizedBinding = params.binding?.trim() ? params.binding.trim() : null;
    const message = specialCanonicalMessage(spec.slug, params.handle, normalizedBinding);
    const customParams = getWeierstrassBigIntParams(spec.curveId);
    const pubkeyEncoding = getPublicKeyEncodingSpec(spec.curveId);
    const verifiedIso = new Date(params.verifiedAtMs).toISOString();

    return {
      schema: "ecdlp.live/special-verification-bundle/v1",
      canonicalUrl: `${params.publicOrigin}/vault/${spec.slug}`,
      exportedAtUtc: verifiedIso,
      isSpecialKeyBreach: true,
      isProductionCanaryBreach: true,
      ...(params.validation ? { validation: params.validation } : {}),
      publicKeyEncoding: pubkeyEncoding,
      specialKey: {
        slug: spec.slug,
        name: spec.name,
        year: spec.year,
        keyNature: spec.keyNature,
        shortContext: spec.shortContext,
        provenanceSummary: spec.provenanceSummary,
        breachInterpretation: spec.breachInterpretation,
        sourceLabel: spec.sourceLabel,
        sourceUrl: spec.sourceUrl,
        verifyCommand: spec.verifyCommand,
        nativeEncodingLabel: spec.nativeEncodingLabel ?? null,
        nativeEncodingValue: spec.nativeEncodingValue ?? null,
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
              ...(customParams.h > 1n ? { h: "0x" + customParams.h.toString(16) } : {}),
              gx: "0x" + customParams.gx.toString(16),
              gy: "0x" + customParams.gy.toString(16),
            }
          : "standard-named-curve",
        publicKey,
      },
      proof: {
        id: params.id,
        slug: spec.slug,
        curveId: spec.curveId,
        handle: params.handle,
        ...(normalizedBinding ? { binding: normalizedBinding } : {}),
        canonicalMessage: message,
        signatureHex: params.signatureHex,
        publicKeyHex: params.publicKeyHex,
        verifiedAtMs: params.verifiedAtMs,
        verifiedAtUtc: verifiedIso,
        clientMeta: params.clientMeta,
        verifiedBy: params.verifiedBy,
      },
      ...(params.transparencyLog ? { transparencyLog: params.transparencyLog } : {}),
    };
  }

  /** Downloadable self-contained Offline Verification Bundle for any confirmed proof */
  app.get("/api/proof/:id/bundle", async (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id) || id < 1) {
      c.header("Cache-Control", "no-store");
      return c.json({ error: "Invalid proof ID" }, 400);
    }

    const record = await getProofBundleRecord(c.env.DB, id, usePersistedChallenges);
    const includeScheduled = reqIncludesScheduled(c.env, c.req.url);
    if (!record || !isCurveId(record.submission.curve_id) || !isCurveActive(record.submission.curve_id, getToday(), includeScheduled)) {
      c.header("Cache-Control", "no-store");
      return c.json({ error: `Proof #${id} not found` }, 404);
    }

    const { submission: row, beacon, challenge } = record;
    const tlogProof = await getBundleTransparencyLogProof(c.env.DB, {
      kind: "curve",
      submissionId: row.id,
    });
    const tlogRev = tlogProof
      ? tlogProof.status === "sealed" && tlogProof.landmark
        ? `lm-${tlogProof.landmark.landmarkIndex}`
        : "unsealed"
      : undefined;
    const etag = applyProofBundleCache(c, row.id, row.verified_at_ms, tlogRev);

    const ifNoneMatch = c.req.header("if-none-match");
    if (ifNoneMatch && (ifNoneMatch.trim() === etag || ifNoneMatch.includes(etag))) {
      return c.body(null, 304);
    }

    const curveId = record.submission.curve_id;
    const derivedPk =
      challenge ?? derivePkFn(curveId, row.round, beacon.randomness_hex);
    const publicOrigin = resolvePublicOrigin(c.env, new URL(c.req.url));
    const bundle = buildCurveVerificationBundle({
      id: row.id,
      curveId,
      round: row.round,
      handle: row.handle,
      binding: row.binding ?? null,
      signatureHex: row.signature_hex,
      verifiedAtMs: row.verified_at_ms,
      solveMs: row.solve_ms,
      computeMs: row.compute_ms ?? null,
      clientMeta: row.client_meta,
      beacon: {
        round: beacon.round,
        utcDate: beacon.utc_date,
        beaconTimeSec: beacon.beacon_time_sec,
        randomnessHex: beacon.randomness_hex,
        signatureHex: beacon.signature_hex,
      },
      derivedPk,
      publicOrigin,
      transparencyLog: tlogProof,
    });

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
    const nowMs = getNowMs();
    const today = todayUtcDate(nowMs);
    const dateParam = rawDate || today;

    const includeScheduled = reqIncludesScheduled(c.env, c.req.url);
    if (curve !== "all" && (!isCurveId(curve) || !isCurveActive(curve, today, includeScheduled))) {
      c.header("Cache-Control", "no-store");
      return c.json({ error: `Unknown curve: ${curve}` }, 400);
    }

    try {
      const anchor = scope === "daily" ? dailyAnchorForDate(dateParam) : null;
      const rawTrack = c.req.query("track")?.trim().toLowerCase();
      const trackFilter = rawTrack === "prime" || rawTrack === "pairing" ? rawTrack : null;
      const activeCheckDate = scope === "daily" ? dateParam : today;
      const allEntries = await getLeaderboardEntries(
        c.env.DB,
        scope,
        curve,
        anchor?.round ?? null,
        activeCheckDate,
        includeScheduled
      );
      const entries =
        trackFilter && curve === "all"
          ? allEntries.filter((e) => getCurveMeta(e.curveId).track === trackFilter)
          : allEntries;

      const tags: string[] = [];
      if (curve === "all") {
        tags.push("lb:all");
      } else {
        tags.push(`curve:${curve}`);
      }
      if (anchor) tags.push(`round:${anchor.round}`);

      applyMutableApiCache(c, {
        isTodayOrDateless: scope === "alltime" || !rawDate || dateParam >= today,
        tags,
        nowMs,
      });

      return c.json({
        scope,
        curve,
        utcDate: dateParam,
        policy: "fastest_lte_64b_all_gt_64b",
        entries,
      });
    } catch (err) {
      c.header("Cache-Control", "no-store");
      return c.json(
        { error: err instanceof Error ? err.message : "Failed to load leaderboard" },
        400
      );
    }
  });

  // Stateless read-only 10-curve verifier (supports testing with a caller-supplied public key Q
  // without touching D1 or recording a submission). Uses the exact same verification code path
  // as POST /api/submissions.
  app.post(
    "/api/verify",
    bodyLimit({
      maxSize: 4096,
      onError: (c) => {
        c.header("Cache-Control", "no-store");
        return c.json({ error: "Payload too large (max 4 KB)" }, 413);
      },
    }),
    async (c) => {
      c.header("Cache-Control", "no-store");

      const rl = await checkEdgeRateLimit(
        c.env.SUBMIT_RATE_LIMITER,
        c.req.raw,
        "ecdlp:verify"
      );
      if (rl === "denied") {
        c.header("Retry-After", "60");
        return c.json({ error: "Rate limit exceeded. Try again in 60s." }, 429);
      }

      let rawBody: unknown;
      try {
        rawBody = await c.req.json();
      } catch {
        return c.json({ error: "Invalid JSON payload" }, 400);
      }

      if (!rawBody || typeof rawBody !== "object" || Array.isArray(rawBody)) {
        return c.json({ error: "Request body must be a JSON object" }, 400);
      }

      const body = rawBody as Record<string, unknown>;
      const curveRaw = typeof (body.curve_id ?? body.curveId) === "string"
        ? String(body.curve_id ?? body.curveId)
        : "";
      const handle = typeof body.handle === "string" ? body.handle.trim() : "";
      const sigRaw = typeof (body.signature_hex ?? body.signatureHex) === "string"
        ? String(body.signature_hex ?? body.signatureHex)
        : "";
      const pubKeyRaw = typeof (body.public_key_hex ?? body.publicKeyHex) === "string"
        ? String(body.public_key_hex ?? body.publicKeyHex).trim()
        : "";
      const round = Number(body.round);

      const nowMs = getNowMs();
      const today = todayUtcDate(nowMs);
      const includeScheduled = reqIncludesScheduled(c.env, c.req.url);
      if (!isCurveId(curveRaw) || !isCurveActive(curveRaw, today, includeScheduled)) {
        return c.json({ error: "Unsupported curve_id" }, 400);
      }
      if (!validateHandle(handle)) {
        return c.json(
          {
            error:
              "Handle must be 1–15 ASCII letters, digits, or underscores ([A-Za-z0-9_])",
          },
          400
        );
      }
      const parsedBinding = parseOptionalBinding(body.binding);
      if (!parsedBinding.ok) {
        return c.json({ error: parsedBinding.error }, 400);
      }
      const binding = parsedBinding.value;
      if (!Number.isInteger(round) || round <= 0) {
        return c.json({ error: "round must be a positive integer" }, 400);
      }
      if (sigRaw.length > 512 || pubKeyRaw.length > 512) {
        return c.json({ error: "Hex input exceeds maximum length" }, 400);
      }
      if (!isValidHexInput(sigRaw, 512)) {
        return c.json({ error: "signature_hex must contain valid even-length hex bytes" }, 400);
      }
      if (pubKeyRaw && !isValidHexInput(pubKeyRaw, 512)) {
        return c.json({ error: "public_key_hex must contain valid even-length hex bytes" }, 400);
      }

      // Resolve authoritative daily challenge public key when round is an emitted daily anchor
      let dailyPublicKey: DerivedPublicKey | null = null;
      const anchor = roundToUtcDateAnchor(round);
      if (anchor && !isCurveActive(curveRaw, anchor.utcDate, includeScheduled)) {
        if (!pubKeyRaw) {
          const meta = getCurveMeta(curveRaw);
          return c.json(
            { error: `${meta.displayName} challenges start on ${meta.startDate} UTC` },
            400
          );
        }
      } else if (anchor && anchor.beaconTimeSec * 1000 <= nowMs) {
        try {
          const fetched = await fetchBeaconAndChallenge(
            c.env.DB,
            round,
            anchor.utcDate,
            anchor.beaconTimeSec,
            curveRaw,
            derivePkFn,
            usePersistedChallenges
          );
          dailyPublicKey = fetched.publicKey;
        } catch (err) {
          if (!pubKeyRaw) {
            return c.json(
              { error: err instanceof Error ? err.message : "Failed to verify drand beacon" },
              400
            );
          }
        }
      }

      let targetPublicKey: DerivedPublicKey;
      if (pubKeyRaw) {
        try {
          targetPublicKey = parsePublicKeyHex(curveRaw, pubKeyRaw, round);
        } catch (err) {
          return c.json(
            {
              valid: false,
              curveId: curveRaw,
              round,
              handle,
              error: err instanceof Error ? err.message : "Invalid public key hex",
            },
            422
          );
        }
      } else {
        if (!dailyPublicKey) {
          return c.json(
            {
              error:
                "Round is not an emitted daily 00:00 UTC drand anchor; supply public_key_hex to verify against a custom key",
            },
            400
          );
        }
        targetPublicKey = dailyPublicKey;
      }

      const verifyMessageOverride = binding
        ? canonicalMessage(curveRaw, round, handle, binding)
        : undefined;
      const verified = await verifySignatureWithPublicKey(
        curveRaw,
        round,
        targetPublicKey,
        handle,
        sigRaw,
        verifyMessageOverride
      );

      return c.json({
        valid: verified.valid,
        curveId: verified.curveId,
        round: verified.round,
        handle: verified.handle,
        ...(binding ? { binding } : {}),
        message: verified.message,
        publicKeyHex: verified.publicKey.compressedHex,
        matchesDailyChallengeKey:
          dailyPublicKey !== null &&
          verified.publicKey.compressedHex === dailyPublicKey.compressedHex,
        dailyChallengePublicKeyHex: dailyPublicKey?.compressedHex ?? null,
        normalizedSignatureHex: verified.normalizedSignatureHex,
        verifiedBy: verified.verifiedBy,
        error: verified.error ?? null,
      });
    }
  );

  app.post(
    "/api/submissions",
    bodyLimit({
      maxSize: 4096,
      onError: (c) => {
        c.header("Cache-Control", "no-store");
        return c.json({ error: "Payload too large (max 4 KB)" }, 413);
      },
    }),
    async (c) => {
      c.header("Cache-Control", "no-store");

      // 1. Edge rate limiting — zero D1 writes on 429 flood!
      const rl = await checkEdgeRateLimit(
        c.env.SUBMIT_RATE_LIMITER,
        c.req.raw,
        "ecdlp:submit"
      );
      if (rl === "denied") {
        console.warn(JSON.stringify({ event: "submit_rate_limited" }));
        c.header("Retry-After", "60");
        return c.json({ error: "Rate limit exceeded. Try again in 60s." }, 429);
      }

      // 2. Parse and strictly validate JSON payload types before touching D1
      let rawBody: unknown;
      try {
        rawBody = await c.req.json();
      } catch {
        safeWaitUntil(c, recordFailedAttempt(c.env.DB, "unknown", "bad_payload"));
        return c.json({ error: "Invalid JSON payload" }, 400);
      }

      // Fairness: stamp submission arrival right after the full request body (including
      // signature_hex) has been read, NOT at handler entry (which would let a client open
      // a connection before 00:00:00 UTC and stream the body late to backdate its score)
      // and NOT after D1 reads, upstream drand beacon fetch, or signature verification.
      const receivedAtMs = getNowMs();

      if (!rawBody || typeof rawBody !== "object" || Array.isArray(rawBody)) {
        safeWaitUntil(c, recordFailedAttempt(c.env.DB, "unknown", "bad_payload"));
        return c.json({ error: "Request body must be a JSON object" }, 400);
      }

      const body = rawBody as Record<string, unknown>;
      const curveVal = body.curve_id ?? body.curveId;
      const handleVal = body.handle;
      const sigVal = body.signature_hex ?? body.signatureHex;
      const clientMetaVal = body.client_meta ?? body.clientMeta;

      const curveRaw = typeof curveVal === "string" ? curveVal : "";
      const handle = typeof handleVal === "string" ? handleVal.trim() : "";
      const sigRaw = typeof sigVal === "string" ? sigVal : "";
      const pubKeyVal = body.public_key_hex ?? body.publicKeyHex;
      const pubKeyRaw = typeof pubKeyVal === "string" ? pubKeyVal.trim() : "";
      const round = Number(body.round);
      const clientMeta = sanitizeClientMeta(clientMetaVal);

      if (sigRaw.length > 512 || pubKeyRaw.length > 512) {
        safeWaitUntil(c, recordFailedAttempt(c.env.DB, curveRaw, "bad_payload"));
        return c.json({ error: "Hex input exceeds maximum length" }, 400);
      }

      const rawCompute = body.compute_ms ?? body.computeMs;
      const computeMs =
        typeof rawCompute === "number" &&
        Number.isFinite(rawCompute) &&
        rawCompute >= 0 &&
        rawCompute <= 31_536_000_000
          ? Math.round(rawCompute)
          : null;

      const nowMs = getNowMs();
      const today = todayUtcDate(nowMs);
      const includeScheduled = reqIncludesScheduled(c.env, c.req.url);
      if (!isCurveId(curveRaw) || !isCurveActive(curveRaw, today, includeScheduled)) {
        safeWaitUntil(c, recordFailedAttempt(c.env.DB, "unknown", "invalid_curve"));
        return c.json({ error: "Unsupported curve_id" }, 400);
      }
      if (!validateHandle(handle)) {
        safeWaitUntil(c, recordFailedAttempt(c.env.DB, curveRaw, "invalid_handle"));
        return c.json(
          {
            error:
              "Handle must be 1–15 ASCII letters, digits, or underscores ([A-Za-z0-9_])",
          },
          400
        );
      }
      if (isBlockedHandle(handle)) {
        safeWaitUntil(c, recordFailedAttempt(c.env.DB, curveRaw, "blocked_handle"));
        return c.json({ error: "Handle is not permitted" }, 400);
      }
      const parsedBinding = parseOptionalBinding(body.binding);
      if (!parsedBinding.ok) {
        safeWaitUntil(c, recordFailedAttempt(c.env.DB, curveRaw, "invalid_binding"));
        return c.json({ error: parsedBinding.error }, 400);
      }
      const binding = parsedBinding.value;
      if (binding && isBlockedBinding(binding)) {
        safeWaitUntil(c, recordFailedAttempt(c.env.DB, curveRaw, "blocked_binding"));
        return c.json({ error: "Binding is not permitted" }, 400);
      }
      if (clientMeta && isBlockedClientMeta(clientMeta)) {
        safeWaitUntil(c, recordFailedAttempt(c.env.DB, curveRaw, "blocked_client_meta"));
        return c.json({ error: "client_meta is not permitted" }, 400);
      }
      if (!isValidHexInput(sigRaw, 512)) {
        safeWaitUntil(c, recordFailedAttempt(c.env.DB, curveRaw, "invalid_signature_format"));
        return c.json({ error: "signature_hex must contain valid even-length hex bytes" }, 400);
      }
      if (pubKeyRaw && !isValidHexInput(pubKeyRaw, 512)) {
        safeWaitUntil(c, recordFailedAttempt(c.env.DB, curveRaw, "invalid_public_key"));
        return c.json({ error: "public_key_hex must contain valid even-length hex bytes" }, 400);
      }
      const anchor = roundToUtcDateAnchor(round);
      if (!anchor) {
        safeWaitUntil(c, recordFailedAttempt(c.env.DB, curveRaw, "invalid_round"));
        return c.json(
          { error: `Round ${round} is not a valid daily 00:00 UTC drand anchor round` },
          400
        );
      }
      if (anchor.beaconTimeSec * 1000 > nowMs) {
        safeWaitUntil(c, recordFailedAttempt(c.env.DB, curveRaw, "future_round"));
        return c.json(
          { error: `Round ${round} (${anchor.utcDate}) has not been emitted yet` },
          400
        );
      }
      if (!isCurveActive(curveRaw, anchor.utcDate, includeScheduled)) {
        const meta = getCurveMeta(curveRaw);
        safeWaitUntil(c, recordFailedAttempt(c.env.DB, curveRaw, "pre_start_date"));
        return c.json(
          { error: `${meta.displayName} challenges start on ${meta.startDate} UTC` },
          400
        );
      }

      // 3. Single PK-join read of beacon + materialized daily_challenges public key
      let beacon: VerifiedBeacon;
      let publicKey;
      try {
        const fetched = await fetchBeaconAndChallenge(
          c.env.DB,
          round,
          anchor.utcDate,
          anchor.beaconTimeSec,
          curveRaw,
          derivePkFn,
          usePersistedChallenges
        );
        beacon = fetched.beacon;
        publicKey = fetched.publicKey;
      } catch (err) {
        safeWaitUntil(c, recordFailedAttempt(c.env.DB, curveRaw, "beacon_error"));
        return c.json(
          { error: err instanceof Error ? err.message : "Failed to verify drand beacon" },
          400
        );
      }

      // 4. Authoritative cryptographic signature verification directly against materialized public key
      if (pubKeyRaw) {
        let suppliedPk: DerivedPublicKey;
        try {
          suppliedPk = parsePublicKeyHex(curveRaw, pubKeyRaw, round);
        } catch (err) {
          safeWaitUntil(c, recordFailedAttempt(c.env.DB, curveRaw, "invalid_public_key"));
          return c.json(
            {
              error: err instanceof Error ? err.message : "Invalid public_key_hex",
              expectedPublicKey: publicKey.compressedHex,
            },
            422
          );
        }
        if (suppliedPk.compressedHex !== publicKey.compressedHex) {
          safeWaitUntil(c, recordFailedAttempt(c.env.DB, curveRaw, "public_key_mismatch"));
          return c.json(
            {
              error: "Supplied public_key_hex does not match today's derived challenge public key Q",
              suppliedPublicKey: suppliedPk.compressedHex,
              expectedPublicKey: publicKey.compressedHex,
            },
            422
          );
        }
      }

      const submitMessageOverride = binding
        ? canonicalMessage(curveRaw, round, handle, binding)
        : undefined;
      const verified = await verifySignatureWithPublicKey(
        curveRaw,
        round,
        publicKey,
        handle,
        sigRaw,
        submitMessageOverride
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

      // 5. Offline validation quarantine for >=60-bit curves & production canaries
      const verifiedAtMs = getNowMs();
      const beaconTimeMs = beacon.beaconTimeSec * 1000;
      // Reject any arrival that predates the beacon round time rather than clamping to 0.
      // The round-level future-round guard normally catches this earlier; this backstops
      // clock skew and ensures solveMs is strictly non-negative without silent clamping.
      if (receivedAtMs < beaconTimeMs) {
        safeWaitUntil(c, recordFailedAttempt(c.env.DB, curveRaw, "pre_beacon_arrival"));
        return c.json(
          { error: "Submission arrived before the beacon round time" },
          422
        );
      }
      // Score from arrival (receivedAtMs) so server-side D1, beacon-fetch, and verification
      // latency is never charged to the solver. verifiedAtMs stays truthful (post-verification).
      const solveMs = receivedAtMs - beaconTimeMs;
      const telemetry = extractSubmitterTelemetry(c.req.raw);

      if (requiresOfflineValidation(curveRaw)) {
        const pendingResult = await recordPendingCurveSubmission(c.env.DB, {
          curveId: curveRaw,
          round,
          utcDate: anchor.utcDate,
          handle,
          binding,
          signatureHex: verified.normalizedSignatureHex,
          publicKeyHex: verified.publicKey.compressedHex,
          submittedAtMs: verifiedAtMs,
          solveMs,
          computeMs,
          clientMeta,
          verifiedBy: verified.verifiedBy,
          telemetry,
        });

        if (pendingResult.status === "duplicate_handle") {
          safeWaitUntil(c, recordFailedAttempt(c.env.DB, curveRaw, "duplicate_handle"));
          return c.json(
            {
              error: `Handle '${handle}' already has a verified break for ${curveRaw} on ${anchor.utcDate} (round ${round})`,
              existingId: pendingResult.existingId,
              existingSolveMs: pendingResult.existingSolveMs,
            },
            409
          );
        }
        if (pendingResult.status === "duplicate_signature") {
          safeWaitUntil(c, recordFailedAttempt(c.env.DB, curveRaw, "duplicate_signature"));
          return c.json(
            {
              error: `Signature was already recorded for ${curveRaw} on ${anchor.utcDate} (round ${round})`,
              existingId: pendingResult.existingId,
              existingSolveMs: pendingResult.existingSolveMs,
            },
            409
          );
        }
        if (pendingResult.status === "reused_nonce") {
          safeWaitUntil(c, recordFailedAttempt(c.env.DB, curveRaw, "reused_nonce"));
          return c.json(
            {
              error: `Nonce reuse rejected: proof #${pendingResult.existingId} (${pendingResult.existingHandle}) already uses this r/R nonce commitment for ${curveRaw} on ${anchor.utcDate}. Publishing two signatures with the same nonce would expose the private key d to observers; re-sign with a fresh nonce (e.g. RFC 6979 / RFC 8032).`,
              code: "reused_nonce",
              existingId: pendingResult.existingId,
              existingHandle: pendingResult.existingHandle,
            },
            409
          );
        }
        if (pendingResult.status === "pending_duplicate_handle") {
          safeWaitUntil(c, recordFailedAttempt(c.env.DB, curveRaw, "pending_duplicate_handle"));
          return c.json(
            {
              error: `Handle '${handle}' already has a submission pending offline validation for ${curveRaw} on ${anchor.utcDate} (receipt #${pendingResult.pendingId}).`,
              code: "pending_duplicate_handle",
              pendingId: pendingResult.pendingId,
              existingSolveMs: pendingResult.existingSolveMs,
            },
            409
          );
        }
        if (pendingResult.status === "pending_duplicate_signature") {
          safeWaitUntil(c, recordFailedAttempt(c.env.DB, curveRaw, "pending_duplicate_signature"));
          return c.json(
            {
              error: `This signature is already queued for offline validation (receipt #${pendingResult.pendingId}).`,
              code: "pending_duplicate_signature",
              pendingId: pendingResult.pendingId,
            },
            409
          );
        }
        if (pendingResult.status === "pending_reused_nonce") {
          safeWaitUntil(c, recordFailedAttempt(c.env.DB, curveRaw, "pending_reused_nonce"));
          return c.json(
            {
              error: `Nonce reuse rejected: pending receipt #${pendingResult.pendingId} already uses this r/R nonce commitment for ${curveRaw} on ${anchor.utcDate}. Re-sign with a fresh nonce (e.g. RFC 6979 / RFC 8032).`,
              code: "pending_reused_nonce",
              pendingId: pendingResult.pendingId,
            },
            409
          );
        }

        console.warn(
          JSON.stringify({
            event: "PENDING_VALIDATION",
            kind: "curve",
            pendingId: pendingResult.pendingId,
            curveId: curveRaw,
            handle,
            round,
            utcDate: anchor.utcDate,
            solveMs,
            submittedAtMs: verifiedAtMs,
          })
        );

        // Refresh anonymous pending count on overview/curve/hof (never touch canary or public proofs)
        await purgeSubmissionCaches(c, {
          curveId: curveRaw,
          round,
          isProductionBreach: false,
        });

        // Append salted hiding commitment leaf (0x02) inside curve bucket immediately on HTTP 202
        const quarantineLog = await appendQuarantineTlogLeaf(c.env.DB, {
          proofInput: {
            kind: "curve",
            curveId: curveRaw,
            round,
            handle,
            binding,
            publicKeyHex: verified.publicKey.compressedHex,
            signatureHex: verified.normalizedSignatureHex,
          },
          utcDate: anchor.utcDate,
          receivedAtMs,
          solveMs,
          pendingId: pendingResult.pendingId,
          nowMs: verifiedAtMs,
        });
        safeWaitUntil(c, triggerTlogSealIfDue(c.env, { respectSchedule: true }));

        const notifyOrigin = resolvePublicOrigin(c.env, new URL(c.req.url));
        safeWaitUntil(
          c,
          sendPendingValidationEmail(
            c.env.NOTIFY_EMAIL,
            {
              pendingId: pendingResult.pendingId,
              kind: "curve",
              curveId: curveRaw,
              specialSlug: null,
              round,
              utcDate: anchor.utcDate,
              handle,
              submittedAtMs: verifiedAtMs,
              solveMs,
              computeMs,
              clientMeta,
              country: telemetry.country,
              colo: telemetry.colo,
              signatureFingerprintSha256: pendingResult.signatureFingerprintSha256,
            },
            {
              environment: c.env.ENVIRONMENT ?? "production",
              publicOrigin: notifyOrigin,
              enabled: c.env.NOTIFY_EMAIL_ENABLED !== "false",
              to: c.env.NOTIFY_EMAIL_TO,
            }
          )
        );

        return c.json(
          {
            ok: true,
            status: "pending_validation",
            receipt: {
              id: pendingResult.pendingId,
              kind: "curve",
              curveId: curveRaw,
              round,
              utcDate: anchor.utcDate,
              handle,
              ...(binding ? { binding } : {}),
              receivedAtMs,
              verifiedAtMs,
              solveMs,
              computeMs,
              verifiedBy: verified.verifiedBy,
              signatureSha256: pendingResult.signatureFingerprintSha256,
              receiptToken: pendingResult.receiptToken,
              ...(quarantineLog
                ? {
                    quarantineLog: {
                      bucketKey: quarantineLog.bucketKey,
                      leafIndex: quarantineLog.leafIndex,
                      commitmentHex: quarantineLog.commitmentHex,
                      openingRandomizerHex: quarantineLog.randomizerHex,
                      leafHex: quarantineLog.leafHex,
                    },
                  }
                : {}),
            },
            message:
              "Signature passed server verification. Your elapsed time and timestamp are locked while undergoing independent offline verification.",
          },
          202
        );
      }

      // 5b. Instant acceptance (<60-bit curves): single atomic transactional batch
      const writeResult = await recordVerifiedSubmission(c.env.DB, {
        curveId: curveRaw,
        round,
        utcDate: anchor.utcDate,
        handle,
        binding,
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

      if (writeResult.status === "reused_nonce") {
        safeWaitUntil(c, recordFailedAttempt(c.env.DB, curveRaw, "reused_nonce"));
        return c.json(
          {
            error: `Nonce reuse rejected: proof #${writeResult.existingId} (${writeResult.existingHandle}) already uses this r/R nonce commitment for ${curveRaw} on ${anchor.utcDate}. Publishing two signatures with the same nonce would expose the private key d to observers; re-sign with a fresh nonce (e.g. RFC 6979 / RFC 8032).`,
            code: "reused_nonce",
            existingId: writeResult.existingId,
            existingHandle: writeResult.existingHandle,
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

      // 6. Synchronously purge ONLY affected edge cache tags before returning 201
      await purgeSubmissionCaches(c, {
        curveId: curveRaw,
        round,
        handle,
        isProductionBreach: writeResult.isProductionBreach,
      });

      // 6b. Append ordered public leaf (0x01) into curve bucket & schedule tapered Landmark seal
      const tlogLeaf = await appendPublicTlogLeaf(c.env.DB, {
        proofInput: {
          kind: "curve",
          curveId: curveRaw,
          round,
          handle,
          binding,
          publicKeyHex: verified.publicKey.compressedHex,
          signatureHex: verified.normalizedSignatureHex,
        },
        utcDate: anchor.utcDate,
        receivedAtMs,
        solveMs,
        submissionId: writeResult.id,
        nowMs: verifiedAtMs,
      });
      safeWaitUntil(c, triggerTlogSealIfDue(c.env, { respectSchedule: true }));

      // 7. Fire-and-forget backend email notification via Cloudflare Email Service (non-browser curves only)
      const notifyOrigin = resolvePublicOrigin(c.env, new URL(c.req.url));
      if (shouldNotifyByEmail(curveRaw)) {
        safeWaitUntil(
          c,
          sendSolutionNotificationEmail(
            c.env.NOTIFY_EMAIL,
            {
              submissionId: writeResult.id,
              curveId: curveRaw,
              round,
              utcDate: anchor.utcDate,
              handle,
              solveMs,
              computeMs,
              clientMeta,
              dailyRank: writeResult.dailyRank,
              isFirstBlood: writeResult.isFirstBlood,
              isAllTimeRecord: writeResult.isAllTimeRecord,
              isProductionBreach: writeResult.isProductionBreach,
              country: telemetry.country,
              colo: telemetry.colo,
            },
            {
              environment: c.env.ENVIRONMENT ?? "production",
              publicOrigin: notifyOrigin,
              enabled: c.env.NOTIFY_EMAIL_ENABLED !== "false",
              to: c.env.NOTIFY_EMAIL_TO,
            }
          )
        );
      }

      // 8. Fire-and-forget automated X post for first-ever breaks, eligible daily first solves (>=10m curves), records & canary alerts
      const xConfig = extractXConfig(c.env, notifyOrigin);
      const submissionXInput = {
        submissionId: writeResult.id,
        curveId: curveRaw,
        round,
        utcDate: anchor.utcDate,
        handle,
        solveMs,
        computeMs,
        dailyRank: writeResult.dailyRank,
        isFirstBlood: writeResult.isFirstBlood,
        isFirstEver: writeResult.isFirstEver,
        isAllTimeRecord: writeResult.isAllTimeRecord,
        previousRecordSolveMs: writeResult.previousRecordSolveMs,
        isProductionBreach: writeResult.isProductionBreach,
      };
      safeWaitUntil(
        c,
        (async () => {
          // Ensure today's 00:00 UTC announcement always posts BEFORE any solve tweet
          // even when automated solvers submit before Cloudflare's scheduled cron fires.
          if (anchor.utcDate === getToday() && xConfig.enabled) {
            await ensureDailyDropPostedFirst(
              c.env.DB,
              xConfig,
              {
                utcDate: anchor.utcDate,
                round,
                includeUnsolvedCurveId: writeResult.isFirstEver ? curveRaw : undefined,
              },
              xFetchFn
            );
          }
          await maybePostSubmissionToX(c.env.DB, xConfig, submissionXInput, xFetchFn);
        })()
      );

      return c.json(
        {
          ok: true,
          submission: {
            id: writeResult.id,
            curveId: curveRaw,
            round,
            utcDate: anchor.utcDate,
            handle,
            ...(binding ? { binding } : {}),
            signatureHex: verified.normalizedSignatureHex,
            publicKeyHex: verified.publicKey.compressedHex,
            receivedAtMs,
            verifiedAtMs,
            solveMs,
            computeMs,
            verifiedBy: verified.verifiedBy,
          },
          dailyRank: writeResult.dailyRank,
          isFirstBlood: writeResult.isFirstBlood,
          isAllTimeRecord: writeResult.isAllTimeRecord,
          ...(tlogLeaf
            ? {
                transparencyLog: {
                  bucketKey: tlogLeaf.bucketKey,
                  leafIndex: tlogLeaf.leafIndex,
                  contentHashHex: tlogLeaf.contentHashHex,
                },
              }
            : {}),
        },
        201
      );
    }
  );

  // ================= FAMOUS PUBLIC KEYS ("SPECIAL CHALLENGES") API =================

  app.get("/api/special", async (c) => {
    try {
      const [breachedCanaries, status] = await Promise.all([
        queryBreachedCanaries(c.env.DB),
        listSpecialKeyStatuses(c.env.DB, resolveSpecialPkFn),
      ]);
      applyMutableApiCache(c, {
        isTodayOrDateless: true,
        tags: ["special", "canary"],
      });
      return c.json({
        breachedCanaries,
        breachedSpecialKeys: status.breachedSpecialKeys,
        keys: status.keys,
      });
    } catch (err) {
      c.header("Cache-Control", "no-store");
      return c.json(
        { error: err instanceof Error ? err.message : "Failed to load famous public keys" },
        500
      );
    }
  });

  app.get("/api/special/proof/:id/bundle", async (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id) || id < 1) {
      c.header("Cache-Control", "no-store");
      return c.json({ error: "Invalid special proof ID" }, 400);
    }

    const row = await getSpecialProofById(c.env.DB, id);
    if (!row) {
      c.header("Cache-Control", "no-store");
      return c.json({ error: `Special proof #${id} not found` }, 404);
    }

    const tlogProof = await getBundleTransparencyLogProof(c.env.DB, {
      kind: "special",
      specialSubmissionId: row.id,
    });
    const tlogRev = tlogProof
      ? tlogProof.status === "sealed" && tlogProof.landmark
        ? `lm-${tlogProof.landmark.landmarkIndex}`
        : "unsealed"
      : undefined;
    const etag = applySpecialProofBundleCache(c, row.id, row.verifiedAtMs, tlogRev);
    const ifNoneMatch = c.req.header("if-none-match");
    if (ifNoneMatch && (ifNoneMatch.trim() === etag || ifNoneMatch.includes(etag))) {
      return c.body(null, 304);
    }

    const spec = getSpecialKeySpec(row.slug);
    const publicOrigin = resolvePublicOrigin(c.env, new URL(c.req.url));
    const bundle = buildSpecialVerificationBundle({
      id: row.id,
      slug: row.slug,
      handle: row.handle,
      binding: row.binding ?? null,
      signatureHex: row.signatureHex,
      publicKeyHex: row.publicKeyHex,
      verifiedAtMs: row.verifiedAtMs,
      clientMeta: row.clientMeta,
      verifiedBy: row.verifiedBy,
      publicOrigin,
      transparencyLog: tlogProof,
    });

    c.header("Content-Type", "application/json; charset=utf-8");
    c.header(
      "Content-Disposition",
      `attachment; filename="ecdlp-special-${row.id}-${spec.slug}-${row.handle}.json"`
    );
    return c.body(JSON.stringify(bundle, null, 2));
  });

  app.get("/api/special/:slug", async (c) => {
    const slugRaw = (c.req.param("slug") ?? "").trim().toLowerCase();
    if (!isSpecialKeySlug(slugRaw)) {
      c.header("Cache-Control", "no-store");
      return c.json({ error: `Unknown famous key: '${slugRaw}'` }, 404);
    }
    try {
      const [breachedCanaries, detail] = await Promise.all([
        queryBreachedCanaries(c.env.DB),
        getSpecialKeyDetail(c.env.DB, slugRaw, resolveSpecialPkFn),
      ]);
      applyMutableApiCache(c, {
        isTodayOrDateless: true,
        tags: ["special", `special:${slugRaw}`, "canary"],
      });
      return c.json({
        breachedCanaries,
        ...detail,
      });
    } catch (err) {
      c.header("Cache-Control", "no-store");
      return c.json(
        { error: err instanceof Error ? err.message : "Failed to load famous key details" },
        500
      );
    }
  });

  app.post(
    "/api/special/:slug/verify",
    bodyLimit({
      maxSize: 4096,
      onError: (c) => {
        c.header("Cache-Control", "no-store");
        return c.json({ error: "Payload too large (max 4 KB)" }, 413);
      },
    }),
    async (c) => {
      c.header("Cache-Control", "no-store");
      const slugRaw = (c.req.param("slug") ?? "").trim().toLowerCase();
      if (!isSpecialKeySlug(slugRaw)) {
        return c.json({ error: `Unknown famous key: '${slugRaw}'` }, 404);
      }

      const rl = await checkEdgeRateLimit(
        c.env.SUBMIT_RATE_LIMITER,
        c.req.raw,
        "ecdlp:verify"
      );
      if (rl === "denied") {
        c.header("Retry-After", "60");
        return c.json({ error: "Rate limit exceeded. Try again in 60s." }, 429);
      }

      let rawBody: unknown;
      try {
        rawBody = await c.req.json();
      } catch {
        return c.json({ error: "Invalid JSON payload" }, 400);
      }
      if (!rawBody || typeof rawBody !== "object" || Array.isArray(rawBody)) {
        return c.json({ error: "Request body must be a JSON object" }, 400);
      }

      const body = rawBody as Record<string, unknown>;
      const handle = typeof body.handle === "string" ? body.handle.trim() : "";
      const sigRaw =
        typeof (body.signature_hex ?? body.signatureHex) === "string"
          ? String(body.signature_hex ?? body.signatureHex)
          : "";
      const pubKeyRaw =
        typeof (body.public_key_hex ?? body.publicKeyHex) === "string"
          ? String(body.public_key_hex ?? body.publicKeyHex).trim()
          : "";

      if (!validateHandle(handle)) {
        return c.json(
          { error: "Handle must be 1–15 ASCII letters, digits, or underscores ([A-Za-z0-9_])" },
          400
        );
      }
      const parsedBinding = parseOptionalBinding(body.binding);
      if (!parsedBinding.ok) {
        return c.json({ error: parsedBinding.error }, 400);
      }
      const binding = parsedBinding.value;
      if (sigRaw.length > 512 || pubKeyRaw.length > 512) {
        return c.json({ error: "Hex input exceeds maximum length" }, 400);
      }
      if (!isValidHexInput(sigRaw, 512)) {
        return c.json({ error: "signature_hex must contain valid even-length hex bytes" }, 400);
      }
      if (pubKeyRaw && !isValidHexInput(pubKeyRaw, 512)) {
        return c.json({ error: "public_key_hex must contain valid even-length hex bytes" }, 400);
      }

      const spec = getSpecialKeySpec(slugRaw);
      const canonicalPk = resolveSpecialPkFn(slugRaw);
      let targetPk = canonicalPk;
      if (pubKeyRaw) {
        try {
          targetPk = parsePublicKeyHex(spec.curveId, pubKeyRaw, 0);
        } catch (err) {
          return c.json(
            {
              valid: false,
              slug: slugRaw,
              curveId: spec.curveId,
              handle,
              error: err instanceof Error ? err.message : "Invalid public key hex",
            },
            422
          );
        }
      }

      const msg = specialCanonicalMessage(slugRaw, handle, binding);
      const verified = await verifySignatureWithPublicKey(
        spec.curveId,
        0,
        targetPk,
        handle,
        sigRaw,
        msg
      );

      return c.json({
        valid: verified.valid,
        slug: slugRaw,
        curveId: verified.curveId,
        handle: verified.handle,
        ...(binding ? { binding } : {}),
        message: verified.message,
        publicKeyHex: verified.publicKey.compressedHex,
        matchesFamousKey: verified.publicKey.compressedHex === canonicalPk.compressedHex,
        famousPublicKeyHex: canonicalPk.compressedHex,
        normalizedSignatureHex: verified.normalizedSignatureHex,
        verifiedBy: verified.verifiedBy,
        error: verified.error ?? null,
      });
    }
  );

  app.post(
    "/api/special/:slug/submissions",
    bodyLimit({
      maxSize: 4096,
      onError: (c) => {
        c.header("Cache-Control", "no-store");
        return c.json({ error: "Payload too large (max 4 KB)" }, 413);
      },
    }),
    async (c) => {
      c.header("Cache-Control", "no-store");
      const slugRaw = (c.req.param("slug") ?? "").trim().toLowerCase();
      if (!isSpecialKeySlug(slugRaw)) {
        return c.json({ error: `Unknown famous key: '${slugRaw}'` }, 404);
      }

      const rl = await checkEdgeRateLimit(
        c.env.SUBMIT_RATE_LIMITER,
        c.req.raw,
        "ecdlp:submit"
      );
      if (rl === "denied") {
        c.header("Retry-After", "60");
        return c.json({ error: "Rate limit exceeded. Try again in 60s." }, 429);
      }

      const spec = getSpecialKeySpec(slugRaw);

      let rawBody: unknown;
      try {
        rawBody = await c.req.json();
      } catch {
        safeWaitUntil(c, recordFailedAttempt(c.env.DB, spec.curveId, "special_bad_payload"));
        return c.json({ error: "Invalid JSON payload" }, 400);
      }
      if (!rawBody || typeof rawBody !== "object" || Array.isArray(rawBody)) {
        safeWaitUntil(c, recordFailedAttempt(c.env.DB, spec.curveId, "special_bad_payload"));
        return c.json({ error: "Request body must be a JSON object" }, 400);
      }

      const body = rawBody as Record<string, unknown>;
      const handle = typeof body.handle === "string" ? body.handle.trim() : "";
      const sigRaw =
        typeof (body.signature_hex ?? body.signatureHex) === "string"
          ? String(body.signature_hex ?? body.signatureHex)
          : "";
      const pubKeyRaw =
        typeof (body.public_key_hex ?? body.publicKeyHex) === "string"
          ? String(body.public_key_hex ?? body.publicKeyHex).trim()
          : "";
      const clientMeta = sanitizeClientMeta(body.client_meta ?? body.clientMeta);

      if (!validateHandle(handle)) {
        safeWaitUntil(c, recordFailedAttempt(c.env.DB, spec.curveId, "special_invalid_handle"));
        return c.json(
          { error: "Handle must be 1–15 ASCII letters, digits, or underscores ([A-Za-z0-9_])" },
          400
        );
      }
      if (isBlockedHandle(handle)) {
        safeWaitUntil(c, recordFailedAttempt(c.env.DB, spec.curveId, "special_blocked_handle"));
        return c.json({ error: "Handle is not permitted" }, 400);
      }
      const parsedBinding = parseOptionalBinding(body.binding);
      if (!parsedBinding.ok) {
        safeWaitUntil(c, recordFailedAttempt(c.env.DB, spec.curveId, "special_invalid_binding"));
        return c.json({ error: parsedBinding.error }, 400);
      }
      const binding = parsedBinding.value;
      if (binding && isBlockedBinding(binding)) {
        safeWaitUntil(c, recordFailedAttempt(c.env.DB, spec.curveId, "special_blocked_binding"));
        return c.json({ error: "Binding is not permitted" }, 400);
      }
      if (clientMeta && isBlockedClientMeta(clientMeta)) {
        safeWaitUntil(
          c,
          recordFailedAttempt(c.env.DB, spec.curveId, "special_blocked_client_meta")
        );
        return c.json({ error: "client_meta is not permitted" }, 400);
      }
      if (sigRaw.length > 512 || pubKeyRaw.length > 512) {
        safeWaitUntil(c, recordFailedAttempt(c.env.DB, spec.curveId, "special_bad_payload"));
        return c.json({ error: "Hex input exceeds maximum length" }, 400);
      }
      if (!isValidHexInput(sigRaw, 512)) {
        safeWaitUntil(c, recordFailedAttempt(c.env.DB, spec.curveId, "special_invalid_signature"));
        return c.json({ error: "signature_hex must contain valid even-length hex bytes" }, 400);
      }
      if (pubKeyRaw && !isValidHexInput(pubKeyRaw, 512)) {
        safeWaitUntil(c, recordFailedAttempt(c.env.DB, spec.curveId, "special_invalid_public_key"));
        return c.json({ error: "public_key_hex must contain valid even-length hex bytes" }, 400);
      }

      const publicKey = resolveSpecialPkFn(slugRaw);
      if (pubKeyRaw) {
        let suppliedPk: DerivedPublicKey;
        try {
          suppliedPk = parsePublicKeyHex(spec.curveId, pubKeyRaw, 0);
        } catch (err) {
          safeWaitUntil(c, recordFailedAttempt(c.env.DB, spec.curveId, "special_invalid_public_key"));
          return c.json(
            {
              error: err instanceof Error ? err.message : "Invalid public_key_hex",
              expectedPublicKey: publicKey.compressedHex,
            },
            422
          );
        }
        if (suppliedPk.compressedHex !== publicKey.compressedHex) {
          safeWaitUntil(c, recordFailedAttempt(c.env.DB, spec.curveId, "special_public_key_mismatch"));
          return c.json(
            {
              error: `Supplied public_key_hex does not match ${spec.name}`,
              suppliedPublicKey: suppliedPk.compressedHex,
              expectedPublicKey: publicKey.compressedHex,
            },
            422
          );
        }
      }

      const msg = specialCanonicalMessage(slugRaw, handle, binding);
      const verified = await verifySignatureWithPublicKey(
        spec.curveId,
        0,
        publicKey,
        handle,
        sigRaw,
        msg
      );
      if (!verified.valid) {
        safeWaitUntil(c, recordFailedAttempt(c.env.DB, spec.curveId, "special_invalid_signature"));
        return c.json(
          {
            error: verified.error ?? "Signature verification failed",
            expectedMessage: verified.message,
            expectedPublicKey: verified.publicKey.compressedHex,
          },
          422
        );
      }

      const verifiedAtMs = Date.now();
      const telemetry = extractSubmitterTelemetry(c.req.raw);

      if (requiresSpecialOfflineValidation(slugRaw)) {
        const pendingResult = await recordPendingSpecialSubmission(c.env.DB, {
          slug: slugRaw,
          curveId: spec.curveId,
          handle,
          binding,
          signatureHex: verified.normalizedSignatureHex,
          publicKeyHex: verified.publicKey.compressedHex,
          submittedAtMs: verifiedAtMs,
          clientMeta,
          verifiedBy: verified.verifiedBy,
          telemetry,
        });

        if (pendingResult.status === "duplicate_handle") {
          safeWaitUntil(c, recordFailedAttempt(c.env.DB, spec.curveId, "special_duplicate_handle"));
          return c.json(
            {
              error: `Handle '${handle}' already has a verified signature for ${spec.name}`,
              existingId: pendingResult.existingId,
            },
            409
          );
        }
        if (pendingResult.status === "duplicate_signature") {
          safeWaitUntil(c, recordFailedAttempt(c.env.DB, spec.curveId, "special_duplicate_signature"));
          return c.json(
            {
              error: `Signature was already recorded for ${spec.name}`,
              existingId: pendingResult.existingId,
            },
            409
          );
        }
        if (pendingResult.status === "reused_nonce") {
          safeWaitUntil(c, recordFailedAttempt(c.env.DB, spec.curveId, "special_reused_nonce"));
          return c.json(
            {
              error: `Nonce reuse rejected: proof #${pendingResult.existingId} (${pendingResult.existingHandle}) already uses this r/R nonce commitment for ${spec.name}. Re-sign with a fresh nonce (e.g. RFC 6979 / RFC 8032).`,
              code: "reused_nonce",
              existingId: pendingResult.existingId,
              existingHandle: pendingResult.existingHandle,
            },
            409
          );
        }
        if (pendingResult.status === "pending_duplicate_handle") {
          safeWaitUntil(c, recordFailedAttempt(c.env.DB, spec.curveId, "pending_duplicate_handle"));
          return c.json(
            {
              error: `Handle '${handle}' already has a submission pending offline validation for ${spec.name} (receipt #${pendingResult.pendingId}).`,
              code: "pending_duplicate_handle",
              pendingId: pendingResult.pendingId,
            },
            409
          );
        }
        if (pendingResult.status === "pending_duplicate_signature") {
          safeWaitUntil(c, recordFailedAttempt(c.env.DB, spec.curveId, "pending_duplicate_signature"));
          return c.json(
            {
              error: `This signature is already queued for offline validation for ${spec.name} (receipt #${pendingResult.pendingId}).`,
              code: "pending_duplicate_signature",
              pendingId: pendingResult.pendingId,
            },
            409
          );
        }
        if (pendingResult.status === "pending_reused_nonce") {
          safeWaitUntil(c, recordFailedAttempt(c.env.DB, spec.curveId, "pending_reused_nonce"));
          return c.json(
            {
              error: `Nonce reuse rejected: pending receipt #${pendingResult.pendingId} already uses this r/R nonce commitment for ${spec.name}. Re-sign with a fresh nonce (e.g. RFC 6979 / RFC 8032).`,
              code: "pending_reused_nonce",
              pendingId: pendingResult.pendingId,
            },
            409
          );
        }

        console.warn(
          JSON.stringify({
            event: "PENDING_VALIDATION",
            kind: "special",
            pendingId: pendingResult.pendingId,
            slug: slugRaw,
            name: spec.name,
            curveId: spec.curveId,
            handle,
            submittedAtMs: verifiedAtMs,
          })
        );

        // Refresh anonymous pending count on /vault and homepage bar (never flip canary)
        await purgeSpecialSubmissionCaches(c, { slug: slugRaw });

        const quarantineLog = await appendQuarantineTlogLeaf(c.env.DB, {
          proofInput: {
            kind: "special",
            specialSlug: slugRaw,
            handle,
            binding,
            publicKeyHex: verified.publicKey.compressedHex,
            signatureHex: verified.normalizedSignatureHex,
          },
          utcDate: null,
          receivedAtMs: verifiedAtMs,
          solveMs: 0,
          pendingId: pendingResult.pendingId,
          nowMs: verifiedAtMs,
        });
        safeWaitUntil(c, triggerTlogSealIfDue(c.env, { respectSchedule: true }));

        const notifyOrigin = resolvePublicOrigin(c.env, new URL(c.req.url));
        safeWaitUntil(
          c,
          sendPendingValidationEmail(
            c.env.NOTIFY_EMAIL,
            {
              pendingId: pendingResult.pendingId,
              kind: "special",
              curveId: spec.curveId,
              specialSlug: slugRaw,
              round: null,
              utcDate: null,
              handle,
              submittedAtMs: verifiedAtMs,
              solveMs: null,
              computeMs: null,
              clientMeta,
              country: telemetry.country,
              colo: telemetry.colo,
              signatureFingerprintSha256: pendingResult.signatureFingerprintSha256,
            },
            {
              environment: c.env.ENVIRONMENT ?? "production",
              publicOrigin: notifyOrigin,
              enabled: c.env.NOTIFY_EMAIL_ENABLED !== "false",
              to: c.env.NOTIFY_EMAIL_TO,
            }
          )
        );

        return c.json(
          {
            ok: true,
            status: "pending_validation",
            receipt: {
              id: pendingResult.pendingId,
              kind: "special",
              slug: slugRaw,
              curveId: spec.curveId,
              handle,
              ...(binding ? { binding } : {}),
              verifiedAtMs,
              verifiedBy: verified.verifiedBy,
              signatureSha256: pendingResult.signatureFingerprintSha256,
              receiptToken: pendingResult.receiptToken,
              ...(quarantineLog
                ? {
                    quarantineLog: {
                      bucketKey: quarantineLog.bucketKey,
                      leafIndex: quarantineLog.leafIndex,
                      commitmentHex: quarantineLog.commitmentHex,
                      openingRandomizerHex: quarantineLog.randomizerHex,
                      leafHex: quarantineLog.leafHex,
                    },
                  }
                : {}),
            },
            message:
              `Signature passed server verification for ${spec.name}. Your submission timestamp is locked while undergoing independent offline verification.`,
          },
          202
        );
      }

      const writeResult = await recordSpecialSubmission(c.env.DB, {
        slug: slugRaw,
        curveId: spec.curveId,
        handle,
        binding,
        signatureHex: verified.normalizedSignatureHex,
        publicKeyHex: verified.publicKey.compressedHex,
        verifiedAtMs,
        clientMeta,
        verifiedBy: verified.verifiedBy,
      });

      if (writeResult.status === "duplicate_handle") {
        safeWaitUntil(c, recordFailedAttempt(c.env.DB, spec.curveId, "special_duplicate_handle"));
        return c.json(
          {
            error: `Handle '${handle}' already has a verified signature for ${spec.name}`,
            existingId: writeResult.existingId,
          },
          409
        );
      }
      if (writeResult.status === "duplicate_signature") {
        safeWaitUntil(c, recordFailedAttempt(c.env.DB, spec.curveId, "special_duplicate_signature"));
        return c.json(
          {
            error: `Signature was already recorded for ${spec.name}`,
            existingId: writeResult.existingId,
          },
          409
        );
      }
      if (writeResult.status === "reused_nonce") {
        safeWaitUntil(c, recordFailedAttempt(c.env.DB, spec.curveId, "special_reused_nonce"));
        return c.json(
          {
            error: `Nonce reuse rejected: proof #${writeResult.existingId} (${writeResult.existingHandle}) already uses this r/R nonce commitment for ${spec.name}. Re-sign with a fresh nonce (e.g. RFC 6979 / RFC 8032).`,
            code: "reused_nonce",
            existingId: writeResult.existingId,
            existingHandle: writeResult.existingHandle,
          },
          409
        );
      }

      console.error(
        JSON.stringify({
          event: "FAMOUS_KEY_BREACH",
          slug: slugRaw,
          name: spec.name,
          curveId: spec.curveId,
          proofId: writeResult.id,
          handle,
          verifiedAtMs,
        })
      );

      await purgeSpecialSubmissionCaches(c, {
        slug: slugRaw,
        proofId: writeResult.id,
      });

      const specialTlogLeaf = await appendPublicTlogLeaf(c.env.DB, {
        proofInput: {
          kind: "special",
          specialSlug: slugRaw,
          handle,
          binding,
          publicKeyHex: verified.publicKey.compressedHex,
          signatureHex: verified.normalizedSignatureHex,
        },
        utcDate: null,
        receivedAtMs: verifiedAtMs,
        solveMs: 0,
        specialSubmissionId: writeResult.id,
        nowMs: verifiedAtMs,
      });
      safeWaitUntil(c, triggerTlogSealIfDue(c.env, { respectSchedule: true }));

      const notifyOrigin = resolvePublicOrigin(c.env, new URL(c.req.url));
      safeWaitUntil(
        c,
        sendSpecialKeyBreachEmail(
          c.env.NOTIFY_EMAIL,
          {
            proofId: writeResult.id,
            slug: slugRaw,
            handle,
            verifiedAtMs,
            clientMeta,
            country: telemetry.country,
            colo: telemetry.colo,
          },
          {
            environment: c.env.ENVIRONMENT ?? "production",
            publicOrigin: notifyOrigin,
            enabled: c.env.NOTIFY_EMAIL_ENABLED !== "false",
            to: c.env.NOTIFY_EMAIL_TO,
          }
        )
      );

      const xConfig = extractXConfig(c.env, notifyOrigin);
      safeWaitUntil(
        c,
        queueSpecialKeyBreachXDraft(
          c.env.DB,
          xConfig,
          {
            slug: slugRaw,
            handle,
            proofId: writeResult.id,
          },
          xFetchFn
        )
      );

      return c.json(
        {
          ok: true,
          submission: {
            id: writeResult.id,
            slug: slugRaw,
            curveId: spec.curveId,
            handle,
            ...(binding ? { binding } : {}),
            signatureHex: verified.normalizedSignatureHex,
            publicKeyHex: verified.publicKey.compressedHex,
            verifiedAtMs,
            verifiedBy: verified.verifiedBy,
          },
          isFirstBreak: writeResult.isFirstBreak,
          ...(specialTlogLeaf
            ? {
                transparencyLog: {
                  bucketKey: specialTlogLeaf.bucketKey,
                  leafIndex: specialTlogLeaf.leafIndex,
                  contentHashHex: specialTlogLeaf.contentHashHex,
                },
              }
            : {}),
        },
        201
      );
    }
  );

  // ================= PRIVATE SUBMITTER RECEIPT POLLING =================

  app.get("/api/pending-status/:token", async (c) => {
    c.header("Cache-Control", "no-store");
    const rl = await checkEdgeRateLimit(
      c.env.SUBMIT_RATE_LIMITER,
      c.req.raw,
      "ecdlp:pending-status"
    );
    if (rl === "denied") {
      c.header("Retry-After", "60");
      return c.json({ error: "Rate limit exceeded. Try again in 60s." }, 429);
    }

    const token = (c.req.param("token") ?? "").trim();
    const status = await getPendingStatusByToken(c.env.DB, token);
    if (!status) {
      return c.json({ error: "Pending receipt not found" }, 404);
    }

    const quarantineOpening = await getQuarantineOpeningForPending(c.env.DB, status.pendingId);
    const publicOrigin = resolvePublicOrigin(c.env, new URL(c.req.url));
    return c.json({
      ok: true,
      ...status,
      ...(quarantineOpening
        ? {
            quarantineLog: {
              bucketKey: quarantineOpening.bucketKey,
              leafIndex: quarantineOpening.leafIndex,
              commitmentHex: quarantineOpening.commitmentHex,
              openingRandomizerHex: quarantineOpening.randomizerHex,
              sealedLandmarkIndex: quarantineOpening.sealedLandmarkIndex,
            },
          }
        : {}),
      canonicalUrl: status.canonicalPath ? `${publicOrigin}${status.canonicalPath}` : null,
    });
  });

  // ================= ORDERED TRANSPARENCY LOG API (CLAUSE 10, BETA) =================

  app.get("/api/tlog/status", async (c) => {
    const keypair = resolveTlogKeypair(c.env);
    const summary = await withD1ReadRetry("tlog:status", () =>
      getTlogStatusSummary(c.env.DB, keypair)
    );
    c.header("Cache-Control", "public, max-age=3, s-maxage=3, must-revalidate");
    return c.json(summary);
  });

  app.get("/api/tlog/landmarks", async (c) => {
    const rawLimit = Number(c.req.query("limit") ?? 30);
    const rawOffset = Number(c.req.query("offset") ?? 0);
    const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(100, Math.trunc(rawLimit))) : 30;
    const offset = Number.isFinite(rawOffset) ? Math.max(0, Math.trunc(rawOffset)) : 0;
    const list = await withD1ReadRetry(`tlog:landmarks:${limit}:${offset}`, () =>
      listTlogLandmarks(c.env.DB, { limit, offset })
    );
    c.header("Cache-Control", "public, max-age=3, s-maxage=3, must-revalidate");
    return c.json(list);
  });

  app.get("/api/tlog/ladder", async (c) => {
    const payload = await withD1ReadRetry("tlog:ladder:latest", () =>
      getTlogLandmarkPayload(c.env.DB)
    );
    if (!payload) {
      c.header("Cache-Control", "no-store");
      return c.json({ error: "No sealed transparency log landmarks yet" }, 404);
    }
    c.header("Cache-Control", "public, max-age=3, s-maxage=3, must-revalidate");
    return c.json(payload);
  });

  app.get("/api/tlog/ladder/:index", async (c) => {
    const idx = Number(c.req.param("index"));
    if (!Number.isInteger(idx) || idx < 0) {
      c.header("Cache-Control", "no-store");
      return c.json({ error: "Invalid landmark index" }, 400);
    }
    const payload = await withD1ReadRetry(`tlog:ladder:${idx}`, () =>
      getTlogLandmarkPayload(c.env.DB, idx)
    );
    if (!payload) {
      c.header("Cache-Control", "no-store");
      return c.json({ error: `Landmark #${idx} not found` }, 404);
    }
    c.header("Cache-Control", "public, max-age=30, s-maxage=300, must-revalidate");
    return c.json(payload);
  });

  app.get("/api/tlog/bucket/curve/:utcDate/:curveId", async (c) => {
    const utcDate = (c.req.param("utcDate") ?? "").trim();
    const curveId = (c.req.param("curveId") ?? "").trim().toLowerCase();
    if (!ISO_DATE_RE.test(utcDate) || !isCurveId(curveId)) {
      c.header("Cache-Control", "no-store");
      return c.json({ error: "Invalid utcDate or curveId" }, 400);
    }
    const rawLm = c.req.query("landmark");
    const lmIdx = rawLm !== undefined ? Number(rawLm) : undefined;
    if (lmIdx !== undefined && (!Number.isInteger(lmIdx) || lmIdx < 0)) {
      c.header("Cache-Control", "no-store");
      return c.json({ error: "Invalid landmark query parameter" }, 400);
    }
    const proof = await withD1ReadRetry(`tlog:bucket:curve:${utcDate}:${curveId}`, () =>
      getTlogBucketProof(c.env.DB, { scope: "curve", utcDate, curveId }, lmIdx)
    );
    if (!proof) {
      c.header("Cache-Control", "no-store");
      return c.json({ error: "Transparency log unavailable" }, 503);
    }
    c.header(
      "Cache-Control",
      lmIdx !== undefined
        ? "public, max-age=30, s-maxage=300, must-revalidate"
        : "public, max-age=3, s-maxage=3, must-revalidate"
    );
    return c.json(proof);
  });

  app.get("/api/tlog/bucket/vault/:slug", async (c) => {
    const slug = (c.req.param("slug") ?? "").trim().toLowerCase();
    if (!isSpecialKeySlug(slug)) {
      c.header("Cache-Control", "no-store");
      return c.json({ error: `Unknown Vault slug: '${slug}'` }, 404);
    }
    const rawLm = c.req.query("landmark");
    const lmIdx = rawLm !== undefined ? Number(rawLm) : undefined;
    if (lmIdx !== undefined && (!Number.isInteger(lmIdx) || lmIdx < 0)) {
      c.header("Cache-Control", "no-store");
      return c.json({ error: "Invalid landmark query parameter" }, 400);
    }
    const proof = await withD1ReadRetry(`tlog:bucket:vault:${slug}`, () =>
      getTlogBucketProof(c.env.DB, { scope: "vault", specialSlug: slug }, lmIdx)
    );
    if (!proof) {
      c.header("Cache-Control", "no-store");
      return c.json({ error: "Transparency log unavailable" }, 503);
    }
    c.header(
      "Cache-Control",
      lmIdx !== undefined
        ? "public, max-age=30, s-maxage=300, must-revalidate"
        : "public, max-age=3, s-maxage=3, must-revalidate"
    );
    return c.json(proof);
  });

  /**
   * Permissionless ingestion of externally signed timestamp attestations anchoring
   * a sealed Checkpoint's Signed Ladder. Verifies signature, Merkle path, and
   * commitment nonce before storing.
   */
  const handleExternalTimestampAnchor = async (c: Context<{ Bindings: Env }>) => {
    c.header("Cache-Control", "no-store");
    const rl = await checkEdgeRateLimit(
      c.env.SUBMIT_RATE_LIMITER,
      c.req.raw,
      "ecdlp:tlog-timestamp"
    );
    if (rl === "denied") {
      c.header("Retry-After", "60");
      return c.json({ error: "Rate limit exceeded. Try again in 60s." }, 429);
    }
    const idx = Number(c.req.param("index"));
    if (!Number.isInteger(idx) || idx < 0) {
      return c.json({ error: "Invalid landmark index" }, 400);
    }
    let body: Record<string, unknown>;
    try {
      const raw = await c.req.json();
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
        return c.json({ error: "Expected JSON object body" }, 400);
      }
      body = raw as Record<string, unknown>;
    } catch {
      return c.json({ error: "Malformed JSON body" }, 400);
    }

    const serverName = typeof body.server_name === "string" ? body.server_name : "";
    const serverPublicKeyHex =
      typeof body.server_public_key_hex === "string" ? body.server_public_key_hex : "";
    const requestPacketHex =
      typeof body.request_packet_hex === "string" ? body.request_packet_hex : "";
    const responsePacketHex =
      typeof body.response_packet_hex === "string" ? body.response_packet_hex : "";
    if (!serverPublicKeyHex || !requestPacketHex || !responsePacketHex) {
      return c.json(
        {
          error:
            "Missing required fields: server_public_key_hex, request_packet_hex, response_packet_hex",
        },
        400
      );
    }

    const res = await ingestExternalRoughtimeAnchor(c.env.DB, {
      landmarkIndex: idx,
      serverName,
      serverPublicKeyHex,
      requestPacketHex,
      responsePacketHex,
      nowMs: getNowMs(),
    });
    if (!res.ok) {
      return c.json({ error: res.error }, res.status as 400 | 404 | 422);
    }
    return c.json({ ok: true, landmarkIndex: idx, anchor: res.verified }, 201);
  };

  app.post("/api/tlog/landmark/:index/timestamp", handleExternalTimestampAnchor);
  app.post("/api/tlog/landmark/:index/roughtime", handleExternalTimestampAnchor);

  // ================= PROTECTED ADMIN API =================

  app.get("/api/admin/pending", async (c) => {
    const denied = await authorizeAdmin(c);
    if (denied) return denied;

    const statusParam = (c.req.query("status") || "pending_validation").trim();
    const allowedStatuses = new Set(["pending_validation", "approved", "rejected", "all"]);
    if (!allowedStatuses.has(statusParam)) {
      return c.json({ error: `Invalid status filter: ${statusParam}` }, 400);
    }
    const limitRaw = Number(c.req.query("limit") || 100);
    const limit = Math.min(200, Math.max(1, Number.isFinite(limitRaw) ? Math.floor(limitRaw) : 100));

    const result = await listAdminPendingValidations(c.env.DB, {
      status: statusParam as PendingStatus | "all",
      limit,
    });
    return c.json(result);
  });

  app.get("/api/admin/pending/:kind/:id/bundle", async (c) => {
    const denied = await authorizeAdmin(c);
    if (denied) return denied;

    const kindRaw = (c.req.param("kind") ?? "").trim().toLowerCase();
    if (kindRaw !== "curve" && kindRaw !== "special") {
      return c.json({ error: "Pending kind must be 'curve' or 'special'" }, 400);
    }
    const kind = kindRaw as PendingKind;
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id) || id < 1) {
      return c.json({ error: "Invalid pending validation ID" }, 400);
    }

    const row = await getPendingValidationById(c.env.DB, kind, id);
    if (!row) {
      return c.json({ error: `Pending validation #${id} (${kind}) not found` }, 404);
    }

    const publicOrigin = resolvePublicOrigin(c.env, new URL(c.req.url));
    const fingerprint = await computePendingSignatureFingerprint({
      kind: row.kind,
      curveId: row.curve_id,
      target: row.kind === "special" ? (row.special_slug ?? "") : (row.round ?? 0),
      handle: row.handle,
      binding: row.binding ?? null,
      publicKeyHex: row.public_key_hex,
      signatureHex: row.signature_hex,
    });
    const validationMeta = {
      status: row.status,
      pendingId: row.id,
      submittedAtUtc: new Date(row.submitted_at_ms).toISOString(),
      signatureFingerprintSha256: fingerprint,
    };

    if (kind === "curve") {
      if (!isCurveId(row.curve_id) || row.round === null || !row.utc_date || row.solve_ms === null) {
        return c.json({ error: "Corrupt pending curve record" }, 500);
      }
      const anchor = roundToUtcDateAnchor(row.round);
      if (!anchor) {
        return c.json({ error: `Invalid drand anchor round ${row.round}` }, 500);
      }
      const fetched = await fetchBeaconAndChallenge(
        c.env.DB,
        row.round,
        anchor.utcDate,
        anchor.beaconTimeSec,
        row.curve_id,
        derivePkFn,
        usePersistedChallenges
      );
      const bundle = buildCurveVerificationBundle({
        id: row.id,
        curveId: row.curve_id,
        round: row.round,
        handle: row.handle,
        binding: row.binding ?? null,
        signatureHex: row.signature_hex,
        verifiedAtMs: row.submitted_at_ms,
        solveMs: row.solve_ms,
        computeMs: row.compute_ms,
        clientMeta: row.client_meta,
        beacon: {
          round: fetched.beacon.round,
          utcDate: fetched.beacon.utcDate,
          beaconTimeSec: fetched.beacon.beaconTimeSec,
          randomnessHex: fetched.beacon.randomnessHex,
          signatureHex: fetched.beacon.signatureHex,
        },
        derivedPk: fetched.publicKey,
        publicOrigin,
        validation: validationMeta,
      });

      c.header("Content-Type", "application/json; charset=utf-8");
      c.header(
        "Content-Disposition",
        `attachment; filename="ecdlp-pending-curve-${row.id}-${row.curve_id}-${row.handle}.json"`
      );
      return c.body(JSON.stringify(bundle, null, 2));
    }

    if (!row.special_slug || !isSpecialKeySlug(row.special_slug)) {
      return c.json({ error: "Corrupt pending Vault record" }, 500);
    }
    const bundle = buildSpecialVerificationBundle({
      id: row.id,
      slug: row.special_slug,
      handle: row.handle,
      binding: row.binding ?? null,
      signatureHex: row.signature_hex,
      publicKeyHex: row.public_key_hex,
      verifiedAtMs: row.submitted_at_ms,
      clientMeta: row.client_meta,
      verifiedBy: row.verified_by,
      publicOrigin,
      validation: validationMeta,
    });

    c.header("Content-Type", "application/json; charset=utf-8");
    c.header(
      "Content-Disposition",
      `attachment; filename="ecdlp-pending-special-${row.id}-${row.special_slug}-${row.handle}.json"`
    );
    return c.body(JSON.stringify(bundle, null, 2));
  });

  app.post("/api/admin/pending/:kind/:id/approve", async (c) => {
    const denied = await authorizeAdmin(c);
    if (denied) return denied;

    const kindRaw = (c.req.param("kind") ?? "").trim().toLowerCase();
    if (kindRaw !== "curve" && kindRaw !== "special") {
      return c.json({ error: "Pending kind must be 'curve' or 'special'" }, 400);
    }
    const kind = kindRaw as PendingKind;
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id) || id < 1) {
      return c.json({ error: "Invalid pending validation ID" }, 400);
    }

    let reviewerNote: string | null = null;
    let expectedFingerprint: string | null = null;
    try {
      const raw = await c.req.json();
      if (raw && typeof raw === "object" && !Array.isArray(raw)) {
        const body = raw as Record<string, unknown>;
        if (typeof body.reviewerNote === "string" && body.reviewerNote.trim()) {
          reviewerNote = body.reviewerNote.trim().slice(0, 500);
        }
        if (typeof body.expectedFingerprint === "string" && body.expectedFingerprint.trim()) {
          expectedFingerprint = body.expectedFingerprint.trim().toLowerCase();
        }
      }
    } catch {
      // Body is optional
    }

    const row = await getPendingValidationById(c.env.DB, kind, id);
    if (!row) {
      return c.json({ error: `Pending validation #${id} (${kind}) not found` }, 404);
    }
    if (row.status !== "pending_validation") {
      return c.json(
        {
          error: `Pending validation #${id} was already ${row.status}`,
          status: row.status,
          acceptedSubmissionId: row.accepted_submission_id,
        },
        409
      );
    }

    const actualFingerprint = await computePendingSignatureFingerprint({
      kind: row.kind,
      curveId: row.curve_id,
      target: row.kind === "special" ? (row.special_slug ?? "") : (row.round ?? 0),
      handle: row.handle,
      binding: row.binding ?? null,
      publicKeyHex: row.public_key_hex,
      signatureHex: row.signature_hex,
    });
    if (expectedFingerprint && expectedFingerprint !== actualFingerprint) {
      return c.json(
        {
          error: "Signature fingerprint mismatch; reload /admin and re-verify before approving.",
          expectedFingerprint,
          actualFingerprint,
        },
        409
      );
    }

    const actorHint =
      (c.req.header("cf-ray") ? `ray:${c.req.header("cf-ray")!.slice(0, 32)}` : null) ??
      "admin-api";
    const notifyOrigin = resolvePublicOrigin(c.env, new URL(c.req.url));
    const xConfig = extractXConfig(c.env, notifyOrigin);

    if (kind === "curve") {
      if (!isCurveId(row.curve_id) || row.round === null || !row.utc_date || row.solve_ms === null) {
        return c.json({ error: "Corrupt pending curve record" }, 500);
      }
      const anchor = roundToUtcDateAnchor(row.round);
      if (!anchor) {
        return c.json({ error: `Invalid drand anchor round ${row.round}` }, 500);
      }

      // Defense-in-depth re-verification against authoritative public key before promoting
      const fetched = await fetchBeaconAndChallenge(
        c.env.DB,
        row.round,
        anchor.utcDate,
        anchor.beaconTimeSec,
        row.curve_id,
        derivePkFn,
        usePersistedChallenges
      );
      const recheckMessageOverride = row.binding
        ? canonicalMessage(row.curve_id, row.round, row.handle, row.binding)
        : undefined;
      const recheck = await verifySignatureWithPublicKey(
        row.curve_id,
        row.round,
        fetched.publicKey,
        row.handle,
        row.signature_hex,
        recheckMessageOverride
      );
      if (!recheck.valid) {
        return c.json(
          {
            error: `Defense-in-depth re-verification failed: ${recheck.error ?? "invalid signature"}. Reject this row instead of approving.`,
          },
          422
        );
      }

      const approved = await approvePendingCurveAtomically(c.env.DB, row, {
        reviewedBy: actorHint,
        reviewerNote,
      });

      if (approved.status === "already_processed") {
        return c.json(
          {
            error: `Pending validation #${id} was already ${approved.currentStatus}`,
            status: approved.currentStatus,
            acceptedSubmissionId: approved.acceptedSubmissionId,
          },
          409
        );
      }
      if (approved.status === "conflict") {
        return c.json({ error: approved.error }, 409);
      }

      if (approved.isProductionBreach) {
        console.error(
          JSON.stringify({
            event: "CANARY_BREACH",
            source: "admin_approve",
            pendingId: row.id,
            curveId: row.curve_id,
            submissionId: approved.submissionId,
            handle: row.handle,
            round: row.round,
            utcDate: row.utc_date,
            solveMs: row.solve_ms,
            verifiedAtMs: row.submitted_at_ms,
          })
        );
      }

      await purgeSubmissionCaches(c, {
        curveId: row.curve_id,
        round: row.round,
        handle: row.handle,
        submissionId: approved.submissionId,
        isProductionBreach: approved.isProductionBreach,
      });

      // Append public disclosure leaf (0x01) linked to its original HTTP 202 salted commitment (0x02)
      const disclosedLeaf = await appendPublicTlogLeaf(c.env.DB, {
        proofInput: {
          kind: "curve",
          curveId: row.curve_id,
          round: row.round,
          handle: row.handle,
          binding: row.binding ?? null,
          publicKeyHex: row.public_key_hex,
          signatureHex: row.signature_hex,
        },
        utcDate: row.utc_date,
        receivedAtMs: row.submitted_at_ms,
        solveMs: row.solve_ms,
        submissionId: approved.submissionId,
        pendingId: row.id,
        nowMs: getNowMs(),
      });
      safeWaitUntil(c, triggerTlogSealIfDue(c.env, { respectSchedule: false }));

      // Queue held X draft (`status: 'skipped'`) for deliberate 2-step manual broadcast in /admin
      const xResult = await maybePostSubmissionToX(
        c.env.DB,
        xConfig,
        {
          submissionId: approved.submissionId,
          curveId: row.curve_id,
          round: row.round,
          utcDate: row.utc_date,
          handle: row.handle,
          solveMs: row.solve_ms,
          computeMs: row.compute_ms,
          dailyRank: approved.dailyRank,
          isFirstBlood: approved.isFirstBlood,
          isFirstEver: approved.isFirstEver,
          isAllTimeRecord: approved.isAllTimeRecord,
          previousRecordSolveMs: approved.previousRecordSolveMs,
          isProductionBreach: approved.isProductionBreach,
        },
        xFetchFn
      );

      return c.json({
        ok: true,
        kind: "curve",
        pendingId: row.id,
        acceptedSubmissionId: approved.submissionId,
        canonicalUrl: `${notifyOrigin}/proof/${approved.submissionId}`,
        dailyRank: approved.dailyRank,
        isFirstBlood: approved.isFirstBlood,
        isFirstEver: approved.isFirstEver,
        isAllTimeRecord: approved.isAllTimeRecord,
        isProductionBreach: approved.isProductionBreach,
        ...(disclosedLeaf ? { transparencyLog: disclosedLeaf } : {}),
        xDraft: xResult,
      });
    }

    // Special (Vault) approval
    if (!row.special_slug || !isSpecialKeySlug(row.special_slug)) {
      return c.json({ error: "Corrupt pending Vault record" }, 500);
    }
    const spec = getSpecialKeySpec(row.special_slug);
    const publicKey = resolveSpecialPkFn(spec.slug);
    const msg = specialCanonicalMessage(spec.slug, row.handle, row.binding ?? null);
    const recheck = await verifySignatureWithPublicKey(
      spec.curveId,
      0,
      publicKey,
      row.handle,
      row.signature_hex,
      msg
    );
    if (!recheck.valid) {
      return c.json(
        {
          error: `Defense-in-depth Vault re-verification failed: ${recheck.error ?? "invalid signature"}. Reject this row instead of approving.`,
        },
        422
      );
    }

    const approved = await approvePendingSpecialAtomically(c.env.DB, row, {
      reviewedBy: actorHint,
      reviewerNote,
    });
    if (approved.status === "already_processed") {
      return c.json(
        {
          error: `Pending validation #${id} was already ${approved.currentStatus}`,
          status: approved.currentStatus,
          acceptedSubmissionId: approved.acceptedSubmissionId,
        },
        409
      );
    }
    if (approved.status === "conflict") {
      return c.json({ error: approved.error }, 409);
    }

    console.error(
      JSON.stringify({
        event: "FAMOUS_KEY_BREACH",
        source: "admin_approve",
        pendingId: row.id,
        slug: spec.slug,
        name: spec.name,
        curveId: spec.curveId,
        proofId: approved.proofId,
        handle: row.handle,
        verifiedAtMs: row.submitted_at_ms,
      })
    );

    await purgeSpecialSubmissionCaches(c, {
      slug: spec.slug,
      proofId: approved.proofId,
    });

    const disclosedSpecialLeaf = await appendPublicTlogLeaf(c.env.DB, {
      proofInput: {
        kind: "special",
        specialSlug: spec.slug,
        handle: row.handle,
        binding: row.binding ?? null,
        publicKeyHex: row.public_key_hex,
        signatureHex: row.signature_hex,
      },
      utcDate: null,
      receivedAtMs: row.submitted_at_ms,
      solveMs: 0,
      specialSubmissionId: approved.proofId,
      pendingId: row.id,
      nowMs: getNowMs(),
    });
    safeWaitUntil(c, triggerTlogSealIfDue(c.env, { respectSchedule: false }));

    const xResult = await queueSpecialKeyBreachXDraft(
      c.env.DB,
      xConfig,
      {
        slug: spec.slug,
        handle: row.handle,
        proofId: approved.proofId,
      },
      xFetchFn
    );

    return c.json({
      ok: true,
      kind: "special",
      pendingId: row.id,
      acceptedSubmissionId: approved.proofId,
      slug: spec.slug,
      canonicalUrl: `${notifyOrigin}/vault/${spec.slug}`,
      isFirstBreak: approved.isFirstBreak,
      isProductionBreach: true,
      ...(disclosedSpecialLeaf ? { transparencyLog: disclosedSpecialLeaf } : {}),
      xDraft: xResult,
    });
  });

  app.post("/api/admin/tlog/seal", async (c) => {
    const denied = await authorizeAdmin(c);
    if (denied) return denied;

    let forceIfEmpty = false;
    let respectSchedule = false;
    let enableTcpRoughtime = c.env.TLOG_ROUGHTIME_ENABLED === "true";
    try {
      const raw = await c.req.json();
      if (raw && typeof raw === "object" && !Array.isArray(raw)) {
        const body = raw as Record<string, unknown>;
        if (typeof body.forceIfEmpty === "boolean") forceIfEmpty = body.forceIfEmpty;
        if (typeof body.respectSchedule === "boolean") respectSchedule = body.respectSchedule;
        if (typeof body.enableTcpRoughtime === "boolean") {
          enableTcpRoughtime = body.enableTcpRoughtime;
        }
      }
    } catch {
      // Optional body
    }

    const keypair = resolveTlogKeypair(c.env);
    if (!keypair) {
      return c.json(
        { error: "Transparency log signing key (TLOG_MLDSA_SEED_HEX) is not configured" },
        503
      );
    }
    const result = await triggerTlogSealIfDue(c.env, {
      respectSchedule,
      forceIfEmpty,
      enableTcpRoughtime,
    });
    if (!result) {
      return c.json({ error: "Unable to fetch verified drand quicknet beacon for sealing" }, 503);
    }
    return c.json({ ok: true, result });
  });

  app.post("/api/admin/pending/:kind/:id/reject", async (c) => {
    const denied = await authorizeAdmin(c);
    if (denied) return denied;

    const kindRaw = (c.req.param("kind") ?? "").trim().toLowerCase();
    if (kindRaw !== "curve" && kindRaw !== "special") {
      return c.json({ error: "Pending kind must be 'curve' or 'special'" }, 400);
    }
    const kind = kindRaw as PendingKind;
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id) || id < 1) {
      return c.json({ error: "Invalid pending validation ID" }, 400);
    }

    let reviewerNote: string | null = null;
    try {
      const raw = await c.req.json();
      if (raw && typeof raw === "object" && !Array.isArray(raw)) {
        const body = raw as Record<string, unknown>;
        if (typeof body.reviewerNote === "string" && body.reviewerNote.trim()) {
          reviewerNote = body.reviewerNote.trim().slice(0, 500);
        }
      }
    } catch {
      // Body is optional
    }

    const actorHint =
      (c.req.header("cf-ray") ? `ray:${c.req.header("cf-ray")!.slice(0, 32)}` : null) ??
      "admin-api";

    const result = await rejectPendingValidation(c.env.DB, kind, id, {
      reviewedBy: actorHint,
      reviewerNote,
    });

    if (result.status === "not_found") {
      return c.json({ error: `Pending validation #${id} (${kind}) not found` }, 404);
    }
    if (result.status === "already_processed") {
      return c.json(
        {
          error: `Pending validation #${id} was already ${result.currentStatus}`,
          status: result.currentStatus,
        },
        409
      );
    }

    if (result.row.kind === "curve" && isCurveId(result.row.curve_id) && result.row.round) {
      await purgeSubmissionCaches(c, {
        curveId: result.row.curve_id,
        round: result.row.round,
        isProductionBreach: false,
      });
    } else if (result.row.kind === "special" && result.row.special_slug) {
      await purgeSpecialSubmissionCaches(c, { slug: result.row.special_slug });
    }

    return c.json({
      ok: true,
      kind,
      pendingId: id,
      status: "rejected",
      reviewerNote,
    });
  });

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
      handle: deleted.handle,
      submissionId: deleted.id,
      isProductionBreach: deleted.isProductionCurve,
    });

    return c.json({ ok: true, deletedId: id });
  });

  app.post("/api/admin/cache/purge", async (c) => {
    const denied = await authorizeAdmin(c);
    if (denied) return denied;

    let purged = false;
    try {
      const cacheCtx = (c.executionCtx as ExecutionContext | undefined)?.cache;
      if (cacheCtx) {
        const res = await cacheCtx.purge({ purgeEverything: true });
        purged = res ? res.success !== false : true;
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!msg.includes("no ExecutionContext")) {
        console.error(JSON.stringify({ event: "admin_cache_purge_error", error: msg }));
        return c.json({ ok: false, error: "Cache purge failed" }, 500);
      }
    }
    return c.json({ ok: true, purged });
  });

  app.get("/api/admin/x/posts", async (c) => {
    const denied = await authorizeAdmin(c);
    if (denied) return denied;

    const limitRaw = Number(c.req.query("limit") || 50);
    const limit = Math.min(200, Math.max(1, Number.isFinite(limitRaw) ? Math.floor(limitRaw) : 50));
    const publicOrigin = resolvePublicOrigin(c.env, new URL(c.req.url));
    const xConfig = extractXConfig(c.env, publicOrigin);

    const nowMs = getNowMs();
    const today = todayUtcDate(nowMs);
    const tomorrow = new Date(`${today}T00:00:00Z`);
    tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
    const nextUtcDate = tomorrow.toISOString().slice(0, 10);

    const [posts, monthlyPostedCount, unsolvedCurveIds, nextUnsolvedCurveIds, authStatus] =
      await Promise.all([
        listRecentXPosts(c.env.DB, limit),
        countPostedXPostsLast30Days(c.env.DB),
        getUnsolvedNonBrowserCurves(c.env.DB, today),
        getUnsolvedNonBrowserCurves(c.env.DB, nextUtcDate),
        resolveXAuthStatus(c.env.DB, xConfig),
      ]);

    const upcomingDraft = composeUpcomingChallengeDraft({
      unsolvedCurveIds: nextUnsolvedCurveIds,
      publicOrigin,
      nowMs,
    });

    return c.json({
      config: {
        enabled: xConfig.enabled,
        credentialsConfigured: authStatus.configured,
        authMode: authStatus.authMode,
        tokenExpiresAtMs: authStatus.tokenExpiresAtMs,
        environment: xConfig.environment,
        handle: xConfig.handle,
      },
      monthlyPostedCount,
      monthlyLimit: X_FREE_TIER_MONTHLY_LIMIT,
      unsolvedCurves: unsolvedCurveIds.map((id) => {
        const meta = getCurveMeta(id);
        return {
          id,
          displayName: meta.displayName,
          belowProductionLine: meta.belowProductionLine,
        };
      }),
      upcomingDraft,
      posts,
    });
  });

  app.post("/api/admin/x/post", async (c) => {
    const denied = await authorizeAdmin(c);
    if (denied) return denied;

    let body: {
      text?: unknown;
      kind?: unknown;
      dryRun?: unknown;
      retryPostId?: unknown;
    };
    try {
      body = (await c.req.json()) as typeof body;
    } catch {
      return c.json({ error: "Invalid JSON body" }, 400);
    }

    const publicOrigin = resolvePublicOrigin(c.env, new URL(c.req.url));
    const xConfig = extractXConfig(c.env, publicOrigin);

    if (body.retryPostId !== undefined) {
      const postId = Number(body.retryPostId);
      if (!Number.isInteger(postId) || postId < 1) {
        return c.json({ error: "Invalid retryPostId" }, 400);
      }
      const retried = await retryXPostById(c.env.DB, xConfig, postId, xFetchFn);
      if (!retried.ok) {
        return c.json({ error: retried.error }, retried.status);
      }
      return c.json({ ok: true, post: retried.post });
    }

    const rawText = typeof body.text === "string" ? body.text.trim() : "";
    if (!rawText) {
      return c.json({ error: "Post text is required" }, 400);
    }
    const weightedLength = xWeightedLength(rawText);
    if (weightedLength > X_MAX_WEIGHTED_CHARS) {
      return c.json(
        {
          error: `Post exceeds X character limit (${weightedLength}/${X_MAX_WEIGHTED_CHARS} weighted chars)`,
          weightedLength,
        },
        400
      );
    }

    const authStatus = await resolveXAuthStatus(c.env.DB, xConfig);

    const dryRun = body.dryRun === true;
    if (dryRun) {
      return c.json({
        ok: true,
        dryRun: true,
        text: rawText,
        weightedLength,
        wouldPostLive: xConfig.enabled && authStatus.configured,
      });
    }

    if (!xConfig.enabled) {
      return c.json(
        {
          error: `X posting is disabled in ${xConfig.environment} (set X_POSTING_ENABLED="true" to publish).`,
        },
        400
      );
    }
    if (!authStatus.configured) {
      return c.json(
        {
          error:
            "Missing X credentials (OAuth 2.0 client/token or OAuth 1.0a secrets).",
        },
        400
      );
    }

    const kind = body.kind === "daily_drop" ? "daily_drop" : "upcoming";
    const randSuffix = Math.random().toString(36).slice(2, 8);
    const dedupeKey = `${kind}:manual:${Date.now()}:${randSuffix}`;
    const result = await dispatchXPost(
      c.env.DB,
      xConfig,
      {
        dedupeKey,
        kind,
        text: rawText,
      },
      xFetchFn
    );

    if (result.outcome === "failed") {
      return c.json({ ok: false, error: result.error ?? "X post failed", result }, 502);
    }
    return c.json({ ok: true, result }, 201);
  });

  // Explicit crawler isolation for staging (intercepted via env.staging.assets.run_worker_first)
  app.get("/robots.txt", async (c) => {
    const reqUrl = new URL(c.req.url);
    if (isStagingEnv(c.env, reqUrl)) {
      c.header("Cache-Control", "public, max-age=300");
      c.header("X-Robots-Tag", "noindex, nofollow");
      return c.text("User-agent: *\nDisallow: /\n", 200);
    }
    if (c.env.ASSETS) {
      return c.env.ASSETS.fetch(c.req.raw);
    }
    return c.text("Not Found", 404);
  });

  app.get("/sitemap.xml", (c) => {
    const reqUrl = new URL(c.req.url);
    if (isStagingEnv(c.env, reqUrl)) {
      c.header("Cache-Control", "no-store");
      c.header("X-Robots-Tag", "noindex, nofollow");
      return c.text("Not Found", 404);
    }
    const nowMs = getNowMs();
    const today = todayUtcDate(nowMs);
    const origin = resolvePublicOrigin(c.env, reqUrl);
    const sMaxAge = Math.min(3600, secUntilNextUtcMidnight(nowMs));
    c.header("Content-Type", "application/xml; charset=utf-8");
    c.header("X-Content-Type-Options", "nosniff");
    c.header("Cache-Control", `public, max-age=0, s-maxage=${sMaxAge}, must-revalidate`);
    return c.body(buildSitemapXml(origin, today), 200);
  });

  app.get("/llms.txt", (c) => {
    const reqUrl = new URL(c.req.url);
    const staging = isStagingEnv(c.env, reqUrl);
    const nowMs = getNowMs();
    const today = todayUtcDate(nowMs);
    const origin = resolvePublicOrigin(c.env, reqUrl);
    c.header("Content-Type", "text/plain; charset=utf-8");
    c.header("X-Content-Type-Options", "nosniff");
    if (staging) {
      c.header("Cache-Control", "no-store");
      c.header("X-Robots-Tag", "noindex, nofollow");
    } else {
      const sMaxAge = Math.min(3600, secUntilNextUtcMidnight(nowMs));
      c.header("Cache-Control", `public, max-age=0, s-maxage=${sMaxAge}, must-revalidate`);
    }
    return c.body(buildLlmsTxt(origin, today, ignoreStartDate || staging), 200);
  });

  app.get("/llms-full.txt", (c) => {
    const reqUrl = new URL(c.req.url);
    const staging = isStagingEnv(c.env, reqUrl);
    const nowMs = getNowMs();
    const today = todayUtcDate(nowMs);
    const origin = resolvePublicOrigin(c.env, reqUrl);
    c.header("Content-Type", "text/plain; charset=utf-8");
    c.header("X-Content-Type-Options", "nosniff");
    if (staging) {
      c.header("Cache-Control", "no-store");
      c.header("X-Robots-Tag", "noindex, nofollow");
    } else {
      const sMaxAge = Math.min(3600, secUntilNextUtcMidnight(nowMs));
      c.header("Cache-Control", `public, max-age=0, s-maxage=${sMaxAge}, must-revalidate`);
    }
    return c.body(buildLlmsFullTxt(origin, today, ignoreStartDate || staging), 200);
  });

  // Atom 1.0 feed for verified records, daily first solves, >=64-bit breaks, and canary alerts
  const feedPaths = ["/feed.xml", "/atom.xml", "/rss.xml", "/feed", "/feed/", "/rss"];
  for (const feedPath of feedPaths) {
    app.get(feedPath, async (c) => {
      const reqUrl = new URL(c.req.url);
      const origin = resolvePublicOrigin(c.env, reqUrl);
      const staging = isStagingEnv(c.env, reqUrl);
      const items = await getRecentFeedItems(
        c.env.DB,
        30,
        getToday(),
        ignoreStartDate || staging
      );
      const latestMs =
        items.length > 0 ? items[0].verifiedAtMs : Date.now();
      const updatedIso = new Date(latestMs).toISOString();

      const entriesXml = items
        .map((item) => {
          const meta = getCurveMeta(item.curveId);
          const tag = item.isProductionBreach
            ? "[CANARY BREACH] "
            : item.isAllTimeRecord
              ? "[Record] "
              : item.isFirstEver
                ? "[First Ever] "
                : item.isFirstBlood
                  ? "[First Today] "
                  : "";
          const computePart =
            item.computeMs !== null
              ? ` (self-reported compute ${formatExactDurationMs(item.computeMs)})`
              : "";
          const title = `${tag}${meta.displayName} broken by ${item.handle} in ${formatDurationMs(item.solveMs)}${computePart}`;
          const link = `${origin}/proof/${item.id}`;
          const publishedIso = new Date(item.verifiedAtMs).toISOString();
          const summaryParts = [
            `Verified proof #${item.id} on ${meta.displayName} (${item.utcDate} UTC, drand round #${item.round}).`,
            `Handle: ${item.handle}.`,
            `Elapsed since 00:00 UTC drop: ${formatDurationMs(item.solveMs)}.`,
          ];
          if (item.computeMs !== null) {
            summaryParts.push(`Self-reported compute: ${formatExactDurationMs(item.computeMs)}.`);
          }
          if (item.clientMeta) {
            summaryParts.push(`Solver: ${item.clientMeta}.`);
          }
          summaryParts.push(`Offline JSON bundle: ${origin}/api/proof/${item.id}/bundle`);

          return [
            "  <entry>",
            `    <id>tag:ecdlp.live,${item.utcDate}:proof-${item.id}</id>`,
            `    <title>${escapeXml(title)}</title>`,
            `    <link href="${escapeXml(link)}" rel="alternate" type="text/html" />`,
            `    <updated>${publishedIso}</updated>`,
            `    <published>${publishedIso}</published>`,
            `    <author><name>${escapeXml(item.handle)}</name></author>`,
            `    <category term="${escapeXml(item.curveId)}" label="${escapeXml(meta.displayName)}" />`,
            `    <summary type="text">${escapeXml(summaryParts.join(" "))}</summary>`,
            "  </entry>",
          ].join("\n");
        })
        .join("\n");

      const xml = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<feed xmlns="http://www.w3.org/2005/Atom">',
        `  <id>${escapeXml(origin)}/feed.xml</id>`,
        `  <title>${staging ? "[STAGING] " : ""}ecdlp.live | Verified Breaks, Records &amp; Canary Alerts</title>`,
        "  <subtitle>Daily first solves, all-time records, >=64-bit breaks, and cryptographic canary alerts from ecdlp.live.</subtitle>",
        `  <link href="${escapeXml(origin)}/feed.xml" rel="self" type="application/atom+xml" />`,
        `  <link href="${escapeXml(origin)}/" rel="alternate" type="text/html" />`,
        `  <updated>${updatedIso}</updated>`,
        entriesXml,
        "</feed>",
        "",
      ].join("\n");

      c.header("Content-Type", "application/atom+xml; charset=utf-8");
      c.header("X-Content-Type-Options", "nosniff");
      if (staging) {
        c.header("Cache-Control", "no-store");
        c.header("X-Robots-Tag", "noindex, nofollow");
      } else {
        c.header("Cache-Control", "public, max-age=60, s-maxage=180");
      }
      return c.body(xml, 200);
    });
  }

  // Explicit JSON 404 for unknown /api/* routes (never fall through to 200 SPA HTML)
  app.all("/api/*", (c) => {
    c.header("Cache-Control", "no-store");
    return c.json({ error: `Unknown API route: ${c.req.method} ${c.req.path}` }, 404);
  });

  // Permanent edge 301 redirects from legacy /famous* and /special* URLs to canonical /vault*
  for (const legacyIndex of ["/famous", "/famous/", "/special", "/special/"]) {
    app.get(legacyIndex, (c) => {
      const reqUrl = new URL(c.req.url);
      return c.redirect(`/vault${reqUrl.search}`, 301);
    });
  }
  for (const legacySlugPattern of ["/famous/:slug", "/special/:slug"]) {
    app.get(legacySlugPattern, (c) => {
      const reqUrl = new URL(c.req.url);
      const slug = encodeURIComponent(c.req.param("slug") ?? "");
      return c.redirect(`/vault/${slug}${reqUrl.search}`, 301);
    });
  }

  const STATIC_ASSET_EXT_RE =
    /\.(?:js|mjs|cjs|css|wasm|map|png|jpe?g|gif|webp|avif|ico|svg|woff2?|ttf|otf|eot|json|txt|xml|webmanifest)$/i;

  app.all("*", async (c) => {
    const reqUrl = new URL(c.req.url);

    // With `not_found_handling: "none"`, existing files in ./dist are served directly by
    // Cloudflare Assets. Any /assets/* or static file path reaching the Worker does not exist
    // (e.g. a rotated JS chunk hash from an older deploy) and must return a non-cacheable 404
    // rather than 200 text/html stamped with immutable cache headers.
    if (reqUrl.pathname.startsWith("/assets/") || STATIC_ASSET_EXT_RE.test(reqUrl.pathname)) {
      c.header("Cache-Control", "no-store");
      c.header("X-Content-Type-Options", "nosniff");
      return c.text("Not Found", 404);
    }

    if (c.req.method !== "GET" && c.req.method !== "HEAD") {
      c.header("Allow", "GET, HEAD");
      c.header("Cache-Control", "no-store");
      return c.text("Method Not Allowed", 405);
    }

    if (c.env.ASSETS) {
      // Fetch root "/" (resolves to dist/index.html with 200 OK + _headers security headers,
      // avoiding the 307 redirect on /index.html). Omit conditional request headers so
      // HTMLRewriter always receives the full 200 HTML shell rather than an empty 304 body.
      const shellUrl = new URL("/", reqUrl.origin);
      const assetRes = await c.env.ASSETS.fetch(
        new Request(shellUrl.toString(), {
          method: c.req.method === "HEAD" ? "HEAD" : "GET",
        })
      );
      const contentType = assetRes.headers.get("content-type") ?? "";
      if (c.req.method === "GET" && contentType.includes("text/html")) {
        const staging = isStagingEnv(c.env, reqUrl);
        const solar = resolveSolarThemeFromRequest(c.req.raw);
        const today = getToday();
        let routeMeta = null;
        try {
          routeMeta = await resolveRouteMetaTags(reqUrl, c.env.DB, {
            publicOrigin: resolvePublicOrigin(c.env, reqUrl),
            isStaging: staging,
            twitterHandle: c.env.X_ACCOUNT_HANDLE ?? null,
            todayDate: today,
          });
        } catch {
          // Fall back gracefully to default HTML metadata if D1 lookup fails
        }
        const rewritten = rewriteHtmlWithMeta(
          assetRes,
          routeMeta,
          solar,
          today,
          ignoreStartDate || staging
        );
        const headers = new Headers(rewritten.headers);
        // Rewritten HTML varies per visitor's IP solar phase, so drop static ETag and prevent shared caching
        headers.delete("etag");
        headers.set("Cache-Control", "private, no-store");
        headers.set("Vary", "CF-Connecting-IP");
        if (staging) {
          headers.set("X-Robots-Tag", "noindex, nofollow");
        }
        return new Response(rewritten.body, {
          status: rewritten.status,
          statusText: rewritten.statusText,
          headers,
        });
      }

      const headers = new Headers(assetRes.headers);
      headers.set("Cache-Control", "private, no-store");
      headers.set("Vary", "CF-Connecting-IP");
      if (isStagingEnv(c.env, reqUrl)) {
        headers.set("X-Robots-Tag", "noindex, nofollow");
      }
      return new Response(assetRes.body, {
        status: assetRes.status,
        statusText: assetRes.statusText,
        headers,
      });
    }
    return c.text("Not Found", 404);
  });

  return app;
}

/**
 * Early-wake window for the scheduled daily cron (5 minutes before 00:00 UTC).
 * Scheduling at `58 23 * * *` avoids Cloudflare's global `0 0 * * *` midnight stampede
 * (which previously delayed `daily_drop` by ~35 seconds) while giving the Worker plenty
 * of headroom to wake early and sleep at 0ms CPU until the exact drand round drops.
 */
export const SCHEDULED_EARLY_WAKE_WINDOW_MS = 5 * 60_000;
const SCHEDULED_MAX_WAIT_MS = SCHEDULED_EARLY_WAKE_WINDOW_MS + 10_000;
const SCHEDULED_BEACON_READY_OFFSET_MS = 250;
const SCHEDULED_BEACON_RETRY_DELAYS_MS = [400, 800, 1200, 2000] as const;

/**
 * Resolves which UTC challenge date a scheduled cron invocation should materialize.
 * If invoked within `earlyWindowMs` before 00:00 UTC (e.g. `23:58 UTC` or an early-firing
 * midnight cron at `23:59:59 UTC`), targets the upcoming UTC day rather than yesterday.
 */
export function resolveScheduledTargetUtcDate(
  nowMs: number = Date.now(),
  earlyWindowMs: number = SCHEDULED_EARLY_WAKE_WINDOW_MS
): string {
  const curDate = todayUtcDate(nowMs);
  const [y, m, d] = curDate.split("-").map(Number);
  const nextMidnightMs = Date.UTC(y, m - 1, d + 1);
  if (nextMidnightMs - nowMs <= earlyWindowMs) {
    return todayUtcDate(nextMidnightMs);
  }
  return curDate;
}

/**
 * Daily scheduled maintenance (primary `58 23 * * *` early wake + idempotent `2 0 * * *` fallback):
 * 1. Resolves the target UTC day (advancing to the upcoming day when woken early before 00:00 UTC)
 *    and sleeps cleanly at 0ms CPU until `anchor.beaconTimeSec + 250ms`.
 * 2. Fetches (with short retry backoff at midnight), BLS12-381 verifies, and materializes the
 *    drand beacon + all 32 daily_challenges keys.
 * 3. Immediately dispatches the daily challenge drop announcement to X (idempotent per UTC date).
 * 4. Prunes submitter network forensics older than 90 days without touching public proof records.
 */
export async function runDailyScheduledMaintenance(
  env: Env,
  controller?: Pick<ScheduledController, "scheduledTime" | "cron">,
  opts?: {
    xFetchFn?: typeof fetch;
    nowFn?: () => number;
    sleepFn?: (ms: number) => Promise<void>;
    fetchBeaconFn?: typeof fetchAndVerifyDailyBeacon;
    derivePublicKeyFn?: typeof derivePublicKey;
  }
): Promise<{
  round: number;
  utcDate: string;
  materializedCurves: number;
  prunedForensics: number;
  xDropOutcome: string;
  waitedMs: number;
  beaconAttempts: number;
}> {
  const nowFn = opts?.nowFn ?? Date.now;
  const sleepFn =
    opts?.sleepFn ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const fetchBeaconFn = opts?.fetchBeaconFn ?? fetchAndVerifyDailyBeacon;
  const derivePkFn = opts?.derivePublicKeyFn ?? derivePublicKey;

  const targetUtcDate = resolveScheduledTargetUtcDate(nowFn());
  const anchor = dailyAnchorForDate(targetUtcDate);

  const rawWaitMs = Math.max(
    0,
    anchor.beaconTimeSec * 1000 + SCHEDULED_BEACON_READY_OFFSET_MS - nowFn()
  );
  const waitedMs = rawWaitMs > 0 && rawWaitMs <= SCHEDULED_MAX_WAIT_MS ? rawWaitMs : 0;
  if (waitedMs > 0) {
    await sleepFn(waitedMs);
  }

  let beacon: Awaited<ReturnType<typeof fetchAndVerifyDailyBeacon>> | null = null;
  let beaconAttempts = 0;
  let lastBeaconErr: unknown = null;
  const maxAttempts = SCHEDULED_BEACON_RETRY_DELAYS_MS.length + 1;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    beaconAttempts = attempt;
    try {
      beacon = await fetchBeaconFn(
        env.DB,
        anchor.round,
        anchor.utcDate,
        anchor.beaconTimeSec
      );
      break;
    } catch (err) {
      lastBeaconErr = err;
      if (attempt < maxAttempts) {
        await sleepFn(SCHEDULED_BEACON_RETRY_DELAYS_MS[attempt - 1]);
      }
    }
  }
  if (!beacon) {
    throw lastBeaconErr instanceof Error
      ? lastBeaconErr
      : new Error(`Failed to fetch drand beacon round ${anchor.round}`);
  }

  const challenges = await ensureDailyChallenges(
    env.DB,
    beacon,
    derivePkFn,
    true,
    isStagingEnv(env)
  );

  const publicOrigin = (env.PUBLIC_ORIGIN ?? "https://ecdlp.live").replace(/\/+$/, "");
  const xConfig = extractXConfig(env, publicOrigin);
  let xDropOutcome = "skipped";
  try {
    const dropRes = await maybePostDailyDropToX(
      env.DB,
      xConfig,
      { utcDate: anchor.utcDate, round: beacon.round },
      opts?.xFetchFn ?? fetch
    );
    xDropOutcome = dropRes.outcome;
  } catch (err) {
    xDropOutcome = "failed";
    console.error(
      JSON.stringify({
        event: "cron_x_drop_error",
        utcDate: anchor.utcDate,
        error: err instanceof Error ? err.message : String(err),
      })
    );
  }

  const prunedForensics = await pruneAgedForensics(env.DB, 90);

  console.log(
    JSON.stringify({
      event: "cron_daily_hygiene",
      cron: controller?.cron ?? "manual",
      utcDate: anchor.utcDate,
      round: beacon.round,
      waitedMs,
      beaconAttempts,
      materializedCurves: challenges.size,
      prunedForensics,
      xDropOutcome,
    })
  );

  return {
    round: beacon.round,
    utcDate: anchor.utcDate,
    materializedCurves: challenges.size,
    prunedForensics,
    xDropOutcome,
    waitedMs,
    beaconAttempts,
  };
}

export const CRON_REMINDER_1H = "0 23 * * *";
export const CRON_REMINDER_10M = "50 23 * * *";
export const CRON_TLOG_SWEEP = "*/5 * * * *";

export async function runTlogSweepCron(
  env: Env,
  controller?: Pick<ScheduledController, "scheduledTime" | "cron">,
  opts?: { nowFn?: () => number; tlogSeedHex?: string }
) {
  const seed = opts?.tlogSeedHex?.trim() || env.TLOG_MLDSA_SEED_HEX?.trim();
  if (!seed || !/^[0-9a-fA-F]{64}$/.test(seed)) {
    return { status: "skipped_unconfigured" as const };
  }
  const nowMs = opts?.nowFn ? opts.nowFn() : Date.now();
  const keypair = deriveMtlKeypairFromSeedHex(seed);
  const drandBeacon = await fetchVerifiedLiveQuicknetBeacon(env.DB, nowMs);
  if (!drandBeacon) {
    return { status: "skipped_no_beacon" as const };
  }
  const result = await sealTransparencyLandmark(env.DB, {
    keypair,
    drandBeacon,
    nowMs,
    respectSchedule: true,
    forceIfEmpty: false,
    enableTcpRoughtime: env.TLOG_ROUGHTIME_ENABLED === "true",
  });
  if (result.status === "sealed") {
    console.log(
      JSON.stringify({
        event: "cron_tlog_seal",
        cron: controller?.cron ?? "manual",
        landmarkIndex: result.landmarkIndex,
        slotKey: result.slotKey,
        sealedLeafCount: result.sealedLeafCount,
        totalLeafCount: result.totalLeafCount,
        roughtimeAnchored: result.roughtimeAnchored,
      })
    );
  }
  return result;
}

/**
 * Dispatches scheduled pre-announcement reminder tweets (1h at 23:00 UTC and 10m at 23:50 UTC)
 * before the 00:00 UTC daily challenge drop. Strictly idempotent per `(lead, nextUtcDate)`.
 */
export async function runUpcomingReminderCron(
  env: Env,
  lead: UpcomingReminderLead,
  controller?: Pick<ScheduledController, "scheduledTime" | "cron">,
  opts?: {
    xFetchFn?: typeof fetch;
    nowFn?: () => number;
  }
): Promise<{
  lead: UpcomingReminderLead;
  nextUtcDate: string;
  round: number;
  xOutcome: string;
  text: string;
}> {
  const nowFn = opts?.nowFn ?? Date.now;
  const nextUtcDate = resolveNextUtcDate(nowFn());
  const nextAnchor = dailyAnchorForDate(nextUtcDate);
  const publicOrigin = (env.PUBLIC_ORIGIN ?? "https://ecdlp.live").replace(/\/+$/, "");
  const xConfig = extractXConfig(env, publicOrigin);

  let xOutcome = "skipped";
  let text = "";
  try {
    const res = await maybePostUpcomingReminderToX(
      env.DB,
      xConfig,
      { nextUtcDate, lead },
      opts?.xFetchFn ?? fetch
    );
    xOutcome = res.outcome;
    text = res.text;
  } catch (err) {
    xOutcome = "failed";
    console.error(
      JSON.stringify({
        event: "cron_upcoming_reminder_error",
        lead,
        nextUtcDate,
        error: err instanceof Error ? err.message : String(err),
      })
    );
  }

  console.log(
    JSON.stringify({
      event: "cron_upcoming_reminder",
      cron: controller?.cron ?? "manual",
      lead,
      nextUtcDate,
      round: nextAnchor.round,
      xOutcome,
    })
  );

  return {
    lead,
    nextUtcDate,
    round: nextAnchor.round,
    xOutcome,
    text,
  };
}

const app = createApp();

export default {
  fetch: app.fetch,
  async scheduled(controller: ScheduledController, env: Env, ctx: ExecutionContext) {
    if (controller.cron === CRON_REMINDER_1H) {
      ctx.waitUntil(runUpcomingReminderCron(env, "1h", controller));
      return;
    }
    if (controller.cron === CRON_REMINDER_10M) {
      ctx.waitUntil(runUpcomingReminderCron(env, "10m", controller));
      return;
    }
    if (controller.cron === CRON_TLOG_SWEEP) {
      ctx.waitUntil(runTlogSweepCron(env, controller));
      return;
    }
    ctx.waitUntil(
      (async () => {
        await runDailyScheduledMaintenance(env, controller);
        await runTlogSweepCron(env, controller);
      })()
    );
  },
} satisfies ExportedHandler<Env>;
