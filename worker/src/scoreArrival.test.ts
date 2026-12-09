import { describe, expect, it } from "vitest";
import { secp256k1 } from "@noble/curves/secp256k1";
import { sha256 } from "@noble/hashes/sha256";
import { bytesToHex, hexToBytes } from "@noble/hashes/utils";
import { createApp } from "./index";
import { createSqliteTestD1 } from "./testD1";
import { canonicalMessage, type CurveId } from "./curves";
import type { DerivedPublicKey } from "./crypto";

// Reuse the seeded live beacon fixture from the pending-lifecycle suite.
const LIVE_BEACON = {
  round: 34541812,
  utcDate: "2026-12-05",
  beaconTimeSec: 1796428800,
  randomnessHex: "77a3f5ce809e4057d6e6aa11f06df77cc201d9e024fffe3f86bc7692694cb217",
  signatureHex:
    "b353277a0870e90bb2ad5b19b2e078c31676d34a1f62141a036c6f16d47076e5ba9a62ef0870396605717fc65c372159",
};
const BEACON_MS = LIVE_BEACON.beaconTimeSec * 1000;

const K1_SCALAR = 0x123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdefn;
const K1_PRIV = hexToBytes(K1_SCALAR.toString(16).padStart(64, "0"));

function testSecp256k1PubKey(round: number): DerivedPublicKey {
  const pt = secp256k1.ProjectivePoint.fromPrivateKey(K1_PRIV);
  const uncomp = pt.toHex(false);
  return {
    curveId: "secp256k1",
    round,
    counter: 0,
    compressedHex: pt.toHex(true),
    uncompressedHex: uncomp,
    xHex: uncomp.slice(2, 66),
    yHex: uncomp.slice(66, 130),
    x25519UHex: null,
  };
}

function signSecp256k1(msg: string): string {
  return secp256k1
    .sign(sha256(new TextEncoder().encode(msg)), K1_PRIV, { lowS: true })
    .toCompactHex();
}

function seedBeacon(rawDb: ReturnType<typeof createSqliteTestD1>["rawDb"]) {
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
      BEACON_MS
    );
}

function submissionBody(handle: string): string {
  const msg = canonicalMessage("secp256k1", LIVE_BEACON.round, handle);
  return JSON.stringify({
    curve_id: "secp256k1",
    round: LIVE_BEACON.round,
    handle,
    signature_hex: signSecp256k1(msg),
  });
}

describe("solveMs is scored from submission arrival, not from server-side timing", () => {
  it("scores from arrival, not from the post-verification wall clock (beacon fetch / derivation time)", async () => {
    const { d1, rawDb } = createSqliteTestD1({ applyAllMigrations: true });
    seedBeacon(rawDb);

    // Arrival at beacon + 1000ms. Public-key derivation (which the handler runs AFTER it timestamps
    // arrival) then burns a further 5000ms of wall clock. A correct score is the 1000ms arrival, not
    // the 6000ms post-derivation instant.
    let now = BEACON_MS + 1000;
    const app = createApp({
      nowFn: () => now,
      derivePublicKeyFn: (curveId: CurveId, round: number) => {
        if (curveId !== "secp256k1") throw new Error(`unexpected curve ${curveId}`);
        now += 5000;
        return testSecp256k1PubKey(round);
      },
    });

    const env = { DB: d1, NOTIFY_EMAIL_ENABLED: "false" } as never;
    const resp = await app.fetch(
      new Request("https://ecdlp.live/api/submissions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: submissionBody("arrival_tester"),
      }),
      env
    );

    // secp256k1 is a production curve => offline-validation quarantine (202 pending_validation).
    expect(resp.status).toBe(202);
    const body = (await resp.json()) as { receipt: { solveMs: number; verifiedAtMs: number } };
    expect(body.receipt.solveMs).toBe(1000); // arrival, NOT 6000 post-derivation
    expect(body.receipt.verifiedAtMs).toBe(BEACON_MS + 6000); // verifiedAtMs stays truthful

    // Persisted columns agree: solve_ms is the arrival score; verified_at_ms is the real verify time.
    const row = rawDb
      .prepare("SELECT solve_ms, submitted_at_ms FROM pending_validations WHERE round = ?")
      .get(LIVE_BEACON.round) as { solve_ms: number; submitted_at_ms: number } | undefined;
    expect(row).toMatchObject({ solve_ms: 1000, submitted_at_ms: BEACON_MS + 6000 });
  });

  it("stamps arrival at body completion, so a connection opened before the beacon cannot backdate its score", async () => {
    const { d1, rawDb } = createSqliteTestD1({ applyAllMigrations: true });
    seedBeacon(rawDb);

    // The handler sees the clock advance WHILE the request body streams in: it starts 2000ms before
    // the beacon and reaches beacon + 700ms only once the final body chunk (the signature) lands. A
    // correct implementation timestamps arrival at body completion (700ms); the rejected design that
    // stamped at handler entry would read -2000ms and get rejected / clamped instead.
    let now = BEACON_MS - 2000;
    const app = createApp({
      nowFn: () => now,
      derivePublicKeyFn: (curveId: CurveId, round: number) => {
        if (curveId !== "secp256k1") throw new Error(`unexpected curve ${curveId}`);
        return testSecp256k1PubKey(round);
      },
    });

    const payload = new TextEncoder().encode(submissionBody("stream_tester"));
    let delivered = false;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (delivered) {
          controller.close();
          return;
        }
        now = BEACON_MS + 700; // wall clock advances as the body arrives
        controller.enqueue(payload);
        delivered = true;
      },
    });
    const init = {
      method: "POST",
      headers: { "content-type": "application/json" },
      body,
    } as RequestInit;
    (init as { duplex?: string }).duplex = "half";

    const env = { DB: d1, NOTIFY_EMAIL_ENABLED: "false" } as never;
    const resp = await app.fetch(new Request("https://ecdlp.live/api/submissions", init), env);

    expect(resp.status).toBe(202);
    const parsed = (await resp.json()) as { receipt: { solveMs: number } };
    expect(parsed.receipt.solveMs).toBe(700);
  });

  it("rejects (422) a submission whose arrival predates the beacon round time, never scoring 0", async () => {
    const { d1, rawDb } = createSqliteTestD1({ applyAllMigrations: true });
    seedBeacon(rawDb);

    // Stepping clock: the arrival stamp (first getNowMs in the handler) reads 1000ms BEFORE the
    // beacon; every later read is well after it, so the round-level future guard passes and execution
    // reaches the handler's own pre-beacon arrival guard.
    let seenFirst = false;
    const app = createApp({
      nowFn: () => {
        if (!seenFirst) {
          seenFirst = true;
          return BEACON_MS - 1000;
        }
        return BEACON_MS + 5000;
      },
      derivePublicKeyFn: (curveId: CurveId, round: number) => {
        if (curveId !== "secp256k1") throw new Error(`unexpected curve ${curveId}`);
        return testSecp256k1PubKey(round);
      },
    });

    const env = { DB: d1, NOTIFY_EMAIL_ENABLED: "false" } as never;
    const resp = await app.fetch(
      new Request("https://ecdlp.live/api/submissions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: submissionBody("too_early"),
      }),
      env
    );

    expect(resp.status).toBe(422);
    // Nothing is persisted with a clamped 0 solve time, and the rejection is recorded.
    expect(rawDb.prepare("SELECT COUNT(*) AS c FROM pending_validations").get()).toEqual({ c: 0 });
    const fa = rawDb
      .prepare("SELECT attempt_count FROM failed_attempt_stats WHERE reason = 'pre_beacon_arrival'")
      .get() as { attempt_count: number } | undefined;
    expect(fa?.attempt_count).toBe(1);
  });
});
