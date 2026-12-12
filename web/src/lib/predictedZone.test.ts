import { describe, expect, it } from "vitest";
import { ALL_CURVES, type CurveId } from "@worker/curves";
import type { CurveOverviewItem } from "@/lib/api";
import {
  evaluatePredictedZone,
  selectHomeHighlights,
} from "@/lib/predictedZone";

const CURVES_BY_ID = new Map(ALL_CURVES.map((c) => [c.id, c]));

function makeCurveItem(
  curveId: CurveId,
  record: {
    id: number;
    handle: string;
    solveMs: number;
    computeMs?: number | null;
    utcDate?: string;
    verifiedAtMs?: number;
  } | null
): CurveOverviewItem {
  const meta = CURVES_BY_ID.get(curveId);
  if (!meta) throw new Error(`Unknown curve ${curveId}`);
  return {
    ...meta,
    dailySolveCount: record ? 1 : 0,
    dailyFastestMs: record ? record.solveMs : null,
    dailyFirstBlood: null,
    allTimeRecord: record
      ? {
          id: record.id,
          utcDate: record.utcDate ?? "2026-12-09",
          round: 34657012,
          handle: record.handle,
          solveMs: record.solveMs,
          computeMs: record.computeMs ?? null,
          verifiedAtMs: record.verifiedAtMs ?? 1796800000000,
        }
      : null,
    totalCurveSolves: record ? 1 : 0,
  };
}

describe("predictedZone evaluation & homepage highlight ranking", () => {
  it("classifies current on-model production Prime and Pairing records as inside the predicted zone", () => {
    // Live production Prime records (Dec 9, 2026)
    expect(evaluatePredictedZone(18, 848, "prime").outsidePredictedZone).toBe(false); // ECDLP-36
    expect(evaluatePredictedZone(26, 748, "prime").outsidePredictedZone).toBe(false); // ECDLP-52
    expect(evaluatePredictedZone(32, 655, "prime").outsidePredictedZone).toBe(false); // ECDLP-64
    expect(evaluatePredictedZone(40, 609, "prime").outsidePredictedZone).toBe(false); // ECDLP-80
    expect(evaluatePredictedZone(48, 32_084, "prime").outsidePredictedZone).toBe(false); // ECDLP-96
    expect(evaluatePredictedZone(54, 44_012_637, "prime").outsidePredictedZone).toBe(false); // ECCp-109
    expect(evaluatePredictedZone(56, 104_581_055, "prime").outsidePredictedZone).toBe(false); // secp112r1

    // Live production Pairing records (Dec 9, 2026)
    expect(evaluatePredictedZone(18, 636, "pairing").outsidePredictedZone).toBe(false); // SS-36
    expect(evaluatePredictedZone(26, 757, "pairing").outsidePredictedZone).toBe(false); // SS-52
    expect(evaluatePredictedZone(34, 815, "pairing").outsidePredictedZone).toBe(false); // SS-128
    expect(evaluatePredictedZone(42, 1_327, "pairing").outsidePredictedZone).toBe(false); // SS-192
    expect(evaluatePredictedZone(47, 8_141_717, "pairing").outsidePredictedZone).toBe(false); // BN-96
    expect(evaluatePredictedZone(49, 4_368, "pairing").outsidePredictedZone).toBe(false); // SS-256 (floor ~2.87s)
    expect(evaluatePredictedZone(52, 6_176_126, "pairing").outsidePredictedZone).toBe(false); // MNT4-126 (floor ~25.9s)
  });

  it("distinguishes precomputation-frontier solves from sub-generic breaks across both tracks", () => {
    // Faster than cold-start cone floor, but within the ~2/3-bit precomputation frontier -> "precomp"
    const eccp109Pre = evaluatePredictedZone(54, 15_000, "prime"); // cold floor ~60s, precomp floor ~22ms
    expect(eccp109Pre.regime).toBe("precomp");
    expect(eccp109Pre.outsidePredictedZone).toBe(true);
    expect(eccp109Pre.inPrecompFrontier).toBe(true);
    expect(eccp109Pre.belowPrecompFrontier).toBe(false);
    expect(eccp109Pre.decadesBelowFloor).toBeGreaterThan(0.5);
    expect(eccp109Pre.decadesBelowPrecomp).toBe(0);

    const ss256Pre = evaluatePredictedZone(49, 1_800, "pairing"); // cold floor ~2.9s, precomp floor ~2ms
    expect(ss256Pre.regime).toBe("precomp");
    expect(ss256Pre.outsidePredictedZone).toBe(true);
    expect(ss256Pre.inPrecompFrontier).toBe(true);
    expect(ss256Pre.belowPrecompFrontier).toBe(false);
    expect(ss256Pre.decadesBelowFloor).toBeGreaterThan(0.15);

    const ss512Pre = evaluatePredictedZone(70, 300_000, "pairing"); // 5m vs cold floor ~164d, precomp floor ~36s
    expect(ss512Pre.regime).toBe("precomp");
    expect(ss512Pre.inPrecompFrontier).toBe(true);
    expect(ss512Pre.belowPrecompFrontier).toBe(false);

    // Strictly faster than the ~2/3-bit precomputation frontier -> "subgeneric"
    const ss512Sub = evaluatePredictedZone(70, 5_000, "pairing"); // 5s < ~36s precomp floor
    expect(ss512Sub.regime).toBe("subgeneric");
    expect(ss512Sub.outsidePredictedZone).toBe(true);
    expect(ss512Sub.inPrecompFrontier).toBe(false);
    expect(ss512Sub.belowPrecompFrontier).toBe(true);
    expect(ss512Sub.decadesBelowPrecomp).toBeGreaterThan(0.5);

    // Production canaries broken within 1 yr are always "subgeneric"
    const bn254Sub = evaluatePredictedZone(100, 31_557_600_000, "pairing"); // 1 yr < ~1.16 yr precomp floor
    expect(bn254Sub.regime).toBe("subgeneric");
    expect(bn254Sub.belowPrecompFrontier).toBe(true);

    const p256Sub = evaluatePredictedZone(128, 31_557_600_000, "prime"); // 1 yr << ~10^5.7 yr precomp floor
    expect(p256Sub.regime).toBe("subgeneric");
    expect(p256Sub.belowPrecompFrontier).toBe(true);

    // Warm-ups below minPredictedZoneBits never trigger even at 1ms
    expect(evaluatePredictedZone(18, 1, "prime").regime).toBe("cold");
    expect(evaluatePredictedZone(32, 1, "prime").regime).toBe("cold");
    expect(evaluatePredictedZone(26, 1, "pairing").regime).toBe("cold");
  });

  it("prioritizes sub-generic breaks ahead of precomputation-frontier solves in mostImpressive", () => {
    const curves = [
      makeCurveItem("eccp-131", { id: 20, handle: "precomp_solver", solveMs: 60_000 }), // 1m -> precomp (floor ~3.5s)
      makeCurveItem("p160", { id: 21, handle: "subgeneric_solver", solveMs: 60_000 }), // 1m -> subgeneric (precomp floor ~1h)
      makeCurveItem("p192", { id: 22, handle: "frontier_solver", solveMs: 31_557_600_000 * 1e8 }), // cold-start hardest
    ];
    const res = selectHomeHighlights(curves, "prime");
    expect(res.primary?.curve.id).toBe("p192");
    expect(res.mostImpressive?.curve.id).toBe("p160");
    expect(res.mostImpressive?.zone.regime).toBe("subgeneric");
  });

  it("returns only the hardest curve when no break falls outside the predicted zone", () => {
    const curves = [
      makeCurveItem("ecdlp-96", { id: 10, handle: "Hatted_Magi", solveMs: 32_084 }),
      makeCurveItem("eccp-109", { id: 11, handle: "Hatted_Magi", solveMs: 44_012_637 }),
      makeCurveItem("secp112r1", { id: 12, handle: "MAXSIM", solveMs: 104_581_055 }),
    ];

    const res = selectHomeHighlights(curves, "prime");
    expect(res.primary?.curve.id).toBe("secp112r1");
    expect(res.primary?.zone.outsidePredictedZone).toBe(false);
    expect(res.mostImpressive).toBeNull();
  });

  it("highlights BOTH the hardest curve and the most impressive outlier when they differ (Prime)", () => {
    const curves = [
      makeCurveItem("ecdlp-96", { id: 10, handle: "speedy", solveMs: 300 }), // outside (~0.73s floor)
      makeCurveItem("eccp-109", { id: 11, handle: "breakthrough", solveMs: 5_000 }), // deeper outside (~60s floor)
      makeCurveItem("secp112r1", { id: 12, handle: "MAXSIM", solveMs: 104_581_055 }), // hardest, on-model
    ];

    const res = selectHomeHighlights(curves, "prime");
    expect(res.primary?.curve.id).toBe("secp112r1");
    expect(res.primary?.zone.outsidePredictedZone).toBe(false);
    expect(res.mostImpressive?.curve.id).toBe("eccp-109");
    expect(res.mostImpressive?.zone.outsidePredictedZone).toBe(true);
    expect(res.mostImpressive?.record.id).toBe(11);
  });

  it("highlights BOTH Best pairing break and Most impressive when an auxiliary pairing break drops below the cone", () => {
    const curves = [
      makeCurveItem("ss-256", { id: 201, handle: "Hatted_Magi", solveMs: 1_500 }), // outside (~2.87s floor)
      makeCurveItem("mnt4-126", { id: 202, handle: "Raullen", solveMs: 6_176_126 }), // hardest pairing, on-model
    ];

    const res = selectHomeHighlights(curves, "pairing");
    expect(res.primary?.curve.id).toBe("mnt4-126");
    expect(res.mostImpressive?.curve.id).toBe("ss-256");
    expect(res.mostImpressive?.zone.outsidePredictedZone).toBe(true);
  });

  it("deduplicates into a single row when the hardest curve IS also the most impressive break outside the predicted zone", () => {
    const curves = [
      makeCurveItem("eccp-109", { id: 11, handle: "Hatted_Magi", solveMs: 44_012_637 }),
      makeCurveItem("eccp-131", { id: 13, handle: "oracle", solveMs: 300_000 }), // 5m vs ~2.2d floor
    ];

    const res = selectHomeHighlights(curves, "prime");
    expect(res.primary?.curve.id).toBe("eccp-131");
    expect(res.primary?.zone.outsidePredictedZone).toBe(true);
    expect(res.mostImpressive).toBeNull();
  });

  it("uses server-verified solveMs and ignores spoofed self-reported computeMs", () => {
    const curves = [
      makeCurveItem("eccp-109", {
        id: 11,
        handle: "spoofer",
        solveMs: 44_012_637,
        computeMs: 1, // self-reported 1ms must NOT trigger outside-predicted-zone highlight
      }),
      makeCurveItem("secp112r1", { id: 12, handle: "MAXSIM", solveMs: 104_581_055 }),
    ];

    const res = selectHomeHighlights(curves, "prime");
    expect(res.primary?.curve.id).toBe("secp112r1");
    expect(res.mostImpressive).toBeNull();
  });

  it("prioritizes production canary breaches globally without duplicating the row", () => {
    const curves = [
      makeCurveItem("secp112r1", { id: 12, handle: "MAXSIM", solveMs: 104_581_055 }),
      makeCurveItem("secp256k1", { id: 999, handle: "quantum", solveMs: 60_000 }),
    ];

    const primeRes = selectHomeHighlights(curves, "prime");
    expect(primeRes.primary?.curve.id).toBe("secp256k1");
    expect(primeRes.mostImpressive).toBeNull();

    const pairingRes = selectHomeHighlights(curves, "pairing");
    expect(pairingRes.primary?.curve.id).toBe("secp256k1");
    expect(pairingRes.mostImpressive).toBeNull();
  });
});
