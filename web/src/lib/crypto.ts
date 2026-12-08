import type { CurveId } from "@worker/curves";
import { specialCanonicalMessage, type SpecialKeySlug } from "@worker/specialKeys";
import {
  derivePublicKey as derivePublicKeyTs,
  parsePublicKeyHex,
  verifyChallengeSignature as verifyChallengeSignatureTs,
  verifySignatureWithPublicKey as verifySignatureWithPublicKeyTs,
  type DerivedPublicKey,
  type VerificationResult,
} from "@worker/crypto";

type WasmModule = typeof import("../wasm/ecdlp_wasm");

let wasmModulePromise: Promise<WasmModule | null> | null = null;

/**
 * Lazily loads and initializes the Rust/WASM module only when a small-curve solver,
 * signer, or WASM verifier is actually invoked (zero download on `/` and static routes).
 */
export function loadWasmModule(): Promise<WasmModule | null> {
  if (!wasmModulePromise) {
    wasmModulePromise = import("../wasm/ecdlp_wasm")
      .then(async (mod) => {
        await mod.default();
        return mod;
      })
      .catch((err) => {
        console.warn("WASM init failed, falling back to TypeScript crypto:", err);
        return null;
      });
  }
  return wasmModulePromise;
}

export async function ensureWasmReady(): Promise<boolean> {
  return (await loadWasmModule()) !== null;
}

function isSmallCurve(curveId: CurveId): boolean {
  return (
    curveId === "ecdlp-36" ||
    curveId === "ecdlp-52" ||
    curveId === "ecdlp-64" ||
    curveId === "ss-36" ||
    curveId === "ss-52"
  );
}

export async function derivePubkeyInBrowser(
  curveId: CurveId,
  round: number,
  randomnessHex: string
): Promise<DerivedPublicKey> {
  if (isSmallCurve(curveId)) {
    const wasm = await loadWasmModule();
    if (wasm) {
      try {
        const raw = JSON.parse(wasm.derive_pubkey_json(curveId, BigInt(round), randomnessHex));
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
        // Fall through to TypeScript derivation
      }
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
  const wasm = await loadWasmModule();
  if (!wasm) {
    throw new Error("Rust/WASM signer is unavailable in this browser");
  }
  return wasm.sign_with_scalar_hex(curveId, BigInt(round), handle, scalarHex);
}

export interface BrowserCheckResult extends VerificationResult {
  engineLabel: string;
  checkMs: number;
}

/**
 * Browser-side signature verification:
 * - P-256, P-384, Ed25519 -> Browser WebCrypto SubtleCrypto natively
 * - ecdlp-36/52/64 -> Rust/WASM ecdlp-wasm (with TS BigInt fallback)
 * - secp112r1, p160, p192, secp256k1 -> TypeScript BigInt / Noble (keeps WASM tiny)
 */
export async function checkSignatureInBrowser(
  curveId: CurveId,
  round: number,
  randomnessHex: string,
  handle: string,
  signatureHex: string,
  customPublicKeyHex?: string
): Promise<BrowserCheckResult> {
  const t0 = performance.now();
  const trimmedCustomPk = customPublicKeyHex?.trim() ?? "";

  if (!trimmedCustomPk && isSmallCurve(curveId)) {
    const wasm = await loadWasmModule();
    if (wasm) {
      try {
        const raw = JSON.parse(
          wasm.verify_signature_json(curveId, BigInt(round), randomnessHex, handle, signatureHex)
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
          verifiedBy: "bigint-weierstrass",
          error: raw.error ?? undefined,
          engineLabel: "Rust / WebAssembly",
          checkMs: Math.max(1, Math.round(performance.now() - t0)),
        };
      } catch (err) {
        console.warn("WASM verify error:", err);
      }
    }
  }

  const res = trimmedCustomPk
    ? await verifySignatureWithPublicKeyTs(
        curveId,
        round,
        parsePublicKeyHex(curveId, trimmedCustomPk, round),
        handle,
        signatureHex
      )
    : await verifyChallengeSignatureTs(
        curveId,
        round,
        randomnessHex,
        handle,
        signatureHex
      );
  const engineLabel =
    res.verifiedBy === "webcrypto"
      ? "WebCrypto SubtleCrypto"
      : res.verifiedBy === "noble-secp256k1"
        ? "Noble secp256k1"
        : res.verifiedBy === "noble-nist"
          ? "Noble NIST"
          : res.verifiedBy === "noble-ed25519"
            ? "Noble Ed25519"
            : res.verifiedBy === "noble-ed448"
              ? "Noble Ed448"
              : res.verifiedBy === "bigint-fourq"
                ? "TypeScript BigInt (FourQ)"
                : "TypeScript BigInt";
  return {
    ...res,
    engineLabel,
    checkMs: Math.max(1, Math.round(performance.now() - t0)),
  };
}

/**
 * Browser-side signature verification for a Famous Public Key challenge
 * (domain-separated canonical message `ecdlp.live|v1|special|<slug>|<handle>`).
 */
export async function checkSpecialSignatureInBrowser(
  slug: SpecialKeySlug,
  curveId: CurveId,
  publicKeyHex: string,
  handle: string,
  signatureHex: string
): Promise<BrowserCheckResult> {
  const t0 = performance.now();
  const pk = parsePublicKeyHex(curveId, publicKeyHex, 0);
  const msg = specialCanonicalMessage(slug, handle);
  const res = await verifySignatureWithPublicKeyTs(
    curveId,
    0,
    pk,
    handle,
    signatureHex,
    msg
  );
  const engineLabel =
    res.verifiedBy === "webcrypto"
      ? "WebCrypto SubtleCrypto"
      : res.verifiedBy === "noble-secp256k1"
        ? "Noble secp256k1"
        : res.verifiedBy === "noble-nist"
          ? "Noble NIST"
          : res.verifiedBy === "noble-ed25519"
            ? "Noble Ed25519"
            : res.verifiedBy === "noble-ed448"
              ? "Noble Ed448"
              : res.verifiedBy === "bigint-fourq"
                ? "TypeScript BigInt (FourQ)"
                : "TypeScript BigInt";
  return {
    ...res,
    engineLabel,
    checkMs: Math.max(1, Math.round(performance.now() - t0)),
  };
}
