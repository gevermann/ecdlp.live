import {
  ALL_CURVES,
  dailyAnchorForDate,
  DRAND_QUICKNET,
  getActiveCurves,
  getActivePairingCurves,
  getActivePrimeCurves,
  getCurveMeta,
  isCurveActiveOnDate,
  OFFLINE_VALIDATION_MIN_SECURITY_BITS,
  todayUtcDate,
  type CurveId,
} from "./curves";
import { getSpecialKeySpec, type SpecialKeySlug } from "./specialKeys";
import {
  buildSubmissionTemplateVars,
  DAILY_DROP_MILESTONE_TEMPLATES,
  DAILY_DROP_STANDARD_TEMPLATES,
  formatXHandleMention,
  isMilestoneChallengeNumber,
  selectSubmissionTemplatePool,
  UPCOMING_10M_TEMPLATES,
  UPCOMING_DROP_TEMPLATES,
} from "./socialTemplates";
import type { DbClient } from "./db/types";
import type { SolverLinkRegistry } from "./solverLinks";

export type XPostKind =
  | "daily_drop"
  | "first_ever"
  | "daily_first_blood"
  | "all_time_record"
  | "canary_breach"
  | "upcoming";

export type XPostStatus = "pending" | "posted" | "skipped" | "failed";

export interface XCredentials {
  apiKey: string;
  apiSecret: string;
  accessToken: string;
  accessSecret: string;
}

export interface XOAuth2ClientConfig {
  clientId: string;
  clientSecret: string;
}

export interface XOAuth2TokenRow {
  accessToken: string;
  refreshToken: string;
  expiresAtMs: number;
  scope: string | null;
  updatedAtMs: number;
}

export interface XPostEnvConfig {
  enabled: boolean;
  credentials: XCredentials | null;
  oauth2Client: XOAuth2ClientConfig | null;
  environment: string;
  publicOrigin: string;
  handle: string | null;
}

export interface XAuthStatus {
  configured: boolean;
  authMode: "oauth2" | "oauth1" | "none";
  tokenExpiresAtMs: number | null;
}

export interface XPostRecord {
  id: number;
  dedupeKey: string;
  kind: XPostKind;
  curveId: string | null;
  round: number | null;
  submissionId: number | null;
  status: XPostStatus;
  text: string;
  tweetId: string | null;
  errorMessage: string | null;
  createdAtMs: number;
  postedAtMs: number | null;
}

export interface XSubmissionNotificationInput {
  submissionId: number;
  curveId: CurveId;
  round: number;
  utcDate: string;
  handle: string;
  solveMs: number;
  computeMs: number | null;
  dailyRank: number;
  isFirstBlood: boolean;
  isFirstEver: boolean;
  isAllTimeRecord: boolean;
  previousRecordSolveMs: number | null;
  isProductionBreach: boolean;
}

export interface XDispatchResult {
  outcome: "posted" | "skipped" | "failed" | "duplicate";
  postId: number | null;
  tweetId: string | null;
  error: string | null;
  text: string;
}

export const X_TWEET_ENDPOINT = "https://api.x.com/2/tweets";
export const X_OAUTH2_TOKEN_ENDPOINT = "https://api.x.com/2/oauth2/token";
export const X_MAX_WEIGHTED_CHARS = 280;
export const X_URL_WEIGHTED_LENGTH = 23;
export const X_FREE_TIER_MONTHLY_LIMIT = 500;
/**
 * Curves whose current all-time fastest verified solve is under 10 minutes
 * are muted for routine daily first-solve tweets to prevent noisy 00:00 UTC bursts.
 */
export const X_DAILY_FIRST_SOLVE_MIN_RECORD_MS = 10 * 60 * 1000;
/**
 * Anomaly & canary safety gate: curves at or above 60 bits of effective classical security
 * (SS-384, Curve125, BN-128, ECCp-131, secp144k1, P-160, P-192, and all production canaries)
 * NEVER auto-publish to X. They queue in `x_posts` as `skipped` (held for independent offline
 * bundle verification) so an operator can audit with a separate verifier before clicking
 * "Post now" in /admin.
 */
export const X_MANUAL_REVIEW_MIN_SECURITY_BITS = OFFLINE_VALIDATION_MIN_SECURITY_BITS;
const OAUTH2_REFRESH_SKEW_MS = 5 * 60 * 1000;

export function requiresManualXReview(curveId: CurveId): boolean {
  const meta = getCurveMeta(curveId);
  return meta.belowProductionLine || meta.effectiveSecurityBits >= X_MANUAL_REVIEW_MIN_SECURITY_BITS;
}

/**
 * Extracts X posting configuration from Worker env bindings.
 * Supports both OAuth 2.0 User Context (PKCE + auto-rotating refresh token in D1 `x_oauth_tokens`)
 * and OAuth 1.0a User Context (`X_API_KEY` / `X_API_SECRET` / `X_ACCESS_TOKEN` / `X_ACCESS_SECRET`).
 */
export function extractXConfig(
  env: {
    ENVIRONMENT?: string;
    PUBLIC_ORIGIN?: string;
    X_POSTING_ENABLED?: string;
    X_ACCOUNT_HANDLE?: string;
    X_API_KEY?: string;
    X_API_SECRET?: string;
    X_ACCESS_TOKEN?: string;
    X_ACCESS_SECRET?: string;
    X_OAUTH2_CLIENT_ID?: string;
    X_OAUTH2_CLIENT_SECRET?: string;
  },
  publicOrigin: string
): XPostEnvConfig {
  const apiKey = (env.X_API_KEY ?? "").trim();
  const apiSecret = (env.X_API_SECRET ?? "").trim();
  const accessToken = (env.X_ACCESS_TOKEN ?? "").trim();
  const accessSecret = (env.X_ACCESS_SECRET ?? "").trim();
  const credentials =
    apiKey && apiSecret && accessToken && accessSecret
      ? { apiKey, apiSecret, accessToken, accessSecret }
      : null;

  const clientId = (env.X_OAUTH2_CLIENT_ID ?? "").trim();
  const clientSecret = (env.X_OAUTH2_CLIENT_SECRET ?? "").trim();
  const oauth2Client = clientId && clientSecret ? { clientId, clientSecret } : null;

  const rawHandle = (env.X_ACCOUNT_HANDLE ?? "").trim().replace(/^@+/, "");

  return {
    enabled: env.X_POSTING_ENABLED === "true",
    credentials,
    oauth2Client,
    environment: env.ENVIRONMENT ?? "production",
    publicOrigin: publicOrigin.replace(/\/+$/, ""),
    handle: rawHandle.length > 0 ? rawHandle : null,
  };
}

/**
 * Computes X (Twitter) weighted character length:
 * - Every http(s):// URL counts as exactly 23 weighted characters (t.co wrapping).
 * - Standard Latin/ASCII/common punctuation code points count as 1.
 * - Emojis / CJK / other high Unicode code points count as 2.
 */
export function xWeightedLength(text: string): number {
  const urlRe = /https?:\/\/\S+/g;
  let total = 0;
  let lastIndex = 0;

  for (const match of text.matchAll(urlRe)) {
    const idx = match.index ?? 0;
    total += weightedTextSegmentLength(text.slice(lastIndex, idx));
    total += X_URL_WEIGHTED_LENGTH;
    lastIndex = idx + match[0].length;
  }
  total += weightedTextSegmentLength(text.slice(lastIndex));
  return total;
}

function weightedTextSegmentLength(segment: string): number {
  let len = 0;
  for (const ch of segment) {
    const cp = ch.codePointAt(0) ?? 0;
    if (
      cp <= 0x10ff ||
      (cp >= 0x2000 && cp <= 0x200d) ||
      (cp >= 0x2010 && cp <= 0x201f) ||
      (cp >= 0x2032 && cp <= 0x2037)
    ) {
      len += 1;
    } else {
      len += 2;
    }
  }
  return len;
}

/** Strict RFC 3986 percent-encoding required by OAuth 1.0a (RFC 5849 §3.6). */
export function percentEncode(value: string): string {
  return encodeURIComponent(value).replace(
    /[!'()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`
  );
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function randomOAuthNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Builds an RFC 5849 OAuth 1.0a Authorization header (HMAC-SHA1) using WebCrypto.
 * For `application/json` requests (`POST /2/tweets`), JSON body fields are excluded
 * from the signature base string per RFC 5849 §3.4.1.3.1.
 */
export async function buildOAuth1AuthorizationHeader(opts: {
  method: "POST" | "GET";
  url: string;
  credentials: XCredentials;
  nonce?: string;
  timestampSec?: number;
}): Promise<string> {
  const parsedUrl = new URL(opts.url);
  const baseUrl = `${parsedUrl.origin}${parsedUrl.pathname}`;
  const nonce = opts.nonce ?? randomOAuthNonce();
  const timestamp = String(opts.timestampSec ?? Math.floor(Date.now() / 1000));

  const oauthParams: Record<string, string> = {
    oauth_consumer_key: opts.credentials.apiKey,
    oauth_nonce: nonce,
    oauth_signature_method: "HMAC-SHA1",
    oauth_timestamp: timestamp,
    oauth_token: opts.credentials.accessToken,
    oauth_version: "1.0",
  };

  // Combine URL query parameters (if any) and OAuth parameters for signature base string
  const paramPairs: Array<[string, string]> = [];
  for (const [k, v] of parsedUrl.searchParams.entries()) {
    paramPairs.push([percentEncode(k), percentEncode(v)]);
  }
  for (const [k, v] of Object.entries(oauthParams)) {
    paramPairs.push([percentEncode(k), percentEncode(v)]);
  }
  paramPairs.sort((a, b) => (a[0] === b[0] ? a[1].localeCompare(b[1]) : a[0].localeCompare(b[0])));

  const normalizedParams = paramPairs.map(([k, v]) => `${k}=${v}`).join("&");
  const signatureBaseString = [
    opts.method.toUpperCase(),
    percentEncode(baseUrl),
    percentEncode(normalizedParams),
  ].join("&");

  const signingKey = `${percentEncode(opts.credentials.apiSecret)}&${percentEncode(opts.credentials.accessSecret)}`;
  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(signingKey),
    { name: "HMAC", hash: "SHA-1" },
    false,
    ["sign"]
  );
  const sigBuf = await crypto.subtle.sign(
    "HMAC",
    cryptoKey,
    new TextEncoder().encode(signatureBaseString)
  );
  const signature = bytesToBase64(new Uint8Array(sigBuf));

  const headerEntries: Array<[string, string]> = [
    ["oauth_consumer_key", oauthParams.oauth_consumer_key],
    ["oauth_nonce", oauthParams.oauth_nonce],
    ["oauth_signature", signature],
    ["oauth_signature_method", oauthParams.oauth_signature_method],
    ["oauth_timestamp", oauthParams.oauth_timestamp],
    ["oauth_token", oauthParams.oauth_token],
    ["oauth_version", oauthParams.oauth_version],
  ];

  return `OAuth ${headerEntries
    .map(([k, v]) => `${percentEncode(k)}="${percentEncode(v)}"`)
    .join(", ")}`;
}

/**
 * Classifies whether a verified submission should trigger an X post and returns its
 * deterministic idempotency key.
 *
 * Policy:
 * - In-browser curves (`ecdlp-36`, `ecdlp-52`, `ss-36`, `ss-52`) are muted.
 * - Production canary breaches ALWAYS post.
 * - Historic first-ever breaks on any previously unsolved curve ALWAYS post.
 * - All-time speed records on any non-browser curve ALWAYS post.
 * - Daily first solves post once per `(curve_id, round)` ONLY for curves whose current
 *   all-time fastest verified solve is at least 10 minutes (`X_DAILY_FIRST_SOLVE_MIN_RECORD_MS`).
 */
export function classifySubmissionForX(
  input: XSubmissionNotificationInput
): { kind: XPostKind; dedupeKey: string } | null {
  const meta = getCurveMeta(input.curveId);
  if (meta.browserSolvable) return null;

  if (input.isProductionBreach) {
    return {
      kind: "canary_breach",
      dedupeKey: `canary_breach:${input.curveId}:sub:${input.submissionId}`,
    };
  }
  if (input.isFirstEver) {
    return {
      kind: "first_ever",
      dedupeKey: `first_ever:${input.curveId}`,
    };
  }
  if (input.isAllTimeRecord) {
    return {
      kind: "all_time_record",
      dedupeKey: `all_time_record:${input.curveId}:sub:${input.submissionId}`,
    };
  }
  const currentFastestMs =
    input.previousRecordSolveMs !== null
      ? Math.min(input.previousRecordSolveMs, input.solveMs)
      : input.solveMs;
  if (input.isFirstBlood && currentFastestMs >= X_DAILY_FIRST_SOLVE_MIN_RECORD_MS) {
    return {
      kind: "daily_first_blood",
      dedupeKey: `daily_first_blood:${input.curveId}:${input.round}`,
    };
  }
  return null;
}

/**
 * Returns the 1-based sequential challenge number counting from `DRAND_QUICKNET.announcementDate`
 * (`2026-12-06` = Challenge #1). Returns `null` for historical archive dates prior to launch.
 */
export function challengeNumberForDate(utcDate: string): number | null {
  const launchMs = Date.parse(`${DRAND_QUICKNET.announcementDate}T00:00:00Z`);
  const targetMs = Date.parse(`${utcDate}T00:00:00Z`);
  if (!Number.isFinite(launchMs) || !Number.isFinite(targetMs)) return null;
  const diffDays = Math.round((targetMs - launchMs) / 86_400_000);
  return diffDays >= 0 ? diffDays + 1 : null;
}

function stableVariantIndex(seed: string, count: number): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0) % count;
}

function formatChallengeLabel(utcDate: string, includeFullDate: boolean): string {
  const num = challengeNumberForDate(utcDate);
  if (num !== null) {
    return includeFullDate ? `Challenge #${num} (${utcDate})` : `Challenge #${num}`;
  }
  return `archive challenge (${utcDate})`;
}

function fitTweetCandidates(candidates: string[]): string {
  for (const candidate of candidates) {
    if (xWeightedLength(candidate) <= X_MAX_WEIGHTED_CHARS) {
      return candidate;
    }
  }
  return candidates[candidates.length - 1].slice(0, 260);
}

function tweetOpenerKey(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\s]+/g, " ")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .join(" ");
}

/**
 * Composes a concise, <=280 weighted-char X post for a verified submission.
 * Selects from 120+ situation-aware templates with zero em-dashes, comparing big
 * breaks against real historical records & prior expectations, preferring Challenge #N,
 * and showing full YYYY-MM-DD dates only for previous/archive challenges.
 * When `recentTexts` is provided, skips templates whose opening words repeat a recent post.
 */
export function composeSubmissionTweet(
  kind: Exclude<XPostKind, "daily_drop" | "upcoming">,
  input: XSubmissionNotificationInput,
  publicOrigin: string,
  opts?: { currentUtcDate?: string; recentTexts?: string[]; solverLinks?: SolverLinkRegistry }
): string {
  const origin = publicOrigin.replace(/\/+$/, "");
  const proofUrl = `${origin}/proof/${input.submissionId}`;
  const currentUtc = opts?.currentUtcDate ?? todayUtcDate();
  const isPrevious = input.utcDate !== currentUtc;
  const challengeLabel = formatChallengeLabel(input.utcDate, isPrevious);
  const vars = buildSubmissionTemplateVars({
    curveId: input.curveId,
    handle: input.handle,
    solveMs: input.solveMs,
    computeMs: input.computeMs,
    previousRecordSolveMs: input.previousRecordSolveMs,
    utcDate: input.utcDate,
    currentUtcDate: currentUtc,
    challengeLabel,
    round: input.round,
    proofUrl,
    solverLinks: opts?.solverLinks,
  });

  const pool = selectSubmissionTemplatePool(kind, vars);
  const seed = `${kind}:${input.curveId}:${input.round}:${input.submissionId}:${input.handle}`;
  const baseIdx = stableVariantIndex(seed, pool.length);
  const recentOpeners = new Set((opts?.recentTexts ?? []).map(tweetOpenerKey).filter(Boolean));
  if (recentOpeners.size > 0 && pool.length > 1) {
    for (let offset = 0; offset < pool.length; offset++) {
      const candidate = fitTweetCandidates(pool[(baseIdx + offset) % pool.length](vars));
      if (!recentOpeners.has(tweetOpenerKey(candidate))) {
        return candidate;
      }
    }
  }
  return fitTweetCandidates(pool[baseIdx](vars));
}

function formatUnsolvedLine(
  unsolvedCurveIds: CurveId[],
  maxExplicitNames = 6,
  totalActiveCurves: number = ALL_CURVES.length
): string {
  const nonProd = unsolvedCurveIds
    .map((id) => getCurveMeta(id))
    .filter((m) => !m.belowProductionLine);
  const prodCount = unsolvedCurveIds
    .map((id) => getCurveMeta(id))
    .filter((m) => m.belowProductionLine).length;

  if (nonProd.length === 0 && prodCount === 0) {
    return `All ${totalActiveCurves} curves have at least one verified break.`;
  }

  const shown = nonProd.slice(0, maxExplicitNames).map((m) => m.displayName);
  const extraNonProd = nonProd.length - shown.length;
  const parts: string[] = [];
  if (shown.length > 0) {
    parts.push(extraNonProd > 0 ? `${shown.join(", ")} +${extraNonProd} more` : shown.join(", "));
  }
  if (prodCount > 0) {
    parts.push(`${prodCount} production ${prodCount === 1 ? "canary" : "canaries"}`);
  }
  return `Still unbroken: ${parts.join(" + ")}.`;
}

/**
 * Composes the daily 00:00 UTC challenge drop tweet from 24 standard + 8 milestone
 * templates (zero em-dashes, Challenge #N numbering, full date only for previous days).
 */
export function composeDailyDropTweet(opts: {
  utcDate: string;
  round: number;
  unsolvedCurveIds: CurveId[];
  publicOrigin: string;
  currentUtcDate?: string;
}): string {
  const origin = opts.publicOrigin.replace(/\/+$/, "");
  const isPrevious = opts.currentUtcDate !== undefined && opts.utcDate !== opts.currentUtcDate;
  const challengeNum = challengeNumberForDate(opts.utcDate);
  const label = formatChallengeLabel(opts.utcDate, isPrevious);
  const activeCurves = getActiveCurves(opts.utcDate);
  const activePrime = getActivePrimeCurves(opts.utcDate);
  const activePairing = getActivePairingCurves(opts.utcDate);
  const hardestPrimeName = activePrime[activePrime.length - 1]?.displayName ?? "P-384";
  const activeUnsolved = opts.unsolvedCurveIds.filter((id) =>
    isCurveActiveOnDate(id, opts.utcDate)
  );
  const dropUrl = `${origin}/day/${opts.utcDate}`;
  const vars = {
    label,
    challengeNum,
    round: opts.round,
    curveCount: activeCurves.length,
    primeCount: activePrime.length,
    pairingCount: activePairing.length,
    hardestPrimeName,
    u6: formatUnsolvedLine(activeUnsolved, 6, activeCurves.length),
    u4: formatUnsolvedLine(activeUnsolved, 4, activeCurves.length),
    uShort: `${activeUnsolved.length} curves remain unbroken.`,
    origin: dropUrl,
  };

  const pool = isMilestoneChallengeNumber(challengeNum)
    ? DAILY_DROP_MILESTONE_TEMPLATES
    : DAILY_DROP_STANDARD_TEMPLATES;
  const idx =
    challengeNum !== null
      ? (challengeNum - 1) % pool.length
      : stableVariantIndex(`daily_drop:${opts.utcDate}:${opts.round}`, pool.length);

  return fitTweetCandidates(pool[idx](vars));
}

export type UpcomingReminderLead = "1h" | "10m";

/** Resolves the upcoming UTC calendar date (next 00:00 UTC after `nowMs`). */
export function resolveNextUtcDate(nowMs: number = Date.now()): string {
  const today = todayUtcDate(nowMs);
  const [y, m, d] = today.split("-").map(Number);
  return todayUtcDate(Date.UTC(y, m - 1, d + 1));
}

function buildUpcomingTemplateVars(opts: {
  nextUtcDate: string;
  countdown: string;
  unsolvedCurveIds: CurveId[];
  publicOrigin: string;
}) {
  const nextAnchor = dailyAnchorForDate(opts.nextUtcDate);
  const challengeNum = challengeNumberForDate(opts.nextUtcDate);
  const label = formatChallengeLabel(opts.nextUtcDate, false);
  const origin = opts.publicOrigin.replace(/\/+$/, "");
  const nextActiveCurves = getActiveCurves(opts.nextUtcDate);
  const debutCurves = ALL_CURVES.filter((c) => c.startDate === opts.nextUtcDate);
  const debutNote =
    debutCurves.length > 0
      ? `, including ${debutCurves.length} new ${debutCurves.length === 1 ? "curve" : "curves"}`
      : "";
  const nextUnsolved = opts.unsolvedCurveIds.filter((id) =>
    isCurveActiveOnDate(id, opts.nextUtcDate)
  );
  const nextDayUrl = `${origin}/day/${opts.nextUtcDate}`;
  return {
    challengeNum,
    round: nextAnchor.round,
    vars: {
      label,
      countdown: opts.countdown,
      round: nextAnchor.round,
      curveCount: nextActiveCurves.length,
      debutNote,
      u5: formatUnsolvedLine(nextUnsolved, 5, nextActiveCurves.length),
      u3: formatUnsolvedLine(nextUnsolved, 3, nextActiveCurves.length),
      origin: nextDayUrl,
    },
  };
}

/**
 * Composes an automated pre-announcement reminder tweet for `1h` (23:00 UTC)
 * or `10m` (23:50 UTC) before the 00:00 UTC daily challenge drop.
 */
export function composeUpcomingReminderTweet(opts: {
  nextUtcDate: string;
  lead: UpcomingReminderLead;
  unsolvedCurveIds: CurveId[];
  publicOrigin: string;
}): string {
  const countdown = opts.lead === "1h" ? "1 hour" : "10 minutes";
  const { challengeNum, vars } = buildUpcomingTemplateVars({
    nextUtcDate: opts.nextUtcDate,
    countdown,
    unsolvedCurveIds: opts.unsolvedCurveIds,
    publicOrigin: opts.publicOrigin,
  });
  const pool = opts.lead === "10m" ? UPCOMING_10M_TEMPLATES : UPCOMING_DROP_TEMPLATES;
  const idx =
    challengeNum !== null
      ? (challengeNum - 1) % pool.length
      : stableVariantIndex(`upcoming:${opts.lead}:${opts.nextUtcDate}`, pool.length);
  return fitTweetCandidates(pool[idx](vars));
}

/**
 * Composes an editable draft teaser for the next upcoming 00:00 UTC challenge drop
 * (surfaced in `/admin` for one-click preview or posting).
 */
export function composeUpcomingChallengeDraft(opts: {
  unsolvedCurveIds: CurveId[];
  publicOrigin: string;
  nowMs?: number;
}): string {
  const nowMs = opts.nowMs ?? Date.now();
  const nextUtcDate = resolveNextUtcDate(nowMs);
  const nextAnchor = dailyAnchorForDate(nextUtcDate);
  const msUntil = Math.max(60_000, nextAnchor.beaconTimeSec * 1000 - nowMs);
  const minsUntil = Math.round(msUntil / 60_000);
  const hours = Math.floor(minsUntil / 60);
  const mins = minsUntil % 60;
  const countdown = hours > 0 ? (mins > 0 ? `${hours}h ${mins}m` : `${hours}h`) : `${mins}m`;
  const { challengeNum, vars } = buildUpcomingTemplateVars({
    nextUtcDate,
    countdown,
    unsolvedCurveIds: opts.unsolvedCurveIds,
    publicOrigin: opts.publicOrigin,
  });
  const idx =
    challengeNum !== null
      ? (challengeNum - 1) % UPCOMING_DROP_TEMPLATES.length
      : stableVariantIndex(`upcoming:${nextUtcDate}`, UPCOMING_DROP_TEMPLATES.length);

  return fitTweetCandidates(UPCOMING_DROP_TEMPLATES[idx](vars));
}

/**
 * Sends a single tweet via X API v2 (`POST /2/tweets`) using OAuth 1.0a User Context.
 */
export async function postTweetToX(
  text: string,
  credentials: XCredentials,
  fetchImpl: typeof fetch = fetch
): Promise<{ ok: true; tweetId: string } | { ok: false; error: string; status: number | null }> {
  const weighted = xWeightedLength(text);
  if (weighted === 0 || weighted > X_MAX_WEIGHTED_CHARS) {
    return {
      ok: false,
      error: `Tweet length ${weighted} exceeds X limit (${X_MAX_WEIGHTED_CHARS})`,
      status: null,
    };
  }

  try {
    const authHeader = await buildOAuth1AuthorizationHeader({
      method: "POST",
      url: X_TWEET_ENDPOINT,
      credentials,
    });

    const res = await fetchImpl(X_TWEET_ENDPOINT, {
      method: "POST",
      headers: {
        Authorization: authHeader,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ text }),
    });

    const rawBody = await res.text();
    type XApiTweetResponse = {
      data?: { id?: string };
      detail?: string;
      title?: string;
      errors?: Array<{ message?: string }>;
    };
    let parsed: XApiTweetResponse | null = null;
    try {
      parsed = JSON.parse(rawBody) as XApiTweetResponse;
    } catch {
      parsed = null;
    }
    const bodyObj: XApiTweetResponse | null = parsed;

    if (!res.ok) {
      const detail =
        bodyObj?.detail ??
        bodyObj?.errors?.[0]?.message ??
        bodyObj?.title ??
        rawBody.slice(0, 240);
      return {
        ok: false,
        error: `X API HTTP ${res.status}: ${detail}`,
        status: res.status,
      };
    }

    const tweetId = bodyObj?.data?.id;
    if (!tweetId) {
      return {
        ok: false,
        error: `X API HTTP ${res.status} missing data.id`,
        status: res.status,
      };
    }

    return { ok: true, tweetId };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
      status: null,
    };
  }
}

export async function readXOAuth2Token(db: DbClient): Promise<XOAuth2TokenRow | null> {
  try {
    const row = await db
      .prepare(
        "SELECT access_token, refresh_token, expires_at_ms, scope, updated_at_ms FROM x_oauth_tokens WHERE id = 1"
      )
      .first<{
        access_token: string;
        refresh_token: string;
        expires_at_ms: number;
        scope: string | null;
        updated_at_ms: number;
      }>();
    if (!row?.access_token || !row.refresh_token) return null;
    return {
      accessToken: row.access_token,
      refreshToken: row.refresh_token,
      expiresAtMs: row.expires_at_ms,
      scope: row.scope,
      updatedAtMs: row.updated_at_ms,
    };
  } catch {
    return null;
  }
}

export async function saveXOAuth2Token(db: DbClient, token: XOAuth2TokenRow): Promise<void> {
  await db
    .prepare(
      `INSERT INTO x_oauth_tokens (id, access_token, refresh_token, expires_at_ms, scope, updated_at_ms)
       VALUES (1, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         access_token = excluded.access_token,
         refresh_token = excluded.refresh_token,
         expires_at_ms = excluded.expires_at_ms,
         scope = excluded.scope,
         updated_at_ms = excluded.updated_at_ms`
    )
    .bind(
      token.accessToken,
      token.refreshToken,
      token.expiresAtMs,
      token.scope,
      token.updatedAtMs
    )
    .run();
}

export async function resolveXAuthStatus(
  db: DbClient,
  cfg: XPostEnvConfig
): Promise<XAuthStatus> {
  if (cfg.oauth2Client) {
    const tok = await readXOAuth2Token(db);
    if (tok) {
      return { configured: true, authMode: "oauth2", tokenExpiresAtMs: tok.expiresAtMs };
    }
  }
  if (cfg.credentials) {
    return { configured: true, authMode: "oauth1", tokenExpiresAtMs: null };
  }
  return { configured: false, authMode: "none", tokenExpiresAtMs: null };
}

/**
 * Refreshes an X OAuth 2.0 User Context token pair and persists the newly rotated
 * `(access_token, refresh_token)` back into D1 (`x_oauth_tokens`).
 * Handles concurrent isolate refresh races by re-reading D1 if another isolate rotated first.
 */
export async function refreshXOAuth2Token(
  db: DbClient,
  client: XOAuth2ClientConfig,
  current: XOAuth2TokenRow,
  fetchImpl: typeof fetch = fetch
): Promise<{ ok: true; token: XOAuth2TokenRow } | { ok: false; error: string }> {
  try {
    const basicAuth = btoa(`${client.clientId}:${client.clientSecret}`);
    const body = new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: current.refreshToken,
      client_id: client.clientId,
    }).toString();

    const res = await fetchImpl(X_OAUTH2_TOKEN_ENDPOINT, {
      method: "POST",
      headers: {
        Authorization: `Basic ${basicAuth}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body,
    });

    const raw = await res.text();
    type OAuth2TokenResponse = {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
      scope?: string;
      error?: string;
      error_description?: string;
    };
    let parsed: OAuth2TokenResponse | null = null;
    try {
      parsed = JSON.parse(raw) as OAuth2TokenResponse;
    } catch {
      parsed = null;
    }
    const obj: OAuth2TokenResponse | null = parsed;

    if (!res.ok || !obj?.access_token) {
      // Concurrency race guard: if a sibling Worker isolate just rotated the token, use its fresh row
      const reread = await readXOAuth2Token(db);
      if (reread && reread.updatedAtMs > current.updatedAtMs && reread.accessToken !== current.accessToken) {
        return { ok: true, token: reread };
      }
      const detail = obj?.error_description ?? obj?.error ?? raw.slice(0, 200);
      return { ok: false, error: `X OAuth2 refresh HTTP ${res.status}: ${detail}` };
    }

    const nowMs = Date.now();
    const expiresInSec =
      typeof obj.expires_in === "number" && Number.isFinite(obj.expires_in) && obj.expires_in > 60
        ? obj.expires_in
        : 7200;
    const rotated: XOAuth2TokenRow = {
      accessToken: obj.access_token,
      refreshToken: obj.refresh_token ?? current.refreshToken,
      expiresAtMs: nowMs + expiresInSec * 1000,
      scope: obj.scope ?? current.scope,
      updatedAtMs: nowMs,
    };
    await saveXOAuth2Token(db, rotated);
    console.log(
      JSON.stringify({
        event: "x_oauth2_refreshed",
        expiresAtMs: rotated.expiresAtMs,
        scope: rotated.scope,
      })
    );
    return { ok: true, token: rotated };
  } catch (err) {
    return {
      ok: false,
      error: `X OAuth2 refresh error: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

async function postTweetWithBearer(
  text: string,
  accessToken: string,
  fetchImpl: typeof fetch
): Promise<{ ok: true; tweetId: string } | { ok: false; error: string; status: number | null }> {
  try {
    const res = await fetchImpl(X_TWEET_ENDPOINT, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ text }),
    });
    const rawBody = await res.text();
    type XApiTweetResponse = {
      data?: { id?: string };
      detail?: string;
      title?: string;
      errors?: Array<{ message?: string }>;
    };
    let parsed: XApiTweetResponse | null = null;
    try {
      parsed = JSON.parse(rawBody) as XApiTweetResponse;
    } catch {
      parsed = null;
    }
    const bodyObj: XApiTweetResponse | null = parsed;

    if (!res.ok) {
      const detail =
        bodyObj?.detail ??
        bodyObj?.errors?.[0]?.message ??
        bodyObj?.title ??
        rawBody.slice(0, 240);
      return { ok: false, error: `X API HTTP ${res.status}: ${detail}`, status: res.status };
    }
    const tweetId = bodyObj?.data?.id;
    if (!tweetId) {
      return { ok: false, error: `X API HTTP ${res.status} missing data.id`, status: res.status };
    }
    return { ok: true, tweetId };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err), status: null };
  }
}

/**
 * Posts a tweet using OAuth 2.0 User Context (auto-refreshing before expiry or on HTTP 401).
 */
export async function postTweetWithOAuth2(
  db: DbClient,
  text: string,
  client: XOAuth2ClientConfig,
  fetchImpl: typeof fetch = fetch
): Promise<{ ok: true; tweetId: string } | { ok: false; error: string; status: number | null }> {
  const weighted = xWeightedLength(text);
  if (weighted === 0 || weighted > X_MAX_WEIGHTED_CHARS) {
    return {
      ok: false,
      error: `Tweet length ${weighted} exceeds X limit (${X_MAX_WEIGHTED_CHARS})`,
      status: null,
    };
  }

  let tok = await readXOAuth2Token(db);
  if (!tok) {
    return { ok: false, error: "No OAuth 2.0 token seeded in x_oauth_tokens", status: null };
  }

  let refreshedThisCall = false;
  if (tok.expiresAtMs - Date.now() < OAUTH2_REFRESH_SKEW_MS) {
    const ref = await refreshXOAuth2Token(db, client, tok, fetchImpl);
    if (!ref.ok) {
      return { ok: false, error: ref.error, status: 401 };
    }
    tok = ref.token;
    refreshedThisCall = true;
  }

  const attempt = await postTweetWithBearer(text, tok.accessToken, fetchImpl);
  if (attempt.ok || attempt.status !== 401 || refreshedThisCall) {
    return attempt;
  }

  // Token rejected early with 401 -> perform one forced refresh and retry once
  const forced = await refreshXOAuth2Token(db, client, tok, fetchImpl);
  if (!forced.ok) {
    return { ok: false, error: forced.error, status: 401 };
  }
  return postTweetWithBearer(text, forced.token.accessToken, fetchImpl);
}

async function postTweetWithConfiguredAuth(
  db: DbClient,
  cfg: XPostEnvConfig,
  text: string,
  fetchImpl: typeof fetch
): Promise<{ ok: true; tweetId: string } | { ok: false; error: string; status: number | null }> {
  if (cfg.oauth2Client) {
    const tok = await readXOAuth2Token(db);
    if (tok) {
      return postTweetWithOAuth2(db, text, cfg.oauth2Client, fetchImpl);
    }
  }
  if (cfg.credentials) {
    return postTweetToX(text, cfg.credentials, fetchImpl);
  }
  return {
    ok: false,
    error: "No X credentials configured (OAuth 2.0 token or OAuth 1.0a secrets missing)",
    status: null,
  };
}

/**
 * Returns all non-browser curves that currently have zero verified breaks in `curve_records`.
 */
export async function getUnsolvedNonBrowserCurves(
  db: DbClient,
  utcDate: string = todayUtcDate()
): Promise<CurveId[]> {
  const rows = await db
    .prepare("SELECT curve_id FROM curve_records WHERE total_solves > 0")
    .all<{ curve_id: string }>();
  const solved = new Set((rows.results ?? []).map((r) => r.curve_id));
  return getActiveCurves(utcDate)
    .filter((c) => !c.browserSolvable && !solved.has(c.id))
    .map((c) => c.id);
}

/**
 * Atomically reserves a `dedupe_key` in `x_posts`, then posts to X (if enabled + configured)
 * or logs a `skipped` draft row (so `/admin` can audit or send it once credentials are added).
 * Never throws so callers (`POST /api/submissions` and daily cron) stay completely resilient.
 */
export async function dispatchXPost(
  db: DbClient,
  cfg: XPostEnvConfig,
  params: {
    dedupeKey: string;
    kind: XPostKind;
    curveId?: CurveId | null;
    round?: number | null;
    submissionId?: number | null;
    text: string;
    holdReason?: string | null;
  },
  fetchImpl: typeof fetch = fetch
): Promise<XDispatchResult> {
  const nowMs = Date.now();
  try {
    const reserve = await db
      .prepare(
        `INSERT OR IGNORE INTO x_posts (
          dedupe_key, kind, curve_id, round, submission_id, status, text, created_at_ms
         ) VALUES (?, ?, ?, ?, ?, 'pending', ?, ?)
         RETURNING id`
      )
      .bind(
        params.dedupeKey,
        params.kind,
        params.curveId ?? null,
        params.round ?? null,
        params.submissionId ?? null,
        params.text,
        nowMs
      )
      .first<{ id: number }>();

    if (!reserve?.id) {
      return {
        outcome: "duplicate",
        postId: null,
        tweetId: null,
        error: null,
        text: params.text,
      };
    }

    const postId = reserve.id;

    if (params.holdReason) {
      await db
        .prepare("UPDATE x_posts SET status = 'skipped', error_message = ? WHERE id = ?")
        .bind(params.holdReason.slice(0, 500), postId)
        .run();
      console.log(
        JSON.stringify({
          event: "x_post_held_for_review",
          postId,
          kind: params.kind,
          curveId: params.curveId ?? null,
          reason: params.holdReason,
        })
      );
      return { outcome: "skipped", postId, tweetId: null, error: params.holdReason, text: params.text };
    }

    const authStatus = await resolveXAuthStatus(db, cfg);

    if (!cfg.enabled || !authStatus.configured) {
      const reason = !cfg.enabled
        ? `X_POSTING_ENABLED is false (${cfg.environment})`
        : "Missing X credentials (OAuth 2.0 client/token or OAuth 1.0a secrets)";
      await db
        .prepare("UPDATE x_posts SET status = 'skipped', error_message = ? WHERE id = ?")
        .bind(reason, postId)
        .run();
      console.log(
        JSON.stringify({
          event: "x_post_skipped",
          postId,
          kind: params.kind,
          curveId: params.curveId ?? null,
          reason,
        })
      );
      return { outcome: "skipped", postId, tweetId: null, error: reason, text: params.text };
    }

    const res = await postTweetWithConfiguredAuth(db, cfg, params.text, fetchImpl);
    if (res.ok) {
      const postedAtMs = Date.now();
      await db
        .prepare(
          "UPDATE x_posts SET status = 'posted', tweet_id = ?, posted_at_ms = ?, error_message = NULL WHERE id = ?"
        )
        .bind(res.tweetId, postedAtMs, postId)
        .run();
      console.log(
        JSON.stringify({
          event: "x_post_sent",
          postId,
          kind: params.kind,
          curveId: params.curveId ?? null,
          tweetId: res.tweetId,
        })
      );
      return { outcome: "posted", postId, tweetId: res.tweetId, error: null, text: params.text };
    }

    await db
      .prepare("UPDATE x_posts SET status = 'failed', error_message = ? WHERE id = ?")
      .bind(res.error.slice(0, 500), postId)
      .run();
    console.error(
      JSON.stringify({
        event: "x_post_error",
        postId,
        kind: params.kind,
        curveId: params.curveId ?? null,
        error: res.error,
      })
    );
    return { outcome: "failed", postId, tweetId: null, error: res.error, text: params.text };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error(
      JSON.stringify({
        event: "x_post_exception",
        kind: params.kind,
        dedupeKey: params.dedupeKey,
        error: msg,
      })
    );
    return { outcome: "failed", postId: null, tweetId: null, error: msg, text: params.text };
  }
}

export async function maybePostSubmissionToX(
  db: DbClient,
  cfg: XPostEnvConfig,
  input: XSubmissionNotificationInput,
  fetchImpl: typeof fetch = fetch
): Promise<XDispatchResult | null> {
  const classified = classifySubmissionForX(input);
  if (!classified) return null;
  let recentTexts: string[] = [];
  try {
    const recent = await db
      .prepare("SELECT text FROM x_posts WHERE status = 'posted' ORDER BY id DESC LIMIT 10")
      .all<{ text: string }>();
    recentTexts = (recent.results ?? []).map((r) => r.text).filter(Boolean);
  } catch {
    // Non-fatal: fall back to deterministic base variant
  }
  const text = composeSubmissionTweet(
    classified.kind as Exclude<XPostKind, "daily_drop" | "upcoming">,
    input,
    cfg.publicOrigin,
    { recentTexts }
  );
  const holdReason = requiresManualXReview(input.curveId)
    ? `Held for independent offline verification (${input.curveId}, >=${X_MANUAL_REVIEW_MIN_SECURITY_BITS}b effective security). Audit /api/proof/${input.submissionId}/bundle with scripts/independent-verify-bundle.py before clicking Post now.`
    : null;
  return dispatchXPost(
    db,
    cfg,
    {
      dedupeKey: classified.dedupeKey,
      kind: classified.kind,
      curveId: input.curveId,
      round: input.round,
      submissionId: input.submissionId,
      text,
      holdReason,
    },
    fetchImpl
  );
}

export function composeSpecialKeyBreachTweet(
  input: {
    slug: SpecialKeySlug;
    handle: string;
    proofId: number;
  },
  publicOrigin: string,
  solverLinks?: SolverLinkRegistry
): string {
  const spec = getSpecialKeySpec(input.slug);
  const meta = getCurveMeta(spec.curveId);
  const origin = publicOrigin.replace(/\/+$/, "");
  const keyUrl = `${origin}/vault/${spec.slug}`;
  const mention = formatXHandleMention(input.handle, solverLinks);
  const candidates = [
    `Canary alert: ${mention} submitted a validated ${meta.displayName} signature for ${spec.name} on ecdlp.live. ${spec.breachInterpretation} Verify offline: ${keyUrl}`,
    `Canary alert: ${mention} submitted a validated ${meta.displayName} signature for ${spec.name} on ecdlp.live. Proof #${input.proofId}: ${keyUrl}`,
    `Canary alert: validated ${meta.displayName} signature recorded for ${spec.name} (${mention}). ${keyUrl}`,
  ];
  return fitTweetCandidates(candidates);
}

/**
 * ALWAYS holds famous-key breach announcements in `x_posts` (`status: 'skipped'`)
 * so an operator independently verifies the offline bundle before publishing to X.
 */
export async function queueSpecialKeyBreachXDraft(
  db: DbClient,
  cfg: XPostEnvConfig,
  input: {
    slug: SpecialKeySlug;
    handle: string;
    proofId: number;
  },
  fetchImpl: typeof fetch = fetch
): Promise<XDispatchResult> {
  const spec = getSpecialKeySpec(input.slug);
  const text = composeSpecialKeyBreachTweet(input, cfg.publicOrigin);
  const holdReason = `Held for independent offline verification (famous public key ${spec.slug} on ${spec.curveId}). Audit /api/special/proof/${input.proofId}/bundle before clicking Post now.`;
  return dispatchXPost(
    db,
    cfg,
    {
      dedupeKey: `special_breach:${spec.slug}:proof:${input.proofId}`,
      kind: "canary_breach",
      curveId: spec.curveId,
      round: null,
      submissionId: null,
      text,
      holdReason,
    },
    fetchImpl
  );
}

export async function maybePostUpcomingReminderToX(
  db: DbClient,
  cfg: XPostEnvConfig,
  opts: { nextUtcDate: string; lead: UpcomingReminderLead },
  fetchImpl: typeof fetch = fetch
): Promise<XDispatchResult> {
  const nextAnchor = dailyAnchorForDate(opts.nextUtcDate);
  const unsolvedCurveIds = await getUnsolvedNonBrowserCurves(db, opts.nextUtcDate);
  const text = composeUpcomingReminderTweet({
    nextUtcDate: opts.nextUtcDate,
    lead: opts.lead,
    unsolvedCurveIds,
    publicOrigin: cfg.publicOrigin,
  });
  return dispatchXPost(
    db,
    cfg,
    {
      dedupeKey: `upcoming:${opts.lead}:${opts.nextUtcDate}`,
      kind: "upcoming",
      curveId: null,
      round: nextAnchor.round,
      submissionId: null,
      text,
    },
    fetchImpl
  );
}

export async function maybePostDailyDropToX(
  db: DbClient,
  cfg: XPostEnvConfig,
  opts: { utcDate: string; round: number; includeUnsolvedCurveId?: CurveId },
  fetchImpl: typeof fetch = fetch
): Promise<XDispatchResult> {
  const unsolvedSet = new Set(await getUnsolvedNonBrowserCurves(db, opts.utcDate));
  if (
    opts.includeUnsolvedCurveId &&
    isCurveActiveOnDate(opts.includeUnsolvedCurveId, opts.utcDate) &&
    !getCurveMeta(opts.includeUnsolvedCurveId).browserSolvable
  ) {
    unsolvedSet.add(opts.includeUnsolvedCurveId);
  }
  const unsolvedCurveIds = getActiveCurves(opts.utcDate)
    .filter((c) => unsolvedSet.has(c.id))
    .map((c) => c.id);
  const text = composeDailyDropTweet({
    utcDate: opts.utcDate,
    round: opts.round,
    unsolvedCurveIds,
    publicOrigin: cfg.publicOrigin,
  });
  return dispatchXPost(
    db,
    cfg,
    {
      dedupeKey: `daily_drop:${opts.utcDate}`,
      kind: "daily_drop",
      curveId: null,
      round: opts.round,
      submissionId: null,
      text,
    },
    fetchImpl
  );
}

/**
 * Ensures the daily 00:00 UTC challenge-drop announcement has already been dispatched
 * (and completed if a sibling isolate just started posting it) before any submission
 * tweet for the same UTC day goes out.
 */
export async function ensureDailyDropPostedFirst(
  db: DbClient,
  cfg: XPostEnvConfig,
  opts: { utcDate: string; round: number; includeUnsolvedCurveId?: CurveId },
  fetchImpl: typeof fetch = fetch
): Promise<XDispatchResult> {
  const res = await maybePostDailyDropToX(db, cfg, opts, fetchImpl);
  if (res.outcome !== "duplicate") {
    return res;
  }

  const dedupeKey = `daily_drop:${opts.utcDate}`;
  const deadline = Date.now() + 2500;
  while (Date.now() < deadline) {
    const row = await db
      .prepare("SELECT status, created_at_ms FROM x_posts WHERE dedupe_key = ?")
      .bind(dedupeKey)
      .first<{ status: string; created_at_ms: number }>();
    if (!row || row.status !== "pending" || Date.now() - row.created_at_ms > 10_000) {
      break;
    }
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  return res;
}

function mapXPostRow(r: {
  id: number;
  dedupe_key: string;
  kind: string;
  curve_id: string | null;
  round: number | null;
  submission_id: number | null;
  status: string;
  text: string;
  tweet_id: string | null;
  error_message: string | null;
  created_at_ms: number;
  posted_at_ms: number | null;
}): XPostRecord {
  return {
    id: r.id,
    dedupeKey: r.dedupe_key,
    kind: r.kind as XPostKind,
    curveId: r.curve_id,
    round: r.round,
    submissionId: r.submission_id,
    status: r.status as XPostStatus,
    text: r.text,
    tweetId: r.tweet_id,
    errorMessage: r.error_message,
    createdAtMs: r.created_at_ms,
    postedAtMs: r.posted_at_ms,
  };
}

export async function listRecentXPosts(db: DbClient, limit = 50): Promise<XPostRecord[]> {
  const safeLimit = Math.min(200, Math.max(1, Math.floor(limit)));
  const res = await db
    .prepare(
      `SELECT id, dedupe_key, kind, curve_id, round, submission_id, status, text,
              tweet_id, error_message, created_at_ms, posted_at_ms
       FROM x_posts
       ORDER BY created_at_ms DESC, id DESC
       LIMIT ?`
    )
    .bind(safeLimit)
    .all<{
      id: number;
      dedupe_key: string;
      kind: string;
      curve_id: string | null;
      round: number | null;
      submission_id: number | null;
      status: string;
      text: string;
      tweet_id: string | null;
      error_message: string | null;
      created_at_ms: number;
      posted_at_ms: number | null;
    }>();
  return (res.results ?? []).map(mapXPostRow);
}

export async function countPostedXPostsLast30Days(db: DbClient, nowMs = Date.now()): Promise<number> {
  const sinceMs = nowMs - 30 * 24 * 60 * 60 * 1000;
  const row = await db
    .prepare("SELECT COUNT(*) AS cnt FROM x_posts WHERE status = 'posted' AND posted_at_ms >= ?")
    .bind(sinceMs)
    .first<{ cnt: number }>();
  return row?.cnt ?? 0;
}

/**
 * Retries a previously `skipped` or `failed` row in `x_posts` (used by `/admin`).
 */
export async function retryXPostById(
  db: DbClient,
  cfg: XPostEnvConfig,
  postId: number,
  fetchImpl: typeof fetch = fetch
): Promise<
  | { ok: true; post: XPostRecord }
  | { ok: false; status: 400 | 404 | 409 | 502; error: string }
> {
  if (!cfg.enabled) {
    return {
      ok: false,
      status: 400,
      error: `X posting is disabled in ${cfg.environment} (set X_POSTING_ENABLED="true" to post).`,
    };
  }
  const authStatus = await resolveXAuthStatus(db, cfg);
  if (!authStatus.configured) {
    return {
      ok: false,
      status: 400,
      error: "Missing X credentials (OAuth 2.0 client/token or OAuth 1.0a secrets).",
    };
  }

  const existing = await db
    .prepare(
      `SELECT id, dedupe_key, kind, curve_id, round, submission_id, status, text,
              tweet_id, error_message, created_at_ms, posted_at_ms
       FROM x_posts
       WHERE id = ?`
    )
    .bind(postId)
    .first<{
      id: number;
      dedupe_key: string;
      kind: string;
      curve_id: string | null;
      round: number | null;
      submission_id: number | null;
      status: string;
      text: string;
      tweet_id: string | null;
      error_message: string | null;
      created_at_ms: number;
      posted_at_ms: number | null;
    }>();

  if (!existing) {
    return { ok: false, status: 404, error: `X post #${postId} not found.` };
  }
  if (existing.status === "posted") {
    return { ok: false, status: 409, error: `X post #${postId} was already posted (${existing.tweet_id}).` };
  }

  const res = await postTweetWithConfiguredAuth(db, cfg, existing.text, fetchImpl);
  if (res.ok) {
    const postedAtMs = Date.now();
    await db
      .prepare(
        "UPDATE x_posts SET status = 'posted', tweet_id = ?, posted_at_ms = ?, error_message = NULL WHERE id = ?"
      )
      .bind(res.tweetId, postedAtMs, postId)
      .run();
    return {
      ok: true,
      post: mapXPostRow({
        ...existing,
        status: "posted",
        tweet_id: res.tweetId,
        posted_at_ms: postedAtMs,
        error_message: null,
      }),
    };
  }

  await db
    .prepare("UPDATE x_posts SET status = 'failed', error_message = ? WHERE id = ?")
    .bind(res.error.slice(0, 500), postId)
    .run();
  return { ok: false, status: 502, error: res.error };
}
