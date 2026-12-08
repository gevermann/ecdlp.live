import { describe, expect, it } from "vitest";
import { SMALL_AND_112_PARAMS } from "@worker/curves";
import {
  buildMovPlateData,
  decompressSupersingularPoint,
  fp2Pow,
  ssMul,
  traceTatePairing,
} from "./movTrace";

describe("Traced Tate pairing & Miller loop engine (movTrace)", () => {
  it("computes exact Plate IV MOV transfer and conjugation-rho recovery for all 70 secrets on E(F_283), r = 71", () => {
    for (let seed = 1; seed <= 3; seed++) {
      for (let d = 1; d <= 70; d++) {
        const data = buildMovPlateData(d, seed);
        expect(data.allG1Points).toHaveLength(70);
        expect(data.allMuRPoints).toHaveLength(70);
        expect(data.gTrace.steps).toHaveLength(6); // 71 = 1000111_2 -> 6 Miller iterations
        expect(data.hTrace.steps).toHaveLength(6);
        expect(data.gTrace.normIsOne).toBe(true);
        expect(data.gTrace.orderDividesR).toBe(true);
        expect(data.hTrace.normIsOne).toBe(true);
        expect(data.hTrace.orderDividesR).toBe(true);
        expect(data.bilinearityMatches).toBe(true);
        expect(data.gtWalk.recoveredD).toBe(d);
      }
    }
  });

  it("traces real ss-36 and ss-52 Tate pairings with exact bilinearity e([d]G, G) = e(G, G)^d", () => {
    for (const cid of ["ss-36", "ss-52"] as const) {
      const params = SMALL_AND_112_PARAMS[cid];
      const gPt = { x: params.gx, y: params.gy };
      const secretD = cid === "ss-36" ? 0x12345678n : 0x123456789abcn;
      const qPt = ssMul(secretD, gPt, params.p)!;

      // Verify SEC1 decompression roundtrip
      const prefix = (qPt.y & 1n) === 1n ? "03" : "02";
      const compHex = prefix + qPt.x.toString(16).padStart(params.coordBytes * 2, "0");
      const decomp = decompressSupersingularPoint(compHex, params.p);
      expect(decomp).toEqual(qPt);

      const gTrace = traceTatePairing(params.p, params.n, gPt, gPt);
      const hTrace = traceTatePairing(params.p, params.n, qPt, gPt);
      expect(gTrace.normIsOne).toBe(true);
      expect(gTrace.orderDividesR).toBe(true);
      expect(hTrace.normIsOne).toBe(true);
      expect(hTrace.orderDividesR).toBe(true);
      expect(gTrace.steps.length).toBe(params.n.toString(2).length - 1);

      const gd = fp2Pow(gTrace.value, secretD, params.p);
      expect(hTrace.value).toEqual(gd);
    }
  });
});
