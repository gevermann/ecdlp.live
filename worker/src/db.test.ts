import fs from "node:fs";
import path from "node:path";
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
  getActiveCurves,
  H2C_DERIVATION_VERSION,
  isBlockedBinding,
  isBlockedClientMeta,
  isBlockedHandle,
  isValidHexInput,
  sanitizeClientMeta,
  SMALL_AND_112_PARAMS,
  todayUtcDate,
  type CurveId,
} from "./curves";
import { buildPlainTextProtocolSpec } from "../../web/src/lib/protocolSpec";
import {
  OG_PAIRING_IMAGE_PATH,
  OG_PRIME_IMAGE_PATH,
  proofOgImagePath,
  resolveRouteMetaTags,
} from "./ogMeta";
import { SPECIAL_KEYS } from "./specialKeys";
import { buildSolutionEmail, sendSolutionNotificationEmail } from "./notify";
import { derivePublicKey, type DerivedPublicKey } from "./crypto";
import { recordVerifiedSubmission } from "./db/submissions";
import { CURVE_BITMASK, decodeCurveBitmask } from "./db/types";
import { deleteSubmissionAtomically } from "./db/admin";
import { pruneAgedForensics } from "./db/telemetry";
import { getSolverMetaSummary } from "./db/reads";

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

function makeTestSmallCurveKeypair(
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
    x25519UHex: null,
    counter: 0,
  };

  function sign(round: number, handle: string, fixedK?: bigint): string {
    const msg = new TextEncoder().encode(canonicalMessage(curveId, round, handle));
    const h = sha256(msg);
    const nBits = c.n.toString(2).length;
    const zFull = BigInt("0x" + bytesToHex(h));
    const z = (zFull >> BigInt(Math.max(0, h.length * 8 - nBits))) % c.n;
    const kBytes = hmac(sha256, hexToBytes(scalar.toString(16).padStart(16, "0")), h);
    const k = fixedK ?? ((BigInt("0x" + bytesToHex(kBytes)) % (c.n - 1n)) + 1n);
    const R = smallMul(k, [c.gx, c.gy], c.p, c.a);
    const r = R[0] % c.n;
    let s = mod(modInv(k, c.n) * (z + r * scalar), c.n);
    if (s > c.n >> 1n) s = c.n - s;
    const w = c.coordBytes * 2;
    return r.toString(16).padStart(w, "0") + s.toString(16).padStart(w, "0");
  }

  return { pk, sign };
}

function makeTestEcdlp36Keypair(scalar: bigint, round: number) {
  return makeTestSmallCurveKeypair("ecdlp-36", scalar, round);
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

    // Reused nonce r-coordinate under a different handle with a different s rejected cleanly (prevents private-key leak!)
    const reusedNonce = await recordVerifiedSubmission(d1, {
      curveId: "ecdlp-36",
      round: b.round,
      utcDate: b.utcDate,
      handle: "solver_nonce",
      signatureHex: "0102030405fffffffffe",
      publicKeyHex: "020102030405",
      verifiedAtMs: b.beaconTimeSec * 1000 + 6800,
      solveMs: 6800,
      computeMs: 75,
      clientMeta: "browser",
      verifiedBy: "ts-ecdsa",
      telemetry: {
        ip: null, country: null, region: null, city: null, asn: null,
        asOrg: null, colo: null, tls: null, userAgent: null, origin: null, rayId: null,
      },
    });
    expect(reusedNonce.status).toBe("reused_nonce");
    if (reusedNonce.status === "reused_nonce") {
      expect(reusedNonce.existingHandle).toBe("solver_a");
      expect(reusedNonce.nonceRHex).toBe("0102030405");
    }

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
          signatureHex: `${day.toString(16).padStart(4, "0")}${s.toString(16).padStart(6, "0")}${s.toString(16).padStart(10, "0")}`,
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

  it("materializes all 34 daily_challenges keys on /api/history and serves slim /api/overview (<11.5 KB)", async () => {
    const { d1, rawDb } = createSqliteTestD1({ applyAllMigrations: true });
    seedBeacon(rawDb, "2026-12-05");

    const app = createApp();
    const ov = await app.fetch(
      new Request("https://ecdlp.live/api/overview?date=2026-12-05"),
      { DB: d1 }
    );
    expect(ov.status).toBe(200);
    const ovText = await ov.text();
    expect(ovText.length).toBeLessThan(11500);

    const r1 = await app.fetch(
      new Request("https://ecdlp.live/api/history?end=2026-12-05&days=1"),
      { DB: d1 }
    );
    expect(r1.status).toBe(200);

    const materializedCount = rawDb
      .prepare("SELECT COUNT(*) AS cnt FROM daily_challenges WHERE round = ?")
      .get(LIVE_BEACON.round);
    expect(materializedCount?.cnt).toBe(getActiveCurves("2026-12-05").length);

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
    seedBeacon(rawDb, todayUtcDate());
    rawDb
      .prepare(
        `INSERT OR IGNORE INTO beacons (round, utc_date, beacon_time_sec, randomness_hex, signature_hex, verified_at_ms)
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
        "lb:all",
        "curve:ecdlp-36",
        `round:${LIVE_BEACON.round}`,
      ]),
    });
    // Non-production solve must NOT purge blanket "submissions" or "canary" tags
    const purgedTags = (purgeSpy.mock.calls[0] as unknown as [{ tags: string[] }])[0].tags;
    expect(purgedTags).not.toContain("submissions");
    expect(purgedTags).not.toContain("canary");

    // Proof bundle has deterministic ETag, isolated proof:<id> tag, and supports 304 Not Modified
    const created = (await submitResp.json()) as { submission: { id: number; verifiedAtMs: number } };
    const bundleResp = await app.fetch(
      new Request(`https://ecdlp.live/api/proof/${created.submission.id}/bundle`),
      { DB: d1 }
    );
    expect(bundleResp.status).toBe(200);
    const etag = `"proof-${created.submission.id}-${created.submission.verifiedAtMs}-unsealed"`;
    expect(bundleResp.headers.get("ETag")).toBe(etag);
    expect(bundleResp.headers.get("Cache-Tag")).toBe(`proof:${created.submission.id}`);

    const notModifiedResp = await app.fetch(
      new Request(`https://ecdlp.live/api/proof/${created.submission.id}/bundle`, {
        headers: { "if-none-match": etag },
      }),
      { DB: d1 }
    );
    expect(notModifiedResp.status).toBe(304);

    // Security hardening assertions: cross-origin admin forbidden (403), unknown /api/* JSON 404, malformed JSON 400
    const foreignAdmin = await app.fetch(
      new Request("https://ecdlp.live/api/admin/submissions", {
        headers: {
          Origin: "https://evil.example",
          Authorization: "Bearer secret",
        },
      }),
      { DB: d1, ADMIN_TOKEN: "secret" }
    );
    expect(foreignAdmin.status).toBe(403);
    expect(foreignAdmin.headers.get("Access-Control-Allow-Origin")).toBeNull();

    const unknownApi = await app.fetch(
      new Request("https://ecdlp.live/api/does-not-exist"),
      { DB: d1 }
    );
    expect(unknownApi.status).toBe(404);
    expect(unknownApi.headers.get("X-Content-Type-Options")).toBe("nosniff");

    const badBody = await app.fetch(
      new Request("https://ecdlp.live/api/submissions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(null),
      }),
      { DB: d1 }
    );
    expect(badBody.status).toBe(400);
  });
});

describe("Database preservation & non-destructive migration invariants", () => {
  const PERSISTENT_CORE_TABLES = [
    "beacons",
    "daily_challenges",
    "submissions",
    "submission_forensics",
    "daily_winners",
    "curve_records",
    "solver_stats",
    "canary_breaches",
    "admin_audit_log",
    "failed_attempt_stats",
  ];

  it("enforces sequential append-only migrations with zero DROP/DELETE/TRUNCATE on persistent core tables", () => {
    const migrationsDir = path.resolve(__dirname, "../../migrations");
    const files = fs
      .readdirSync(migrationsDir)
      .filter((f) => f.endsWith(".sql"))
      .sort();

    expect(files.length).toBeGreaterThanOrEqual(6);

    files.forEach((file, idx) => {
      const expectedPrefix = `${String(idx + 1).padStart(4, "0")}_`;
      expect(file.startsWith(expectedPrefix), `Expected ${file} to start with ${expectedPrefix}`).toBe(true);

      const rawSql = fs.readFileSync(path.join(migrationsDir, file), "utf8");
      // Strip single-line and block SQL comments before auditing DDL/DML
      const cleanSql = rawSql
        .replace(/--[^\n]*/g, " ")
        .replace(/\/\*[\s\S]*?\*\//g, " ");

      for (const table of PERSISTENT_CORE_TABLES) {
        const dropRe = new RegExp(`\\bDROP\\s+TABLE\\s+(?:IF\\s+EXISTS\\s+)?["'\`]?${table}["'\`]?\\b`, "i");
        const deleteRe = new RegExp(`\\bDELETE\\s+FROM\\s+["'\`]?${table}["'\`]?\\b`, "i");
        const truncateRe = new RegExp(`\\bTRUNCATE\\s+(?:TABLE\\s+)?["'\`]?${table}["'\`]?\\b`, "i");

        expect(dropRe.test(cleanSql), `${file} must NEVER DROP persistent table ${table}`).toBe(false);
        expect(deleteRe.test(cleanSql), `${file} must NEVER DELETE rows from persistent table ${table}`).toBe(false);
        expect(truncateRe.test(cleanSql), `${file} must NEVER TRUNCATE persistent table ${table}`).toBe(false);
      }
    });
  });

  it("preserves 100% of historical beacons, submissions, and rollups across in-place schema upgrades", () => {
    const { rawDb, applyMigrations } = createSqliteTestD1({ applyAllMigrations: false });

    // Start on legacy v1 schema (0001..0004)
    const legacy = applyMigrations("0004");
    expect(legacy).toHaveLength(4);

    // Seed realistic pre-upgrade production records across multiple days, curves, and handles
    const anchor1 = dailyAnchorForDate("2026-12-05");
    const anchor2 = dailyAnchorForDate("2026-12-06");
    rawDb
      .prepare(
        `INSERT INTO beacons (round, utc_date, beacon_time_sec, randomness_hex, signature_hex, verified_at_ms)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(
        anchor1.round,
        "2026-12-05",
        anchor1.beaconTimeSec,
        LIVE_BEACON.randomnessHex,
        LIVE_BEACON.signatureHex,
        anchor1.beaconTimeSec * 1000 + 500
      );
    rawDb
      .prepare(
        `INSERT INTO beacons (round, utc_date, beacon_time_sec, randomness_hex, signature_hex, verified_at_ms)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(
        anchor2.round,
        "2026-12-06",
        anchor2.beaconTimeSec,
        bytesToHex(sha256(new TextEncoder().encode("seed:2026-12-06"))),
        LIVE_BEACON.signatureHex,
        anchor2.beaconTimeSec * 1000 + 500
      );

    rawDb
      .prepare(
        `INSERT INTO submissions (
           curve_id, round, utc_date, handle, signature_hex, public_key_hex,
           verified_at_ms, solve_ms, client_meta, submitter_ip, submitter_country,
           compute_ms, verified_by
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        "ecdlp-36",
        anchor1.round,
        "2026-12-05",
        "alice",
        "aa11bb22cc33dd44ee55",
        "020102030405",
        anchor1.beaconTimeSec * 1000 + 12_000,
        12_000,
        "ecdlp-solver/3.0",
        "198.51.100.10",
        "US",
        18,
        "bigint-weierstrass"
      );
    rawDb
      .prepare(
        `INSERT INTO submissions (
           curve_id, round, utc_date, handle, signature_hex, public_key_hex,
           verified_at_ms, solve_ms, client_meta, submitter_ip, submitter_country,
           compute_ms, verified_by
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        "ecdlp-52",
        anchor2.round,
        "2026-12-06",
        "bob",
        "11223344556677889900aabbccdd",
        "0301020304050607",
        anchor2.beaconTimeSec * 1000 + 45_000,
        45_000,
        "ecdlp-solver/3.0",
        "203.0.113.42",
        "DE",
        620,
        "bigint-weierstrass"
      );
    rawDb
      .prepare(
        `INSERT INTO failed_attempt_stats (utc_date, curve_id, reason, attempt_count, updated_at_ms)
         VALUES ('2026-12-05', 'ecdlp-36', 'invalid_signature', 7, 1796429000000)`
      )
      .run();

    // Apply all subsequent migrations (0005..latest) in place
    const upgraded = applyMigrations();
    expect(upgraded.length).toBeGreaterThanOrEqual(2);

    // Verify zero SQLite integrity or FK errors
    expect(rawDb.prepare("PRAGMA foreign_key_check;").all()).toEqual([]);
    const integrity = rawDb.prepare("PRAGMA integrity_check;").get();
    expect(integrity?.integrity_check).toBe("ok");

    // Verify 100% of seeded data survived and derived rollups backfilled accurately
    expect(rawDb.prepare("SELECT COUNT(*) AS c FROM beacons").get()?.c).toBe(2);
    expect(rawDb.prepare("SELECT COUNT(*) AS c FROM submissions").get()?.c).toBe(2);
    expect(rawDb.prepare("SELECT COUNT(*) AS c FROM submission_forensics").get()?.c).toBe(2);
    expect(rawDb.prepare("SELECT COUNT(*) AS c FROM daily_winners").get()?.c).toBe(2);
    expect(rawDb.prepare("SELECT COUNT(*) AS c FROM curve_records").get()?.c).toBe(2);
    expect(rawDb.prepare("SELECT COUNT(*) AS c FROM solver_stats").get()?.c).toBe(2);
    expect(rawDb.prepare("SELECT attempt_count FROM failed_attempt_stats").get()?.attempt_count).toBe(7);

    const aliceForensics = rawDb
      .prepare("SELECT submitter_ip, submitter_country FROM submission_forensics WHERE submission_id = 1")
      .get();
    expect(aliceForensics).toEqual({ submitter_ip: "198.51.100.10", submitter_country: "US" });

    // Migration 0008 backfilled nonce_r_hex from the first half of signature_hex
    const backfilledNonces = rawDb
      .prepare("SELECT handle, nonce_r_hex FROM submissions ORDER BY id ASC")
      .all();
    expect(backfilledNonces).toEqual([
      { handle: "alice", nonce_r_hex: "aa11bb22cc" },
      { handle: "bob", nonce_r_hex: "11223344556677" },
    ]);
  });

  it("rejects reused ECDSA r-coordinates across distinct handles (409 reused_nonce) and blocks same-handle re-randomization", async () => {
    const { d1, rawDb } = createSqliteTestD1();
    const anchor = seedBeacon(rawDb, "2026-12-06");
    const kp = makeTestEcdlp36Keypair(0x98765n, anchor.round);

    const app = createApp({
      derivePublicKeyFn: (cid, round, rand) =>
        cid === "ecdlp-36" && round === anchor.round ? kp.pk : derivePublicKey(cid, round, rand),
    });

    const reusedK = 0x1234567n;
    const sig1 = kp.sign(anchor.round, "alice_k", reusedK);
    const sig2SameK = kp.sign(anchor.round, "bob_k", reusedK);
    const sig1Rerand = kp.sign(anchor.round, "alice_k", 0x9999999n);
    const sig2FreshK = kp.sign(anchor.round, "bob_k", 0x7654321n);

    // Confirm both signatures share identical r but differ in s (real nonce-reuse private-key-leak condition)
    expect(sig1.slice(0, 10)).toBe(sig2SameK.slice(0, 10));
    expect(sig1.slice(10)).not.toBe(sig2SameK.slice(10));

    // 1. First submission succeeds
    const r1 = await app.fetch(
      new Request("https://ecdlp.live/api/submissions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          curve_id: "ecdlp-36",
          round: anchor.round,
          handle: "alice_k",
          signature_hex: sig1,
        }),
      }),
      { DB: d1 }
    );
    expect(r1.status).toBe(201);

    // 2. Same handle re-randomizing with a fresh nonce k' is blocked by UNIQUE(curve_id, round, handle)
    const rRerand = await app.fetch(
      new Request("https://ecdlp.live/api/submissions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          curve_id: "ecdlp-36",
          round: anchor.round,
          handle: "alice_k",
          signature_hex: sig1Rerand,
        }),
      }),
      { DB: d1 }
    );
    expect(rRerand.status).toBe(409);

    // 3. Different handle reusing the same ECDSA nonce r is rejected with 409 reused_nonce
    const rLeak = await app.fetch(
      new Request("https://ecdlp.live/api/submissions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          curve_id: "ecdlp-36",
          round: anchor.round,
          handle: "bob_k",
          signature_hex: sig2SameK,
        }),
      }),
      { DB: d1 }
    );
    expect(rLeak.status).toBe(409);
    const leakBody = (await rLeak.json()) as {
      code?: string;
      existingHandle?: string;
      error?: string;
    };
    expect(leakBody.code).toBe("reused_nonce");
    expect(leakBody.existingHandle).toBe("alice_k");
    expect(leakBody.error).toContain("Nonce reuse rejected");

    // Verify rollups remained completely uncorrupted (still 1 solve)
    expect(rawDb.prepare("SELECT COUNT(*) AS c FROM submissions").get()?.c).toBe(1);
    expect(rawDb.prepare("SELECT solve_count FROM daily_winners").get()?.solve_count).toBe(1);

    // 4. Bob re-signs with a fresh nonce -> succeeds cleanly!
    const rFresh = await app.fetch(
      new Request("https://ecdlp.live/api/submissions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          curve_id: "ecdlp-36",
          round: anchor.round,
          handle: "bob_k",
          signature_hex: sig2FreshK,
        }),
      }),
      { DB: d1 }
    );
    expect(rFresh.status).toBe(201);
    expect(rawDb.prepare("SELECT COUNT(*) AS c FROM submissions").get()?.c).toBe(2);
  });

  it("maintains persisted submissions and Hall of Fame intact across Worker code updates/restarts", async () => {
    const { d1, rawDb } = createSqliteTestD1();
    const anchor = seedBeacon(rawDb, "2026-12-06");
    const kp = makeTestEcdlp36Keypair(0x54321n, anchor.round);

    // Deploy 1: submit a verified proof through Worker v1
    const appV1 = createApp({
      derivePublicKeyFn: (cid, round, rand) =>
        cid === "ecdlp-36" && round === anchor.round ? kp.pk : derivePublicKey(cid, round, rand),
    });
    const postRes = await appV1.fetch(
      new Request("https://ecdlp.live/api/submissions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          curve_id: "ecdlp-36",
          round: anchor.round,
          handle: "persist_check",
          signature_hex: kp.sign(anchor.round, "persist_check"),
          compute_ms: 15,
        }),
      }),
      { DB: d1 }
    );
    expect(postRes.status).toBe(201);

    // Deploy 2: fresh Worker instance connected to the exact same D1 database
    const appV2 = createApp({
      derivePublicKeyFn: (cid, round, rand) =>
        cid === "ecdlp-36" && round === anchor.round ? kp.pk : derivePublicKey(cid, round, rand),
    });

    const hofRes = await appV2.fetch(new Request("https://ecdlp.live/api/hall-of-fame"), { DB: d1 });
    expect(hofRes.status).toBe(200);
    const hof = (await hofRes.json()) as {
      totals: { totalVerifiedBreaks: number; uniqueSolvers: number };
      curveRecords: Array<{ curveId: string; fastestRecord: { handle: string } | null }>;
      topSolvers: Array<{ handle: string; totalSolves: number; dailyWins: number }>;
    };
    expect(hof.totals.totalVerifiedBreaks).toBe(1);
    const rec36 = hof.curveRecords.find((r) => r.curveId === "ecdlp-36");
    expect(rec36?.fastestRecord?.handle).toBe("persist_check");
    expect(hof.topSolvers[0]?.handle).toBe("persist_check");
    expect(hof.topSolvers[0]?.dailyWins).toBe(1);

    const curveRes = await appV2.fetch(
      new Request("https://ecdlp.live/api/curve/ecdlp-36?date=2026-12-06"),
      { DB: d1 }
    );
    expect(curveRes.status).toBe(200);
    const curveJson = (await curveRes.json()) as {
      dailyEntries: Array<{ handle: string }>;
    };
    expect(curveJson.dailyEntries.some((r) => r.handle === "persist_check")).toBe(true);
  });

  it("regenerates stale daily_challenges rows automatically when derivation_version mismatches H2C_DERIVATION_VERSION and resolves dynamic OG meta for /proof/:id", async () => {
    const { d1, rawDb } = createSqliteTestD1();
    const anchor = seedBeacon(rawDb, "2026-12-06");

    // Seed an intentionally stale pre-RFC-9380 cached public key tagged with legacy version 'sha512-v0'
    rawDb
      .prepare(
        `INSERT INTO daily_challenges (
           round, curve_id, derivation_version, counter, compressed_hex,
           uncompressed_hex, x_hex, y_hex, x25519_u_hex, derived_at_ms
         ) VALUES (?, 'p256', 'sha512-v0', 3, '02deadbeef', '04deadbeef', 'deadbeef', 'cafebabe', NULL, 1000)`
      )
      .run(anchor.round);

    const app = createApp();
    const curveRes = await app.fetch(
      new Request("https://ecdlp.live/api/curve/p256?date=2026-12-06"),
      { DB: d1 }
    );
    expect(curveRes.status).toBe(200);
    const curveJson = (await curveRes.json()) as {
      curve: { publicKey: { compressedHex: string; derivationVersion?: string } };
    };
    expect(curveJson.curve.publicKey.derivationVersion).toBe(H2C_DERIVATION_VERSION);
    expect(curveJson.curve.publicKey.compressedHex).not.toBe("02deadbeef");

    // Confirm D1 row was updated in place to the current H2C version
    const updatedRow = rawDb
      .prepare("SELECT derivation_version, compressed_hex FROM daily_challenges WHERE round = ? AND curve_id = 'p256'")
      .get(anchor.round);
    expect(updatedRow?.derivation_version).toBe(H2C_DERIVATION_VERSION);
    expect(updatedRow?.compressed_hex).toBe(curveJson.curve.publicKey.compressedHex);

    // Verify dynamic OG crawler metadata resolution for /curve/:id, /pairings, and /proof/:id
    const curveMeta = await resolveRouteMetaTags(
      new URL("https://ecdlp.live/curve/p256?date=2026-12-06"),
      d1
    );
    expect(curveMeta?.title).toContain("P-256");
    expect(curveMeta?.description).toContain("P-256");
    expect(curveMeta?.description).not.toContain("~~");
    expect(curveMeta?.description).not.toContain("zero private keys");
    expect(curveMeta?.canonicalUrl).toBe("https://ecdlp.live/curve/p256?date=2026-12-06");
    expect(curveMeta?.imageUrl).toBe(`https://ecdlp.live${OG_PRIME_IMAGE_PATH}`);

    const pairingCurveMeta = await resolveRouteMetaTags(
      new URL("https://ecdlp.live/curve/mnt4-126"),
      d1,
      { twitterHandle: "ecdlplive" }
    );
    expect(pairingCurveMeta?.title).toContain("MNT4-126");
    expect(pairingCurveMeta?.description).toContain("~2^52 NFS");
    expect(pairingCurveMeta?.description).not.toContain("~~");
    expect(pairingCurveMeta?.imageUrl).toBe(`https://ecdlp.live${OG_PAIRING_IMAGE_PATH}`);
    expect(pairingCurveMeta?.twitterSite).toBe("@ecdlplive");

    const pairingsPageMeta = await resolveRouteMetaTags(
      new URL("https://ecdlp.live/pairings"),
      d1
    );
    expect(pairingsPageMeta?.imageUrl).toBe(`https://ecdlp.live${OG_PAIRING_IMAGE_PATH}`);

    const kp = makeTestEcdlp36Keypair(0x2468an, anchor.round);
    const appTestKey = createApp({
      derivePublicKeyFn: (cid, round, rand) =>
        cid === "ecdlp-36" && round === anchor.round ? kp.pk : derivePublicKey(cid, round, rand),
    });
    const postRes = await appTestKey.fetch(
      new Request("https://ecdlp.live/api/submissions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          curve_id: "ecdlp-36",
          round: anchor.round,
          handle: "og_tester",
          signature_hex: kp.sign(anchor.round, "og_tester"),
          compute_ms: 19,
        }),
      }),
      { DB: d1 }
    );
    expect(postRes.status).toBe(201);
    const created = (await postRes.json()) as { submission: { id: number } };

    const proofMeta = await resolveRouteMetaTags(
      new URL(`https://ecdlp.live/proof/${created.submission.id}`),
      d1
    );
    expect(proofMeta?.title).toContain("og_tester solved ECDLP-36");
    expect(proofMeta?.description).toContain("elapsed since 00:00 UTC");
    expect(proofMeta?.description).toContain("self-reported compute: 19ms");
    expect(proofMeta?.description).not.toContain("local compute");
    expect(proofMeta?.canonicalUrl).toBe(`https://ecdlp.live/proof/${created.submission.id}`);
    expect(proofMeta?.imageUrl).toBe(
      `https://ecdlp.live${proofOgImagePath(created.submission.id)}`
    );

    // Verify custom per-proof OG PNG endpoint end-to-end (200 image/png 1200x630, 304 ETag, ?download=1, 400, 404)
    const ogFontDir = path.resolve(__dirname, "../../web/public/og-fonts");
    const testFonts = [
      "Archivo-400.ttf",
      "Archivo-600.ttf",
      "IBMPlexMono-500.ttf",
      "Newsreader-400-italic.ttf",
      "Newsreader-500.ttf",
    ].map((f) => new Uint8Array(fs.readFileSync(path.join(ogFontDir, f))));
    const ogApp = createApp({
      loadProofOgFontsFn: async () => testFonts,
    });

    const ogRes = await ogApp.fetch(
      new Request(`https://ecdlp.live${proofOgImagePath(created.submission.id)}`),
      { DB: d1 }
    );
    expect(ogRes.status).toBe(200);
    expect(ogRes.headers.get("content-type")).toBe("image/png");
    expect(ogRes.headers.get("cache-tag")).toBe(`proof:${created.submission.id}`);
    expect(ogRes.headers.get("content-disposition")).toContain("inline;");
    const etag = ogRes.headers.get("etag");
    expect(etag).toBeTruthy();
    const pngBytes = new Uint8Array(await ogRes.arrayBuffer());
    expect(pngBytes.byteLength).toBeGreaterThan(20_000);
    expect(Array.from(pngBytes.slice(0, 8))).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const dv = new DataView(pngBytes.buffer, pngBytes.byteOffset, pngBytes.byteLength);
    expect(dv.getUint32(16, false)).toBe(1200);
    expect(dv.getUint32(20, false)).toBe(630);

    const notModRes = await ogApp.fetch(
      new Request(`https://ecdlp.live${proofOgImagePath(created.submission.id)}`, {
        headers: { "if-none-match": etag! },
      }),
      { DB: d1 }
    );
    expect(notModRes.status).toBe(304);

    const dlRes = await ogApp.fetch(
      new Request(`https://ecdlp.live${proofOgImagePath(created.submission.id)}&download=1`),
      { DB: d1 }
    );
    expect(dlRes.status).toBe(200);
    expect(dlRes.headers.get("content-disposition")).toContain("attachment;");
    expect(dlRes.headers.get("content-disposition")).toContain(
      `ecdlp-proof-${created.submission.id}-ecdlp-36-og_tester.png`
    );

    const badOgRes = await ogApp.fetch(new Request("https://ecdlp.live/api/proof/abc/og.png"), {
      DB: d1,
    });
    expect(badOgRes.status).toBe(400);

    const missingOgRes = await ogApp.fetch(
      new Request("https://ecdlp.live/api/proof/999999/og.png"),
      { DB: d1 }
    );
    expect(missingOgRes.status).toBe(404);

    // Verify SEO/AEO metadata coverage on /algorithms, /history, /admin, plus valid JSON-LD & AEO assets
    const algoMeta = await resolveRouteMetaTags(new URL("https://ecdlp.live/algorithms"), d1);
    expect(algoMeta?.canonicalUrl).toBe("https://ecdlp.live/algorithms");
    expect(algoMeta?.heading).toContain("Pollard");

    const histMeta = await resolveRouteMetaTags(new URL("https://ecdlp.live/history"), d1);
    expect(histMeta?.canonicalUrl).toBe("https://ecdlp.live/history");

    const adminMeta = await resolveRouteMetaTags(new URL("https://ecdlp.live/admin"), d1);
    expect(adminMeta?.robots).toBe("noindex, nofollow");

    // Enforce zero em-dashes across ALL route preview titles, headings, descriptions, and alt text
    const previewRoutes = [
      "/",
      "/pairings",
      "/vault",
      "/hall-of-fame",
      "/how-it-works",
      "/algorithms",
      "/history",
      "/admin",
      `/proof/${created.submission.id}`,
      "/solver/og_tester",
      ...ALL_CURVES.map((c) => `/curve/${c.id}`),
      ...SPECIAL_KEYS.map((k) => `/vault/${k.slug}`),
    ];
    for (const route of previewRoutes) {
      for (const opts of [
        { twitterHandle: "ecdlplive" },
        { publicOrigin: "https://staging.ecdlp.live", isStaging: true },
      ]) {
        const m = await resolveRouteMetaTags(new URL(`https://ecdlp.live${route}`), d1, opts);
        if (!m) continue;
        for (const field of [m.title, m.description, m.heading, m.imageAlt]) {
          if (field) {
            expect(field, `em-dash forbidden in preview meta on ${route}`).not.toContain("—");
          }
        }
      }
    }

    const indexHtml = fs.readFileSync(path.resolve(__dirname, "../../web/index.html"), "utf8");
    expect(indexHtml, "em-dash forbidden in web/index.html").not.toContain("—");
    const appTsx = fs.readFileSync(path.resolve(__dirname, "../../web/src/App.tsx"), "utf8");
    for (const line of appTsx.split("\n")) {
      if (line.includes("document.title")) {
        expect(line, "em-dash forbidden in App.tsx document.title").not.toContain("—");
      }
    }
    const ldMatch = indexHtml.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
    expect(ldMatch).toBeTruthy();
    const ld = JSON.parse(ldMatch![1]) as { "@graph": Array<{ "@type": string }> };
    const types = ld["@graph"].map((n) => n["@type"]);
    expect(types).toEqual(
      expect.arrayContaining(["Organization", "WebSite", "WebApplication", "FAQPage"])
    );
    expect(fs.existsSync(path.resolve(__dirname, "../../web/public/llms.txt"))).toBe(true);
    expect(fs.existsSync(path.resolve(__dirname, "../../web/public/llms-full.txt"))).toBe(true);
    const pkg = JSON.parse(
      fs.readFileSync(path.resolve(__dirname, "../../package.json"), "utf8")
    ) as { version: string };
    expect(OG_PRIME_IMAGE_PATH).toBe(`/og-image.png?v=${pkg.version}`);
    expect(OG_PAIRING_IMAGE_PATH).toBe(`/og-pairings.png?v=${pkg.version}`);
    expect(indexHtml).toContain(`https://ecdlp.live/og-image.png?v=${pkg.version}`);

    const ogManifest = JSON.parse(
      fs.readFileSync(path.resolve(__dirname, "../../web/public/og-manifest.json"), "utf8")
    ) as { version: string };
    expect(ogManifest.version).toBe(pkg.version);

    for (const file of ["og-image.png", "og-pairings.png"]) {
      const pngBuf = fs.readFileSync(path.resolve(__dirname, `../../web/public/${file}`));
      expect(pngBuf.readUInt32BE(16)).toBe(1200);
      expect(pngBuf.readUInt32BE(20)).toBe(630);
    }
    expect(fs.existsSync(path.resolve(__dirname, "../../web/public/site.webmanifest"))).toBe(true);
  });

  it("returns non-cacheable 404 for missing /assets/* chunks and serves fresh SPA shell for /algorithms", async () => {
    const { d1 } = createSqliteTestD1();
    const app = createApp();
    const assetRequests: Array<{ url: string; method: string; ifNoneMatch: string | null }> = [];
    const mockAssets = {
      fetch: async (input: RequestInfo | URL) => {
        const req = input instanceof Request ? input : new Request(String(input));
        assetRequests.push({
          url: req.url,
          method: req.method,
          ifNoneMatch: req.headers.get("if-none-match"),
        });
        return new Response(
          req.method === "HEAD" ? null : "<!doctype html><html><head><title>ecdlp.live</title></head><body></body></html>",
          {
            status: 200,
            headers: {
              "content-type": "text/html; charset=utf-8",
              etag: '"static-shell-etag"',
              "cache-control": "public, max-age=0, must-revalidate",
            },
          }
        );
      },
    } as unknown as Fetcher;

    // 1. Missing rotated chunk hash must NEVER return 200 text/html or immutable caching
    const staleChunk = await app.fetch(
      new Request("https://ecdlp.live/assets/AlgorithmsPage-OLDHASH.js"),
      { DB: d1, ASSETS: mockAssets }
    );
    expect(staleChunk.status).toBe(404);
    expect(staleChunk.headers.get("cache-control")).toBe("no-store");
    expect(staleChunk.headers.get("x-content-type-options")).toBe("nosniff");
    expect(assetRequests).toHaveLength(0);

    // 2. Direct navigation to /algorithms fetches "/" without conditional headers and returns 200 HTML
    const algoGet = await app.fetch(
      new Request("https://ecdlp.live/algorithms", {
        headers: { "if-none-match": '"stale-etag"' },
      }),
      { DB: d1, ASSETS: mockAssets }
    );
    expect(algoGet.status).toBe(200);
    expect(algoGet.headers.get("content-type")).toContain("text/html");
    expect(algoGet.headers.get("cache-control")).toBe("private, no-store");
    expect(algoGet.headers.get("vary")).toContain("CF-Connecting-IP");
    expect(algoGet.headers.get("etag")).toBeNull();
    expect(assetRequests).toEqual([
      { url: "https://ecdlp.live/", method: "GET", ifNoneMatch: null },
    ]);

    // 3. HEAD /algorithms succeeds cleanly; POST /algorithms returns 405
    const algoHead = await app.fetch(
      new Request("https://ecdlp.live/algorithms", { method: "HEAD" }),
      { DB: d1, ASSETS: mockAssets }
    );
    expect(algoHead.status).toBe(200);

    const algoPost = await app.fetch(
      new Request("https://ecdlp.live/algorithms", { method: "POST" }),
      { DB: d1, ASSETS: mockAssets }
    );
    expect(algoPost.status).toBe(405);
    expect(algoPost.headers.get("allow")).toBe("GET, HEAD");
  });

  it("scales /api/leaderboard by returning only the fastest proof for <=64b curves and all proofs for >64b curves", async () => {
    const { d1, rawDb } = createSqliteTestD1({ applyAllMigrations: true });
    const app = createApp();

    const day1 = "2026-12-05";
    const day2 = "2026-12-06";
    const b1 = seedBeacon(rawDb, day1);
    const b2 = seedBeacon(rawDb, day2);

    let sigCounter = 1;
    async function seedSub(
      curveId: CurveId,
      beacon: { round: number; utcDate: string; beaconTimeSec: number },
      handle: string,
      solveMs: number
    ) {
      const n = sigCounter++;
      const hex = n.toString(16).padStart(16, "0");
      const res = await recordVerifiedSubmission(d1, {
        curveId,
        round: beacon.round,
        utcDate: beacon.utcDate,
        handle,
        signatureHex: `${hex}${"aa".repeat(8)}`,
        publicKeyHex: `02${"11".repeat(16)}`,
        verifiedAtMs: beacon.beaconTimeSec * 1000 + solveMs,
        solveMs,
        computeMs: null,
        clientMeta: "test",
        verifiedBy: "test",
        telemetry: {
          ip: null, country: null, region: null, city: null, asn: null,
          asOrg: null, colo: null, tls: null, userAgent: null, origin: null, rayId: null,
        },
      });
      expect(res.status).toBe("created");
    }

    // Multiple <=64b solves across two days (would otherwise drown out harder curves)
    await seedSub("ecdlp-36", b1, "fast36_d1", 900);
    await seedSub("ecdlp-36", b1, "slow36_d1", 3000);
    await seedSub("ecdlp-36", b2, "fast36_d2", 1400);
    await seedSub("ecdlp-36", b2, "mid36_d2", 2200);
    await seedSub("ecdlp-36", b2, "slow36_d2", 5000);
    await seedSub("ecdlp-64", b2, "fast64_d2", 42_000);
    await seedSub("ecdlp-64", b2, "slow64_d2", 95_000);

    // Multiple >64b solves (every verified break must appear in the ledger)
    await seedSub("secp112r1", b1, "s112_d1", 600_000);
    await seedSub("secp112r1", b2, "s112_d2_fast", 500_000);
    await seedSub("secp112r1", b2, "s112_d2_slow", 800_000);
    await seedSub("p160", b2, "p160_a", 1_200_000);
    await seedSub("p160", b2, "p160_b", 1_500_000);

    // 1. Daily all-curves ledger on day2: hardest first, all >64b proofs, fastest-only for <=64b
    const dailyAllRes = await app.fetch(
      new Request(`https://ecdlp.live/api/leaderboard?scope=daily&curve=all&date=${day2}`),
      { DB: d1 }
    );
    expect(dailyAllRes.status).toBe(200);
    const dailyAll = (await dailyAllRes.json()) as {
      policy: string;
      entries: Array<{ curveId: string; handle: string; rank: number; solveMs: number }>;
    };
    expect(dailyAll.policy).toBe("fastest_lte_64b_all_gt_64b");
    expect(dailyAll.entries.map((e) => [e.curveId, e.rank, e.handle])).toEqual([
      ["p160", 1, "p160_a"],
      ["p160", 2, "p160_b"],
      ["secp112r1", 1, "s112_d2_fast"],
      ["secp112r1", 2, "s112_d2_slow"],
      ["ecdlp-64", 1, "fast64_d2"],
      ["ecdlp-36", 1, "fast36_d2"],
    ]);

    // 2. All-time all-curves ledger: fastest-only across ALL days for <=64b, ALL proofs for >64b
    const allTimeRes = await app.fetch(
      new Request(`https://ecdlp.live/api/leaderboard?scope=alltime&curve=all&date=${day2}`),
      { DB: d1 }
    );
    expect(allTimeRes.status).toBe(200);
    const allTime = (await allTimeRes.json()) as {
      entries: Array<{ curveId: string; handle: string; rank: number }>;
    };
    expect(allTime.entries.map((e) => [e.curveId, e.rank, e.handle])).toEqual([
      ["p160", 1, "p160_a"],
      ["p160", 2, "p160_b"],
      ["secp112r1", 1, "s112_d2_fast"],
      ["secp112r1", 2, "s112_d1"],
      ["secp112r1", 3, "s112_d2_slow"],
      ["ecdlp-64", 1, "fast64_d2"],
      ["ecdlp-36", 1, "fast36_d1"],
    ]);

    // 3. Single-curve filter: <=64b returns only fastest; >64b returns all verified proofs
    const only36Res = await app.fetch(
      new Request(`https://ecdlp.live/api/leaderboard?scope=alltime&curve=ecdlp-36&date=${day2}`),
      { DB: d1 }
    );
    const only36 = (await only36Res.json()) as { entries: Array<{ handle: string; rank: number }> };
    expect(only36.entries.map((e) => [e.rank, e.handle])).toEqual([[1, "fast36_d1"]]);

    const only112Res = await app.fetch(
      new Request(`https://ecdlp.live/api/leaderboard?scope=alltime&curve=secp112r1&date=${day2}`),
      { DB: d1 }
    );
    const only112 = (await only112Res.json()) as { entries: Array<{ handle: string; rank: number }> };
    expect(only112.entries.map((e) => [e.rank, e.handle])).toEqual([
      [1, "s112_d2_fast"],
      [2, "s112_d1"],
      [3, "s112_d2_slow"],
    ]);
  });

  it("derives non-cacheable keyed IP-hashed default handles on GET /api/anon-handle", async () => {
    const { d1 } = createSqliteTestD1();
    const app = createApp();

    const r1a = await app.fetch(
      new Request("https://ecdlp.live/api/anon-handle", {
        headers: { "cf-connecting-ip": "198.51.100.10" },
      }),
      { DB: d1, ADMIN_TOKEN: "salt-secret-A" }
    );
    expect(r1a.status).toBe(200);
    expect(r1a.headers.get("cache-control")).toContain("no-store");
    const j1a = (await r1a.json()) as { handle: string };
    expect(j1a.handle).toMatch(/^anon_[0-9a-f]{8}$/);

    // Same IP + same secret => deterministic
    const r1b = await app.fetch(
      new Request("https://ecdlp.live/api/anon-handle", {
        headers: { "cf-connecting-ip": "198.51.100.10" },
      }),
      { DB: d1, ADMIN_TOKEN: "salt-secret-A" }
    );
    const j1b = (await r1b.json()) as { handle: string };
    expect(j1b.handle).toBe(j1a.handle);

    // Different IP => different handle
    const r2 = await app.fetch(
      new Request("https://ecdlp.live/api/anon-handle", {
        headers: { "cf-connecting-ip": "198.51.100.11" },
      }),
      { DB: d1, ADMIN_TOKEN: "salt-secret-A" }
    );
    const j2 = (await r2.json()) as { handle: string };
    expect(j2.handle).toMatch(/^anon_[0-9a-f]{8}$/);
    expect(j2.handle).not.toBe(j1a.handle);

    // Different secret => different handle for same IP (proves keyed HMAC, not unsalted IP hash)
    const r3 = await app.fetch(
      new Request("https://ecdlp.live/api/anon-handle", {
        headers: { "cf-connecting-ip": "198.51.100.10" },
      }),
      { DB: d1, ADMIN_TOKEN: "salt-secret-B" }
    );
    const j3 = (await r3.json()) as { handle: string };
    expect(j3.handle).not.toBe(j1a.handle);
  });

  it("skips emails for all in-browser curves and emails on non-browser verified submissions without blocking 201 on send errors", async () => {
    const { d1, rawDb } = createSqliteTestD1();
    const utcDate = "2026-12-06";
    const anchor = seedBeacon(rawDb, utcDate);

    const kps = {
      "ecdlp-36": makeTestSmallCurveKeypair("ecdlp-36", 0x55aa5n, anchor.round),
      "ecdlp-52": makeTestSmallCurveKeypair("ecdlp-52", 0x123456789an, anchor.round),
      "ss-36": makeTestSmallCurveKeypair("ss-36", 0x44332n, anchor.round),
      "ss-52": makeTestSmallCurveKeypair("ss-52", 0x987654321n, anchor.round),
      "ecdlp-64": makeTestSmallCurveKeypair("ecdlp-64", 0x1122334455667788n, anchor.round),
    } as const;
    const app = createApp({
      derivePublicKeyFn: (cid, round, rand) =>
        round === anchor.round && cid in kps
          ? kps[cid as keyof typeof kps].pk
          : derivePublicKey(cid, round, rand),
    });

    const sent: Array<{ from: unknown; to: unknown; subject: string; text?: string; html?: string }> = [];
    const mockEmail = {
      send: async (msg: { from: unknown; to: unknown; subject: string; text?: string; html?: string }) => {
        sent.push(msg);
        return { messageId: `msg-${sent.length}` };
      },
    } as unknown as SendEmail;

    // 0. All four in-browser curves (ecdlp-36, ecdlp-52, ss-36, ss-52) MUST NOT send emails
    for (const browserCurve of ["ecdlp-36", "ecdlp-52", "ss-36", "ss-52"] as const) {
      const resBrowser = await app.fetch(
        new Request("https://ecdlp.live/api/submissions", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            curve_id: browserCurve,
            round: anchor.round,
            handle: "browser_runner",
            signature_hex: kps[browserCurve].sign(anchor.round, "browser_runner"),
          }),
        }),
        { DB: d1, NOTIFY_EMAIL: mockEmail, NOTIFY_EMAIL_TO: "alerts-test@example.com" }
      );
      expect(resBrowser.status, `${browserCurve} submission`).toBe(201);
    }
    await new Promise((r) => setTimeout(r, 20));
    expect(sent).toHaveLength(0);

    // 0b. Missing or blank NOTIFY_EMAIL_TO safely skips sending instead of throwing
    await sendSolutionNotificationEmail(
      mockEmail,
      {
        submissionId: 0,
        curveId: "ecdlp-64",
        round: anchor.round,
        utcDate,
        handle: "silent_setter",
        solveMs: 1000,
        computeMs: null,
        clientMeta: null,
        dailyRank: 1,
        isFirstBlood: true,
        isAllTimeRecord: true,
        isProductionBreach: false,
        country: "US",
        colo: "SJC",
      },
      { environment: "production", enabled: true, to: "   " }
    );
    expect(sent).toHaveLength(0);

    // 1. First non-browser solve (ecdlp-64) => all-time record email sent
    const res1 = await app.fetch(
      new Request("https://ecdlp.live/api/submissions", {
        method: "POST",
        headers: { "content-type": "application/json", "cf-ipcountry": "US" },
        body: JSON.stringify({
          curve_id: "ecdlp-64",
          round: anchor.round,
          handle: "record_setter",
          signature_hex: kps["ecdlp-64"].sign(anchor.round, "record_setter"),
          compute_ms: 22,
          client_meta: "<script>alert(1)</script>",
        }),
      }),
      { DB: d1, NOTIFY_EMAIL: mockEmail, NOTIFY_EMAIL_TO: "alerts-test@example.com" }
    );
    expect(res1.status).toBe(201);
    await new Promise((r) => setTimeout(r, 20));
    expect(sent).toHaveLength(1);
    expect(sent[0].to).toBe("alerts-test@example.com");
    expect(sent[0].subject).toContain("ECDLP-64");
    expect(sent[0].subject).toContain("NEW RECORD");
    expect(sent[0].subject).toContain("record_setter");
    expect(sent[0].text).toContain("Compute (self):");
    expect(sent[0].html).toContain("Compute (self-reported)");
    expect(sent[0].html).not.toContain("<script>");
    expect(sent[0].text).not.toContain("<script>");
    // Defense-in-depth: buildSolutionEmail still HTML-escapes any raw tags if present in legacy rows
    const rawEmail = buildSolutionEmail({
      submissionId: 1,
      curveId: "ecdlp-64",
      round: anchor.round,
      utcDate: anchor.utcDate,
      handle: "record_setter",
      solveMs: 1200,
      computeMs: 22,
      clientMeta: "<script>alert(1)</script>",
      dailyRank: 1,
      isFirstBlood: true,
      isAllTimeRecord: true,
      isProductionBreach: false,
      country: "US",
      colo: "SJC",
    });
    expect(rawEmail.html).not.toContain("<script>");
    expect(rawEmail.html).toContain("&lt;script&gt;");

    // 2. Second non-browser solve (slower) => not record
    const res2 = await app.fetch(
      new Request("https://ecdlp.live/api/submissions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          curve_id: "ecdlp-64",
          round: anchor.round,
          handle: "second_solver",
          signature_hex: kps["ecdlp-64"].sign(anchor.round, "second_solver"),
        }),
      }),
      { DB: d1, NOTIFY_EMAIL: mockEmail, NOTIFY_EMAIL_TO: "alerts-test@example.com" }
    );
    expect(res2.status).toBe(201);
    await new Promise((r) => setTimeout(r, 20));
    expect(sent).toHaveLength(2);
    expect(sent[1].subject).toContain("ECDLP-64");
    expect(sent[1].subject).toContain("not record");
    expect(sent[1].subject).toContain("#2 today");

    // 3. Production breach subject builder check
    const breachMsg = buildSolutionEmail({
      submissionId: 99,
      curveId: "p256",
      round: anchor.round,
      utcDate,
      handle: "shor_bot",
      solveMs: 4200,
      computeMs: 4000,
      clientMeta: "quantum",
      dailyRank: 1,
      isFirstBlood: true,
      isAllTimeRecord: true,
      isProductionBreach: true,
      country: "CH",
      colo: "ZRH",
    });
    expect(breachMsg.subject).toContain("PRODUCTION BREACH");
    expect(breachMsg.subject).toContain("P-256");
    expect(breachMsg.subject).toContain("NEW RECORD");

    // 4. Failing email transport must never fail POST /api/submissions
    const failingEmail = {
      send: async () => {
        throw new Error("simulated SMTP failure");
      },
    } as unknown as SendEmail;
    const res3 = await app.fetch(
      new Request("https://ecdlp.live/api/submissions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          curve_id: "ecdlp-64",
          round: anchor.round,
          handle: "resilient_user",
          signature_hex: kps["ecdlp-64"].sign(anchor.round, "resilient_user"),
        }),
      }),
      { DB: d1, NOTIFY_EMAIL: failingEmail, NOTIFY_EMAIL_TO: "alerts-test@example.com" }
    );
    expect(res3.status).toBe(201);
  });

  it("exposes environment & curveCount on /api/health and guards POST /api/admin/cache/purge", async () => {
    const { d1 } = createSqliteTestD1();
    const app = createApp();

    const healthRes = await app.fetch(new Request("https://ecdlp.live/api/health"), {
      DB: d1,
      ENVIRONMENT: "production",
    });
    expect(healthRes.status).toBe(200);
    const health = (await healthRes.json()) as {
      ok: boolean;
      version: string;
      environment: string;
      curveCount: number;
    };
    expect(health.ok).toBe(true);
    const pkgJson = JSON.parse(
      fs.readFileSync(path.resolve(__dirname, "../../package.json"), "utf8")
    ) as { version: string };
    const cargoToml = fs.readFileSync(path.resolve(__dirname, "../../Cargo.toml"), "utf8");
    const cargoVer = cargoToml.match(/\[workspace\.package\][\s\S]*?^version\s*=\s*"([^"]+)"/m)?.[1];
    expect(cargoVer).toBe(pkgJson.version);
    expect(health.version).toBe(pkgJson.version);
    expect(health.environment).toBe("production");
    expect(health.curveCount).toBe(getActiveCurves(todayUtcDate()).length);

    const unauth = await app.fetch(
      new Request("https://ecdlp.live/api/admin/cache/purge", { method: "POST" }),
      { DB: d1, ADMIN_TOKEN: "secret-admin-tok" }
    );
    expect(unauth.status).toBe(401);

    const auth = await app.fetch(
      new Request("https://ecdlp.live/api/admin/cache/purge", {
        method: "POST",
        headers: { authorization: "Bearer secret-admin-tok" },
      }),
      { DB: d1, ADMIN_TOKEN: "secret-admin-tok" }
    );
    expect(auth.status).toBe(200);
    const body = (await auth.json()) as { ok: boolean };
    expect(body.ok).toBe(true);
  });

  it("upgrades a seeded 0008 database cleanly through 0009 with zero row loss and supports ecdlp-80 & ecdlp-96", async () => {
    const { d1, rawDb, applyMigrations } = createSqliteTestD1({ applyAllMigrations: false });
    const pre = applyMigrations("0008");
    expect(pre).toHaveLength(8);

    const anchor = seedBeacon(rawDb, "2026-12-06");

    // Seed pre-0009 production data across core + rollup tables
    const seedRes = await recordVerifiedSubmission(d1, {
      curveId: "ecdlp-64",
      round: anchor.round,
      utcDate: "2026-12-06",
      handle: "veteran_64",
      signatureHex: "aa112233445566778899aabbccddeeff",
      publicKeyHex: "026175189a0e2e7f81",
      verifiedAtMs: anchor.beaconTimeSec * 1000 + 8000,
      solveMs: 8000,
      computeMs: 500,
      clientMeta: "ecdlp-solver/3.0.9",
      verifiedBy: "ts-ecdsa",
      telemetry: {
        ip: "198.51.100.77",
        country: "US",
        region: "CA",
        city: "SF",
        asn: 13335,
        asOrg: "Cloudflare",
        colo: "SJC",
        tls: "TLSv1.3",
        userAgent: "ecdlp-solver/3.0.9",
        origin: "https://ecdlp.live",
        rayId: "ray-pre-0009",
      },
    });
    expect(seedRes.status).toBe("created");

    // Pre-0009 trigger MUST reject ecdlp-80 before migration runs
    expect(() =>
      rawDb
        .prepare(
          `INSERT INTO submissions (curve_id, round, utc_date, handle, signature_hex, public_key_hex, verified_at_ms, solve_ms)
           VALUES ('ecdlp-80', ?, '2026-12-06', 'too_early', '0102030405060708090a0102030405060708090a', '02e68f86163ce53be70ee5', 1796515201000, 1000)`
        )
        .run(anchor.round)
    ).toThrow(/Invalid curve_id/);

    // Apply 0009 in-place
    const applied0009 = applyMigrations("0009");
    expect(applied0009).toEqual(["0009_add_ecdlp_80_96.sql"]);

    // Verify 0 FK errors, intact integrity, and 100% row survival
    expect(rawDb.prepare("PRAGMA foreign_key_check;").all()).toEqual([]);
    expect(rawDb.prepare("PRAGMA integrity_check;").get()?.integrity_check).toBe("ok");
    expect(rawDb.prepare("SELECT COUNT(*) AS c FROM submissions").get()?.c).toBe(1);
    expect(rawDb.prepare("SELECT COUNT(*) AS c FROM submission_forensics").get()?.c).toBe(1);
    expect(rawDb.prepare("SELECT COUNT(*) AS c FROM daily_winners").get()?.c).toBe(1);
    expect(rawDb.prepare("SELECT COUNT(*) AS c FROM curve_records").get()?.c).toBe(1);
    expect(rawDb.prepare("SELECT COUNT(*) AS c FROM solver_stats").get()?.c).toBe(1);

    // Post-0009: record ecdlp-80 and ecdlp-96 solves under the same handle -> bitmask gains 1024 + 2048
    const r80 = await recordVerifiedSubmission(d1, {
      curveId: "ecdlp-80",
      round: anchor.round,
      utcDate: "2026-12-06",
      handle: "veteran_64",
      signatureHex: "1122334455667788990011223344556677889900",
      publicKeyHex: "02e68f86163ce53be70ee5",
      verifiedAtMs: anchor.beaconTimeSec * 1000 + 25_000,
      solveMs: 25_000,
      computeMs: 12_000,
      clientMeta: "ecdlp-solver/3.1",
      verifiedBy: "ts-ecdsa",
      telemetry: {
        ip: null, country: null, region: null, city: null, asn: null,
        asOrg: null, colo: null, tls: null, userAgent: null, origin: null, rayId: null,
      },
    });
    expect(r80.status).toBe("created");

    const r96 = await recordVerifiedSubmission(d1, {
      curveId: "ecdlp-96",
      round: anchor.round,
      utcDate: "2026-12-06",
      handle: "veteran_64",
      signatureHex: "223344556677889900112233445566778899001122334455",
      publicKeyHex: "03e7c721a92ff58061e4561b4f",
      verifiedAtMs: anchor.beaconTimeSec * 1000 + 60_000,
      solveMs: 60_000,
      computeMs: 40_000,
      clientMeta: "ecdlp-solver/3.1",
      verifiedBy: "ts-ecdsa",
      telemetry: {
        ip: null, country: null, region: null, city: null, asn: null,
        asOrg: null, colo: null, tls: null, userAgent: null, origin: null, rayId: null,
      },
    });
    expect(r96.status).toBe("created");

    const stat = rawDb
      .prepare("SELECT curves_broken_mask, curves_broken_count, daily_wins, total_solves FROM solver_stats WHERE handle = 'veteran_64'")
      .get();
    // bit 2 (4 for ecdlp-64) + bit 10 (1024 for ecdlp-80) + bit 11 (2048 for ecdlp-96) = 3076
    expect(stat).toEqual({
      curves_broken_mask: 4 | 1024 | 2048,
      curves_broken_count: 3,
      daily_wins: 3,
      total_solves: 3,
    });

    // Verify isolated leaderboard bucket includes ecdlp-96, ecdlp-80, and ecdlp-64 ordered hardest-first
    const app = createApp();
    const lbRes = await app.fetch(
      new Request("https://ecdlp.live/api/leaderboard?scope=daily&curve=all&date=2026-12-06"),
      { DB: d1 }
    );
    expect(lbRes.status).toBe(200);
    const lb = (await lbRes.json()) as { entries: Array<{ curveId: string; handle: string }> };
    expect(lb.entries.map((e) => e.curveId)).toEqual(["ecdlp-96", "ecdlp-80", "ecdlp-64"]);

    // Verify recreated indexes are used after 0009 rebuild
    const dwPlan = rawDb
      .prepare("EXPLAIN QUERY PLAN SELECT utc_date FROM daily_winners WHERE curve_id = 'ecdlp-80' ORDER BY round DESC LIMIT 30")
      .all()
      .map((r) => String(r.detail))
      .join(" | ");
    expect(dwPlan).not.toMatch(/USE TEMP B-TREE FOR ORDER BY/);
    const ssPlan = rawDb
      .prepare("EXPLAIN QUERY PLAN SELECT handle FROM solver_stats ORDER BY daily_wins DESC, curves_broken_count DESC, total_solves DESC, fastest_solve_ms ASC LIMIT 50")
      .all()
      .map((r) => String(r.detail))
      .join(" | ");
    expect(ssPlan).not.toMatch(/USE TEMP B-TREE FOR ORDER BY/);
  });

  it("enforces staging SEO isolation, /pairings OG metadata, and NOTIFY_EMAIL_ENABLED gating", async () => {
    const { d1, rawDb } = createSqliteTestD1({ applyAllMigrations: true });
    const anchor = seedBeacon(rawDb, "2026-12-06");
    const kp = makeTestSmallCurveKeypair("ecdlp-64", 0x777777777n, anchor.round);
    const app = createApp({
      derivePublicKeyFn: (cid, round, rand) =>
        cid === "ecdlp-64" && round === anchor.round ? kp.pk : derivePublicKey(cid, round, rand),
    });

    const mockAssets = {
      fetch: async () =>
        new Response("<!doctype html><html><head><title>ecdlp.live</title></head><body></body></html>", {
          status: 200,
          headers: { "content-type": "text/html; charset=utf-8" },
        }),
    } as unknown as Fetcher;

    const stagingEnv = {
      DB: d1,
      ASSETS: mockAssets,
      ENVIRONMENT: "staging",
      PUBLIC_ORIGIN: "https://staging.ecdlp.live",
      NOTIFY_EMAIL_ENABLED: "false",
    };

    // 1. /robots.txt disallows everything on staging
    const robots = await app.fetch(new Request("https://staging.ecdlp.live/robots.txt"), stagingEnv);
    expect(robots.status).toBe(200);
    expect(robots.headers.get("x-robots-tag")).toBe("noindex, nofollow");
    expect(await robots.text()).toContain("Disallow: /");

    // 2. /sitemap.xml returns 404 on staging
    const sitemap = await app.fetch(new Request("https://staging.ecdlp.live/sitemap.xml"), stagingEnv);
    expect(sitemap.status).toBe(404);
    expect(sitemap.headers.get("x-robots-tag")).toBe("noindex, nofollow");

    // 3. HTML route /pairings on staging sets X-Robots-Tag header and resolves staging meta tags
    const pairingsHtmlRes = await app.fetch(
      new Request("https://staging.ecdlp.live/pairings"),
      stagingEnv
    );
    expect(pairingsHtmlRes.status).toBe(200);
    expect(pairingsHtmlRes.headers.get("x-robots-tag")).toBe("noindex, nofollow");

    const stagingPairingsMeta = await resolveRouteMetaTags(
      new URL("https://staging.ecdlp.live/pairings"),
      d1,
      { publicOrigin: "https://staging.ecdlp.live", isStaging: true }
    );
    expect(stagingPairingsMeta?.envMeta).toBe("staging");
    expect(stagingPairingsMeta?.robots).toBe("noindex, nofollow");
    expect(stagingPairingsMeta?.title).toMatch(/^\[STAGING\] Pairing-Friendly Curves/);
    expect(stagingPairingsMeta?.canonicalUrl).toBe("https://staging.ecdlp.live/pairings");

    // 4. Production /pairings OG metadata check
    const prodPairingsMeta = await resolveRouteMetaTags(
      new URL("https://ecdlp.live/pairings"),
      d1,
      { publicOrigin: "https://ecdlp.live", isStaging: false }
    );
    expect(prodPairingsMeta?.canonicalUrl).toBe("https://ecdlp.live/pairings");
    expect(prodPairingsMeta?.title).toContain("Pairing-Friendly");
    expect(prodPairingsMeta?.envMeta).toBeUndefined();

    // 5. NOTIFY_EMAIL_ENABLED="false" suppresses outbound emails completely on staging
    const sent: Array<{ subject: string; text?: string }> = [];
    const mockEmail = {
      send: async (msg: { subject: string; text?: string }) => {
        sent.push(msg);
        return { messageId: "m-1" };
      },
    } as unknown as SendEmail;

    const subMuted = await app.fetch(
      new Request("https://staging.ecdlp.live/api/submissions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          curve_id: "ecdlp-64",
          round: anchor.round,
          handle: "staging_muted",
          signature_hex: kp.sign(anchor.round, "staging_muted"),
        }),
      }),
      { ...stagingEnv, NOTIFY_EMAIL: mockEmail, NOTIFY_EMAIL_TO: "alerts-test@example.com" }
    );
    expect(subMuted.status).toBe(201);
    await new Promise((r) => setTimeout(r, 20));
    expect(sent).toHaveLength(0);

    // 6. When explicitly toggled on ("true") in staging, email carries [STAGING] prefix & staging origin URL
    const subEnabled = await app.fetch(
      new Request("https://staging.ecdlp.live/api/submissions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          curve_id: "ecdlp-64",
          round: anchor.round,
          handle: "staging_loud",
          signature_hex: kp.sign(anchor.round, "staging_loud"),
        }),
      }),
      {
        ...stagingEnv,
        NOTIFY_EMAIL_ENABLED: "true",
        NOTIFY_EMAIL: mockEmail,
        NOTIFY_EMAIL_TO: "alerts-test@example.com",
      }
    );
    expect(subEnabled.status).toBe(201);
    await new Promise((r) => setTimeout(r, 20));
    expect(sent).toHaveLength(1);
    expect(sent[0].subject).toMatch(/^\[STAGING\] /);
    expect(sent[0].text).toContain("https://staging.ecdlp.live/proof/");
  });

  it("upgrades a seeded 0009 database cleanly through 0010, supports pairing curves, relaxes canary_breaches CHECK, and filters /api/leaderboard by track", async () => {
    const { d1, rawDb, applyMigrations } = createSqliteTestD1({ applyAllMigrations: false });
    const pre = applyMigrations("0009");
    expect(pre).toHaveLength(9);

    const anchor = seedBeacon(rawDb, "2026-12-06");
    // Seed a pre-0010 prime curve submission + a pre-0010 canary breach
    const seed64 = await recordVerifiedSubmission(d1, {
      curveId: "ecdlp-64",
      round: anchor.round,
      utcDate: "2026-12-06",
      handle: "dual_tracker",
      signatureHex: "aa112233445566778899aabbccddeeff",
      publicKeyHex: "026175189a0e2e7f81",
      verifiedAtMs: anchor.beaconTimeSec * 1000 + 4000,
      solveMs: 4000,
      computeMs: 300,
      clientMeta: "ecdlp-solver",
      verifiedBy: "ts-ecdsa",
      telemetry: {
        ip: null, country: null, region: null, city: null, asn: null,
        asOrg: null, colo: null, tls: null, userAgent: null, origin: null, rayId: null,
      },
    });
    expect(seed64.status).toBe("created");

    // Pre-0010 trigger rejects ss-36
    expect(() =>
      rawDb
        .prepare(
          `INSERT INTO submissions (curve_id, round, utc_date, handle, signature_hex, public_key_hex, verified_at_ms, solve_ms)
           VALUES ('ss-36', ?, '2026-12-06', 'early_ss', '0102030405060708090a', '031e97988e31', 1796515201000, 1000)`
        )
        .run(anchor.round)
    ).toThrow(/Invalid curve_id/);

    // Apply 0010 in-place
    const applied0010 = applyMigrations("0010");
    expect(applied0010).toEqual(["0010_add_pairing_curves.sql"]);

    expect(rawDb.prepare("PRAGMA foreign_key_check;").all()).toEqual([]);
    expect(rawDb.prepare("PRAGMA integrity_check;").get()?.integrity_check).toBe("ok");
    expect(rawDb.prepare("SELECT COUNT(*) AS c FROM submissions").get()?.c).toBe(1);

    // Post-0010: record ss-36, ss-128, and bls12-381 (triggers canary_breaches insert on bls12-381!)
    const rSs36 = await recordVerifiedSubmission(d1, {
      curveId: "ss-36",
      round: anchor.round,
      utcDate: "2026-12-06",
      handle: "dual_tracker",
      signatureHex: "11223344556677889900",
      publicKeyHex: "031e97988e31",
      verifiedAtMs: anchor.beaconTimeSec * 1000 + 2000,
      solveMs: 2000,
      computeMs: 50,
      clientMeta: "browser-wasm-mov",
      verifiedBy: "ts-ecdsa",
      telemetry: {
        ip: null, country: null, region: null, city: null, asn: null,
        asOrg: null, colo: null, tls: null, userAgent: null, origin: null, rayId: null,
      },
    });
    expect(rSs36.status).toBe("created");

    const rSs128 = await recordVerifiedSubmission(d1, {
      curveId: "ss-128",
      round: anchor.round,
      utcDate: "2026-12-06",
      handle: "dual_tracker",
      signatureHex: "11".repeat(32),
      publicKeyHex: "025609d992800186b54fdad23703477ec3",
      verifiedAtMs: anchor.beaconTimeSec * 1000 + 9000,
      solveMs: 9000,
      computeMs: 5000,
      clientMeta: "cado-nfs",
      verifiedBy: "ts-ecdsa",
      telemetry: {
        ip: null, country: null, region: null, city: null, asn: null,
        asOrg: null, colo: null, tls: null, userAgent: null, origin: null, rayId: null,
      },
    });
    expect(rSs128.status).toBe("created");

    const rBls = await recordVerifiedSubmission(d1, {
      curveId: "bls12-381",
      round: anchor.round,
      utcDate: "2026-12-06",
      handle: "quantum_canary",
      signatureHex: "22".repeat(64),
      publicKeyHex:
        "0216b7cee86a6c3c2fdbbbcbd9cd3fa4951731495daee9fbd14286ccff57e50a190fb2606aeaeccda2085bc5652c2e88b6",
      verifiedAtMs: anchor.beaconTimeSec * 1000 + 15000,
      solveMs: 15000,
      computeMs: null,
      clientMeta: "test-canary",
      verifiedBy: "ts-ecdsa",
      telemetry: {
        ip: null, country: null, region: null, city: null, asn: null,
        asOrg: null, colo: null, tls: null, userAgent: null, origin: null, rayId: null,
      },
    });
    expect(rBls.status).toBe("created");

    // Verify canary_breaches recorded bls12-381 cleanly
    const breachRow = rawDb
      .prepare("SELECT curve_id, handle FROM canary_breaches WHERE curve_id = 'bls12-381'")
      .get();
    expect(breachRow).toEqual({ curve_id: "bls12-381", handle: "quantum_canary" });

    // Verify solver_stats bitmask for dual_tracker: ecdlp-64 (4) | ss-36 (4096) | ss-128 (16384)
    const statBeforeDel = rawDb
      .prepare("SELECT curves_broken_mask, curves_broken_count FROM solver_stats WHERE handle = 'dual_tracker'")
      .get();
    expect(statBeforeDel).toEqual({
      curves_broken_mask: 4 | 4096 | 16384,
      curves_broken_count: 3,
    });

    // Verify track-scoped /api/leaderboard returns isolated Prime vs Pairing proofs
    const app = createApp();
    const lbPairingRes = await app.fetch(
      new Request("https://ecdlp.live/api/leaderboard?scope=daily&curve=all&track=pairing&date=2026-12-06"),
      { DB: d1 }
    );
    expect(lbPairingRes.status).toBe(200);
    const lbPairing = (await lbPairingRes.json()) as { entries: Array<{ curveId: string }> };
    expect(lbPairing.entries.map((e) => e.curveId)).toEqual(["bls12-381", "ss-128", "ss-36"]);

    const lbPrimeRes = await app.fetch(
      new Request("https://ecdlp.live/api/leaderboard?scope=daily&curve=all&track=prime&date=2026-12-06"),
      { DB: d1 }
    );
    expect(lbPrimeRes.status).toBe(200);
    const lbPrime = (await lbPrimeRes.json()) as { entries: Array<{ curveId: string }> };
    expect(lbPrime.entries.map((e) => e.curveId)).toEqual(["ecdlp-64"]);

    // Verify deleteSubmissionAtomically recomputes dynamic pairing bitmasks accurately
    if (rSs128.status === "created") {
      await deleteSubmissionAtomically(d1, rSs128.id, "test_admin");
    }
    const statAfterDel = rawDb
      .prepare("SELECT curves_broken_mask, curves_broken_count FROM solver_stats WHERE handle = 'dual_tracker'")
      .get();
    expect(statAfterDel).toEqual({
      curves_broken_mask: 4 | 4096,
      curves_broken_count: 2,
    });
  });

  it("returns 400 for malformed dates, 425 Too Early + Retry-After for future dates, and valid Atom XML on /feed.xml aliases", async () => {
    const { d1, rawDb } = createSqliteTestD1();
    const anchor = seedBeacon(rawDb, "2026-12-05");
    const app = createApp();

    // Malformed placeholder date must return 400, never 500
    const badDateRes = await app.fetch(
      new Request("https://ecdlp.live/api/overview?date=YYYY-MM-DD"),
      { DB: d1 }
    );
    expect(badDateRes.status).toBe(400);

    // Future dates must return 425 Too Early + Retry-After instead of 500
    const futureCurveRes = await app.fetch(
      new Request("https://ecdlp.live/api/curve/ecdlp-96?date=2099-01-01"),
      { DB: d1 }
    );
    expect(futureCurveRes.status).toBe(425);
    expect(Number(futureCurveRes.headers.get("retry-after"))).toBeGreaterThan(0);
    const futureBody = (await futureCurveRes.json()) as {
      retryAfterSec: number;
      utcDate: string;
    };
    expect(futureBody.utcDate).toBe("2099-01-01");
    expect(futureBody.retryAfterSec).toBeGreaterThan(0);

    const futureBeaconRes = await app.fetch(
      new Request("https://ecdlp.live/api/beacon/daily?date=2099-01-01"),
      { DB: d1 }
    );
    expect(futureBeaconRes.status).toBe(425);

    // Seed a non-trivial break with XML-sensitive client_meta + a non-winner ecdlp-36 solve
    await recordVerifiedSubmission(d1, {
      curveId: "ecdlp-36",
      round: anchor.round,
      utcDate: "2026-12-05",
      handle: "first_36",
      signatureHex: "aa".repeat(12),
      publicKeyHex: "020102030405",
      verifiedAtMs: anchor.beaconTimeSec * 1000 + 2000,
      solveMs: 2000,
      computeMs: 12,
      clientMeta: "browser-wasm-rho",
      verifiedBy: "ts-ecdsa",
      telemetry: {
        ip: null, country: null, region: null, city: null, asn: null,
        asOrg: null, colo: null, tls: null, userAgent: null, origin: null, rayId: null,
      },
    });
    await recordVerifiedSubmission(d1, {
      curveId: "ecdlp-36",
      round: anchor.round,
      utcDate: "2026-12-05",
      handle: "second_36",
      signatureHex: "bb".repeat(12),
      publicKeyHex: "020102030405",
      verifiedAtMs: anchor.beaconTimeSec * 1000 + 9000,
      solveMs: 9000,
      computeMs: 50,
      clientMeta: "browser-wasm-rho",
      verifiedBy: "ts-ecdsa",
      telemetry: {
        ip: null, country: null, region: null, city: null, asn: null,
        asOrg: null, colo: null, tls: null, userAgent: null, origin: null, rayId: null,
      },
    });
    await recordVerifiedSubmission(d1, {
      curveId: "ecdlp-80",
      round: anchor.round,
      utcDate: "2026-12-05",
      handle: "gpu_solver",
      signatureHex: "cc".repeat(20),
      publicKeyHex: "020102030405060708090a",
      verifiedAtMs: anchor.beaconTimeSec * 1000 + 120_000,
      solveMs: 120_000,
      computeMs: 45_000,
      clientMeta: "cuda <RTX 4080> & fast",
      verifiedBy: "ts-ecdsa",
      telemetry: {
        ip: null, country: null, region: null, city: null, asn: null,
        asOrg: null, colo: null, tls: null, userAgent: null, origin: null, rayId: null,
      },
    });

    for (const path of ["/feed.xml", "/rss.xml", "/atom.xml", "/feed"]) {
      const feedRes = await app.fetch(new Request(`https://ecdlp.live${path}`), { DB: d1 });
      expect(feedRes.status).toBe(200);
      expect(feedRes.headers.get("content-type")).toContain("application/atom+xml");
      const xml = await feedRes.text();
      expect(xml).toContain('<feed xmlns="http://www.w3.org/2005/Atom">');
      expect(xml).toContain("gpu_solver");
      expect(xml).toContain("first_36");
      expect(xml).not.toContain("second_36");
      expect(xml).toContain("cuda &lt;RTX 4080&gt; &amp; fast");
    }

    // Staging feed gets noindex + no-store
    const stagingFeed = await app.fetch(new Request("https://staging.ecdlp.live/feed.xml"), {
      DB: d1,
      ENVIRONMENT: "staging",
      PUBLIC_ORIGIN: "https://staging.ecdlp.live",
    });
    expect(stagingFeed.status).toBe(200);
    expect(stagingFeed.headers.get("x-robots-tag")).toContain("noindex");
    expect(stagingFeed.headers.get("cache-control")).toBe("no-store");
  });

  it("upgrades a seeded 0010 database cleanly through 0011 and supports eccp-109 submissions and bitmask 262144", async () => {
    const { d1, rawDb, applyMigrations } = createSqliteTestD1({ applyAllMigrations: false });
    const pre = applyMigrations("0010");
    expect(pre).toHaveLength(10);

    const anchor = seedBeacon(rawDb, "2026-12-06");
    const seed96 = await recordVerifiedSubmission(d1, {
      curveId: "ecdlp-96",
      round: anchor.round,
      utcDate: "2026-12-06",
      handle: "monico_fan",
      signatureHex: "aa".repeat(24),
      publicKeyHex: "03e7c721a92ff58061e4561b4f",
      verifiedAtMs: anchor.beaconTimeSec * 1000 + 5000,
      solveMs: 5000,
      computeMs: 1200,
      clientMeta: "gpu-rig",
      verifiedBy: "ts-ecdsa",
      telemetry: {
        ip: null, country: null, region: null, city: null, asn: null,
        asOrg: null, colo: null, tls: null, userAgent: null, origin: null, rayId: null,
      },
    });
    expect(seed96.status).toBe("created");

    // Pre-0011 trigger rejects eccp-109
    expect(() =>
      rawDb
        .prepare(
          `INSERT INTO submissions (curve_id, round, utc_date, handle, signature_hex, public_key_hex, verified_at_ms, solve_ms)
           VALUES ('eccp-109', ?, '2026-12-06', 'monico_fan', '187dbaa13a9f1518db199a67da28090d926509b68f8799113a838a2a', '0206397ee7304bb109d1ef3856fb91', 1796515209000, 9000)`
        )
        .run(anchor.round)
    ).toThrow(/Invalid curve_id/);

    // Apply 0011 in-place (trigger swap only, zero table rebuild)
    const applied0011 = applyMigrations("0011");
    expect(applied0011).toEqual(["0011_add_eccp109.sql"]);
    expect(rawDb.prepare("PRAGMA foreign_key_check;").all()).toEqual([]);
    expect(rawDb.prepare("PRAGMA integrity_check;").get()?.integrity_check).toBe("ok");
    expect(rawDb.prepare("SELECT COUNT(*) AS c FROM submissions").get()?.c).toBe(1);

    // Post-0011: record eccp-109 cleanly and verify bitmask 2048 | 262144
    const rec109 = await recordVerifiedSubmission(d1, {
      curveId: "eccp-109",
      round: anchor.round,
      utcDate: "2026-12-06",
      handle: "monico_fan",
      signatureHex: "187dbaa13a9f1518db199a67da28090d926509b68f8799113a838a2a",
      publicKeyHex: "0206397ee7304bb109d1ef3856fb91",
      verifiedAtMs: anchor.beaconTimeSec * 1000 + 9000,
      solveMs: 9000,
      computeMs: 4200,
      clientMeta: "certicom-109-gpu",
      verifiedBy: "ts-ecdsa",
      telemetry: {
        ip: null, country: null, region: null, city: null, asn: null,
        asOrg: null, colo: null, tls: null, userAgent: null, origin: null, rayId: null,
      },
    });
    expect(rec109.status).toBe("created");
    const stats = rawDb
      .prepare("SELECT curves_broken_mask, curves_broken_count FROM solver_stats WHERE handle = 'monico_fan'")
      .get();
    expect(stats).toEqual({
      curves_broken_mask: 2048 | 262144,
      curves_broken_count: 2,
    });
  });

  it("upgrades a seeded 0011 database cleanly through 0012 and supports ss-192, ss-256, and mnt4-126 with append-only bitmasks", async () => {
    const { d1, rawDb, applyMigrations } = createSqliteTestD1({ applyAllMigrations: false });
    const pre = applyMigrations("0011");
    expect(pre).toHaveLength(11);

    const anchor = seedBeacon(rawDb, "2026-12-06");
    const seed128 = await recordVerifiedSubmission(d1, {
      curveId: "ss-128",
      round: anchor.round,
      utcDate: "2026-12-06",
      handle: "tower_nfs",
      signatureHex: "ab".repeat(32),
      publicKeyHex: "025609d992800186b54fdad23703477ec3",
      verifiedAtMs: anchor.beaconTimeSec * 1000 + 4000,
      solveMs: 4000,
      computeMs: 1000,
      clientMeta: "cado-nfs",
      verifiedBy: "ts-ecdsa",
      telemetry: {
        ip: null, country: null, region: null, city: null, asn: null,
        asOrg: null, colo: null, tls: null, userAgent: null, origin: null, rayId: null,
      },
    });
    expect(seed128.status).toBe("created");

    // Pre-0012 triggers reject all three new middle-ground pairing curves
    for (const cid of ["ss-192", "ss-256", "mnt4-126"]) {
      expect(() =>
        rawDb
          .prepare(
            `INSERT INTO submissions (curve_id, round, utc_date, handle, signature_hex, public_key_hex, verified_at_ms, solve_ms)
             VALUES (?, ?, '2026-12-06', 'tower_nfs', 'deadbeef', '0200', 1796515209000, 9000)`
          )
          .run(cid, anchor.round)
      ).toThrow(/Invalid curve_id/);
    }

    // Apply 0012 in-place (trigger swap only, zero table rebuild)
    const applied0012 = applyMigrations("0012");
    expect(applied0012).toEqual(["0012_add_pairing_middle_curves.sql"]);
    expect(rawDb.prepare("PRAGMA foreign_key_check;").all()).toEqual([]);
    expect(rawDb.prepare("PRAGMA integrity_check;").get()?.integrity_check).toBe("ok");
    expect(rawDb.prepare("SELECT COUNT(*) AS c FROM submissions").get()?.c).toBe(1);

    // Post-0012: record all three new curves and verify append-only bitmasks
    const newSubs: Array<{ curveId: "ss-192" | "ss-256" | "mnt4-126"; sig: string; pk: string; ms: number }> = [
      {
        curveId: "ss-192",
        sig: "1a5aa0513a2937521cb65f36aaf08ad63f4d4393287af3150f143c94d2c32fa115fcdfc69ce8155a8ec3ad1e5b02f22d",
        pk: "034f094fca8fdd1ffb6aef47fe8088123b694b319134d05a03",
        ms: 12000,
      },
      {
        curveId: "ss-256",
        sig: "0bb4ad5468f9d99343f1eb5f6509bc02a251f0118076034a955b37beecaad7ff0f42e823d5336447274d455eb206a6beee50d0686ed906504dc57c16823aeb4c",
        pk: "03aa236f1560b9f1bea96f33d103c27c11663928d3cc5be81936f62380a8a05b83",
        ms: 24000,
      },
      {
        curveId: "mnt4-126",
        sig: "0c0a68e89f8baca6fb84a188c6d953aa112dbc3afb2a4ca423169a66a426b9ea",
        pk: "021ebd4666ffc34cfdbdf7ceb564dd786a",
        ms: 36000,
      },
    ];
    for (const item of newSubs) {
      const rec = await recordVerifiedSubmission(d1, {
        curveId: item.curveId,
        round: anchor.round,
        utcDate: "2026-12-06",
        handle: "tower_nfs",
        signatureHex: item.sig,
        publicKeyHex: item.pk,
        verifiedAtMs: anchor.beaconTimeSec * 1000 + item.ms,
        solveMs: item.ms,
        computeMs: Math.floor(item.ms / 2),
        clientMeta: "extnfs-cluster",
        verifiedBy: "ts-ecdsa",
        telemetry: {
          ip: null, country: null, region: null, city: null, asn: null,
          asOrg: null, colo: null, tls: null, userAgent: null, origin: null, rayId: null,
        },
      });
      expect(rec.status, `${item.curveId} created`).toBe("created");
    }

    const stats = rawDb
      .prepare("SELECT curves_broken_mask, curves_broken_count FROM solver_stats WHERE handle = 'tower_nfs'")
      .get();
    expect(stats).toEqual({
      curves_broken_mask: 16384 | 524288 | 1048576 | 2097152,
      curves_broken_count: 4,
    });
  });

  it("upgrades a seeded 0014 database cleanly through 0015 and supports ss-320 and ss-384 with append-only bitmasks", async () => {
    const { d1, rawDb, applyMigrations } = createSqliteTestD1({ applyAllMigrations: false });
    const pre = applyMigrations("0014");
    expect(pre).toHaveLength(14);

    const anchor = seedBeacon(rawDb, "2026-12-06");
    const seed256 = await recordVerifiedSubmission(d1, {
      curveId: "ss-256",
      round: anchor.round,
      utcDate: "2026-12-06",
      handle: "tower_nfs_640",
      signatureHex: "cd".repeat(64),
      publicKeyHex: "03aa236f1560b9f1bea96f33d103c27c11663928d3cc5be81936f62380a8a05b83",
      verifiedAtMs: anchor.beaconTimeSec * 1000 + 4000,
      solveMs: 4000,
      computeMs: 1000,
      clientMeta: "cado-nfs",
      verifiedBy: "ts-ecdsa",
      telemetry: {
        ip: null, country: null, region: null, city: null, asn: null,
        asOrg: null, colo: null, tls: null, userAgent: null, origin: null, rayId: null,
      },
    });
    expect(seed256.status).toBe("created");

    // Pre-0015 triggers reject both new curves
    for (const cid of ["ss-320", "ss-384"]) {
      expect(() =>
        rawDb
          .prepare(
            `INSERT INTO submissions (curve_id, round, utc_date, handle, signature_hex, public_key_hex, verified_at_ms, solve_ms)
             VALUES (?, ?, '2026-12-06', 'tower_nfs_640', 'deadbeef', '0200', 1796515209000, 9000)`
          )
          .run(cid, anchor.round)
      ).toThrow(/Invalid curve_id/);
    }

    // Apply 0015 in-place (trigger swap only, zero table rebuild)
    const applied0015 = applyMigrations("0015");
    expect(applied0015).toEqual(["0015_add_ss320_ss384.sql"]);
    expect(rawDb.prepare("PRAGMA foreign_key_check;").all()).toEqual([]);
    expect(rawDb.prepare("PRAGMA integrity_check;").get()?.integrity_check).toBe("ok");
    expect(rawDb.prepare("SELECT COUNT(*) AS c FROM submissions").get()?.c).toBe(1);

    const newSubs: Array<{ curveId: "ss-320" | "ss-384"; sig: string; pk: string; ms: number }> = [
      {
        curveId: "ss-320",
        sig: "1e6a8cb43d2731f9d3592d71b359f5e7f3fab3f8d6621aa48497626e9fd6276dab794316028314ac08e83a07f1dd454af7a73f20eba568c458d5cffb8c91597f92ec1f2d062b71cbee9beda79bf58000",
        pk: "0203b9dd3c801746103febb32be4547ae69c8575635a3bf284209588ce958d863e82d8611fe7e35eae",
        ms: 18000,
      },
      {
        curveId: "ss-384",
        sig: "28e79db26a32edbe4e10697887d47f5f46d0c76b3d6dba1fdc2b10ec1d4824ff9a7fa9cba219b533ad3f477a679b805b04f0bbccb11acc2dab76e9e1e543190d0cded9a9003c35ae62191c0603a7480c68d308a3ee235875d2b164e4b063b63d",
        pk: "030ac35d4bccbeef6e4605a623f177a9cb33953fd62514a0f46e8837b5e0a8c9865831f7e335bc6ee24539ef2c4d4518fc",
        ms: 42000,
      },
    ];
    for (const item of newSubs) {
      const rec = await recordVerifiedSubmission(d1, {
        curveId: item.curveId,
        round: anchor.round,
        utcDate: "2026-12-06",
        handle: "tower_nfs_640",
        signatureHex: item.sig,
        publicKeyHex: item.pk,
        verifiedAtMs: anchor.beaconTimeSec * 1000 + item.ms,
        solveMs: item.ms,
        computeMs: Math.floor(item.ms / 2),
        clientMeta: "cado-nfs-fp2",
        verifiedBy: "ts-ecdsa",
        telemetry: {
          ip: null, country: null, region: null, city: null, asn: null,
          asOrg: null, colo: null, tls: null, userAgent: null, origin: null, rayId: null,
        },
      });
      expect(rec.status, `${item.curveId} created`).toBe("created");
    }

    const stats = rawDb
      .prepare("SELECT curves_broken_mask, curves_broken_count FROM solver_stats WHERE handle = 'tower_nfs_640'")
      .get();
    expect(stats).toEqual({
      curves_broken_mask: 1048576 | 4194304 | 8388608,
      curves_broken_count: 3,
    });
  });

  it("serves minimal per-handle history on GET /api/solver/:handle with case-insensitive fallback, curve filtering, pagination, and OG metadata", async () => {
    const { d1 } = createSqliteTestD1();
    const day1 = dailyAnchorForDate("2026-12-06");
    const day2 = dailyAnchorForDate("2026-12-07");

    for (const [anchor, rand] of [
      [day1, "11".repeat(32)],
      [day2, "22".repeat(32)],
    ] as const) {
      await d1
        .prepare(
          `INSERT INTO beacons (round, utc_date, beacon_time_sec, randomness_hex, signature_hex, verified_at_ms)
           VALUES (?, ?, ?, ?, ?, ?)`
        )
        .bind(anchor.round, anchor.utcDate, anchor.beaconTimeSec, rand, "aa".repeat(48), anchor.beaconTimeSec * 1000)
        .run();
    }

    const emptyTelemetry = {
      ip: null, country: null, region: null, city: null, asn: null,
      asOrg: null, colo: null, tls: null, userAgent: null, origin: null, rayId: null,
    };

    // Record 3 solves across 2 curves for MixedCase handle + 1 faster rival solve on ecdlp-36
    await recordVerifiedSubmission(d1, {
      curveId: "ecdlp-36",
      round: day1.round,
      utcDate: day1.utcDate,
      handle: "Hatted_Magi",
      signatureHex: "01".repeat(10),
      publicKeyHex: "02" + "10".repeat(5),
      verifiedAtMs: day1.beaconTimeSec * 1000 + 2000,
      solveMs: 2000,
      computeMs: 500,
      clientMeta: "browser-wasm-rho",
      verifiedBy: "ts-ecdsa",
      telemetry: emptyTelemetry,
    });
    await recordVerifiedSubmission(d1, {
      curveId: "ecdlp-36",
      round: day2.round,
      utcDate: day2.utcDate,
      handle: "Hatted_Magi",
      signatureHex: "02".repeat(10),
      publicKeyHex: "02" + "11".repeat(5),
      verifiedAtMs: day2.beaconTimeSec * 1000 + 1200,
      solveMs: 1200,
      computeMs: 300,
      clientMeta: "rust-cli",
      verifiedBy: "ts-ecdsa",
      telemetry: emptyTelemetry,
    });
    await recordVerifiedSubmission(d1, {
      curveId: "ecdlp-36",
      round: day2.round,
      utcDate: day2.utcDate,
      handle: "Speedy_Rival",
      signatureHex: "03".repeat(10),
      publicKeyHex: "02" + "11".repeat(5),
      verifiedAtMs: day2.beaconTimeSec * 1000 + 400,
      solveMs: 400,
      computeMs: null,
      clientMeta: "rust-cli",
      verifiedBy: "ts-ecdsa",
      telemetry: emptyTelemetry,
    });
    await recordVerifiedSubmission(d1, {
      curveId: "ss-256",
      round: day2.round,
      utcDate: day2.utcDate,
      handle: "Hatted_Magi",
      signatureHex: "04".repeat(64),
      publicKeyHex: "02" + "22".repeat(32),
      verifiedAtMs: day2.beaconTimeSec * 1000 + 428_872,
      solveMs: 428_872,
      computeMs: 400_000,
      clientMeta: "cado-nfs",
      verifiedBy: "ts-ecdsa",
      telemetry: emptyTelemetry,
    });

    const app = createApp();
    const env = { DB: d1, ENVIRONMENT: "production" };

    // Case-insensitive lookup resolves canonical MixedCase handle
    const res = await app.fetch(new Request("https://ecdlp.live/api/solver/hatted_magi"), env);
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-tag")).toContain("solver:hatted_magi");
    const body = (await res.json()) as {
      handle: string;
      totalSolves: number;
      curvesBrokenCount: number;
      firstSeenUtcDate: string;
      lastSeenUtcDate: string;
      curveBests: Array<{
        curveId: string;
        solveCount: number;
        fastestSolveMs: number;
        holdsAllTimeRecord: boolean;
      }>;
      entries: Array<{ curveId: string; utcDate: string; solveMs: number }>;
      hasMore: boolean;
    };

    expect(body.handle).toBe("Hatted_Magi");
    expect(body.totalSolves).toBe(3);
    expect(body.curvesBrokenCount).toBe(2);
    expect(body.firstSeenUtcDate).toBe("2026-12-06");
    expect(body.lastSeenUtcDate).toBe("2026-12-07");
    expect(body.hasMore).toBe(false);

    // Hardest curve first: SS-256 (record held) -> ECDLP-36 (rival holds record)
    expect(body.curveBests.map((b) => b.curveId)).toEqual(["ss-256", "ecdlp-36"]);
    expect(body.curveBests[0]).toMatchObject({
      curveId: "ss-256",
      solveCount: 1,
      fastestSolveMs: 428_872,
      holdsAllTimeRecord: true,
    });
    expect(body.curveBests[1]).toMatchObject({
      curveId: "ecdlp-36",
      solveCount: 2,
      fastestSolveMs: 1200,
      holdsAllTimeRecord: false,
    });

    // Chronological newest-first
    expect(body.entries.map((e) => `${e.curveId}:${e.solveMs}`)).toEqual([
      "ss-256:428872",
      "ecdlp-36:1200",
      "ecdlp-36:2000",
    ]);

    // Filter by curve + pagination
    const filtered = await app.fetch(
      new Request("https://ecdlp.live/api/solver/Hatted_Magi?curve=ecdlp-36&limit=1&offset=0"),
      env
    );
    expect(filtered.status).toBe(200);
    const filteredBody = (await filtered.json()) as { entries: Array<{ solveMs: number }>; hasMore: boolean };
    expect(filteredBody.entries.map((e) => e.solveMs)).toEqual([1200]);
    expect(filteredBody.hasMore).toBe(true);

    // 404 unknown handle & 400 invalid handle
    const missing = await app.fetch(new Request("https://ecdlp.live/api/solver/nobody_here"), env);
    expect(missing.status).toBe(404);
    const bad = await app.fetch(new Request("https://ecdlp.live/api/solver/bad!handle"), env);
    expect(bad.status).toBe(400);

    // OG metadata resolves canonical handle, verified count, and custom per-solver OG image URL
    const meta = await resolveRouteMetaTags(new URL("https://ecdlp.live/solver/hatted_magi"), d1);
    expect(meta?.title).toBe("Hatted_Magi | ecdlp.live");
    expect(meta?.canonicalUrl).toBe("https://ecdlp.live/solver/Hatted_Magi");
    expect(meta?.description).toContain("3 verified elliptic curve breaks across 2 curves");
    const solverPkg = JSON.parse(
      fs.readFileSync(path.resolve(__dirname, "../../package.json"), "utf8")
    ) as { version: string };
    expect(meta?.imageUrl).toBe(
      `https://ecdlp.live/api/solver/Hatted_Magi/og.png?v=${solverPkg.version}-3`
    );

    // Per-solver OG PNG endpoint returns 1200x630 PNG, ETag/304, Cache-Tag, and 404 for unknown handles
    const fontDir = path.resolve(process.cwd(), "web/public/og-fonts");
    const fontFiles = [
      "Archivo-400.ttf",
      "Archivo-600.ttf",
      "IBMPlexMono-500.ttf",
      "Newsreader-400-italic.ttf",
      "Newsreader-500.ttf",
    ];
    const ogApp = createApp({
      loadProofOgFontsFn: async () =>
        fontFiles.map((f) => new Uint8Array(fs.readFileSync(path.join(fontDir, f)))),
    });

    const ogRes = await ogApp.fetch(
      new Request("https://ecdlp.live/api/solver/hatted_magi/og.png"),
      env
    );
    expect(ogRes.status).toBe(200);
    expect(ogRes.headers.get("Content-Type")).toBe("image/png");
    expect(ogRes.headers.get("Cache-Tag")).toContain("solver:hatted_magi");
    const etag = ogRes.headers.get("ETag");
    expect(etag).toMatch(
      new RegExp(`^"solver-og-v1-${solverPkg.version.replace(/\./g, "\\.")}-hatted_magi-[0-9a-f]{8}"$`)
    );
    const pngBytes = new Uint8Array(await ogRes.arrayBuffer());
    expect(pngBytes[0]).toBe(0x89);
    expect(pngBytes[1]).toBe(0x50);
    expect(pngBytes.byteLength).toBeGreaterThan(20_000);

    const notModified = await ogApp.fetch(
      new Request("https://ecdlp.live/api/solver/hatted_magi/og.png", {
        headers: { "If-None-Match": etag! },
      }),
      env
    );
    expect(notModified.status).toBe(304);

    const ogMissing = await ogApp.fetch(
      new Request("https://ecdlp.live/api/solver/nobody_here/og.png"),
      env
    );
    expect(ogMissing.status).toBe(404);
  });

  it("strictly sanitizes client_meta, rejects non-hex injection payloads, and avoids reflecting untrusted input in errors", async () => {
    // 1. client_meta strips HTML/script tags, quotes, shell chars, newlines, and BiDi overrides
    expect(sanitizeClientMeta('<script>alert("xss")</script>')).toBe("scriptalert(xss)/script");
    expect(sanitizeClientMeta("solver\r\nBcc: evil@example.com\x00\u202Ertl")).toBe(
      "solver Bcc: evil@example.com rtl"
    );
    expect(sanitizeClientMeta("`rm -rf /` $(whoami) | cat && echo 'hi'")).toBe(
      "rm -rf / (whoami) cat echo hi"
    );
    expect(sanitizeClientMeta("   <>\"'$`\\|&{}[]=?   ")).toBeNull();
    // Preserves legitimate real-world solver strings intact
    expect(
      sanitizeClientMeta("ecdlp-solver-rust/3.2.0 (8 threads, 0.65s compute, 46.2M ops/s)")
    ).toBe("ecdlp-solver-rust/3.2.0 (8 threads, 0.65s compute, 46.2M ops/s)");
    expect(sanitizeClientMeta("mov-tate + cado-nfs-gfp2 (43.50s descent, SCHED_IDLE)")).toBe(
      "mov-tate + cado-nfs-gfp2 (43.50s descent, SCHED_IDLE)"
    );
    expect(sanitizeClientMeta("@absynt.bsky.social")).toBe("@absynt.bsky.social");
    expect(sanitizeClientMeta("native C++ Pollard rho; pinned RFC 6979 signing")).toBe(
      "native C++ Pollard rho; pinned RFC 6979 signing"
    );

    // 2. Strict hex input validation
    expect(isValidHexInput("deadbeef")).toBe(true);
    expect(isValidHexInput("0xDE AD:BE EF")).toBe(true);
    expect(isValidHexInput("<script>alert(1)</script>")).toBe(false);
    expect(isValidHexInput("'; DROP TABLE submissions; --")).toBe(false);
    expect(isValidHexInput("abc")).toBe(false); // odd nibble length

    // 3. API endpoints reject injection attempts with 400 and never reflect raw curve_id
    const { d1 } = createSqliteTestD1();
    const app = createApp();
    const env = { DB: d1, ENVIRONMENT: "production" };
    const anchor = dailyAnchorForDate("2026-12-06");

    const badCurve = await app.fetch(
      new Request("https://ecdlp.live/api/submissions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          curve_id: "<img src=x onerror=alert(1)>",
          round: anchor.round,
          handle: "alice",
          signature_hex: "00".repeat(10),
        }),
      }),
      env
    );
    expect(badCurve.status).toBe(400);
    const badCurveJson = (await badCurve.json()) as { error: string };
    expect(badCurveJson.error).not.toContain("<img");

    const badSig = await app.fetch(
      new Request("https://ecdlp.live/api/submissions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          curve_id: "ecdlp-36",
          round: anchor.round,
          handle: "alice",
          signature_hex: "<script>alert(1)</script>",
        }),
      }),
      env
    );
    expect(badSig.status).toBe(400);

    const badVerifySig = await app.fetch(
      new Request("https://ecdlp.live/api/verify", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          curve_id: "ecdlp-36",
          round: anchor.round,
          handle: "alice",
          signature_hex: "'; DROP TABLE submissions; --",
        }),
      }),
      env
    );
    expect(badVerifySig.status).toBe(400);

    const badHandle = await app.fetch(
      new Request("https://ecdlp.live/api/submissions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          curve_id: "ecdlp-36",
          round: anchor.round,
          handle: "; rm -rf /",
          signature_hex: "aa".repeat(10),
        }),
      }),
      env
    );
    expect(badHandle.status).toBe(400);
  });

  it("applies migration 0020 in-place with zero data loss and unlocks curve125, eccp-131, secp144k1, ed448, and p521", async () => {
    const { d1, rawDb, applyMigrations } = createSqliteTestD1({ applyAllMigrations: false });
    const pre = applyMigrations("0019");
    expect(pre).toHaveLength(19);

    const anchor = seedBeacon(rawDb, "2026-12-06");
    const seed112 = await recordVerifiedSubmission(d1, {
      curveId: "secp112r1",
      round: anchor.round,
      utcDate: "2026-12-06",
      handle: "ladder_v45",
      signatureHex: "ab".repeat(28),
      publicKeyHex: "02aea9108c4b18a0d8d3d2692cd66e",
      verifiedAtMs: anchor.beaconTimeSec * 1000 + 5000,
      solveMs: 5000,
      computeMs: 1200,
      clientMeta: "rust-cli",
      verifiedBy: "ts-ecdsa",
      telemetry: {
        ip: null, country: null, region: null, city: null, asn: null,
        asOrg: null, colo: null, tls: null, userAgent: null, origin: null, rayId: null,
      },
    });
    expect(seed112.status).toBe("created");

    // Pre-0020 trigger must reject all 5 new prime curves
    for (const cid of ["curve125", "eccp-131", "secp144k1", "ed448", "p521"]) {
      expect(() =>
        rawDb
          .prepare(
            `INSERT INTO submissions (curve_id, round, utc_date, handle, signature_hex, public_key_hex, verified_at_ms, solve_ms)
             VALUES (?, ?, '2026-12-06', 'ladder_v45', 'deadbeef', '0200', 1796515209000, 9000)`
          )
          .run(cid, anchor.round)
      ).toThrow(/Invalid curve_id/);
    }

    // Apply 0020 in-place (trigger swap only, zero table rebuild)
    const applied0020 = applyMigrations("0020");
    expect(applied0020).toEqual(["0020_add_five_prime_curves.sql"]);
    expect(rawDb.prepare("PRAGMA foreign_key_check;").all()).toEqual([]);
    expect(rawDb.prepare("PRAGMA integrity_check;").get()?.integrity_check).toBe("ok");
    expect(rawDb.prepare("SELECT COUNT(*) AS c FROM submissions").get()?.c).toBe(1);

    const newSubs: Array<{
      curveId: "curve125" | "eccp-131" | "secp144k1" | "ed448" | "p521";
      sig: string;
      pk: string;
      ms: number;
    }> = [
      {
        curveId: "curve125",
        sig: "0484792158f40bbfe80b366a4d21377f0085d5eec80343b708b59c568b57c3a8",
        pk: "031c788bbdf9b3a4a3a7d4f19fa1551ddb",
        ms: 11000,
      },
      {
        curveId: "eccp-131",
        sig: "042d5832f61fb86918f65bc1f8f1afc45d01afe8bdfe8f16ee05c8ca7b79cebfe5e1",
        pk: "02002a03e14c6b98f2f57d68f2a9f0c4fa11",
        ms: 12000,
      },
      {
        curveId: "secp144k1",
        sig: "149a736a943bb54ea5817b99fc69b2f2961b3196cdf5548f377564fce48a042754b5d61f",
        pk: "02bbeed949b4189f87789aa5ac2357386abb84",
        ms: 13000,
      },
      {
        curveId: "ed448",
        sig: "71490399c36aea8fd30ca21383a97106ac868716ad80d5af32550704c016cd350043167ed9f000bafa671767167b8f4804a2e4b41f491c130025cf8c4eaab134ac0c3fa9200e2693a8e594580e35357772a43871a8315926d622a0927dfcfe2ace3f87f3f82c432db23a5ec9646587db3f00",
        pk: "b557c0fe88a3b5f8c78bc7885fd4cb231be7a730c2635331969e72b0d35c531542a3096b890bc0f05deb682a77370d3127bfae3c4fa6f65080",
        ms: 14000,
      },
      {
        curveId: "p521",
        sig: "010c75333080273298a9540fa6bd6d52d0586506c057f689b8bf84bf5e4eea92cee50c7917331a929b4f6fe058116668d87f2bc7ca53e6e2c89eb117c27eb3ef212000d86c3e6440cc1bd67305853707255dae41f572acf1b7f2741d084fbf3ce770a676d794c10d6ce5b1295b8095b89d8424fa192d9003db12d40401bfe36f4ecc286e",
        pk: "0301fdba706d95b56da8b0c6bcb255cd491860bfccdbb2f4db2e8922f35a962d33b18e5a342f248f5c336f7c30f06abe9a2056ce6b12061281aa80d7ef6512205c4293",
        ms: 15000,
      },
    ];

    for (const item of newSubs) {
      const rec = await recordVerifiedSubmission(d1, {
        curveId: item.curveId,
        round: anchor.round,
        utcDate: "2026-12-06",
        handle: "ladder_v45",
        signatureHex: item.sig,
        publicKeyHex: item.pk,
        verifiedAtMs: anchor.beaconTimeSec * 1000 + item.ms,
        solveMs: item.ms,
        computeMs: Math.floor(item.ms / 2),
        clientMeta: "rust-cli",
        verifiedBy: item.curveId === "ed448" ? "ts-ed448" : "ts-ecdsa",
        telemetry: {
          ip: null, country: null, region: null, city: null, asn: null,
          asOrg: null, colo: null, tls: null, userAgent: null, origin: null, rayId: null,
        },
      });
      expect(rec.status, `${item.curveId} created`).toBe("created");
    }

    const stats = rawDb
      .prepare("SELECT curves_broken_mask, curves_broken_count FROM solver_stats WHERE handle = 'ladder_v45'")
      .get();
    // secp112r1 (bit 3 = 8) + curve125 (bit 24) + eccp-131 (bit 25) + secp144k1 (bit 26) + ed448 (bit 27) + p521 (bit 28)
    expect(stats).toEqual({
      curves_broken_mask: 8 | 16777216 | 33554432 | 67108864 | 134217728 | 268435456,
      curves_broken_count: 6,
    });
  });

  it("applies migration 0021 in-place with zero data loss, unlocks brainpoolp256r1/cp3-240/mnt6-159, and decodes bit 31 safely", async () => {
    const { d1, rawDb, applyMigrations } = createSqliteTestD1({ applyAllMigrations: false });
    const pre = applyMigrations("0020");
    expect(pre).toHaveLength(20);

    const anchor = seedBeacon(rawDb, "2026-12-06");
    const seedMnt4 = await recordVerifiedSubmission(d1, {
      curveId: "mnt4-126",
      round: anchor.round,
      utcDate: "2026-12-06",
      handle: "ladder_v46",
      signatureHex: "cd".repeat(32),
      publicKeyHex: "021ebd4666ffc34cfdbdf7ceb564dd786a",
      verifiedAtMs: anchor.beaconTimeSec * 1000 + 5000,
      solveMs: 5000,
      computeMs: 1200,
      clientMeta: "rust-cli",
      verifiedBy: "ts-ecdsa",
      telemetry: {
        ip: null, country: null, region: null, city: null, asn: null,
        asOrg: null, colo: null, tls: null, userAgent: null, origin: null, rayId: null,
      },
    });
    expect(seedMnt4.status).toBe("created");

    // Pre-0021 trigger must reject all 3 new curves
    for (const cid of ["brainpoolp256r1", "cp3-240", "mnt6-159"]) {
      expect(() =>
        rawDb
          .prepare(
            `INSERT INTO submissions (curve_id, round, utc_date, handle, signature_hex, public_key_hex, verified_at_ms, solve_ms)
             VALUES (?, ?, '2026-12-06', 'ladder_v46', 'deadbeef', '0200', 1796515209000, 9000)`
          )
          .run(cid, anchor.round)
      ).toThrow(/Invalid curve_id/);
    }

    // Apply 0021 in-place (trigger swap only, zero table rebuild)
    const applied0021 = applyMigrations("0021");
    expect(applied0021).toEqual(["0021_add_cp3_mnt6_brainpool.sql"]);
    expect(rawDb.prepare("PRAGMA foreign_key_check;").all()).toEqual([]);
    expect(rawDb.prepare("PRAGMA integrity_check;").get()?.integrity_check).toBe("ok");
    expect(rawDb.prepare("SELECT COUNT(*) AS c FROM submissions").get()?.c).toBe(1);

    const newSubs: Array<{
      curveId: "brainpoolp256r1" | "cp3-240" | "mnt6-159";
      sig: string;
      pk: string;
      ms: number;
    }> = [
      {
        curveId: "brainpoolp256r1",
        sig: "5c34e558776058b5f9bdb5ca576fb16f8c264a9a61ff503b207021ea463bb22e3c0332e4063dec2b379f33fe95388d46450e5815bd6fb8357c67a0978ccb1e13",
        pk: "028e97e0b34d5a3753dd366614a9c18bed892d854f182411d7b2f70d1f662bd7ea",
        ms: 11000,
      },
      {
        curveId: "cp3-240",
        sig: "124e9a5dca4fd66e07dcf87434fcb60f5963e660744ee3ad9db3aeac3bb2",
        pk: "0312ff30aaeb5b0a78faceff5b4da4b819465f94bdd39331dc005e126c6b55",
        ms: 12000,
      },
      {
        curveId: "mnt6-159",
        sig: "19a0c7087d778945588f1235e5147c65e73fd7150fc1f6820ecb5d3fafffa593b1a80740cb83dade",
        pk: "035d473a36af92a5fe4abadcad7a83ddbe827d574a",
        ms: 13000,
      },
    ];

    for (const item of newSubs) {
      const rec = await recordVerifiedSubmission(d1, {
        curveId: item.curveId,
        round: anchor.round,
        utcDate: "2026-12-06",
        handle: "ladder_v46",
        signatureHex: item.sig,
        publicKeyHex: item.pk,
        verifiedAtMs: anchor.beaconTimeSec * 1000 + item.ms,
        solveMs: item.ms,
        computeMs: Math.floor(item.ms / 2),
        clientMeta: "rust-cli",
        verifiedBy: "ts-ecdsa",
        telemetry: {
          ip: null, country: null, region: null, city: null, asn: null,
          asOrg: null, colo: null, tls: null, userAgent: null, origin: null, rayId: null,
        },
      });
      expect(rec.status, `${item.curveId} created`).toBe("created");
    }

    const stats = rawDb
      .prepare("SELECT curves_broken_mask, curves_broken_count FROM solver_stats WHERE handle = 'ladder_v46'")
      .get() as { curves_broken_mask: number; curves_broken_count: number };
    const expectedMask =
      CURVE_BITMASK["mnt4-126"] +
      CURVE_BITMASK.brainpoolp256r1 +
      CURVE_BITMASK["cp3-240"] +
      CURVE_BITMASK["mnt6-159"];
    expect(stats).toEqual({
      curves_broken_mask: expectedMask,
      curves_broken_count: 4,
    });
    expect(decodeCurveBitmask(stats.curves_broken_mask)).toEqual([
      "brainpoolp256r1",
      "mnt4-126",
      "cp3-240",
      "mnt6-159",
    ]);

    // Verify all 34 curves decode cleanly from a full 34-bit mask (including bit 32 = 2^32 for fourq and bit 33 = 2^33 for bn-96)
    const allMask = Object.values(CURVE_BITMASK).reduce((acc, bit) => acc + bit, 0);
    expect(decodeCurveBitmask(allMask)).toHaveLength(ALL_CURVES.length);
  });

  it("applies migration 0023 in-place with zero data loss, unlocks fourq, and decodes bit 32 safely", async () => {
    const { d1, rawDb, applyMigrations } = createSqliteTestD1({ applyAllMigrations: false });
    const pre = applyMigrations("0022");
    expect(pre).toHaveLength(22);

    const anchor = seedBeacon(rawDb, "2026-12-06");
    const seed36 = await recordVerifiedSubmission(d1, {
      curveId: "ecdlp-36",
      round: anchor.round,
      utcDate: "2026-12-06",
      handle: "fourq_mig",
      signatureHex: "ab".repeat(10),
      publicKeyHex: "030a32fd4c1f",
      verifiedAtMs: anchor.beaconTimeSec * 1000 + 2000,
      solveMs: 2000,
      computeMs: 50,
      clientMeta: "rust-cli",
      verifiedBy: "ts-ecdsa",
      telemetry: {
        ip: null, country: null, region: null, city: null, asn: null,
        asOrg: null, colo: null, tls: null, userAgent: null, origin: null, rayId: null,
      },
    });
    expect(seed36.status).toBe("created");

    // Pre-0023 trigger must reject 'fourq'
    expect(() =>
      rawDb
        .prepare(
          `INSERT INTO submissions (curve_id, round, utc_date, handle, signature_hex, public_key_hex, verified_at_ms, solve_ms)
           VALUES ('fourq', ?, '2026-12-06', 'fourq_mig', 'deadbeef', '7d9f', 1796515209000, 9000)`
        )
        .run(anchor.round)
    ).toThrow(/Invalid curve_id/);

    // Apply 0023 in-place (trigger swap only, zero table rebuild)
    const applied0023 = applyMigrations("0023");
    expect(applied0023).toEqual(["0023_add_fourq.sql"]);
    expect(rawDb.prepare("PRAGMA foreign_key_check;").all()).toEqual([]);
    expect(rawDb.prepare("PRAGMA integrity_check;").get()?.integrity_check).toBe("ok");
    expect(rawDb.prepare("SELECT COUNT(*) AS c FROM submissions").get()?.c).toBe(1);

    const recFourQ = await recordVerifiedSubmission(d1, {
      curveId: "fourq",
      round: anchor.round,
      utcDate: "2026-12-06",
      handle: "fourq_mig",
      signatureHex: "088e7421caf792951925d61675408641b78d17b398ef7104d28d18f9b78591a03193d52fd5ec0160c774664dc907a9648c4be138bcd71a142cb4319c69aa1900",
      publicKeyHex: "7d9f8030bbe56472ed8f7dd0891b061cea195bf4211b6ece5c1fcaf0aa423b38",
      verifiedAtMs: anchor.beaconTimeSec * 1000 + 8000,
      solveMs: 8000,
      computeMs: 4000,
      clientMeta: "rust-cli",
      verifiedBy: "bigint-fourq",
      telemetry: {
        ip: null, country: null, region: null, city: null, asn: null,
        asOrg: null, colo: null, tls: null, userAgent: null, origin: null, rayId: null,
      },
    });
    expect(recFourQ.status).toBe("created");

    const stats = rawDb
      .prepare("SELECT curves_broken_mask, curves_broken_count FROM solver_stats WHERE handle = 'fourq_mig'")
      .get() as { curves_broken_mask: number; curves_broken_count: number };
    expect(stats).toEqual({
      curves_broken_mask: CURVE_BITMASK["ecdlp-36"] + CURVE_BITMASK.fourq,
      curves_broken_count: 2,
    });
    expect(CURVE_BITMASK.fourq).toBe(4294967296);
    expect(decodeCurveBitmask(stats.curves_broken_mask)).toEqual(["ecdlp-36", "fourq"]);
  });

  it("applies migration 0022 with zero row deletions and automatically regenerates cached cp3-240 & mnt6-159 keys", async () => {
    const { d1, rawDb, applyMigrations } = createSqliteTestD1({ applyAllMigrations: false });
    const pre = applyMigrations("0021");
    expect(pre).toHaveLength(21);

    const anchor = seedBeacon(rawDb, "2026-12-06");
    // Seed pre-v4.6.1 cached Z=2 keys for cp3-240 and mnt6-159
    rawDb
      .prepare(
        `INSERT INTO daily_challenges (round, curve_id, derivation_version, counter, compressed_hex, uncompressed_hex, x_hex, y_hex, x25519_u_hex, derived_at_ms)
         VALUES (?, 'cp3-240', 'rfc9380-v1', 0, '03oldcp3', '04oldcp3', 'oldcp3', 'oldy', NULL, 1000),
                (?, 'mnt6-159', 'rfc9380-v1', 0, '02oldmnt6', '04oldmnt6', 'oldmnt6', 'oldy', NULL, 1000)`
      )
      .run(anchor.round, anchor.round);

    const applied0022 = applyMigrations("0022");
    expect(applied0022).toEqual(["0022_refresh_cp3_mnt6_h2c.sql"]);
    // Zero rows deleted
    expect(rawDb.prepare("SELECT COUNT(*) AS c FROM daily_challenges").get()?.c).toBe(2);

    const app = createApp({ ignoreCurveStartDate: true });
    for (const cid of ["cp3-240", "mnt6-159"] as const) {
      const resp = await app.fetch(
        new Request(`https://ecdlp.live/api/curve/${cid}?date=2026-12-06`),
        { DB: d1 }
      );
      expect(resp.status).toBe(200);
      const body = (await resp.json()) as {
        curve: { publicKey: { compressedHex: string; derivationVersion?: string } };
      };
      const expectedPk = derivePublicKey(cid, anchor.round, anchor.randomnessHex);
      expect(body.curve.publicKey.compressedHex).toBe(expectedPk.compressedHex);
      expect(body.curve.publicKey.derivationVersion).toBe(H2C_DERIVATION_VERSION);
    }
  });

  it("upgrades a seeded 0024 database cleanly through 0025 and supports bn-96 submissions and bitmask 8589934592", async () => {
    const { d1, rawDb, applyMigrations } = createSqliteTestD1({ applyAllMigrations: false });
    const pre = applyMigrations("0024");
    expect(pre).toHaveLength(24);

    const anchor = seedBeacon(rawDb, "2026-12-06");
    const seed36 = await recordVerifiedSubmission(d1, {
      curveId: "ecdlp-36",
      round: anchor.round,
      utcDate: "2026-12-06",
      handle: "bn96_mig",
      signatureHex: "0102030405060708090a",
      publicKeyHex: "020000000001",
      verifiedAtMs: anchor.beaconTimeSec * 1000 + 2000,
      solveMs: 2000,
      computeMs: 50,
      clientMeta: "rust-cli",
      verifiedBy: "ts-ecdsa",
      telemetry: {
        ip: null, country: null, region: null, city: null, asn: null,
        asOrg: null, colo: null, tls: null, userAgent: null, origin: null, rayId: null,
      },
    });
    expect(seed36.status).toBe("created");

    // Pre-0025 trigger must reject 'bn-96'
    expect(() =>
      rawDb
        .prepare(
          `INSERT INTO submissions (curve_id, round, utc_date, handle, signature_hex, public_key_hex, verified_at_ms, solve_ms)
           VALUES ('bn-96', ?, '2026-12-06', 'bn96_mig', 'deadbeef', '023891', 1796515209000, 9000)`
        )
        .run(anchor.round)
    ).toThrow(/Invalid curve_id/);

    // Apply 0025 in-place (trigger swap only, zero table rebuild)
    const applied0025 = applyMigrations("0025");
    expect(applied0025).toEqual(["0025_add_bn96.sql"]);
    expect(rawDb.prepare("PRAGMA foreign_key_check;").all()).toEqual([]);
    expect(rawDb.prepare("PRAGMA integrity_check;").get()?.integrity_check).toBe("ok");
    expect(rawDb.prepare("SELECT COUNT(*) AS c FROM submissions").get()?.c).toBe(1);

    const recBn96 = await recordVerifiedSubmission(d1, {
      curveId: "bn-96",
      round: anchor.round,
      utcDate: "2026-12-06",
      handle: "bn96_mig",
      signatureHex: "1221b907881ae0526f71988716d57859f1d1e59a30446691",
      publicKeyHex: "023891fff566e73eb87169e6e4",
      verifiedAtMs: anchor.beaconTimeSec * 1000 + 7000,
      solveMs: 7000,
      computeMs: 3500,
      clientMeta: "rust-cli",
      verifiedBy: "ts-ecdsa",
      telemetry: {
        ip: null, country: null, region: null, city: null, asn: null,
        asOrg: null, colo: null, tls: null, userAgent: null, origin: null, rayId: null,
      },
    });
    expect(recBn96.status).toBe("created");

    const stats = rawDb
      .prepare("SELECT curves_broken_mask, curves_broken_count FROM solver_stats WHERE handle = 'bn96_mig'")
      .get() as { curves_broken_mask: number; curves_broken_count: number };
    expect(stats).toEqual({
      curves_broken_mask: CURVE_BITMASK["ecdlp-36"] + CURVE_BITMASK["bn-96"],
      curves_broken_count: 2,
    });
    expect(CURVE_BITMASK["bn-96"]).toBe(8589934592);
    expect(decodeCurveBitmask(stats.curves_broken_mask)).toEqual(["ecdlp-36", "bn-96"]);
  });

  it("upgrades a seeded 0027 database cleanly through 0028 and preserves legacy NULL bindings alongside case-sensitive >512-bit bindings", async () => {
    const { d1, rawDb, applyMigrations } = createSqliteTestD1({ applyAllMigrations: false });
    const pre = applyMigrations("0027");
    expect(pre).toHaveLength(27);

    const anchor = seedBeacon(rawDb, "2026-12-06");
    const legacy = await recordVerifiedSubmission(d1, {
      curveId: "ecdlp-36",
      round: anchor.round,
      utcDate: "2026-12-06",
      handle: "legacy_unbound",
      signatureHex: "0102030405060708090a",
      publicKeyHex: "020000000001",
      verifiedAtMs: anchor.beaconTimeSec * 1000 + 1500,
      solveMs: 1500,
      computeMs: 25,
      clientMeta: "rust-cli",
      verifiedBy: "ts-ecdsa",
      telemetry: {
        ip: null, country: null, region: null, city: null, asn: null,
        asOrg: null, colo: null, tls: null, userAgent: null, origin: null, rayId: null,
      },
    });
    expect(legacy.status).toBe("created");

    const applied0028 = applyMigrations("0028");
    expect(applied0028).toEqual(["0028_add_proof_binding.sql"]);
    expect(rawDb.prepare("PRAGMA foreign_key_check;").all()).toEqual([]);
    expect(rawDb.prepare("PRAGMA integrity_check;").get()?.integrity_check).toBe("ok");

    // Pre-0028 row stays intact with binding = NULL
    const legacyRow = rawDb
      .prepare("SELECT handle, binding FROM submissions WHERE handle = 'legacy_unbound'")
      .get() as { handle: string; binding: string | null };
    expect(legacyRow).toEqual({ handle: "legacy_unbound", binding: null });

    // Post-0028 row persists exact case-sensitive >512-bit binding
    const commit = "Sha512Hex_" + "AbCdEf0123456789".repeat(8);
    const bound = await recordVerifiedSubmission(d1, {
      curveId: "ecdlp-36",
      round: anchor.round,
      utcDate: "2026-12-06",
      handle: "anon_commit",
      binding: commit,
      signatureHex: "0a090807060504030201",
      publicKeyHex: "020000000001",
      verifiedAtMs: anchor.beaconTimeSec * 1000 + 2500,
      solveMs: 2500,
      computeMs: 30,
      clientMeta: "rust-cli",
      verifiedBy: "ts-ecdsa",
      telemetry: {
        ip: null, country: null, region: null, city: null, asn: null,
        asOrg: null, colo: null, tls: null, userAgent: null, origin: null, rayId: null,
      },
    });
    expect(bound.status).toBe("created");
    const boundRow = rawDb
      .prepare("SELECT handle, binding FROM submissions WHERE handle = 'anon_commit'")
      .get() as { handle: string; binding: string | null };
    expect(boundRow).toEqual({ handle: "anon_commit", binding: commit });

    // Bundle endpoint omits proof.binding for legacy row and includes exact binding for bound row
    const app = createApp();
    const legacyBundle = (await (
      await app.fetch(
        new Request(`https://ecdlp.live/api/proof/${legacy.status === "created" ? legacy.id : 0}/bundle`),
        { DB: d1 }
      )
    ).json()) as { proof: { binding?: string; canonicalMessage: string } };
    expect("binding" in legacyBundle.proof).toBe(false);
    expect(legacyBundle.proof.canonicalMessage).toBe(
      `ecdlp.live|v1|ecdlp-36|${anchor.round}|legacy_unbound`
    );

    const boundBundle = (await (
      await app.fetch(
        new Request(`https://ecdlp.live/api/proof/${bound.status === "created" ? bound.id : 0}/bundle`),
        { DB: d1 }
      )
    ).json()) as { proof: { binding?: string; canonicalMessage: string } };
    expect(boundBundle.proof.binding).toBe(commit);
    expect(boundBundle.proof.canonicalMessage).toBe(
      `ecdlp.live|v1|ecdlp-36|${anchor.round}|anon_commit|${commit}`
    );
  });

  it("blocks severe slur handles, bindings, and client_meta on public submission endpoints while allowing legitimate inputs", async () => {
    // Legitimate handles, solver names, and cryptographic commitments must never false-positive
    for (const okHandle of [
      "anon_b3b99477",
      "anon_fa68b280",
      "grittygrease",
      "example_solver",
      "MAXSIM",
      "booklike",
      "ashkenazi",
      "montenegro",
      "poltroon",
      "scunthorpe",
      "raccoon",
      "pakistan",
      "spice",
      "kkjnjhjhjjhhjhk",
      "anon_5ba1f2kk",
    ]) {
      expect(isBlockedHandle(okHandle), `handle should be allowed: ${okHandle}`).toBe(false);
    }
    expect(
      isBlockedClientMeta(
        "CSC Roihu GH200 (SexTNFS Tower T1: 32x GH200 Krylov, Zen5 Lingen, GH200 mksol+descent)"
      )
    ).toBe(false);
    expect(
      isBlockedBinding(
        "5cae6fb206936d25068fc0a147197efda828726c2af562266e0e037639b8faf55f5cb7bd8cac35fa87030b88f612ab88dfa1bcd8de3f25e3567abd61545585c9"
      )
    ).toBe(false);
    expect(isBlockedBinding("d5AHB5TIz2ioRj0CMlLZSJn-L69qFltB8f7LqUlwjEU")).toBe(false);

    // Severe slurs and evasion variants must be rejected
    for (const bad of [
      "n1gg3r",
      "NIGG_1",
      "nlgg3r",
      "ni99a",
      "n_i_g_g_e_r",
      "niiiigggga",
      "fuckniggers",
      "fuckgaytroons",
      "hungbuiltfag",
      "f4g",
      "f_a_g_s",
      "fagg0t",
      "tr00ns",
      "tr4nny",
      "k1k3",
      "klke",
      "ch1nk",
      "g00k",
      "w3tb4ck",
      "p4j33t",
      "r3t4rd",
      "h1tl3r",
      "n4z1",
      "sieg_heil",
      "user_1488",
      "kkk",
      "spic",
      "paki",
      "coon",
      "dyke",
      "cunt",
    ]) {
      expect(isBlockedHandle(bad), `handle should be blocked: ${bad}`).toBe(true);
      expect(isBlockedBinding(bad), `binding should be blocked: ${bad}`).toBe(true);
      expect(isBlockedClientMeta(bad), `client_meta should be blocked: ${bad}`).toBe(true);
    }

    const { d1 } = createSqliteTestD1({ applyAllMigrations: true });
    const app = createApp();
    const round = dailyAnchorForDate("2026-12-09").round;

    const handleRes = await app.fetch(
      new Request("https://ecdlp.live/api/submissions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          curve_id: "ecdlp-36",
          round,
          handle: "hungbuiltfag",
          signature_hex: "00".repeat(10),
        }),
      }),
      { DB: d1 }
    );
    expect(handleRes.status).toBe(400);
    expect(((await handleRes.json()) as { error: string }).error).toBe("Handle is not permitted");

    const bindingRes = await app.fetch(
      new Request("https://ecdlp.live/api/submissions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          curve_id: "ecdlp-36",
          round,
          handle: "example_solver",
          binding: "slur_fuckniggers_tag",
          signature_hex: "00".repeat(10),
        }),
      }),
      { DB: d1 }
    );
    expect(bindingRes.status).toBe(400);
    expect(((await bindingRes.json()) as { error: string }).error).toBe("Binding is not permitted");

    const metaRes = await app.fetch(
      new Request("https://ecdlp.live/api/submissions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          curve_id: "ecdlp-36",
          round,
          handle: "example_solver",
          client_meta: "custom solver n1gg3r",
          signature_hex: "00".repeat(10),
        }),
      }),
      { DB: d1 }
    );
    expect(metaRes.status).toBe(400);
    expect(((await metaRes.json()) as { error: string }).error).toBe(
      "client_meta is not permitted"
    );
  });

  it("keeps formal protocol Markdown spec aligned with BLS24-509 and SS-512 SHA-512, length-prefixed binding, and Dual_EC keyNature", () => {
    const md = buildPlainTextProtocolSpec("2026-12-10", true);
    expect(md).toContain("P-521, BLS24-509, SS-512 (SHA-512)");
    expect(md).toContain('SHA-512("ecdlp.live:binding:v1:" || u32_be(len(x)) || x || salt)');
    expect(md).toContain("512-bit random salt");
    expect(md).not.toContain(">512 bits of entropy");
    expect(md).not.toContain("—");

    const dualEc = SPECIAL_KEYS.find((k) => k.slug === "dual-ec-p256");
    expect(dualEc?.keyNature).toBe("alleged_trapdoor");
  });
});

describe("Solver handle resolution", () => {
  function seedSolver(rawDb: ReturnType<typeof createSqliteTestD1>["rawDb"], handle: string, totalSolves: number) {
    rawDb
      .prepare(
        `INSERT INTO solver_stats (
           handle, daily_wins, total_solves, curves_broken_mask,
           curves_broken_count, fastest_solve_ms, first_seen_utc_date
         ) VALUES (?, 0, ?, 0, 0, 1000, '2026-12-06')`
      )
      .run(handle, totalSolves);
  }

  it("prefers exact matches and accepts a case-folded match only when it is unique", async () => {
    const { d1, rawDb } = createSqliteTestD1({ applyAllMigrations: true });
    seedSolver(rawDb, "gunnar", 3);
    seedSolver(rawDb, "Gunnar", 5);
    seedSolver(rawDb, "solo_Solver", 2);

    expect((await getSolverMetaSummary(d1, "gunnar"))?.handle).toBe("gunnar");
    expect((await getSolverMetaSummary(d1, "Gunnar"))?.handle).toBe("Gunnar");
    expect(await getSolverMetaSummary(d1, "GUNNAR")).toBeNull();
    expect((await getSolverMetaSummary(d1, "SOLO_solver"))?.handle).toBe("solo_Solver");
    expect(await getSolverMetaSummary(d1, "nobody")).toBeNull();
  });

  it("ignores zero-solve rows so they never block or shadow an active solver", async () => {
    const { d1, rawDb } = createSqliteTestD1({ applyAllMigrations: true });
    seedSolver(rawDb, "active_one", 4);
    seedSolver(rawDb, "ACTIVE_ONE", 0);
    seedSolver(rawDb, "ghost", 0);
    seedSolver(rawDb, "Ghost", 2);

    // A zero-solve case variant does not make the folded match ambiguous.
    expect((await getSolverMetaSummary(d1, "Active_One"))?.handle).toBe("active_one");
    // An exact zero-solve row does not shadow the active case variant.
    expect((await getSolverMetaSummary(d1, "ghost"))?.handle).toBe("Ghost");
  });

  it("returns 404 from the solver API, OG image, and generic meta for an ambiguous case-folded handle", async () => {
    const { d1, rawDb } = createSqliteTestD1({ applyAllMigrations: true });
    seedSolver(rawDb, "gunnar", 3);
    seedSolver(rawDb, "Gunnar", 5);
    const app = createApp();

    const exact = await app.fetch(new Request("https://ecdlp.live/api/solver/gunnar"), { DB: d1 });
    expect(exact.status).toBe(200);
    expect(((await exact.json()) as { handle: string }).handle).toBe("gunnar");

    const ambiguous = await app.fetch(new Request("https://ecdlp.live/api/solver/GUNNAR"), { DB: d1 });
    expect(ambiguous.status).toBe(404);

    const ambiguousOg = await app.fetch(new Request("https://ecdlp.live/api/solver/GUNNAR/og.png"), { DB: d1 });
    expect(ambiguousOg.status).toBe(404);

    const meta = await resolveRouteMetaTags(new URL("https://ecdlp.live/solver/GUNNAR"), d1);
    expect(meta?.imageUrl).toBe(`https://ecdlp.live${OG_PRIME_IMAGE_PATH}`);
    expect(meta?.canonicalUrl).toBe("https://ecdlp.live/solver/GUNNAR");

    const exactMeta = await resolveRouteMetaTags(new URL("https://ecdlp.live/solver/Gunnar"), d1);
    expect(exactMeta?.description).toContain("5 verified");
  });
});
