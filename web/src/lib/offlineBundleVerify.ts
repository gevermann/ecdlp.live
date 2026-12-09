import {
  canonicalMessage,
  DRAND_QUICKNET,
  getCurveMeta,
  H2C_DERIVATION_VERSION,
  isBelowProductionLine,
  isCurveActiveOnDate,
  isCurveId,
  RFC9380_SPECS,
  roundToUtcDateAnchor,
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
  specialCanonicalMessage,
  type SpecialKeySlug,
} from "@worker/specialKeys";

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

/**
 * Verifies any `ecdlp.live` daily proof bundle, minimal bilateral NDA proof bundle,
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

  // 5. Canonical handle-bound message
  const expectedMsg = canonicalMessage(curveId, round, handleRaw);
  const claimedMsg = asString(proofObj?.canonicalMessage);
  if (claimedMsg && claimedMsg !== expectedMsg) {
    checks.push({
      id: "canonical-msg",
      label: "Canonical handle-bound message",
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
    label: "Canonical handle-bound message",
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
    canonicalMessage: expectedMsg,
    publicKeyCompressedHex: derivedPk.compressedHex,
    normalizedSignatureHex: verRes.normalizedSignatureHex,
    isProductionCanary: prod,
    isMinimalBilateral,
    engineLabel: engine,
    elapsedMs: Math.max(1, Math.round(performance.now() - t0)),
    checks,
    summary: `Verified ${meta.displayName} proof for ${handleRaw} (${anchor.utcDate} UTC, round #${round}) locally with zero network requests.`,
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

  // 3. Canonical Vault signing message
  const expectedMsg = specialCanonicalMessage(slug, handleRaw);
  const claimedMsg = asString(proofObj?.canonicalMessage);
  if (claimedMsg && claimedMsg !== expectedMsg) {
    checks.push({
      id: "canonical-msg",
      label: "Canonical Vault message",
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
    label: "Canonical Vault message",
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
    canonicalMessage: expectedMsg,
    publicKeyCompressedHex: pinnedPk.compressedHex,
    normalizedSignatureHex: verRes.normalizedSignatureHex,
    isProductionCanary: true,
    isMinimalBilateral,
    engineLabel: engine,
    elapsedMs: Math.max(1, Math.round(performance.now() - t0)),
    checks,
    summary: `Verified Vault signature for ${spec.name} (${meta.displayName}) by ${handleRaw} locally with zero network requests.`,
  };
}
