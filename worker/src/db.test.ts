import { describe, expect, it, vi } from "vitest";
import { hmac } from "@noble/hashes/hmac";
import { sha256 } from "@noble/hashes/sha256";
import { bytesToHex, hexToBytes } from "@noble/hashes/utils";
import { createSqliteTestD1 } from "./testD1";
import { createApp } from "./index";
import {
  ALL_CURVES,
  canonicalMessage,
  dailyAnchorForDate,
  SMALL_AND_112_PARAMS,
  type CurveId,
} from "./curves";
import { derivePublicKey, type DerivedPublicKey } from "./crypto";
import { recordVerifiedSubmission } from "./db/submissions";
import { deleteSubmissionAtomically } from "./db/admin";
import { pruneAgedForensics } from "./db/telemetry";

const LIVE_BEACON = {
  round: 34541812,
  utcDate: "2026-12-05",
  beaconTimeSec: 1796428800,
  randomnessHex: "19eea97251b48b310fa7895c4940c17507d52c0b3a5a03f99a0627fe9a10de1e",
  signatureHex:
    "9139aa3665d18df87eb6d5355a9c18a1eb1c4e4a1df270f21f99a319c141553aa5d148112fc455770fd408b06214c99b",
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
  return t < 0n ? t + m : t;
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
    const x3 = mod(lam * lam - 2n * P[0], p);
    return [x3, mod(lam * (P[0] - x3) - P[1], p)];
  }
  const lam = mod((Q[1] - P[1]) * modInv(Q[0] - P[0], p), p);
  const x3 = mod(lam * lam - P[0] - Q[0], p);
  return [x3, mod(lam * (P[0] - x3) - P[1], p)];
}
function smallMul(
  k: bigint,
  G: [bigint, bigint],
  p: bigint,
  a: bigint
): [bigint, bigint] {
  let acc: [bigint, bigint] | null = null;
  let addend: [bigint, bigint] | null = G;
  let n = k;
  while (n > 0n) {
    if (n & 1n) acc = smallAdd(acc, addend, p, a);
    addend = smallAdd(addend, addend, p, a);
    n >>= 1n;
  }
  return acc!;
}

function makeTestEcdlp36Keypair(scalar: bigint, round: number) {
  const c = SMALL_AND_112_PARAMS["ecdlp-36"];
  const Q = smallMul(scalar, [c.gx, c.gy], c.p, c.a);
  const xHex = Q[0].toString(16).padStart(c.coordBytes * 2, "0");
  const yHex = Q[1].toString(16).padStart(c.coordBytes * 2, "0");
  const prefix = (Q[1] & 1n) === 0n ? "02" : "03";
  const pk: DerivedPublicKey = {
    curveId: "ecdlp-36",
    round,
    compressedHex: prefix + xHex,
    uncompressedHex: "04" + xHex + yHex,
    xHex,
    yHex,
    x25519UHex: null,
    counter: 0,
  };

  function sign(round: number, handle: string): string {
    const msg = new TextEncoder().encode(canonicalMessage("ecdlp-36", round, handle));
    const h = sha256(msg);
    const nBits = c.n.toString(2).length;
    const zFull = BigInt("0x" + bytesToHex(h));
    const z = (zFull >> BigInt(Math.max(0, h.length * 8 - nBits))) % c.n;
    const kBytes = hmac(sha256, hexToBytes(scalar.toString(16).padStart(16, "0")), h);
    const k = (BigInt("0x" + bytesToHex(kBytes)) % (c.n - 1n)) + 1n;
    const R = smallMul(k, [c.gx, c.gy], c.p, c.a);
    const r = R[0] % c.n;
    let s = mod(modInv(k, c.n) * (z + r * scalar), c.n);
    if (s > c.n >> 1n) s = c.n - s;
    const w = c.coordBytes * 2;
    return r.toString(16).padStart(w, "0") + s.toString(16).padStart(w, "0");
  }

  return { pk, sign };
}

function seedBeacon(
  rawDb: ReturnType<typeof createSqliteTestD1>["rawDb"],
  utcDate: string
) {
  const anchor = dailyAnchorForDate(utcDate);
  const randHex = bytesToHex(sha256(new TextEncoder().encode(`seed:${utcDate}`)));
  const sigHex = randHex + randHex.slice(0, 32);
  rawDb
    .prepare(
      `INSERT OR IGNORE INTO beacons (round, utc_date, beacon_time_sec, randomness_hex, signature_hex, verified_at_ms)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
    .run(anchor.round, utcDate, anchor.beaconTimeSec, randHex, sigHex, anchor.beaconTimeSec * 1000);
  return { ...anchor, randomnessHex: randHex, signatureHex: sigHex };
}

describe("Database Expand/Contract Migrations (0001..0006)", () => {
  it("migrates legacy 0004 production data through 0005 and 0006 with zero row loss, isolated forensics, and intact sqlite_sequence", () => {
    const handle = createSqliteTestD1({ applyAllMigrations: false });
    const appliedLegacy = handle.applyMigrations("0004");
    expect(appliedLegacy).toHaveLength(4);

    // Seed legacy beacon + 2 realistic production rows + legacy rate_limits row
    handle.rawDb
      .prepare(
        `INSERT INTO beacons (round, utc_date, beacon_time_sec, randomness_hex, signature_hex, verified_at_ms)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(
        LIVE_BEACON.round,
        LIVE_BEACON.utcDate,
        LIVE_BEACON.beaconTimeSec,
        LIVE_BEACON.randomnessHex,
        LIVE_BEACON.signatureHex,
        1796494695000
      );

    handle.rawDb
      .prepare(
        `INSERT INTO submissions (
          curve_id, round, utc_date, handle, signature_hex, public_key_hex,
          verified_at_ms, solve_ms, compute_ms, client_meta, verified_by,
          submitter_ip, submitter_country, submitter_city, submitter_user_agent, submitter_ray_id
         ) VALUES
         ('ecdlp-36', ?, '2026-12-05', 'alice', 'aa112233445566778899', '0209c1888cb0', 1796428801000, 1000, NULL, 'browser', NULL, '203.0.113.10', 'US', 'San Francisco', 'Mozilla/5.0', 'ray-001'),
         ('ecdlp-52', ?, '2026-12-05', 'bob', 'bb112233445566778899aabbccdd', '0202c8a9d3a7ce6b', 1796428805000, 5000, 480, 'ecdlp-solver', 'wasm', '198.51.100.42', 'DE', 'Berlin', 'ecdlp-solver/1.0', 'ray-002')`
      )
      .run(LIVE_BEACON.round, LIVE_BEACON.round);

    handle.rawDb
      .prepare("INSERT INTO rate_limits (bucket_key, hit_count, window_start_ms) VALUES ('abc', 2, 1796428800000)")
      .run();

    // Phase 1: Expand (0005)
    const appliedExpand = handle.applyMigrations("0005");
    expect(appliedExpand).toEqual(["0005_expand_storage_architecture.sql"]);

    // Verify backfills immediately after 0005
    const forensics = handle.rawDb
      .prepare("SELECT submission_id, submitter_ip, submitter_country FROM submission_forensics ORDER BY submission_id ASC")
      .all();
    expect(forensics).toEqual([
      { submission_id: 1, submitter_ip: "203.0.113.10", submitter_country: "US" },
      { submission_id: 2, submitter_ip: "198.51.100.42", submitter_country: "DE" },
    ]);

    const dailyWinners = handle.rawDb
      .prepare("SELECT curve_id, solve_count, winner_handle, fastest_solve_ms FROM daily_winners ORDER BY curve_id")
      .all();
    expect(dailyWinners).toEqual([
      { curve_id: "ecdlp-36", solve_count: 1, winner_handle: "alice", fastest_solve_ms: 1000 },
      { curve_id: "ecdlp-52", solve_count: 1, winner_handle: "bob", fastest_solve_ms: 5000 },
    ]);

    const solverStats = handle.rawDb
      .prepare("SELECT handle, daily_wins, total_solves, curves_broken_mask, curves_broken_count FROM solver_stats ORDER BY handle")
      .all();
    expect(solverStats).toEqual([
      { handle: "alice", daily_wins: 1, total_solves: 1, curves_broken_mask: 1, curves_broken_count: 1 },
      { handle: "bob", daily_wins: 1, total_solves: 1, curves_broken_mask: 2, curves_broken_count: 1 },
    ]);

    // Phase 2: Contract (0006)
    const appliedContract = handle.applyMigrations("0006");
    expect(appliedContract).toEqual(["0006_contract_legacy_submission_pii.sql"]);

    // Verify submissions rows 1 & 2 survived intact with lean schema (zero submitter_* columns)
    const cols = handle.rawDb.prepare("PRAGMA table_info(submissions)").all().map((c) => c.name);
    expect(cols).not.toContain("submitter_ip");
    expect(cols).not.toContain("submitter_country");
    expect(cols).not.toContain("submitter_ray_id");
    expect(cols).toEqual([
      "id",
      "curve_id",
      "round",
      "utc_date",
      "handle",
      "signature_hex",
      "public_key_hex",
      "verified_at_ms",
      "solve_ms",
      "client_meta",
      "verified_by",
      "compute_ms",
    ]);

    const surviving = handle.rawDb
      .prepare("SELECT id, curve_id, handle FROM submissions ORDER BY id ASC")
      .all();
    expect(surviving).toEqual([
      { id: 1, curve_id: "ecdlp-36", handle: "alice" },
      { id: 2, curve_id: "ecdlp-52", handle: "bob" },
    ]);

    const seq = handle.rawDb
      .prepare("SELECT seq FROM sqlite_sequence WHERE name = 'submissions'")
      .get();
    expect(seq?.seq).toBe(2);

    // Forensics must still be intact after dropping legacy columns
    const forensicsAfter = handle.rawDb
      .prepare("SELECT COUNT(*) AS cnt FROM submission_forensics")
      .get();
    expect(forensicsAfter?.cnt).toBe(2);

    // Legacy rate_limits table dropped
    const rateLimitsTbl = handle.rawDb
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'rate_limits'")
      .get();
    expect(rateLimitsTbl).toBeUndefined();

    // Validation trigger rejects invalid curve_id & negative solve_ms
    expect(() =>
      handle.rawDb
        .prepare(
          `INSERT INTO submissions (curve_id, round, utc_date, handle, signature_hex, public_key_hex, verified_at_ms, solve_ms)
           VALUES ('bogus-curve', ?, '2026-12-05', 'mallory', 'cc11', '0200', 1796428810000, 100)`
        )
        .run(LIVE_BEACON.round)
    ).toThrow(/Invalid curve_id/);

    expect(() =>
      handle.rawDb
        .prepare(
          `INSERT INTO submissions (curve_id, round, utc_date, handle, signature_hex, public_key_hex, verified_at_ms, solve_ms)
           VALUES ('ecdlp-36', ?, '2026-12-05', 'mallory', 'dd11', '0200', 1796428810000, -5)`
        )
        .run(LIVE_BEACON.round)
    ).toThrow(/Invalid solve_ms/);
  });
});

describe("EXPLAIN QUERY PLAN Regressions (Zero Full Scans on Hot Paths)", () => {
  it("uses covering/ordered indexes with zero SCAN submissions and zero TEMP B-TREE sorts on leaderboard & rollup reads", () => {
    const { rawDb } = createSqliteTestD1({ applyAllMigrations: true });
    seedBeacon(rawDb, "2026-12-05");

    const queries = [
      {
        name: "leaderboard daily all",
        sql: `SELECT s.id FROM submissions s INNER JOIN beacons b ON b.round = s.round WHERE s.round = 34541812 ORDER BY s.solve_ms ASC, s.verified_at_ms ASC LIMIT 50`,
      },
      {
        name: "leaderboard daily curve",
        sql: `SELECT s.id FROM submissions s INNER JOIN beacons b ON b.round = s.round WHERE s.curve_id = 'ecdlp-36' AND s.round = 34541812 ORDER BY s.solve_ms ASC, s.verified_at_ms ASC LIMIT 50`,
      },
      {
        name: "leaderboard alltime all",
        sql: `SELECT s.id FROM submissions s INNER JOIN beacons b ON b.round = s.round ORDER BY s.solve_ms ASC, s.verified_at_ms ASC LIMIT 50`,
      },
      {
        name: "leaderboard alltime curve",
        sql: `SELECT s.id FROM submissions s INNER JOIN beacons b ON b.round = s.round WHERE s.curve_id = 'ecdlp-36' ORDER BY s.solve_ms ASC, s.verified_at_ms ASC LIMIT 50`,
      },
      {
        name: "curve detail latest 30-day history",
        sql: `SELECT utc_date, round FROM daily_winners WHERE curve_id = 'ecdlp-36' ORDER BY round DESC LIMIT 30`,
      },
      {
        name: "hall of fame top solvers",
        sql: `SELECT handle FROM solver_stats ORDER BY daily_wins DESC, curves_broken_count DESC, total_solves DESC, fastest_solve_ms ASC LIMIT 50`,
      },
      {
        name: "proof bundle 3-way PK lookup",
        sql: `SELECT s.id, b.randomness_hex, dc.compressed_hex FROM submissions s INNER JOIN beacons b ON b.round = s.round LEFT JOIN daily_challenges dc ON dc.round = s.round AND dc.curve_id = s.curve_id WHERE s.id = 1`,
      },
    ];

    for (const q of queries) {
      const plan = rawDb
        .prepare(`EXPLAIN QUERY PLAN ${q.sql}`)
        .all()
        .map((r) => String(r.detail))
        .join(" | ");

      // Reject unindexed table scans on any table (ordered `SCAN <tbl> USING INDEX ...` bounded by LIMIT is optimal)
      expect(plan, `${q.name}: ${plan}`).not.toMatch(
        /\bSCAN \w+\b(?! USING (?:COVERING )?INDEX)/
      );
      expect(plan, `${q.name}: ${plan}`).not.toMatch(/USE TEMP B-TREE FOR ORDER BY/);
    }
  });
});

describe("Atomic Submissions, Rollup Consistency, Pagination Bugs & PII Isolation", () => {
  it("handles duplicate handle & duplicate signature atomically (409, zero rollup drift) and dethrones prior daily winner accurately", async () => {
    const { d1, rawDb } = createSqliteTestD1({ applyAllMigrations: true });
    const b = seedBeacon(rawDb, "2026-12-05");

    // Solver A finishes at solve_ms = 5000
    const resA = await recordVerifiedSubmission(d1, {
      curveId: "ecdlp-36",
      round: b.round,
      utcDate: b.utcDate,
      handle: "solver_a",
      signatureHex: "0102030405060708090a",
      publicKeyHex: "020102030405",
      verifiedAtMs: b.beaconTimeSec * 1000 + 5000,
      solveMs: 5000,
      computeMs: 120,
      clientMeta: "browser",
      verifiedBy: "ts-ecdsa",
      telemetry: {
        ip: "203.0.113.5",
        country: "US",
        region: "CA",
        city: "SF",
        asn: 13335,
        asOrg: "Cloudflare",
        colo: "SJC",
        tls: "TLSv1.3 / HTTP/3",
        userAgent: "TestAgent/1.0",
        origin: "https://ecdlp.live",
        rayId: "ray-secret-a",
      },
    });
    expect(resA.status).toBe("created");
    if (resA.status === "created") {
      expect(resA.isFirstBlood).toBe(true);
      expect(resA.isAllTimeRecord).toBe(true);
      expect(resA.dailyRank).toBe(1);
    }

    // Duplicate handle rejected with zero rollup drift
    const dupHandle = await recordVerifiedSubmission(d1, {
      curveId: "ecdlp-36",
      round: b.round,
      utcDate: b.utcDate,
      handle: "solver_a",
      signatureHex: "ff02030405060708090a",
      publicKeyHex: "020102030405",
      verifiedAtMs: b.beaconTimeSec * 1000 + 6000,
      solveMs: 6000,
      computeMs: 90,
      clientMeta: "browser",
      verifiedBy: "ts-ecdsa",
      telemetry: {
        ip: null, country: null, region: null, city: null, asn: null,
        asOrg: null, colo: null, tls: null, userAgent: null, origin: null, rayId: null,
      },
    });
    expect(dupHandle.status).toBe("duplicate_handle");

    // Duplicate signature under a different handle rejected cleanly (not 500!), zero rollup drift
    const dupSig = await recordVerifiedSubmission(d1, {
      curveId: "ecdlp-36",
      round: b.round,
      utcDate: b.utcDate,
      handle: "solver_replay",
      signatureHex: "0102030405060708090a",
      publicKeyHex: "020102030405",
      verifiedAtMs: b.beaconTimeSec * 1000 + 6500,
      solveMs: 6500,
      computeMs: 80,
      clientMeta: "browser",
      verifiedBy: "ts-ecdsa",
      telemetry: {
        ip: null, country: null, region: null, city: null, asn: null,
        asOrg: null, colo: null, tls: null, userAgent: null, origin: null, rayId: null,
      },
    });
    expect(dupSig.status).toBe("duplicate_signature");

    // Solver B beats Solver A with solve_ms = 2000 -> dethrones Solver A cleanly
    const resB = await recordVerifiedSubmission(d1, {
      curveId: "ecdlp-36",
      round: b.round,
      utcDate: b.utcDate,
      handle: "solver_b",
      signatureHex: "aa02030405060708090a",
      publicKeyHex: "020102030405",
      verifiedAtMs: b.beaconTimeSec * 1000 + 2000,
      solveMs: 2000,
      computeMs: 50,
      clientMeta: "rust-cli",
      verifiedBy: "ts-ecdsa",
      telemetry: {
        ip: "198.51.100.99", country: "GB", region: null, city: "London", asn: null,
        asOrg: null, colo: "LHR", tls: null, userAgent: "CLI/1.0", origin: null, rayId: "ray-secret-b",
      },
    });
    expect(resB.status).toBe("created");
    if (resB.status === "created") {
      expect(resB.isFirstBlood).toBe(false);
      expect(resB.isAllTimeRecord).toBe(true);
      expect(resB.dailyRank).toBe(1);
    }

    const stats = rawDb
      .prepare("SELECT handle, daily_wins, total_solves, curves_broken_count FROM solver_stats ORDER BY handle")
      .all();
    expect(stats).toEqual([
      { handle: "solver_a", daily_wins: 0, total_solves: 1, curves_broken_count: 1 },
      { handle: "solver_b", daily_wins: 1, total_solves: 1, curves_broken_count: 1 },
    ]);

    const dw = rawDb
      .prepare("SELECT solve_count, winner_handle, fastest_solve_ms, fastest_compute_ms FROM daily_winners WHERE curve_id = 'ecdlp-36'")
      .get();
    expect(dw).toEqual({
      solve_count: 2,
      winner_handle: "solver_b",
      fastest_solve_ms: 2000,
      fastest_compute_ms: 50,
    });

    // Verify ZERO PII leaks on any public API endpoint
    const app = createApp();
    const publicUrls = [
      "https://ecdlp.live/api/overview?date=2026-12-05",
      "https://ecdlp.live/api/curve/ecdlp-36?date=2026-12-05",
      "https://ecdlp.live/api/hall-of-fame",
      "https://ecdlp.live/api/history?end=2026-12-05&days=1",
      "https://ecdlp.live/api/leaderboard?scope=daily&curve=all&date=2026-12-05",
      "https://ecdlp.live/api/proof/1/bundle",
    ];
    for (const url of publicUrls) {
      const resp = await app.fetch(new Request(url), { DB: d1 });
      expect(resp.status, url).toBe(200);
      const bodyText = await resp.text();
      expect(bodyText, `PII leak on ${url}`).not.toContain("203.0.113.5");
      expect(bodyText, `PII leak on ${url}`).not.toContain("198.51.100.99");
      expect(bodyText, `PII leak on ${url}`).not.toContain("ray-secret-a");
      expect(bodyText, `PII leak on ${url}`).not.toContain("TestAgent/1.0");
    }

    // Verify Admin DELETE cascades forensics, logs audit entry, and promotes solver_a back to #1
    const deleted = await deleteSubmissionAtomically(d1, (resB as { id: number }).id, "test-admin");
    expect(deleted?.handle).toBe("solver_b");

    const statsAfterDel = rawDb
      .prepare("SELECT handle, daily_wins, total_solves FROM solver_stats ORDER BY handle")
      .all();
    expect(statsAfterDel).toEqual([{ handle: "solver_a", daily_wins: 1, total_solves: 1 }]);

    const forensicsAfterDel = rawDb
      .prepare("SELECT submission_id FROM submission_forensics")
      .all();
    expect(forensicsAfterDel).toEqual([{ submission_id: (resA as { id: number }).id }]);

    const auditLogs = rawDb
      .prepare("SELECT action, target_id, actor_hint FROM admin_audit_log")
      .all();
    expect(auditLogs).toHaveLength(1);
    expect(auditLogs[0]).toMatchObject({
      action: "delete_submission",
      target_id: (resB as { id: number }).id,
      actor_hint: "test-admin",
    });

    // Verify forensics retention pruning removes old forensics without touching submissions
    rawDb
      .prepare("UPDATE submission_forensics SET captured_at_ms = ?")
      .run(Date.now() - 100 * 86_400_000);
    const pruned = await pruneAgedForensics(d1, 90);
    expect(pruned).toBe(1);
    expect(rawDb.prepare("SELECT COUNT(*) AS cnt FROM submission_forensics").get()?.cnt).toBe(0);
    expect(rawDb.prepare("SELECT COUNT(*) AS cnt FROM submissions").get()?.cnt).toBe(1);
  });

  it("reports true dailySolveCount (>50) and returns the LATEST 30 active days in chronological order on /api/curve/:id", async () => {
    const { d1, rawDb } = createSqliteTestD1({ applyAllMigrations: true });

    // Seed 35 consecutive days (2026-10-01 .. 2026-11-04) with 1 solve/day, plus 55 solves on the last day
    const startMs = Date.UTC(2026, 9, 1);
    let lastDate = "";
    let lastRound = 0;

    for (let day = 0; day < 35; day++) {
      const dt = new Date(startMs + day * 86_400_000).toISOString().slice(0, 10);
      const b = seedBeacon(rawDb, dt);
      lastDate = dt;
      lastRound = b.round;
      const solvesForDay = day === 34 ? 55 : 1;
      for (let s = 0; s < solvesForDay; s++) {
        await recordVerifiedSubmission(d1, {
          curveId: "ecdlp-36",
          round: b.round,
          utcDate: dt,
          handle: `u_${day}_${s}`,
          signatureHex: `${day.toString(16).padStart(4, "0")}${s.toString(16).padStart(16, "0")}`,
          publicKeyHex: "020102030405",
          verifiedAtMs: b.beaconTimeSec * 1000 + (s + 1) * 100,
          solveMs: (s + 1) * 100,
          computeMs: 10,
          clientMeta: null,
          verifiedBy: "ts-ecdsa",
          telemetry: {
            ip: null, country: null, region: null, city: null, asn: null,
            asOrg: null, colo: null, tls: null, userAgent: null, origin: null, rayId: null,
          },
        });
      }
    }

    const app = createApp();
    const resp = await app.fetch(
      new Request(`https://ecdlp.live/api/curve/ecdlp-36?date=${lastDate}`),
      { DB: d1 }
    );
    expect(resp.status).toBe(200);
    const body = (await resp.json()) as {
      curve: { dailySolveCount: number; totalCurveSolves: number };
      dailyEntries: unknown[];
      history: Array<{ utcDate: string; round: number; solveCount: number }>;
    };

    expect(body.dailyEntries).toHaveLength(50);
    expect(body.curve.dailySolveCount).toBe(55);
    expect(body.curve.totalCurveSolves).toBe(34 + 55);
    expect(body.history).toHaveLength(30);
    expect(body.history[0].utcDate).toBe("2026-10-06");
    expect(body.history[29].utcDate).toBe(lastDate);
    expect(body.history[29].round).toBe(lastRound);
    expect(body.history[29].solveCount).toBe(55);
  });

  it("materializes all 10 daily_challenges keys on first overview read and serves subsequent reads without re-deriving", async () => {
    const { d1, rawDb } = createSqliteTestD1({ applyAllMigrations: true });
    seedBeacon(rawDb, "2026-12-05");

    const app = createApp();
    const r1 = await app.fetch(
      new Request("https://ecdlp.live/api/overview?date=2026-12-05"),
      { DB: d1 }
    );
    expect(r1.status).toBe(200);

    const materializedCount = rawDb
      .prepare("SELECT COUNT(*) AS cnt FROM daily_challenges WHERE round = ?")
      .get(LIVE_BEACON.round);
    expect(materializedCount?.cnt).toBe(ALL_CURVES.length);

    // Confirm persisted key matches live deterministic derivePublicKey
    const storedP256 = rawDb
      .prepare("SELECT compressed_hex FROM daily_challenges WHERE round = ? AND curve_id = 'p256'")
      .get(LIVE_BEACON.round) as { compressed_hex: string };
    const beaconRow = rawDb
      .prepare("SELECT randomness_hex FROM beacons WHERE round = ?")
      .get(LIVE_BEACON.round) as { randomness_hex: string };
    expect(storedP256.compressed_hex).toBe(
      derivePublicKey("p256", LIVE_BEACON.round, beaconRow.randomness_hex).compressedHex
    );
  });

  it("sets Workers Cache headers, enforces edge rate limits (429), and synchronously purges tags on POST 201", async () => {
    const { d1, rawDb } = createSqliteTestD1({ applyAllMigrations: true });
    rawDb
      .prepare(
        `INSERT INTO beacons (round, utc_date, beacon_time_sec, randomness_hex, signature_hex, verified_at_ms)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(
        LIVE_BEACON.round,
        LIVE_BEACON.utcDate,
        LIVE_BEACON.beaconTimeSec,
        LIVE_BEACON.randomnessHex,
        LIVE_BEACON.signatureHex,
        LIVE_BEACON.beaconTimeSec * 1000
      );

    const kp = makeTestEcdlp36Keypair(0x123456789n, LIVE_BEACON.round);
    const app = createApp({
      derivePublicKeyFn: (cid: CurveId, round: number, randHex: string) =>
        cid === "ecdlp-36" ? kp.pk : derivePublicKey(cid, round, randHex),
    });

    // Immutable beacon cache header
    const beaconResp = await app.fetch(
      new Request(`https://ecdlp.live/api/beacon/${LIVE_BEACON.round}`),
      { DB: d1 }
    );
    expect(beaconResp.status).toBe(200);
    expect(beaconResp.headers.get("Cache-Control")).toContain("immutable");
    expect(beaconResp.headers.get("Cache-Tag")).toBe(`beacon:${LIVE_BEACON.round}`);

    // Overview cache headers
    const ovResp = await app.fetch(new Request("https://ecdlp.live/api/overview"), { DB: d1 });
    expect(ovResp.status).toBe(200);
    expect(ovResp.headers.get("Cache-Control")).toContain("s-maxage=");
    expect(ovResp.headers.get("Cache-Tag")).toContain("overview");

    // Health never cached
    const healthResp = await app.fetch(new Request("https://ecdlp.live/api/health"), { DB: d1 });
    expect(healthResp.headers.get("Cache-Control")).toBe("no-store");

    // Denied edge rate limiter returns 429 + Retry-After: 60 before hitting D1
    const deniedLimiter: RateLimit = {
      limit: vi.fn(async () => ({ success: false })),
    };
    const rateLimitedResp = await app.fetch(
      new Request("https://ecdlp.live/api/submissions", {
        method: "POST",
        headers: { "content-type": "application/json", "cf-connecting-ip": "198.51.100.7" },
        body: JSON.stringify({}),
      }),
      { DB: d1, SUBMIT_RATE_LIMITER: deniedLimiter }
    );
    expect(rateLimitedResp.status).toBe(429);
    expect(rateLimitedResp.headers.get("Retry-After")).toBe("60");
    expect(deniedLimiter.limit).toHaveBeenCalledTimes(1);

    // Allowed submission purges Workers Cache tags synchronously before 201
    const allowedLimiter: RateLimit = {
      limit: vi.fn(async () => ({ success: true })),
    };
    const purgeSpy = vi.fn(async () => ({ success: true, errors: [] }));
    const mockCtx = {
      waitUntil: vi.fn(),
      passThroughOnException: vi.fn(),
      cache: { purge: purgeSpy, invalidate: vi.fn() },
    } as unknown as ExecutionContext;

    const sigHex = kp.sign(LIVE_BEACON.round, "cache_tester");
    const submitResp = await app.fetch(
      new Request("https://ecdlp.live/api/submissions", {
        method: "POST",
        headers: { "content-type": "application/json", "cf-connecting-ip": "198.51.100.8" },
        body: JSON.stringify({
          curve_id: "ecdlp-36",
          round: LIVE_BEACON.round,
          handle: "cache_tester",
          signature_hex: sigHex,
        }),
      }),
      { DB: d1, SUBMIT_RATE_LIMITER: allowedLimiter },
      mockCtx
    );
    expect(submitResp.status).toBe(201);
    expect(purgeSpy).toHaveBeenCalledTimes(1);
    expect(purgeSpy).toHaveBeenCalledWith({
      tags: expect.arrayContaining([
        "overview",
        "hof",
        "submissions",
        "curve:ecdlp-36",
        `round:${LIVE_BEACON.round}`,
      ]),
    });

    // Proof bundle has deterministic ETag & Cache-Tag
    const created = (await submitResp.json()) as { submission: { id: number; verifiedAtMs: number } };
    const bundleResp = await app.fetch(
      new Request(`https://ecdlp.live/api/proof/${created.submission.id}/bundle`),
      { DB: d1 }
    );
    expect(bundleResp.status).toBe(200);
    expect(bundleResp.headers.get("ETag")).toBe(
      `"proof-${created.submission.id}-${created.submission.verifiedAtMs}"`
    );
    expect(bundleResp.headers.get("Cache-Tag")).toContain(`proof:${created.submission.id}`);
  });
});
