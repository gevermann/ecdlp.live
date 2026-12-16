import { describe, expect, it } from "vitest";
import { hmac } from "@noble/hashes/hmac";
import { sha256 } from "@noble/hashes/sha256";
import { bytesToHex } from "@noble/hashes/utils";
import { createSqliteTestD1 } from "./testD1";
import type { DbClient } from "./db/types";
import {
  createApp,
  CRON_REMINDER_10M,
  CRON_REMINDER_1H,
  resolveScheduledTargetUtcDate,
  runDailyScheduledMaintenance,
  runUpcomingReminderCron,
  withD1ReadRetry,
} from "./index";
import { resolveRouteMetaTags } from "./ogMeta";
import {
  ALL_CURVES,
  canonicalMessage,
  dailyAnchorForDate,
  H2C_DERIVATION_VERSION,
  SMALL_AND_112_PARAMS,
  todayUtcDate,
  type CurveId,
} from "./curves";
import { derivePublicKey, type DerivedPublicKey } from "./crypto";
import {
  buildOAuth1AuthorizationHeader,
  challengeNumberForDate,
  classifySubmissionForX,
  composeDailyDropTweet,
  composeSpecialKeyBreachTweet,
  composeSubmissionTweet,
  composeUpcomingChallengeDraft,
  composeUpcomingReminderTweet,
  extractXConfig,
  maybePostDailyDropToX,
  maybePostSubmissionToX,
  percentEncode,
  postTweetWithOAuth2,
  readXOAuth2Token,
  requiresManualXReview,
  retryXPostById,
  saveXOAuth2Token,
  X_DAILY_FIRST_SOLVE_MIN_RECORD_MS,
  X_MANUAL_REVIEW_MIN_SECURITY_BITS,
  X_MAX_WEIGHTED_CHARS,
  X_OAUTH2_TOKEN_ENDPOINT,
  X_TWEET_ENDPOINT,
  xWeightedLength,
  type XCredentials,
} from "./social";
import {
  buildSubmissionTemplateVars,
  CANARY_BREACH_TEMPLATES,
  countSocialTemplates,
  DAILY_DROP_MILESTONE_TEMPLATES,
  DAILY_DROP_STANDARD_TEMPLATES,
  DAILY_FIRST_MARATHON_TEMPLATES,
  DAILY_FIRST_MODERATE_TEMPLATES,
  FIRST_EVER_BENCHMARK_TEMPLATES,
  FIRST_EVER_GENERAL_TEMPLATES,
  formatXHandleMention,
  RECORD_BENCHMARK_CURVE_TEMPLATES,
  RECORD_BIG_LEAP_TEMPLATES,
  RECORD_PHOTO_FINISH_TEMPLATES,
  RECORD_SOLID_TEMPLATES,
  RECORD_SPRINT_TEMPLATES,
  UPCOMING_10M_TEMPLATES,
  UPCOMING_DROP_TEMPLATES,
} from "./socialTemplates";

const TEST_X_CREDS: XCredentials = {
  apiKey: "test-api-key",
  apiSecret: "test-api-secret",
  accessToken: "test-access-token",
  accessSecret: "test-access-secret",
};

function mod(a: bigint, m: bigint): bigint {
  const r = a % m;
  return r >= 0n ? r : r + m;
}

function modInv(a: bigint, m: bigint): bigint {
  let t = 0n;
  let newT = 1n;
  let r = m;
  let newR = mod(a, m);
  while (newR !== 0n) {
    const q = r / newR;
    [t, newT] = [newT, t - q * newT];
    [r, newR] = [newR, r - q * newR];
  }
  return mod(t, m);
}

function smallAdd(
  P: [bigint, bigint] | null,
  Q: [bigint, bigint] | null,
  p: bigint,
  a: bigint
): [bigint, bigint] | null {
  if (!P) return Q;
  if (!Q) return P;
  if (P[0] === Q[0]) {
    if (mod(P[1] + Q[1], p) === 0n) return null;
    const lam = mod((3n * P[0] * P[0] + a) * modInv(2n * P[1], p), p);
    const rx = mod(lam * lam - 2n * P[0], p);
    const ry = mod(lam * (P[0] - rx) - P[1], p);
    return [rx, ry];
  }
  const lam = mod((Q[1] - P[1]) * modInv(Q[0] - P[0], p), p);
  const rx = mod(lam * lam - P[0] - Q[0], p);
  const ry = mod(lam * (P[0] - rx) - P[1], p);
  return [rx, ry];
}

function smallMul(k: bigint, P: [bigint, bigint], p: bigint, a: bigint): [bigint, bigint] {
  let acc: [bigint, bigint] | null = null;
  let cur: [bigint, bigint] | null = P;
  let n = k;
  while (n > 0n) {
    if ((n & 1n) === 1n) acc = smallAdd(acc, cur, p, a);
    cur = smallAdd(cur, cur, p, a);
    n >>= 1n;
  }
  return acc!;
}

function makeTestKeypair(
  curveId: "ecdlp-36" | "ecdlp-52" | "ecdlp-64" | "ss-36" | "ss-52",
  scalar: bigint,
  round: number
) {
  const c = SMALL_AND_112_PARAMS[curveId];
  const Q = smallMul(scalar, [c.gx, c.gy], c.p, c.a);
  const xHex = Q[0].toString(16).padStart(c.coordBytes * 2, "0");
  const yHex = Q[1].toString(16).padStart(c.coordBytes * 2, "0");
  const prefix = (Q[1] & 1n) === 0n ? "02" : "03";
  const pk: DerivedPublicKey = {
    curveId,
    round,
    compressedHex: prefix + xHex,
    uncompressedHex: "04" + xHex + yHex,
    xHex,
    yHex,
    counter: 0,
    x25519UHex: null,
    derivationVersion: H2C_DERIVATION_VERSION,
  };

  function sign(r: number, handle: string): string {
    const msg = new TextEncoder().encode(canonicalMessage(curveId, r, handle));
    const h = sha256(msg);
    const nBits = c.n.toString(2).length;
    const zFull = BigInt("0x" + bytesToHex(h));
    const z = nBits < 256 ? zFull >> BigInt(256 - nBits) : zFull;
    const kBytes = hmac(sha256, new TextEncoder().encode("x-test-k"), msg);
    const k = (BigInt("0x" + bytesToHex(kBytes)) % (c.n - 2n)) + 1n;
    const R = smallMul(k, [c.gx, c.gy], c.p, c.a);
    const rVal = mod(R[0], c.n);
    let sVal = mod(modInv(k, c.n) * (z + rVal * scalar), c.n);
    if (sVal > c.n >> 1n) sVal = c.n - sVal;
    return (
      rVal.toString(16).padStart(c.coordBytes * 2, "0") +
      sVal.toString(16).padStart(c.coordBytes * 2, "0")
    );
  }

  return { pk, sign };
}

function seedBeacon(rawDb: ReturnType<typeof createSqliteTestD1>["rawDb"], utcDate: string) {
  const anchor = dailyAnchorForDate(utcDate);
  rawDb
    .prepare(
      `INSERT OR IGNORE INTO beacons (round, utc_date, beacon_time_sec, randomness_hex, signature_hex, verified_at_ms)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
    .run(
      anchor.round,
      anchor.utcDate,
      anchor.beaconTimeSec,
      "ab".repeat(32),
      "cd".repeat(48),
      anchor.beaconTimeSec * 1000
    );
  return anchor;
}

describe("X (Twitter) OAuth 1.0a signing, composition & posting pipeline", () => {
  it("percent-encodes per RFC 3986, computes weighted X lengths accurately, and generates RFC 5849 OAuth 1.0a headers", async () => {
    expect(percentEncode("a!b*c'd(e)f")).toBe("a%21b%2Ac%27d%28e%29f");

    // URL always counts as 23 weighted chars regardless of actual length
    const urlTweet = "Check proof: https://ecdlp.live/proof/1234567890?very=long&query=param";
    expect(xWeightedLength(urlTweet)).toBe("Check proof: ".length + 23);
    // Emoji counts as 2 weighted chars (not 1 or 4)
    expect(xWeightedLength("🏆 Hi")).toBe(2 + 3);

    // Deterministic OAuth 1.0a signature with fixed nonce + timestamp
    const h1 = await buildOAuth1AuthorizationHeader({
      method: "POST",
      url: X_TWEET_ENDPOINT,
      credentials: TEST_X_CREDS,
      nonce: "deadbeef1234567890abcdef",
      timestampSec: 1796650000,
    });
    const h2 = await buildOAuth1AuthorizationHeader({
      method: "POST",
      url: X_TWEET_ENDPOINT,
      credentials: TEST_X_CREDS,
      nonce: "deadbeef1234567890abcdef",
      timestampSec: 1796650000,
    });
    expect(h1).toBe(h2);
    expect(h1).toMatch(/^OAuth /);
    expect(h1).toContain('oauth_consumer_key="test-api-key"');
    expect(h1).toContain('oauth_token="test-access-token"');
    expect(h1).toContain('oauth_signature_method="HMAC-SHA1"');
    expect(h1).toContain('oauth_version="1.0"');
    expect(h1).toContain('oauth_signature="');
  });

  it("mutes all 4 in-browser curves and formats <=280 weighted-char tweets with explicit self-reported compute labels", () => {
    for (const browserCurve of ["ecdlp-36", "ecdlp-52", "ss-36", "ss-52"] as const) {
      expect(
        classifySubmissionForX({
          submissionId: 1,
          curveId: browserCurve,
          round: 34599412,
          utcDate: "2026-12-07",
          handle: "speedrunner",
          solveMs: 1200,
          computeMs: 50,
          dailyRank: 1,
          isFirstBlood: true,
          isFirstEver: true,
          isAllTimeRecord: true,
          previousRecordSolveMs: null,
          isProductionBreach: false,
        })
      ).toBeNull();
    }

    // First-ever break on a previously unsolved middle pairing curve
    const firstEver = classifySubmissionForX({
      submissionId: 2100,
      curveId: "mnt4-126",
      round: 34599412,
      utcDate: "2026-12-07",
      handle: "pairing_wizard",
      solveMs: 3_600_000,
      computeMs: 1_200_000,
      dailyRank: 1,
      isFirstBlood: true,
      isFirstEver: true,
      isAllTimeRecord: true,
      previousRecordSolveMs: null,
      isProductionBreach: false,
    });
    expect(firstEver).toEqual({ kind: "first_ever", dedupeKey: "first_ever:mnt4-126" });

    const tweet = composeSubmissionTweet(
      "first_ever",
      {
        submissionId: 2100,
        curveId: "mnt4-126",
        round: 34599412,
        utcDate: "2026-12-07",
        handle: "pairing_wizard",
        solveMs: 3_600_000,
        computeMs: 1_200_000,
        dailyRank: 1,
        isFirstBlood: true,
        isFirstEver: true,
        isAllTimeRecord: true,
        previousRecordSolveMs: null,
        isProductionBreach: false,
      },
      "https://ecdlp.live"
    );
    expect(tweet).toContain("MNT4-126");
    expect(tweet).toContain("self-reported compute:");
    expect(tweet).toContain("https://ecdlp.live/proof/2100");
    expect(xWeightedLength(tweet)).toBeLessThanOrEqual(X_MAX_WEIGHTED_CHARS);

    // Daily drop & upcoming draft stay within 280 weighted chars, use Challenge #N, and never use em-dashes
    expect(challengeNumberForDate("2026-12-06")).toBe(1);
    expect(challengeNumberForDate("2026-12-08")).toBe(3);
    expect(challengeNumberForDate("2023-08-24")).toBeNull();

    const allUnsolved = ALL_CURVES.filter((c) => !c.browserSolvable).map((c) => c.id);
    const dropTweetDec8 = composeDailyDropTweet({
      utcDate: "2026-12-08",
      round: 34628212,
      unsolvedCurveIds: allUnsolved,
      publicOrigin: "https://ecdlp.live",
      currentUtcDate: "2026-12-08",
    });
    expect(dropTweetDec8).toContain("Challenge #3");
    expect(dropTweetDec8).toContain("https://ecdlp.live/day/2026-12-08");
    expect(dropTweetDec8.replace(/https?:\/\/\S+/g, "")).not.toContain("2026-12-08");
    expect(dropTweetDec8).not.toMatch(/[—–]/);
    expect(dropTweetDec8).toContain("6 production canaries");
    expect(dropTweetDec8).not.toMatch(/sext/i);
    expect(xWeightedLength(dropTweetDec8)).toBeLessThanOrEqual(X_MAX_WEIGHTED_CHARS);

    const dropTweetDec9 = composeDailyDropTweet({
      utcDate: "2026-12-09",
      round: 34657012,
      unsolvedCurveIds: allUnsolved,
      publicOrigin: "https://ecdlp.live",
      currentUtcDate: "2026-12-09",
    });
    expect(dropTweetDec9).toContain("Challenge #4");
    expect(dropTweetDec9).toContain("https://ecdlp.live/day/2026-12-09");
    expect(dropTweetDec9.replace(/https?:\/\/\S+/g, "")).not.toContain("2026-12-09");
    expect(dropTweetDec9).not.toMatch(/[—–]/);
    expect(dropTweetDec9).toContain("10 production canaries");
    expect(xWeightedLength(dropTweetDec9)).toBeLessThanOrEqual(X_MAX_WEIGHTED_CHARS);

    // Consecutive 10 days produce 10 distinct daily drop messages, all <=280 chars & zero em-dashes
    const tenDayDrops = new Set<string>();
    for (let dayOffset = 0; dayOffset < 10; dayOffset++) {
      const d = new Date("2026-12-06T00:00:00Z");
      d.setUTCDate(d.getUTCDate() + dayOffset);
      const utc = d.toISOString().slice(0, 10);
      const t = composeDailyDropTweet({
        utcDate: utc,
        round: 34570612 + dayOffset * 28800,
        unsolvedCurveIds: allUnsolved,
        publicOrigin: "https://ecdlp.live",
        currentUtcDate: utc,
      });
      expect(t).toContain(`Challenge #${dayOffset + 1}`);
      expect(t).toContain(`https://ecdlp.live/day/${utc}`);
      expect(t.replace(/https?:\/\/\S+/g, "")).not.toContain(utc);
      expect(t).not.toMatch(/[—–]/);
      expect(xWeightedLength(t)).toBeLessThanOrEqual(X_MAX_WEIGHTED_CHARS);
      tenDayDrops.add(t.split("\n")[0].replace(/Challenge #\d+/, "Challenge #X").replace(/drand #\d+/, "drand #R"));
    }
    expect(tenDayDrops.size).toBe(10);

    const upcoming = composeUpcomingChallengeDraft({
      unsolvedCurveIds: allUnsolved,
      publicOrigin: "https://ecdlp.live",
      nowMs: Date.parse("2026-12-07T22:30:00Z"),
    });
    expect(upcoming).toContain("Challenge #3");
    expect(upcoming).toContain("00:00 UTC");
    expect(upcoming).toContain("https://ecdlp.live/day/2026-12-08");
    expect(upcoming.replace(/https?:\/\/\S+/g, "")).not.toContain("2026-12-08");
    expect(upcoming).not.toMatch(/[—–]/);
    expect(xWeightedLength(upcoming)).toBeLessThanOrEqual(X_MAX_WEIGHTED_CHARS);
  });

  it("posts first-ever, daily first blood, records & daily drops with idempotency, skips when disabled, and gates admin endpoints", async () => {
    const { d1, rawDb } = createSqliteTestD1();
    const utcDay1 = "2026-12-06";
    const utcDay2 = "2026-12-07";
    const anchor1 = seedBeacon(rawDb, utcDay1);
    const anchor2 = seedBeacon(rawDb, utcDay2);

    const kpsDay1 = {
      "ecdlp-36": makeTestKeypair("ecdlp-36", 0x11223n, anchor1.round),
      "ecdlp-52": makeTestKeypair("ecdlp-52", 0x11223344n, anchor1.round),
      "ss-36": makeTestKeypair("ss-36", 0x33445n, anchor1.round),
      "ss-52": makeTestKeypair("ss-52", 0x55667788n, anchor1.round),
      "ecdlp-64": makeTestKeypair("ecdlp-64", 0x1122334455667788n, anchor1.round),
    } as const;
    const kpDay2Ecdlp64 = makeTestKeypair("ecdlp-64", 0x9988776655443322n, anchor2.round);

    const postedPayloads: Array<{ url: string; auth: string | null; text: string }> = [];
    let nextTweetId = 1000;
    const mockXFetch: typeof fetch = async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      const headers = new Headers(init?.headers);
      const body = JSON.parse(String(init?.body ?? "{}")) as { text: string };
      postedPayloads.push({ url, auth: headers.get("authorization"), text: body.text });
      nextTweetId += 1;
      return new Response(JSON.stringify({ data: { id: String(nextTweetId), text: body.text } }), {
        status: 201,
        headers: { "content-type": "application/json" },
      });
    };

    const app = createApp({
      derivePublicKeyFn: (cid, round, rand) => {
        if (round === anchor1.round && cid in kpsDay1) {
          return kpsDay1[cid as keyof typeof kpsDay1].pk;
        }
        if (round === anchor2.round && cid === "ecdlp-64") {
          return kpDay2Ecdlp64.pk;
        }
        return derivePublicKey(cid, round, rand);
      },
      xFetchFn: mockXFetch,
    });

    const liveXEnv = {
      DB: d1,
      ADMIN_TOKEN: "x-admin-secret",
      ENVIRONMENT: "production",
      PUBLIC_ORIGIN: "https://ecdlp.live",
      X_POSTING_ENABLED: "true",
      X_ACCOUNT_HANDLE: "ecdlplive",
      X_API_KEY: TEST_X_CREDS.apiKey,
      X_API_SECRET: TEST_X_CREDS.apiSecret,
      X_ACCESS_TOKEN: TEST_X_CREDS.accessToken,
      X_ACCESS_SECRET: TEST_X_CREDS.accessSecret,
    };

    const waitUntil = async (pred: () => boolean, timeoutMs = 1500) => {
      const deadline = Date.now() + timeoutMs;
      while (!pred() && Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, 15));
      }
    };

    // 1. All 4 in-browser curves produce ZERO x_posts rows and ZERO HTTP calls
    for (const browserCurve of ["ecdlp-36", "ecdlp-52", "ss-36", "ss-52"] as const) {
      const r = await app.fetch(
        new Request("https://ecdlp.live/api/submissions", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            curve_id: browserCurve,
            round: anchor1.round,
            handle: "browser_user",
            signature_hex: kpsDay1[browserCurve].sign(anchor1.round, "browser_user"),
          }),
        }),
        liveXEnv
      );
      expect(r.status).toBe(201);
    }
    await new Promise((r) => setTimeout(r, 25));
    expect(postedPayloads).toHaveLength(0);
    expect(rawDb.prepare("SELECT COUNT(*) AS cnt FROM x_posts").get()?.cnt).toBe(0);

    // 2. First-ever ecdlp-64 solve with X_POSTING_ENABLED="false" logs a 'skipped' draft without calling X API
    const rDisabled = await app.fetch(
      new Request("https://ecdlp.live/api/submissions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          curve_id: "ecdlp-64",
          round: anchor1.round,
          handle: "pioneer64",
          signature_hex: kpsDay1["ecdlp-64"].sign(anchor1.round, "pioneer64"),
          compute_ms: 4200,
        }),
      }),
      { ...liveXEnv, X_POSTING_ENABLED: "false" }
    );
    expect(rDisabled.status).toBe(201);
    await waitUntil(() =>
      Boolean(rawDb.prepare("SELECT id FROM x_posts WHERE dedupe_key = 'first_ever:ecdlp-64'").get())
    );
    expect(postedPayloads).toHaveLength(0);

    const skippedRow = rawDb
      .prepare("SELECT id, kind, status, text FROM x_posts WHERE dedupe_key = 'first_ever:ecdlp-64'")
      .get() as { id: number; kind: string; status: string; text: string } | undefined;
    expect(skippedRow?.kind).toBe("first_ever");
    expect(skippedRow?.status).toBe("skipped");
    expect(skippedRow?.text).toContain("ECDLP-64");
    expect(skippedRow?.text).toContain("2026-12-06");
    expect(skippedRow?.text).not.toMatch(/[—–]/);
    expect(skippedRow?.text).toContain("self-reported compute: 4.200s");

    // 3. Second solve on day 1 (not first blood, not record) creates no X post
    const rSecondSameDay = await app.fetch(
      new Request("https://ecdlp.live/api/submissions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          curve_id: "ecdlp-64",
          round: anchor1.round,
          handle: "runner_up",
          signature_hex: kpsDay1["ecdlp-64"].sign(anchor1.round, "runner_up"),
        }),
      }),
      liveXEnv
    );
    expect(rSecondSameDay.status).toBe(201);
    await new Promise((r) => setTimeout(r, 25));
    expect(postedPayloads).toHaveLength(0);

    // 4. First solve on day 2 triggers live X post (all_time_record since day 2 elapsed < day 1 elapsed)
    const rDay2 = await app.fetch(
      new Request("https://ecdlp.live/api/submissions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          curve_id: "ecdlp-64",
          round: anchor2.round,
          handle: "day2_champ",
          signature_hex: kpDay2Ecdlp64.sign(anchor2.round, "day2_champ"),
          compute_ms: 1500,
        }),
      }),
      liveXEnv
    );
    expect(rDay2.status).toBe(201);
    await waitUntil(() => postedPayloads.length >= 1);
    expect(postedPayloads).toHaveLength(1);
    expect(postedPayloads[0].url).toBe(X_TWEET_ENDPOINT);
    expect(postedPayloads[0].auth).toMatch(/^OAuth /);
    expect(postedPayloads[0].text).toContain("ECDLP-64");
    expect(postedPayloads[0].text).toContain("day2_champ");
    expect(postedPayloads[0].text).toContain("self-reported compute: 1.500s");

    // 5. Daily drop is strictly idempotent per UTC date
    const xCfg = extractXConfig(liveXEnv, "https://ecdlp.live");
    const drop1 = await maybePostDailyDropToX(
      d1,
      xCfg,
      { utcDate: utcDay2, round: anchor2.round },
      mockXFetch
    );
    expect(drop1.outcome).toBe("posted");
    expect(drop1.tweetId).toBe("1002");

    const drop2 = await maybePostDailyDropToX(
      d1,
      xCfg,
      { utcDate: utcDay2, round: anchor2.round },
      mockXFetch
    );
    expect(drop2.outcome).toBe("duplicate");
    expect(postedPayloads).toHaveLength(2);

    // 6. Admin endpoints require auth, support dryRun, block when disabled, publish upcoming, and retry skipped
    const unauth = await app.fetch(new Request("https://ecdlp.live/api/admin/x/posts"), liveXEnv);
    expect(unauth.status).toBe(401);

    const adminListRes = await app.fetch(
      new Request("https://ecdlp.live/api/admin/x/posts", {
        headers: { authorization: "Bearer x-admin-secret" },
      }),
      liveXEnv
    );
    expect(adminListRes.status).toBe(200);
    const adminList = (await adminListRes.json()) as {
      config: { enabled: boolean; credentialsConfigured: boolean; handle: string | null };
      monthlyPostedCount: number;
      unsolvedCurves: Array<{ id: CurveId }>;
      upcomingDraft: string;
      posts: Array<{ id: number; status: string }>;
    };
    expect(adminList.config).toEqual({
      enabled: true,
      credentialsConfigured: true,
      authMode: "oauth1",
      tokenExpiresAtMs: null,
      environment: "production",
      handle: "ecdlplive",
    });
    expect(adminList.monthlyPostedCount).toBe(2);
    expect(adminList.unsolvedCurves.some((c) => c.id === "ecdlp-64")).toBe(false);
    expect(adminList.unsolvedCurves.some((c) => c.id === "mnt4-126")).toBe(true);
    expect(adminList.upcomingDraft).toMatch(/00:00 UTC|drand anchor|Challenge #/);
    expect(adminList.upcomingDraft).toContain("https://ecdlp.live");

    // Disabled env rejects live admin post with 400
    const blockedRes = await app.fetch(
      new Request("https://ecdlp.live/api/admin/x/post", {
        method: "POST",
        headers: {
          authorization: "Bearer x-admin-secret",
          "content-type": "application/json",
        },
        body: JSON.stringify({ text: "New pairing challenges dropping soon! https://ecdlp.live" }),
      }),
      { ...liveXEnv, X_POSTING_ENABLED: "false" }
    );
    expect(blockedRes.status).toBe(400);

    // Dry run succeeds even when disabled
    const dryRes = await app.fetch(
      new Request("https://ecdlp.live/api/admin/x/post", {
        method: "POST",
        headers: {
          authorization: "Bearer x-admin-secret",
          "content-type": "application/json",
        },
        body: JSON.stringify({
          text: "New pairing challenges dropping soon! https://ecdlp.live",
          dryRun: true,
        }),
      }),
      { ...liveXEnv, X_POSTING_ENABLED: "false" }
    );
    expect(dryRes.status).toBe(200);

    // Live manual upcoming announcement succeeds
    const liveUpcomingRes = await app.fetch(
      new Request("https://ecdlp.live/api/admin/x/post", {
        method: "POST",
        headers: {
          authorization: "Bearer x-admin-secret",
          "content-type": "application/json",
        },
        body: JSON.stringify({
          text: "Upcoming: fresh 22-curve drop at 00:00 UTC! https://ecdlp.live",
          kind: "upcoming",
        }),
      }),
      liveXEnv
    );
    expect(liveUpcomingRes.status).toBe(201);
    expect(postedPayloads).toHaveLength(3);

    // Retry the earlier skipped first_ever post cleanly
    const retryRes = await app.fetch(
      new Request("https://ecdlp.live/api/admin/x/post", {
        method: "POST",
        headers: {
          authorization: "Bearer x-admin-secret",
          "content-type": "application/json",
        },
        body: JSON.stringify({ retryPostId: skippedRow!.id }),
      }),
      liveXEnv
    );
    expect(retryRes.status).toBe(200);
    expect(postedPayloads).toHaveLength(4);
    const updatedRow = rawDb
      .prepare("SELECT status, tweet_id FROM x_posts WHERE id = ?")
      .get(skippedRow!.id) as { status: string; tweet_id: string | null };
    expect(updatedRow.status).toBe("posted");
    expect(updatedRow.tweet_id).toBe("1004");
  });

  it("posts via OAuth 2.0 User Context, auto-refreshes expired tokens, and persists rotated refresh tokens in D1", async () => {
    const { d1 } = createSqliteTestD1();
    const now = Date.now();
    await saveXOAuth2Token(d1, {
      accessToken: "expired-access-token",
      refreshToken: "initial-refresh-token",
      expiresAtMs: now - 60_000, // already expired -> forces refresh before POST /2/tweets
      scope: "tweet.read tweet.write users.read offline.access",
      updatedAtMs: now - 7_200_000,
    });

    const calls: Array<{ url: string; auth: string | null; body: string }> = [];
    const mockFetch: typeof fetch = async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      const headers = new Headers(init?.headers);
      const body = String(init?.body ?? "");
      calls.push({ url, auth: headers.get("authorization"), body });

      if (url === X_OAUTH2_TOKEN_ENDPOINT) {
        return new Response(
          JSON.stringify({
            token_type: "bearer",
            expires_in: 7200,
            access_token: "fresh-access-token-2",
            refresh_token: "rotated-refresh-token-2",
            scope: "tweet.read tweet.write users.read offline.access",
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      }

      if (url === X_TWEET_ENDPOINT) {
        expect(headers.get("authorization")).toBe("Bearer fresh-access-token-2");
        return new Response(JSON.stringify({ data: { id: "9001" } }), {
          status: 201,
          headers: { "content-type": "application/json" },
        });
      }

      return new Response("Not Found", { status: 404 });
    };

    const res = await postTweetWithOAuth2(
      d1,
      "Live from @ecdlplive! https://ecdlp.live",
      { clientId: "cid-1", clientSecret: "csec-1" },
      mockFetch
    );
    expect(res).toEqual({ ok: true, tweetId: "9001" });
    expect(calls).toHaveLength(2);
    expect(calls[0].url).toBe(X_OAUTH2_TOKEN_ENDPOINT);
    expect(calls[0].auth).toBe(`Basic ${btoa("cid-1:csec-1")}`);
    expect(calls[0].body).toContain("grant_type=refresh_token");
    expect(calls[0].body).toContain("refresh_token=initial-refresh-token");
    expect(calls[1].url).toBe(X_TWEET_ENDPOINT);

    // Rotated tokens must be persisted back into x_oauth_tokens
    const persisted = await readXOAuth2Token(d1);
    expect(persisted?.accessToken).toBe("fresh-access-token-2");
    expect(persisted?.refreshToken).toBe("rotated-refresh-token-2");
    expect(persisted!.expiresAtMs).toBeGreaterThan(Date.now() + 6000 * 1000);
  });

  it("mutes daily first-solve tweets for curves solved under 10m, never uses 'blood', and posts daily_drop strictly before solve tweets", async () => {
    // 1. Curves whose all-time fastest solve is < 10m are muted for routine daily first-solve tweets
    const sub10mCases = [
      { curveId: "ecdlp-64" as const, previousRecordSolveMs: 1_074, solveMs: 2_500 },
      { curveId: "ss-256" as const, previousRecordSolveMs: 428_872, solveMs: 900_000 },
      { curveId: "ecdlp-96" as const, previousRecordSolveMs: X_DAILY_FIRST_SOLVE_MIN_RECORD_MS - 1, solveMs: 700_000 },
    ];
    for (const tc of sub10mCases) {
      expect(
        classifySubmissionForX({
          submissionId: 50,
          curveId: tc.curveId,
          round: 34628212,
          utcDate: "2026-12-08",
          handle: "solver_x",
          solveMs: tc.solveMs,
          computeMs: null,
          dailyRank: 1,
          isFirstBlood: true,
          isFirstEver: false,
          isAllTimeRecord: false,
          previousRecordSolveMs: tc.previousRecordSolveMs,
          isProductionBreach: false,
        })
      ).toBeNull();
    }

    // 2. Curves with >= 10m all-time record DO post a clean daily first-solve tweet (no "blood" / blood emoji)
    const eligibleInput = {
      submissionId: 51,
      curveId: "mnt4-126" as const,
      round: 34628212,
      utcDate: "2026-12-08",
      handle: "pairing_runner",
      solveMs: 720_000,
      computeMs: 600_000,
      dailyRank: 1,
      isFirstBlood: true,
      isFirstEver: false,
      isAllTimeRecord: false,
      previousRecordSolveMs: X_DAILY_FIRST_SOLVE_MIN_RECORD_MS,
      isProductionBreach: false,
    };
    expect(classifySubmissionForX(eligibleInput)).toEqual({
      kind: "daily_first_blood",
      dedupeKey: "daily_first_blood:mnt4-126:34628212",
    });

    for (const kind of ["canary_breach", "first_ever", "all_time_record", "daily_first_blood"] as const) {
      // Today's challenge omits the redundant YYYY-MM-DD date and uses zero em-dashes
      const todayText = composeSubmissionTweet(kind, eligibleInput, "https://ecdlp.live", {
        currentUtcDate: "2026-12-08",
      });
      expect(todayText).not.toMatch(/blood/i);
      expect(todayText).not.toContain("🩸");
      expect(todayText).not.toMatch(/[—–]/);
      expect(todayText).not.toContain("2026-12-08");
      expect(xWeightedLength(todayText)).toBeLessThanOrEqual(X_MAX_WEIGHTED_CHARS);

      // Previous challenge explicitly includes its YYYY-MM-DD date
      const prevText = composeSubmissionTweet(
        kind,
        { ...eligibleInput, utcDate: "2026-12-07" },
        "https://ecdlp.live",
        { currentUtcDate: "2026-12-08" }
      );
      expect(prevText).toContain("2026-12-07");
      expect(prevText).not.toMatch(/[—–]/);
      expect(xWeightedLength(prevText)).toBeLessThanOrEqual(X_MAX_WEIGHTED_CHARS);
    }

    // 3. End-to-end ordering: submitting today's solve BEFORE the daily cron runs posts daily_drop FIRST
    const { d1, rawDb } = createSqliteTestD1();
    const today = todayUtcDate();
    const todayAnchor = seedBeacon(rawDb, today);
    const kp64 = makeTestKeypair("ecdlp-64", 0x554433221100aabbcn, todayAnchor.round);

    const postedTexts: string[] = [];
    let tweetSeq = 5000;
    const orderedMockFetch: typeof fetch = async (_input, init) => {
      const body = JSON.parse(String(init?.body ?? "{}")) as { text: string };
      // Brief async delay ensures any un-awaited race would fail ordering
      await new Promise((r) => setTimeout(r, 20));
      postedTexts.push(body.text);
      tweetSeq += 1;
      return new Response(JSON.stringify({ data: { id: String(tweetSeq), text: body.text } }), {
        status: 201,
        headers: { "content-type": "application/json" },
      });
    };

    const app = createApp({
      derivePublicKeyFn: (cid, round, rand) =>
        cid === "ecdlp-64" && round === todayAnchor.round ? kp64.pk : derivePublicKey(cid, round, rand),
      xFetchFn: orderedMockFetch,
    });

    const liveEnv = {
      DB: d1,
      ENVIRONMENT: "production",
      PUBLIC_ORIGIN: "https://ecdlp.live",
      X_POSTING_ENABLED: "true",
      X_ACCOUNT_HANDLE: "ecdlplive",
      X_API_KEY: TEST_X_CREDS.apiKey,
      X_API_SECRET: TEST_X_CREDS.apiSecret,
      X_ACCESS_TOKEN: TEST_X_CREDS.accessToken,
      X_ACCESS_SECRET: TEST_X_CREDS.accessSecret,
    };

    const res = await app.fetch(
      new Request("https://ecdlp.live/api/submissions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          curve_id: "ecdlp-64",
          round: todayAnchor.round,
          handle: "early_solver",
          signature_hex: kp64.sign(todayAnchor.round, "early_solver"),
        }),
      }),
      liveEnv
    );
    expect(res.status).toBe(201);

    const deadline = Date.now() + 1500;
    while (postedTexts.length < 2 && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 15));
    }
    expect(postedTexts).toHaveLength(2);
    const todayNum = challengeNumberForDate(today);
    // Daily drop announcement MUST land strictly BEFORE the solve tweet, use Challenge #N without em-dash, and list ECDLP-64 as unsolved at 00:00 UTC
    expect(postedTexts[0]).toContain(`Challenge #${todayNum}`);
    expect(postedTexts[0]).toContain("ECDLP-64");
    expect(postedTexts[0]).not.toMatch(/[—–]/);
    expect(postedTexts[1]).toContain("ECDLP-64");
    expect(postedTexts[1]).toContain("early_solver");
    expect(postedTexts[1]).not.toMatch(/[—–]/);
  });

  it("validates all 125 situational templates for <=280 weighted chars, zero em-dashes, historical comparisons, and speedup awareness", () => {
    expect(countSocialTemplates()).toBeGreaterThanOrEqual(110);

    const checkCandidates = (candidates: string[]) => {
      const fitted = candidates.find((c) => xWeightedLength(c) <= X_MAX_WEIGHTED_CHARS);
      expect(fitted, `Expected at least one <=280 candidate in: ${JSON.stringify(candidates)}`).toBeTruthy();
      for (const c of candidates) {
        expect(c).not.toMatch(/[—–]/);
        expect(c).not.toMatch(/blood/i);
        expect(c).not.toContain("🩸");
      }
    };

    const dailyVars = {
      label: "Challenge #50",
      challengeNum: 50,
      round: 35981812,
      curveCount: ALL_CURVES.length,
      primeCount: 20,
      pairingCount: 14,
      hardestPrimeName: "P-521",
      u6: "Still unbroken: ECCp-109, secp112r1, P-160, P-192, MNT4-126, BN-128 + 6 production canaries.",
      u4: "Still unbroken: ECCp-109, secp112r1, P-160, P-192 +2 more + 6 production canaries.",
      uShort: "12 curves remain unbroken.",
      origin: "https://ecdlp.live",
    };
    for (const b of [...DAILY_DROP_STANDARD_TEMPLATES, ...DAILY_DROP_MILESTONE_TEMPLATES]) {
      checkCandidates(b(dailyVars));
    }

    const upcomingVars = {
      label: "Challenge #51",
      countdown: "1 hour",
      round: 36010612,
      curveCount: ALL_CURVES.length,
      debutNote: ", including 12 new curves",
      u5: "Still unbroken: ECCp-109, secp112r1, P-160, P-192, MNT4-126 +1 more + 6 production canaries.",
      u3: "Still unbroken: ECCp-109, secp112r1, P-160 +3 more + 6 production canaries.",
      origin: "https://ecdlp.live",
    };
    for (const b of [...UPCOMING_DROP_TEMPLATES, ...UPCOMING_10M_TEMPLATES]) {
      checkCandidates(b(upcomingVars));
    }

    // Worst-case long handle + compute note + historical benchmark curve (ECCp-109, secp112r1, BLS12-381)
    const testSolverLinks = {
      cryptographic_marathoner: { x: "crypto_mar_1234" },
      quantum_canary_tester: { x: "q_canary_tester" },
      vault_breaker: { x: "vault_breaker_x" },
      cluster_alice: { x: "cluster_alice_x" },
      gunnar: { x: "dadstrengthday" },
      grittygrease: { x: "grittygrease" },
    };

    const historicVars = buildSubmissionTemplateVars({
      curveId: "secp112r1",
      handle: "cryptographic_marathoner",
      solveMs: 42_000_000,
      computeMs: 39_500_000,
      previousRecordSolveMs: 250_000_000,
      utcDate: "2026-12-08",
      currentUtcDate: "2026-12-08",
      challengeLabel: "Challenge #3",
      round: 34628212,
      proofUrl: "https://ecdlp.live/proof/999999",
      solverLinks: testSolverLinks,
    });

    // Only handles with a reviewed mapping get @mentioned; unmapped handles stay plain text.
    expect(formatXHandleMention("grittygrease", testSolverLinks)).toBe("@grittygrease");
    expect(formatXHandleMention("@grittygrease", testSolverLinks)).toBe("@grittygrease");
    expect(formatXHandleMention("@@grittygrease", testSolverLinks)).toBe("@grittygrease");
    expect(formatXHandleMention("gunnar", testSolverLinks)).toBe("@dadstrengthday");
    expect(formatXHandleMention("Gunnar", testSolverLinks)).toBe("Gunnar");
    expect(formatXHandleMention("Hatted_Magi", testSolverLinks)).toBe("Hatted_Magi");
    expect(formatXHandleMention("@Hatted_Magi", testSolverLinks)).toBe("Hatted_Magi");
    expect(formatXHandleMention("@@Hatted_Magi", testSolverLinks)).toBe("Hatted_Magi");
    expect(formatXHandleMention("toString", testSolverLinks)).toBe("toString");
    expect(formatXHandleMention("@@@", testSolverLinks)).toBe("");

    for (const b of [
      ...FIRST_EVER_BENCHMARK_TEMPLATES,
      ...FIRST_EVER_GENERAL_TEMPLATES,
      ...RECORD_BIG_LEAP_TEMPLATES,
      ...RECORD_BENCHMARK_CURVE_TEMPLATES,
      ...RECORD_SOLID_TEMPLATES,
      ...RECORD_PHOTO_FINISH_TEMPLATES,
      ...RECORD_SPRINT_TEMPLATES,
      ...DAILY_FIRST_MODERATE_TEMPLATES,
      ...DAILY_FIRST_MARATHON_TEMPLATES,
    ]) {
      const cands = b(historicVars);
      checkCandidates(cands);
      for (const c of cands) {
        expect(c).toContain("@crypto_mar_1234");
        expect(c).not.toContain("@@");
        expect(c.startsWith("@"), `tweet must not start with @ (X reply suppression): ${c}`).toBe(false);
      }
    }

    const breachVars = buildSubmissionTemplateVars({
      curveId: "bls12-381",
      handle: "quantum_canary_tester",
      solveMs: 18_000_000,
      computeMs: 12_000_000,
      previousRecordSolveMs: null,
      utcDate: "2026-12-08",
      currentUtcDate: "2026-12-08",
      challengeLabel: "Challenge #3",
      round: 34628212,
      proofUrl: "https://ecdlp.live/proof/1000000",
      solverLinks: testSolverLinks,
    });
    for (const b of CANARY_BREACH_TEMPLATES) {
      const cands = b(breachVars);
      checkCandidates(cands);
      for (const c of cands) {
        expect(c).toContain("@q_canary_tester");
        expect(c).not.toContain("@@");
        expect(c.startsWith("@")).toBe(false);
      }
    }

    const specialTweet = composeSpecialKeyBreachTweet(
      { slug: "satoshi-genesis", handle: "vault_breaker", proofId: 7 },
      "https://ecdlp.live",
      testSolverLinks
    );
    expect(specialTweet).toContain("@vault_breaker_x");
    expect(specialTweet).not.toContain("@@");
    expect(specialTweet.startsWith("@")).toBe(false);

    const unmappedSpecialTweet = composeSpecialKeyBreachTweet(
      { slug: "satoshi-genesis", handle: "anon_breaker", proofId: 8 },
      "https://ecdlp.live",
      testSolverLinks
    );
    expect(unmappedSpecialTweet).toContain("anon_breaker");
    expect(unmappedSpecialTweet).not.toContain("@anon_breaker");

    // Verify historical comparison appears automatically for ECCp-109, secp112r1, and massive speedup on SS-256
    const eccp109First = composeSubmissionTweet(
      "first_ever",
      {
        submissionId: 3001,
        curveId: "eccp-109",
        round: 34628212,
        utcDate: "2026-12-08",
        handle: "cluster_alice",
        solveMs: 14 * 3_600_000,
        computeMs: null,
        dailyRank: 1,
        isFirstBlood: true,
        isFirstEver: true,
        isAllTimeRecord: true,
        previousRecordSolveMs: null,
        isProductionBreach: false,
      },
      "https://ecdlp.live",
      { currentUtcDate: "2026-12-08", solverLinks: testSolverLinks }
    );
    expect(eccp109First).toContain("@cluster_alice_x");
    expect(eccp109First.startsWith("@")).toBe(false);
    expect(eccp109First).toMatch(/549 days|10,000 PCs/);

    const secp112First = composeSubmissionTweet(
      "first_ever",
      {
        submissionId: 3002,
        curveId: "secp112r1",
        round: 34628212,
        utcDate: "2026-12-08",
        handle: "ps3_nostalgia",
        solveMs: 18 * 3_600_000,
        computeMs: null,
        dailyRank: 1,
        isFirstBlood: true,
        isFirstEver: true,
        isAllTimeRecord: true,
        previousRecordSolveMs: null,
        isProductionBreach: false,
      },
      "https://ecdlp.live",
      { currentUtcDate: "2026-12-08" }
    );
    expect(secp112First).toMatch(/PS3|PlayStation 3/);

    const ss256Leap = composeSubmissionTweet(
      "all_time_record",
      {
        submissionId: 2481,
        curveId: "ss-256",
        round: 34628212,
        utcDate: "2026-12-08",
        handle: "Hatted_Magi",
        solveMs: 428_872,
        computeMs: null,
        dailyRank: 1,
        isFirstBlood: true,
        isFirstEver: false,
        isAllTimeRecord: true,
        previousRecordSolveMs: 81_073_514,
        isProductionBreach: false,
      },
      "https://ecdlp.live",
      { currentUtcDate: "2026-12-08" }
    );
    expect(ss256Leap).toContain("Hatted_Magi");
    expect(ss256Leap).not.toContain("@Hatted_Magi");
    expect(ss256Leap.startsWith("@")).toBe(false);
    expect(ss256Leap).toContain("189x");

    // Milestone Challenge #50 triggers a distinct milestone template
    const allUnsolved = ALL_CURVES.filter((c) => !c.browserSolvable).map((c) => c.id);
    const milestone50 = composeDailyDropTweet({
      utcDate: "2027-01-24", // 49 days after 2026-12-06 => Challenge #50
      round: 35981812,
      unsolvedCurveIds: allUnsolved,
      publicOrigin: "https://ecdlp.live",
      currentUtcDate: "2027-01-24",
    });
    expect(milestone50).toContain("Challenge #50");
    expect(milestone50).not.toMatch(/[—–]/);

    // Upcoming frontier milestone curves include accurate historical anchors and stay <=280 chars
    for (const [cid, expectedPattern] of [
      ["mnt4-126", /ordinary|k=4|503-bit/i],
      ["ss-320", /640-bit|595-bit/i],
      ["ss-384", /768-bit|384-bit/i],
      ["bn-128", /114-bit|2\^64/i],
    ] as const) {
      const msg = composeSubmissionTweet(
        "first_ever",
        {
          submissionId: 4000,
          curveId: cid,
          round: 34628212,
          utcDate: "2026-12-08",
          handle: "frontier_solver",
          solveMs: 36 * 3_600_000,
          computeMs: 28 * 3_600_000,
          dailyRank: 1,
          isFirstBlood: true,
          isFirstEver: true,
          isAllTimeRecord: true,
          previousRecordSolveMs: null,
          isProductionBreach: false,
        },
        "https://ecdlp.live",
        { currentUtcDate: "2026-12-08" }
      );
      expect(xWeightedLength(msg), `${cid} tweet length`).toBeLessThanOrEqual(X_MAX_WEIGHTED_CHARS);
      expect(msg, `${cid} benchmark context`).toMatch(expectedPattern);
      expect(msg).not.toMatch(/[—–]/);
    }
  });

  it("holds >=60-bit milestone curves (SS-384, BN-128, P-160, P-192) and all production canaries for independent review before posting to X", async () => {
    expect(X_MANUAL_REVIEW_MIN_SECURITY_BITS).toBe(60);
    // Below 60-bit effective security auto-posts normally
    for (const autoCurve of ["ecdlp-64", "ecdlp-96", "eccp-109", "secp112r1", "ss-256", "mnt4-126", "ss-320"] as const) {
      expect(requiresManualXReview(autoCurve), `${autoCurve} should auto-post`).toBe(false);
    }
    // >= 60-bit and production canaries MUST hold for human verification
    for (const heldCurve of [
      "curve125",
      "eccp-131",
      "secp144k1",
      "ss-384",
      "bn-128",
      "p160",
      "p192",
      "ed25519",
      "secp256k1",
      "p256",
      "p384",
      "ed448",
      "p521",
      "bn254",
      "bls12-381",
    ] as const) {
      expect(requiresManualXReview(heldCurve), `${heldCurve} should require manual review`).toBe(true);
    }

    const { d1 } = createSqliteTestD1();
    const cfg = extractXConfig(
      {
        ENVIRONMENT: "production",
        PUBLIC_ORIGIN: "https://ecdlp.live",
        X_POSTING_ENABLED: "true",
        X_ACCOUNT_HANDLE: "ecdlplive",
        X_API_KEY: TEST_X_CREDS.apiKey,
        X_API_SECRET: TEST_X_CREDS.apiSecret,
        X_ACCESS_TOKEN: TEST_X_CREDS.accessToken,
        X_ACCESS_SECRET: TEST_X_CREDS.accessSecret,
      },
      "https://ecdlp.live"
    );

    const posted: string[] = [];
    const mockFetch: typeof fetch = async (_url, init) => {
      const parsed = JSON.parse(String(init?.body ?? "{}")) as { text?: string };
      posted.push(parsed.text ?? "");
      return new Response(JSON.stringify({ data: { id: `approved_${posted.length}` } }), {
        status: 201,
        headers: { "content-type": "application/json" },
      });
    };

    // 1. P-160 first-ever break queues as skipped/held even with live X credentials
    const p160Res = await maybePostSubmissionToX(
      d1,
      cfg,
      {
        submissionId: 5001,
        curveId: "p160",
        round: 34628212,
        utcDate: "2026-12-08",
        handle: "anomaly_check",
        solveMs: 7_200_000,
        computeMs: null,
        dailyRank: 1,
        isFirstBlood: true,
        isFirstEver: true,
        isAllTimeRecord: true,
        previousRecordSolveMs: null,
        isProductionBreach: false,
      },
      mockFetch
    );
    expect(p160Res?.outcome).toBe("skipped");
    expect(p160Res?.error).toContain("independent offline verification");
    expect(posted).toHaveLength(0);

    // 2. BN254 production canary breach ALSO queues as held (blast radius stays scoped in draft)
    const bn254Res = await maybePostSubmissionToX(
      d1,
      cfg,
      {
        submissionId: 5002,
        curveId: "bn254",
        round: 34628212,
        utcDate: "2026-12-08",
        handle: "canary_auditor",
        solveMs: 14_400_000,
        computeMs: null,
        dailyRank: 1,
        isFirstBlood: true,
        isFirstEver: true,
        isAllTimeRecord: true,
        previousRecordSolveMs: null,
        isProductionBreach: true,
      },
      mockFetch
    );
    expect(bn254Res?.outcome).toBe("skipped");
    expect(bn254Res?.text).toContain("CANARY BREACH: BN254");
    expect(bn254Res?.text).toContain("pairing-specific");
    expect(posted).toHaveLength(0);

    // 3. After operator independently verifies bundle, /admin "Post now" (retryXPostById) publishes cleanly
    const approved = await retryXPostById(d1, cfg, bn254Res!.postId!, mockFetch);
    expect(approved.ok).toBe(true);
    expect(posted).toHaveLength(1);
    expect(posted[0]).toContain("CANARY BREACH: BN254");
  });

  it("wakes early before 00:00 UTC, targets the upcoming day, sleeps until beacon drop, retries transient early 404s, and stays idempotent on fallback cron", async () => {
    // 1. Target-date resolution across early-wake window & year rollover
    expect(resolveScheduledTargetUtcDate(Date.UTC(2026, 11, 8, 23, 58, 0))).toBe("2026-12-09");
    expect(resolveScheduledTargetUtcDate(Date.UTC(2026, 11, 8, 23, 59, 59, 999))).toBe("2026-12-09");
    expect(resolveScheduledTargetUtcDate(Date.UTC(2026, 11, 9, 0, 0, 0, 0))).toBe("2026-12-09");
    expect(resolveScheduledTargetUtcDate(Date.UTC(2026, 11, 9, 0, 2, 0, 0))).toBe("2026-12-09");
    expect(resolveScheduledTargetUtcDate(Date.UTC(2026, 11, 8, 23, 54, 59, 999))).toBe("2026-12-08");
    expect(resolveScheduledTargetUtcDate(Date.UTC(2026, 11, 31, 23, 58, 12))).toBe("2027-01-01");

    // 2. End-to-end early cron run at 23:58:05 UTC targeting 2026-12-09
    const { d1 } = createSqliteTestD1();
    const targetAnchor = dailyAnchorForDate("2026-12-09");
    let fakeNowMs = Date.UTC(2026, 11, 8, 23, 58, 5, 0);
    const sleeps: number[] = [];
    let fetchCalls = 0;
    const postedTweets: string[] = [];

    const mockXFetch: typeof fetch = async (_input, init) => {
      const parsed = JSON.parse(String(init?.body ?? "{}")) as { text?: string };
      postedTweets.push(parsed.text ?? "");
      return new Response(
        JSON.stringify({ data: { id: `cron_${postedTweets.length}`, text: parsed.text } }),
        { status: 201, headers: { "content-type": "application/json" } }
      );
    };

    const env = {
      DB: d1,
      ENVIRONMENT: "production",
      PUBLIC_ORIGIN: "https://ecdlp.live",
      X_POSTING_ENABLED: "true",
      X_ACCOUNT_HANDLE: "ecdlplive",
      X_API_KEY: TEST_X_CREDS.apiKey,
      X_API_SECRET: TEST_X_CREDS.apiSecret,
      X_ACCESS_TOKEN: TEST_X_CREDS.accessToken,
      X_ACCESS_SECRET: TEST_X_CREDS.accessSecret,
    };

    const fakeBeaconFn = async (
      db: DbClient,
      round: number,
      utcDate: string,
      beaconTimeSec: number
    ) => {
      fetchCalls++;
      if (fetchCalls === 1) {
        throw new Error("HTTP 404: round not yet published");
      }
      const rand = "ef".repeat(32);
      const sig = "ab".repeat(48);
      await db
        .prepare(
          `INSERT OR IGNORE INTO beacons (round, utc_date, beacon_time_sec, randomness_hex, signature_hex, verified_at_ms)
           VALUES (?, ?, ?, ?, ?, ?)`
        )
        .bind(round, utcDate, beaconTimeSec, rand, sig, fakeNowMs)
        .run();
      return {
        round,
        utcDate,
        beaconTimeSec,
        randomnessHex: rand,
        signatureHex: sig,
        blsVerified: true,
      };
    };

    const earlyRes = await runDailyScheduledMaintenance(
      env,
      { cron: "58 23 * * *", scheduledTime: Date.UTC(2026, 11, 8, 23, 58, 0) },
      {
        xFetchFn: mockXFetch,
        nowFn: () => fakeNowMs,
        sleepFn: async (ms) => {
          sleeps.push(ms);
          fakeNowMs += ms;
        },
        fetchBeaconFn: fakeBeaconFn,
      }
    );

    const expectedInitialWait =
      targetAnchor.beaconTimeSec * 1000 + 250 - Date.UTC(2026, 11, 8, 23, 58, 5, 0);
    expect(earlyRes.utcDate).toBe("2026-12-09");
    expect(earlyRes.round).toBe(targetAnchor.round);
    expect(earlyRes.waitedMs).toBe(expectedInitialWait);
    expect(earlyRes.beaconAttempts).toBe(2);
    expect(earlyRes.materializedCurves).toBe(34);
    expect(earlyRes.xDropOutcome).toBe("posted");
    expect(sleeps).toEqual([expectedInitialWait, 400]);
    expect(postedTweets).toHaveLength(1);
    expect(postedTweets[0]).toContain(`Challenge #${challengeNumberForDate("2026-12-09")}`);

    // 3. Fallback cron at 00:02:00 UTC does zero wait and zero duplicate tweets
    fakeNowMs = Date.UTC(2026, 11, 9, 0, 2, 0, 0);
    const fallbackSleeps: number[] = [];
    const fallbackRes = await runDailyScheduledMaintenance(
      env,
      { cron: "2 0 * * *", scheduledTime: Date.UTC(2026, 11, 9, 0, 2, 0) },
      {
        xFetchFn: mockXFetch,
        nowFn: () => fakeNowMs,
        sleepFn: async (ms) => {
          fallbackSleeps.push(ms);
          fakeNowMs += ms;
        },
        fetchBeaconFn: fakeBeaconFn,
      }
    );
    expect(fallbackRes.utcDate).toBe("2026-12-09");
    expect(fallbackRes.waitedMs).toBe(0);
    expect(fallbackRes.xDropOutcome).toBe("duplicate");
    expect(fallbackSleeps).toEqual([]);
    expect(postedTweets).toHaveLength(1);
  });

  it("posts distinct, idempotent 1h (23:00 UTC) and 10m (23:50 UTC) pre-announcement reminders before the 00:00 UTC daily drop", async () => {
    const { d1 } = createSqliteTestD1();
    const postedTweets: string[] = [];
    const mockXFetch: typeof fetch = async (_input, init) => {
      const parsed = JSON.parse(String(init?.body ?? "{}")) as { text?: string };
      postedTweets.push(parsed.text ?? "");
      return new Response(
        JSON.stringify({ data: { id: `rem_${postedTweets.length}`, text: parsed.text } }),
        { status: 201, headers: { "content-type": "application/json" } }
      );
    };

    const env = {
      DB: d1,
      ENVIRONMENT: "production",
      PUBLIC_ORIGIN: "https://ecdlp.live",
      X_POSTING_ENABLED: "true",
      X_ACCOUNT_HANDLE: "ecdlplive",
      X_API_KEY: TEST_X_CREDS.apiKey,
      X_API_SECRET: TEST_X_CREDS.apiSecret,
      X_ACCESS_TOKEN: TEST_X_CREDS.accessToken,
      X_ACCESS_SECRET: TEST_X_CREDS.accessSecret,
    };

    // 1. 1h reminder at 2026-12-08 23:00 UTC targeting 2026-12-09 (Challenge #4, 12 new curves debuting)
    const r1h = await runUpcomingReminderCron(
      env,
      "1h",
      { cron: CRON_REMINDER_1H, scheduledTime: Date.UTC(2026, 11, 8, 23, 0, 0) },
      { xFetchFn: mockXFetch, nowFn: () => Date.UTC(2026, 11, 8, 23, 0, 2) }
    );
    expect(r1h.nextUtcDate).toBe("2026-12-09");
    expect(r1h.xOutcome).toBe("posted");
    expect(r1h.text).toContain("Challenge #4");
    expect(r1h.text).toContain("1 hour");
    expect(r1h.text).toContain("12 new curves");
    expect(r1h.text).not.toContain("—");
    expect(xWeightedLength(r1h.text)).toBeLessThanOrEqual(X_MAX_WEIGHTED_CHARS);

    // Re-running 1h cron is strictly idempotent
    const r1hDup = await runUpcomingReminderCron(
      env,
      "1h",
      { cron: CRON_REMINDER_1H, scheduledTime: Date.UTC(2026, 11, 8, 23, 0, 0) },
      { xFetchFn: mockXFetch, nowFn: () => Date.UTC(2026, 11, 8, 23, 0, 30) }
    );
    expect(r1hDup.xOutcome).toBe("duplicate");
    expect(postedTweets).toHaveLength(1);

    // 2. 10m reminder at 2026-12-08 23:50 UTC targeting 2026-12-09 (distinct wording from 1h)
    const r10m = await runUpcomingReminderCron(
      env,
      "10m",
      { cron: CRON_REMINDER_10M, scheduledTime: Date.UTC(2026, 11, 8, 23, 50, 0) },
      { xFetchFn: mockXFetch, nowFn: () => Date.UTC(2026, 11, 8, 23, 50, 1) }
    );
    expect(r10m.nextUtcDate).toBe("2026-12-09");
    expect(r10m.xOutcome).toBe("posted");
    expect(r10m.text).toContain("Challenge #4");
    expect(r10m.text).toMatch(/10|Ten/i);
    expect(r10m.text).toContain("12 new curves");
    expect(r10m.text).not.toBe(r1h.text);
    expect(r10m.text).not.toContain("—");
    expect(xWeightedLength(r10m.text)).toBeLessThanOrEqual(X_MAX_WEIGHTED_CHARS);
    expect(postedTweets).toHaveLength(2);

    // Dec 10 debuts MNT6-124, BLS12-184, MNT4-298, BLS12-256, and BLS24-509 (5 new curves)
    const dec10Reminder = composeUpcomingReminderTweet({
      nextUtcDate: "2026-12-10",
      lead: "10m",
      unsolvedCurveIds: ["p160", "p192", "ed25519"],
      publicOrigin: "https://ecdlp.live",
    });
    expect(dec10Reminder).toContain("Challenge #5");
    expect(dec10Reminder).toContain("6 new curves");
    expect(dec10Reminder).toContain("https://ecdlp.live/day/2026-12-10");
    expect(xWeightedLength(dec10Reminder)).toBeLessThanOrEqual(X_MAX_WEIGHTED_CHARS);

    // Normal non-debut day omits the debut clause cleanly
    const dec11Reminder = composeUpcomingReminderTweet({
      nextUtcDate: "2026-12-11",
      lead: "10m",
      unsolvedCurveIds: ["p160", "p192", "ed25519"],
      publicOrigin: "https://ecdlp.live",
    });
    expect(dec11Reminder).toContain("Challenge #6");
    expect(dec11Reminder).not.toContain("new curves");
    expect(dec11Reminder).toContain("https://ecdlp.live/day/2026-12-11");
    expect(xWeightedLength(dec11Reminder)).toBeLessThanOrEqual(X_MAX_WEIGHTED_CHARS);
  });

  it("resolves fresh per-day OG metadata for /day/YYYY-MM-DD (active, upcoming debut, pairing, invalid) and retries transient D1 read blips once", async () => {
    const { d1 } = createSqliteTestD1();

    // 1. Upcoming Dec 10 reminder unfurl on Dec 9: shows 38 curves + debut names + fresh &day=2026-12-10 image
    const upcomingMeta = await resolveRouteMetaTags(
      new URL("https://ecdlp.live/day/2026-12-10"),
      d1,
      { publicOrigin: "https://ecdlp.live", todayDate: "2026-12-09" }
    );
    expect(upcomingMeta).not.toBeNull();
    expect(upcomingMeta!.title).toBe("Challenge #5 (2026-12-10 UTC) | ecdlp.live");
    expect(upcomingMeta!.canonicalUrl).toBe("https://ecdlp.live/day/2026-12-10");
    expect(upcomingMeta!.imageUrl).toContain("-2026-12-10");
    expect(upcomingMeta!.description).toContain("40 fresh elliptic curve public keys");
    expect(upcomingMeta!.description).toContain("MNT6-124, BLS12-184, SS-512, MNT4-298, BLS12-256, BLS24-509");

    // 2. Active day on Dec 10 with ?track=pairing selects pairing OG image + &day=2026-12-10
    const activePairingMeta = await resolveRouteMetaTags(
      new URL("https://ecdlp.live/day/2026-12-10?track=pairing"),
      d1,
      { publicOrigin: "https://ecdlp.live", todayDate: "2026-12-10" }
    );
    expect(activePairingMeta).not.toBeNull();
    expect(activePairingMeta!.imageUrl).toContain("/og-pairings.png");
    expect(activePairingMeta!.imageUrl).toContain("-2026-12-10");
    expect(activePairingMeta!.canonicalUrl).toBe("https://ecdlp.live/day/2026-12-10?track=pairing");

    // 3. Far-future or malformed /day/ dates return null (no spoofed OG cards)
    expect(
      await resolveRouteMetaTags(new URL("https://ecdlp.live/day/2099-01-01"), d1, {
        todayDate: "2026-12-09",
      })
    ).toBeNull();
    expect(
      await resolveRouteMetaTags(new URL("https://ecdlp.live/day/2026-02-30"), d1, {
        todayDate: "2026-12-09",
      })
    ).toBeNull();

    // 4. withD1ReadRetry recovers from a single transient D1_ERROR blip and does not retry non-transient errors
    let transientAttempts = 0;
    const recovered = await withD1ReadRetry(
      "/api/overview",
      async () => {
        transientAttempts += 1;
        if (transientAttempts === 1) throw new Error("D1_ERROR: Network connection lost");
        return "ok";
      },
      0
    );
    expect(recovered).toBe("ok");
    expect(transientAttempts).toBe(2);

    let logicAttempts = 0;
    await expect(
      withD1ReadRetry(
        "/api/overview",
        async () => {
          logicAttempts += 1;
          throw new Error("Invalid query parameter");
        },
        0
      )
    ).rejects.toThrow("Invalid query parameter");
    expect(logicAttempts).toBe(1);
  });

  it("avoids exaggerated 'Historic break' phrasing and rotates openers against recentTexts", () => {
    const baseInput = {
      submissionId: 2787,
      curveId: "mnt4-126" as const,
      round: 34657012,
      utcDate: "2026-12-09",
      handle: "Raullen",
      solveMs: 6_176_126,
      computeMs: null,
      dailyRank: 1,
      isFirstBlood: true,
      isFirstEver: true,
      isAllTimeRecord: true,
      previousRecordSolveMs: null,
      isProductionBreach: false,
    };
    const first = composeSubmissionTweet("first_ever", baseInput, "https://ecdlp.live", {
      currentUtcDate: "2026-12-09",
    });
    expect(first).not.toMatch(/historic break/i);

    // Even with the exact same hash seed (guaranteed pool collision), passing `first`
    // in `recentTexts` must rotate to a template with a distinct opening phrase.
    const second = composeSubmissionTweet("first_ever", baseInput, "https://ecdlp.live", {
      currentUtcDate: "2026-12-09",
      recentTexts: [first],
    });
    expect(second).not.toMatch(/historic break/i);
    const opener = (s: string) =>
      s.trim().toLowerCase().replace(/[^a-z0-9\s]+/g, " ").split(/\s+/).slice(0, 2).join(" ");
    expect(opener(second)).not.toBe(opener(first));
  });
});
