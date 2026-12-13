import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { p256 } from "@noble/curves/p256";
import { p384 } from "@noble/curves/p384";
import { secp256k1 } from "@noble/curves/secp256k1";
import { sha256 } from "@noble/hashes/sha256";
import { sha384, sha512 } from "@noble/hashes/sha512";
import { bytesToHex, hexToBytes } from "@noble/hashes/utils";
import {
  ALL_CURVES,
  AUXILIARY_CURVES,
  PAIRING_LADDER_CURVES,
  PRIME_LADDER_CURVES,
  SMALL_AND_112_PARAMS,
  dailyAnchorForDate,
  roundToUtcDateAnchor,
  validateHandle,
} from "./curves";
import {
  FOURQ_G,
  FOURQ_N,
  encodeFourQPoint,
  fourQAdd,
  fourQScalarMulRaw,
  hashToCurveFourQ,
  signSchnorrQWithScalar,
} from "./fourq";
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
  WasmMovSession,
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

describe("Rust WASM <-> TypeScript Worker parity & 42-curve coverage", () => {
  it("derives valid NUMS public keys on all 42 curves and matches slim Rust WASM byte-for-byte on 36/52/64-bit prime & supersingular curves", () => {
    expect(ALL_CURVES.length).toBe(42);
    expect(PRIME_LADDER_CURVES.length).toBe(18);
    expect(PAIRING_LADDER_CURVES.length).toBe(16);
    expect(AUXILIARY_CURVES.map((c) => c.id)).toEqual([
      "ss-68",
      "ss-224",
      "ss-256",
      "ss-320",
      "ss-384",
      "ss-512",
      "fourq",
      "brainpoolp256r1",
    ]);
    expect(ALL_CURVES.some((c) => c.id === "ecdlp-80")).toBe(true);
    expect(ALL_CURVES.some((c) => c.id === "ecdlp-96")).toBe(true);
    expect(ALL_CURVES.some((c) => c.id === "curve125")).toBe(true);
    expect(ALL_CURVES.some((c) => c.id === "eccp-131")).toBe(true);
    expect(ALL_CURVES.some((c) => c.id === "secp144k1")).toBe(true);
    expect(ALL_CURVES.some((c) => c.id === "p160")).toBe(true);
    expect(ALL_CURVES.some((c) => c.id === "p192")).toBe(true);
    expect(ALL_CURVES.some((c) => c.id === "fourq")).toBe(true);
    expect(ALL_CURVES.some((c) => c.id === "brainpoolp256r1")).toBe(true);
    expect(ALL_CURVES.some((c) => c.id === "ed448")).toBe(true);
    expect(ALL_CURVES.some((c) => c.id === "p521")).toBe(true);
    expect(ALL_CURVES.some((c) => c.id === "ss-36")).toBe(true);
    expect(ALL_CURVES.some((c) => c.id === "ss-52")).toBe(true);
    expect(ALL_CURVES.some((c) => c.id === "ss-68")).toBe(true);
    expect(ALL_CURVES.some((c) => c.id === "ss-128")).toBe(true);
    expect(ALL_CURVES.some((c) => c.id === "ss-224")).toBe(true);
    expect(ALL_CURVES.some((c) => c.id === "bn-96")).toBe(true);
    expect(ALL_CURVES.some((c) => c.id === "ss-320")).toBe(true);
    expect(ALL_CURVES.some((c) => c.id === "cp3-240")).toBe(true);
    expect(ALL_CURVES.some((c) => c.id === "mnt6-159")).toBe(true);
    expect(ALL_CURVES.some((c) => c.id === "ss-384")).toBe(true);
    expect(ALL_CURVES.some((c) => c.id === "ss-512")).toBe(true);
    expect(ALL_CURVES.some((c) => c.id === "bls12-184")).toBe(true);
    expect(ALL_CURVES.some((c) => c.id === "bn-128")).toBe(true);
    expect(ALL_CURVES.some((c) => c.id === "mnt6-124")).toBe(true);
    expect(ALL_CURVES.some((c) => c.id === "mnt4-298")).toBe(true);
    expect(ALL_CURVES.some((c) => c.id === "bls12-256")).toBe(true);
    expect(ALL_CURVES.some((c) => c.id === "bn254")).toBe(true);
    expect(ALL_CURVES.some((c) => c.id === "bls12-381")).toBe(true);
    expect(ALL_CURVES.some((c) => c.id === "bls24-509")).toBe(true);
    const wasmCurves = new Set(["ecdlp-36", "ecdlp-52", "ecdlp-64", "ss-36", "ss-52"]);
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
        // Slim production WASM intentionally omits >64-bit curves to stay compact (~135 KB)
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

  it("matches native Rust ecdlp-core RFC 9380 hash_to_curve byte-for-byte across ALL 34 curves and official Appendix J.1.1 P-256", () => {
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

    // 2. Live 2026-12-06 beacon (round 34570612) — exact byte-for-byte Rust ecdlp-core RFC 9380 output for ALL 18 curves
    const round = 34570612;
    const randHex = "d4d4d8ddd26e605073576945d3d7601fe0fd1030a640502b3d7f777345f6bfe1";
    const RUST_RFC9380_ALL_18 = [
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
        curveId: "eccp-109" as const,
        compressedHex: "0312d4638aa5856cd25c9797775a7f",
        uncompressedHex: "0412d4638aa5856cd25c9797775a7f09232bc5a19002d10dfd59b30407",
        xHex: "12d4638aa5856cd25c9797775a7f",
        yHex: "09232bc5a19002d10dfd59b30407",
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
        curveId: "curve125" as const,
        compressedHex: "0210dc394ee9cb304a90fe192e93c14ea8",
        uncompressedHex: "0410dc394ee9cb304a90fe192e93c14ea816bb06989f7fb69f504b4c1c70c12f1e",
        xHex: "10dc394ee9cb304a90fe192e93c14ea8",
        yHex: "16bb06989f7fb69f504b4c1c70c12f1e",
        x25519UHex: "1b86e3f99475daf53ba8c3d93e6b243f",
      },
      {
        curveId: "eccp-131" as const,
        compressedHex: "020099470a3b490566e5d6b6345ce702fe80",
        uncompressedHex: "040099470a3b490566e5d6b6345ce702fe8003a617101cd210bc5c8acf37c99b1bee86",
        xHex: "0099470a3b490566e5d6b6345ce702fe80",
        yHex: "03a617101cd210bc5c8acf37c99b1bee86",
        x25519UHex: null,
      },
      {
        curveId: "secp144k1" as const,
        compressedHex: "03d78f44a09afa674fb205064c758366542078",
        uncompressedHex: "04d78f44a09afa674fb205064c75836654207831150d1253f2cd6058f091925daff56b266d",
        xHex: "d78f44a09afa674fb205064c758366542078",
        yHex: "31150d1253f2cd6058f091925daff56b266d",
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
      {
        curveId: "ed448" as const,
        compressedHex: "a057ccbdf1d942b9e4645bb8be2060d0589db87f8a7bece05786b8299372b269bda4dab3a2df8ea5f653dbb61d0cea920f359195cad3840400",
        uncompressedHex: null,
        xHex: "342de9ac33c20f944616f9cf593ad2f87ae953ff8ea846a8210ca423b833dfba62e9962adc240a6280547f736cdfeb9955fbb723fd77e09c",
        yHex: "a057ccbdf1d942b9e4645bb8be2060d0589db87f8a7bece05786b8299372b269bda4dab3a2df8ea5f653dbb61d0cea920f359195cad3840400",
        x25519UHex: "342de9ac33c20f944616f9cf593ad2f87ae953ff8ea846a8210ca423b833dfba62e9962adc240a6280547f736cdfeb9955fbb723fd77e09c",
      },
      {
        curveId: "p521" as const,
        compressedHex: "0201ae362fbbe08d7eaebb5ed94adfbc89ef64ae1dc4042904a4fd798e16627555018add216a4a50c54a5865e010534357d3142932ac1cdd7fa72d6e24602264d8e4b5",
        uncompressedHex: "0401ae362fbbe08d7eaebb5ed94adfbc89ef64ae1dc4042904a4fd798e16627555018add216a4a50c54a5865e010534357d3142932ac1cdd7fa72d6e24602264d8e4b50118b687f9aedcc7050347cc35ab9abfbc6902c26b0bc517533c55ba34cddab1fcc891ec8189345b0260b03736e2dc24c786177a865f006596cbb810108417765aa2",
        xHex: "01ae362fbbe08d7eaebb5ed94adfbc89ef64ae1dc4042904a4fd798e16627555018add216a4a50c54a5865e010534357d3142932ac1cdd7fa72d6e24602264d8e4b5",
        yHex: "0118b687f9aedcc7050347cc35ab9abfbc6902c26b0bc517533c55ba34cddab1fcc891ec8189345b0260b03736e2dc24c786177a865f006596cbb810108417765aa2",
        x25519UHex: null,
      },
      {
        curveId: "ss-36" as const,
        compressedHex: "031e97988e31",
        uncompressedHex: "041e97988e313ef0efa019",
        xHex: "1e97988e31",
        yHex: "3ef0efa019",
        x25519UHex: null,
      },
      {
        curveId: "ss-52" as const,
        compressedHex: "020c0f7e20ed8b56",
        uncompressedHex: "040c0f7e20ed8b56373d92651beb0a",
        xHex: "0c0f7e20ed8b56",
        yHex: "373d92651beb0a",
        x25519UHex: null,
      },
      {
        curveId: "ss-128" as const,
        compressedHex: "025609d992800186b54fdad23703477ec3",
        uncompressedHex: "045609d992800186b54fdad23703477ec3881a6570cfc860cdf03043555de83640",
        xHex: "5609d992800186b54fdad23703477ec3",
        yHex: "881a6570cfc860cdf03043555de83640",
        x25519UHex: null,
      },
      {
        curveId: "ss-192" as const,
        compressedHex: "034f094fca8fdd1ffb6aef47fe8088123b694b319134d05a03",
        uncompressedHex: "044f094fca8fdd1ffb6aef47fe8088123b694b319134d05a032a9e750b878f3b5fba988dd2913f34c853a337140d2256c7",
        xHex: "4f094fca8fdd1ffb6aef47fe8088123b694b319134d05a03",
        yHex: "2a9e750b878f3b5fba988dd2913f34c853a337140d2256c7",
        x25519UHex: null,
      },
      {
        curveId: "bn-96" as const,
        compressedHex: "0213013b232aece08df8a8adbd",
        uncompressedHex: "0413013b232aece08df8a8adbd3bd8394da24db15b4c1dbd26",
        xHex: "13013b232aece08df8a8adbd",
        yHex: "3bd8394da24db15b4c1dbd26",
        x25519UHex: null,
      },
      {
        curveId: "ss-256" as const,
        compressedHex: "03aa236f1560b9f1bea96f33d103c27c11663928d3cc5be81936f62380a8a05b83",
        uncompressedHex: "04aa236f1560b9f1bea96f33d103c27c11663928d3cc5be81936f62380a8a05b833f601a8c08d7a111afa529985f29057b2913d4b6c6e4bf6405e43cb5983e4a43",
        xHex: "aa236f1560b9f1bea96f33d103c27c11663928d3cc5be81936f62380a8a05b83",
        yHex: "3f601a8c08d7a111afa529985f29057b2913d4b6c6e4bf6405e43cb5983e4a43",
        x25519UHex: null,
      },
      {
        curveId: "mnt4-126" as const,
        compressedHex: "021ebd4666ffc34cfdbdf7ceb564dd786a",
        uncompressedHex: "041ebd4666ffc34cfdbdf7ceb564dd786a2a316c692ec7d5211bdf077225fab5a2",
        xHex: "1ebd4666ffc34cfdbdf7ceb564dd786a",
        yHex: "2a316c692ec7d5211bdf077225fab5a2",
        x25519UHex: null,
      },
      {
        curveId: "ss-320" as const,
        compressedHex: "0203b9dd3c801746103febb32be4547ae69c8575635a3bf284209588ce958d863e82d8611fe7e35eae",
        uncompressedHex: "0403b9dd3c801746103febb32be4547ae69c8575635a3bf284209588ce958d863e82d8611fe7e35eae46b2c425a7cfffe3c5cd535efc7ffe321621f4febd2bff94e54bcbaa019288d80883f50d58e161ca",
        xHex: "03b9dd3c801746103febb32be4547ae69c8575635a3bf284209588ce958d863e82d8611fe7e35eae",
        yHex: "46b2c425a7cfffe3c5cd535efc7ffe321621f4febd2bff94e54bcbaa019288d80883f50d58e161ca",
        x25519UHex: null,
      },
      {
        curveId: "ss-384" as const,
        compressedHex: "030ac35d4bccbeef6e4605a623f177a9cb33953fd62514a0f46e8837b5e0a8c9865831f7e335bc6ee24539ef2c4d4518fc",
        uncompressedHex: "040ac35d4bccbeef6e4605a623f177a9cb33953fd62514a0f46e8837b5e0a8c9865831f7e335bc6ee24539ef2c4d4518fca817f0987fa05deb5ce557bc203428ed351af338c7a0a34e899eb2e58d099e4f47637607541cc698ff6a0a09df250da5",
        xHex: "0ac35d4bccbeef6e4605a623f177a9cb33953fd62514a0f46e8837b5e0a8c9865831f7e335bc6ee24539ef2c4d4518fc",
        yHex: "a817f0987fa05deb5ce557bc203428ed351af338c7a0a34e899eb2e58d099e4f47637607541cc698ff6a0a09df250da5",
        x25519UHex: null,
      },
      {
        curveId: "bls12-184" as const,
        compressedHex: "0271186b293e7fd5a1e4f233d4d3b8cf6e315b532091b104",
        uncompressedHex: "0471186b293e7fd5a1e4f233d4d3b8cf6e315b532091b10493d5e7e8dd9fcdd3814b8845cc5b7d04abf52b5123e96c",
        xHex: "71186b293e7fd5a1e4f233d4d3b8cf6e315b532091b104",
        yHex: "93d5e7e8dd9fcdd3814b8845cc5b7d04abf52b5123e96c",
        x25519UHex: null,
      },
      {
        curveId: "bn-128" as const,
        compressedHex: "036739101483259b911649f9cbb3149a18",
        uncompressedHex: "046739101483259b911649f9cbb3149a187cd46428daf3428611e322ae11fb27e7",
        xHex: "6739101483259b911649f9cbb3149a18",
        yHex: "7cd46428daf3428611e322ae11fb27e7",
        x25519UHex: null,
      },
      {
        curveId: "bn254" as const,
        compressedHex: "0311cd872ddb4999ef616aa06d35f8b2dfbf113f08a3726c665c4919fac1921264",
        uncompressedHex: "0411cd872ddb4999ef616aa06d35f8b2dfbf113f08a3726c665c4919fac19212640fee40c7767bf11775d8fd2d144a55eb720a2edfdd4b135079934613eb26fa41",
        xHex: "11cd872ddb4999ef616aa06d35f8b2dfbf113f08a3726c665c4919fac1921264",
        yHex: "0fee40c7767bf11775d8fd2d144a55eb720a2edfdd4b135079934613eb26fa41",
        x25519UHex: null,
      },
      {
        curveId: "bls12-381" as const,
        compressedHex: "0216b7cee86a6c3c2fdbbbcbd9cd3fa4951731495daee9fbd14286ccff57e50a190fb2606aeaeccda2085bc5652c2e88b6",
        uncompressedHex: "0416b7cee86a6c3c2fdbbbcbd9cd3fa4951731495daee9fbd14286ccff57e50a190fb2606aeaeccda2085bc5652c2e88b614179fe590831a18ff976789159ce5391b3506821fbbede9f21407f1cf12afb4e09ca8fc075232f356d5c25733f56b74",
        xHex: "16b7cee86a6c3c2fdbbbcbd9cd3fa4951731495daee9fbd14286ccff57e50a190fb2606aeaeccda2085bc5652c2e88b6",
        yHex: "14179fe590831a18ff976789159ce5391b3506821fbbede9f21407f1cf12afb4e09ca8fc075232f356d5c25733f56b74",
        x25519UHex: null,
      },
      {
        curveId: "brainpoolp256r1" as const,
        compressedHex: "023b17b2874185c16bc0a409eea1a6b6d4407ae76a9b27a0e3a1a72c641b56c51f",
        uncompressedHex: "043b17b2874185c16bc0a409eea1a6b6d4407ae76a9b27a0e3a1a72c641b56c51f090c498cc31904e76a1554fa0418064a532aaa4e6b0a47dac76abad9862c00ea",
        xHex: "3b17b2874185c16bc0a409eea1a6b6d4407ae76a9b27a0e3a1a72c641b56c51f",
        yHex: "090c498cc31904e76a1554fa0418064a532aaa4e6b0a47dac76abad9862c00ea",
        x25519UHex: null,
      },
      {
        curveId: "cp3-240" as const,
        compressedHex: "038e327df05cfdfc78ced58a9d7e5a0fe7b62989f60536cf9c432d81fd6d2f",
        uncompressedHex: "048e327df05cfdfc78ced58a9d7e5a0fe7b62989f60536cf9c432d81fd6d2f76b1bf4f97792b94c2a84f0dd4a49ec374eb29496e3d12cc5aaab2d00b23",
        xHex: "8e327df05cfdfc78ced58a9d7e5a0fe7b62989f60536cf9c432d81fd6d2f",
        yHex: "76b1bf4f97792b94c2a84f0dd4a49ec374eb29496e3d12cc5aaab2d00b23",
        x25519UHex: null,
      },
      {
        curveId: "fourq" as const,
        compressedHex: "d817795b7fe91400b4680ee31b0ddf6f5ae7ba455c67977ca499524ca7c65f55",
        uncompressedHex: null,
        xHex: "7fe74bee348637fd4f18b62082c0040b40955020c66c5446b41243340acc8c3a",
        yHex: "d817795b7fe91400b4680ee31b0ddf6f5ae7ba455c67977ca499524ca7c65f55",
        x25519UHex: null,
      },
      {
        curveId: "mnt6-159" as const,
        compressedHex: "02099bf362fb20670513845759beca192b15018df6",
        uncompressedHex: "04099bf362fb20670513845759beca192b15018df65704faf80da5abb2f0ced0c080e8c842e1156646",
        xHex: "099bf362fb20670513845759beca192b15018df6",
        yHex: "5704faf80da5abb2f0ced0c080e8c842e1156646",
        x25519UHex: null,
      },
      {
        curveId: "mnt4-298" as const,
        compressedHex: "02009ac413b42b479c2992f7cca0c46e321ceb15090bcbcfcf51fbe432ea3be631c4040d9d79c1",
        uncompressedHex: "04009ac413b42b479c2992f7cca0c46e321ceb15090bcbcfcf51fbe432ea3be631c4040d9d79c1038cfc9a9ffefe54423a1c24289fc85af05bbf267ed6f66528b7ff099b8e20848eeede0085de",
        xHex: "009ac413b42b479c2992f7cca0c46e321ceb15090bcbcfcf51fbe432ea3be631c4040d9d79c1",
        yHex: "038cfc9a9ffefe54423a1c24289fc85af05bbf267ed6f66528b7ff099b8e20848eeede0085de",
        x25519UHex: null,
      },
      {
        curveId: "bls12-256" as const,
        compressedHex: "0345c8df46a4ab5de0961337e72c0e2b687ef14601ea4cefb558f13226eb0a0b12",
        uncompressedHex: "0445c8df46a4ab5de0961337e72c0e2b687ef14601ea4cefb558f13226eb0a0b12d0edbef417725df1a898e9aded432fd2b5a0c5f69027a21f14ba4f62b0a19d41",
        xHex: "45c8df46a4ab5de0961337e72c0e2b687ef14601ea4cefb558f13226eb0a0b12",
        yHex: "d0edbef417725df1a898e9aded432fd2b5a0c5f69027a21f14ba4f62b0a19d41",
        x25519UHex: null,
      },
      {
        curveId: "mnt6-124" as const,
        compressedHex: "0204fc2028db8af22ed8515fba6a2a8c14",
        uncompressedHex: "0404fc2028db8af22ed8515fba6a2a8c1409f6f747f7caf0703d303b7941bf5f46",
        xHex: "04fc2028db8af22ed8515fba6a2a8c14",
        yHex: "09f6f747f7caf0703d303b7941bf5f46",
        x25519UHex: null,
      },
      {
        curveId: "bls24-509" as const,
        compressedHex: "0212f0ae95b5e971b7ecf20419fb03b55eedc3624f885e1c1b727bebd98ab60d516deafb794e7def5e9893601da82724c2016e0333751a2c8394418b4437ca2433",
        uncompressedHex: "0412f0ae95b5e971b7ecf20419fb03b55eedc3624f885e1c1b727bebd98ab60d516deafb794e7def5e9893601da82724c2016e0333751a2c8394418b4437ca24331657718aa5549bd9a61d13162aa1077686ea1a2421d07fd151856752e4156d26cf21354630acd8f8c15f3ee318c5a5fc6d0c2ee9a8942cc65d1c369f74138cb4",
        xHex: "12f0ae95b5e971b7ecf20419fb03b55eedc3624f885e1c1b727bebd98ab60d516deafb794e7def5e9893601da82724c2016e0333751a2c8394418b4437ca2433",
        yHex: "1657718aa5549bd9a61d13162aa1077686ea1a2421d07fd151856752e4156d26cf21354630acd8f8c15f3ee318c5a5fc6d0c2ee9a8942cc65d1c369f74138cb4",
        x25519UHex: null,
      },
      {
        curveId: "ss-512" as const,
        compressedHex: "038cc72b163d5cafb965a4a43865282206141a4664285d21aa1f477a3bbf734fd9ab786092dcf8c0c5777ff5dc429c6fe7e1b6192427c746c77203db9206ff618e",
        uncompressedHex: "048cc72b163d5cafb965a4a43865282206141a4664285d21aa1f477a3bbf734fd9ab786092dcf8c0c5777ff5dc429c6fe7e1b6192427c746c77203db9206ff618e0824e9f12256c41057431081f7ce4e6909d363f77fdc1992b1c49fa2c9c1786d848e404838ba6610611197e6d6a5b0392cf2ad8d15a2eeea3814c84834bbb9a9",
        xHex: "8cc72b163d5cafb965a4a43865282206141a4664285d21aa1f477a3bbf734fd9ab786092dcf8c0c5777ff5dc429c6fe7e1b6192427c746c77203db9206ff618e",
        yHex: "0824e9f12256c41057431081f7ce4e6909d363f77fdc1992b1c49fa2c9c1786d848e404838ba6610611197e6d6a5b0392cf2ad8d15a2eeea3814c84834bbb9a9",
        x25519UHex: null,
      },
      {
        curveId: "ss-68" as const,
        compressedHex: "0309140acf68445d873b",
        uncompressedHex: "0409140acf68445d873b0c7e3b98ed09f2a931",
        xHex: "09140acf68445d873b",
        yHex: "0c7e3b98ed09f2a931",
        x25519UHex: null,
      },
      {
        curveId: "ss-224" as const,
        compressedHex: "0308e3d8137179fe2dff360d771d67978f60acabbc38a820c208fcc921",
        uncompressedHex: "0408e3d8137179fe2dff360d771d67978f60acabbc38a820c208fcc9219d5edaee905c7240e957fed457c0ea656014dcd44a8c5e6cd98ef95d",
        xHex: "08e3d8137179fe2dff360d771d67978f60acabbc38a820c208fcc921",
        yHex: "9d5edaee905c7240e957fed457c0ea656014dcd44a8c5e6cd98ef95d",
        x25519UHex: null,
      },
    ];
    expect(RUST_RFC9380_ALL_18.length).toBe(ALL_CURVES.length);
    for (const expected of RUST_RFC9380_ALL_18) {
      const tsPk = derivePublicKey(expected.curveId, round, randHex);
      expect(tsPk.counter, `${expected.curveId} counter`).toBe(0);
      expect(tsPk.compressedHex, `${expected.curveId} compressedHex`).toBe(expected.compressedHex);
      expect(tsPk.uncompressedHex, `${expected.curveId} uncompressedHex`).toBe(expected.uncompressedHex);
      expect(tsPk.xHex, `${expected.curveId} xHex`).toBe(expected.xHex);
      expect(tsPk.yHex, `${expected.curveId} yHex`).toBe(expected.yHex);
      expect(tsPk.x25519UHex, `${expected.curveId} x25519UHex`).toBe(expected.x25519UHex);
    }
  });

  it("solves live 2026-12-05 ss-36 via WASM Tate pairing MOV attack in G_T, signs G1 proof, and verifies in WASM + Worker TS", async () => {
    const mov = new WasmMovSession(
      "ss-36",
      BigInt(LIVE_BEACON_2026_12_05.round),
      LIVE_BEACON_2026_12_05.randomnessHex,
      4242n
    );
    const info = JSON.parse(mov.transfer_info_json()) as {
      g_re_hex: string;
      g_im_hex: string;
      h_re_hex: string;
      h_im_hex: string;
      bilinearity_ok: boolean;
    };
    expect(info.bilinearity_ok).toBe(true);
    expect(info.g_re_hex.length).toBe(10);
    expect(info.h_re_hex.length).toBe(10);

    let scalarHex: string | null = null;
    for (let i = 0; i < 4000; i++) {
      const tick = JSON.parse(mov.step_json(64));
      if (tick.found && tick.scalar_hex) {
        scalarHex = tick.scalar_hex;
        break;
      }
    }
    expect(scalarHex).toBeTruthy();

    const sigHex = mov.sign_solution("mov_tester", scalarHex!);
    mov.free();

    const wasmVerify = JSON.parse(
      verify_signature_json(
        "ss-36",
        BigInt(LIVE_BEACON_2026_12_05.round),
        LIVE_BEACON_2026_12_05.randomnessHex,
        "mov_tester",
        sigHex
      )
    );
    expect(wasmVerify.valid).toBe(true);

    const tsVerify = await verifyChallengeSignature(
      "ss-36",
      LIVE_BEACON_2026_12_05.round,
      LIVE_BEACON_2026_12_05.randomnessHex,
      "mov_tester",
      sigHex
    );
    expect(tsVerify.valid).toBe(true);

    // Anti-malleability on ss-36: reject high-s
    const nSs36 = SMALL_AND_112_PARAMS["ss-36"].n;
    const sVal = BigInt("0x" + sigHex.slice(10));
    const highS = sigHex.slice(0, 10) + (nSs36 - sVal).toString(16).padStart(10, "0");
    const tsHighS = await verifyChallengeSignature(
      "ss-36",
      LIVE_BEACON_2026_12_05.round,
      LIVE_BEACON_2026_12_05.randomnessHex,
      "mov_tester",
      highS
    );
    expect(tsHighS.valid).toBe(false);
    expect(tsHighS.error).toMatch(/high-s/i);
  });

  it("rejects small-order torsion points on cofactor pairing curves (ss-36, ss-128) and parses 48B IETF compressed BLS12-381 G1 points", async () => {
    // On y^2 = x^3 + x (h = 4), (0, 0) is an order-2 torsion point on the curve but NOT in prime-order r subgroup G1!
    expect(() => parsePublicKeyHex("ss-36", "020000000000", 34570612)).toThrow(
      /prime-order subgroup|torsion/i
    );
    expect(() =>
      parsePublicKeyHex("ss-128", "02" + "00".repeat(16), 34570612)
    ).toThrow(/prime-order subgroup|torsion/i);

    // 48-byte IETF Zcash/BLS compressed BLS12-381 G1 generator must normalize cleanly to canonical 49-byte SEC 1 compressed hex
    const blsGenIetf48 =
      "97f1d3a73197d7942695638c4fa9ac0fc3688c4f9774b905a14e3a3f171bac586c55e83ff97a1aeffb3af00adb22c6bb";
    const parsedBls = parsePublicKeyHex("bls12-381", blsGenIetf48, 34570612);
    expect(parsedBls.compressedHex).toBe(
      "0317f1d3a73197d7942695638c4fa9ac0fc3688c4f9774b905a14e3a3f171bac586c55e83ff97a1aeffb3af00adb22c6bb"
    );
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
    curveId: "eccp-109" as const,
    round: 34570612,
    handle: "sig_test",
    pubComp: "0206397ee7304bb109d1ef3856fb91",
    pubUncomp: "0406397ee7304bb109d1ef3856fb911116d53f3b3410a924a5497272e0",
    wrongPubComp: "031266c422fb5ba8565c3fdd1d6708",
    sigHex: "187dbaa13a9f1518db199a67da28090d926509b68f8799113a838a2a",
    malSigHex: "187dbaa13a9f1518db199a67da2812c7e71421817b7d033bd923d0bb",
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
  {
    curveId: "ss-36" as const,
    round: 34570612,
    handle: "sig_test",
    pubComp: "03349e954607",
    pubUncomp: "04349e95460707238db8f3",
    wrongPubComp: "020f62936977",
    sigHex: "0a9d194542055184cc04",
    malSigHex: "0a9d1945420aae7b30d9",
  },
  {
    curveId: "ss-52" as const,
    round: 34570612,
    handle: "sig_test",
    pubComp: "032e6c5f8656c6a1",
    pubUncomp: "042e6c5f8656c6a137a2479f7ca569",
    wrongPubComp: "023183f69c3376c4",
    sigHex: "0f162e70a0d21303f50bc22511b2",
    malSigHex: "0f162e70a0d2130c0af43ddaecff",
  },
  {
    curveId: "ss-128" as const,
    round: 34570612,
    handle: "sig_test",
    pubComp: "022cc22bf82d26692a504ee85b9da9324c",
    pubUncomp: "042cc22bf82d26692a504ee85b9da9324c32b94dd9e1662fcc8f8a588f43ef1a0e",
    wrongPubComp: "02126a588e421b26978e2001887915fc0a",
    sigHex: "008a7b4ffd0a94a115d2faa32c3e09350592b1449a1cf1d5751f4e9a17813695",
    malSigHex: "008a7b4ffd0a94a115d2faa32c3e09351ee76b391980ceb702b0a47e9e3aac12",
  },
  {
    curveId: "ss-192" as const,
    round: 34570612,
    handle: "sig_test",
    pubComp: "033419592e74c6d4fa1b3eaae4e1cbce43706f74a43e80e436",
    pubUncomp: "043419592e74c6d4fa1b3eaae4e1cbce43706f74a43e80e43664b45d8f0508435b7d5c61449443d3e937054fba2600b331",
    wrongPubComp: "02562f922cd38c515599f79532e9020fa96c0105e83c0866cb",
    sigHex: "1a5aa0513a2937521cb65f36aaf08ad63f4d4393287af3150f143c94d2c32fa115fcdfc69ce8155a8ec3ad1e5b02f22d",
    malSigHex: "1a5aa0513a2937521cb65f36aaf08ad63f4d4393287af3151a2fd99a620d289e000c7f68259f45d00582272adf7bd1ee",
  },
  {
    curveId: "bn-96" as const,
    round: 34570612,
    handle: "sig_test",
    pubComp: "023891fff566e73eb87169e6e4",
    pubUncomp: "043891fff566e73eb87169e6e40a1363dde0cbd910f491a708",
    wrongPubComp: "037d31ef1016f3c493e48103fe",
    sigHex: "1221b907881ae0526f71988716d57859f1d1e59a30446691",
    malSigHex: "1221b907881ae0526f719887693963d9407820038cae3af4",
  },
  {
    curveId: "ss-256" as const,
    round: 34570612,
    handle: "sig_test",
    pubComp: "03127544fe64791b8e169e368580589fc0889cac6d8656b5d20809449858021345",
    pubUncomp: "04127544fe64791b8e169e368580589fc0889cac6d8656b5d208094498580213451f49c8f39d387e9a5050494fae87e6d00aa05a79e615651933f3fb48d60da3b9",
    wrongPubComp: "025f1616ff026230c20763e8cddc9de14462e6c7970411a05c9e89b35971cac343",
    sigHex: "0bb4ad5468f9d99343f1eb5f6509bc02a251f0118076034a955b37beecaad7ff0f42e823d5336447274d455eb206a6beee50d0686ed906504dc57c16823aeb4c",
    malSigHex: "0bb4ad5468f9d99343f1eb5f6509bc02a251f0118076034a955b37beecaad7ff1c89b8edca7834de977237d69008cf49f1be550cc0a95dc6c63b37dff7186617",
  },
  {
    curveId: "mnt4-126" as const,
    round: 34570612,
    handle: "sig_test",
    pubComp: "021642883b0406c686df450a70f8dba9ce",
    pubUncomp: "041642883b0406c686df450a70f8dba9ce0e0ed8ec85b33dbcdacd0bfa4ac06cb6",
    wrongPubComp: "0215af27c1a41700f7c20d35e723b2c534",
    sigHex: "0c0a68e89f8baca6fb84a188c6d953aa112dbc3afb2a4ca423169a66a426b9ea",
    malSigHex: "0c0a68e89f8baca6fb84a188c6d953aa222baf6d65416371218aa68365001f17",
  },
  {
    curveId: "ss-320" as const,
    round: 34570612,
    handle: "sig_test",
    pubComp: "032169bd5328a226cc0d1db43c97c4a21bb725a0cf81dcf8cf38f123accd291b7b0ed905577a3ecdb4",
    pubUncomp: "042169bd5328a226cc0d1db43c97c4a21bb725a0cf81dcf8cf38f123accd291b7b0ed905577a3ecdb466cadcdace5120abd6149d1fde1a535400e7e2675dec86542c8c9e3c39aa47320e4d05c058c7e887",
    wrongPubComp: "022cb8e2cffa7297ae253ed283d8c74164d6bf2f28b5590a7f8452fff2ebfa9cc55265956c1cf8283a",
    sigHex: "1e6a8cb43d2731f9d3592d71b359f5e7f3fab3f8d6621aa48497626e9fd6276dab794316028314ac08e83a07f1dd454af7a73f20eba568c458d5cffb8c91597f92ec1f2d062b71cbee9beda79bf58000",
    malSigHex: "1e6a8cb43d2731f9d3592d71b359f5e7f3fab3f8d6621aa48497626e9fd6276dab794316028314ac2fc3900a801f8b02b76cd4990612782c3b909f18cd3a647a05ce0a7a42dae144514c4d244ea78f7d",
  },
  {
    curveId: "ss-384" as const,
    round: 34570612,
    handle: "sig_test",
    pubComp: "02405a6e5e93230ead515683369d770785834601cede266c71de87ecba4eb3b1688726eeeb83c61a57314e060f656523dd",
    pubUncomp: "04405a6e5e93230ead515683369d770785834601cede266c71de87ecba4eb3b1688726eeeb83c61a57314e060f656523dd6acdfcb5a5b5ae05f818213559c53b0dca367948f69aaa3fc92f38bf0365ac3be10af47c7667c0768d8ecad796b200b8",
    wrongPubComp: "03091a2a110be2870b787d00f96efdbc4a7f74157bd3d42c2eae053e925e42feb92fe6de2e212b103d64b352ef931c43c1",
    sigHex: "28e79db26a32edbe4e10697887d47f5f46d0c76b3d6dba1fdc2b10ec1d4824ff9a7fa9cba219b533ad3f477a679b805b04f0bbccb11acc2dab76e9e1e543190d0cded9a9003c35ae62191c0603a7480c68d308a3ee235875d2b164e4b063b63d",
    malSigHex: "28e79db26a32edbe4e10697887d47f5f46d0c76b3d6dba1fdc2b10ec1d4824ff9a7fa9cba219b533ad3f477a679b805b29ca48fe71024154d463dddcb1b1c58a7e8d5ab0a36b54c610998d26333e09769aa669f566fc28a983edbaca2ca892a6",
  },
  {
    curveId: "bls12-184" as const,
    round: 34570612,
    handle: "sig_test",
    pubComp: "0249fe279ccc6a8188f4ff0a1eb49c760613a46e809d20be",
    pubUncomp: "0449fe279ccc6a8188f4ff0a1eb49c760613a46e809d20be3ba048d711b220e129de0ff21c89398a5bed37f5688e08",
    wrongPubComp: "0260c84dea6332b10a0d3a34461dcc372d3ad70bac3ca669",
    sigHex: "00e9b4d61042f7ee1c03b8c0146321b0050429e9d057f8b56fa3c69b833db276",
    malSigHex: "00e9b4d61042f7ee1c03b8c0146321b0057a6fb2fdd836ba81f911c26424c8fb",
  },
  {
    curveId: "bn-128" as const,
    round: 34570612,
    handle: "sig_test",
    pubComp: "024b0c195fd7e9d5675826f25adce7a8a8",
    pubUncomp: "044b0c195fd7e9d5675826f25adce7a8a80992f76940a9338ef8426351b7391b50",
    wrongPubComp: "027f307fdf73d9e4a1b6c95dabb109b2fe",
    sigHex: "78e3d4f72575bd0e41afaecc382072de0f2abb6a1b6a97c6c51e9dd00329dd05",
    malSigHex: "78e3d4f72575bd0e41afaecc382072de70d57a1b844d74c8f37146a7160f78bc",
  },
  {
    curveId: "bn254" as const,
    round: 34570612,
    handle: "sig_test",
    pubComp: "0200c0a42bb1a8fe4779efd468b9eb44b2a5aa81521709a127af085bc1a050ab22",
    pubUncomp: "0400c0a42bb1a8fe4779efd468b9eb44b2a5aa81521709a127af085bc1a050ab222beeaffdb64b52c175fe52df5135bbf0e2e6e01aaa67c025fd4d18bc757af010",
    wrongPubComp: "022bb1ebb967ff21537887d56f2a9f134ad471fecac0ae9be3b2f89431c807f3fb",
    sigHex: "2e889af238aa4e1bd9e943df55461014336e9a1b15f56f5554286a678f1ab4d10280edc26da442ef8e2eea3a52af9bded671ea7c18d37acc2375944d87f8f3f6",
    malSigHex: "2e889af238aa4e1bd9e943df55461014336e9a1b15f56f5554286a678f1ab4d12de360b0738d5d3a2a215b7c2ed1bc7e51c1fdcc60e5f5c5206c614668070c0b",
  },
  {
    curveId: "bls12-381" as const,
    round: 34570612,
    handle: "sig_test",
    pubComp: "0219c5c9d32b6c74f3541b4d3fbf9806c7f8feadb72fcc4bc29dd2a73fe9e84da75b35edb74e3a7ca5cb82c8db9aed11ca",
    pubUncomp: "0419c5c9d32b6c74f3541b4d3fbf9806c7f8feadb72fcc4bc29dd2a73fe9e84da75b35edb74e3a7ca5cb82c8db9aed11ca074b48eb0bdf623fa158a24b0e48aeacad6b69f99473b704a2939b49f9bfabc748be917f6d1f09c3f7fb494696042f5a",
    wrongPubComp: "0219873212b98f1381a8de783d5c1b0c4a60484d64cb9cdd94628ea525fe44bd864d7e11fb3b25ab396f8feb0075f8edd3",
    sigHex: "5c87d69f96b29e5dd17d35e4a27ba489634cee155e2801d49757a5a2cb9acbf8232055b8f748afb2c2b23f6973477a9f772105d47086251412007203e32cb483",
    malSigHex: "5c87d69f96b29e5dd17d35e4a27ba489634cee155e2801d49757a5a2cb9acbf850cd519a3254cd957087989e965a5d65dc9c9e2e8f7836eaedff8dfb1cd34b7e",
  },
  {
    curveId: "curve125" as const,
    round: 34570612,
    handle: "sig_test",
    pubComp: "031c788bbdf9b3a4a3a7d4f19fa1551ddb",
    pubUncomp: "041c788bbdf9b3a4a3a7d4f19fa1551ddb071305476a03ba12e3d2af7d0f835d19",
    wrongPubComp: "0300bcbe8cc33020733b93f667a018f3b1",
    sigHex: "0484792158f40bbfe80b366a4d21377f0085d5eec80343b708b59c568b57c3a8",
    malSigHex: "0484792158f40bbfe80b366a4d21377f077a2a1137fcbc48efadd5de1463dd43",
  },
  {
    curveId: "eccp-131" as const,
    round: 34570612,
    handle: "sig_test",
    pubComp: "02002a03e14c6b98f2f57d68f2a9f0c4fa11",
    pubUncomp: "04002a03e14c6b98f2f57d68f2a9f0c4fa11030f5032ea41b797b279c4efaf569d71d8",
    wrongPubComp: "02007b86603ef4e85677b713cc316a9dbb11",
    sigHex: "042d5832f61fb86918f65bc1f8f1afc45d01afe8bdfe8f16ee05c8ca7b79cebfe5e1",
    malSigHex: "042d5832f61fb86918f65bc1f8f1afc45d02de3485f4042fb02bb6b45baf27f90110",
  },
  {
    curveId: "secp144k1" as const,
    round: 34570612,
    handle: "sig_test",
    pubComp: "02bbeed949b4189f87789aa5ac2357386abb84",
    pubUncomp: "04bbeed949b4189f87789aa5ac2357386abb84ab2608c86a81c16a5b043d5d3adab50f9024",
    wrongPubComp: "0354432c43aaeb887d3bb7c1d7899fa5754e69",
    sigHex: "149a736a943bb54ea5817b99fc69b2f2961b3196cdf5548f377564fce48a042754b5d61f",
    malSigHex: "149a736a943bb54ea5817b99fc69b2f2961bce69320aab70c88a99791266ec9fdb326bb2",
  },
  {
    curveId: "ed448" as const,
    round: 34570612,
    handle: "sig_test",
    pubComp: "b557c0fe88a3b5f8c78bc7885fd4cb231be7a730c2635331969e72b0d35c531542a3096b890bc0f05deb682a77370d3127bfae3c4fa6f65080",
    pubUncomp: null,
    wrongPubComp: "9d8a0a2107fca1de01d759a02f96273f441541896002b8d4e886dee8f198ea92b3a37b553767fa89bf59e7370c8491bf748dd8a8ef8b529200",
    sigHex: "71490399c36aea8fd30ca21383a97106ac868716ad80d5af32550704c016cd350043167ed9f000bafa671767167b8f4804a2e4b41f491c130025cf8c4eaab134ac0c3fa9200e2693a8e594580e35357772a43871a8315926d622a0927dfcfe2ace3f87f3f82c432db23a5ec9646587db3f00",
    malSigHex: "71490399c36aea8fd30ca21383a97106ac868716ad80d5af32550704c016cd350043167ed9f000bafa671767167b8f4804a2e4b41f491c130025cf8c4eaab134ac0c3fa9200e2693a8e594580e35357772a43871a8315926d622a0927dfcfe2ace3f87f3f82c432db23a5ec9646587db3fff",
  },
  {
    curveId: "p521" as const,
    round: 34570612,
    handle: "sig_test",
    pubComp: "0301fdba706d95b56da8b0c6bcb255cd491860bfccdbb2f4db2e8922f35a962d33b18e5a342f248f5c336f7c30f06abe9a2056ce6b12061281aa80d7ef6512205c4293",
    pubUncomp: "0401fdba706d95b56da8b0c6bcb255cd491860bfccdbb2f4db2e8922f35a962d33b18e5a342f248f5c336f7c30f06abe9a2056ce6b12061281aa80d7ef6512205c429300b212d801c596055e48a4ede0bc019cd2333757402e5621f7d98184ee9d341a7e42e15130bef7feff9f383411d3c023f8e2fe7f5d40a5ebb15842ad558bd37232c9",
    wrongPubComp: "020146b51eb427f0433866649c4674d1d32d4044a239f3a6632dad9abf989836aaa52934e8e8ef9b39c330e1464038df3557c0eb3721891dc1a636a6b646e6b28a7e3a",
    sigHex: "010c75333080273298a9540fa6bd6d52d0586506c057f689b8bf84bf5e4eea92cee50c7917331a929b4f6fe058116668d87f2bc7ca53e6e2c89eb117c27eb3ef212000d86c3e6440cc1bd67305853707255dae41f572acf1b7f2741d084fbf3ce770a676d794c10d6ce5b1295b8095b89d8424fa192d9003db12d40401bfe36f4ecc286e",
    malSigHex: "010c75333080273298a9540fa6bd6d52d0586506c057f689b8bf84bf5e4eea92cee50c7917331a929b4f6fe058116668d87f2bc7ca53e6e2c89eb117c27eb3ef2120012793c19bbf33e4298cfa7ac8f8daa251be0a8d530e480d8be2f7b040c3188f598379f1c6765249e542244b6b90598580d6228839b4ae8973aab9afd3af426c3b9b",
  },
  {
    curveId: "brainpoolp256r1" as const,
    round: 34570612,
    handle: "sig_test",
    pubComp: "028e97e0b34d5a3753dd366614a9c18bed892d854f182411d7b2f70d1f662bd7ea",
    pubUncomp: "048e97e0b34d5a3753dd366614a9c18bed892d854f182411d7b2f70d1f662bd7ea4c00c909658c31a0e55d519eafe96ce6808511fbef15f8d4d5f2bb5d4309da46",
    wrongPubComp: "028e1b1c2bb6aef74691b1f80e033bbbca2e1e01637788633805251d2beb2b1599",
    sigHex: "5c34e558776058b5f9bdb5ca576fb16f8c264a9a61ff503b207021ea463bb22e3c0332e4063dec2b379f33fe95388d46450e5815bd6fb8357c67a0978ccb1e13",
    malSigHex: "5c34e558776058b5f9bdb5ca576fb16f8c264a9a61ff503b207021ea463bb22e6df824f79bb0bd9106c6d692084b002b472b228df7f1eec213b66deb0a7d3894",
  },
  {
    curveId: "cp3-240" as const,
    round: 34570612,
    handle: "sig_test",
    pubComp: "0312ff30aaeb5b0a78faceff5b4da4b819465f94bdd39331dc005e126c6b55",
    pubUncomp: "0412ff30aaeb5b0a78faceff5b4da4b819465f94bdd39331dc005e126c6b550c4d78e08e9c81c98f7551fdb75bc3b7881648aeb080c56d90b4f8ac70db",
    wrongPubComp: "037ca52d1ed9d18be3faa1925217fd5c6f9529c7d80426d67a3f73aa294b04",
    sigHex: "124e9a5dca4fd66e07dcf87434fcb60f5963e660744ee3ad9db3aeac3bb2",
    malSigHex: "124e9a5dca4fd66e07dcf87434fcb6201ef971b32758c42c8b73556601b7",
  },
  {
    curveId: "mnt6-159" as const,
    round: 34570612,
    handle: "sig_test",
    pubComp: "035d473a36af92a5fe4abadcad7a83ddbe827d574a",
    pubUncomp: "045d473a36af92a5fe4abadcad7a83ddbe827d574a1fb536f02a2192239ddaf1b5d817ac82ad2f94e9",
    wrongPubComp: "0254f75bc6afa1043efe9646f6a271597e688d4a41",
    sigHex: "19a0c7087d778945588f1235e5147c65e73fd7150fc1f6820ecb5d3fafffa593b1a80740cb83dade",
    malSigHex: "19a0c7087d778945588f1235e5147c65e73fd71514c8c61add0134477746f1010ad764428fb0ec1f",
  },
  {
    curveId: "fourq" as const,
    round: 34570612,
    handle: "sig_test",
    pubComp: "7d9f8030bbe56472ed8f7dd0891b061cea195bf4211b6ece5c1fcaf0aa423b38",
    pubUncomp: null,
    wrongPubComp: "fb7f16237e3bcb4f215b3ae961c15f08037f09a0280aab02e65b5ce658515e1e",
    sigHex: "088e7421caf792951925d61675408641b78d17b398ef7104d28d18f9b78591a03193d52fd5ec0160c774664dc907a9648c4be138bcd71a142cb4319c69aa1900",
    malSigHex: "088e7421caf792951925d61675408641b78d17b398ef7104d28d18f9b78591a018204cf7e340b48f60ee754b1708664472609dd53e6f6e049fbe8fea2a764300",
  },
  {
    curveId: "mnt4-298" as const,
    round: 34570612,
    handle: "sig_test",
    pubComp: "0202dac4b93bd933e5d4e49ff5d01e63787bda2e8fe67a3f08b0106c6ddcef6c3c77fb9c376b7f",
    pubUncomp: "0402dac4b93bd933e5d4e49ff5d01e63787bda2e8fe67a3f08b0106c6ddcef6c3c77fb9c376b7f02dc9fc94fa8629f334d17a678bce669824b45f57a5910feb18d09e77a482f411cd0b16ff40c",
    wrongPubComp: "02019cef48ce8a060024424f277eef51b851aea590c5d780051b629890a0643032abe852fee98e",
    sigHex: "024a160395b172742d10fe6e54a9f83ebd470ed1051d6bced42afae522f0abd98257724c60d5011772678fc6d64843e219553d3077244c004e0fb3a2196ac53aeb43d52c5db1d81c5ba44c37",
    malSigHex: "024a160395b172742d10fe6e54a9f83ebd470ed1051d6bced42afae522f0abd98257724c60d502a5855544accc1de0bb8e5b175e53ca7d630ee48df2e1de86cca71995a75d915c87a45bb3ca",
  },
  {
    curveId: "bls12-256" as const,
    round: 34570612,
    handle: "sig_test",
    pubComp: "03a352aabf2cf6b90535ea0c20ffe1a23d3dd9c1362481a7693697f3809f4c3c94",
    pubUncomp: "04a352aabf2cf6b90535ea0c20ffe1a23d3dd9c1362481a7693697f3809f4c3c94d67f7d693dcee618d852ebc3af56da5200d78b18f2b76670e3baa6c8c4c42985",
    wrongPubComp: "03a56f7b1f516495698d42ce40fc448626e728d546fcb3a489c7b756c854300e2a",
    sigHex: "0bc74365993e75da90bdf321a428c392cd0f64d414ba043ec9a767f8e68f7ccaf23222bb7521826d4333e91f",
    malSigHex: "0bc74365993e75da90bdf321a428c392cd0f64d414ba07f65e1905d612cd816b27a4da8c1f9810cbc1fd7b12",
  },
  {
    curveId: "mnt6-124" as const,
    round: 34570612,
    handle: "sig_test",
    pubComp: "030b6e66bb86ef450acfa18a0a2c71c99d",
    pubUncomp: "040b6e66bb86ef450acfa18a0a2c71c99d0c96f39e2d4b509d22e4bda8e902f4ed",
    wrongPubComp: "0301b417f83c089a8a2d522a4603987a8b",
    sigHex: "011e0e0221e14a69b088d3c2c2f4d270042a2cb20ea7a91ead1db43284110060",
    malSigHex: "011e0e0221e14a69b088d3c2c2f4d2700a706716257ba305c1472d08ca486957",
  },
  {
    curveId: "bls24-509" as const,
    round: 34570612,
    handle: "sig_test",
    pubComp: "020225e727434dd22492cce1b2359c26644db928dedd8c08fd66101626ae04265c0fe0e730f5f525e6d371dd1517fff25de8c4cf10032623637cada3fc3627f395",
    pubUncomp: "040225e727434dd22492cce1b2359c26644db928dedd8c08fd66101626ae04265c0fe0e730f5f525e6d371dd1517fff25de8c4cf10032623637cada3fc3627f395167f958c88230319aabeb228b3718d938d34176eeee9297f4f0a2a68c2f6b4f5803cc072ab64bf285223bec89d2c024e7920395720cde6021c2634f95aacc1d2",
    wrongPubComp: "0210c8e757650724450fc5615f312e220fa52590125fefb0480169287a14d7a107027abd5ad4170442bf7482242fb1d72f604648a4e96051cdaea127d21ff21124",
    sigHex: "00172e7054fed29f9b8eb998d6776032c0cb995d2f028e5d9a8ba7546a8376aa9c6b8a53ba1ebd53783fddfa6495f6aa5134048400274faa7fb1e0de539ff32ff558f6e5329783f34e7417dbf28fc029fe8c4728fc3c02c350d1c826ea56c6da993de44cf88d84f9",
    malSigHex: "00172e7054fed29f9b8eb998d6776032c0cb995d2f028e5d9a8ba7546a8376aa9c6b8a53ba1ebd53783fddfa6495f6aa5134048400eb1e96cad13555836b049d0b898e716c5e60ef79faec16685707bd802988099ed337684cf43d71c51e912566e2633307727b08",
  },
  {
    curveId: "ss-512" as const,
    round: 34570612,
    handle: "sig_test",
    pubComp: "02592a9247d60995c39f27f095ecb072c83f0b0d703657fd475416913a8b87881054366b119e41f91f1080b0b6fc671cdf5897cc15f0cb6dad566cccc8e78ba624",
    pubUncomp: "04592a9247d60995c39f27f095ecb072c83f0b0d703657fd475416913a8b87881054366b119e41f91f1080b0b6fc671cdf5897cc15f0cb6dad566cccc8e78ba624a597b0ccc3f6eb959a3d848fc4f61f2e92d4f9a08e157bc342096de7f5321fc09098216842db8216def586e007f9fabcb1eb049bd70bc432c81454b66f933a1c",
    wrongPubComp: "0287eceadd6fca0e763cc7f42ab0528ef586ca17cde90d7dc3e06a314c33bc353196aa014ae101e11b0ef3bc9b2b97916aaf57705e75b3ea5e554dd233179ae2a9",
    sigHex: "12a8c52d6d2eee80d6a14a2d6f1dbaeeb6c498a655a2603e5c3f5eeeb02498a556a1e5cfea078514dc8ec123f46f797cda100d549033b9c5cca34be8d14e512000ba1b835fcf0d41c3b0d42edc8c0b9c321abe14dfcd9368faec67b19df2bc0a51c3b0a848976da2dc236f20f0318b26dacdcecab06ae0e80fc07072f76a4e58",
    malSigHex: "12a8c52d6d2eee80d6a14a2d6f1dbaeeb6c498a655a2603e5c3f5eeeb02498a556a1e5cfea078514dc8ec123f46f797cda100d549033b9c5cca34be8d14e51202c24a8563e782df1670fa9b9305ad4df8f8704af4c05217e0430536810ae3c4be143cade350cfb86e4c813e36fcb9184db58fc9232d21ffe60d813b8c30cdf1f",
  },
  {
    curveId: "ss-68" as const,
    round: 34570612,
    handle: "sig_test",
    pubComp: "0207fa8a3623c8b4f47c",
    pubUncomp: "0407fa8a3623c8b4f47c08a7845c058ef70c52",
    wrongPubComp: "03055d90c82648316d29",
    sigHex: "086bba9071c2e6090001ee1e9ce5748d",
    malSigHex: "086bba9071c2e6090eedea68a0aac0ca",
  },
  {
    curveId: "ss-224" as const,
    round: 34570612,
    handle: "sig_test",
    pubComp: "03a9afcc12f30e2cfeef59c041ed43eed92320c82104f5b40211306f2f",
    pubUncomp: "04a9afcc12f30e2cfeef59c041ed43eed92320c82104f5b40211306f2f3438a4f06721b37d4bc12d1ebda1d238ec6f9f211c647dd243acfccd",
    wrongPubComp: "035feddcdaf4547c0886a29a00ba8ff1be9517e40947ffcafee44c2694",
    sigHex: "095c5373a07249dc1a983d6780c16faad23dad12947991d0366bd88f144849a355b6b9c5376276d7336564868564edfef4da3516e877656f",
    malSigHex: "095c5373a07249dc1a983d6780c16faad23dad12947991d0366bd88f191b0e0aed02f1cad1a825aa88b61f6aca4fa6636a4fb32c3a2d0498",
  },
];

describe("All 42 curves: real Rust-signed test vectors verified against explicit public key Q", () => {
  it("validates every curve (42/42) against compressed & uncompressed Q_test and rejects wrong Q, wrong handle, and malleated signatures", async () => {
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
    const app = createApp({ ignoreCurveStartDate: true });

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

describe("FourQ (GF((2^127-1)^2)) hardened SchnorrQ proof security", () => {
  function encodeLe32(v: bigint): Uint8Array {
    const out = new Uint8Array(32);
    let rem = v;
    for (let i = 0; i < 32; i++) {
      out[i] = Number(rem & 0xffn);
      rem >>= 8n;
    }
    return out;
  }

  function decodeLe(bytes: Uint8Array): bigint {
    let v = 0n;
    for (let i = bytes.length - 1; i >= 0; i--) v = (v << 8n) | BigInt(bytes[i]);
    return v;
  }

  it("enforces strict anti-malleable, torsion-free, low-32B-hash SchnorrQ verification", async () => {
    const round = 34570612;
    const handle = "fourq_audit";
    const msgBytes = new TextEncoder().encode(`ecdlp.live|v1|fourq|${round}|${handle}`);
    const a = 0x13579bdf2468ace013579bdf2468ace013579bdf2468ace013579bdf2468acen % FOURQ_N;

    // Pick a deterministic nonce r where S < 2^246 - N so S' = S + N is STILL < 2^246
    // (exposing FourQlib schnorrq.c's exact malleability window!).
    const TWO_246 = 1n << 246n;
    let chosenNonce = 1000n;
    let sigPack = signSchnorrQWithScalar(a, msgBytes, chosenNonce);
    for (let tries = 0; tries < 64; tries++) {
      const candidate = signSchnorrQWithScalar(a, msgBytes, 1000n + BigInt(tries) * 999983n);
      const sCand = decodeLe(candidate.signatureBytes.slice(32, 64));
      if (sCand + FOURQ_N < TWO_246) {
        chosenNonce = 1000n + BigInt(tries) * 999983n;
        sigPack = candidate;
        break;
      }
    }

    const sOrig = decodeLe(sigPack.signatureBytes.slice(32, 64));
    expect(sOrig + FOURQ_N < TWO_246).toBe(true);
    const pubHex = bytesToHex(sigPack.publicKeyBytes);
    const sigHex = bytesToHex(sigPack.signatureBytes);
    const pk = parsePublicKeyHex("fourq", pubHex, round);

    // 1. Canonical SchnorrQ signature verifies via bigint-fourq
    const ok = await verifySignatureWithPublicKey("fourq", round, pk, handle, sigHex);
    expect(ok.valid).toBe(true);
    expect(ok.verifiedBy).toBe("bigint-fourq");

    // 2. Reject FourQlib's N <= S < 2^246 malleability window (S' = S + N < 2^246)
    const malS = new Uint8Array(sigPack.signatureBytes);
    malS.set(encodeLe32(sOrig + FOURQ_N), 32);
    const resMalS = await verifySignatureWithPublicKey("fourq", round, pk, handle, bytesToHex(malS));
    expect(resMalS.valid).toBe(false);
    expect(resMalS.error).toMatch(/S >= N|malleability/i);

    // 3. Reject bit 127 set on R (bytes[15] |= 0x80) and on public key Q
    const badBit127R = new Uint8Array(sigPack.signatureBytes);
    badBit127R[15] |= 0x80;
    const resBit127R = await verifySignatureWithPublicKey("fourq", round, pk, handle, bytesToHex(badBit127R));
    expect(resBit127R.valid).toBe(false);
    expect(resBit127R.error).toMatch(/bit 127/i);

    const badBit127Pub = new Uint8Array(sigPack.publicKeyBytes);
    badBit127Pub[15] |= 0x80;
    expect(() => parsePublicKeyHex("fourq", bytesToHex(badBit127Pub), round)).toThrow(/bit 127/i);

    // 4. Reject non-canonical y0 = p = 2^127 - 1 and y1 = p = 2^127 - 1
    const nonCanonY0 = "ff".repeat(15) + "7f" + "00".repeat(16);
    expect(() => parsePublicKeyHex("fourq", nonCanonY0, round)).toThrow(/non-canonical|>= 2\^127/i);
    const nonCanonY1 = "01" + "00".repeat(15) + "ff".repeat(15) + "7f";
    expect(() => parsePublicKeyHex("fourq", nonCanonY1, round)).toThrow(/non-canonical|>= 2\^127/i);

    // 5. Reject identity (0, 1) and x == 0 with sign bit == 1
    const identityHex = "01" + "00".repeat(31);
    expect(() => parsePublicKeyHex("fourq", identityHex, round)).toThrow(/identity|prime-order/i);
    const zeroXSign1 = "01" + "00".repeat(30) + "80";
    expect(() => parsePublicKeyHex("fourq", zeroXSign1, round)).toThrow(/sign bit|x == 0/i);

    // 6. Reject torsion-perturbed R + T and Q + T (cofactor 392 = 2^3 * 7^2 torsion protection!)
    // Construct a real non-trivial torsion point T on FourQ via an un-cleared point multiplied by N.
    // Any affine point (x, y) on -x^2 + y^2 = 1 + d*x^2*y^2 not in E[N] yields [N]P != O of order | 392.
    // Find a small-order torsion point by testing y = (k, 0) for k = 2..40 until we get [N]P != O.
    const { decodeFourQPointStrict, FOURQ_COFACTOR } = await import("./fourq");
    let torsionPt: ReturnType<typeof decodeFourQPointStrict> | null = null;
    for (let k = 2; k <= 80 && !torsionPt; k++) {
      const candidateBytes = new Uint8Array(32);
      candidateBytes[0] = k;
      try {
        const pt = decodeFourQPointStrict(candidateBytes);
        const t = fourQScalarMulRaw(pt, FOURQ_N);
        if (!(t.x[0] === 0n && t.x[1] === 0n && t.y[0] === 1n && t.y[1] === 0n)) {
          // Verify [392]t == O so t is a genuine non-identity torsion point
          const cleared = fourQScalarMulRaw(t, FOURQ_COFACTOR);
          expect(cleared.x[0] === 0n && cleared.x[1] === 0n && cleared.y[0] === 1n && cleared.y[1] === 0n).toBe(true);
          torsionPt = t;
        }
      } catch {
        // y not on curve, try next
      }
    }
    expect(torsionPt).not.toBeNull();

    const rPoint = fourQScalarMulRaw(FOURQ_G, chosenNonce);
    const rPolluted = encodeFourQPoint(fourQAdd(rPoint, torsionPt!));
    const pollutedSig = new Uint8Array(64);
    pollutedSig.set(rPolluted, 0);
    pollutedSig.set(sigPack.signatureBytes.slice(32, 64), 32);
    const resTorsionR = await verifySignatureWithPublicKey("fourq", round, pk, handle, bytesToHex(pollutedSig));
    expect(resTorsionR.valid).toBe(false);
    expect(resTorsionR.error).toMatch(/torsion|prime-order/i);

    const aPoint = fourQScalarMulRaw(FOURQ_G, a);
    const qPolluted = encodeFourQPoint(fourQAdd(aPoint, torsionPt!));
    expect(() => parsePublicKeyHex("fourq", bytesToHex(qPolluted), round)).toThrow(/torsion|prime-order/i);

    // 7. Reject EdDSA-style addition S = (r + h*a) mod N (must be SchnorrQ subtraction r - h*a)
    const rBytes = sigPack.signatureBytes.slice(0, 32);
    const hHash = sha512(new Uint8Array([...rBytes, ...sigPack.publicKeyBytes, ...msgBytes]));
    const hLow32 = decodeLe(hHash.slice(0, 32)) % FOURQ_N;
    const sWrongSign = (chosenNonce + hLow32 * a) % FOURQ_N;
    const wrongSignSig = new Uint8Array(64);
    wrongSignSig.set(rBytes, 0);
    wrongSignSig.set(encodeLe32(sWrongSign), 32);
    const resWrongSign = await verifySignatureWithPublicKey("fourq", round, pk, handle, bytesToHex(wrongSignSig));
    expect(resWrongSign.valid).toBe(false);

    // 8. Reject full 64-byte SHA-512 challenge reduction H_64 mod N (must be low-32B H[0..32] mod N)
    const hFull64 = decodeLe(hHash) % FOURQ_N;
    expect(hFull64).not.toBe(hLow32);
    const sFull64 = (((chosenNonce - (hFull64 * a) % FOURQ_N) % FOURQ_N) + FOURQ_N) % FOURQ_N;
    const full64Sig = new Uint8Array(64);
    full64Sig.set(rBytes, 0);
    full64Sig.set(encodeLe32(sFull64), 32);
    const resFull64 = await verifySignatureWithPublicKey("fourq", round, pk, handle, bytesToHex(full64Sig));
    expect(resFull64.valid).toBe(false);

    // Sanity: H2C golden point is in prime subgroup and matches Rust/Python
    const rand = hexToBytes("d4d4d8ddd26e605073576945d3d7601fe0fd1030a640502b3d7f777345f6bfe1");
    const h2cIn = new Uint8Array([...new TextEncoder().encode("ecdlp.live:v1:round:34570612:"), ...rand]);
    expect(bytesToHex(encodeFourQPoint(hashToCurveFourQ(h2cIn, "ECDLP.LIVE-V1-with-FOURQ_XMD:SHA-512_ELL2_RO_")))).toBe(
      "d817795b7fe91400b4680ee31b0ddf6f5ae7ba455c67977ca499524ca7c65f55"
    );
  });
});

import {
  BINDING_MAX_LEN,
  canonicalMessage,
  parseOptionalBinding,
  validateBinding,
} from "./curves";
import { specialCanonicalMessage } from "./specialKeys";

describe("Optional high-entropy identity binding (>512-bit commitment)", () => {
  it("validates URL-safe case-preserving bindings up to 256 chars and rejects delimiters/oversize", () => {
    const sha512Hex = "9f86d081884c7d65".repeat(8); // 128 chars = 512 bits hex
    const b64url1032b =
      "AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-".repeat(4) + "AbCdEfGhIjKlMnOpQrSt"; // 172 chars > 1024 bits
    const max256 = "A".repeat(BINDING_MAX_LEN);
    const over257 = "A".repeat(BINDING_MAX_LEN + 1);

    expect(validateBinding("a")).toBe(true);
    expect(validateBinding(sha512Hex)).toBe(true);
    expect(validateBinding(b64url1032b)).toBe(true);
    expect(validateBinding(max256)).toBe(true);

    expect(validateBinding("")).toBe(false);
    expect(validateBinding(over257)).toBe(false);
    expect(validateBinding("has|pipe")).toBe(false);
    expect(validateBinding("has space")).toBe(false);
    expect(validateBinding("std+base64/with=")).toBe(false);
    expect(validateBinding("dot.separated")).toBe(false);

    expect(parseOptionalBinding(undefined)).toEqual({ ok: true, value: null });
    expect(parseOptionalBinding(null)).toEqual({ ok: true, value: null });
    expect(parseOptionalBinding("")).toEqual({ ok: true, value: null });
    expect(parseOptionalBinding("   ")).toEqual({ ok: true, value: null });
    expect(parseOptionalBinding(`  ${b64url1032b}  `)).toEqual({
      ok: true,
      value: b64url1032b,
    });
    expect(parseOptionalBinding(12345).ok).toBe(false);
    expect(parseOptionalBinding("bad|pipe").ok).toBe(false);
    expect(parseOptionalBinding(over257).ok).toBe(false);

    // Canonical messages remain 100% backwards compatible when binding is omitted/empty
    expect(canonicalMessage("secp256k1", 34541812, "alice")).toBe(
      "ecdlp.live|v1|secp256k1|34541812|alice"
    );
    expect(canonicalMessage("secp256k1", 34541812, "alice", null)).toBe(
      "ecdlp.live|v1|secp256k1|34541812|alice"
    );
    expect(canonicalMessage("secp256k1", 34541812, "alice", b64url1032b)).toBe(
      `ecdlp.live|v1|secp256k1|34541812|alice|${b64url1032b}`
    );
    expect(specialCanonicalMessage("satoshi-genesis", "anon_1")).toBe(
      "ecdlp.live|v1|special|satoshi-genesis|anon_1"
    );
    expect(specialCanonicalMessage("satoshi-genesis", "anon_1", sha512Hex)).toBe(
      `ecdlp.live|v1|special|satoshi-genesis|anon_1|${sha512Hex}`
    );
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
