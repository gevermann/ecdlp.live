/**
 * Lazy-loaded client-side verifier for Clause 10 (Beta) Ordered Transparency Log
 * artifacts (Bucketized SEAL Public Snapshots + ML-DSA-65-MTL-SHAKE-192 Signed Ladders).
 */
import {
  bytesToHex,
  computeBucketHead,
  computeDayHead,
  computePublicSnapshot,
  computeVaultHead,
  decodeMtlCondensedSignature,
  decodeMtlSignedLadder,
  deriveMtlSidFromPublicKey,
  encodeLandmarkMessage,
  hexToBytes,
  mtlVerifyFullSignature,
  mtlVerifySignedLadder,
  TLOG_MTL_SUITE,
} from "@worker/transparencyLog";
import type {
  ProofBundleResponse,
  TlogBucketProofResponse,
  TlogLandmarkDetailResponse,
} from "@/lib/api";

export interface BrowserTlogVerification {
  status: "verified" | "unsealed" | "failed";
  detail: string;
  suite: string;
  matchedRung?: [number, number];
}

export function verifyLandmarkDetailInBrowser(
  lm: TlogLandmarkDetailResponse
): BrowserTlogVerification {
  try {
    const pkBytes = hexToBytes(lm.mtl.publicKeyHex);
    const derivedSidHex = bytesToHex(deriveMtlSidFromPublicKey(pkBytes));
    if (derivedSidHex !== lm.mtl.sidHex.toLowerCase()) {
      return {
        status: "failed",
        suite: lm.mtl.suite || TLOG_MTL_SUITE,
        detail: "Series ID does not match ML-DSA-65 public key.",
      };
    }

    const expectedLmMsgHex = bytesToHex(
      encodeLandmarkMessage({
        landmarkIndex: lm.landmarkIndex,
        sealedAtMs: lm.sealedAtMs,
        drandRound: lm.drand.round,
        drandRandomnessHex: lm.drand.randomnessHex,
        pubSnapshotHex: lm.snapshot.pubSnapshotHex,
        totalLeafCount: lm.snapshot.totalLeafCount,
        dayCount: lm.snapshot.dayCount,
        prevRoughtimeSrepSha256Hex: lm.prevRoughtimeSrepSha256Hex,
      })
    );
    if (expectedLmMsgHex !== lm.landmarkMessageHex.toLowerCase()) {
      return {
        status: "failed",
        suite: lm.mtl.suite || TLOG_MTL_SUITE,
        detail: "Canonical checkpoint message mismatch.",
      };
    }

    const signedLadder = decodeMtlSignedLadder(hexToBytes(lm.mtl.signedLadderHex));

    if (lm.mtl.condensedSignatureHex) {
      const authPath = decodeMtlCondensedSignature(hexToBytes(lm.mtl.condensedSignatureHex));
      const fullRes = mtlVerifyFullSignature({
        publicKey: pkBytes,
        message: hexToBytes(lm.landmarkMessageHex),
        authPath,
        signedLadder,
      });
      if (!fullRes.ok) {
        return {
          status: "failed",
          suite: lm.mtl.suite || TLOG_MTL_SUITE,
          detail: fullRes.error || "MTL verification failed.",
        };
      }
      return {
        status: "verified",
        suite: lm.mtl.suite || TLOG_MTL_SUITE,
        matchedRung: fullRes.matchedRung,
        detail: `Verified ML-DSA-65 Signed Ladder and MTL auth path (rung ${fullRes.matchedRung?.[0]}..${fullRes.matchedRung?.[1]}).`,
      };
    }

    const ladderOk = mtlVerifySignedLadder(pkBytes, signedLadder);
    if (!ladderOk) {
      return {
        status: "failed",
        suite: lm.mtl.suite || TLOG_MTL_SUITE,
        detail: "ML-DSA-65 Signed Ladder signature check failed.",
      };
    }

    return {
      status: "verified",
      suite: lm.mtl.suite || TLOG_MTL_SUITE,
      detail: "Verified ML-DSA-65 Signed Ladder signature locally in browser.",
    };
  } catch (err) {
    return {
      status: "failed",
      suite: lm.mtl.suite || TLOG_MTL_SUITE,
      detail: err instanceof Error ? err.message : "Checkpoint verification failed.",
    };
  }
}

export function verifyBucketProofInBrowser(
  bucket: TlogBucketProofResponse
): BrowserTlogVerification {
  try {
    const recomputedBucketHead = bytesToHex(
      computeBucketHead(
        bucket.bucketKey,
        bucket.leaves.map((l) => hexToBytes(l.leafHex))
      )
    );
    if (recomputedBucketHead !== bucket.bucketHeadHex.toLowerCase()) {
      return {
        status: "failed",
        suite: TLOG_MTL_SUITE,
        detail: "Recomputed SEAL bucket head does not match bucketHeadHex.",
      };
    }

    if (bucket.scope === "curve" && bucket.dayContext) {
      const recomputedDayHead = bytesToHex(
        computeDayHead({
          utcDate: bucket.dayContext.utcDate,
          drandRound: bucket.dayContext.drandRound,
          dayLeafCount: bucket.dayContext.dayLeafCount,
          bucketHeads: bucket.dayContext.bucketHeads.map((b) => hexToBytes(b.headHex)),
        })
      );
      if (recomputedDayHead !== bucket.dayContext.dayHeadHex.toLowerCase()) {
        return {
          status: "failed",
          suite: TLOG_MTL_SUITE,
          detail: "Recomputed SEAL day head does not match dayContext.dayHeadHex.",
        };
      }
    } else if (bucket.scope === "vault" && bucket.vaultContext) {
      const recomputedVaultHead = bytesToHex(
        computeVaultHead({
          vaultLeafCount: bucket.vaultContext.vaultLeafCount,
          vaultBucketHeads: bucket.vaultContext.vaultBucketHeads.map((b) => hexToBytes(b.headHex)),
        })
      );
      if (recomputedVaultHead !== bucket.vaultContext.vaultHeadHex.toLowerCase()) {
        return {
          status: "failed",
          suite: TLOG_MTL_SUITE,
          detail: "Recomputed SEAL vault head does not match vaultContext.vaultHeadHex.",
        };
      }
    }

    const recomputedSnap = bytesToHex(
      computePublicSnapshot({
        dayCount: bucket.snapshot.dayCount,
        totalLeafCount: bucket.snapshot.totalLeafCount,
        vaultHead: hexToBytes(bucket.snapshot.vaultHeadHex),
        dayHeads: bucket.snapshot.dayHeads.map((d) => hexToBytes(d.dayHeadHex)),
      })
    );
    if (recomputedSnap !== bucket.snapshot.pubSnapshotHex.toLowerCase()) {
      return {
        status: "failed",
        suite: TLOG_MTL_SUITE,
        detail: "Recomputed SEAL pub_snapshot does not match snapshot.pubSnapshotHex.",
      };
    }

    if (!bucket.landmark) {
      return {
        status: "unsealed",
        suite: TLOG_MTL_SUITE,
        detail: "SEAL bucket head matches locally; awaiting next signed checkpoint.",
      };
    }

    const lmRes = verifyLandmarkDetailInBrowser(bucket.landmark);
    if (lmRes.status !== "verified") {
      return lmRes;
    }

    return {
      status: "verified",
      suite: lmRes.suite,
      matchedRung: lmRes.matchedRung,
      detail: bucket.isUnbroken
        ? `Verified zero-leaf Unbroken SEAL head against signed checkpoint #${bucket.landmark.landmarkIndex}.`
        : `Verified ${bucket.leafCount} bucket ${bucket.leafCount === 1 ? "leaf" : "leaves"} and ML-DSA-65 checkpoint #${bucket.landmark.landmarkIndex}.`,
    };
  } catch (err) {
    return {
      status: "failed",
      suite: TLOG_MTL_SUITE,
      detail: err instanceof Error ? err.message : "Bucket verification failed.",
    };
  }
}

export function verifyProofBundleTransparencyLog(
  bundle: ProofBundleResponse
): BrowserTlogVerification | null {
  const tlog = bundle.transparencyLog;
  if (!tlog) return null;
  try {
    const recomputedBucketHead = bytesToHex(
      computeBucketHead(
        tlog.bucketKey,
        tlog.bucketLeafRunHex.map((h) => hexToBytes(h))
      )
    );
    if (recomputedBucketHead !== tlog.bucketHeadHex.toLowerCase()) {
      return {
        status: "failed",
        suite: tlog.mtlSuite || TLOG_MTL_SUITE,
        detail: "SEAL bucket head mismatch.",
      };
    }

    if (tlog.bucketLeafRunHex[tlog.leafIndex]?.toLowerCase() !== tlog.leafHex.toLowerCase()) {
      return {
        status: "failed",
        suite: tlog.mtlSuite || TLOG_MTL_SUITE,
        detail: "Proof leaf not present at declared bucket index.",
      };
    }

    if (tlog.status === "unsealed" || !tlog.landmark || !tlog.snapshot) {
      return {
        status: "unsealed",
        suite: tlog.mtlSuite || TLOG_MTL_SUITE,
        detail: "SEAL bucket leaf verified locally; awaiting next scheduled checkpoint.",
      };
    }

    if (tlog.dayContext) {
      const dayHeadHex = bytesToHex(
        computeDayHead({
          utcDate: tlog.dayContext.utcDate,
          drandRound: tlog.dayContext.drandRound,
          dayLeafCount: tlog.dayContext.dayLeafCount,
          bucketHeads: tlog.dayContext.bucketHeadsHex.map((h) => hexToBytes(h)),
        })
      );
      if (dayHeadHex !== tlog.dayContext.dayHeadHex.toLowerCase()) {
        return {
          status: "failed",
          suite: tlog.mtlSuite || TLOG_MTL_SUITE,
          detail: "SEAL day head mismatch.",
        };
      }
    }

    const snapHex = bytesToHex(
      computePublicSnapshot({
        dayCount: tlog.snapshot.dayCount,
        totalLeafCount: tlog.snapshot.totalLeafCount,
        vaultHead: hexToBytes(tlog.snapshot.vaultHeadHex),
        dayHeads: tlog.snapshot.dayHeads.map((d) => hexToBytes(d.dayHeadHex)),
      })
    );
    if (snapHex !== tlog.snapshot.pubSnapshotHex.toLowerCase()) {
      return {
        status: "failed",
        suite: tlog.mtlSuite || TLOG_MTL_SUITE,
        detail: "SEAL pub_snapshot mismatch.",
      };
    }

    const lm = tlog.landmark;
    const pkBytes = hexToBytes(lm.mtlPublicKeyHex);
    if (bytesToHex(deriveMtlSidFromPublicKey(pkBytes)) !== lm.mtlSidHex.toLowerCase()) {
      return {
        status: "failed",
        suite: tlog.mtlSuite || TLOG_MTL_SUITE,
        detail: "Series ID mismatch against ML-DSA-65 public key.",
      };
    }

    const expectedLmMsgHex = bytesToHex(
      encodeLandmarkMessage({
        landmarkIndex: lm.landmarkIndex,
        sealedAtMs: lm.sealedAtMs,
        drandRound: lm.drandRound,
        drandRandomnessHex: lm.drandRandomnessHex,
        pubSnapshotHex: tlog.snapshot.pubSnapshotHex,
        totalLeafCount: tlog.snapshot.totalLeafCount,
        dayCount: tlog.snapshot.dayCount,
        prevRoughtimeSrepSha256Hex: lm.prevRoughtimeSrepSha256Hex,
      })
    );
    if (expectedLmMsgHex !== lm.landmarkMessageHex.toLowerCase()) {
      return {
        status: "failed",
        suite: tlog.mtlSuite || TLOG_MTL_SUITE,
        detail: "Checkpoint message mismatch.",
      };
    }

    const signedLadder = decodeMtlSignedLadder(hexToBytes(lm.signedLadderHex));
    const authPath = decodeMtlCondensedSignature(hexToBytes(lm.condensedSignatureHex));
    const mtlRes = mtlVerifyFullSignature({
      publicKey: pkBytes,
      message: hexToBytes(lm.landmarkMessageHex),
      authPath,
      signedLadder,
    });
    if (!mtlRes.ok) {
      return {
        status: "failed",
        suite: tlog.mtlSuite || TLOG_MTL_SUITE,
        detail: mtlRes.error || "ML-DSA-65 Signed Ladder verification failed.",
      };
    }

    return {
      status: "verified",
      suite: tlog.mtlSuite || TLOG_MTL_SUITE,
      matchedRung: mtlRes.matchedRung,
      detail: `Verified SEAL inclusion and ML-DSA-65 checkpoint #${lm.landmarkIndex} locally in browser.`,
    };
  } catch (err) {
    return {
      status: "failed",
      suite: tlog.mtlSuite || TLOG_MTL_SUITE,
      detail: err instanceof Error ? err.message : "Transparency log verification failed.",
    };
  }
}
