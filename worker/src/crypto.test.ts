import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { p256 } from "@noble/curves/p256";
import { p384 } from "@noble/curves/p384";
import { secp256k1 } from "@noble/curves/secp256k1";
import { sha256 } from "@noble/hashes/sha256";
import { sha384 } from "@noble/hashes/sha512";
import { bytesToHex } from "@noble/hashes/utils";
import {
  ALL_CURVES,
  dailyAnchorForDate,
  roundToUtcDateAnchor,
  validateHandle,
} from "./curves";
import {
  derivePublicKey,
  verifyChallengeSignature,
  verifyDrandQuicknetBeacon,
} from "./crypto";
import {
  initSync,
  derive_pubkey_json,
  verify_signature_json,
  WasmRhoSession,
} from "../../web/src/wasm/ecdlp_wasm.js";

const wasmBytes = fs.readFileSync(
  path.resolve(__dirname, "../../web/src/wasm/ecdlp_wasm_bg.wasm")
);
initSync({ module: wasmBytes });

const LIVE_BEACON_2026_12_05 = {
  round: 34541812,
  utcDate: "2026-12-05",
  randomnessHex:
    "19eea97251b48b310fa7895c4940c17507d52c0b3a5a03f99a0627fe9a10de1e",
  signatureHex:
    "b46ce4d926e628e81aba6772c633bf011ba6046e4bec609302141b8cd3906764b44ab0e212fa56e900baf021256b2e14",
};

describe("drand quicknet daily anchor & BLS12-381 verification", () => {
  it("maps 2026-12-05 UTC midnight to exact quicknet round 34541812", () => {
    const anchor = dailyAnchorForDate("2026-12-05");
    expect(anchor.round).toBe(34541812);
    expect(anchor.beaconTimeSec).toBe(1796428800);
    const reverse = roundToUtcDateAnchor(34541812);
    expect(reverse).toEqual({ utcDate: "2026-12-05", beaconTimeSec: 1796428800 });
    expect(roundToUtcDateAnchor(34541813)).toBeNull();
  });

  it("cryptographically verifies live drand quicknet BLS12-381 beacon", () => {
    expect(
      verifyDrandQuicknetBeacon(
        LIVE_BEACON_2026_12_05.round,
        LIVE_BEACON_2026_12_05.randomnessHex,
        LIVE_BEACON_2026_12_05.signatureHex
      )
    ).toBe(true);

    expect(
      verifyDrandQuicknetBeacon(
        LIVE_BEACON_2026_12_05.round + 1,
        LIVE_BEACON_2026_12_05.randomnessHex,
        LIVE_BEACON_2026_12_05.signatureHex
      )
    ).toBe(false);

    expect(
      verifyDrandQuicknetBeacon(
        LIVE_BEACON_2026_12_05.round,
        "00" + LIVE_BEACON_2026_12_05.randomnessHex.slice(2),
        LIVE_BEACON_2026_12_05.signatureHex
      )
    ).toBe(false);
  });
});

describe("Rust WASM <-> TypeScript Worker 9-curve parity", () => {
  it("derives byte-for-byte identical NUMS public keys on all 9 curves (including NIST P-192)", () => {
    expect(ALL_CURVES.length).toBe(9);
    expect(ALL_CURVES.some((c) => c.id === "p192")).toBe(true);
    for (const c of ALL_CURVES) {
      const tsPk = derivePublicKey(
        c.id,
        LIVE_BEACON_2026_12_05.round,
        LIVE_BEACON_2026_12_05.randomnessHex
      );
      const wasmPk = JSON.parse(
        derive_pubkey_json(
          c.id,
          BigInt(LIVE_BEACON_2026_12_05.round),
          LIVE_BEACON_2026_12_05.randomnessHex
        )
      );
      expect(tsPk.counter).toBe(wasmPk.counter);
      expect(tsPk.compressedHex).toBe(wasmPk.compressed_hex);
      expect(tsPk.uncompressedHex).toBe(wasmPk.uncompressed_hex ?? null);
      expect(tsPk.xHex).toBe(wasmPk.x_hex);
      expect(tsPk.yHex).toBe(wasmPk.y_hex ?? null);
      expect(tsPk.x25519UHex).toBe(wasmPk.x25519_u_hex ?? null);
    }
  });

  it("solves live 2026-12-05 ecdlp-36 via WASM Pollard's rho, signs, and verifies in both WASM and Worker TS", async () => {
    const sess = new WasmRhoSession(
      "ecdlp-36",
      BigInt(LIVE_BEACON_2026_12_05.round),
      LIVE_BEACON_2026_12_05.randomnessHex,
      1337n
    );
    let scalarHex: string | null = null;
    for (let i = 0; i < 4000; i++) {
      const tick = JSON.parse(sess.step_json(64));
      if (tick.found && tick.scalar_hex) {
        scalarHex = tick.scalar_hex;
        break;
      }
    }
    expect(scalarHex).toBeTruthy();

    const sigHex = sess.sign_solution("parity_tester", scalarHex!);
    sess.free();

    const wasmVerify = JSON.parse(
      verify_signature_json(
        "ecdlp-36",
        BigInt(LIVE_BEACON_2026_12_05.round),
        LIVE_BEACON_2026_12_05.randomnessHex,
        "parity_tester",
        sigHex
      )
    );
    expect(wasmVerify.valid).toBe(true);

    const tsVerify = await verifyChallengeSignature(
      "ecdlp-36",
      LIVE_BEACON_2026_12_05.round,
      LIVE_BEACON_2026_12_05.randomnessHex,
      "parity_tester",
      sigHex
    );
    expect(tsVerify.valid).toBe(true);

    // Wrong handle must fail
    const wrongHandle = await verifyChallengeSignature(
      "ecdlp-36",
      LIVE_BEACON_2026_12_05.round,
      LIVE_BEACON_2026_12_05.randomnessHex,
      "front_runner",
      sigHex
    );
    expect(wrongHandle.valid).toBe(false);
  });

  it("rejects random garbage signatures on all 9 curves", async () => {
    for (const c of ALL_CURVES) {
      const bogusSig = "11".repeat(c.sigBytes);
      const res = await verifyChallengeSignature(
        c.id,
        LIVE_BEACON_2026_12_05.round,
        LIVE_BEACON_2026_12_05.randomnessHex,
        "alice",
        bogusSig
      );
      expect(res.valid).toBe(false);
    }
  });

  it("enforces Twitter/X handle rules ([A-Za-z0-9_]{1,15}) to prevent injection", () => {
    expect(validateHandle("a")).toBe(true);
    expect(validateHandle("grittygrease")).toBe(true);
    expect(validateHandle("User_Name_12345")).toBe(true);

    // Reject length > 15, empty, punctuation, @, SQL/HTML/pipe/shell injection, Unicode
    for (const bad of [
      "",
      "1234567890123456",
      "@grittygrease",
      "alice.bob",
      "alice-bob",
      "a|b",
      "<script>alert(1)</script>",
      "' OR 1=1--",
      "user name",
      "user\nname",
      "üser",
    ]) {
      expect(validateHandle(bad)).toBe(false);
    }
  });

  it("sanity checks DER parsing compatibility on secp256k1, P-256, and P-384", () => {
    const sk256 = secp256k1.utils.randomPrivateKey();
    const sig = secp256k1.sign(sha256(new TextEncoder().encode("test")), sk256);
    expect(bytesToHex(sig.toDERRawBytes()).startsWith("30")).toBe(true);
    const p256sig = p256.sign(
      sha256(new TextEncoder().encode("test")),
      p256.utils.randomPrivateKey()
    );
    expect(p256sig.toCompactRawBytes().length).toBe(64);
    const p384sig = p384.sign(
      sha384(new TextEncoder().encode("test")),
      p384.utils.randomPrivateKey()
    );
    expect(p384sig.toCompactRawBytes().length).toBe(96);
  });
});
