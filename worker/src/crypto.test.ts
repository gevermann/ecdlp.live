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
  SMALL_AND_112_PARAMS,
  dailyAnchorForDate,
  roundToUtcDateAnchor,
  validateHandle,
} from "./curves";
import {
  TOY_PAIRING_CURVES,
  runMovTransferBenchmark,
  verifyBilinearity,
} from "../../web/src/lib/toyPairing";
import {
  bigIntToBytes,
  derivePublicKey,
  hashToCurveBigSswu,
  parsePublicKeyHex,
  verifyChallengeSignature,
  verifyDrandQuicknetBeacon,
  verifySignatureWithPublicKey,
} from "./crypto";
import { createApp } from "./index";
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

    // Any previous day since drand quicknet genesis (2023-08-24+) must be valid
    const prevDay = dailyAnchorForDate("2026-12-04");
    expect(roundToUtcDateAnchor(prevDay.round)?.utcDate).toBe("2026-12-04");
    const earlierYear = dailyAnchorForDate("2024-01-01");
    expect(roundToUtcDateAnchor(earlierYear.round)?.utcDate).toBe("2024-01-01");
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

describe("Rust WASM <-> TypeScript Worker parity & 12-curve coverage", () => {
  it("derives valid NUMS public keys on all 12 curves and matches slim Rust WASM byte-for-byte on 36/52/64-bit curves", () => {
    expect(ALL_CURVES.length).toBe(12);
    expect(ALL_CURVES.some((c) => c.id === "ecdlp-80")).toBe(true);
    expect(ALL_CURVES.some((c) => c.id === "ecdlp-96")).toBe(true);
    expect(ALL_CURVES.some((c) => c.id === "p160")).toBe(true);
    expect(ALL_CURVES.some((c) => c.id === "p192")).toBe(true);
    const wasmCurves = new Set(["ecdlp-36", "ecdlp-52", "ecdlp-64"]);
    for (const c of ALL_CURVES) {
      const tsPk = derivePublicKey(
        c.id,
        LIVE_BEACON_2026_12_05.round,
        LIVE_BEACON_2026_12_05.randomnessHex
      );
      expect(tsPk.compressedHex.length).toBeGreaterThanOrEqual(12);
      if (wasmCurves.has(c.id)) {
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
      } else {
        // Slim production WASM intentionally omits >64-bit curves to stay ~88 KB
        expect(() =>
          derive_pubkey_json(
            c.id,
            BigInt(LIVE_BEACON_2026_12_05.round),
            LIVE_BEACON_2026_12_05.randomnessHex
          )
        ).toThrow(/not enabled in slim WASM build/i);
      }
    }
  });

  it("matches native Rust ecdlp-core RFC 9380 hash_to_curve byte-for-byte across ALL 12 curves and official Appendix J.1.1 P-256", () => {
    // 1. Official RFC 9380 Appendix J.1.1 P-256 test vector ("abc") via our generic BigInt SSWU implementation
    const p256P = 0xffffffff00000001000000000000000000000000ffffffffffffffffffffffffn;
    const p256A = p256P - 3n;
    const p256B = 0x5ac635d8aa3a93e7b3ebbd55769886bc651d06b0cc53b0f63bce3c3e27d2604bn;
    const ptAbc = hashToCurveBigSswu(
      p256P,
      p256A,
      p256B,
      -10,
      48,
      new TextEncoder().encode("abc"),
      "QUUX-V01-CS02-with-P256_XMD:SHA-256_SSWU_RO_"
    );
    const prefixAbc = (ptAbc.y & 1n) === 1n ? "03" : "02";
    expect(prefixAbc + bytesToHex(bigIntToBytes(ptAbc.x, 32))).toBe(
      "020bb8b87485551aa43ed54f009230450b492fead5f1cc91658775dac4a3388a0f"
    );

    // 2. Live 2026-12-06 beacon (round 34570612) — exact byte-for-byte Rust ecdlp-core RFC 9380 output for ALL 12 curves
    const round = 34570612;
    const randHex = "d4d4d8ddd26e605073576945d3d7601fe0fd1030a640502b3d7f777345f6bfe1";
    const RUST_RFC9380_ALL_12 = [
      {
        curveId: "ecdlp-36" as const,
        compressedHex: "030a32fd4c1f",
        uncompressedHex: "040a32fd4c1f0714993f3f",
        xHex: "0a32fd4c1f",
        yHex: "0714993f3f",
        x25519UHex: null,
      },
      {
        curveId: "ecdlp-52" as const,
        compressedHex: "03049e5818f05084",
        uncompressedHex: "04049e5818f050840cada51039f33d",
        xHex: "049e5818f05084",
        yHex: "0cada51039f33d",
        x25519UHex: null,
      },
      {
        curveId: "ecdlp-64" as const,
        compressedHex: "026175189a0e2e7f81",
        uncompressedHex: "046175189a0e2e7f819f173b1450deb3e2",
        xHex: "6175189a0e2e7f81",
        yHex: "9f173b1450deb3e2",
        x25519UHex: null,
      },
      {
        curveId: "ecdlp-80" as const,
        compressedHex: "02e68f86163ce53be70ee5",
        uncompressedHex: "04e68f86163ce53be70ee5a65e7632d7111b61a302",
        xHex: "e68f86163ce53be70ee5",
        yHex: "a65e7632d7111b61a302",
        x25519UHex: null,
      },
      {
        curveId: "ecdlp-96" as const,
        compressedHex: "03e7c721a92ff58061e4561b4f",
        uncompressedHex: "04e7c721a92ff58061e4561b4f3c4f2cee4aeb4fa9f85ccf15",
        xHex: "e7c721a92ff58061e4561b4f",
        yHex: "3c4f2cee4aeb4fa9f85ccf15",
        x25519UHex: null,
      },
      {
        curveId: "secp112r1" as const,
        compressedHex: "02aea9108c4b18a0d8d3d2692cd66e",
        uncompressedHex: "04aea9108c4b18a0d8d3d2692cd66e5e47f485ef8406f542e9fb81408c",
        xHex: "aea9108c4b18a0d8d3d2692cd66e",
        yHex: "5e47f485ef8406f542e9fb81408c",
        x25519UHex: null,
      },
      {
        curveId: "p160" as const,
        compressedHex: "03cec26378d34ae7e13069c4e722639b00d903e4a1",
        uncompressedHex: "04cec26378d34ae7e13069c4e722639b00d903e4a1d9345a1d8cda0120efed1ec9b9e6d98301b2a537",
        xHex: "cec26378d34ae7e13069c4e722639b00d903e4a1",
        yHex: "d9345a1d8cda0120efed1ec9b9e6d98301b2a537",
        x25519UHex: null,
      },
      {
        curveId: "p192" as const,
        compressedHex: "0213ade3e410ab13e5e57294dce8854d836f32536f978a8553",
        uncompressedHex: "0413ade3e410ab13e5e57294dce8854d836f32536f978a855310c849683b4b28c98d7a4fb35695aa735cee83ab8f83b202",
        xHex: "13ade3e410ab13e5e57294dce8854d836f32536f978a8553",
        yHex: "10c849683b4b28c98d7a4fb35695aa735cee83ab8f83b202",
        x25519UHex: null,
      },
      {
        curveId: "ed25519" as const,
        compressedHex: "386556ab2f65021fcdd0c237250e973e455336541d52ff6687f13803021472cf",
        uncompressedHex: null,
        xHex: "d79dffb51dfe8e63ec5aefe8b524d57a9336f634cf5b2eec228f576f74e18511",
        yHex: "386556ab2f65021fcdd0c237250e973e455336541d52ff6687f13803021472cf",
        x25519UHex: "d79dffb51dfe8e63ec5aefe8b524d57a9336f634cf5b2eec228f576f74e18511",
      },
      {
        curveId: "secp256k1" as const,
        compressedHex: "0273073badb995935996bf649fc2995db1d744d205752a109eb8f708c97d324013",
        uncompressedHex: "0473073badb995935996bf649fc2995db1d744d205752a109eb8f708c97d324013f44cb2440694d85b58992543a4bc57e95bebfcc1d290e0f3db48dd59cd1fd376",
        xHex: "73073badb995935996bf649fc2995db1d744d205752a109eb8f708c97d324013",
        yHex: "f44cb2440694d85b58992543a4bc57e95bebfcc1d290e0f3db48dd59cd1fd376",
        x25519UHex: null,
      },
      {
        curveId: "p256" as const,
        compressedHex: "026574c074f382f9bc43d7cb67ab1bd88bbe65bc274b9a662a4066749324a59fb1",
        uncompressedHex: "046574c074f382f9bc43d7cb67ab1bd88bbe65bc274b9a662a4066749324a59fb131dee43a3d74b7b03b1ab425bebc6d23cec29628d0d73344f95e921173c4bea6",
        xHex: "6574c074f382f9bc43d7cb67ab1bd88bbe65bc274b9a662a4066749324a59fb1",
        yHex: "31dee43a3d74b7b03b1ab425bebc6d23cec29628d0d73344f95e921173c4bea6",
        x25519UHex: null,
      },
      {
        curveId: "p384" as const,
        compressedHex: "02f3d967ef686954cabec760adb57e56d3ca687bb52299b19791e2128680f74861e243d0af21c4aea54be4e9b03cc1421a",
        uncompressedHex: "04f3d967ef686954cabec760adb57e56d3ca687bb52299b19791e2128680f74861e243d0af21c4aea54be4e9b03cc1421a2e3764eaaceada933521d4b4fdec675daf73af12c27e243737fd1658b1555aff8790d22455e2fa16d9f4e1f4d93dea74",
        xHex: "f3d967ef686954cabec760adb57e56d3ca687bb52299b19791e2128680f74861e243d0af21c4aea54be4e9b03cc1421a",
        yHex: "2e3764eaaceada933521d4b4fdec675daf73af12c27e243737fd1658b1555aff8790d22455e2fa16d9f4e1f4d93dea74",
        x25519UHex: null,
      },
    ];
    expect(RUST_RFC9380_ALL_12.length).toBe(ALL_CURVES.length);
    for (const expected of RUST_RFC9380_ALL_12) {
      const tsPk = derivePublicKey(expected.curveId, round, randHex);
      expect(tsPk.counter, `${expected.curveId} counter`).toBe(0);
      expect(tsPk.compressedHex, `${expected.curveId} compressedHex`).toBe(expected.compressedHex);
      expect(tsPk.uncompressedHex, `${expected.curveId} uncompressedHex`).toBe(expected.uncompressedHex);
      expect(tsPk.xHex, `${expected.curveId} xHex`).toBe(expected.xHex);
      expect(tsPk.yHex, `${expected.curveId} yHex`).toBe(expected.yHex);
      expect(tsPk.x25519UHex, `${expected.curveId} x25519UHex`).toBe(expected.x25519UHex);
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
    // RFC 6979 determinism: signing twice must emit byte-for-byte identical canonical signature
    const sigHex2 = sess.sign_solution("parity_tester", scalarHex!);
    expect(sigHex2).toBe(sigHex);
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

    // Anti-malleability: flipping s -> n - s (high-s) MUST be rejected in both WASM and Worker TS!
    const n36 = SMALL_AND_112_PARAMS["ecdlp-36"].n;
    const rHex = sigHex.slice(0, 10);
    const sVal = BigInt("0x" + sigHex.slice(10));
    expect(sVal <= (n36 >> 1n)).toBe(true);
    const highSHex = (n36 - sVal).toString(16).padStart(10, "0");
    const malleatedSig = rHex + highSHex;

    const wasmHighS = JSON.parse(
      verify_signature_json(
        "ecdlp-36",
        BigInt(LIVE_BEACON_2026_12_05.round),
        LIVE_BEACON_2026_12_05.randomnessHex,
        "parity_tester",
        malleatedSig
      )
    );
    expect(wasmHighS.valid).toBe(false);
    expect(wasmHighS.error).toMatch(/high-s/i);

    const tsHighS = await verifyChallengeSignature(
      "ecdlp-36",
      LIVE_BEACON_2026_12_05.round,
      LIVE_BEACON_2026_12_05.randomnessHex,
      "parity_tester",
      malleatedSig
    );
    expect(tsHighS.valid).toBe(false);
    expect(tsHighS.error).toMatch(/high-s/i);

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

  it("rejects random garbage signatures on all 12 curves and enforces 42-byte low-s P-160", async () => {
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

    // P-160: 161-bit order n requires 42-byte (84 hex char) low-s P1363 signature; reject high-s
    const n160 = SMALL_AND_112_PARAMS.p160.n;
    const halfN160 = n160 >> 1n;
    const highSP160 = "00".repeat(20) + "01" + (halfN160 + 1n).toString(16).padStart(42, "0");
    const highSRes = await verifyChallengeSignature(
      "p160",
      LIVE_BEACON_2026_12_05.round,
      LIVE_BEACON_2026_12_05.randomnessHex,
      "alice",
      highSP160
    );
    expect(highSRes.valid).toBe(false);
    expect(highSRes.error).toMatch(/high-s/i);
  });

  it("enforces strict handle format ([A-Za-z0-9_]{1,15}) to prevent injection", () => {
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

  it("rejects malleable ASN.1 DER signatures and non-canonical Ed25519 S >= L", async () => {
    const sk256 = secp256k1.utils.randomPrivateKey();
    const derHex = bytesToHex(
      secp256k1.sign(sha256(new TextEncoder().encode("test")), sk256).toDERRawBytes()
    );
    const derRes = await verifyChallengeSignature(
      "secp256k1",
      LIVE_BEACON_2026_12_05.round,
      LIVE_BEACON_2026_12_05.randomnessHex,
      "alice",
      derHex
    );
    expect(derRes.valid).toBe(false);
    expect(derRes.error).toMatch(/P1363|DER disallowed/i);

    // Non-canonical Ed25519 signature with S = L (all 0xff in high bytes) must be rejected
    const badEdSig = "00".repeat(32) + "ff".repeat(32);
    const edRes = await verifyChallengeSignature(
      "ed25519",
      LIVE_BEACON_2026_12_05.round,
      LIVE_BEACON_2026_12_05.randomnessHex,
      "alice",
      badEdSig
    );
    expect(edRes.valid).toBe(false);
    expect(edRes.error).toMatch(/S >= L/i);

    // Keep P-256 and P-384 compact lengths checked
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

  it("rejects mixed-order torsion-polluted Ed25519 R points (R' = [r]B + T)", async () => {
    const { ed25519 } = await import("@noble/curves/ed25519");
    const { verifySignatureWithPublicKey } = await import("./crypto");

    const sk = new Uint8Array(32);
    sk[0] = 7;
    const pub = ed25519.getPublicKey(sk);
    const pubHex = bytesToHex(pub);
    const msg = new TextEncoder().encode(
      `ecdlp.live|v1|ed25519|${LIVE_BEACON_2026_12_05.round}|torsion_test`
    );
    const validSig = ed25519.sign(msg, sk);

    // Order-2 torsion point (0, p - 1) encoded in Ed25519 compressed format: 0xecff...7f
    const order2Hex = "ecffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff7f";
    const rOrig = ed25519.ExtendedPoint.fromHex(validSig.slice(0, 32));
    const torsionPt = ed25519.ExtendedPoint.fromHex(order2Hex);
    const rMixed = rOrig.add(torsionPt);
    expect(rMixed.isSmallOrder()).toBe(false);
    expect(rMixed.isTorsionFree()).toBe(false);

    const polluted = new Uint8Array(64);
    polluted.set(rMixed.toRawBytes(), 0);
    polluted.set(validSig.slice(32, 64), 32);

    const res = await verifySignatureWithPublicKey(
      "ed25519",
      LIVE_BEACON_2026_12_05.round,
      {
        curveId: "ed25519",
        round: LIVE_BEACON_2026_12_05.round,
        counter: 0,
        compressedHex: pubHex,
        uncompressedHex: null,
        xHex: pubHex,
        yHex: pubHex,
        x25519UHex: pubHex,
      },
      "torsion_test",
      bytesToHex(polluted)
    );
    expect(res.valid).toBe(false);
    expect(res.error).toMatch(/torsion|prime-order/i);
  });
});

// Deterministic test vectors generated independently by Rust `ecdlp-core` (`examples/gen_test_vectors.rs`)
// covering all 12 curves (including both 02 even-y and 03 odd-y SEC 1 compressed points + RFC 8032 Ed25519).
const RUST_TWELVE_CURVE_TEST_VECTORS = [
  {
    curveId: "ecdlp-36" as const,
    round: 34570612,
    handle: "sig_test",
    pubComp: "020335d13cc1",
    pubUncomp: "040335d13cc100c05bb1d8",
    wrongPubComp: "0304b21db677",
    sigHex: "0502aa6f5a00e2787611",
    malSigHex: "0502aa6f5a0f1d809bba",
  },
  {
    curveId: "ecdlp-52" as const,
    round: 34570612,
    handle: "sig_test",
    pubComp: "020d911de8b1e61b",
    pubUncomp: "040d911de8b1e61b06459fb0000820",
    wrongPubComp: "0203a0e2f0fc153c",
    sigHex: "0a99738092b5f507c532f346c641",
    malSigHex: "0a99738092b5f5083acd05f4af10",
  },
  {
    curveId: "ecdlp-64" as const,
    round: 34570612,
    handle: "sig_test",
    pubComp: "03f9cac9b83f2d3623",
    pubUncomp: "04f9cac9b83f2d3623b2346f86ba72d5d3",
    wrongPubComp: "036a2a80e5acea8137",
    sigHex: "1003cbb31bf89d987350b1687cf46a77",
    malSigHex: "1003cbb31bf89d988caf4e97771ca1a6",
  },
  {
    curveId: "ecdlp-80" as const,
    round: 34570612,
    handle: "sig_test",
    pubComp: "035ee0bcb7ebc46999581f",
    pubUncomp: "045ee0bcb7ebc46999581fb324c5336ea9623591e3",
    wrongPubComp: "032297a24d7fe98b577116",
    sigHex: "4df78c44269c77744a2e42045e1ecd67afa836d3",
    malSigHex: "4df78c44269c77744a2ebdfba1e1311a5f4f64d8",
  },
  {
    curveId: "ecdlp-96" as const,
    round: 34570612,
    handle: "sig_test",
    pubComp: "03f9e200290957b889fb2f8fdc",
    pubUncomp: "04f9e200290957b889fb2f8fdc85da8047d10ade71b7433cdf",
    wrongPubComp: "02bb3b8f03715f1f305c669131",
    sigHex: "6fc3cc349b4270f5ef15965856ba9ef05ef0f57a22743af9",
    malSigHex: "6fc3cc349b4270f5ef159658a945610fa10ed4673bf3a060",
  },
  {
    curveId: "secp112r1" as const,
    round: 34570612,
    handle: "sig_test",
    pubComp: "0246503694a9c7ee535506c86af0bd",
    pubUncomp: "0446503694a9c7ee535506c86af0bd448109922f196e8f14430cc95f66",
    wrongPubComp: "02047ce8a0d3e0e35ca98bef04d878",
    sigHex: "88cf76e121dd298850c0a53a99b32ce11f29f8e9a713c3f1d32ea3f2",
    malSigHex: "88cf76e121dd298850c0a53a99b3ae9b0b9569f9b76264edd936bdd3",
  },
  {
    curveId: "p160" as const,
    round: 34570612,
    handle: "sig_test",
    pubComp: "03fd371cd9abd28c3717459b82545dc2edd8967585",
    pubUncomp: "04fd371cd9abd28c3717459b82545dc2edd8967585d277f36fc0e77b45d9e4bcdeddb6ffed57b43cf9",
    wrongPubComp: "02412c986e3ba4b78c1803657a56e642e3ca44db49",
    sigHex: "0061bbf6b7791b5390f47459a5e7e15dba79c0d4b900667ad260a8acfe53afdd5aedc82c7f0082b17cdf",
    malSigHex: "0061bbf6b7791b5390f47459a5e7e15dba79c0d4b90099852d9f575301ac502499db30fb2fd347c3a578",
  },
  {
    curveId: "p192" as const,
    round: 34570612,
    handle: "sig_test",
    pubComp: "0266539a40ebb6a460276647c0fbda8146555da2002b3aa556",
    pubUncomp: "0466539a40ebb6a460276647c0fbda8146555da2002b3aa5567891b642e00ea4bfbe944fb3cb21c58d336cec02ec7c09ee",
    wrongPubComp: "024230245ae3a38f152382ced375256e57acc00c61a2d4e53e",
    sigHex: "708cb98e4fc5f9911dc5b19f5cb13460545fc80466e8c3a63e934f568eac3f0bedad6ae2a33d7ecf0824ad78aa789daf",
    malSigHex: "708cb98e4fc5f9911dc5b19f5cb13460545fc80466e8c3a6c16cb0a97153c0f41252951cf6a179670c471c390a598a82",
  },
  {
    curveId: "ed25519" as const,
    round: 34570612,
    handle: "sig_test",
    pubComp: "a53df527bb6d33e02f1abdbae867791af577713106bbb1d756288cfd0db48e4f",
    pubUncomp: null,
    wrongPubComp: "7cbc484430f16e86ec9c778e1928b4481940fbb3fea3a98c44ebf8270b4bbdba",
    sigHex: "cdeec1232fd8b72e3bbad34756188fcbc7d731cb73134f1f9a55d1dffb9ff3d3558fd989c595e87500c66e1206d8bc58abeb80b1ee62ffeeb96a4f5e8135d708",
    malSigHex: "cdeec1232fd8b72e3bbad34756188fcbc7d731cb73134f1f9a55d1dffb9ff3d3558fd989c595e87500c66e1206d8bc58abeb80b1ee62ffeeb96a4f5e8135d7ff",
  },
  {
    curveId: "secp256k1" as const,
    round: 34570612,
    handle: "sig_test",
    pubComp: "02f3487993f80fa3e0b31ea74eaa98e2f2333ef868d3f4fa57bb571bb3bd86142b",
    pubUncomp: "04f3487993f80fa3e0b31ea74eaa98e2f2333ef868d3f4fa57bb571bb3bd86142ba6f8d3c890b3c6a24f36c6224431877d94f0cef73aafeebcff18a35324d3f076",
    wrongPubComp: "03b468a083a29c004bb0dfab015c2806dc6de7414e578aa3f00e306b1cc587f825",
    sigHex: "6bf3a42d687ee0595b43ddf60ea4fc2dc521c3d8293603806c708df44f14cead449ee52ac2a87aa9186afda091e1c5cc941b1787ba16698e4100b6ce5464de56",
    malSigHex: "6bf3a42d687ee0595b43ddf60ea4fc2dc521c3d8293603806c708df44f14ceadbb611ad53d578556e795025f6e1e3a322693c55ef53236ad7ed1a7be7bd162eb",
  },
  {
    curveId: "p256" as const,
    round: 34570612,
    handle: "sig_test",
    pubComp: "0370c0ecf4c99697e60554e5f84b65f09c6cc2b61bd17def0c1d5c2d15564912a6",
    pubUncomp: "0470c0ecf4c99697e60554e5f84b65f09c6cc2b61bd17def0c1d5c2d15564912a622ea62720832ffea4ea41806a2b1d7f68e122b916bb84660672e0b86a93696c1",
    wrongPubComp: "031a250b895a5537cec815e9045419900cfb6ddd34edf1ac8db5d45862f905cae0",
    sigHex: "adfc2bce7fd3e62d95f889268895dc39c867babafffc531c2f1dda3bcc71666005c6904c243f468240184accbd95393e3ce8b27ca4550f25a5aedbb8b7be70b2",
    malSigHex: "adfc2bce7fd3e62d95f889268895dc39c867babafffc531c2f1dda3bcc716660fa396fb2dbc0b97ebfe7b533426ac6c17ffe483102c28f5f4e0aef0a44a4b49f",
  },
  {
    curveId: "p384" as const,
    round: 34570612,
    handle: "sig_test",
    pubComp: "030527963266f1d84a894c6b03b86c9bef3772190bc01885b14775b8b73d0b84b8e462534cd9f92a6da139bcd3db0e6f04",
    pubUncomp: "040527963266f1d84a894c6b03b86c9bef3772190bc01885b14775b8b73d0b84b8e462534cd9f92a6da139bcd3db0e6f046f38e65d438492cbd9dbffc62642ea736de596c7be7f86674af31e7b3219545ed1dd066057ce9d3d27381d8065d7f429",
    wrongPubComp: "03732308ab942f4045a5fa0b976812c23042d67e920f70f74ae19b3c30f90bc51bff0997ab97d2ddb4849993dc43b7e123",
    sigHex: "c674942dc0a8ac3275457184ed59805fef42f50bc91faa91a4d73d1693d700209f086178c21058d318b32d3f604a129f55346728e7b6b5c4c249de3d2af113d8ada6a63c5b04c65222d2ac534b9b2ccd3307b1e8139be650ecca7118c7c143d9",
    malSigHex: "c674942dc0a8ac3275457184ed59805fef42f50bc91faa91a4d73d1693d700209f086178c21058d318b32d3f604a129faacb98d718494a3b3db621c2d50eec27525959c3a4fb39ada490a12ea89c011225125bca3514c12a0021a8520503e59a",
  },
];

describe("All 12 curves: real Rust-signed test vectors verified against explicit public key Q", () => {
  it("validates every curve (12/12) against compressed & uncompressed Q_test and rejects wrong Q, wrong handle, and malleated signatures", async () => {
    expect(RUST_TWELVE_CURVE_TEST_VECTORS.length).toBe(ALL_CURVES.length);

    for (const v of RUST_TWELVE_CURVE_TEST_VECTORS) {
      // 1. Parse compressed Q_test and verify real signature -> MUST PASS
      const pkComp = parsePublicKeyHex(v.curveId, v.pubComp, v.round);
      expect(pkComp.compressedHex).toBe(v.pubComp);
      if (v.pubUncomp) {
        expect(pkComp.uncompressedHex).toBe(v.pubUncomp);
      }
      const okComp = await verifySignatureWithPublicKey(
        v.curveId,
        v.round,
        pkComp,
        v.handle,
        v.sigHex
      );
      expect(okComp.valid, `${v.curveId} compressed valid check: ${okComp.error}`).toBe(true);

      // 2. Parse uncompressed SEC1 Q_test (all 11 Weierstrass curves) -> MUST PASS
      if (v.pubUncomp) {
        const pkUncomp = parsePublicKeyHex(v.curveId, v.pubUncomp, v.round);
        expect(pkUncomp.compressedHex).toBe(v.pubComp);
        const okUncomp = await verifySignatureWithPublicKey(
          v.curveId,
          v.round,
          pkUncomp,
          v.handle,
          v.sigHex
        );
        expect(okUncomp.valid, `${v.curveId} uncompressed valid check: ${okUncomp.error}`).toBe(true);
      }

      // 3. Same valid signature checked against wrong public key Q_wrong -> MUST FAIL
      const pkWrong = parsePublicKeyHex(v.curveId, v.wrongPubComp, v.round);
      const badKey = await verifySignatureWithPublicKey(
        v.curveId,
        v.round,
        pkWrong,
        v.handle,
        v.sigHex
      );
      expect(badKey.valid, `${v.curveId} must reject wrong public key`).toBe(false);

      // 4. Same valid signature checked against wrong handle -> MUST FAIL
      const badHandle = await verifySignatureWithPublicKey(
        v.curveId,
        v.round,
        pkComp,
        "other_handle",
        v.sigHex
      );
      expect(badHandle.valid, `${v.curveId} must reject wrong handle`).toBe(false);

      // 5. Malleated high-s / non-canonical S>=L signature -> MUST FAIL
      const badMal = await verifySignatureWithPublicKey(
        v.curveId,
        v.round,
        pkComp,
        v.handle,
        v.malSigHex
      );
      expect(badMal.valid, `${v.curveId} must reject malleated signature`).toBe(false);
    }
  });

  it("verifies all 12 curves through stateless POST /api/verify with custom public_key_hex and rejects wrong/invalid keys", async () => {
    const app = createApp();

    for (const v of RUST_TWELVE_CURVE_TEST_VECTORS) {
      const dailyPk = derivePublicKey(v.curveId, v.round, LIVE_BEACON_2026_12_05.randomnessHex);
      const mockDb = {
        prepare: () => ({
          bind: () => ({
            first: async () => ({
              round: v.round,
              utc_date: "2026-12-06",
              beacon_time_sec: 1796515200,
              randomness_hex: LIVE_BEACON_2026_12_05.randomnessHex,
              signature_hex: LIVE_BEACON_2026_12_05.signatureHex,
              verified_at_ms: 1796515201000,
              dc_counter: dailyPk.counter,
              dc_compressed_hex: dailyPk.compressedHex,
              dc_uncompressed_hex: dailyPk.uncompressedHex,
              dc_x_hex: dailyPk.xHex,
              dc_y_hex: dailyPk.yHex,
              dc_x25519_u_hex: dailyPk.x25519UHex,
              dc_derived_at_ms: 1796515201000,
            }),
            run: async () => ({ success: true }),
          }),
        }),
      };
      const env = { DB: mockDb } as never;

      // Positive: matching test Q_test -> valid: true, matchesDailyChallengeKey: false
      const resOk = await app.fetch(
        new Request("https://ecdlp.live/api/verify", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            curve_id: v.curveId,
            round: v.round,
            handle: v.handle,
            public_key_hex: v.pubComp,
            signature_hex: v.sigHex,
          }),
        }),
        env
      );
      expect(resOk.status).toBe(200);
      const okJson = (await resOk.json()) as {
        valid: boolean;
        publicKeyHex: string;
        matchesDailyChallengeKey: boolean;
        verifiedBy: string;
      };
      expect(okJson.valid, `${v.curveId} /api/verify positive`).toBe(true);
      expect(okJson.publicKeyHex).toBe(v.pubComp);
      expect(okJson.matchesDailyChallengeKey).toBe(false);

      // Negative: wrong public key -> valid: false
      const resWrongKey = await app.fetch(
        new Request("https://ecdlp.live/api/verify", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            curve_id: v.curveId,
            round: v.round,
            handle: v.handle,
            public_key_hex: v.wrongPubComp,
            signature_hex: v.sigHex,
          }),
        }),
        env
      );
      expect(resWrongKey.status).toBe(200);
      const wrongJson = (await resWrongKey.json()) as { valid: boolean };
      expect(wrongJson.valid, `${v.curveId} /api/verify wrong key`).toBe(false);

      // Negative: omitted public_key_hex (defaults to daily drand Q) -> valid: false
      const resDailyKey = await app.fetch(
        new Request("https://ecdlp.live/api/verify", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            curve_id: v.curveId,
            round: v.round,
            handle: v.handle,
            signature_hex: v.sigHex,
          }),
        }),
        env
      );
      expect(resDailyKey.status).toBe(200);
      const dailyJson = (await resDailyKey.json()) as {
        valid: boolean;
        matchesDailyChallengeKey: boolean;
      };
      expect(dailyJson.valid, `${v.curveId} /api/verify daily Q must reject test sig`).toBe(false);
      expect(dailyJson.matchesDailyChallengeKey).toBe(true);
    }
  });
});

describe("Interactive supersingular Tate pairing & MOV transfer demo (toyPairing.ts)", () => {
  it("verifies bilinearity and exact MOV discrete-log transfer across all 3 supersingular toy curves", () => {
    expect(TOY_PAIRING_CURVES.length).toBe(3);
    for (const curve of TOY_PAIRING_CURVES) {
      const bilin = verifyBilinearity(curve, 13n, 29n);
      expect(bilin.matches, `${curve.id} bilinearity`).toBe(true);
      expect(bilin.nonDegenerate, `${curve.id} non-degenerate`).toBe(true);

      const secret = (curve.r / 3n) + 7n;
      const bench = runMovTransferBenchmark(curve, secret);
      expect(bench.exactMatch, `${curve.id} exact match`).toBe(true);
      expect(bench.g1Solve.recoveredD, `${curve.id} G1 recovered`).toBe(bench.secretD);
      expect(bench.gtSolve.recoveredD, `${curve.id} GT recovered`).toBe(bench.secretD);
      expect(bench.g1Solve.groupOps).toBeGreaterThan(0);
      expect(bench.gtSolve.fieldOps).toBeGreaterThan(0);
    }
  });
});
