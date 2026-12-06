import { dailyAnchorForDate, DRAND_QUICKNET } from "@worker/curves";
import { verifyDrandQuicknetBeacon } from "@worker/drandVerify";

export interface BrowserBeaconVerification {
  verified: boolean;
  source: "direct-drand" | "worker-cached";
  round: number;
  randomnessHex: string;
  signatureHex: string;
  verifyMs: number;
  error?: string;
}

/**
 * Fetch and independently verify a drand quicknet beacon directly in the browser using BLS12-381.
 * Fails over cleanly across drand endpoints if primary returns corrupt JSON or invalid signatures.
 */
export async function verifyBeaconInBrowser(
  utcDate: string,
  fallbackBeacon?: { round: number; randomnessHex: string; signatureHex: string }
): Promise<BrowserBeaconVerification> {
  const t0 = performance.now();
  const anchor = dailyAnchorForDate(utcDate);

  for (const base of DRAND_QUICKNET.endpoints) {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 4500);
      const resp = await fetch(`${base}/public/${anchor.round}`, {
        signal: controller.signal,
        headers: { accept: "application/json" },
      });
      clearTimeout(timeout);
      if (!resp.ok) continue;
      const json = (await resp.json()) as {
        round?: number;
        randomness?: string;
        signature?: string;
      };
      if (
        json.round !== anchor.round ||
        typeof json.randomness !== "string" ||
        typeof json.signature !== "string"
      ) {
        continue;
      }
      const ok = verifyDrandQuicknetBeacon(json.round, json.randomness, json.signature);
      if (!ok) continue;
      return {
        verified: true,
        source: "direct-drand",
        round: json.round,
        randomnessHex: json.randomness.toLowerCase(),
        signatureHex: json.signature.toLowerCase(),
        verifyMs: Math.round(performance.now() - t0),
      };
    } catch {
      continue;
    }
  }

  if (fallbackBeacon && fallbackBeacon.round === anchor.round) {
    const ok = verifyDrandQuicknetBeacon(
      fallbackBeacon.round,
      fallbackBeacon.randomnessHex,
      fallbackBeacon.signatureHex
    );
    return {
      verified: ok,
      source: "worker-cached",
      round: fallbackBeacon.round,
      randomnessHex: fallbackBeacon.randomnessHex,
      signatureHex: fallbackBeacon.signatureHex,
      verifyMs: Math.round(performance.now() - t0),
      error: ok ? undefined : "BLS12-381 pairing signature failed",
    };
  }

  return {
    verified: false,
    source: "direct-drand",
    round: anchor.round,
    randomnessHex: "",
    signatureHex: "",
    verifyMs: Math.round(performance.now() - t0),
    error: "Unable to verify drand quicknet beacon",
  };
}
