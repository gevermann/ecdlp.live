import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { bytesToHex } from "@noble/hashes/utils";
import {
  ALL_CURVES,
  canonicalMessage,
  dailyAnchorForDate,
  DRAND_QUICKNET,
  getActiveAuxiliaryCurves,
  getActiveCurves,
  getActivePairingLadderCurves,
  getActivePrimeLadderCurves,
  getCurveMinDate,
  isCurveActiveOnDate,
  type CurveId,
} from "./curves";
import {
  encodeFourQFieldElem,
  encodeFourQPoint,
  FOURQ_G,
  FOURQ_N,
  fourQScalarMulRaw,
  signSchnorrQWithScalar,
} from "./fourq";
import { createApp, runDailyScheduledMaintenance } from "./index";
import { resolveRouteMetaTags } from "./ogMeta";
import { createSqliteTestD1 } from "./testD1";

const SCHEDULED_2026_12_09_IDS: readonly CurveId[] = [
  "curve125",
  "eccp-131",
  "secp144k1",
  "fourq",
  "brainpoolp256r1",
  "ed448",
  "p521",
  "bn-96",
  "ss-320",
  "cp3-240",
  "mnt6-159",
  "ss-384",
];

const SCHEDULED_2026_12_10_IDS: readonly CurveId[] = [
  "mnt6-124",
  "bls12-184",
  "ss-512",
  "mnt4-298",
  "bls12-256",
  "bls24-509",
];

const SCHEDULED_2026_12_13_IDS: readonly CurveId[] = ["ss-68", "ss-224"];

function seedBeacon(rawDb: ReturnType<typeof createSqliteTestD1>["rawDb"], utcDate: string) {
  const anchor = dailyAnchorForDate(utcDate);
  const randHex = "a5".repeat(32);
  const sigHex = "b7".repeat(48);
  rawDb
    .prepare(
      `INSERT OR IGNORE INTO beacons (round, utc_date, beacon_time_sec, randomness_hex, signature_hex, verified_at_ms)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
    .run(anchor.round, anchor.utcDate, anchor.beaconTimeSec, randHex, sigHex, anchor.beaconTimeSec * 1000);
  return { ...anchor, randomnessHex: randHex, signatureHex: sigHex };
}

describe("Curve startDate scheduling & automatic midnight UTC rollover", () => {
  it("marks exactly the 12 new curves with startDate 2026-12-09 and partitions 22 active on Dec 8 -> 34 on Dec 9", () => {
    const scheduled = ALL_CURVES.filter((c) => c.startDate === "2026-12-09").map((c) => c.id);
    expect(scheduled).toEqual(SCHEDULED_2026_12_09_IDS);

    expect(getActiveCurves("2026-12-08")).toHaveLength(22);
    expect(getActivePrimeLadderCurves("2026-12-08")).toHaveLength(13);
    expect(getActivePairingLadderCurves("2026-12-08")).toHaveLength(8);
    expect(getActiveAuxiliaryCurves("2026-12-08").map((c) => c.id)).toEqual(["ss-256"]);

    expect(getActiveCurves("2026-12-09")).toHaveLength(34);
    expect(getActivePrimeLadderCurves("2026-12-09")).toHaveLength(18);
    expect(getActivePairingLadderCurves("2026-12-09")).toHaveLength(11);
    expect(getActiveAuxiliaryCurves("2026-12-09")).toHaveLength(5);

    const scheduledDec10 = ALL_CURVES.filter((c) => c.startDate === "2026-12-10").map((c) => c.id);
    expect(scheduledDec10).toEqual(SCHEDULED_2026_12_10_IDS);
    expect(getActiveCurves("2026-12-10")).toHaveLength(40);
    expect(getActivePrimeLadderCurves("2026-12-10")).toHaveLength(18);
    expect(getActivePairingLadderCurves("2026-12-10")).toHaveLength(16);
    expect(getActiveAuxiliaryCurves("2026-12-10")).toHaveLength(6);
    for (const id of SCHEDULED_2026_12_10_IDS) {
      expect(isCurveActiveOnDate(id, "2026-12-09")).toBe(false);
      expect(isCurveActiveOnDate(id, "2026-12-10")).toBe(true);
      expect(getCurveMinDate(id)).toBe("2026-12-10");
    }

    const scheduledDec13 = ALL_CURVES.filter((c) => c.startDate === "2026-12-13").map((c) => c.id);
    expect(scheduledDec13).toEqual(SCHEDULED_2026_12_13_IDS);
    expect(getActiveCurves("2026-12-12")).toHaveLength(40);
    expect(getActiveAuxiliaryCurves("2026-12-12")).toHaveLength(6);
    expect(getActiveCurves("2026-12-13")).toHaveLength(42);
    expect(getActivePrimeLadderCurves("2026-12-13")).toHaveLength(18);
    expect(getActivePairingLadderCurves("2026-12-13")).toHaveLength(16);
    expect(getActiveAuxiliaryCurves("2026-12-13")).toHaveLength(8);
    for (const id of SCHEDULED_2026_12_13_IDS) {
      expect(isCurveActiveOnDate(id, "2026-12-12")).toBe(false);
      expect(isCurveActiveOnDate(id, "2026-12-13")).toBe(true);
      expect(getCurveMinDate(id)).toBe("2026-12-13");
    }

    for (const id of SCHEDULED_2026_12_09_IDS) {
      expect(isCurveActiveOnDate(id, "2026-12-08")).toBe(false);
      expect(isCurveActiveOnDate(id, "2026-12-09")).toBe(true);
      expect(getCurveMinDate(id)).toBe("2026-12-09");
    }
    expect(getCurveMinDate("ecdlp-36")).toBe(DRAND_QUICKNET.minContestDate);
    expect(getCurveMinDate("eccp-109")).toBe(DRAND_QUICKNET.minContestDate);
  });

  it("completely hides all 11 scheduled curves across every API, SEO route, and SSR meta at 2026-12-08T23:59:59Z", async () => {
    const { d1, rawDb } = createSqliteTestD1({ applyAllMigrations: true });
    const dec8 = seedBeacon(rawDb, "2026-12-08");
    const preMidnightMs = Date.parse("2026-12-08T23:59:59Z");

    const app = createApp({ nowFn: () => preMidnightMs });
    const env = { DB: d1, ENVIRONMENT: "production", PUBLIC_ORIGIN: "https://ecdlp.live" };

    // 1. /api/health
    const healthRes = await app.fetch(new Request("https://ecdlp.live/api/health"), env);
    expect(healthRes.status).toBe(200);
    const health = (await healthRes.json()) as { curveCount: number; utcDate: string };
    expect(health.utcDate).toBe("2026-12-08");
    expect(health.curveCount).toBe(22);

    // 2. /api/overview
    const ovRes = await app.fetch(new Request("https://ecdlp.live/api/overview"), env);
    expect(ovRes.status).toBe(200);
    const ov = (await ovRes.json()) as { curves: Array<{ id: CurveId }> };
    expect(ov.curves).toHaveLength(22);
    for (const id of SCHEDULED_2026_12_09_IDS) {
      expect(ov.curves.some((c) => c.id === id)).toBe(false);
    }

    // 3. /api/hall-of-fame
    const hofRes = await app.fetch(new Request("https://ecdlp.live/api/hall-of-fame"), env);
    expect(hofRes.status).toBe(200);
    const hof = (await hofRes.json()) as {
      totals: { totalCurves: number };
      curveRecords: Array<{ curveId: CurveId }>;
    };
    expect(hof.totals.totalCurves).toBe(22);
    expect(hof.curveRecords).toHaveLength(22);
    for (const id of SCHEDULED_2026_12_09_IDS) {
      expect(hof.curveRecords.some((r) => r.curveId === id)).toBe(false);
    }

    // 4. /api/history materializes ONLY 22 curves for 2026-12-08
    const histRes = await app.fetch(
      new Request("https://ecdlp.live/api/history?end=2026-12-08&days=1"),
      env
    );
    expect(histRes.status).toBe(200);
    const hist = (await histRes.json()) as {
      days: Array<{ utcDate: string; challenges: Array<{ curveId: CurveId }> }>;
    };
    expect(hist.days).toHaveLength(1);
    expect(hist.days[0].challenges).toHaveLength(22);
    const matCount = rawDb
      .prepare("SELECT COUNT(*) AS cnt FROM daily_challenges WHERE round = ?")
      .get(dec8.round) as { cnt: number };
    expect(matCount.cnt).toBe(22);

    // 5. /api/curve/:id returns 404 for every scheduled curve
    for (const id of SCHEDULED_2026_12_09_IDS) {
      const r = await app.fetch(new Request(`https://ecdlp.live/api/curve/${id}`), env);
      expect(r.status, `/api/curve/${id} on Dec 8`).toBe(404);
    }

    // 6. /api/leaderboard rejects scheduled curve filter
    const lbRes = await app.fetch(
      new Request("https://ecdlp.live/api/leaderboard?curve=fourq"),
      env
    );
    expect(lbRes.status).toBe(400);

    // 7. POST /api/verify and POST /api/submissions reject scheduled curves before startDate
    for (const id of ["fourq", "curve125", "cp3-240"] as const) {
      const vRes = await app.fetch(
        new Request("https://ecdlp.live/api/verify", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            curve_id: id,
            round: dec8.round,
            handle: "early_bird",
            signature_hex: "00".repeat(32),
          }),
        }),
        env
      );
      expect(vRes.status, `/api/verify ${id} on Dec 8`).toBe(400);

      const sRes = await app.fetch(
        new Request("https://ecdlp.live/api/submissions", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            curve_id: id,
            round: dec8.round,
            handle: "early_bird",
            signature_hex: "00".repeat(32),
          }),
        }),
        env
      );
      expect(sRes.status, `/api/submissions ${id} on Dec 8`).toBe(400);
    }

    // 8. Dynamic /sitemap.xml, /llms.txt, /llms-full.txt omit all 11 scheduled curves & clamp s-maxage to midnight
    const forbiddenTokens = [
      "curve125",
      "Curve125",
      "eccp-131",
      "ECCp-131",
      "secp144k1",
      "fourq",
      "FourQ",
      "SchnorrQ",
      "brainpoolp256r1",
      "BrainpoolP256r1",
      "ed448",
      "Ed448",
      "p521",
      "P-521",
      "bn-96",
      "BN-96",
      "ss-320",
      "SS-320",
      "cp3-240",
      "CP3-240",
      "mnt6-159",
      "MNT6-159",
      "ss-384",
      "SS-384",
    ];
    for (const crawlPath of ["/sitemap.xml", "/llms.txt", "/llms-full.txt"]) {
      const res = await app.fetch(new Request(`https://ecdlp.live${crawlPath}`), env);
      expect(res.status, crawlPath).toBe(200);
      expect(res.headers.get("cache-control")).toContain("s-maxage=1");
      const text = await res.text();
      expect(text).not.toContain("—");
      for (const tok of forbiddenTokens) {
        expect(text, `${crawlPath} on Dec 8 leaked '${tok}'`).not.toContain(tok);
      }
    }

    // 9. SSR route meta hides scheduled curves on Dec 8
    expect(
      await resolveRouteMetaTags(new URL("https://ecdlp.live/curve/fourq"), d1, {
        todayDate: "2026-12-08",
      })
    ).toBeNull();
    const homeMeta = await resolveRouteMetaTags(new URL("https://ecdlp.live/"), d1, {
      todayDate: "2026-12-08",
    });
    expect(homeMeta?.imageAlt).toContain("13 main prime curves");
    expect(homeMeta?.imageAlt).toContain("8 main pairing-friendly curves");
    expect(homeMeta?.imageAlt).not.toContain("FourQ");
    expect(homeMeta?.imageAlt).not.toContain("P-521");

    const pairMeta = await resolveRouteMetaTags(new URL("https://ecdlp.live/pairings"), d1, {
      todayDate: "2026-12-08",
    });
    expect(pairMeta?.description).not.toContain("BN-96");
    expect(pairMeta?.description).not.toContain("CP3-240");
    expect(pairMeta?.description).not.toContain("MNT6-159");
    expect(pairMeta?.imageAlt).toContain("8 main curves");

    // 10. Static web/index.html no-JS shell does not hardcode a stale curve table or leak scheduled curves
    const indexHtml = fs.readFileSync(
      path.resolve(__dirname, "../../web/index.html"),
      "utf8"
    );
    expect(indexHtml).toContain("data-seo-prime-count");
    expect(indexHtml).toContain("data-seo-pairing-count");
    expect(indexHtml).toContain("elliptic curve key recovery challenges");
    for (const tok of forbiddenTokens) {
      expect(indexHtml, `web/index.html leaked '${tok}'`).not.toContain(tok);
    }
  });

  it("automatically activates all 34 curves at 2026-12-09T00:00:01Z while permanently blocking pre-startDate rounds", async () => {
    const { d1, rawDb } = createSqliteTestD1({ applyAllMigrations: true });
    const dec8 = seedBeacon(rawDb, "2026-12-08");
    const dec9 = seedBeacon(rawDb, "2026-12-09");
    const afterMidnightMs = Date.parse("2026-12-09T00:00:01Z");

    // Inject known FourQ test scalar so we can test a real valid SchnorrQ submission on Dec 9 vs Dec 8
    const testScalar = 0x123456789abcdef123456789abcdef123456789an % FOURQ_N;
    const testPt = fourQScalarMulRaw(FOURQ_G, testScalar);
    const testFourQPks = {
      curveId: "fourq" as const,
      round: dec9.round,
      counter: 0,
      compressedHex: bytesToHex(encodeFourQPoint(testPt)),
      uncompressedHex: null,
      xHex: bytesToHex(encodeFourQFieldElem(testPt.x)),
      yHex: bytesToHex(encodeFourQFieldElem(testPt.y)),
      x25519UHex: null,
    };

    const app = createApp({
      nowFn: () => afterMidnightMs,
      derivePublicKeyFn: (curveId, round) => {
        if (curveId === "fourq") return { ...testFourQPks, round };
        throw new Error(`unexpected derive for ${curveId}`);
      },
    });
    const prodApp = createApp({ nowFn: () => afterMidnightMs });
    const env = { DB: d1, ENVIRONMENT: "production", PUBLIC_ORIGIN: "https://ecdlp.live" };

    // 1. /api/health automatically jumps to 34
    const health = (await (
      await prodApp.fetch(new Request("https://ecdlp.live/api/health"), env)
    ).json()) as { curveCount: number; utcDate: string };
    expect(health.utcDate).toBe("2026-12-09");
    expect(health.curveCount).toBe(34);

    // 2. /api/overview returns 34 curves for Dec 9, but still only 22 curves for historical Dec 8!
    const ovDec9 = (await (
      await prodApp.fetch(new Request("https://ecdlp.live/api/overview"), env)
    ).json()) as { curves: Array<{ id: CurveId; startDate?: string }> };
    expect(ovDec9.curves).toHaveLength(34);
    expect(ovDec9.curves.find((c) => c.id === "fourq")?.startDate).toBe("2026-12-09");
    expect(ovDec9.curves.find((c) => c.id === "bn-96")?.startDate).toBe("2026-12-09");

    const ovDec8 = (await (
      await prodApp.fetch(new Request("https://ecdlp.live/api/overview?date=2026-12-08"), env)
    ).json()) as { curves: Array<{ id: CurveId }> };
    expect(ovDec8.curves).toHaveLength(22);
    expect(ovDec8.curves.some((c) => c.id === "fourq")).toBe(false);
    expect(ovDec8.curves.some((c) => c.id === "bn-96")).toBe(false);

    // 3. /api/hall-of-fame returns 34 curves
    const hof = (await (
      await prodApp.fetch(new Request("https://ecdlp.live/api/hall-of-fame"), env)
    ).json()) as { totals: { totalCurves: number }; curveRecords: Array<{ curveId: CurveId }> };
    expect(hof.totals.totalCurves).toBe(34);
    expect(hof.curveRecords).toHaveLength(34);

    // 4. /api/history?end=2026-12-09&days=2 shows 34 curves on Dec 9 and 22 curves on Dec 8
    const hist = (await (
      await prodApp.fetch(new Request("https://ecdlp.live/api/history?end=2026-12-09&days=2"), env)
    ).json()) as {
      days: Array<{ utcDate: string; challenges: Array<{ curveId: CurveId }> }>;
    };
    expect(hist.days).toHaveLength(2);
    expect(hist.days[0].utcDate).toBe("2026-12-09");
    expect(hist.days[0].challenges).toHaveLength(34);
    expect(hist.days[1].utcDate).toBe("2026-12-08");
    expect(hist.days[1].challenges).toHaveLength(22);

    // 5. /api/curve/fourq returns 200 for Dec 9, but 400 for pre-startDate Dec 8!
    const fourqDec9Res = await prodApp.fetch(
      new Request("https://ecdlp.live/api/curve/fourq"),
      env
    );
    expect(fourqDec9Res.status).toBe(200);

    const fourqDec8Res = await prodApp.fetch(
      new Request("https://ecdlp.live/api/curve/fourq?date=2026-12-08"),
      env
    );
    expect(fourqDec8Res.status).toBe(400);
    const fourqDec8Body = (await fourqDec8Res.json()) as { error: string };
    expect(fourqDec8Body.error).toContain("2026-12-09 UTC");

    // 6. POST /api/submissions ACCEPTS FourQ on Dec 9 (202 pending_validation) and REJECTS backdated Dec 8 (400)
    const msgDec8 = new TextEncoder().encode(canonicalMessage("fourq", dec8.round, "backdater"));
    const sigDec8 = bytesToHex(signSchnorrQWithScalar(testScalar, msgDec8).signatureBytes);
    const backdatedRes = await app.fetch(
      new Request("https://ecdlp.live/api/submissions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          curve_id: "fourq",
          round: dec8.round,
          handle: "backdater",
          signature_hex: sigDec8,
        }),
      }),
      env
    );
    expect(backdatedRes.status).toBe(400);
    const backdatedJson = (await backdatedRes.json()) as { error: string };
    expect(backdatedJson.error).toContain("2026-12-09 UTC");

    const msgDec9 = new TextEncoder().encode(canonicalMessage("fourq", dec9.round, "launch_day"));
    const sigDec9 = bytesToHex(signSchnorrQWithScalar(testScalar, msgDec9).signatureBytes);
    const launchRes = await app.fetch(
      new Request("https://ecdlp.live/api/submissions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          curve_id: "fourq",
          round: dec9.round,
          handle: "launch_day",
          signature_hex: sigDec9,
        }),
      }),
      env
    );
    expect(launchRes.status).toBe(202);

    // 7. /sitemap.xml, /llms.txt, /llms-full.txt now automatically include all 12 new curves
    for (const crawlPath of ["/sitemap.xml", "/llms.txt", "/llms-full.txt"]) {
      const res = await prodApp.fetch(new Request(`https://ecdlp.live${crawlPath}`), env);
      expect(res.status).toBe(200);
      const text = await res.text();
      expect(text).not.toContain("—");
      for (const id of SCHEDULED_2026_12_09_IDS) {
        expect(text, `${crawlPath} on Dec 9 must include ${id}`).toContain(id);
      }
    }

    // 8. SSR route meta now resolves /curve/fourq and 11-curve pairing ladder
    const fourqMeta = await resolveRouteMetaTags(new URL("https://ecdlp.live/curve/fourq"), d1, {
      todayDate: "2026-12-09",
    });
    expect(fourqMeta?.title).toBe("FourQ | ecdlp.live");

    // 9. Scheduled early-wake cron at 2026-12-08T23:58:00Z targeting 2026-12-09 materializes all 34 curves
    const { d1: cronD1, rawDb: cronRaw } = createSqliteTestD1({ applyAllMigrations: true });
    seedBeacon(cronRaw, "2026-12-09");
    let capturedTweet = "";
    const cronRes = await runDailyScheduledMaintenance(
      {
        DB: cronD1,
        ENVIRONMENT: "production",
        PUBLIC_ORIGIN: "https://ecdlp.live",
        X_POSTING_ENABLED: "true",
        X_API_KEY: "k",
        X_API_SECRET: "s",
        X_ACCESS_TOKEN: "t",
        X_ACCESS_SECRET: "as",
      },
      { scheduledTime: Date.parse("2026-12-08T23:58:00Z"), cron: "58 23 * * *" },
      {
        nowFn: () => Date.parse("2026-12-08T23:58:00Z"),
        sleepFn: async () => {},
        xFetchFn: async (_url, init) => {
          const body = JSON.parse(String(init?.body ?? "{}")) as { text?: string };
          capturedTweet = body.text ?? "";
          return new Response(JSON.stringify({ data: { id: "tweet-dec9-001" } }), { status: 201 });
        },
      }
    );
    expect(cronRes.utcDate).toBe("2026-12-09");
    expect(cronRes.materializedCurves).toBe(34);
    expect(cronRes.xDropOutcome).toBe("posted");
    expect(capturedTweet).toContain("Challenge #4");
    expect(capturedTweet).toContain("10 production canaries");
  });

  it("unlocks all scheduled curves in staging before startDate while keeping production strictly gated", async () => {
    const { d1, rawDb } = createSqliteTestD1({ applyAllMigrations: true });
    seedBeacon(rawDb, "2026-12-08");
    const preMidnightMs = Date.parse("2026-12-08T23:59:59Z");
    const app = createApp({ nowFn: () => preMidnightMs });

    const stagingEnv = {
      DB: d1,
      ENVIRONMENT: "staging",
      PUBLIC_ORIGIN: "https://staging.ecdlp.live",
    };

    // 1. /api/health reports all 42 curves on staging
    const healthRes = await app.fetch(new Request("https://staging.ecdlp.live/api/health"), stagingEnv);
    expect(healthRes.status).toBe(200);
    const health = (await healthRes.json()) as { curveCount: number; environment: string };
    expect(health.environment).toBe("staging");
    expect(health.curveCount).toBe(42);

    // 2. /api/overview returns all 42 curves including every scheduled curve
    const ovRes = await app.fetch(new Request("https://staging.ecdlp.live/api/overview"), stagingEnv);
    expect(ovRes.status).toBe(200);
    const ov = (await ovRes.json()) as { curves: Array<{ id: CurveId }> };
    expect(ov.curves).toHaveLength(42);
    for (const id of [...SCHEDULED_2026_12_09_IDS, ...SCHEDULED_2026_12_10_IDS, ...SCHEDULED_2026_12_13_IDS]) {
      expect(ov.curves.some((c) => c.id === id), `staging overview must include ${id}`).toBe(true);
    }

    // 3. Per-curve detail resolves scheduled curves on 2026-12-08 in staging
    for (const id of ["bn-96", "fourq", "curve125", "ss-68", "ss-224", "mnt6-124", "bls12-184", "ss-512", "mnt4-298", "bls12-256", "bls24-509"] as const) {
      const res = await app.fetch(new Request(`https://staging.ecdlp.live/api/curve/${id}`), stagingEnv);
      expect(res.status, `staging /api/curve/${id}`).toBe(200);
      const body = (await res.json()) as {
        curve: {
          id: string;
          publicKey: { compressedHex: string };
          rfc9380?: { suiteId: string; dst: string };
          parametersHex?: Record<string, string> | "standard-named-curve";
        };
      };
      expect(body.curve.id).toBe(id);
      expect(body.curve.publicKey.compressedHex.length).toBeGreaterThanOrEqual(id === "ss-68" ? 20 : 24);
      expect(body.curve.rfc9380?.dst).toContain("ECDLP.LIVE-V1-with-");
      expect(body.curve.parametersHex).toBeTruthy();
      if (id === "mnt6-124" && typeof body.curve.parametersHex === "object") {
        expect(body.curve.parametersHex.p).toMatch(/^0x[0-9a-f]+$/);
        expect(body.curve.parametersHex.n).toMatch(/^0x[0-9a-f]+$/);
        expect(body.curve.parametersHex.gx).toMatch(/^0x[0-9a-f]+$/);
      }
    }

    // 3b. Staging serves /llms-full.txt with 200, noindex header, and all 38 curves
    const stagingLlmsFull = await app.fetch(
      new Request("https://staging.ecdlp.live/llms-full.txt"),
      stagingEnv
    );
    expect(stagingLlmsFull.status).toBe(200);
    expect(stagingLlmsFull.headers.get("x-robots-tag")).toBe("noindex, nofollow");
    const stagingLlmsText = await stagingLlmsFull.text();
    for (const id of SCHEDULED_2026_12_10_IDS) {
      expect(stagingLlmsText, `staging /llms-full.txt must include ${id}`).toContain(id);
    }

    // 4. Hall of Fame & History include all 42 curves on staging
    const hofRes = await app.fetch(new Request("https://staging.ecdlp.live/api/hall-of-fame"), stagingEnv);
    expect(hofRes.status).toBe(200);
    const hof = (await hofRes.json()) as { curveRecords: Array<{ curveId: CurveId }> };
    expect(hof.curveRecords).toHaveLength(42);

    const histRes = await app.fetch(
      new Request("https://staging.ecdlp.live/api/history?end=2026-12-08&days=1"),
      stagingEnv
    );
    expect(histRes.status).toBe(200);
    const hist = (await histRes.json()) as { days: Array<{ challenges: Array<{ curveId: CurveId }> }> };
    expect(hist.days[0].challenges).toHaveLength(42);

    // 5. SSR metadata resolves scheduled curves when isStaging is true
    const stagingMeta = await resolveRouteMetaTags(
      new URL("https://staging.ecdlp.live/curve/bn-96"),
      d1,
      { isStaging: true, todayDate: "2026-12-08", publicOrigin: "https://staging.ecdlp.live" }
    );
    expect(stagingMeta?.title).toBe("[STAGING] BN-96 | ecdlp.live");
  });
});
