import {
  CurveId,
  dailyAnchorForDate,
  DRAND_QUICKNET,
} from "@worker/curves";
import {
  derivePublicKey as derivePublicKeyTs,
  verifyChallengeSignature as verifyChallengeSignatureTs,
  verifyDrandQuicknetBeacon,
  type DerivedPublicKey,
  type VerificationResult,
} from "@worker/crypto";
import initWasm, {
  derive_pubkey_json,
  sign_with_scalar_hex,
  verify_signature_json,
} from "../wasm/ecdlp_wasm";

let wasmReadyPromise: Promise<boolean> | null = null;

export function ensureWasmReady(): Promise<boolean> {
  if (!wasmReadyPromise) {
    wasmReadyPromise = initWasm()
      .then(() => true)
      .catch((err) => {
        console.warn("WASM init failed, falling back to TypeScript crypto:", err);
        return false;
      });
  }
  return wasmReadyPromise;
}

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
 * Fetch and independently verify a drand quicknet beacon directly in the browser using BLS12-381!
 */
export async function verifyBeaconInBrowser(
  utcDate: string,
  fallbackBeacon?: { round: number; randomnessHex: string; signatureHex: string }
): Promise<BrowserBeaconVerification> {
  const t0 = performance.now();
  const anchor = dailyAnchorForDate(utcDate);

  // Attempt direct browser fetch from League of Entropy / Cloudflare drand first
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
        round: number;
        randomness: string;
        signature: string;
      };
      if (json.round !== anchor.round) continue;
      const ok = verifyDrandQuicknetBeacon(json.round, json.randomness, json.signature);
      return {
        verified: ok,
        source: "direct-drand",
        round: json.round,
        randomnessHex: json.randomness.toLowerCase(),
        signatureHex: json.signature.toLowerCase(),
        verifyMs: Math.round(performance.now() - t0),
        error: ok ? undefined : "BLS12-381 pairing signature failed",
      };
    } catch {
      continue;
    }
  }

  // Fallback: verify the Worker-returned beacon payload locally in browser!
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
    error: "Unable to reach drand quicknet endpoints",
  };
}

export async function derivePubkeyInBrowser(
  curveId: CurveId,
  round: number,
  randomnessHex: string
): Promise<DerivedPublicKey> {
  const wasmOk = await ensureWasmReady();
  if (wasmOk) {
    try {
      const raw = JSON.parse(derive_pubkey_json(curveId, BigInt(round), randomnessHex));
      return {
        curveId: raw.curve_id,
        round: Number(raw.round),
        counter: Number(raw.counter),
        compressedHex: raw.compressed_hex,
        uncompressedHex: raw.uncompressed_hex ?? null,
        xHex: raw.x_hex,
        yHex: raw.y_hex ?? null,
        x25519UHex: raw.x25519_u_hex ?? null,
      };
    } catch {
      // Fallback to TS implementation
    }
  }
  return derivePublicKeyTs(curveId, round, randomnessHex);
}

export async function signWithScalarInBrowser(
  curveId: CurveId,
  round: number,
  handle: string,
  scalarHex: string
): Promise<string> {
  const wasmOk = await ensureWasmReady();
  if (!wasmOk) {
    throw new Error("Rust/WASM signer is unavailable in this browser");
  }
  return sign_with_scalar_hex(curveId, BigInt(round), handle, scalarHex);
}

export interface BrowserCheckResult extends VerificationResult {
  engineLabel: string;
  checkMs: number;
}

/**
 * Browser-side Check:
 * - P-256, P-384, Ed25519 -> Browser WebCrypto SubtleCrypto natively
 * - secp256k1, secp112r1, ecdlp-36/52/64 -> Rust/WASM ecdlp-wasm (with TS BigInt/Noble fallback)
 */
export async function checkSignatureInBrowser(
  curveId: CurveId,
  round: number,
  randomnessHex: string,
  handle: string,
  signatureHex: string
): Promise<BrowserCheckResult> {
  const t0 = performance.now();

  if (curveId === "p256" || curveId === "p384" || curveId === "ed25519") {
    const res = await verifyChallengeSignatureTs(
      curveId,
      round,
      randomnessHex,
      handle,
      signatureHex
    );
    return {
      ...res,
      engineLabel:
        res.verifiedBy === "webcrypto"
          ? "WebCrypto SubtleCrypto"
          : "Noble Curve Fallback",
      checkMs: Math.max(1, Math.round(performance.now() - t0)),
    };
  }

  const wasmOk = await ensureWasmReady();
  if (wasmOk) {
    try {
      const raw = JSON.parse(
        verify_signature_json(curveId, BigInt(round), randomnessHex, handle, signatureHex)
      );
      return {
        valid: Boolean(raw.valid),
        curveId: raw.curve_id,
        round: Number(raw.round),
        handle: raw.handle,
        message: raw.message,
        normalizedSignatureHex: raw.normalized_signature_hex,
        publicKey: {
          curveId: raw.public_key.curve_id,
          round: Number(raw.public_key.round),
          counter: Number(raw.public_key.counter),
          compressedHex: raw.public_key.compressed_hex,
          uncompressedHex: raw.public_key.uncompressed_hex ?? null,
          xHex: raw.public_key.x_hex,
          yHex: raw.public_key.y_hex ?? null,
          x25519UHex: raw.public_key.x25519_u_hex ?? null,
        },
        verifiedBy: curveId === "secp256k1" ? "noble-secp256k1" : "bigint-weierstrass",
        error: raw.error ?? undefined,
        engineLabel: "Rust / WebAssembly",
        checkMs: Math.max(1, Math.round(performance.now() - t0)),
      };
    } catch (err) {
      // Fall through to TS verifier on unexpected WASM error
      console.warn("WASM verify error:", err);
    }
  }

  const fallback = await verifyChallengeSignatureTs(
    curveId,
    round,
    randomnessHex,
    handle,
    signatureHex
  );
  return {
    ...fallback,
    engineLabel: "TypeScript BigInt / Noble",
    checkMs: Math.max(1, Math.round(performance.now() - t0)),
  };
}
