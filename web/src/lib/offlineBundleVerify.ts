import {
  ALL_CURVES,
  canonicalMessage,
  DRAND_QUICKNET,
  getCurveMeta,
  H2C_DERIVATION_VERSION,
  isBelowProductionLine,
  isCurveActiveOnDate,
  isCurveId,
  RFC9380_SPECS,
  roundToUtcDateAnchor,
  validateBinding,
  validateHandle,
  type CurveId,
} from "@worker/curves";
import {
  derivePublicKey,
  parsePublicKeyHex,
  verifySignatureWithPublicKey,
  type DerivedPublicKey,
} from "@worker/crypto";
import { verifyDrandQuicknetBeacon } from "@worker/drandVerify";
import {
  getSpecialKeySpec,
  isSpecialKeySlug,
  SPECIAL_KEYS,
  specialCanonicalMessage,
  type SpecialKeySlug,
} from "@worker/specialKeys";
import {
  bytesToHex,
  computeBucketHead,
  computeDayHead,
  computePublicProofContentHash,
  computePublicSnapshot,
  computeVaultHead,
  constantTimeEqual,
  dailyBucketKey,
  decodeBucketLeaf,
  decodeMtlCondensedSignature,
  decodeMtlSignedLadder,
  deriveMtlSidFromPublicKey,
  deriveRoughtimeNonceForLadder,
  encodeLandmarkMessage,
  hexToBytes,
  mtlVerifyFullSignature,
  TLOG_LEAF_TYPE_PUBLIC,
  TLOG_MTL_SUITE,
  TLOG_PROTOCOL_ID,
  vaultBucketKey,
  verifyQuarantineCommitmentOpening,
  type CanonicalLeafProofInput,
} from "@worker/transparencyLog";
import { verifyRoughtimeResponsePacket } from "@worker/roughtime";

export { verifyQuarantineCommitmentOpening };

export const DAILY_BUNDLE_SCHEMA = "ecdlp.live/offline-verification-bundle/v1";
export const SPECIAL_BUNDLE_SCHEMA = "ecdlp.live/special-verification-bundle/v1";

export interface OfflineBundleCheckStep {
  id: string;
  label: string;
  ok: boolean;
  detail: string;
}

export interface OfflineBundleVerificationReport {
  valid: boolean;
  kind: "daily_curve" | "vault_special" | "unknown";
  schema: string | null;
  curveId: CurveId | null;
  curveName: string | null;
  slug: SpecialKeySlug | null;
  vaultName: string | null;
  round: number | null;
  utcDate: string | null;
  handle: string | null;
  binding: string | null;
  canonicalMessage: string | null;
  publicKeyCompressedHex: string | null;
  normalizedSignatureHex: string | null;
  isProductionCanary: boolean;
  isMinimalBilateral: boolean;
  engineLabel: string | null;
  elapsedMs: number;
  checks: OfflineBundleCheckStep[];
  summary: string;
}

/**
 * Real, live-verified Challenge #3 (2026-12-08 UTC) ECDLP-36 proof bundle (#2407)
 * embedded statically so visitors can test the full BLS12-381 -> RFC 9380 -> ECDSA
 * verification pipeline with zero network requests.
 */
export const SAMPLE_OFFLINE_BUNDLE_JSON = JSON.stringify(
  {
    schema: DAILY_BUNDLE_SCHEMA,
    canonicalUrl: "https://ecdlp.live/proof/2407",
    exportedAtUtc: "2026-12-08T00:00:00.854Z",
    isProductionCanaryBreach: false,
    derivation: {
      version: "rfc9380-v1",
      suiteId: "ECDLP36_XMD:SHA-256_SSWU_RO_",
      dst: "ECDLP.LIVE-V1-with-ECDLP36_XMD:SHA-256_SSWU_RO_",
      rfcSection: "RFC 9380 §6.6.2",
      hash: "SHA-256",
      map: "SSWU",
      L: 21,
      zSigned: -5,
    },
    drand: {
      network: "quicknet",
      scheme: "bls-unchained-g1-rfc9380",
      chainHash: "52db9ba70e0cc0f6eaf7803dd07447a1f5477735fd3f661792ba94600c84e971",
      groupPublicKeyHex: DRAND_QUICKNET.publicKeyHex,
      round: 34628212,
      utcDate: "2026-12-08",
      beaconTimeSec: 1796688000,
      randomnessHex: "f2da8b4256bf64b3d58a9d40044ec3ad177a1c66223fd9da2367da841cadfde2",
      signatureHex:
        "ab45800eb72f0362bc695a1fc643e5adc840d9491eac82379afc0fd0495164a57176d128b180270f969d68d31be04fae",
    },
    curve: {
      id: "ecdlp-36",
      displayName: "ECDLP-36",
      bits: 36,
      sigScheme: "ECDSA-SHA256",
      derivedPublicKey: {
        curveId: "ecdlp-36",
        round: 34628212,
        derivationVersion: "rfc9380-v1",
        counter: 0,
        compressedHex: "0200f6e67874",
        uncompressedHex: "0400f6e6787405d9e81f1a",
        xHex: "00f6e67874",
        yHex: "05d9e81f1a",
        x25519UHex: null,
      },
    },
    proof: {
      id: 2407,
      curveId: "ecdlp-36",
      handle: "lockbox",
      canonicalMessage: "ecdlp.live|v1|ecdlp-36|34628212|lockbox",
      signatureHex: "085ade9de1040c34459d",
      verifiedAtMs: 1796688000854,
      verifiedAtUtc: "2026-12-08T00:00:00.854Z",
      solveMs: 854,
      computeMsSelfReported: 12,
    },
  },
  null,
  2
);

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function asString(v: unknown): string | null {
  return typeof v === "string" ? v.trim() : null;
}

function normalizeHex(v: string): string {
  return v.trim().replace(/^0x/i, "").replace(/[\s:]+/g, "").toLowerCase();
}

function engineDisplayLabel(verifiedBy: string): string {
  switch (verifiedBy) {
    case "webcrypto":
      return "WebCrypto SubtleCrypto";
    case "noble-secp256k1":
      return "Noble secp256k1";
    case "noble-nist":
      return "Noble NIST";
    case "noble-ed25519":
      return "Noble Ed25519";
    case "noble-ed448":
      return "Noble Ed448";
    case "bigint-fourq":
      return "TypeScript BigInt (FourQ)";
    default:
      return "TypeScript BigInt (Weierstrass)";
  }
}

function failReport(
  t0: number,
  partial: Partial<OfflineBundleVerificationReport>,
  checks: OfflineBundleCheckStep[],
  summary: string
): OfflineBundleVerificationReport {
  return {
    valid: false,
    kind: partial.kind ?? "unknown",
    schema: partial.schema ?? null,
    curveId: partial.curveId ?? null,
    curveName: partial.curveName ?? null,
    slug: partial.slug ?? null,
    vaultName: partial.vaultName ?? null,
    round: partial.round ?? null,
    utcDate: partial.utcDate ?? null,
    handle: partial.handle ?? null,
    binding: partial.binding ?? null,
    canonicalMessage: partial.canonicalMessage ?? null,
    publicKeyCompressedHex: partial.publicKeyCompressedHex ?? null,
    normalizedSignatureHex: partial.normalizedSignatureHex ?? null,
    isProductionCanary: partial.isProductionCanary ?? false,
    isMinimalBilateral: partial.isMinimalBilateral ?? false,
    engineLabel: partial.engineLabel ?? null,
    elapsedMs: Math.max(1, Math.round(performance.now() - t0)),
    checks,
    summary,
  };
}

function verifyEmbeddedTransparencyLog(
  tlogRaw: unknown,
  proofInput: CanonicalLeafProofInput,
  utcDate: string | null,
  checks: OfflineBundleCheckStep[]
): { ok: boolean; error?: string } {
  if (tlogRaw === undefined || tlogRaw === null) {
    return { ok: true };
  }
  if (!isRecord(tlogRaw)) {
    checks.push({
      id: "tlog-seal",
      label: "Transparency log inclusion (Clause 10)",
      ok: false,
      detail: "bundle.transparencyLog must be a JSON object when present.",
    });
    return { ok: false, error: "Malformed transparencyLog object in bundle." };
  }

  let stageId: "tlog-seal" | "tlog-mtl" | "tlog-roughtime" = "tlog-seal";
  try {
    const protocol = asString(tlogRaw.protocol);
    if (protocol !== TLOG_PROTOCOL_ID) {
      checks.push({
        id: "tlog-seal",
        label: "Transparency log inclusion (Clause 10)",
        ok: false,
        detail: `Unsupported transparencyLog protocol "${protocol ?? "missing"}".`,
      });
      return { ok: false, error: "Unsupported transparencyLog protocol." };
    }

    const expectedBucketKey =
      proofInput.kind === "curve"
        ? dailyBucketKey(utcDate ?? "", proofInput.curveId)
        : vaultBucketKey(proofInput.specialSlug);
    const bucketKey = asString(tlogRaw.bucketKey);
    const leafIndex = typeof tlogRaw.leafIndex === "number" ? tlogRaw.leafIndex : -1;
    const leafHex = asString(tlogRaw.leafHex);
    const bucketHeadHex = asString(tlogRaw.bucketHeadHex);
    const runHex = Array.isArray(tlogRaw.bucketLeafRunHex)
      ? tlogRaw.bucketLeafRunHex.filter((v): v is string => typeof v === "string")
      : [];

    if (
      bucketKey !== expectedBucketKey ||
      !Number.isInteger(leafIndex) ||
      leafIndex < 0 ||
      !leafHex ||
      !bucketHeadHex ||
      leafIndex >= runHex.length
    ) {
      checks.push({
        id: "tlog-seal",
        label: "Transparency log bucket inclusion (SEAL §5.3)",
        ok: false,
        detail: "Missing or inconsistent bucketKey, leafIndex, leafHex, or bucketLeafRunHex.",
      });
      return { ok: false, error: "Transparency log bucket inclusion metadata invalid." };
    }

    const expectedContentHashHex = bytesToHex(computePublicProofContentHash(proofInput));
    const leafBytes = hexToBytes(leafHex);
    const decodedLeaf = decodeBucketLeaf(leafBytes);
    if (
      decodedLeaf.leafType !== TLOG_LEAF_TYPE_PUBLIC ||
      decodedLeaf.leafIndex !== leafIndex ||
      decodedLeaf.contentHashHex !== expectedContentHashHex ||
      normalizeHex(runHex[leafIndex]) !== normalizeHex(leafHex)
    ) {
      checks.push({
        id: "tlog-seal",
        label: "Transparency log bucket inclusion (SEAL §5.3)",
        ok: false,
        detail: "Bucket leaf bytes do not match this bundle's canonical proof digest or leafIndex.",
      });
      return { ok: false, error: "Transparency log leaf mismatch." };
    }

    const recomputedBucketHead = computeBucketHead(
      bucketKey,
      runHex.map((h) => hexToBytes(h))
    );
    if (bytesToHex(recomputedBucketHead) !== normalizeHex(bucketHeadHex)) {
      checks.push({
        id: "tlog-seal",
        label: "Transparency log bucket inclusion (SEAL §5.3)",
        ok: false,
        detail: "Recomputed SEAL linear-tree bucket head pd_b does not match bundle bucketHeadHex.",
      });
      return { ok: false, error: "SEAL bucket head mismatch." };
    }

    const status = asString(tlogRaw.status);
    if (status !== "sealed") {
      checks.push({
        id: "tlog-seal",
        label: "Transparency log bucket inclusion (SEAL §5.3)",
        ok: true,
        detail: `Leaf #${leafIndex} verified in ${bucketKey} (${runHex.length} leaves; awaiting next Landmark seal)`,
      });
      return { ok: true };
    }

    const snapObj = isRecord(tlogRaw.snapshot) ? tlogRaw.snapshot : null;
    const lmObj = isRecord(tlogRaw.landmark) ? tlogRaw.landmark : null;
    if (!snapObj || !lmObj) {
      checks.push({
        id: "tlog-seal",
        label: "Transparency log SEAL snapshot",
        ok: false,
        detail: "Sealed transparencyLog block missing snapshot or landmark.",
      });
      return { ok: false, error: "Incomplete sealed transparencyLog proof." };
    }

    const snapVaultHeadHex = asString(snapObj.vaultHeadHex);
    const snapPubHex = asString(snapObj.pubSnapshotHex);
    const snapTotalLeaves = typeof snapObj.totalLeafCount === "number" ? snapObj.totalLeafCount : -1;
    const snapDayCount = typeof snapObj.dayCount === "number" ? snapObj.dayCount : -1;
    const snapDayHeads = Array.isArray(snapObj.dayHeads)
      ? snapObj.dayHeads.filter(isRecord)
      : [];

    if (!snapVaultHeadHex || !snapPubHex || snapDayHeads.length !== snapDayCount) {
      checks.push({
        id: "tlog-seal",
        label: "Transparency log SEAL snapshot",
        ok: false,
        detail: "Malformed snapshot headers in transparencyLog.",
      });
      return { ok: false, error: "Malformed SEAL snapshot." };
    }

    if (proofInput.kind === "curve") {
      const dayCtx = isRecord(tlogRaw.dayContext) ? tlogRaw.dayContext : null;
      const bucketHeadsHex =
        dayCtx && Array.isArray(dayCtx.bucketHeadsHex)
          ? dayCtx.bucketHeadsHex.filter((v): v is string => typeof v === "string")
          : [];
      const curveSlot = ALL_CURVES.findIndex((c) => c.id === proofInput.curveId);
      if (
        !dayCtx ||
        curveSlot < 0 ||
        bucketHeadsHex.length !== ALL_CURVES.length ||
        normalizeHex(bucketHeadsHex[curveSlot]) !== normalizeHex(bucketHeadHex)
      ) {
        checks.push({
          id: "tlog-seal",
          label: "Transparency log SEAL snapshot",
          ok: false,
          detail: "Curve bucket head missing or mismatched in day bucket-head vector.",
        });
        return { ok: false, error: "SEAL day bucket vector mismatch." };
      }

      const recomputedDayHead = computeDayHead({
        utcDate: asString(dayCtx.utcDate) ?? "",
        drandRound: typeof dayCtx.drandRound === "number" ? dayCtx.drandRound : 0,
        dayLeafCount: typeof dayCtx.dayLeafCount === "number" ? dayCtx.dayLeafCount : 0,
        bucketHeads: bucketHeadsHex.map((h) => hexToBytes(h)),
      });
      const expectedDayHeadHex = normalizeHex(asString(dayCtx.dayHeadHex) ?? "");
      const matchingDayEntry = snapDayHeads.find((d) => asString(d.utcDate) === utcDate);
      if (
        bytesToHex(recomputedDayHead) !== expectedDayHeadHex ||
        !matchingDayEntry ||
        normalizeHex(asString(matchingDayEntry.dayHeadHex) ?? "") !== expectedDayHeadHex
      ) {
        checks.push({
          id: "tlog-seal",
          label: "Transparency log SEAL snapshot",
          ok: false,
          detail: "Recomputed day_head does not match snapshot dayHeads.",
        });
        return { ok: false, error: "SEAL day_head mismatch." };
      }
    } else {
      const vaultCtx = isRecord(tlogRaw.vaultContext) ? tlogRaw.vaultContext : null;
      const vaultHeadsHex =
        vaultCtx && Array.isArray(vaultCtx.vaultBucketHeadsHex)
          ? vaultCtx.vaultBucketHeadsHex.filter((v): v is string => typeof v === "string")
          : [];
      const slugSlot = SPECIAL_KEYS.findIndex((s) => s.slug === proofInput.specialSlug);
      if (
        !vaultCtx ||
        slugSlot < 0 ||
        vaultHeadsHex.length !== SPECIAL_KEYS.length ||
        normalizeHex(vaultHeadsHex[slugSlot]) !== normalizeHex(bucketHeadHex)
      ) {
        checks.push({
          id: "tlog-seal",
          label: "Transparency log SEAL snapshot",
          ok: false,
          detail: "Vault bucket head missing or mismatched in vault bucket-head vector.",
        });
        return { ok: false, error: "SEAL vault bucket vector mismatch." };
      }
      const recomputedVaultHead = computeVaultHead({
        vaultLeafCount: typeof vaultCtx.vaultLeafCount === "number" ? vaultCtx.vaultLeafCount : 0,
        vaultBucketHeads: vaultHeadsHex.map((h) => hexToBytes(h)),
      });
      if (bytesToHex(recomputedVaultHead) !== normalizeHex(snapVaultHeadHex)) {
        checks.push({
          id: "tlog-seal",
          label: "Transparency log SEAL snapshot",
          ok: false,
          detail: "Recomputed vault_head does not match snapshot vaultHeadHex.",
        });
        return { ok: false, error: "SEAL vault_head mismatch." };
      }
    }

    const recomputedSnap = computePublicSnapshot({
      dayCount: snapDayCount,
      totalLeafCount: snapTotalLeaves,
      vaultHead: hexToBytes(snapVaultHeadHex),
      dayHeads: snapDayHeads.map((d) => hexToBytes(asString(d.dayHeadHex) ?? "")),
    });
    if (bytesToHex(recomputedSnap) !== normalizeHex(snapPubHex)) {
      checks.push({
        id: "tlog-seal",
        label: "Transparency log SEAL snapshot",
        ok: false,
        detail: "Recomputed pub_snapshot does not match bundle snapshot.pubSnapshotHex.",
      });
      return { ok: false, error: "SEAL pub_snapshot mismatch." };
    }

    checks.push({
      id: "tlog-seal",
      label: "Bucketized SEAL public snapshot",
      ok: true,
      detail: `Leaf #${leafIndex} in ${bucketKey} (${runHex.length} leaves) folds to pub_snapshot ${snapPubHex.slice(0, 16)}…`,
    });

    stageId = "tlog-mtl";
    // Verify Landmark canonical message + MTL Mode Signed Ladder (ML-DSA-65-MTL-SHAKE-192)
    const lmIndex = typeof lmObj.landmarkIndex === "number" ? lmObj.landmarkIndex : -1;
    const sealedAtMs = typeof lmObj.sealedAtMs === "number" ? lmObj.sealedAtMs : -1;
    const lmDrandRound = typeof lmObj.drandRound === "number" ? lmObj.drandRound : -1;
    const lmDrandRand = asString(lmObj.drandRandomnessHex) ?? "";
    const lmPrevRt = asString(lmObj.prevRoughtimeSrepSha256Hex) ?? "";
    const lmMsgHex = asString(lmObj.landmarkMessageHex) ?? "";
    const mtlSidHex = asString(lmObj.mtlSidHex) ?? "";
    const mtlPkHex = asString(lmObj.mtlPublicKeyHex) ?? "";
    const condensedHex = asString(lmObj.condensedSignatureHex) ?? "";
    const signedLadderHex = asString(lmObj.signedLadderHex) ?? "";

    const expectedLmMsg = encodeLandmarkMessage({
      landmarkIndex: lmIndex,
      sealedAtMs,
      drandRound: lmDrandRound,
      drandRandomnessHex: lmDrandRand,
      pubSnapshotHex: snapPubHex,
      totalLeafCount: snapTotalLeaves,
      dayCount: snapDayCount,
      prevRoughtimeSrepSha256Hex: lmPrevRt,
    });
    if (bytesToHex(expectedLmMsg) !== normalizeHex(lmMsgHex)) {
      checks.push({
        id: "tlog-mtl",
        label: `MTL Mode Signed Ladder (${TLOG_MTL_SUITE})`,
        ok: false,
        detail: "Landmark canonical message encoding disagrees with pub_snapshot or header fields.",
      });
      return { ok: false, error: "Landmark message mismatch." };
    }

    const pkBytes = hexToBytes(mtlPkHex);
    const sidBytes = hexToBytes(mtlSidHex);
    if (!constantTimeEqual(deriveMtlSidFromPublicKey(pkBytes), sidBytes)) {
      checks.push({
        id: "tlog-mtl",
        label: `MTL Mode Signed Ladder (${TLOG_MTL_SUITE})`,
        ok: false,
        detail: "MTL SID does not match derived series identifier for mtlPublicKeyHex.",
      });
      return { ok: false, error: "MTL SID mismatch." };
    }

    const authPath = decodeMtlCondensedSignature(hexToBytes(condensedHex));
    const signedLadderBytes = hexToBytes(signedLadderHex);
    const signedLadder = decodeMtlSignedLadder(signedLadderBytes);
    const mtlRes = mtlVerifyFullSignature({
      publicKey: pkBytes,
      message: expectedLmMsg,
      authPath,
      signedLadder,
    });
    if (!mtlRes.ok) {
      checks.push({
        id: "tlog-mtl",
        label: `MTL Mode Signed Ladder (${TLOG_MTL_SUITE})`,
        ok: false,
        detail: mtlRes.error || "MTL Mode verification failed.",
      });
      return { ok: false, error: mtlRes.error || "MTL Mode verification failed." };
    }

    checks.push({
      id: "tlog-mtl",
      label: `MTL Mode Signed Ladder (${TLOG_MTL_SUITE})`,
      ok: true,
      detail: `Checkpoint #${lmIndex} authenticated via rung (${mtlRes.matchedRung?.[0]},${mtlRes.matchedRung?.[1]}) + ML-DSA-65 signature`,
    });

    stageId = "tlog-roughtime";
    // Optional external signed timestamp attestations (not-after)
    const rtAnchors = Array.isArray(lmObj.roughtimeAnchors)
      ? lmObj.roughtimeAnchors.filter(isRecord)
      : [];
    if (rtAnchors.length > 0) {
      const expectedNonce = deriveRoughtimeNonceForLadder(signedLadderBytes);
      for (const anchor of rtAnchors) {
        const srvName = asString(anchor.serverName) ?? "external-timestamp";
        const srvPkHex = asString(anchor.serverPublicKeyHex) ?? "";
        const reqHex = asString(anchor.requestPacketHex) ?? "";
        const respHex = asString(anchor.responsePacketHex) ?? "";
        const rtRes = verifyRoughtimeResponsePacket({
          requestPacket: hexToBytes(reqHex),
          responsePacket: hexToBytes(respHex),
          expectedNonce32B: expectedNonce,
          serverPublicKey32B: hexToBytes(srvPkHex),
        });
        if (!rtRes.valid) {
          checks.push({
            id: "tlog-roughtime",
            label: `External timestamp attestation (${srvName})`,
            ok: false,
            detail: rtRes.error,
          });
          return { ok: false, error: `External timestamp attestation failed: ${rtRes.error}` };
        }
        checks.push({
          id: "tlog-roughtime",
          label: `External timestamp attestation (${srvName})`,
          ok: true,
          detail: `Verified signed not-after timestamp ${new Date(rtRes.midpointSec * 1000).toISOString()} (+/-${rtRes.radiusSec}s)`,
        });
      }
    }

    return { ok: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    checks.push({
      id: stageId,
      label:
        stageId === "tlog-mtl"
          ? `MTL Mode Signed Ladder (${TLOG_MTL_SUITE})`
          : stageId === "tlog-roughtime"
            ? "External timestamp attestation"
            : "Transparency log verification (Clause 10 · beta)",
      ok: false,
      detail: msg,
    });
    return { ok: false, error: msg };
  }
}

/**
 * Verifies any `ecdlp.live` daily proof bundle, minimal direct offline proof bundle,
 * or Vault special-key bundle 100% locally in memory with ZERO network requests.
 */
export async function verifyOfflineBundleJson(
  rawText: string
): Promise<OfflineBundleVerificationReport> {
  const t0 = performance.now();
  const checks: OfflineBundleCheckStep[] = [];
  const trimmed = rawText.trim();

  if (!trimmed) {
    checks.push({
      id: "json",
      label: "Parse JSON bundle",
      ok: false,
      detail: "Input is empty. Paste a proof bundle JSON or upload a .json file.",
    });
    return failReport(t0, {}, checks, "No bundle JSON supplied.");
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch (err) {
    checks.push({
      id: "json",
      label: "Parse JSON bundle",
      ok: false,
      detail: err instanceof Error ? err.message : "Malformed JSON syntax.",
    });
    return failReport(t0, {}, checks, "Bundle is not valid JSON.");
  }

  if (!isRecord(parsed)) {
    checks.push({
      id: "json",
      label: "Parse JSON bundle",
      ok: false,
      detail: "Top-level JSON value must be an object.",
    });
    return failReport(t0, {}, checks, "Top-level bundle must be a JSON object.");
  }

  const schema = asString(parsed.schema);
  if (schema === SPECIAL_BUNDLE_SCHEMA) {
    return verifySpecialBundle(parsed, t0, checks);
  }
  if (schema === DAILY_BUNDLE_SCHEMA) {
    return verifyDailyCurveBundle(parsed, t0, checks);
  }

  checks.push({
    id: "schema",
    label: "Bundle schema",
    ok: false,
    detail: schema
      ? `Unsupported schema "${schema}". Expected "${DAILY_BUNDLE_SCHEMA}" or "${SPECIAL_BUNDLE_SCHEMA}".`
      : `Missing "schema" field. Expected "${DAILY_BUNDLE_SCHEMA}" or "${SPECIAL_BUNDLE_SCHEMA}".`,
  });
  return failReport(t0, { schema }, checks, "Unsupported or missing bundle schema.");
}

async function verifyDailyCurveBundle(
  bundle: Record<string, unknown>,
  t0: number,
  checks: OfflineBundleCheckStep[]
): Promise<OfflineBundleVerificationReport> {
  const drandObj = isRecord(bundle.drand) ? bundle.drand : null;
  const curveObj = isRecord(bundle.curve) ? bundle.curve : null;
  const proofObj = isRecord(bundle.proof) ? bundle.proof : null;
  const derivationObj = isRecord(bundle.derivation) ? bundle.derivation : null;

  const curveIdRaw = asString(curveObj?.id) ?? asString(proofObj?.curveId);
  const handleRaw = asString(proofObj?.handle);
  const rawBindingField = proofObj?.binding;
  const sigHexRaw = asString(proofObj?.signatureHex);
  const roundRaw = drandObj?.round;
  const round =
    typeof roundRaw === "number" && Number.isInteger(roundRaw) && roundRaw > 0 ? roundRaw : null;
  const randomnessHexRaw = asString(drandObj?.randomnessHex);
  const beaconSigHexRaw = asString(drandObj?.signatureHex);

  const isMinimalBilateral = proofObj?.id === undefined && bundle.canonicalUrl === undefined;

  if (!curveIdRaw || !isCurveId(curveIdRaw)) {
    checks.push({
      id: "schema",
      label: "Bundle fields & curve ID",
      ok: false,
      detail: curveIdRaw
        ? `Unknown curve ID "${curveIdRaw}".`
        : 'Missing "curve.id" (or "proof.curveId").',
    });
    return failReport(
      t0,
      { kind: "daily_curve", schema: DAILY_BUNDLE_SCHEMA, isMinimalBilateral },
      checks,
      "Unknown or missing curve ID."
    );
  }

  const curveId: CurveId = curveIdRaw;
  const meta = getCurveMeta(curveId);
  const prod = isBelowProductionLine(curveId);

  if (proofObj?.curveId !== undefined && asString(proofObj.curveId) !== curveId) {
    checks.push({
      id: "schema",
      label: "Bundle fields & curve ID",
      ok: false,
      detail: `curve.id ("${curveId}") disagrees with proof.curveId ("${String(proofObj.curveId)}").`,
    });
    return failReport(
      t0,
      {
        kind: "daily_curve",
        schema: DAILY_BUNDLE_SCHEMA,
        curveId,
        curveName: meta.displayName,
        isProductionCanary: prod,
        isMinimalBilateral,
      },
      checks,
      "Mismatched curve IDs inside bundle."
    );
  }

  if (!handleRaw || !validateHandle(handleRaw)) {
    checks.push({
      id: "schema",
      label: "Bundle fields & curve ID",
      ok: false,
      detail: handleRaw
        ? `Invalid solver handle "${handleRaw}" (must match ^[A-Za-z0-9_]{1,15}$).`
        : 'Missing "proof.handle".',
    });
    return failReport(
      t0,
      {
        kind: "daily_curve",
        schema: DAILY_BUNDLE_SCHEMA,
        curveId,
        curveName: meta.displayName,
        isProductionCanary: prod,
        isMinimalBilateral,
      },
      checks,
      "Missing or invalid solver handle."
    );
  }

  let binding: string | null = null;
  if (rawBindingField !== undefined && rawBindingField !== null && rawBindingField !== "") {
    if (typeof rawBindingField !== "string" || !validateBinding(rawBindingField.trim())) {
      checks.push({
        id: "schema",
        label: "Bundle fields & curve ID",
        ok: false,
        detail:
          'Invalid "proof.binding" (must match ^[A-Za-z0-9_-]{1,256}$).',
      });
      return failReport(
        t0,
        {
          kind: "daily_curve",
          schema: DAILY_BUNDLE_SCHEMA,
          curveId,
          curveName: meta.displayName,
          handle: handleRaw,
          isProductionCanary: prod,
          isMinimalBilateral,
        },
        checks,
        "Invalid optional identity binding field."
      );
    }
    binding = rawBindingField.trim();
  }

  if (!sigHexRaw || round === null || !randomnessHexRaw || !beaconSigHexRaw) {
    checks.push({
      id: "schema",
      label: "Bundle fields & curve ID",
      ok: false,
      detail:
        "Missing required fields: drand.round, drand.randomnessHex, drand.signatureHex, and proof.signatureHex are mandatory.",
    });
    return failReport(
      t0,
      {
        kind: "daily_curve",
        schema: DAILY_BUNDLE_SCHEMA,
        curveId,
        curveName: meta.displayName,
        round,
        handle: handleRaw,
        isProductionCanary: prod,
        isMinimalBilateral,
      },
      checks,
      "Required drand or proof fields are missing."
    );
  }

  checks.push({
    id: "schema",
    label: "Bundle schema & identifiers",
    ok: true,
    detail: `${DAILY_BUNDLE_SCHEMA} · ${meta.displayName} (${curveId}) · handle ${handleRaw}${isMinimalBilateral ? " · bilateral offline format" : ""}`,
  });

  // 2. drand quicknet pinned chain identity + daily anchor schedule
  const chainHashRaw = asString(drandObj?.chainHash);
  if (chainHashRaw && normalizeHex(chainHashRaw) !== DRAND_QUICKNET.chainHash) {
    checks.push({
      id: "drand-schedule",
      label: "drand quicknet schedule & chain pin",
      ok: false,
      detail: `drand.chainHash does not match pinned quicknet chain ${DRAND_QUICKNET.chainHash.slice(0, 12)}…`,
    });
    return failReport(
      t0,
      {
        kind: "daily_curve",
        schema: DAILY_BUNDLE_SCHEMA,
        curveId,
        curveName: meta.displayName,
        round,
        handle: handleRaw,
        isProductionCanary: prod,
        isMinimalBilateral,
      },
      checks,
      "Unrecognized drand chain hash."
    );
  }

  const groupPkRaw = asString(drandObj?.groupPublicKeyHex);
  if (groupPkRaw && normalizeHex(groupPkRaw) !== DRAND_QUICKNET.publicKeyHex) {
    checks.push({
      id: "drand-schedule",
      label: "drand quicknet schedule & chain pin",
      ok: false,
      detail: "drand.groupPublicKeyHex does not match pinned League of Entropy quicknet G2 key.",
    });
    return failReport(
      t0,
      {
        kind: "daily_curve",
        schema: DAILY_BUNDLE_SCHEMA,
        curveId,
        curveName: meta.displayName,
        round,
        handle: handleRaw,
        isProductionCanary: prod,
        isMinimalBilateral,
      },
      checks,
      "drand group public key mismatch."
    );
  }

  const anchor = roundToUtcDateAnchor(round);
  if (!anchor) {
    checks.push({
      id: "drand-schedule",
      label: "drand quicknet schedule & chain pin",
      ok: false,
      detail: `Round #${round} is not a valid 00:00 UTC daily anchor round (from ${DRAND_QUICKNET.minContestDate} onward).`,
    });
    return failReport(
      t0,
      {
        kind: "daily_curve",
        schema: DAILY_BUNDLE_SCHEMA,
        curveId,
        curveName: meta.displayName,
        round,
        handle: handleRaw,
        isProductionCanary: prod,
        isMinimalBilateral,
      },
      checks,
      "Round is not a valid 00:00 UTC daily anchor."
    );
  }

  const claimedDate = asString(drandObj?.utcDate);
  if (claimedDate && claimedDate !== anchor.utcDate) {
    checks.push({
      id: "drand-schedule",
      label: "drand quicknet schedule & chain pin",
      ok: false,
      detail: `drand.utcDate ("${claimedDate}") disagrees with round #${round} anchor date "${anchor.utcDate}".`,
    });
    return failReport(
      t0,
      {
        kind: "daily_curve",
        schema: DAILY_BUNDLE_SCHEMA,
        curveId,
        curveName: meta.displayName,
        round,
        utcDate: anchor.utcDate,
        handle: handleRaw,
        isProductionCanary: prod,
        isMinimalBilateral,
      },
      checks,
      "Anchor date does not match drand round."
    );
  }

  if (
    typeof drandObj?.beaconTimeSec === "number" &&
    drandObj.beaconTimeSec !== anchor.beaconTimeSec
  ) {
    checks.push({
      id: "drand-schedule",
      label: "drand quicknet schedule & chain pin",
      ok: false,
      detail: `drand.beaconTimeSec (${drandObj.beaconTimeSec}) disagrees with expected ${anchor.beaconTimeSec}.`,
    });
    return failReport(
      t0,
      {
        kind: "daily_curve",
        schema: DAILY_BUNDLE_SCHEMA,
        curveId,
        curveName: meta.displayName,
        round,
        utcDate: anchor.utcDate,
        handle: handleRaw,
        isProductionCanary: prod,
        isMinimalBilateral,
      },
      checks,
      "Beacon timestamp disagrees with round schedule."
    );
  }

  if (!isCurveActiveOnDate(curveId, anchor.utcDate)) {
    checks.push({
      id: "drand-schedule",
      label: "drand quicknet schedule & chain pin",
      ok: false,
      detail: `${meta.displayName} activates on ${meta.startDate} UTC and is inactive on ${anchor.utcDate} UTC.`,
    });
    return failReport(
      t0,
      {
        kind: "daily_curve",
        schema: DAILY_BUNDLE_SCHEMA,
        curveId,
        curveName: meta.displayName,
        round,
        utcDate: anchor.utcDate,
        handle: handleRaw,
        isProductionCanary: prod,
        isMinimalBilateral,
      },
      checks,
      "Curve was not active on the bundle anchor date."
    );
  }

  checks.push({
    id: "drand-schedule",
    label: "drand quicknet schedule & chain pin",
    ok: true,
    detail: `Round #${round} = ${anchor.utcDate} 00:00:00 UTC · pinned chain ${DRAND_QUICKNET.chainHash.slice(0, 12)}…`,
  });

  // 3. Local BLS12-381 pairing verification of the drand beacon
  const normRand = normalizeHex(randomnessHexRaw);
  const normBeaconSig = normalizeHex(beaconSigHexRaw);
  const blsOk = verifyDrandQuicknetBeacon(round, normRand, normBeaconSig);
  if (!blsOk) {
    checks.push({
      id: "drand-bls",
      label: "drand BLS12-381 pairing & SHA-256(sig)",
      ok: false,
      detail:
        "Beacon failed local BLS12-381 pairing check e(sig, G2) == e(H_G1(SHA-256(u64_be(round))), pk_G2) or randomness != SHA-256(sig).",
    });
    return failReport(
      t0,
      {
        kind: "daily_curve",
        schema: DAILY_BUNDLE_SCHEMA,
        curveId,
        curveName: meta.displayName,
        round,
        utcDate: anchor.utcDate,
        handle: handleRaw,
        isProductionCanary: prod,
        isMinimalBilateral,
      },
      checks,
      "drand BLS12-381 beacon signature failed local verification."
    );
  }

  checks.push({
    id: "drand-bls",
    label: "drand BLS12-381 pairing & SHA-256(sig)",
    ok: true,
    detail: `Verified locally against pinned League of Entropy G2 key (randomness ${normRand.slice(0, 14)}…)`,
  });

  // 4. Local RFC 9380 hash_to_curve re-derivation of daily target public key Q
  const expectedSpec = RFC9380_SPECS[curveId];
  if (derivationObj) {
    const claimedVer = asString(derivationObj.version);
    const claimedSuite = asString(derivationObj.suiteId);
    const claimedDst = asString(derivationObj.dst);
    const mismatchParts: string[] = [];
    if (claimedVer && claimedVer !== H2C_DERIVATION_VERSION) {
      mismatchParts.push(`version "${claimedVer}" != "${H2C_DERIVATION_VERSION}"`);
    }
    if (claimedSuite && claimedSuite !== expectedSpec.suiteId) {
      mismatchParts.push(`suiteId "${claimedSuite}" != "${expectedSpec.suiteId}"`);
    }
    if (claimedDst && claimedDst !== expectedSpec.dst) {
      mismatchParts.push(`dst mismatch`);
    }
    if (typeof derivationObj.L === "number" && derivationObj.L !== expectedSpec.L) {
      mismatchParts.push(`L=${derivationObj.L} != ${expectedSpec.L}`);
    }
    if (typeof derivationObj.zSigned === "number" && derivationObj.zSigned !== expectedSpec.zSigned) {
      mismatchParts.push(`Z=${derivationObj.zSigned} != ${expectedSpec.zSigned}`);
    }
    if (mismatchParts.length > 0) {
      checks.push({
        id: "nums-pubkey",
        label: "RFC 9380 NUMS public key re-derivation",
        ok: false,
        detail: `Derivation metadata disagrees with normative spec: ${mismatchParts.join("; ")}.`,
      });
      return failReport(
        t0,
        {
          kind: "daily_curve",
          schema: DAILY_BUNDLE_SCHEMA,
          curveId,
          curveName: meta.displayName,
          round,
          utcDate: anchor.utcDate,
          handle: handleRaw,
          isProductionCanary: prod,
          isMinimalBilateral,
        },
        checks,
        "RFC 9380 derivation suite metadata mismatch."
      );
    }
  }

  let derivedPk: DerivedPublicKey;
  try {
    derivedPk = derivePublicKey(curveId, round, normRand);
  } catch (err) {
    checks.push({
      id: "nums-pubkey",
      label: "RFC 9380 NUMS public key re-derivation",
      ok: false,
      detail: err instanceof Error ? err.message : "Failed to re-derive public key Q.",
    });
    return failReport(
      t0,
      {
        kind: "daily_curve",
        schema: DAILY_BUNDLE_SCHEMA,
        curveId,
        curveName: meta.displayName,
        round,
        utcDate: anchor.utcDate,
        handle: handleRaw,
        isProductionCanary: prod,
        isMinimalBilateral,
      },
      checks,
      "RFC 9380 public key derivation failed."
    );
  }

  const claimedPkObj = isRecord(curveObj?.derivedPublicKey) ? curveObj.derivedPublicKey : null;
  const claimedCompressed = asString(claimedPkObj?.compressedHex);
  if (claimedCompressed && normalizeHex(claimedCompressed) !== derivedPk.compressedHex) {
    checks.push({
      id: "nums-pubkey",
      label: "RFC 9380 NUMS public key re-derivation",
      ok: false,
      detail: `Bundle compressedHex (${normalizeHex(claimedCompressed)}) does not match locally derived Q (${derivedPk.compressedHex}).`,
    });
    return failReport(
      t0,
      {
        kind: "daily_curve",
        schema: DAILY_BUNDLE_SCHEMA,
        curveId,
        curveName: meta.displayName,
        round,
        utcDate: anchor.utcDate,
        handle: handleRaw,
        publicKeyCompressedHex: derivedPk.compressedHex,
        isProductionCanary: prod,
        isMinimalBilateral,
      },
      checks,
      "Bundle public key Q disagrees with RFC 9380 derivation."
    );
  }

  const claimedUncompressed = asString(claimedPkObj?.uncompressedHex);
  if (
    claimedUncompressed &&
    derivedPk.uncompressedHex &&
    normalizeHex(claimedUncompressed) !== derivedPk.uncompressedHex
  ) {
    checks.push({
      id: "nums-pubkey",
      label: "RFC 9380 NUMS public key re-derivation",
      ok: false,
      detail: "Bundle uncompressedHex does not match locally derived Q.",
    });
    return failReport(
      t0,
      {
        kind: "daily_curve",
        schema: DAILY_BUNDLE_SCHEMA,
        curveId,
        curveName: meta.displayName,
        round,
        utcDate: anchor.utcDate,
        handle: handleRaw,
        publicKeyCompressedHex: derivedPk.compressedHex,
        isProductionCanary: prod,
        isMinimalBilateral,
      },
      checks,
      "Bundle uncompressed public key disagrees with RFC 9380 derivation."
    );
  }

  checks.push({
    id: "nums-pubkey",
    label: "RFC 9380 NUMS public key re-derivation",
    ok: true,
    detail: `${expectedSpec.suiteId} (${expectedSpec.map}, Z=${expectedSpec.zSigned}) -> Q = ${derivedPk.compressedHex}`,
  });

  // 5. Canonical handle-bound message (with optional identity binding)
  const expectedMsg = canonicalMessage(curveId, round, handleRaw, binding);
  const claimedMsg = asString(proofObj?.canonicalMessage);
  if (claimedMsg && claimedMsg !== expectedMsg) {
    checks.push({
      id: "canonical-msg",
      label: binding ? "Canonical message (with identity binding)" : "Canonical handle-bound message",
      ok: false,
      detail: `proof.canonicalMessage ("${claimedMsg}") does not match expected "${expectedMsg}".`,
    });
    return failReport(
      t0,
      {
        kind: "daily_curve",
        schema: DAILY_BUNDLE_SCHEMA,
        curveId,
        curveName: meta.displayName,
        round,
        utcDate: anchor.utcDate,
        handle: handleRaw,
        binding,
        canonicalMessage: expectedMsg,
        publicKeyCompressedHex: derivedPk.compressedHex,
        isProductionCanary: prod,
        isMinimalBilateral,
      },
      checks,
      "Canonical signing message mismatch."
    );
  }

  checks.push({
    id: "canonical-msg",
    label: binding ? "Canonical message (with identity binding)" : "Canonical handle-bound message",
    ok: true,
    detail: expectedMsg,
  });

  // 6. Strict cryptographic signature verification (ECDSA low-s / EdDSA RFC 8032 / FourQ SchnorrQ)
  const verRes = await verifySignatureWithPublicKey(
    curveId,
    round,
    derivedPk,
    handleRaw,
    sigHexRaw,
    expectedMsg
  );
  const engine = engineDisplayLabel(verRes.verifiedBy);

  if (!verRes.valid) {
    checks.push({
      id: "signature",
      label: `Strict ${meta.sigScheme} signature`,
      ok: false,
      detail: verRes.error || "Cryptographic signature verification failed.",
    });
    return failReport(
      t0,
      {
        kind: "daily_curve",
        schema: DAILY_BUNDLE_SCHEMA,
        curveId,
        curveName: meta.displayName,
        round,
        utcDate: anchor.utcDate,
        handle: handleRaw,
        binding,
        canonicalMessage: expectedMsg,
        publicKeyCompressedHex: derivedPk.compressedHex,
        normalizedSignatureHex: verRes.normalizedSignatureHex || null,
        isProductionCanary: prod,
        isMinimalBilateral,
        engineLabel: engine,
      },
      checks,
      verRes.error || "Signature failed strict verification."
    );
  }

  checks.push({
    id: "signature",
    label: `Strict ${meta.sigScheme} signature`,
    ok: true,
    detail: `Valid canonical signature verified via ${engine} (${verRes.normalizedSignatureHex.length / 2}B)`,
  });

  // 7. Optional Clause 10 Transparency Log verification (SEAL snapshot + MTL Signed Ladder + Roughtime)
  const tlogCheck = verifyEmbeddedTransparencyLog(
    bundle.transparencyLog,
    {
      kind: "curve",
      curveId,
      round,
      handle: handleRaw,
      binding,
      publicKeyHex: derivedPk.compressedHex,
      signatureHex: verRes.normalizedSignatureHex,
    },
    anchor.utcDate,
    checks
  );
  if (!tlogCheck.ok) {
    return failReport(
      t0,
      {
        kind: "daily_curve",
        schema: DAILY_BUNDLE_SCHEMA,
        curveId,
        curveName: meta.displayName,
        round,
        utcDate: anchor.utcDate,
        handle: handleRaw,
        binding,
        canonicalMessage: expectedMsg,
        publicKeyCompressedHex: derivedPk.compressedHex,
        normalizedSignatureHex: verRes.normalizedSignatureHex,
        isProductionCanary: prod,
        isMinimalBilateral,
        engineLabel: engine,
      },
      checks,
      tlogCheck.error || "Transparency log verification failed."
    );
  }

  return {
    valid: true,
    kind: "daily_curve",
    schema: DAILY_BUNDLE_SCHEMA,
    curveId,
    curveName: meta.displayName,
    slug: null,
    vaultName: null,
    round,
    utcDate: anchor.utcDate,
    handle: handleRaw,
    binding,
    canonicalMessage: expectedMsg,
    publicKeyCompressedHex: derivedPk.compressedHex,
    normalizedSignatureHex: verRes.normalizedSignatureHex,
    isProductionCanary: prod,
    isMinimalBilateral,
    engineLabel: engine,
    elapsedMs: Math.max(1, Math.round(performance.now() - t0)),
    checks,
    summary: `Verified ${meta.displayName} proof for ${handleRaw}${binding ? " (with identity binding)" : ""} (${anchor.utcDate} UTC, round #${round}).`,
  };
}

async function verifySpecialBundle(
  bundle: Record<string, unknown>,
  t0: number,
  checks: OfflineBundleCheckStep[]
): Promise<OfflineBundleVerificationReport> {
  const specialObj = isRecord(bundle.specialKey) ? bundle.specialKey : null;
  const curveObj = isRecord(bundle.curve) ? bundle.curve : null;
  const proofObj = isRecord(bundle.proof) ? bundle.proof : null;

  const slugRaw = asString(specialObj?.slug) ?? asString(proofObj?.slug);
  const handleRaw = asString(proofObj?.handle);
  const rawBindingField = proofObj?.binding;
  const sigHexRaw = asString(proofObj?.signatureHex);
  const isMinimalBilateral = proofObj?.id === undefined && bundle.canonicalUrl === undefined;

  if (!slugRaw || !isSpecialKeySlug(slugRaw)) {
    checks.push({
      id: "schema",
      label: "Vault key identifier",
      ok: false,
      detail: slugRaw
        ? `Unknown Vault slug "${slugRaw}".`
        : 'Missing "specialKey.slug" (or "proof.slug").',
    });
    return failReport(
      t0,
      { kind: "vault_special", schema: SPECIAL_BUNDLE_SCHEMA, isProductionCanary: true, isMinimalBilateral },
      checks,
      "Unknown or missing Vault target slug."
    );
  }

  const slug: SpecialKeySlug = slugRaw;
  const spec = getSpecialKeySpec(slug);
  const meta = getCurveMeta(spec.curveId);

  const claimedCurveId = asString(curveObj?.id) ?? asString(proofObj?.curveId);
  if (claimedCurveId && claimedCurveId !== spec.curveId) {
    checks.push({
      id: "schema",
      label: "Vault key identifier",
      ok: false,
      detail: `Bundle curve "${claimedCurveId}" disagrees with pinned Vault curve "${spec.curveId}".`,
    });
    return failReport(
      t0,
      {
        kind: "vault_special",
        schema: SPECIAL_BUNDLE_SCHEMA,
        curveId: spec.curveId,
        curveName: meta.displayName,
        slug,
        vaultName: spec.name,
        isProductionCanary: true,
        isMinimalBilateral,
      },
      checks,
      "Vault curve ID mismatch."
    );
  }

  if (!handleRaw || !validateHandle(handleRaw) || !sigHexRaw) {
    checks.push({
      id: "schema",
      label: "Vault key identifier",
      ok: false,
      detail: "Missing or invalid proof.handle or proof.signatureHex.",
    });
    return failReport(
      t0,
      {
        kind: "vault_special",
        schema: SPECIAL_BUNDLE_SCHEMA,
        curveId: spec.curveId,
        curveName: meta.displayName,
        slug,
        vaultName: spec.name,
        handle: handleRaw,
        isProductionCanary: true,
        isMinimalBilateral,
      },
      checks,
      "Missing or invalid Vault proof fields."
    );
  }

  let binding: string | null = null;
  if (rawBindingField !== undefined && rawBindingField !== null && rawBindingField !== "") {
    if (typeof rawBindingField !== "string" || !validateBinding(rawBindingField.trim())) {
      checks.push({
        id: "schema",
        label: "Vault key identifier",
        ok: false,
        detail: 'Invalid "proof.binding" (must match ^[A-Za-z0-9_-]{1,256}$).',
      });
      return failReport(
        t0,
        {
          kind: "vault_special",
          schema: SPECIAL_BUNDLE_SCHEMA,
          curveId: spec.curveId,
          curveName: meta.displayName,
          slug,
          vaultName: spec.name,
          handle: handleRaw,
          isProductionCanary: true,
          isMinimalBilateral,
        },
        checks,
        "Invalid optional identity binding field."
      );
    }
    binding = rawBindingField.trim();
  }

  checks.push({
    id: "schema",
    label: "Vault bundle schema & target",
    ok: true,
    detail: `${SPECIAL_BUNDLE_SCHEMA} · ${spec.name} (${meta.displayName}) · handle ${handleRaw}`,
  });

  // 2. Pinned Vault canonical public key check
  const pinnedPk = parsePublicKeyHex(spec.curveId, spec.rawPublicKeyHex, 0);
  const curvePkObj = isRecord(curveObj?.publicKey) ? curveObj.publicKey : null;
  const claimedCompressed = asString(curvePkObj?.compressedHex);
  const claimedProofPk = asString(proofObj?.publicKeyHex);

  if (claimedCompressed && normalizeHex(claimedCompressed) !== pinnedPk.compressedHex) {
    checks.push({
      id: "vault-pubkey",
      label: "Pinned Vault public key",
      ok: false,
      detail: `curve.publicKey.compressedHex disagrees with pinned Vault key (${pinnedPk.compressedHex}).`,
    });
    return failReport(
      t0,
      {
        kind: "vault_special",
        schema: SPECIAL_BUNDLE_SCHEMA,
        curveId: spec.curveId,
        curveName: meta.displayName,
        slug,
        vaultName: spec.name,
        handle: handleRaw,
        publicKeyCompressedHex: pinnedPk.compressedHex,
        isProductionCanary: true,
        isMinimalBilateral,
      },
      checks,
      "Vault public key does not match pinned target."
    );
  }

  if (claimedProofPk) {
    let parsedClaimed: DerivedPublicKey;
    try {
      parsedClaimed = parsePublicKeyHex(spec.curveId, claimedProofPk, 0);
    } catch {
      checks.push({
        id: "vault-pubkey",
        label: "Pinned Vault public key",
        ok: false,
        detail: "proof.publicKeyHex is not a valid public key encoding for this curve.",
      });
      return failReport(
        t0,
        {
          kind: "vault_special",
          schema: SPECIAL_BUNDLE_SCHEMA,
          curveId: spec.curveId,
          curveName: meta.displayName,
          slug,
          vaultName: spec.name,
          handle: handleRaw,
          publicKeyCompressedHex: pinnedPk.compressedHex,
          isProductionCanary: true,
          isMinimalBilateral,
        },
        checks,
        "Invalid Vault public key encoding in bundle."
      );
    }
    if (parsedClaimed.compressedHex !== pinnedPk.compressedHex) {
      checks.push({
        id: "vault-pubkey",
        label: "Pinned Vault public key",
        ok: false,
        detail: `proof.publicKeyHex disagrees with pinned Vault key (${pinnedPk.compressedHex}).`,
      });
      return failReport(
        t0,
        {
          kind: "vault_special",
          schema: SPECIAL_BUNDLE_SCHEMA,
          curveId: spec.curveId,
          curveName: meta.displayName,
          slug,
          vaultName: spec.name,
          handle: handleRaw,
          publicKeyCompressedHex: pinnedPk.compressedHex,
          isProductionCanary: true,
          isMinimalBilateral,
        },
        checks,
        "Vault public key does not match pinned target."
      );
    }
  }

  checks.push({
    id: "vault-pubkey",
    label: "Pinned Vault public key",
    ok: true,
    detail: `Matches pinned canonical target ${pinnedPk.compressedHex.slice(0, 22)}…`,
  });

  // 3. Canonical Vault signing message (with optional identity binding)
  const expectedMsg = specialCanonicalMessage(slug, handleRaw, binding);
  const claimedMsg = asString(proofObj?.canonicalMessage);
  if (claimedMsg && claimedMsg !== expectedMsg) {
    checks.push({
      id: "canonical-msg",
      label: binding ? "Canonical Vault message (with identity binding)" : "Canonical Vault message",
      ok: false,
      detail: `proof.canonicalMessage ("${claimedMsg}") does not match expected "${expectedMsg}".`,
    });
    return failReport(
      t0,
      {
        kind: "vault_special",
        schema: SPECIAL_BUNDLE_SCHEMA,
        curveId: spec.curveId,
        curveName: meta.displayName,
        slug,
        vaultName: spec.name,
        handle: handleRaw,
        binding,
        canonicalMessage: expectedMsg,
        publicKeyCompressedHex: pinnedPk.compressedHex,
        isProductionCanary: true,
        isMinimalBilateral,
      },
      checks,
      "Vault canonical signing message mismatch."
    );
  }

  checks.push({
    id: "canonical-msg",
    label: binding ? "Canonical Vault message (with identity binding)" : "Canonical Vault message",
    ok: true,
    detail: expectedMsg,
  });

  // 4. Strict signature verification against pinned Vault public key
  const verRes = await verifySignatureWithPublicKey(
    spec.curveId,
    0,
    pinnedPk,
    handleRaw,
    sigHexRaw,
    expectedMsg
  );
  const engine = engineDisplayLabel(verRes.verifiedBy);

  if (!verRes.valid) {
    checks.push({
      id: "signature",
      label: `Strict ${meta.sigScheme} signature`,
      ok: false,
      detail: verRes.error || "Cryptographic signature verification failed.",
    });
    return failReport(
      t0,
      {
        kind: "vault_special",
        schema: SPECIAL_BUNDLE_SCHEMA,
        curveId: spec.curveId,
        curveName: meta.displayName,
        slug,
        vaultName: spec.name,
        handle: handleRaw,
        binding,
        canonicalMessage: expectedMsg,
        publicKeyCompressedHex: pinnedPk.compressedHex,
        normalizedSignatureHex: verRes.normalizedSignatureHex || null,
        isProductionCanary: true,
        isMinimalBilateral,
        engineLabel: engine,
      },
      checks,
      verRes.error || "Vault signature failed strict verification."
    );
  }

  checks.push({
    id: "signature",
    label: `Strict ${meta.sigScheme} signature`,
    ok: true,
    detail: `Valid canonical Vault signature verified via ${engine}`,
  });

  // 5. Optional Clause 10 Transparency Log verification (SEAL snapshot + MTL Signed Ladder + Roughtime)
  const tlogCheck = verifyEmbeddedTransparencyLog(
    bundle.transparencyLog,
    {
      kind: "special",
      specialSlug: slug,
      handle: handleRaw,
      binding,
      publicKeyHex: pinnedPk.compressedHex,
      signatureHex: verRes.normalizedSignatureHex,
    },
    null,
    checks
  );
  if (!tlogCheck.ok) {
    return failReport(
      t0,
      {
        kind: "vault_special",
        schema: SPECIAL_BUNDLE_SCHEMA,
        curveId: spec.curveId,
        curveName: meta.displayName,
        slug,
        vaultName: spec.name,
        handle: handleRaw,
        binding,
        canonicalMessage: expectedMsg,
        publicKeyCompressedHex: pinnedPk.compressedHex,
        normalizedSignatureHex: verRes.normalizedSignatureHex,
        isProductionCanary: true,
        isMinimalBilateral,
        engineLabel: engine,
      },
      checks,
      tlogCheck.error || "Vault transparency log verification failed."
    );
  }

  return {
    valid: true,
    kind: "vault_special",
    schema: SPECIAL_BUNDLE_SCHEMA,
    curveId: spec.curveId,
    curveName: meta.displayName,
    slug,
    vaultName: spec.name,
    round: null,
    utcDate: null,
    handle: handleRaw,
    binding,
    canonicalMessage: expectedMsg,
    publicKeyCompressedHex: pinnedPk.compressedHex,
    normalizedSignatureHex: verRes.normalizedSignatureHex,
    isProductionCanary: true,
    isMinimalBilateral,
    engineLabel: engine,
    elapsedMs: Math.max(1, Math.round(performance.now() - t0)),
    checks,
    summary: `Verified Vault signature for ${spec.name} (${meta.displayName}) by ${handleRaw}${binding ? " (with identity binding)" : ""}.`,
  };
}
