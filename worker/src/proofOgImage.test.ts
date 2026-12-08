import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  buildProofOgSvg,
  PROOF_OG_HEIGHT,
  PROOF_OG_WIDTH,
  renderProofOgPng,
  type ProofOgCardInput,
} from "./proofOgImage";
import {
  buildSolverOgSvg,
  computeSolverOgFingerprint,
  renderSolverOgPng,
  SOLVER_OG_HEIGHT,
  SOLVER_OG_WIDTH,
  type SolverOgCardInput,
} from "./solverOgImage";

const FONT_DIR = path.resolve(process.cwd(), "web/public/og-fonts");
const TEST_FONT_FILES = [
  "Archivo-400.ttf",
  "Archivo-600.ttf",
  "IBMPlexMono-500.ttf",
  "Newsreader-400-italic.ttf",
  "Newsreader-500.ttf",
];

function loadLocalTestFonts(): Uint8Array[] {
  return TEST_FONT_FILES.map(
    (name) => new Uint8Array(fs.readFileSync(path.join(FONT_DIR, name)))
  );
}

function readPngDimensions(png: Uint8Array): { width: number; height: number } {
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  for (let i = 0; i < sig.length; i++) {
    expect(png[i]).toBe(sig[i]);
  }
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  return {
    width: view.getUint32(16, false),
    height: view.getUint32(20, false),
  };
}

describe("Custom per-proof OG preview PNG renderer", () => {
  it("escapes untrusted characters in buildProofOgSvg and omits breach badge for non-production curves", () => {
    const svg = buildProofOgSvg({
      proofId: 42,
      curveId: "ecdlp-64",
      handle: "Hatted_Magi",
      utcDate: "2026-12-08",
      round: 34657012,
      solveMs: 9380,
      computeMs: null,
      publicKeyHex: "02abcdef0123456789",
      signatureHex: "11223344556677889900aabbccddeeff",
      publicOrigin: "https://ecdlp.live/?x=<script>",
    });
    expect(svg).toContain("Hatted_Magi");
    expect(svg).toContain("ECDLP-64");
    expect(svg).toContain("9.380s");
    expect(svg).not.toContain("<script>");
    expect(svg).not.toContain("PRODUCTION CANARY BREACHED");
  });

  it("renders valid 1200x630 PNGs across prime, pairing, and production-breach proofs via @resvg/resvg-wasm", async () => {
    const fonts = loadLocalTestFonts();
    const samples: Array<{ slug: string; input: ProofOgCardInput }> = [
      {
        slug: "og-proof-ss256",
        input: {
          proofId: 2481,
          curveId: "ss-256",
          handle: "Hatted_Magi",
          utcDate: "2026-12-07",
          round: 34628212,
          solveMs: 428872,
          computeMs: 412000,
          publicKeyHex:
            "027b4f91a2c8e1d945f038a16b22c4d8e910f3a4b5c6d7e8f901234539e4d01f",
          signatureHex:
            "8a1f3d720c4b9e2177d4a5f608b1c2d3e4f5061728394a5b6c7d8e9f6e91b2a4",
        },
      },
      {
        slug: "og-proof-ecdlp36",
        input: {
          proofId: 101,
          curveId: "ecdlp-36",
          handle: "kangar00",
          utcDate: "2026-12-08",
          round: 34657012,
          solveMs: 412,
          computeMs: null,
          publicKeyHex: "03a19c2e88b4",
          signatureHex: "194b8c2a017f4d3e992a",
        },
      },
      {
        slug: "og-proof-ed25519-breach",
        input: {
          proofId: 9999,
          curveId: "ed25519",
          handle: "Quantum_Breaker",
          utcDate: "2026-12-08",
          round: 34657012,
          solveMs: 5123456,
          computeMs: 4800120,
          publicKeyHex:
            "e27db6affa649059c017ab45409ffcd7bc2cb6cba67870efc671654bc4f46a12",
          signatureHex:
            "f4a21c88b90e3317d6502a4981c3e7f12248a9b0c1d2e3f4a5b6c7d8e9f01122aabbccddeeff00112233445566778899aabbccddeeff00112233445566778899",
        },
      },
      {
        slug: "og-proof-bls12-381-breach",
        input: {
          proofId: 10001,
          curveId: "bls12-381",
          handle: "alice",
          utcDate: "2026-12-08",
          round: 34657012,
          solveMs: 19240,
          computeMs: null,
          publicKeyHex:
            "97f1d3a73197d7942695638c4fa9ac0fc3688c4f9774b905a14e3a3f171bac586c55e83ff97a1aeffb3af00adb22c6bb",
          signatureHex:
            "3a4f5e6d7c8b9a0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef01",
        },
      },
    ];

    const outDir = process.env.PROOF_OG_SAMPLE_DIR;
    if (outDir) fs.mkdirSync(outDir, { recursive: true });

    for (const s of samples) {
      const png = await renderProofOgPng(s.input, fonts);
      expect(png.byteLength).toBeGreaterThan(20_000);
      const dims = readPngDimensions(png);
      expect(dims).toEqual({ width: PROOF_OG_WIDTH, height: PROOF_OG_HEIGHT });
      if (outDir) {
        fs.writeFileSync(path.join(outDir, `${s.slug}.png`), png);
      }
    }
  });
});

describe("Custom per-solver OG preview PNG renderer", () => {
  it("escapes untrusted characters and produces deterministic fingerprints", () => {
    const input: SolverOgCardInput = {
      handle: "grittygrease",
      totalSolves: 20,
      dailyWins: 4,
      curvesBrokenCount: 9,
      firstSeenUtcDate: "2026-12-06",
      lastSeenUtcDate: "2026-12-08",
      curveBests: [
        {
          curveId: "ss-192",
          solveCount: 2,
          fastestProofId: 2451,
          fastestSolveMs: 15144,
          fastestComputeMs: null,
          fastestUtcDate: "2026-12-08",
          lastUtcDate: "2026-12-08",
          holdsAllTimeRecord: true,
          isFirstEver: false,
        },
      ],
      publicOrigin: "https://ecdlp.live/?x=<script>",
    };
    const svg = buildSolverOgSvg(input);
    expect(svg).toContain("grittygrease");
    expect(svg).toContain("SS-192");
    expect(svg).toContain("Record");
    expect(svg).toContain("15.14s");
    expect(svg).not.toContain("<script>");
    expect(svg).not.toContain("PRODUCTION CANARY BREACHED");

    const fp1 = computeSolverOgFingerprint(input);
    const fp2 = computeSolverOgFingerprint({ ...input, totalSolves: 21 });
    expect(fp1).toMatch(/^[0-9a-f]{8}$/);
    expect(fp1).not.toBe(fp2);
  });

  it("renders valid 1200x630 PNGs for multi-curve and single-solve solver dossiers", async () => {
    const fonts = loadLocalTestFonts();
    const samples: Array<{ slug: string; input: SolverOgCardInput }> = [
      {
        slug: "og-solver-grittygrease",
        input: {
          handle: "grittygrease",
          totalSolves: 20,
          dailyWins: 4,
          curvesBrokenCount: 9,
          firstSeenUtcDate: "2026-12-06",
          lastSeenUtcDate: "2026-12-08",
          curveBests: [
            {
              curveId: "ss-192",
              solveCount: 2,
              fastestProofId: 2451,
              fastestSolveMs: 15144,
              fastestComputeMs: null,
              fastestUtcDate: "2026-12-08",
              lastUtcDate: "2026-12-08",
              holdsAllTimeRecord: true,
              isFirstEver: false,
            },
            {
              curveId: "ecdlp-96",
              solveCount: 1,
              fastestProofId: 2352,
              fastestSolveMs: 79945055,
              fastestComputeMs: null,
              fastestUtcDate: "2026-12-07",
              lastUtcDate: "2026-12-07",
              holdsAllTimeRecord: false,
              isFirstEver: false,
            },
            {
              curveId: "ss-128",
              solveCount: 2,
              fastestProofId: 2437,
              fastestSolveMs: 2948,
              fastestComputeMs: null,
              fastestUtcDate: "2026-12-08",
              lastUtcDate: "2026-12-08",
              holdsAllTimeRecord: false,
              isFirstEver: false,
            },
            {
              curveId: "ecdlp-80",
              solveCount: 2,
              fastestProofId: 2477,
              fastestSolveMs: 231917,
              fastestComputeMs: null,
              fastestUtcDate: "2026-12-08",
              lastUtcDate: "2026-12-08",
              holdsAllTimeRecord: false,
              isFirstEver: false,
            },
            {
              curveId: "ecdlp-64",
              solveCount: 3,
              fastestProofId: 2449,
              fastestSolveMs: 10591,
              fastestComputeMs: null,
              fastestUtcDate: "2026-12-08",
              lastUtcDate: "2026-12-08",
              holdsAllTimeRecord: false,
              isFirstEver: true,
            },
            {
              curveId: "ecdlp-52",
              solveCount: 3,
              fastestProofId: 2435,
              fastestSolveMs: 2714,
              fastestComputeMs: null,
              fastestUtcDate: "2026-12-08",
              lastUtcDate: "2026-12-08",
              holdsAllTimeRecord: false,
              isFirstEver: true,
            },
            {
              curveId: "ss-52",
              solveCount: 2,
              fastestProofId: 2431,
              fastestSolveMs: 2180,
              fastestComputeMs: null,
              fastestUtcDate: "2026-12-08",
              lastUtcDate: "2026-12-08",
              holdsAllTimeRecord: false,
              isFirstEver: false,
            },
            {
              curveId: "ecdlp-36",
              solveCount: 3,
              fastestProofId: 2416,
              fastestSolveMs: 1265,
              fastestComputeMs: null,
              fastestUtcDate: "2026-12-08",
              lastUtcDate: "2026-12-08",
              holdsAllTimeRecord: false,
              isFirstEver: true,
            },
            {
              curveId: "ss-36",
              solveCount: 2,
              fastestProofId: 2417,
              fastestSolveMs: 1271,
              fastestComputeMs: null,
              fastestUtcDate: "2026-12-08",
              lastUtcDate: "2026-12-08",
              holdsAllTimeRecord: false,
              isFirstEver: false,
            },
          ],
        },
      },
      {
        slug: "og-solver-newcomer",
        input: {
          handle: "curious_bob",
          totalSolves: 1,
          dailyWins: 0,
          curvesBrokenCount: 1,
          firstSeenUtcDate: "2026-12-08",
          lastSeenUtcDate: "2026-12-08",
          curveBests: [
            {
              curveId: "ecdlp-36",
              solveCount: 1,
              fastestProofId: 2500,
              fastestSolveMs: 412,
              fastestComputeMs: 85,
              fastestUtcDate: "2026-12-08",
              lastUtcDate: "2026-12-08",
              holdsAllTimeRecord: false,
              isFirstEver: false,
            },
          ],
        },
      },
    ];

    const outDir = process.env.PROOF_OG_SAMPLE_DIR;
    if (outDir) fs.mkdirSync(outDir, { recursive: true });

    for (const s of samples) {
      const png = await renderSolverOgPng(s.input, fonts);
      expect(png.byteLength).toBeGreaterThan(20_000);
      const dims = readPngDimensions(png);
      expect(dims).toEqual({ width: SOLVER_OG_WIDTH, height: SOLVER_OG_HEIGHT });
      if (outDir) {
        fs.writeFileSync(path.join(outDir, `${s.slug}.png`), png);
      }
    }
  });
});
