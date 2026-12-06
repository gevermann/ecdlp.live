import { bls12_381 } from "@noble/curves/bls12-381";
import { sha256 } from "@noble/hashes/sha256";
import { bytesToHex, hexToBytes } from "@noble/hashes/utils";
import { DRAND_QUICKNET } from "./curves";

function u64be(n: number | bigint): Uint8Array {
  const b = new Uint8Array(8);
  new DataView(b.buffer).setBigUint64(0, BigInt(n), false);
  return b;
}

/**
 * Verify a drand quicknet (bls-unchained-g1-rfc9380) beacon using BLS12-381 pairing.
 * Isolated from the rest of @worker/crypto so browser chunks only pull bls12-381 when needed.
 */
export function verifyDrandQuicknetBeacon(
  round: number,
  randomnessHex: string,
  signatureHex: string
): boolean {
  try {
    const sigBytes = hexToBytes(signatureHex.trim().toLowerCase());
    const randHex = randomnessHex.trim().toLowerCase();
    const expectedRand = bytesToHex(sha256(sigBytes));
    if (expectedRand !== randHex) {
      return false;
    }
    const msg = sha256(u64be(round));
    const pkBytes = hexToBytes(DRAND_QUICKNET.publicKeyHex);
    return bls12_381.verifyShortSignature(sigBytes, msg, pkBytes);
  } catch {
    return false;
  }
}
