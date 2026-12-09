import { describe, expect, it } from "vitest";
import {
  DAILY_BUNDLE_SCHEMA,
  SAMPLE_OFFLINE_BUNDLE_JSON,
  SPECIAL_BUNDLE_SCHEMA,
  verifyOfflineBundleJson,
} from "./offlineBundleVerify";

describe("Zero-network offline proof bundle verifier", () => {
  it("verifies the embedded live Proof #2407 bundle locally with all 6 checks passing", async () => {
    const res = await verifyOfflineBundleJson(SAMPLE_OFFLINE_BUNDLE_JSON);
    expect(res.valid).toBe(true);
    expect(res.kind).toBe("daily_curve");
    expect(res.curveId).toBe("ecdlp-36");
    expect(res.round).toBe(34628212);
    expect(res.utcDate).toBe("2026-12-08");
    expect(res.handle).toBe("lockbox");
    expect(res.isMinimalBilateral).toBe(false);
    expect(res.checks.length).toBe(6);
    expect(res.checks.every((c) => c.ok)).toBe(true);
  });

  it("verifies a minimal bilateral NDA offline bundle with zero server-assigned metadata", async () => {
    const full = JSON.parse(SAMPLE_OFFLINE_BUNDLE_JSON);
    const minimal = {
      schema: DAILY_BUNDLE_SCHEMA,
      drand: {
        round: full.drand.round,
        randomnessHex: full.drand.randomnessHex,
        signatureHex: full.drand.signatureHex,
      },
      curve: {
        id: full.curve.id,
      },
      proof: {
        handle: full.proof.handle,
        signatureHex: full.proof.signatureHex,
      },
    };
    const res = await verifyOfflineBundleJson(JSON.stringify(minimal));
    expect(res.valid).toBe(true);
    expect(res.isMinimalBilateral).toBe(true);
    expect(res.publicKeyCompressedHex).toBe(full.curve.derivedPublicKey.compressedHex);
    expect(res.canonicalMessage).toBe(full.proof.canonicalMessage);
    expect(res.checks.every((c) => c.ok)).toBe(true);
  });

  it("rejects a tampered drand BLS12-381 signature", async () => {
    const tampered = JSON.parse(SAMPLE_OFFLINE_BUNDLE_JSON);
    tampered.drand.signatureHex =
      (tampered.drand.signatureHex.startsWith("a") ? "b" : "a") +
      tampered.drand.signatureHex.slice(1);
    const res = await verifyOfflineBundleJson(JSON.stringify(tampered));
    expect(res.valid).toBe(false);
    expect(res.checks.find((c) => c.id === "drand-bls")?.ok).toBe(false);
  });

  it("rejects a non-anchor drand round", async () => {
    const tampered = JSON.parse(SAMPLE_OFFLINE_BUNDLE_JSON);
    tampered.drand.round = tampered.drand.round + 1;
    const res = await verifyOfflineBundleJson(JSON.stringify(tampered));
    expect(res.valid).toBe(false);
    expect(res.checks.find((c) => c.id === "drand-schedule")?.ok).toBe(false);
  });

  it("rejects a curve used before its activation startDate", async () => {
    const tampered = JSON.parse(SAMPLE_OFFLINE_BUNDLE_JSON);
    // mnt4-298 activates 2026-12-10; round 34628212 is 2026-12-08
    tampered.curve.id = "mnt4-298";
    tampered.proof.curveId = "mnt4-298";
    const res = await verifyOfflineBundleJson(JSON.stringify(tampered));
    expect(res.valid).toBe(false);
    expect(res.checks.find((c) => c.id === "drand-schedule")?.ok).toBe(false);
  });

  it("rejects a forged derivedPublicKey that disagrees with RFC 9380 derivation", async () => {
    const tampered = JSON.parse(SAMPLE_OFFLINE_BUNDLE_JSON);
    tampered.curve.derivedPublicKey.compressedHex = "0300f6e67874";
    const res = await verifyOfflineBundleJson(JSON.stringify(tampered));
    expect(res.valid).toBe(false);
    expect(res.checks.find((c) => c.id === "nums-pubkey")?.ok).toBe(false);
  });

  it("rejects a mismatched canonicalMessage or altered handle", async () => {
    const tamperedMsg = JSON.parse(SAMPLE_OFFLINE_BUNDLE_JSON);
    tamperedMsg.proof.canonicalMessage = "ecdlp.live|v1|ecdlp-36|34628212|other";
    const res1 = await verifyOfflineBundleJson(JSON.stringify(tamperedMsg));
    expect(res1.valid).toBe(false);
    expect(res1.checks.find((c) => c.id === "canonical-msg")?.ok).toBe(false);

    const tamperedHandle = JSON.parse(SAMPLE_OFFLINE_BUNDLE_JSON);
    tamperedHandle.proof.handle = "attacker";
    tamperedHandle.proof.canonicalMessage = "ecdlp.live|v1|ecdlp-36|34628212|attacker";
    const res2 = await verifyOfflineBundleJson(JSON.stringify(tamperedHandle));
    expect(res2.valid).toBe(false);
    expect(res2.checks.find((c) => c.id === "signature")?.ok).toBe(false);
  });

  it("rejects a high-s malleable ECDSA twin signature", async () => {
    const tampered = JSON.parse(SAMPLE_OFFLINE_BUNDLE_JSON);
    // ecdlp-36 n = 0xffff911cb; s is second 10 hex chars of 20-char r||s
    const n = 0xffff911cbn;
    const rHex = tampered.proof.signatureHex.slice(0, 10);
    const sVal = BigInt("0x" + tampered.proof.signatureHex.slice(10));
    const highS = (n - sVal).toString(16).padStart(10, "0");
    tampered.proof.signatureHex = rHex + highS;
    const res = await verifyOfflineBundleJson(JSON.stringify(tampered));
    expect(res.valid).toBe(false);
    expect(res.checks.find((c) => c.id === "signature")?.ok).toBe(false);
  });

  it("validates Vault special-key pinning and rejects forged Vault signatures/keys", async () => {
    const badVaultKey = {
      schema: SPECIAL_BUNDLE_SCHEMA,
      specialKey: { slug: "satoshi-genesis" },
      curve: {
        id: "secp256k1",
        publicKey: {
          compressedHex: "0279be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798",
        },
      },
      proof: {
        slug: "satoshi-genesis",
        handle: "auditor",
        signatureHex: "11".repeat(64),
      },
    };
    const resKey = await verifyOfflineBundleJson(JSON.stringify(badVaultKey));
    expect(resKey.valid).toBe(false);
    expect(resKey.kind).toBe("vault_special");
    expect(resKey.checks.find((c) => c.id === "vault-pubkey")?.ok).toBe(false);

    const badVaultSig = {
      schema: SPECIAL_BUNDLE_SCHEMA,
      specialKey: { slug: "satoshi-genesis" },
      curve: { id: "secp256k1" },
      proof: {
        slug: "satoshi-genesis",
        handle: "auditor",
        signatureHex: "11".repeat(64),
      },
    };
    const resSig = await verifyOfflineBundleJson(JSON.stringify(badVaultSig));
    expect(resSig.valid).toBe(false);
    expect(resSig.checks.find((c) => c.id === "vault-pubkey")?.ok).toBe(true);
    expect(resSig.checks.find((c) => c.id === "canonical-msg")?.ok).toBe(true);
    expect(resSig.checks.find((c) => c.id === "signature")?.ok).toBe(false);
  });

  it("handles malformed JSON and unknown schemas gracefully", async () => {
    const badJson = await verifyOfflineBundleJson("{not json");
    expect(badJson.valid).toBe(false);
    expect(badJson.checks[0]?.id).toBe("json");

    const badSchema = await verifyOfflineBundleJson(JSON.stringify({ schema: "unknown/v0" }));
    expect(badSchema.valid).toBe(false);
    expect(badSchema.checks[0]?.id).toBe("schema");
  });
});
