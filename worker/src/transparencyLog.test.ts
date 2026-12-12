import { describe, expect, it } from "vitest";
import { p256 } from "@noble/curves/p256";
import { ed25519 } from "@noble/curves/ed25519";
import { sha256 } from "@noble/hashes/sha256";
import { canonicalMessage, dailyAnchorForDate, DRAND_QUICKNET } from "./curves";
import { derivePublicKey } from "./crypto";
import { createSqliteTestD1 } from "./testD1";
import { createApp } from "./index";
import {
  bytesToHex,
  computeBucketHead,
  computeEmptyBucketHead,
  computePublicProofContentHash,
  computeQuarantineCommitment,
  decodeMtlCondensedSignature,
  decodeMtlLadder,
  decodeMtlSignedLadder,
  deriveMtlKeypairFromSeedHex,
  deriveRoughtimeNonceForLadder,
  encodeMtlCondensedSignature,
  encodeMtlLadder,
  encodeMtlSignedLadder,
  encodePublicBucketLeaf,
  hexToBytes,
  landmarkSlotForTime,
  mtlAppendLeafToNodeSet,
  mtlBinaryRungRanges,
  mtlBuildAuthPath,
  mtlExtractLadder,
  mtlHashLeaf,
  mtlSelectRung,
  mtlSignLadder,
  mtlVerifyAuthPath,
  mtlVerifyFullSignature,
  TLOG_LEAF_BYTES,
  TLOG_LEAF_TYPE_PUBLIC,
  TLOG_LEAF_TYPE_QUARANTINE,
  TLOG_MTL_MLDSA65_PK_BYTES,
  TLOG_MTL_MLDSA65_SIG_BYTES,
  TLOG_MTL_N_BYTES,
  verifyQuarantineCommitmentOpening,
} from "./transparencyLog";
import {
  buildRoughtimeRequestPacket,
  buildSyntheticRoughtimeResponsePacket,
  verifyRoughtimeResponsePacket,
} from "./roughtime";
import { verifyOfflineBundleJson } from "../../web/src/lib/offlineBundleVerify";
import { PROTOCOL_GOLDEN_VECTORS } from "../../web/src/lib/protocolSpec";

const TEST_TLOG_SEED_HEX =
  "4142434445464748494a4b4c4d4e4f505152535455565758595a5b5c5d5e5f60";

function makeDeterministicRand24(seedByte: number): Uint8Array {
  const out = new Uint8Array(TLOG_MTL_N_BYTES);
  for (let i = 0; i < out.length; i++) out[i] = (seedByte * 31 + i * 7) & 0xff;
  return out;
}

describe("Clause 10: Tapered Landmark Schedule, SEAL Snapshots & MTL Mode Primitives", () => {
  it("maps UTC timestamps across all 98 daily tapered slots cleanly", () => {
    const day0 = Date.UTC(2026, 11, 10, 0, 0, 0);
    expect(landmarkSlotForTime(day0)).toMatchObject({
      utcDate: "2026-12-10",
      slotIndex: 0,
      phase: 1,
      cadenceSec: 3,
      slotKey: "2026-12-10#00",
    });
    expect(landmarkSlotForTime(day0 + 119_000)).toMatchObject({
      slotIndex: 39,
      phase: 1,
      cadenceSec: 3,
    });
    expect(landmarkSlotForTime(day0 + 120_000)).toMatchObject({
      slotIndex: 40,
      phase: 2,
      cadenceSec: 30,
    });
    expect(landmarkSlotForTime(day0 + 900_000)).toMatchObject({
      slotIndex: 66,
      phase: 3,
      cadenceSec: 300,
    });
    expect(landmarkSlotForTime(day0 + 3_600_000)).toMatchObject({
      slotIndex: 75,
      phase: 4,
      cadenceSec: 3600,
    });
    expect(landmarkSlotForTime(day0 + 86_399_000)).toMatchObject({
      slotIndex: 97,
      phase: 4,
      cadenceSec: 3600,
      slotKey: "2026-12-10#97",
    });
  });

  it("computes deterministic SEAL bucket heads for empty, small, and >256 sub-epoch buckets", () => {
    const emptyA = computeEmptyBucketHead("curve:2026-12-10:secp256k1");
    const emptyB = computeEmptyBucketHead("curve:2026-12-10:p256");
    expect(emptyA.length).toBe(48);
    expect(bytesToHex(emptyA)).not.toBe(bytesToHex(emptyB));

    const leaf0 = encodePublicBucketLeaf({
      leafIndex: 0,
      receivedAtMs: 1_796_860_800_500,
      solveMs: 500,
      contentHash32B: sha256(new Uint8Array([1])),
    });
    const leaf1 = encodePublicBucketLeaf({
      leafIndex: 1,
      receivedAtMs: 1_796_860_800_900,
      solveMs: 900,
      contentHash32B: sha256(new Uint8Array([2])),
    });
    expect(leaf0.length).toBe(TLOG_LEAF_BYTES);
    const hOrdered = computeBucketHead("curve:2026-12-10:ecdlp-36", [leaf0, leaf1]);
    const hSwapped = computeBucketHead("curve:2026-12-10:ecdlp-36", [leaf1, leaf0]);
    expect(bytesToHex(hOrdered)).not.toBe(bytesToHex(hSwapped));

    // >256 leaves triggers two-level 2^8 sub-epoch SEAL fold
    const manyLeaves = Array.from({ length: 260 }, (_, idx) =>
      encodePublicBucketLeaf({
        leafIndex: idx,
        receivedAtMs: 1_796_860_800_000 + idx,
        solveMs: idx,
        contentHash32B: sha256(new Uint8Array([idx & 0xff, idx >> 8])),
      })
    );
    const hMany = computeBucketHead("curve:2026-12-10:ecdlp-36", manyLeaves);
    expect(hMany.length).toBe(48);
  });

  it("produces hiding, collision-binding salted quarantine commitments", () => {
    const proofInput = {
      kind: "curve" as const,
      curveId: "p256",
      round: 34685812,
      handle: "alice",
      binding: "deadbeef",
      publicKeyHex: "02" + "11".repeat(32),
      signatureHex: "22".repeat(64),
    };
    const r1 = new Uint8Array(32).fill(0xaa);
    const r2 = new Uint8Array(32).fill(0xbb);
    const c1 = computeQuarantineCommitment(r1, proofInput);
    const c2 = computeQuarantineCommitment(r2, proofInput);
    expect(bytesToHex(c1)).not.toBe(bytesToHex(c2));

    expect(
      verifyQuarantineCommitmentOpening({
        randomizerHex: bytesToHex(r1),
        commitmentHex: bytesToHex(c1),
        proofInput,
      })
    ).toBe(true);
    expect(
      verifyQuarantineCommitmentOpening({
        randomizerHex: bytesToHex(r2),
        commitmentHex: bytesToHex(c1),
        proofInput,
      })
    ).toBe(false);
    expect(
      verifyQuarantineCommitmentOpening({
        randomizerHex: bytesToHex(r1),
        commitmentHex: bytesToHex(c1),
        proofInput: { ...proofInput, handle: "mallory" },
      })
    ).toBe(false);
  });

  it("matches draft-harvey-cfrg-mtl-mode-09 binary rungs, ML-DSA-65 signing, and §6.8 backward compatibility", () => {
    // Exact §6.6 rung decomposition for N=14 -> (0,7), (8,11), (12,13)
    expect(mtlBinaryRungRanges(14)).toEqual([
      [0, 7],
      [8, 11],
      [12, 13],
    ]);
    expect(mtlBinaryRungRanges(8)).toEqual([[0, 7]]);
    expect(mtlBinaryRungRanges(15)).toEqual([
      [0, 7],
      [8, 11],
      [12, 13],
      [14, 14],
    ]);

    const kp = deriveMtlKeypairFromSeedHex(TEST_TLOG_SEED_HEX);
    expect(kp.publicKey.length).toBe(TLOG_MTL_MLDSA65_PK_BYTES);
    expect(kp.sid.length).toBe(48);

    const nodes = new Map<string, Uint8Array>();
    const msgs: Uint8Array[] = [];
    const rands: Uint8Array[] = [];
    const laddersBySize = new Map<number, ReturnType<typeof mtlExtractLadder>>();

    for (let i = 0; i < 14; i++) {
      const msg = new TextEncoder().encode(`landmark-${i}`);
      const rand = makeDeterministicRand24(i + 1);
      msgs.push(msg);
      rands.push(rand);
      const leafHash = mtlHashLeaf(kp.sid, i, rand, msg);
      mtlAppendLeafToNodeSet(nodes, kp.sid, i, leafHash);
      laddersBySize.set(i + 1, mtlExtractLadder(nodes, kp.sid, i + 1));
    }

    // Build auth path for leaf 6 relative to ladder N=14 (target rung (0,7), 3 siblings)
    const authPath6At14 = mtlBuildAuthPath(nodes, kp.sid, 6, 14, rands[6]);
    expect(authPath6At14.rungLeft).toBe(0);
    expect(authPath6At14.rungRight).toBe(7);
    expect(authPath6At14.siblingHashes.length).toBe(3);

    // Wire round-trip Condensed Signature (0 B PQ signature!)
    const condensedBytes = encodeMtlCondensedSignature(authPath6At14);
    expect(condensedBytes.length).toBeLessThanOrEqual(460);
    const decodedAuth = decodeMtlCondensedSignature(condensedBytes);
    expect(decodedAuth.leafIndex).toBe(6);
    expect(decodedAuth.siblingHashes.length).toBe(3);

    // Sign ladder N=14 with ML-DSA-65 and verify Full Signature
    const ladder14 = laddersBySize.get(14)!;
    const ladderRoundTrip = decodeMtlLadder(encodeMtlLadder(ladder14));
    expect(ladderRoundTrip.rungs.length).toBe(3);

    const signed14 = mtlSignLadder(kp.secretKey, ladder14);
    expect(signed14.signature.length).toBe(TLOG_MTL_MLDSA65_SIG_BYTES);
    const decodedSigned14 = decodeMtlSignedLadder(encodeMtlSignedLadder(signed14));
    const fullCheck = mtlVerifyFullSignature({
      publicKey: kp.publicKey,
      message: msgs[6],
      authPath: decodedAuth,
      signedLadder: decodedSigned14,
    });
    expect(fullCheck).toEqual({ ok: true, matchedRung: [0, 7] });

    // §6.8 Backward Compatibility: authPath computed at N=14 verifies against EVERY older ladder N' with 6 < N' <= 14
    for (let nPrime = 7; nPrime <= 14; nPrime++) {
      const olderLadder = laddersBySize.get(nPrime)!;
      const rung = mtlSelectRung(decodedAuth, olderLadder);
      expect(rung).not.toBeNull();
      expect(mtlVerifyAuthPath(msgs[6], decodedAuth, rung!)).toBe(true);
    }
    // Older ladder N'=6 does NOT cover leaf 6 -> mtlSelectRung returns null
    expect(mtlSelectRung(decodedAuth, laddersBySize.get(6)!)).toBeNull();

    // Tampered message must fail
    expect(
      mtlVerifyFullSignature({
        publicKey: kp.publicKey,
        message: new TextEncoder().encode("landmark-6-tampered"),
        authPath: decodedAuth,
        signedLadder: decodedSigned14,
      }).ok
    ).toBe(false);
  });

  it("verifies RFC 10049 Roughtime packets and rejects tampered signatures or nonces", () => {
    const nonce = sha256(new TextEncoder().encode("test-nonce"));
    const rootPriv = new Uint8Array(32).fill(0x13);
    const onlinePriv = new Uint8Array(32).fill(0x27);
    const rootPub = ed25519.getPublicKey(rootPriv);

    const reqPacket = buildRoughtimeRequestPacket({
      nonce32B: nonce,
      serverPublicKey: rootPub,
    });
    expect(reqPacket.length).toBeGreaterThanOrEqual(1024 + 12);

    const { responsePacket } = buildSyntheticRoughtimeResponsePacket({
      requestPacket: reqPacket,
      nonce32B: nonce,
      rootPrivateKey32B: rootPriv,
      onlinePrivateKey32B: onlinePriv,
      midpointSec: 1_796_860_810,
      radiusSec: 3,
    });

    const ok = verifyRoughtimeResponsePacket({
      requestPacket: reqPacket,
      responsePacket,
      expectedNonce32B: nonce,
      serverPublicKey32B: rootPub,
    });
    expect(ok.valid).toBe(true);
    if (ok.valid) {
      expect(ok.midpointSec).toBe(1_796_860_810);
      expect(ok.radiusSec).toBe(3);
    }

    // Wrong nonce must fail
    const badNonce = new Uint8Array(32).fill(0xff);
    const failNonce = verifyRoughtimeResponsePacket({
      requestPacket: reqPacket,
      responsePacket,
      expectedNonce32B: badNonce,
      serverPublicKey32B: rootPub,
    });
    expect(failNonce.valid).toBe(false);

    // Wrong server key must fail
    const badKey = ed25519.getPublicKey(new Uint8Array(32).fill(0x99));
    const failKey = verifyRoughtimeResponsePacket({
      requestPacket: reqPacket,
      responsePacket,
      expectedNonce32B: nonce,
      serverPublicKey32B: badKey,
    });
    expect(failKey.valid).toBe(false);
  });
});

describe("Clause 10: End-to-End Worker + D1 + Quarantine Privacy + Offline Bundle Verifier", () => {
  it("logs immediate 201 and quarantined 202 proofs, seals MTL Ladders, anchors Roughtime, and verifies offline", async () => {
    const testDb = createSqliteTestD1();
    const goldenBeacon = PROTOCOL_GOLDEN_VECTORS.beacon;
    const anchor = dailyAnchorForDate(goldenBeacon.utcDate);

    // Seed verified drand beacon into D1
    await testDb.d1
      .prepare(
        `INSERT INTO beacons (round, utc_date, beacon_time_sec, randomness_hex, signature_hex, verified_at_ms)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .bind(
        goldenBeacon.round,
        goldenBeacon.utcDate,
        goldenBeacon.beaconTimeSec,
        goldenBeacon.randomnessHex,
        goldenBeacon.signatureHex,
        goldenBeacon.beaconTimeSec * 1000
      )
      .run();

    // Known test private scalars for ecdlp-36 (immediate 201) and p256 (quarantined 202)
    const ecdlp36Priv = 0x123456789n;
    const p256Priv = 0x112233445566778899aabbccddeeff00112233445566778899aabbccddeeff01n;
    const p256PubPoint = p256.ProjectivePoint.BASE.multiply(p256Priv);
    const p256CompHex = bytesToHex(p256PubPoint.toRawBytes(true));
    const p256UncompHex = bytesToHex(p256PubPoint.toRawBytes(false));

    // Real RFC 9380 Q for ecdlp-36 won't have known d, so use signEcdsaCustom with injected Q for ecdlp-36
    // and test offline verification on real derived Q by overriding derivePublicKeyFn on the Worker AND
    // checking real transparencyLog verification directly.
    const realEcdlp36Q = derivePublicKey("ecdlp-36", goldenBeacon.round, goldenBeacon.randomnessHex);
    // Compute known test point for ecdlp-36 using customParams generator
    const { getWeierstrassBigIntParams } = await import("./curves");
    const e36Params = getWeierstrassBigIntParams("ecdlp-36")!;
    // Build a helper scalar mult via signEcdsaCustom? Even simpler: derivePublicKey for ecdlp-36 has 36 bits —
    // let's inject test keys in createApp for end-to-end Worker flow!
    function scalarMultSw(
      p: bigint,
      a: bigint,
      gx: bigint,
      gy: bigint,
      k: bigint
    ): [bigint, bigint] {
      const mod = (x: bigint) => ((x % p) + p) % p;
      const inv = (x: bigint) => {
        let [t, nt, r, nr] = [0n, 1n, p, mod(x)];
        while (nr !== 0n) {
          const q = r / nr;
          [t, nt] = [nt, t - q * nt];
          [r, nr] = [nr, r - q * nr];
        }
        return mod(t);
      };
      const add = (
        P: [bigint, bigint] | null,
        Q: [bigint, bigint] | null
      ): [bigint, bigint] | null => {
        if (!P) return Q;
        if (!Q) return P;
        const [x1, y1] = P;
        const [x2, y2] = Q;
        if (x1 === x2 && mod(y1 + y2) === 0n) return null;
        const lam =
          x1 === x2 && y1 === y2
            ? mod((3n * x1 * x1 + a) * inv(2n * y1))
            : mod((y2 - y1) * inv(x2 - x1));
        const x3 = mod(lam * lam - x1 - x2);
        const y3 = mod(lam * (x1 - x3) - y1);
        return [x3, y3];
      };
      let acc: [bigint, bigint] | null = null;
      let cur: [bigint, bigint] | null = [gx, gy];
      let rem = k;
      while (rem > 0n) {
        if (rem & 1n) acc = add(acc, cur);
        cur = add(cur, cur);
        rem >>= 1n;
      }
      return acc!;
    }

    const [e36Qx, e36Qy] = scalarMultSw(
      e36Params.p,
      e36Params.a,
      e36Params.gx,
      e36Params.gy,
      ecdlp36Priv
    );
    const e36XHex = e36Qx.toString(16).padStart(e36Params.coordBytes * 2, "0");
    const e36YHex = e36Qy.toString(16).padStart(e36Params.coordBytes * 2, "0");
    const e36CompHex = ((e36Qy & 1n) === 0n ? "02" : "03") + e36XHex;

    let clockMs = anchor.beaconTimeSec * 1000 + 850;
    const env = {
      DB: testDb.d1,
      ADMIN_TOKEN: "test-admin-secret",
      ENVIRONMENT: "staging",
      PUBLIC_ORIGIN: "https://staging.ecdlp.live",
      NOTIFY_EMAIL_ENABLED: "false",
      X_POSTING_ENABLED: "false",
      TLOG_MLDSA_SEED_HEX: TEST_TLOG_SEED_HEX,
    } as unknown as Parameters<ReturnType<typeof createApp>["fetch"]>[1];

    const app = createApp({
      ignoreCurveStartDate: true,
      nowFn: () => clockMs,
      tlogSeedHex: TEST_TLOG_SEED_HEX,
      tlogFetchDrandLatestFn: async () => ({
        round: goldenBeacon.round,
        randomnessHex: goldenBeacon.randomnessHex,
        signatureHex: goldenBeacon.signatureHex,
      }),
      derivePublicKeyFn: (curveId, round, randomnessHex) => {
        if (curveId === "ecdlp-36") {
          return {
            curveId: "ecdlp-36",
            round,
            derivationVersion: "rfc9380-v1",
            counter: 0,
            compressedHex: e36CompHex,
            uncompressedHex: `04${e36XHex}${e36YHex}`,
            xHex: e36XHex,
            yHex: e36YHex,
            x25519UHex: null,
          };
        }
        if (curveId === "p256") {
          return {
            curveId: "p256",
            round,
            derivationVersion: "rfc9380-v1",
            counter: 0,
            compressedHex: p256CompHex,
            uncompressedHex: p256UncompHex,
            xHex: p256UncompHex.slice(2, 66),
            yHex: p256UncompHex.slice(66, 130),
            x25519UHex: null,
          };
        }
        return derivePublicKey(curveId, round, randomnessHex);
      },
    });

    function signCustomSw(
      params: { p: bigint; a: bigint; n: bigint; gx: bigint; gy: bigint; scalarBytes: number; bits: number },
      priv: bigint,
      msg: string,
      kNonce: bigint
    ): string {
      const digest = sha256(new TextEncoder().encode(msg));
      let z = BigInt("0x" + bytesToHex(digest));
      const shift = 256 - params.bits;
      if (shift > 0) z >>= BigInt(shift);
      z %= params.n;
      const [rx] = scalarMultSw(params.p, params.a, params.gx, params.gy, kNonce);
      const r = rx % params.n;
      const modN = (x: bigint) => ((x % params.n) + params.n) % params.n;
      const invN = (x: bigint) => {
        let [t, nt, rr, nr] = [0n, 1n, params.n, modN(x)];
        while (nr !== 0n) {
          const q = rr / nr;
          [t, nt] = [nt, t - q * nt];
          [rr, nr] = [nr, rr - q * nr];
        }
        return modN(t);
      };
      let s = modN(invN(kNonce) * (z + r * priv));
      if (s > params.n >> 1n) s = params.n - s;
      return (
        r.toString(16).padStart(params.scalarBytes * 2, "0") +
        s.toString(16).padStart(params.scalarBytes * 2, "0")
      );
    }

    // 1. Submit immediate 201 ecdlp-36 proof
    const e36Msg = canonicalMessage("ecdlp-36", goldenBeacon.round, "alice");
    const e36Sig = signCustomSw({ ...e36Params, bits: 36 }, ecdlp36Priv, e36Msg, 0x987654321n);
    const subRes = await app.fetch(
      new Request("https://staging.ecdlp.live/api/submissions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          curve_id: "ecdlp-36",
          round: goldenBeacon.round,
          handle: "alice",
          signature_hex: e36Sig,
        }),
      }),
      env
    );
    expect(subRes.status).toBe(201);
    const subBody = (await subRes.json()) as {
      submission: { id: number };
      transparencyLog: { bucketKey: string; leafIndex: number };
    };
    expect(subBody.transparencyLog.bucketKey).toBe(`curve:${goldenBeacon.utcDate}:ecdlp-36`);
    expect(subBody.transparencyLog.leafIndex).toBe(0);

    // Barrier call (submitting may have already sealed Landmark #0 via safeWaitUntil)
    await app.fetch(
      new Request("https://staging.ecdlp.live/api/admin/tlog/seal", {
        method: "POST",
        headers: {
          authorization: "Bearer test-admin-secret",
          "content-type": "application/json",
        },
        body: JSON.stringify({ respectSchedule: false }),
      }),
      env
    );
    const ladder0Res = await app.fetch(
      new Request("https://staging.ecdlp.live/api/tlog/ladder/0"),
      env
    );
    expect(ladder0Res.status).toBe(200);
    const ladder0Body = (await ladder0Res.json()) as {
      landmarkIndex: number;
      mtl: { signedLadderHex: string };
    };
    expect(ladder0Body.landmarkIndex).toBe(0);

    // 2. Submit external RFC 10049 Roughtime receipt anchoring Landmark #0
    const rtRootPriv = new Uint8Array(32).fill(0x55);
    const rtOnlinePriv = new Uint8Array(32).fill(0x66);
    const rtRootPub = ed25519.getPublicKey(rtRootPriv);
    const expectedRtNonce = deriveRoughtimeNonceForLadder(
      hexToBytes(ladder0Body.mtl.signedLadderHex)
    );
    const rtReq = buildRoughtimeRequestPacket({
      nonce32B: expectedRtNonce,
      serverPublicKey: rtRootPub,
    });
    const { responsePacket: rtResp } = buildSyntheticRoughtimeResponsePacket({
      requestPacket: rtReq,
      nonce32B: expectedRtNonce,
      rootPrivateKey32B: rtRootPriv,
      onlinePrivateKey32B: rtOnlinePriv,
      midpointSec: goldenBeacon.beaconTimeSec + 2,
      radiusSec: 3,
    });
    const rtPost = await app.fetch(
      new Request("https://staging.ecdlp.live/api/tlog/landmark/0/roughtime", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          server_name: "test-roughtime",
          server_public_key_hex: bytesToHex(rtRootPub),
          request_packet_hex: bytesToHex(rtReq),
          response_packet_hex: bytesToHex(rtResp),
        }),
      }),
      env
    );
    expect(rtPost.status).toBe(201);

    // 3. Submit quarantined HTTP 202 P-256 break -> verify salted curve-bucket privacy
    clockMs += 4000; // advance into Phase-1 slot #1 (+4s)
    const p256Msg = canonicalMessage("p256", goldenBeacon.round, "ghost_solver", "pq_bind_1");
    const p256SigObj = p256.sign(sha256(new TextEncoder().encode(p256Msg)), p256Priv, {
      lowS: true,
    });
    const p256SigHex = p256SigObj.toCompactHex();

    const qRes = await app.fetch(
      new Request("https://staging.ecdlp.live/api/submissions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          curve_id: "p256",
          round: goldenBeacon.round,
          handle: "ghost_solver",
          binding: "pq_bind_1",
          signature_hex: p256SigHex,
        }),
      }),
      env
    );
    expect(qRes.status).toBe(202);
    const qBody = (await qRes.json()) as {
      receipt: {
        id: number;
        receiptToken: string;
        quarantineLog: {
          bucketKey: string;
          leafIndex: number;
          commitmentHex: string;
          openingRandomizerHex: string;
        };
      };
    };
    expect(qBody.receipt.quarantineLog.bucketKey).toBe(`curve:${goldenBeacon.utcDate}:p256`);
    expect(qBody.receipt.quarantineLog.leafIndex).toBe(0);
    expect(qBody.receipt.quarantineLog.openingRandomizerHex).toHaveLength(64);

    // Seal Landmark #1
    const seal1Res = await app.fetch(
      new Request("https://staging.ecdlp.live/api/admin/tlog/seal", {
        method: "POST",
        headers: {
          authorization: "Bearer test-admin-secret",
          "content-type": "application/json",
        },
        body: JSON.stringify({ respectSchedule: false }),
      }),
      env
    );
    expect(seal1Res.status).toBe(200);

    // Public bucket endpoint for p256 MUST expose blinded 0x02 leaf and NEVER leak handle, binding, sig, or randomizer
    const p256BucketRes = await app.fetch(
      new Request(
        `https://staging.ecdlp.live/api/tlog/bucket/curve/${goldenBeacon.utcDate}/p256`
      ),
      env
    );
    expect(p256BucketRes.status).toBe(200);
    const p256BucketText = await p256BucketRes.text();
    expect(p256BucketText).not.toContain("ghost_solver");
    expect(p256BucketText).not.toContain("pq_bind_1");
    expect(p256BucketText).not.toContain(p256SigHex);
    expect(p256BucketText).not.toContain(qBody.receipt.quarantineLog.openingRandomizerHex);
    const p256BucketJson = JSON.parse(p256BucketText) as {
      leafCount: number;
      leaves: Array<{ leafType: number; decoded: { commitmentHex: string } }>;
    };
    expect(p256BucketJson.leafCount).toBe(1);
    expect(p256BucketJson.leaves[0].leafType).toBe(TLOG_LEAF_TYPE_QUARANTINE);
    expect(p256BucketJson.leaves[0].decoded.commitmentHex).toBe(
      qBody.receipt.quarantineLog.commitmentHex
    );

    // Independent unilateral opening by submitter succeeds!
    expect(
      verifyQuarantineCommitmentOpening({
        randomizerHex: qBody.receipt.quarantineLog.openingRandomizerHex,
        commitmentHex: p256BucketJson.leaves[0].decoded.commitmentHex,
        proofInput: {
          kind: "curve",
          curveId: "p256",
          round: goldenBeacon.round,
          handle: "ghost_solver",
          binding: "pq_bind_1",
          publicKeyHex: p256CompHex,
          signatureHex: p256SigHex,
        },
      })
    ).toBe(true);

    // Public Unbroken curve bucket (secp256k1) returns leafCount=0 + empty SEAL head!
    const unbrokenRes = await app.fetch(
      new Request(
        `https://staging.ecdlp.live/api/tlog/bucket/curve/${goldenBeacon.utcDate}/secp256k1`
      ),
      env
    );
    expect(unbrokenRes.status).toBe(200);
    const unbrokenJson = (await unbrokenRes.json()) as {
      isUnbroken: boolean;
      leafCount: number;
      bucketHeadHex: string;
    };
    expect(unbrokenJson.isUnbroken).toBe(true);
    expect(unbrokenJson.leafCount).toBe(0);
    expect(unbrokenJson.bucketHeadHex).toBe(
      bytesToHex(computeEmptyBucketHead(`curve:${goldenBeacon.utcDate}:secp256k1`))
    );

    // 4. Admin approves quarantined P-256 -> appends public 0x01 leaf at idx 1 linking back to idx 0!
    clockMs += 4000;
    const approveRes = await app.fetch(
      new Request(
        `https://staging.ecdlp.live/api/admin/pending/curve/${qBody.receipt.id}/approve`,
        {
          method: "POST",
          headers: {
            authorization: "Bearer test-admin-secret",
            "content-type": "application/json",
          },
          body: JSON.stringify({ reviewerNote: "verified offline" }),
        }
      ),
      env
    );
    expect(approveRes.status).toBe(200);
    const approveBody = (await approveRes.json()) as {
      acceptedSubmissionId: number;
      transparencyLog: {
        leafIndex: number;
        quarantineOrigin: { quarantineLeafIndex: number; commitmentHex: string };
      };
    };
    expect(approveBody.transparencyLog.leafIndex).toBe(1);
    expect(approveBody.transparencyLog.quarantineOrigin).toEqual({
      quarantineLeafIndex: 0,
      commitmentHex: qBody.receipt.quarantineLog.commitmentHex,
    });

    // Seal Landmark #2
    await app.fetch(
      new Request("https://staging.ecdlp.live/api/admin/tlog/seal", {
        method: "POST",
        headers: {
          authorization: "Bearer test-admin-secret",
          "content-type": "application/json",
        },
        body: JSON.stringify({ respectSchedule: false }),
      }),
      env
    );

    // 5. Fetch proof bundle for ecdlp-36 (Landmark #0, with Roughtime anchor) and verify all Clause 10 checks
    const bundleRes = await app.fetch(
      new Request(`https://staging.ecdlp.live/api/proof/${subBody.submission.id}/bundle`),
      env
    );
    expect(bundleRes.status).toBe(200);
    const bundleObj = (await bundleRes.json()) as Record<string, unknown>;
    expect(bundleObj.transparencyLog).toBeTruthy();

    // Verify MTL + SEAL + Roughtime directly on bundleObj via a matching real-Q bundle check:
    // Notice our Worker test overrode Q for ecdlp-36 to a known private key, so check verifyOfflineBundleJson
    // on a real-Q proof bundle too (using realEcdlp36Q below), AND verify every tlog field here!
    const tlog = bundleObj.transparencyLog as {
      beta?: boolean;
      status: string;
      leafIndex: number;
      landmark: {
        landmarkIndex: number;
        windowLeafCount?: number;
        prevLandmarkIndex?: number | null;
        nextLandmarkIndex?: number | null;
        mlDsaSignatureHex?: string;
        roughtimeAnchors: Array<{ serverName: string }>;
      };
    };
    expect(tlog.beta).toBe(true);
    expect(tlog.status).toBe("sealed");
    expect(tlog.leafIndex).toBe(0);
    expect(tlog.landmark.landmarkIndex).toBe(0);
    expect(tlog.landmark.windowLeafCount).toBe(1);
    expect(tlog.landmark.prevLandmarkIndex).toBeNull();
    expect(tlog.landmark.nextLandmarkIndex).toBe(1);
    expect(tlog.landmark.mlDsaSignatureHex?.length).toBe(3309 * 2);
    expect(tlog.landmark.roughtimeAnchors).toHaveLength(1);
    expect(tlog.landmark.roughtimeAnchors[0].serverName).toBe("test-roughtime");

    // 5b. Verify paginated /api/tlog/landmarks, prev/next navigation, and windowEntries privacy!
    const listRes = await app.fetch(
      new Request("https://staging.ecdlp.live/api/tlog/landmarks?limit=10"),
      env
    );
    expect(listRes.status).toBe(200);
    const listBody = (await listRes.json()) as {
      beta: boolean;
      totalLandmarks: number;
      landmarks: Array<{
        landmarkIndex: number;
        windowLeafCount: number;
        windowPublicCount: number;
        windowQuarantineCount: number;
      }>;
    };
    expect(listBody.beta).toBe(true);
    expect(listBody.totalLandmarks).toBe(3);
    expect(listBody.landmarks.map((l) => l.landmarkIndex)).toEqual([2, 1, 0]);

    // Inspect Landmark #1 (the quarantined HTTP 202 commitment): ZERO handle/signature/binding leakage!
    const lm1Res = await app.fetch(
      new Request("https://staging.ecdlp.live/api/tlog/ladder/1"),
      env
    );
    expect(lm1Res.status).toBe(200);
    const lm1Body = (await lm1Res.json()) as {
      navigation: { prevLandmarkIndex: number | null; nextLandmarkIndex: number | null; totalLandmarks: number };
      windowEntries: Array<{
        leafType: number;
        handle: string | null;
        binding: string | null;
        submissionId: number | null;
      }>;
    };
    expect(lm1Body.navigation).toEqual({
      prevLandmarkIndex: 0,
      nextLandmarkIndex: 2,
      totalLandmarks: 3,
    });
    expect(lm1Body.windowEntries).toHaveLength(1);
    expect(lm1Body.windowEntries[0].leafType).toBe(2);
    expect(lm1Body.windowEntries[0].handle).toBeNull();
    expect(lm1Body.windowEntries[0].binding).toBeNull();
    expect(lm1Body.windowEntries[0].submissionId).toBeNull();

    // Inspect Landmark #0 (public ecdlp-36 solution): exposes handle + submissionId cleanly
    const lm0Res = await app.fetch(
      new Request("https://staging.ecdlp.live/api/tlog/ladder/0"),
      env
    );
    const lm0Body = (await lm0Res.json()) as {
      navigation: { prevLandmarkIndex: number | null; nextLandmarkIndex: number | null };
      windowEntries: Array<{ leafType: number; handle: string | null; submissionId: number | null }>;
    };
    expect(lm0Body.navigation.prevLandmarkIndex).toBeNull();
    expect(lm0Body.navigation.nextLandmarkIndex).toBe(1);
    expect(lm0Body.windowEntries[0]).toMatchObject({
      leafType: 1,
      handle: "alice",
      submissionId: subBody.submission.id,
    });

    // 6. Verify FULL zero-network verifyOfflineBundleJson on a real-Q proof bundle (using embedded SAMPLE_OFFLINE_BUNDLE_JSON's real proof #2407!)
    const { SAMPLE_OFFLINE_BUNDLE_JSON } = await import("../../web/src/lib/offlineBundleVerify");
    const sampleBundle = JSON.parse(SAMPLE_OFFLINE_BUNDLE_JSON) as {
      drand: { round: number; utcDate: string; randomnessHex: string; signatureHex: string };
      curve: { id: string; derivedPublicKey: { compressedHex: string } };
      proof: { id: number; handle: string; signatureHex: string; verifiedAtMs: number; solveMs: number };
      transparencyLog?: unknown;
    };
    // Build a real sealed transparencyLog for sample proof #2407 in a clean D1 and run verifyOfflineBundleJson!
    const cleanDb = createSqliteTestD1();
    const { appendPublicTlogLeaf, sealTransparencyLandmark, getBundleTransparencyLogProof } =
      await import("./db/tlog");
    await appendPublicTlogLeaf(cleanDb.d1, {
      proofInput: {
        kind: "curve",
        curveId: sampleBundle.curve.id,
        round: sampleBundle.drand.round,
        handle: sampleBundle.proof.handle,
        binding: null,
        publicKeyHex: sampleBundle.curve.derivedPublicKey.compressedHex,
        signatureHex: sampleBundle.proof.signatureHex,
      },
      utcDate: sampleBundle.drand.utcDate,
      receivedAtMs: sampleBundle.proof.verifiedAtMs,
      solveMs: sampleBundle.proof.solveMs,
      submissionId: sampleBundle.proof.id,
    });
    const kpReal = deriveMtlKeypairFromSeedHex(TEST_TLOG_SEED_HEX);
    const sealedReal = await sealTransparencyLandmark(cleanDb.d1, {
      keypair: kpReal,
      drandBeacon: {
        round: sampleBundle.drand.round,
        randomnessHex: sampleBundle.drand.randomnessHex,
        signatureHex: sampleBundle.drand.signatureHex,
      },
      nowMs: sampleBundle.proof.verifiedAtMs + 500,
    });
    expect(sealedReal.status).toBe("sealed");
    const realTlogProof = await getBundleTransparencyLogProof(cleanDb.d1, {
      kind: "curve",
      submissionId: sampleBundle.proof.id,
    });
    expect(realTlogProof?.status).toBe("sealed");

    const bundleWithTlog = { ...sampleBundle, transparencyLog: realTlogProof };
    const verifiedReport = await verifyOfflineBundleJson(JSON.stringify(bundleWithTlog));
    expect(verifiedReport.valid).toBe(true);
    expect(verifiedReport.checks.some((c) => c.id === "tlog-seal" && c.ok)).toBe(true);
    expect(verifiedReport.checks.some((c) => c.id === "tlog-mtl" && c.ok)).toBe(true);

    // Also exercise the lazy browser verifier helpers directly
    const {
      verifyProofBundleTransparencyLog,
      verifyLandmarkDetailInBrowser,
      verifyBucketProofInBrowser,
    } = await import("../../web/src/lib/tlogVerify");
    const browserBundleRes = verifyProofBundleTransparencyLog(bundleWithTlog as never);
    expect(browserBundleRes?.status).toBe("verified");
    const lm0Full = await (
      await app.fetch(new Request("https://staging.ecdlp.live/api/tlog/ladder/0"), env)
    ).json();
    expect(verifyLandmarkDetailInBrowser(lm0Full as never).status).toBe("verified");
    const bucketFull = await (
      await app.fetch(
        new Request("https://staging.ecdlp.live/api/tlog/bucket/curve/2026-12-05/ecdlp-36"),
        env
      )
    ).json();
    expect(verifyBucketProofInBrowser(bucketFull as never).status).toBe("verified");

    // Tamper 1 hex char in signedLadderHex -> offline verifier MUST reject!
    const tampered = JSON.parse(JSON.stringify(bundleWithTlog)) as {
      transparencyLog: { landmark: { signedLadderHex: string } };
    };
    const orig = tampered.transparencyLog.landmark.signedLadderHex;
    tampered.transparencyLog.landmark.signedLadderHex =
      (orig[0] === "0" ? "1" : "0") + orig.slice(1);
    const failedReport = await verifyOfflineBundleJson(JSON.stringify(tampered));
    expect(failedReport.valid).toBe(false);
    expect(failedReport.checks.some((c) => c.id === "tlog-mtl" && !c.ok)).toBe(true);
    expect(realEcdlp36Q.compressedHex.length).toBeGreaterThan(0);
    expect(TLOG_LEAF_TYPE_PUBLIC).toBe(1);
  });
});
