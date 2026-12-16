import fs from "node:fs";
import path from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import { sha512 } from "@noble/hashes/sha512";
import { bytesToHex, hexToBytes } from "@noble/hashes/utils";
import { ALL_CURVES, DRAND_QUICKNET, type CurveId } from "./curves";
import {
  formatCompactDurationMs,
  formatDurationMs,
  formatExactDurationMs,
} from "./durationFormat";
import {
  derivePublicKey,
  parsePublicKeyHex,
  verifyDrandQuicknetBeacon,
  verifySignatureWithPublicKey,
} from "./crypto";
import { buildLlmsFullTxt, buildLlmsTxt } from "./crawlDocs";
import {
  computeBucketHead,
  computeEmptyBucketHead,
  computePublicProofContentHash,
  computeQuarantineCommitment,
  deriveMtlKeypairFromSeedHex,
  encodePublicBucketLeaf,
  mtlHashInt,
  mtlHashLeaf,
} from "./transparencyLog";
import {
  buildActiveCurveRegistryJson,
  buildPlainTextProtocolSpec,
  getFullCurveDomainSpec,
  PROTOCOL_GOLDEN_VECTORS,
} from "../../web/src/lib/protocolSpec";
import {
  isHallOfFameExcludedCurve,
  selectHallOfFameHighlights,
} from "../../web/src/lib/hallOfFameHighlights";
import { DrandHistoryPage } from "../../web/src/components/DrandHistoryPage";
import { HallOfFameScalingChart } from "../../web/src/components/HallOfFameScalingChart";
import { AlgorithmsPage } from "../../web/src/components/AlgorithmsPage";
import { SubexponentialPage } from "../../web/src/components/SubexponentialPage";
import { UNBROKEN_FRONTIER_MATRIX } from "../../web/src/components/UnbrokenFrontierSection";
import type { HallOfFameCurveRecord, HallOfFameResponse } from "../../web/src/lib/api";

describe("ecdlp.live-v1 self-contained protocol specification & golden vectors", () => {
  it("contains zero unannounced ecdlp.dev references and zero em-dashes across crawl docs and protocol spec", () => {
    const llms = buildLlmsTxt("https://ecdlp.live", "2026-12-10", true);
    const llmsFull = buildLlmsFullTxt("https://ecdlp.live", "2026-12-10", true);
    const mdSpec = buildPlainTextProtocolSpec("2026-12-10", true);

    for (const doc of [llms, llmsFull, mdSpec]) {
      expect(doc.toLowerCase()).not.toContain("ecdlp.dev");
      expect(doc.toLowerCase()).not.toContain("c2sp");
      expect(doc).not.toContain("—");
      expect(doc).not.toContain("IETF CFRG");
      expect(doc.toLowerCase()).not.toContain("elliptic-curve");
    }

    // Ensure zero C2SP mentions anywhere across Clause 10 source and protocol UI
    const root = path.resolve(__dirname, "../..");
    for (const rel of [
      "worker/src/transparencyLog.ts",
      "worker/src/roughtime.ts",
      "worker/src/db/tlog.ts",
      "web/src/lib/protocolSpec.ts",
      "web/src/components/HowItWorksPage.tsx",
    ]) {
      const src = fs.readFileSync(path.join(root, rel), "utf8");
      expect(src.toLowerCase(), `${rel} must never mention c2sp`).not.toContain("c2sp");
    }
  });

  it("exposes complete domain parameters including generator G for all 42 curves in JSON and Markdown", () => {
    const jsonRaw = buildActiveCurveRegistryJson("2026-12-10", true);
    const parsed = JSON.parse(jsonRaw) as {
      spec: string;
      curves: Array<{
        id: string;
        p: string;
        n: string;
        h: string;
        gx: string;
        gy: string;
        coordBytes: number;
        scalarBytes: number;
        sigBytes: number;
        rfc9380: { suiteId: string; dst: string; L: number };
      }>;
    };
    expect(parsed.spec).toBe("ecdlp.live-v1");
    expect(parsed.curves).toHaveLength(ALL_CURVES.length);

    const mdSpec = buildPlainTextProtocolSpec("2026-12-10", true);
    for (const meta of ALL_CURVES) {
      const dom = getFullCurveDomainSpec(meta.id);
      expect(dom.p).toMatch(/^0x[0-9a-f]+$/);
      expect(dom.n).toMatch(/^0x[0-9a-f]+$/);
      expect(dom.h).toMatch(/^0x[0-9a-f]+$/);
      expect(dom.gx.length).toBeGreaterThan(2);
      expect(dom.gy.length).toBeGreaterThan(2);
      expect(dom.sigBytes).toBe(meta.sigBytes);
      expect(mdSpec).toContain(`- \`${meta.id}\``);
      expect(mdSpec).toContain(`G=(${dom.gx}, ${dom.gy})`);
    }
  });

  it("cryptographically verifies every golden test vector published in Clause 11", async () => {
    // 11.1 Beacon verification vector
    const b = PROTOCOL_GOLDEN_VECTORS.beacon;
    expect(verifyDrandQuicknetBeacon(b.round, b.randomnessHex, b.signatureHex)).toBe(true);

    // 11.2 Key derivation vectors across all 4 mapping paths
    const drv = PROTOCOL_GOLDEN_VECTORS.derivationRound;
    for (const v of drv.curves) {
      const pk = derivePublicKey(v.curveId, drv.round, drv.randomnessHex);
      expect(pk.compressedHex, `${v.curveId} derived Q`).toBe(v.compressedHex);
      if (v.secondaryHex) {
        expect(pk.x25519UHex, `${v.curveId} secondary coord`).toBe(v.secondaryHex);
      }
    }

    // 11.3 Signature verification vectors
    for (const s of PROTOCOL_GOLDEN_VECTORS.signing) {
      const pk = parsePublicKeyHex(s.curveId, s.publicKeyCompressedHex, drv.round);
      const res = await verifySignatureWithPublicKey(
        s.curveId,
        drv.round,
        pk,
        "spec_vector",
        s.signatureHex,
        s.canonicalMessage
      );
      expect(res.valid, `${s.curveId} signing vector: ${res.error ?? "ok"}`).toBe(true);
    }

    // 11.3 Length-prefixed binding commitment vector
    const bv = PROTOCOL_GOLDEN_VECTORS.binding;
    const xBytes = new TextEncoder().encode(bv.xAscii);
    const lenBuf = new Uint8Array(4);
    new DataView(lenBuf.buffer).setUint32(0, xBytes.length, false);
    expect(bytesToHex(lenBuf)).toBe(bv.xLenU32BeHex);
    const input = new Uint8Array([
      ...new TextEncoder().encode("ecdlp.live:binding:v1:"),
      ...lenBuf,
      ...xBytes,
      ...hexToBytes(bv.saltHex),
    ]);
    expect(bytesToHex(sha512(input))).toBe(bv.bindingHex);

    // 11.4 Ordered Transparency Log & MTL Mode golden test vectors (Clause 10)
    const tv = PROTOCOL_GOLDEN_VECTORS.transparencyLog;
    expect(bytesToHex(computeEmptyBucketHead(tv.emptyBucketKey))).toBe(tv.emptyBucketHeadHex);

    const e36SigningVec = PROTOCOL_GOLDEN_VECTORS.signing.find((s) => s.curveId === "ecdlp-36")!;
    const proofInput = {
      kind: "curve" as const,
      curveId: "ecdlp-36",
      round: drv.round,
      handle: "spec_vector",
      binding: null,
      publicKeyHex: e36SigningVec.publicKeyCompressedHex,
      signatureHex: e36SigningVec.signatureHex,
    };
    const contentHash = computePublicProofContentHash(proofInput);
    expect(bytesToHex(contentHash)).toBe(tv.publicContentHashHex);
    const leaf0 = encodePublicBucketLeaf({
      leafIndex: 0,
      isFinal: false,
      receivedAtMs: tv.publicLeafReceivedAtMs,
      solveMs: tv.publicLeafSolveMs,
      contentHash32B: contentHash,
    });
    expect(bytesToHex(leaf0)).toBe(tv.publicLeaf0Hex);
    expect(bytesToHex(computeBucketHead(tv.publicBucketKey, [leaf0]))).toBe(tv.publicBucketHeadHex);

    const qCommit = computeQuarantineCommitment(hexToBytes(tv.quarantineRandomizerHex), proofInput);
    expect(bytesToHex(qCommit)).toBe(tv.quarantineCommitmentHex);

    const mtlKp = deriveMtlKeypairFromSeedHex(tv.mtlTestSeedHex);
    expect(mtlKp.sidHex).toBe(tv.mtlSidHex);
    const h0 = mtlHashLeaf(
      mtlKp.sid,
      0,
      hexToBytes(tv.mtlRand0Hex),
      new TextEncoder().encode(tv.mtlMsg0Ascii)
    );
    const h1 = mtlHashLeaf(
      mtlKp.sid,
      1,
      hexToBytes(tv.mtlRand1Hex),
      new TextEncoder().encode(tv.mtlMsg1Ascii)
    );
    const h01 = mtlHashInt(mtlKp.sid, 0, 1, h0, h1);
    expect(bytesToHex(h0)).toBe(tv.mtlLeaf0HashHex);
    expect(bytesToHex(h1)).toBe(tv.mtlLeaf1HashHex);
    expect(bytesToHex(h01)).toBe(tv.mtlInt01HashHex);
  });
});

describe("Hall of Fame stathead highlights selector", () => {
  const mkEntry = (
    id: number,
    curveId: HallOfFameResponse["curveRecords"][number]["curveId"],
    handle: string,
    solveMs: number,
    utcDate: string
  ) => ({
    rank: 1,
    id,
    curveId,
    round: 34685812,
    utcDate,
    handle,
    signatureHex: "00".repeat(10),
    publicKeyHex: "02" + "00".repeat(5),
    verifiedAtMs: 1796860800000 + solveMs,
    solveMs,
    computeMs: null,
    clientMeta: null,
    beaconRandomnessHex: null,
  });

  it("excludes built-in-tool and sub-second curves from Hall of Fame rendering and highlights", () => {
    expect(isHallOfFameExcludedCurve("ecdlp-36", 5000)).toBe(true);
    expect(isHallOfFameExcludedCurve("ecdlp-64", 1200)).toBe(true);
    expect(isHallOfFameExcludedCurve("ss-52", 2500)).toBe(true);
    expect(isHallOfFameExcludedCurve("ecdlp-80", 385)).toBe(true);
    expect(isHallOfFameExcludedCurve("ss-192", 960)).toBe(true);
    expect(isHallOfFameExcludedCurve("ecdlp-96", 32084)).toBe(false);
    expect(isHallOfFameExcludedCurve("mnt4-126", 91361)).toBe(false);
    expect(isHallOfFameExcludedCurve("curve125", null)).toBe(false);
  });

  it("caps highlights at 4, pairs prime & pairing frontiers with player leaders, and ignores pre-launch backfill daily wins", () => {
    const sample: HallOfFameResponse = {
      utcDate: "2026-12-10",
      breachedCanaries: [],
      totals: { totalVerifiedBreaks: 100, uniqueSolvers: 20, curvesEverBroken: 5, totalCurves: 40 },
      curveRecords: [
        {
          curveId: "ecdlp-36",
          displayName: "ECDLP-36",
          alias: "36b",
          track: "prime",
          tier: "daily",
          bits: 36,
          effectiveSecurityBits: 18,
          totalSolves: 50,
          fastestRecord: mkEntry(1, "ecdlp-36", "rossng", 206, "2026-12-10"),
          firstEverBreak: mkEntry(2, "ecdlp-36", "grittygrease", 5000, "2026-12-06"),
        },
        {
          curveId: "ecdlp-80",
          displayName: "ECDLP-80",
          alias: "80b",
          track: "prime",
          tier: "stepping",
          bits: 80,
          effectiveSecurityBits: 40,
          totalSolves: 20,
          fastestRecord: mkEntry(3, "ecdlp-80", "rossng", 385, "2026-12-10"),
          firstEverBreak: mkEntry(4, "ecdlp-80", "grittygrease", 5100, "2026-12-06"),
        },
        {
          curveId: "ecdlp-96",
          displayName: "ECDLP-96",
          alias: "96b",
          track: "prime",
          tier: "stepping",
          bits: 96,
          effectiveSecurityBits: 48,
          totalSolves: 13,
          fastestRecord: mkEntry(2100, "ecdlp-96", "Hatted_Magi", 32084, "2026-12-08"),
          firstEverBreak: mkEntry(2100, "ecdlp-96", "Hatted_Magi", 32084, "2026-12-08"),
        },
        {
          curveId: "eccp-109",
          displayName: "ECCp-109",
          alias: "109b",
          track: "prime",
          tier: "stepping",
          bits: 109,
          effectiveSecurityBits: 54,
          totalSolves: 1,
          fastestRecord: mkEntry(2400, "eccp-109", "Hatted_Magi", 44012637, "2026-12-08"),
          firstEverBreak: mkEntry(2400, "eccp-109", "Hatted_Magi", 44012637, "2026-12-08"),
        },
        {
          curveId: "secp112r1",
          displayName: "secp112r1",
          alias: "112b",
          track: "prime",
          tier: "stepping",
          bits: 112,
          effectiveSecurityBits: 56,
          totalSolves: 1,
          fastestRecord: mkEntry(2556, "secp112r1", "MAXSIM", 104581055, "2026-12-07"),
          firstEverBreak: mkEntry(2556, "secp112r1", "MAXSIM", 104581055, "2026-12-07"),
        },
        {
          curveId: "mnt4-126",
          displayName: "MNT4-126",
          alias: "MNT4",
          track: "pairing",
          tier: "stepping",
          bits: 126,
          effectiveSecurityBits: 52,
          totalSolves: 4,
          fastestRecord: mkEntry(2992, "mnt4-126", "forwardsecrecy", 91361, "2026-12-10"),
          firstEverBreak: mkEntry(2787, "mnt4-126", "Raullen", 6176126, "2026-12-09"),
        },
      ],
      topSolvers: [
        {
          rank: 1,
          handle: "backfill_farmer",
          dailyWins: 99,
          totalSolves: 99,
          curvesBroken: ["ecdlp-36"],
          fastestSolveMs: 99999999,
          firstSeenUtcDate: "2023-08-24",
        },
        {
          rank: 2,
          handle: "lockbox",
          dailyWins: 9,
          totalSolves: 37,
          curvesBroken: ["ecdlp-36", "ecdlp-52", "mnt4-126"],
          fastestSolveMs: 636,
          firstSeenUtcDate: DRAND_QUICKNET.announcementDate,
        },
      ],
      contestDailyLeaders: [
        { handle: "lockbox", dailyWins: 9, curvesWon: 6, fastestSolveMs: 636 },
      ],
    };

    const items = selectHallOfFameHighlights(sample);
    expect(items).toHaveLength(4);
    expect(items[0]).toMatchObject({ kind: "breakthrough", kicker: "Prime frontier", curveId: "secp112r1", to: "/proof/2556" });
    expect(items[1]).toMatchObject({ kind: "breakthrough", kicker: "Pairing frontier", curveId: "mnt4-126", to: "/proof/2992" });
    expect(items[1].footnote).toContain("first Raullen");
    expect(items[2]).toMatchObject({ kind: "player", kicker: "Most #1 records", handle: "Hatted_Magi" });
    expect(items[3]).toMatchObject({ kind: "player", kicker: "Most daily wins", handle: "lockbox" });
    expect(items.some((h) => h.kind === "player" && h.handle === "backfill_farmer")).toBe(false);
  });
});

describe("History page & scaling chart hook stability", () => {
  it("keeps all React hooks before the empty-data early return in HallOfFameScalingChart", () => {
    const src = fs.readFileSync(
      path.resolve(process.cwd(), "web/src/components/HallOfFameScalingChart.tsx"),
      "utf8"
    );
    const guardIdx = src.indexOf("if (plotted.length === 0) return null;");
    expect(guardIdx).toBeGreaterThan(0);
    const afterGuard = src.slice(guardIdx);
    expect(afterGuard).not.toMatch(/\b(useState|useEffect|useMemo|useCallback|useRef|useLayoutEffect)\s*\(/);
  });

  it("renders DrandHistoryPage and HallOfFameScalingChart cleanly both before and after records load", () => {
    const historyHtml = renderToStaticMarkup(
      React.createElement(
        MemoryRouter,
        { initialEntries: ["/history"] },
        React.createElement(DrandHistoryPage)
      )
    );
    expect(historyHtml).toContain("drand History");
    expect(historyHtml).toContain("Jump to scaling chart");

    const emptyChartHtml = renderToStaticMarkup(
      React.createElement(HallOfFameScalingChart, {
        track: "prime",
        utcDate: "2026-12-10",
        recordsById: new Map<CurveId, HallOfFameCurveRecord>(),
      })
    );
    expect(emptyChartHtml).toBe("");

    const sampleRecords = new Map<CurveId, HallOfFameCurveRecord>([
      [
        "ecdlp-96",
        {
          curveId: "ecdlp-96",
          displayName: "ECDLP-96",
          alias: "96b",
          track: "prime",
          tier: "stepping",
          bits: 96,
          effectiveSecurityBits: 48,
          totalSolves: 1,
          fastestRecord: {
            rank: 1,
            id: 2100,
            curveId: "ecdlp-96",
            round: 34685812,
            utcDate: "2026-12-10",
            handle: "Hatted_Magi",
            signatureHex: "00".repeat(24),
            publicKeyHex: "02" + "00".repeat(12),
            verifiedAtMs: 1796860832084,
            solveMs: 32084,
            computeMs: null,
            clientMeta: null,
            beaconRandomnessHex: null,
          },
          firstEverBreak: null,
        },
      ],
      [
        "mnt4-126",
        {
          curveId: "mnt4-126",
          displayName: "MNT4-126",
          alias: "MNT4",
          track: "pairing",
          tier: "stepping",
          bits: 126,
          effectiveSecurityBits: 52,
          totalSolves: 1,
          fastestRecord: {
            rank: 1,
            id: 2992,
            curveId: "mnt4-126",
            round: 34685812,
            utcDate: "2026-12-10",
            handle: "forwardsecrecy",
            signatureHex: "00".repeat(32),
            publicKeyHex: "02" + "00".repeat(16),
            verifiedAtMs: 1796860891361,
            solveMs: 91361,
            computeMs: null,
            clientMeta: null,
            beaconRandomnessHex: null,
          },
          firstEverBreak: null,
        },
      ],
    ]);

    for (const track of ["prime", "pairing"] as const) {
      const chartHtml = renderToStaticMarkup(
        React.createElement(HallOfFameScalingChart, {
          track,
          utcDate: "2026-12-10",
          recordsById: sampleRecords,
        })
      );
      expect(chartHtml).toContain("Observed breaks vs. generic scaling");
      expect(chartHtml).toContain("<svg");
    }
  });
});

describe("Algorithms unbroken frontier & open-problem matrix", () => {
  it("renders all 11 unbroken frontier targets, calibrated Model B figures, and obstruction constants with strict public hygiene", () => {
    expect(UNBROKEN_FRONTIER_MATRIX).toHaveLength(11);

    const html = renderToStaticMarkup(
      React.createElement(
        MemoryRouter,
        { initialEntries: ["/algorithms"] },
        React.createElement(AlgorithmsPage)
      )
    );

    expect(html).toContain('id="frontier"');
    expect(html).toContain('href="#frontier"');
    expect(html).toContain("Unbroken frontier: accelerator &amp; open-problem matrix");
    expect(html).toContain("Open-problem obstruction note:");

    // Every unbroken frontier curve links cleanly to its dossier route
    for (const entry of UNBROKEN_FRONTIER_MATRIX) {
      expect(html).toContain(`href="/curve/${entry.curveId}"`);
      expect(html).toContain(entry.bestBits);
    }

    // Verified concrete Model B costs and obstruction balancer constants
    for (const figure of [
      "49.75b",
      "50.69b",
      "54.16b",
      "55.75b",
      "57.66b",
      "60.73b",
      "61.33b",
      "62.53b",
      "64.92b",
      "65.03b",
      "68.12b",
      "1.7472",
      "1.9230",
      "2.2013",
    ]) {
      expect(html).toContain(figure);
    }

    // Strict double-blind & monograph typography hygiene
    for (const pattern of [
      /ecdlp\.dev/i,
      /\btches\b/i,
      /\basiacrypt\b/i,
      /\bcrypto\s+202\d\b/i,
      /mac-studio/i,
      /elliptic-curve/i,
      /ietf cfrg/i,
    ]) {
      expect(html).not.toMatch(pattern);
    }
    expect(html).not.toContain("—");

    // Zero raw Unicode superscripts/subscripts, em-dashes, or AI tells in frontier & subexponential source
    for (const relPath of [
      "web/src/components/UnbrokenFrontierSection.tsx",
      "web/src/components/SubexponentialPage.tsx",
      "web/src/components/SubexpStagePlate.tsx",
      "web/src/components/SubexpMasterSequence.tsx",
      "web/src/lib/subexpStageRenderer.ts",
      "web/src/lib/subexpTrace.ts",
    ]) {
      const src = fs.readFileSync(path.resolve(process.cwd(), relPath), "utf8");
      expect(src).not.toMatch(/[\u2070-\u209F\u00B2\u00B3\u00B9\u02E0-\u02E4\u1D2C-\u1D6A]/);
      expect(src).not.toContain("—");
    }

    // /algorithms stays compact and links cleanly to the dedicated /subexponential walkthrough
    expect(html).toContain('id="subexponential"');
    expect(html).toContain('href="/subexponential"');
    expect(html).toContain("Tate-degeneration counting (Zhang, Dec 2026)");

    // Dedicated /subexponential full-sequence runner + 4-plate Play walkthrough + strictly public scaling context
    const subexpHtml = renderToStaticMarkup(
      React.createElement(
        MemoryRouter,
        { initialEntries: ["/subexponential"] },
        React.createElement(SubexponentialPage)
      )
    );
    expect(subexpHtml).not.toContain("—");
    expect(subexpHtml.toLowerCase()).not.toContain("worked");
    expect(subexpHtml).not.toContain("936");
    expect(subexpHtml).not.toContain("6,361");
    expect(subexpHtml).not.toContain("14.4k");
    expect(subexpHtml).not.toContain("647k");
    expect(subexpHtml).not.toContain("Small-k pairing NFS");
    expect(subexpHtml).toContain("How the Dec 2026 subexponential elliptic curve attack works");
    expect(subexpHtml).toContain("Four-part conceptual walkthrough");
    expect(subexpHtml).toContain("Play all 4 parts");
    expect(subexpHtml).toContain("Play 20 Questions instead of walking randomly");
    expect(subexpHtml).toContain("Pinch the smooth curve until adding turns into multiplying");
    expect(subexpHtml).toContain("Turn products into spinning arrows that cancel noise");
    expect(subexpHtml).toContain("Shrink the bell curve down one line instead of a branching tree");
    expect(subexpHtml).toContain("Does this threaten deployed 256-bit curves?");
    expect(subexpHtml).toContain("Illustrative +20√b sweep");
    expect(subexpHtml).toContain("bare floor ~418b");
    expect(subexpHtml).toContain("bare ~180b");
    expect(subexpHtml).toContain("Small-CM √6 + 20√b");
    expect(subexpHtml).toContain("Bare floors (k = 0)");
  });
});

describe("Wall-clock <1s / 0.1s tenths vs exact local compute formatting", () => {
  it("formats all sub-second wall-clock solves as <1s and >=1s in tenths while preserving exact local compute", () => {
    for (const ms of [0, 1, 206, 412, 748, 848, 999, 999.6]) {
      expect(formatDurationMs(ms)).toBe("<1s");
      expect(formatCompactDurationMs(ms)).toBe("<1s");
    }

    expect(formatDurationMs(1_000)).toBe("1.0s");
    expect(formatDurationMs(1_242)).toBe("1.2s");
    expect(formatDurationMs(9_960)).toBe("10.0s");
    expect(formatDurationMs(32_084)).toBe("32.1s");
    expect(formatDurationMs(59_949)).toBe("59.9s");
    expect(formatDurationMs(59_960)).toBe("1m 00.0s");
    expect(formatDurationMs(91_361)).toBe("1m 31.4s");
    expect(formatDurationMs(3_599_960)).toBe("1h 00m 00s");
    expect(formatDurationMs(6_176_126)).toBe("1h 42m 56s");

    expect(formatCompactDurationMs(1_000)).toBe("1.0s");
    expect(formatCompactDurationMs(1_242)).toBe("1.2s");
    expect(formatCompactDurationMs(9_960)).toBe("10.0s");
    expect(formatCompactDurationMs(32_084)).toBe("32.1s");
    expect(formatCompactDurationMs(59_949)).toBe("59.9s");
    expect(formatCompactDurationMs(59_960)).toBe("1m");
    expect(formatCompactDurationMs(91_361)).toBe("1m 31s");
    expect(formatCompactDurationMs(4_915_000)).toBe("1h 22m");
    expect(formatCompactDurationMs(187_200_000)).toBe("2d 4h");

    expect(formatExactDurationMs(278)).toBe("278ms");
    expect(formatExactDurationMs(999.6)).toBe("1.000s");
    expect(formatExactDurationMs(4_200)).toBe("4.200s");
    expect(formatExactDurationMs(91_361)).toBe("1m 31.361s");
  });

  it("enforces SS-512 SHA-512 in /llms-full.txt, shared /feed.xml <1s timing formatter, and tlog_quarantine_openings stripping", () => {
    const llmsFull = buildLlmsFullTxt("https://ecdlp.live", "2026-12-10", true);
    const llmsTxt = buildLlmsTxt("https://ecdlp.live", "2026-12-10", true);
    const mdSpec = buildPlainTextProtocolSpec("2026-12-10", true);
    expect(llmsFull).toContain("SHA-512 on `P-521`, `BLS24-509` and `SS-512`");
    expect(llmsFull).toContain("/api/tlog/status");
    expect(llmsFull).toContain("/log");
    expect(llmsFull.toLowerCase()).toContain("beta");
    expect(llmsFull).not.toMatch(/\bNDA\b/i);
    expect(llmsFull).not.toMatch(/bilateral/i);

    // Transparency log is a generic beta system: zero Roughtime/RFC 10049 framing in public specs/docs/UI
    for (const text of [llmsTxt, llmsFull, mdSpec]) {
      expect(text).not.toMatch(/roughtime|10049/i);
    }
    for (const rel of [
      "web/src/components/HowItWorksPage.tsx",
      "web/src/components/TransparencyLogPage.tsx",
      "web/src/components/ProofDetailPage.tsx",
      "web/src/components/OfflineBundleVerifier.tsx",
    ]) {
      const src = fs.readFileSync(path.resolve(process.cwd(), rel), "utf8");
      expect(src, `${rel} must not use Roughtime framing`).not.toMatch(/\broughtime\b|rfc 10049/i);
    }

    const workerSrc = fs.readFileSync(
      path.resolve(process.cwd(), "worker/src/index.ts"),
      "utf8"
    );
    expect(workerSrc).not.toContain("formatFeedDurationMs");

    const cloneScript = fs.readFileSync(
      path.resolve(process.cwd(), "scripts/clone-prod-to-staging.mjs"),
      "utf8"
    );
    expect(cloneScript).toContain("tlog_quarantine_openings");
  });
});
