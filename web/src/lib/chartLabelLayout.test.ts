import { describe, expect, it } from "vitest";
import {
  buildDangerZonePlateSvg,
  DANGER_ZONE_PRESETS,
  FALLBACK_LIVE_RECORDS,
} from "./dangerZonePlate";
import {
  placeChartLabels,
  rectsOverlap,
  selectNonOverlappingTicks,
  type LabelInput,
  type PlacedLabel,
  type Rect,
} from "./chartLabelLayout";

const DESKTOP_BOUNDS: Rect = { left: 67, right: 932, top: 6, bottom: 244 };
const MOBILE_BOUNDS: Rect = { left: 44, right: 333, top: 6, bottom: 199 };

function assertNoOverlaps(
  placed: PlacedLabel[],
  bounds: Rect,
  minGapX = 0,
  minGapY = 0
) {
  for (let i = 0; i < placed.length; i++) {
    const a = placed[i];
    expect(a.box.left, `${a.id} left >= bounds.left`).toBeGreaterThanOrEqual(
      bounds.left - 0.01
    );
    expect(a.box.right, `${a.id} right <= bounds.right`).toBeLessThanOrEqual(
      bounds.right + 0.01
    );
    expect(a.box.top, `${a.id} top >= bounds.top`).toBeGreaterThanOrEqual(
      bounds.top - 0.01
    );
    expect(a.box.bottom, `${a.id} bottom <= bounds.bottom`).toBeLessThanOrEqual(
      bounds.bottom + 0.01
    );

    for (let j = i + 1; j < placed.length; j++) {
      const b = placed[j];
      expect(
        rectsOverlap(a.box, b.box, minGapX, minGapY),
        `Labels ${a.id} (${a.text}) and ${b.id} (${b.text}) must not overlap`
      ).toBe(false);
    }
  }
}

function makeProjectors(
  w: number,
  h: number,
  padL: number,
  padR: number,
  padT: number,
  padB: number,
  xMin: number,
  xMax: number,
  yLogMin: number,
  yLogMax: number
) {
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;
  const xOf = (bits: number) => padL + ((bits - xMin) / (xMax - xMin)) * plotW;
  const yOfSec = (sec: number) =>
    padT +
    ((yLogMax - Math.log10(Math.max(sec, 1e-4))) / (yLogMax - yLogMin)) * plotH;
  return { xOf, yOfSec };
}

describe("placeChartLabels", () => {
  it("keeps live production Prime curve labels (including ECCp-109 & secp112r1) strictly non-overlapping on desktop and mobile", () => {
    const prodPrime = [
      { id: "ecdlp-36", text: "36b", bits: 18, sec: 0.854 },
      { id: "ecdlp-52", text: "52b", bits: 26, sec: 0.755 },
      { id: "ecdlp-64", text: "64b", bits: 32, sec: 1.074 },
      { id: "ecdlp-80", text: "80b", bits: 40, sec: 1.46 },
      { id: "ecdlp-96", text: "96b", bits: 48, sec: 32.084 },
      { id: "eccp-109", text: "ECCp-109", bits: 54, sec: 44012.637 },
      { id: "secp112r1", text: "secp112r1", bits: 56, sec: 104581.055 },
    ];

    // Desktop
    const dProj = makeProjectors(960, 286, 64, 24, 22, 38, 15, 104, -0.55, 18.2);
    const dInputs: LabelInput[] = [
      ...prodPrime.map((p) => ({
        id: p.id,
        text: p.text,
        cx: dProj.xOf(p.bits),
        cy: dProj.yOfSec(p.sec),
        dotRadius: 4.8,
        fontSize: 10,
        priority: 2,
        preferSide: "above" as const,
      })),
      ...[
        { id: "curve125", text: "Curve125", bits: 61 },
        { id: "eccp-131", text: "ECCp-131", bits: 65 },
        { id: "secp144k1", text: "secp144k1", bits: 71 },
        { id: "p160", text: "P-160", bits: 80 },
        { id: "p192", text: "P-192", bits: 96 },
      ].map((m, idx) => {
        const cy = dProj.yOfSec(Math.pow(2, m.bits) / 1e12 + 0.8);
        return {
          id: m.id,
          text: m.text,
          cx: dProj.xOf(m.bits),
          cy,
          dotRadius: 3.6,
          fontSize: 9.5,
          priority: 1,
          preferSide: (cy < 50 || idx % 2 === 0 ? "below" : "above") as "above" | "below",
        };
      }),
    ];
    const dPlaced = placeChartLabels(dInputs, {
      bounds: DESKTOP_BOUNDS,
      gapX: 6,
      gapY: 4,
      compact: false,
    });
    assertNoOverlaps(dPlaced, DESKTOP_BOUNDS, 5.5, 3.5);

    // Mobile
    const mProj = makeProjectors(350, 236, 42, 14, 18, 34, 15, 104, -0.55, 18.2);
    const mInputs: LabelInput[] = [
      ...prodPrime.map((p) => ({
        id: p.id,
        text: p.text,
        cx: mProj.xOf(p.bits),
        cy: mProj.yOfSec(p.sec),
        dotRadius: 4.2,
        fontSize: 9,
        priority: 2,
        preferSide: "above" as const,
      })),
      ...[
        { id: "curve125", text: "Curve125", bits: 61 },
        { id: "eccp-131", text: "ECCp-131", bits: 65 },
        { id: "secp144k1", text: "secp144k1", bits: 71 },
        { id: "p160", text: "P-160", bits: 80 },
        { id: "p192", text: "P-192", bits: 96 },
      ].map((m, idx) => {
        const cy = mProj.yOfSec(Math.pow(2, m.bits) / 1e12 + 0.8);
        return {
          id: m.id,
          text: m.text,
          cx: mProj.xOf(m.bits),
          cy,
          dotRadius: 3.1,
          fontSize: 8.5,
          priority: 1,
          preferSide: (cy < 42 || idx % 2 === 0 ? "below" : "above") as "above" | "below",
        };
      }),
    ];
    const mPlaced = placeChartLabels(mInputs, {
      bounds: MOBILE_BOUNDS,
      gapX: 4,
      gapY: 3,
      compact: true,
    });
    assertNoOverlaps(mPlaced, MOBILE_BOUNDS, 3.5, 2.5);
  });

  it("keeps live production Pairing labels plus all Dec 9 intermediate unbroken curves strictly non-overlapping on desktop and mobile", () => {
    const prodPairing = [
      { id: "ss-36", text: "SS-36", bits: 18, sec: 0.636 },
      { id: "ss-52", text: "SS-52", bits: 26, sec: 0.895 },
      { id: "ss-128", text: "SS-128", bits: 34, sec: 2.13 },
      { id: "ss-192", text: "SS-192", bits: 42, sec: 15.144 },
      { id: "ss-256", text: "SS-256", bits: 49, sec: 428.872 },
    ];
    const unbrokenPairing = [
      { id: "bn-96", text: "BN-96", bits: 47 },
      { id: "mnt4-126", text: "MNT4-126", bits: 52 },
      { id: "ss-320", text: "SS-320", bits: 55 },
      { id: "cp3-240", text: "CP3-240", bits: 57 },
      { id: "mnt6-159", text: "MNT6-159", bits: 58 },
      { id: "ss-384", text: "SS-384", bits: 60 },
      { id: "bn-128", text: "BN-128", bits: 64 },
      { id: "bn254", text: "BN254", bits: 100 },
    ];

    const dProj = makeProjectors(960, 286, 64, 24, 22, 38, 15, 106, -0.55, 19.2);
    const dPlaced = placeChartLabels(
      [
        ...prodPairing.map((p) => ({
          id: p.id,
          text: p.text,
          cx: dProj.xOf(p.bits),
          cy: dProj.yOfSec(p.sec),
          dotRadius: 4.8,
          fontSize: 10,
          priority: 2,
          preferSide: "above" as const,
        })),
        ...unbrokenPairing.map((m, idx) => {
          const cy = dProj.yOfSec(Math.pow(2, m.bits) / 1e12 + 0.8);
          return {
            id: m.id,
            text: m.text,
            cx: dProj.xOf(m.bits),
            cy,
            dotRadius: 3.6,
            fontSize: 9.5,
            priority: 1,
            preferSide: (cy < 50 || idx % 2 === 0 ? "below" : "above") as "above" | "below",
          };
        }),
      ],
      { bounds: DESKTOP_BOUNDS, gapX: 6, gapY: 4, compact: false }
    );
    assertNoOverlaps(dPlaced, DESKTOP_BOUNDS, 5.5, 3.5);

    const mProj = makeProjectors(350, 236, 42, 14, 18, 34, 15, 106, -0.55, 19.2);
    const mPlaced = placeChartLabels(
      [
        ...prodPairing.map((p) => ({
          id: p.id,
          text: p.text,
          cx: mProj.xOf(p.bits),
          cy: mProj.yOfSec(p.sec),
          dotRadius: 4.2,
          fontSize: 9,
          priority: 2,
          preferSide: "above" as const,
        })),
        ...unbrokenPairing.map((m, idx) => {
          const cy = mProj.yOfSec(Math.pow(2, m.bits) / 1e12 + 0.8);
          return {
            id: m.id,
            text: m.text,
            cx: mProj.xOf(m.bits),
            cy,
            dotRadius: 3.1,
            fontSize: 8.5,
            priority: 1,
            preferSide: (cy < 42 || idx % 2 === 0 ? "below" : "above") as "above" | "below",
          };
        }),
      ],
      { bounds: MOBILE_BOUNDS, gapX: 4, gapY: 3, compact: true }
    );
    assertNoOverlaps(mPlaced, MOBILE_BOUNDS, 3.5, 2.5);
  });

  it("handles an ultra-dense future Pairing cluster (49, 52, 55, 57, 58, 60, 64 bits all solved) with zero overlap on desktop and mobile", () => {
    const densePairing = [
      { id: "ss-36", text: "SS-36", bits: 18 },
      { id: "ss-52", text: "SS-52", bits: 26 },
      { id: "ss-128", text: "SS-128", bits: 34 },
      { id: "ss-192", text: "SS-192", bits: 42 },
      { id: "bn-96", text: "BN-96", bits: 47 },
      { id: "ss-256", text: "SS-256", bits: 49 },
      { id: "mnt4-126", text: "MNT4-126", bits: 52 },
      { id: "ss-320", text: "SS-320", bits: 55 },
      { id: "cp3-240", text: "CP3-240", bits: 57 },
      { id: "mnt6-159", text: "MNT6-159", bits: 58 },
      { id: "ss-384", text: "SS-384", bits: 60 },
      { id: "bn-128", text: "BN-128", bits: 64 },
    ];

    const dProj = makeProjectors(960, 290, 74, 128, 22, 40, 15, 106, -0.55, 19.2);
    const dPlaced = placeChartLabels(
      densePairing.map((p) => ({
        id: p.id,
        text: p.text,
        cx: dProj.xOf(p.bits),
        cy: dProj.yOfSec(Math.pow(2, p.bits) / 1e12 + 0.8),
        dotRadius: 4.8,
        fontSize: 10,
        priority: 2,
        preferSide: "above" as const,
      })),
      { bounds: DESKTOP_BOUNDS, gapX: 6, gapY: 4, compact: false }
    );
    assertNoOverlaps(dPlaced, DESKTOP_BOUNDS, 5.5, 3.5);

    const mProj = makeProjectors(350, 236, 44, 14, 18, 34, 15, 106, -0.55, 19.2);
    const mPlaced = placeChartLabels(
      densePairing.map((p) => ({
        id: p.id,
        text: p.text,
        cx: mProj.xOf(p.bits),
        cy: mProj.yOfSec(Math.pow(2, p.bits) / 1e12 + 0.8),
        dotRadius: 4.2,
        fontSize: 9,
        priority: 2,
        preferSide: "above" as const,
      })),
      { bounds: MOBILE_BOUNDS, gapX: 4, gapY: 3, compact: true }
    );
    assertNoOverlaps(mPlaced, MOBILE_BOUNDS, 3.5, 2.5);
  });

  it("handles an ultra-dense future Prime ladder (36b through P-160 all solved) with zero overlap", () => {
    const densePrime = [
      { id: "ecdlp-36", text: "36b", bits: 18 },
      { id: "ecdlp-52", text: "52b", bits: 26 },
      { id: "ecdlp-64", text: "64b", bits: 32 },
      { id: "ecdlp-80", text: "80b", bits: 40 },
      { id: "ecdlp-96", text: "96b", bits: 48 },
      { id: "eccp-109", text: "ECCp-109", bits: 54 },
      { id: "secp112r1", text: "secp112r1", bits: 56 },
      { id: "curve125", text: "Curve125", bits: 61 },
      { id: "eccp-131", text: "ECCp-131", bits: 65 },
      { id: "secp144k1", text: "secp144k1", bits: 71 },
      { id: "p160", text: "P-160", bits: 80 },
    ];

    const dProj = makeProjectors(960, 290, 74, 128, 22, 40, 15, 102, -0.55, 18.2);
    const dPlaced = placeChartLabels(
      densePrime.map((p) => ({
        id: p.id,
        text: p.text,
        cx: dProj.xOf(p.bits),
        cy: dProj.yOfSec(Math.pow(2, p.bits) / 1e12 + 0.8),
        dotRadius: 4.8,
        fontSize: 10,
        priority: 2,
        preferSide: "above" as const,
      })),
      { bounds: DESKTOP_BOUNDS, gapX: 6, gapY: 4, compact: false }
    );
    assertNoOverlaps(dPlaced, DESKTOP_BOUNDS, 5.5, 3.5);
  });
});

describe("selectNonOverlappingTicks", () => {
  it("keeps 54 and 56 on desktop (17.4px apart) while preventing 57 and 58 (8.3px apart) from colliding", () => {
    // Prime desktop: 54 and 56 are 17.4px apart >= 16
    const primeTicks = selectNonOverlappingTicks(
      [
        { item: 48, x: 362, isSolved: true, isAnchor: true },
        { item: 54, x: 414, isSolved: true, isAnchor: true },
        { item: 56, x: 431.4, isSolved: true, isAnchor: true },
        { item: 61, x: 475, isSolved: false, isAnchor: false },
        { item: 65, x: 510, isSolved: false, isAnchor: false },
      ],
      16,
      44
    );
    expect(primeTicks).toContain(54);
    expect(primeTicks).toContain(56);

    // Pairing desktop: 55, 57, 58, 60 all solved -> 57 & 58 (8.3px apart) must not both appear
    const pairingCands = [55, 57, 58, 60, 64].map((b) => ({
      item: b,
      x: 74 + ((b - 15) / (106 - 15)) * 758,
      isSolved: true,
      isAnchor: true,
    }));
    const pairingTicks = selectNonOverlappingTicks(pairingCands, 16, 44);
    for (let i = 1; i < pairingTicks.length; i++) {
      const prevX = pairingCands.find((c) => c.item === pairingTicks[i - 1])!.x;
      const curX = pairingCands.find((c) => c.item === pairingTicks[i])!.x;
      expect(curX - prevX).toBeGreaterThanOrEqual(16);
    }
    // Highest solved frontier tick is preserved
    expect(pairingTicks).toContain(64);
  });
});

describe("buildDangerZonePlateSvg track cutoffs", () => {
  it("starts Pairing plates at SS-128 (>= 2^34) while keeping Prime plates at 80b (>= 2^40)", () => {
    const solvedMap = new Map<string, number[]>(Object.entries(FALLBACK_LIVE_RECORDS));
    const slidePreset = DANGER_ZONE_PRESETS.find((p) => p.id === "slide-16x9")!;
    const mobileCardPreset = DANGER_ZONE_PRESETS.find((p) => p.id === "mobile-card-4x5")!;

    const pairingSlide = buildDangerZonePlateSvg({
      track: "pairing",
      preset: slidePreset,
      themeId: "day",
      solvedMap,
    });
    expect(pairingSlide).toContain("SS-128");
    expect(pairingSlide).toContain("SS-192");
    expect(pairingSlide).toContain("BN-96");
    expect(pairingSlide).toContain("MNT4-298");
    expect(pairingSlide).toContain("BLS12-256");
    expect(pairingSlide).toContain("BLS12-381");
    expect(pairingSlide).not.toContain("SS-36");
    expect(pairingSlide).not.toContain("SS-52");

    const pairingMobile = buildDangerZonePlateSvg({
      track: "pairing",
      preset: mobileCardPreset,
      themeId: "night",
      solvedMap,
    });
    expect(pairingMobile).toContain("SS-128");
    expect(pairingMobile).toContain("SS-192");
    expect(pairingMobile).toContain("SS-256");
    expect(pairingMobile).toContain("BN-128");
    expect(pairingMobile).not.toContain("SS-36");
    expect(pairingMobile).not.toContain("SS-52");

    const primeSlide = buildDangerZonePlateSvg({
      track: "prime",
      preset: slidePreset,
      themeId: "day",
      solvedMap,
    });
    expect(primeSlide).toContain("80b");
    expect(primeSlide).toContain("P-521");
    expect(primeSlide).not.toContain(">36b<");
    expect(primeSlide).not.toContain(">52b<");
    expect(primeSlide).not.toContain(">64b<");
  });
});
