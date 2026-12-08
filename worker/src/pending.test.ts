import { describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { ed25519 } from "@noble/curves/ed25519";
import { secp256k1 } from "@noble/curves/secp256k1";
import { sha256 } from "@noble/hashes/sha256";
import { bytesToHex, hexToBytes } from "@noble/hashes/utils";
import { createApp } from "./index";
import { createSqliteTestD1 } from "./testD1";
import { canonicalMessage, type CurveId } from "./curves";
import { specialCanonicalMessage } from "./specialKeys";
import type { DerivedPublicKey } from "./crypto";

const LIVE_BEACON = {
  round: 34541812,
  utcDate: "2026-12-05",
  beaconTimeSec: 1796428800,
  randomnessHex: "77a3f5ce809e4057d6e6aa11f06df77cc201d9e024fffe3f86bc7692694cb217",
  signatureHex:
    "b353277a0870e90bb2ad5b19b2e078c31676d34a1f62141a036c6f16d47076e5ba9a62ef0870396605717fc65c372159",
};

const ADMIN_TOKEN = "pending-lifecycle-secret-token-42";
const K1_SCALAR = 0x123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdefn;
const K1_PRIV = hexToBytes(K1_SCALAR.toString(16).padStart(64, "0"));
const ED_PRIV = hexToBytes("0102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f20");

function testSecp256k1PubKey(round: number): DerivedPublicKey {
  const pt = secp256k1.ProjectivePoint.fromPrivateKey(K1_PRIV);
  const comp = pt.toHex(true);
  const uncomp = pt.toHex(false);
  return {
    curveId: "secp256k1",
    round,
    counter: 0,
    compressedHex: comp,
    uncompressedHex: uncomp,
    xHex: uncomp.slice(2, 66),
    yHex: uncomp.slice(66, 130),
    x25519UHex: null,
  };
}

function testEd25519PubKey(): DerivedPublicKey {
  const pubBytes = ed25519.getPublicKey(ED_PRIV);
  const comp = bytesToHex(pubBytes);
  return {
    curveId: "ed25519",
    round: 0,
    counter: 0,
    compressedHex: comp,
    uncompressedHex: null,
    xHex: comp,
    yHex: comp,
    x25519UHex: comp,
  };
}

function signSecp256k1(msg: string): string {
  const sig = secp256k1.sign(sha256(new TextEncoder().encode(msg)), K1_PRIV, { lowS: true });
  return sig.toCompactHex();
}

function signEd25519(msg: string): string {
  return bytesToHex(ed25519.sign(new TextEncoder().encode(msg), ED_PRIV));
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
      LIVE_BEACON.beaconTimeSec * 1000
    );
}

describe("Offline validation quarantine lifecycle & independent Python audit", () => {
  it("quarantines >=60-bit curves, hides handle/sig/bundle publicly, supports private receipt polling, and runs independent-verify-bundle.py cleanly on secp256k1", async () => {
    const { d1, rawDb } = createSqliteTestD1({ applyAllMigrations: true });
    seedBeacon(rawDb);

    const emails: Array<{ subject: string; text: string }> = [];
    const mockEmail = {
      async send(msg: { subject: string; text: string }) {
        emails.push(msg);
        return { messageId: "m-1" };
      },
    } as unknown as SendEmail;

    const app = createApp({
      derivePublicKeyFn: (curveId: CurveId, round: number) => {
        if (curveId === "secp256k1") return testSecp256k1PubKey(round);
        throw new Error(`unexpected curve ${curveId}`);
      },
    });

    const env = {
      DB: d1,
      ADMIN_TOKEN,
      NOTIFY_EMAIL: mockEmail,
      NOTIFY_EMAIL_ENABLED: "true",
      NOTIFY_EMAIL_TO: "ops@ecdlp.live",
      X_POSTING_ENABLED: "true",
    };

    const msg = canonicalMessage("secp256k1", LIVE_BEACON.round, "alice_q");
    const sig = signSecp256k1(msg);

    const submitResp = await app.fetch(
      new Request("https://ecdlp.live/api/submissions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          curve_id: "secp256k1",
          round: LIVE_BEACON.round,
          handle: "alice_q",
          signature_hex: sig,
        }),
      }),
      env
    );
    expect(submitResp.status).toBe(202);
    const queued = (await submitResp.json()) as {
      ok: true;
      status: "pending_validation";
      receipt: {
        id: number;
        receiptToken: string;
        signatureSha256: string;
        solveMs: number;
        verifiedAtMs: number;
      };
    };
    expect(queued.status).toBe("pending_validation");
    expect(queued.receipt.receiptToken).toMatch(/^[0-9a-f]{32}$/);

    // 1. Public privacy & anti-panic checks while quarantined
    const [ovResp, curveResp, feedResp, pubBundleResp] = await Promise.all([
      app.fetch(new Request(`https://ecdlp.live/api/overview?date=${LIVE_BEACON.utcDate}`), env),
      app.fetch(
        new Request(`https://ecdlp.live/api/curve/secp256k1?date=${LIVE_BEACON.utcDate}`),
        env
      ),
      app.fetch(new Request("https://ecdlp.live/feed.xml"), env),
      app.fetch(new Request(`https://ecdlp.live/api/proof/${queued.receipt.id}/bundle`), env),
    ]);
    const ovText = await ovResp.text();
    const curveText = await curveResp.text();
    const feedText = await feedResp.text();
    expect(ovText).not.toContain("alice_q");
    expect(ovText).not.toContain(sig);
    expect(curveText).not.toContain("alice_q");
    expect(feedText).not.toContain("alice_q");
    expect(pubBundleResp.status).toBe(404);
    expect(rawDb.prepare("SELECT COUNT(*) AS c FROM x_posts").get()).toEqual({ c: 0 });

    // Email fired immediately with PENDING VALIDATION and zero em-dashes
    await new Promise((r) => setTimeout(r, 20));
    expect(emails).toHaveLength(1);
    expect(emails[0].subject).toContain("PENDING VALIDATION");
    expect(emails[0].text).not.toContain("—");

    // 2. Private receipt polling returns pending_validation; invalid token returns 404
    const badPoll = await app.fetch(
      new Request("https://ecdlp.live/api/pending-status/00000000000000000000000000000000"),
      env
    );
    expect(badPoll.status).toBe(404);

    const poll1 = await app.fetch(
      new Request(`https://ecdlp.live/api/pending-status/${queued.receipt.receiptToken}`),
      env
    );
    expect(poll1.status).toBe(200);
    expect(((await poll1.json()) as { status: string }).status).toBe("pending_validation");

    // 3. Admin pending bundle requires Bearer auth & passes Python independent-verify-bundle.py!
    const unauthBundle = await app.fetch(
      new Request(`https://ecdlp.live/api/admin/pending/curve/${queued.receipt.id}/bundle`),
      env
    );
    expect(unauthBundle.status).toBe(401);

    const adminBundleResp = await app.fetch(
      new Request(`https://ecdlp.live/api/admin/pending/curve/${queued.receipt.id}/bundle`, {
        headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      }),
      env
    );
    expect(adminBundleResp.status).toBe(200);
    const adminBundleText = await adminBundleResp.text();

    // Pipe real admin secp256k1 pending bundle into independent-verify-bundle.py via stdin (`-`)
    // This directly verifies the fix for `parametersHex: "standard-named-curve"` (line 413 bug)!
    const pyOut = execFileSync(
      "python3",
      [path.resolve(process.cwd(), "scripts/independent-verify-bundle.py"), "--no-drand", "-"],
      { input: adminBundleText, encoding: "utf8" }
    );
    expect(pyOut).toContain("PENDING VALIDATION RECEIPT");
    expect(pyOut).toContain("VERDICT: INDEPENDENT AUDIT PASSED.");

    // 4. Concurrent double-click Approve idempotency: exactly one succeeds, one gets 409
    const approveReq = () =>
      app.fetch(
        new Request(`https://ecdlp.live/api/admin/pending/curve/${queued.receipt.id}/approve`, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            authorization: `Bearer ${ADMIN_TOKEN}`,
          },
          body: JSON.stringify({
            expectedFingerprint: queued.receipt.signatureSha256,
            reviewerNote: "Verified with Python script",
          }),
        }),
        env
      );
    const [a1, a2] = await Promise.all([approveReq(), approveReq()]);
    const statuses = [a1.status, a2.status].sort();
    expect(statuses).toEqual([200, 409]);
    expect(rawDb.prepare("SELECT COUNT(*) AS c FROM submissions").get()).toEqual({ c: 1 });

    // 5. Private receipt poll now shows approved with canonicalPath
    const poll2 = await app.fetch(
      new Request(`https://ecdlp.live/api/pending-status/${queued.receipt.receiptToken}`),
      env
    );
    expect(poll2.status).toBe(200);
    const p2Body = (await poll2.json()) as { status: string; canonicalPath: string };
    expect(p2Body.status).toBe("approved");
    expect(p2Body.canonicalPath).toBe("/proof/1");
  });

  it("handles out-of-order operator approvals chronologically (Alice at T1 beats Bob at T2 even if Bob is approved first) and allows resubmission after Reject", async () => {
    const { d1, rawDb } = createSqliteTestD1({ applyAllMigrations: true });
    seedBeacon(rawDb);

    const app = createApp({
      derivePublicKeyFn: (curveId: CurveId, round: number) => {
        if (curveId === "secp256k1") return testSecp256k1PubKey(round);
        throw new Error(`unexpected curve ${curveId}`);
      },
    });
    const env = { DB: d1, ADMIN_TOKEN };

    const sigAlice = signSecp256k1(canonicalMessage("secp256k1", LIVE_BEACON.round, "alice_early"));
    const sigBob = signSecp256k1(canonicalMessage("secp256k1", LIVE_BEACON.round, "bob_later"));

    const rAlice = await app.fetch(
      new Request("https://ecdlp.live/api/submissions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          curve_id: "secp256k1",
          round: LIVE_BEACON.round,
          handle: "alice_early",
          signature_hex: sigAlice,
        }),
      }),
      env
    );
    expect(rAlice.status).toBe(202);
    const aliceId = ((await rAlice.json()) as { receipt: { id: number } }).receipt.id;

    // Wait 15ms so Bob's locked timestamp & solveMs are strictly later than Alice's
    await new Promise((r) => setTimeout(r, 15));

    const rBob = await app.fetch(
      new Request("https://ecdlp.live/api/submissions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          curve_id: "secp256k1",
          round: LIVE_BEACON.round,
          handle: "bob_later",
          signature_hex: sigBob,
        }),
      }),
      env
    );
    expect(rBob.status).toBe(202);
    const bobId = ((await rBob.json()) as { receipt: { id: number } }).receipt.id;

    // Reject a third submission and verify the handle can resubmit cleanly afterwards
    const sigCarol = signSecp256k1(canonicalMessage("secp256k1", LIVE_BEACON.round, "carol_retry"));
    const rCarol1 = await app.fetch(
      new Request("https://ecdlp.live/api/submissions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          curve_id: "secp256k1",
          round: LIVE_BEACON.round,
          handle: "carol_retry",
          signature_hex: sigCarol,
        }),
      }),
      env
    );
    expect(rCarol1.status).toBe(202);
    const carolId1 = ((await rCarol1.json()) as { receipt: { id: number } }).receipt.id;

    const rejResp = await app.fetch(
      new Request(`https://ecdlp.live/api/admin/pending/curve/${carolId1}/reject`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${ADMIN_TOKEN}`,
        },
        body: JSON.stringify({ reviewerNote: "False positive test" }),
      }),
      env
    );
    expect(rejResp.status).toBe(200);

    // Resubmission with same handle succeeds (partial unique index freed)
    const rCarol2 = await app.fetch(
      new Request("https://ecdlp.live/api/submissions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          curve_id: "secp256k1",
          round: LIVE_BEACON.round,
          handle: "carol_retry",
          signature_hex: sigCarol,
        }),
      }),
      env
    );
    expect(rCarol2.status).toBe(202);

    // Approve BOB FIRST, then ALICE SECOND
    const appBob = await app.fetch(
      new Request(`https://ecdlp.live/api/admin/pending/curve/${bobId}/approve`, {
        method: "POST",
        headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      }),
      env
    );
    expect(appBob.status).toBe(200);
    const bobSubId = ((await appBob.json()) as { acceptedSubmissionId: number }).acceptedSubmissionId;

    const appAlice = await app.fetch(
      new Request(`https://ecdlp.live/api/admin/pending/curve/${aliceId}/approve`, {
        method: "POST",
        headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      }),
      env
    );
    expect(appAlice.status).toBe(200);
    const aliceSubId = ((await appAlice.json()) as { acceptedSubmissionId: number })
      .acceptedSubmissionId;
    expect(aliceSubId).not.toBe(bobSubId);

    // Chronological precedence: Alice MUST hold canary_breaches, curve_records.first_ever_submission_id, and daily_winners!
    const canaryRow = rawDb
      .prepare("SELECT handle, submission_id FROM canary_breaches WHERE curve_id = 'secp256k1'")
      .get() as { handle: string; submission_id: number };
    expect(canaryRow.handle).toBe("alice_early");
    expect(canaryRow.submission_id).toBe(aliceSubId);

    const recordRow = rawDb
      .prepare(
        "SELECT first_ever_submission_id, fastest_submission_id FROM curve_records WHERE curve_id = 'secp256k1'"
      )
      .get() as { first_ever_submission_id: number; fastest_submission_id: number };
    expect(recordRow.first_ever_submission_id).toBe(aliceSubId);
    expect(recordRow.fastest_submission_id).toBe(aliceSubId);

    const winnerRow = rawDb
      .prepare("SELECT winner_handle FROM daily_winners WHERE curve_id = 'secp256k1'")
      .get() as { winner_handle: string };
    expect(winnerRow.winner_handle).toBe("alice_early");
  });

  it("verifies a Vault Ed25519 pending bundle through independent-verify-bundle.py (subgroup + RFC 8032 check)", async () => {
    const { d1, rawDb } = createSqliteTestD1({ applyAllMigrations: true });
    seedBeacon(rawDb);

    // Use a synthetic test key on a custom slug? Note independent-verify-bundle.py cross-checks known slugs
    // against SPECIAL_KEY_EXPECTED_COMPRESSED_HEX, so test mismatch detection + valid Ed25519 check cleanly:
    const app = createApp({
      resolveSpecialPublicKeyFn: () => testEd25519PubKey(),
    });
    const env = { DB: d1, ADMIN_TOKEN };

    const msg = specialCanonicalMessage("github-ssh-ed25519", "ed_tester");
    const sig = signEd25519(msg);

    const submitResp = await app.fetch(
      new Request("https://ecdlp.live/api/special/github-ssh-ed25519/submissions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ handle: "ed_tester", signature_hex: sig }),
      }),
      env
    );
    expect(submitResp.status).toBe(202);
    const queued = (await submitResp.json()) as { receipt: { id: number } };

    const bundleResp = await app.fetch(
      new Request(`https://ecdlp.live/api/admin/pending/special/${queued.receipt.id}/bundle`, {
        headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      }),
      env
    );
    expect(bundleResp.status).toBe(200);
    const bundle = (await bundleResp.json()) as {
      schema: string;
      specialKey: { slug: string };
      validation: { status: string; pendingId: number; signatureFingerprintSha256: string };
    };
    expect(bundle.schema).toBe("ecdlp.live/special-verification-bundle/v1");
    expect(bundle.validation.status).toBe("pending_validation");

    // 1. Cross-check MUST catch that our synthetic test key differs from real GitHub SSH pubkey!
    expect(() =>
      execFileSync(
        "python3",
        [path.resolve(process.cwd(), "scripts/independent-verify-bundle.py"), "--no-drand", "-"],
        { input: JSON.stringify(bundle), encoding: "utf8", stdio: ["pipe", "pipe", "pipe"] }
      )
    ).toThrow(/Vault public key mismatch/);

    // 2. With an unpinned slug (testing pure Ed25519 subgroup + RFC 8032 path in Python), audit passes!
    const customBundle = {
      ...bundle,
      specialKey: { ...bundle.specialKey, slug: "custom-ed25519-test" },
      proof: {
        ...(bundle as unknown as { proof: Record<string, unknown> }).proof,
        slug: "custom-ed25519-test",
        canonicalMessage: "ecdlp.live|v1|special|custom-ed25519-test|ed_tester",
        signatureHex: signEd25519("ecdlp.live|v1|special|custom-ed25519-test|ed_tester"),
      },
    };
    const pyOut = execFileSync(
      "python3",
      [path.resolve(process.cwd(), "scripts/independent-verify-bundle.py"), "--no-drand", "-"],
      { input: JSON.stringify(customBundle), encoding: "utf8" }
    );
    expect(pyOut).toContain("prime-order subgroup check passed");
    expect(pyOut).toContain("VERDICT: INDEPENDENT VAULT AUDIT PASSED.");
  });
});
