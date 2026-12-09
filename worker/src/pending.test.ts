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
import { parsePublicKeyHex, type DerivedPublicKey } from "./crypto";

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

  it("verifies curve125, eccp-131, secp144k1, fourq, ed448, p521, brainpoolp256r1, cp3-240, mnt6-159, mnt4-298, and bls12-256 bundles independently through scripts/independent-verify-bundle.py", async () => {
    const { d1, rawDb } = createSqliteTestD1({ applyAllMigrations: true });
    // Seed 2026-12-06 beacon (round 34570612 matching Rust vectors)
    const round = 34570612;
    rawDb
      .prepare(
        `INSERT INTO beacons (round, utc_date, beacon_time_sec, randomness_hex, signature_hex, verified_at_ms)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(
        round,
        "2026-12-06",
        1796515200,
        "d4d4d8ddd26e605073576945d3d7601fe0fd1030a640502b3d7f777345f6bfe1",
        "b353277a0870e90bb2ad5b19b2e078c31676d34a1f62141a036c6f16d47076e5ba9a62ef0870396605717fc65c372159",
        1796515200000
      );

    const rustVecs: Record<
      "curve125" | "eccp-131" | "secp144k1" | "fourq" | "ed448" | "p521" | "brainpoolp256r1" | "cp3-240" | "mnt6-159" | "mnt4-298" | "bls12-256",
      { pubHex: string; sigHex: string; drandDerivedHex: string; expectedStatus: 201 | 202; cofactor: bigint }
    > = {
      curve125: {
        pubHex: "031c788bbdf9b3a4a3a7d4f19fa1551ddb",
        sigHex: "0484792158f40bbfe80b366a4d21377f0085d5eec80343b708b59c568b57c3a8",
        drandDerivedHex: "0210dc394ee9cb304a90fe192e93c14ea8",
        expectedStatus: 202,
        cofactor: 4n,
      },
      "eccp-131": {
        pubHex: "02002a03e14c6b98f2f57d68f2a9f0c4fa11",
        sigHex: "042d5832f61fb86918f65bc1f8f1afc45d01afe8bdfe8f16ee05c8ca7b79cebfe5e1",
        drandDerivedHex: "020099470a3b490566e5d6b6345ce702fe80",
        expectedStatus: 202,
        cofactor: 1n,
      },
      secp144k1: {
        pubHex: "02bbeed949b4189f87789aa5ac2357386abb84",
        sigHex: "149a736a943bb54ea5817b99fc69b2f2961b3196cdf5548f377564fce48a042754b5d61f",
        drandDerivedHex: "03d78f44a09afa674fb205064c758366542078",
        expectedStatus: 202,
        cofactor: 1n,
      },
      fourq: {
        pubHex: "7d9f8030bbe56472ed8f7dd0891b061cea195bf4211b6ece5c1fcaf0aa423b38",
        sigHex: "088e7421caf792951925d61675408641b78d17b398ef7104d28d18f9b78591a03193d52fd5ec0160c774664dc907a9648c4be138bcd71a142cb4319c69aa1900",
        drandDerivedHex: "d817795b7fe91400b4680ee31b0ddf6f5ae7ba455c67977ca499524ca7c65f55",
        expectedStatus: 202,
        cofactor: 392n,
      },
      ed448: {
        pubHex: "b557c0fe88a3b5f8c78bc7885fd4cb231be7a730c2635331969e72b0d35c531542a3096b890bc0f05deb682a77370d3127bfae3c4fa6f65080",
        sigHex: "71490399c36aea8fd30ca21383a97106ac868716ad80d5af32550704c016cd350043167ed9f000bafa671767167b8f4804a2e4b41f491c130025cf8c4eaab134ac0c3fa9200e2693a8e594580e35357772a43871a8315926d622a0927dfcfe2ace3f87f3f82c432db23a5ec9646587db3f00",
        drandDerivedHex: "a057ccbdf1d942b9e4645bb8be2060d0589db87f8a7bece05786b8299372b269bda4dab3a2df8ea5f653dbb61d0cea920f359195cad3840400",
        expectedStatus: 202,
        cofactor: 4n,
      },
      p521: {
        pubHex: "0301fdba706d95b56da8b0c6bcb255cd491860bfccdbb2f4db2e8922f35a962d33b18e5a342f248f5c336f7c30f06abe9a2056ce6b12061281aa80d7ef6512205c4293",
        sigHex: "010c75333080273298a9540fa6bd6d52d0586506c057f689b8bf84bf5e4eea92cee50c7917331a929b4f6fe058116668d87f2bc7ca53e6e2c89eb117c27eb3ef212000d86c3e6440cc1bd67305853707255dae41f572acf1b7f2741d084fbf3ce770a676d794c10d6ce5b1295b8095b89d8424fa192d9003db12d40401bfe36f4ecc286e",
        drandDerivedHex: "0201ae362fbbe08d7eaebb5ed94adfbc89ef64ae1dc4042904a4fd798e16627555018add216a4a50c54a5865e010534357d3142932ac1cdd7fa72d6e24602264d8e4b5",
        expectedStatus: 202,
        cofactor: 1n,
      },
      brainpoolp256r1: {
        pubHex: "028e97e0b34d5a3753dd366614a9c18bed892d854f182411d7b2f70d1f662bd7ea",
        sigHex: "5c34e558776058b5f9bdb5ca576fb16f8c264a9a61ff503b207021ea463bb22e3c0332e4063dec2b379f33fe95388d46450e5815bd6fb8357c67a0978ccb1e13",
        drandDerivedHex: "023b17b2874185c16bc0a409eea1a6b6d4407ae76a9b27a0e3a1a72c641b56c51f",
        expectedStatus: 202,
        cofactor: 1n,
      },
      "cp3-240": {
        pubHex: "0312ff30aaeb5b0a78faceff5b4da4b819465f94bdd39331dc005e126c6b55",
        sigHex: "124e9a5dca4fd66e07dcf87434fcb60f5963e660744ee3ad9db3aeac3bb2",
        drandDerivedHex: "038e327df05cfdfc78ced58a9d7e5a0fe7b62989f60536cf9c432d81fd6d2f",
        expectedStatus: 201,
        cofactor: 0x3ef543e4f5d9f4197dd10d3e3d2c218n,
      },
      "mnt6-159": {
        pubHex: "035d473a36af92a5fe4abadcad7a83ddbe827d574a",
        sigHex: "19a0c7087d778945588f1235e5147c65e73fd7150fc1f6820ecb5d3fafffa593b1a80740cb83dade",
        drandDerivedHex: "02099bf362fb20670513845759beca192b15018df6",
        expectedStatus: 201,
        cofactor: 3n,
      },
      "mnt4-298": {
        pubHex: "0202dac4b93bd933e5d4e49ff5d01e63787bda2e8fe67a3f08b0106c6ddcef6c3c77fb9c376b7f",
        sigHex: "024a160395b172742d10fe6e54a9f83ebd470ed1051d6bced42afae522f0abd98257724c60d5011772678fc6d64843e219553d3077244c004e0fb3a2196ac53aeb43d52c5db1d81c5ba44c37",
        drandDerivedHex: "02009ac413b42b479c2992f7cca0c46e321ceb15090bcbcfcf51fbe432ea3be631c4040d9d79c1",
        expectedStatus: 202,
        cofactor: 1n,
      },
      "bls12-256": {
        pubHex: "03a352aabf2cf6b90535ea0c20ffe1a23d3dd9c1362481a7693697f3809f4c3c94",
        sigHex: "0bc74365993e75da90bdf321a428c392cd0f64d414ba043ec9a767f8e68f7ccaf23222bb7521826d4333e91f",
        drandDerivedHex: "0345c8df46a4ab5de0961337e72c0e2b687ef14601ea4cefb558f13226eb0a0b12",
        expectedStatus: 202,
        cofactor: 0x12a2659915788374ef9a0cn,
      },
    };

    const app = createApp({
      derivePublicKeyFn: (curveId: CurveId, r: number) => {
        if (curveId in rustVecs) {
          const v = rustVecs[curveId as keyof typeof rustVecs];
          return parsePublicKeyHex(curveId, v.pubHex, r);
        }
        throw new Error(`unexpected curve ${curveId}`);
      },
      ignoreCurveStartDate: true,
    });
    const env = { DB: d1, ADMIN_TOKEN };
    const pyScript = path.resolve(process.cwd(), "scripts/independent-verify-bundle.py");

    for (const curveId of [
      "curve125",
      "eccp-131",
      "secp144k1",
      "fourq",
      "ed448",
      "p521",
      "brainpoolp256r1",
      "cp3-240",
      "mnt6-159",
      "mnt4-298",
      "bls12-256",
    ] as const) {
      const vec = rustVecs[curveId];
      const submitResp = await app.fetch(
        new Request("https://ecdlp.live/api/submissions", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            curve_id: curveId,
            round,
            handle: "sig_test",
            signature_hex: vec.sigHex,
          }),
        }),
        env
      );
      expect(submitResp.status, `${curveId} submit status`).toBe(vec.expectedStatus);

      let bundleResp: Response;
      if (vec.expectedStatus === 202) {
        const queued = (await submitResp.json()) as { receipt: { id: number } };
        bundleResp = await app.fetch(
          new Request(`https://ecdlp.live/api/admin/pending/curve/${queued.receipt.id}/bundle`, {
            headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
          }),
          env
        );
      } else {
        const created = (await submitResp.json()) as { submission: { id: number } };
        bundleResp = await app.fetch(
          new Request(`https://ecdlp.live/api/proof/${created.submission.id}/bundle`),
          env
        );
      }
      expect(bundleResp.status, `${curveId} bundle status`).toBe(200);
      const bundleText = await bundleResp.text();

      if (curveId === "ed448") {
        const pyOut = execFileSync("python3", [pyScript, "--no-drand", "-"], {
          input: bundleText,
          encoding: "utf8",
        });
        expect(pyOut).toContain("Pure-Python Ed448 signature verification");
        expect(pyOut).toContain("VERDICT: INDEPENDENT AUDIT PASSED.");
      } else if (curveId === "fourq") {
        // 1. CLI MUST independently recompute RFC 9380 FOURQ_XMD:SHA-512_ELL2_RO_ Q matching Rust & TS
        //    and catch that our synthetic signing key differs from the drand-derived Q!
        expect(() =>
          execFileSync("python3", [pyScript, "--no-drand", "-"], {
            input: bundleText,
            encoding: "utf8",
            stdio: ["pipe", "pipe", "pipe"],
          })
        ).toThrow(new RegExp(`RFC 9380 FourQ H2C mismatch! derived=${vec.drandDerivedHex}`));

        // 2. Verify FourQ strict SchnorrQ (and confirm it rejects S+N malleability & bit-127 tampering) directly in Python
        const pyFourQOut = execFileSync(
          "python3",
          [
            "-B",
            "-c",
            [
              "import importlib.util, json, sys",
              `spec = importlib.util.spec_from_file_location('ivb', ${JSON.stringify(pyScript)})`,
              "mod = importlib.util.module_from_spec(spec); spec.loader.exec_module(mod)",
              "b = json.loads(sys.stdin.read()); c = b['curve']; p_obj = b['proof']",
              "ok, note = mod.verify_fourq_pure(c['derivedPublicKey']['compressedHex'], p_obj['canonicalMessage'].encode('utf-8'), p_obj['signatureHex'])",
              "assert ok, note",
              "sig_b = bytearray.fromhex(p_obj['signatureHex'])",
              "bad_bit127 = bytearray(sig_b); bad_bit127[15] |= 0x80",
              "assert not mod.verify_fourq_pure(c['derivedPublicKey']['compressedHex'], p_obj['canonicalMessage'].encode('utf-8'), bad_bit127.hex())[0]",
              "s_orig = int.from_bytes(sig_b[32:], 'little')",
              "bad_s = bytearray(sig_b); bad_s[32:] = (s_orig + mod.FOURQ_N).to_bytes(32, 'little')",
              "assert not mod.verify_fourq_pure(c['derivedPublicKey']['compressedHex'], p_obj['canonicalMessage'].encode('utf-8'), bad_s.hex())[0]",
              "print('PY_FOURQ_OK', c['id'])",
            ].join("; "),
          ],
          { input: bundleText, encoding: "utf8" }
        );
        expect(pyFourQOut.trim()).toBe("PY_FOURQ_OK fourq");
      } else {
        // 1. CLI MUST independently recompute RFC 9380 Q matching Rust & TS byte-for-byte
        //    and catch that our synthetic signing key differs from the drand-derived Q!
        expect(() =>
          execFileSync("python3", [pyScript, "--no-drand", "-"], {
            input: bundleText,
            encoding: "utf8",
            stdio: ["pipe", "pipe", "pipe"],
          })
        ).toThrow(new RegExp(`RFC 9380 H2C mismatch! derived=${vec.drandDerivedHex}`));

        // 2. Verify domain params, cofactor/subgroup check, and P1363 low-s ECDSA directly in Python
        const pyVerifyOut = execFileSync(
          "python3",
          [
            "-B",
            "-c",
            [
              "import importlib.util, json, sys",
              `spec = importlib.util.spec_from_file_location('ivb', ${JSON.stringify(pyScript)})`,
              "mod = importlib.util.module_from_spec(spec); spec.loader.exec_module(mod)",
              "b = json.loads(sys.stdin.read()); c = b['curve']; p_obj = b['proof']",
              "p,a,b_,n,h,gx,gy,cb,sb = mod.resolve_weierstrass_params(c['id'], c)",
              "assert mod.is_probable_prime(p) and mod.is_probable_prime(n)",
              "Q = mod.parse_sec1_point(c['derivedPublicKey']['compressedHex'], p, a, b_, cb)",
              "assert mod.ec_mul(p, a, n, Q) is None",
              "mod.verify_ecdsa_p1363(p, a, n, gx, gy, Q, sb, c['sigScheme'], p_obj['canonicalMessage'], p_obj['signatureHex'])",
              "print('PY_SIG_OK', c['id'], hex(h))",
            ].join("; "),
          ],
          { input: bundleText, encoding: "utf8" }
        );
        expect(pyVerifyOut.trim()).toBe(`PY_SIG_OK ${curveId} 0x${vec.cofactor.toString(16)}`);
      }
    }
  });
});
