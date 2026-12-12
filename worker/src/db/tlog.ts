/**
 * D1 Persistence & Checkpoint Sealing Engine for ecdlp.live Clause 10 (Beta)
 * (Bucketized SEAL Public Snapshots + MTL Mode Signed Ladders + Curve-Bucket
 * Salted Quarantine Commitments + Optional External Timestamp Attestations).
 */
import {
  ALL_CURVES,
  dailyAnchorForDate,
  DRAND_QUICKNET,
  isCurveId,
  todayUtcDate,
  type CurveId,
} from "../curves";
import { SPECIAL_KEYS, isSpecialKeySlug, type SpecialKeySlug } from "../specialKeys";
import {
  bytesToHex,
  computeBucketHead,
  computeDayHead,
  computePublicProofContentHash,
  computePublicSnapshot,
  computeQuarantineCommitment,
  computeVaultHead,
  concatBytes,
  dailyBucketKey,
  decodeBucketLeaf,
  decodeMtlLadder,
  decodeMtlSignedLadder,
  deriveRoughtimeNonceForLadder,
  encodeLandmarkMessage,
  encodeMtlCondensedSignature,
  encodeMtlLadder,
  encodeMtlSignedLadder,
  encodePublicBucketLeaf,
  encodeQuarantineBucketLeaf,
  generateQuarantineRandomizerHex,
  hexToBytes,
  landmarkSlotForTime,
  mtlAppendLeafToNodeSet,
  mtlBuildAuthPath,
  mtlExtractLadder,
  mtlHashLeaf,
  mtlNodeKey,
  mtlSignLadder,
  TLOG_LEAF_TYPE_PUBLIC,
  TLOG_LEAF_TYPE_QUARANTINE,
  TLOG_MTL_N_BYTES,
  TLOG_MTL_SUITE,
  TLOG_PROTOCOL_ID,
  TLOG_TAPERED_PHASES,
  vaultBucketKey,
  type CanonicalLeafProofInput,
  type DecodedBucketLeaf,
  type LandmarkRecord,
  type MtlKeypair,
} from "../transparencyLog";
import {
  buildRoughtimeRequestPacket,
  KNOWN_ROUGHTIME_SERVERS,
  readRoughtimePacketDeclaredLength,
  verifyRoughtimeResponsePacket,
  type RoughtimeServerConfig,
  type VerifiedRoughtimeReceipt,
} from "../roughtime";
import { isUniqueConstraintError, type DbClient } from "./types";

async function queryRoughtimeTcpWorker(params: {
  server: RoughtimeServerConfig;
  nonce32B: Uint8Array;
  timeoutMs?: number;
}): Promise<{
  requestPacket: Uint8Array;
  responsePacket: Uint8Array;
  verified: VerifiedRoughtimeReceipt;
} | null> {
  if (params.server.protocol !== "tcp") return null;
  const serverPublicKey32B = hexToBytes(params.server.publicKeyHex);
  const requestPacket = buildRoughtimeRequestPacket({
    nonce32B: params.nonce32B,
    serverPublicKey: serverPublicKey32B,
  });

  const timeoutMs = params.timeoutMs ?? 2000;
  try {
    const cfSocketsMod = await import("cloudflare:sockets");
    const socket = cfSocketsMod.connect({ hostname: params.server.host, port: params.server.port });
    const timer = new Promise<null>((resolve) => setTimeout(() => resolve(null), timeoutMs));

    const exchange = (async () => {
      const writer = socket.writable.getWriter();
      await writer.write(requestPacket);
      writer.releaseLock();

      const reader = socket.readable.getReader();
      const chunks: Uint8Array[] = [];
      let total = 0;
      let expectedTotal: number | null = null;
      while (total < 16_384) {
        const { value, done } = await reader.read();
        if (done) break;
        if (value && value.length > 0) {
          chunks.push(value);
          total += value.length;
          if (expectedTotal === null && total >= 12) {
            expectedTotal = readRoughtimePacketDeclaredLength(concatBytes(...chunks));
            if (expectedTotal === null) break;
          }
          if (expectedTotal !== null && total >= expectedTotal) break;
        }
      }
      reader.releaseLock();
      await socket.close().catch(() => {});
      if (chunks.length === 0) return null;
      const responsePacket = concatBytes(...chunks);
      const verified = verifyRoughtimeResponsePacket({
        requestPacket,
        responsePacket,
        expectedNonce32B: params.nonce32B,
        serverPublicKey32B,
      });
      if (!verified.valid) return null;
      return { requestPacket, responsePacket, verified };
    })();

    const raced = await Promise.race([exchange, timer]);
    if (!raced) {
      await socket.close().catch(() => {});
    }
    return raced;
  } catch {
    return null;
  }
}

const ZERO_32_HEX = "00".repeat(32);

export function isMissingTlogTableError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return msg.includes("no such table: tlog_");
}

export interface TlogLeafRow {
  id: number;
  bucket_key: string;
  scope: "curve" | "vault";
  utc_date: string | null;
  target_id: string;
  round: number | null;
  leaf_index: number;
  leaf_type: number;
  is_final: number;
  received_at_ms: number;
  solve_ms: number;
  content_hash_hex: string;
  binding_hash_hex: string;
  quarantine_origin_leaf_index: number | null;
  quarantine_origin_commitment_hex: string | null;
  leaf_hex: string;
  submission_id: number | null;
  special_submission_id: number | null;
  pending_id: number | null;
  sealed_landmark_index: number | null;
  created_at_ms: number;
}

export interface TlogDayHeadEntry {
  utcDate: string;
  drandRound: number;
  dayLeafCount: number;
  dayHeadHex: string;
}

export interface TlogLandmarkRow {
  landmark_index: number;
  slot_key: string;
  sealed_at_ms: number;
  drand_round: number;
  drand_randomness_hex: string;
  drand_signature_hex: string;
  pub_snapshot_hex: string;
  vault_head_hex: string;
  day_heads_json: string;
  total_leaf_count: number;
  day_count: number;
  prev_roughtime_srep_sha256_hex: string;
  landmark_message_hex: string;
  mtl_sid_hex: string;
  mtl_randomizer_hex: string;
  mtl_leaf_hash_hex: string;
  mtl_ladder_hex: string;
  mtl_signature_hex: string;
  mtl_signed_ladder_hex: string;
  mtl_public_key_hex: string;
}

export interface TlogRoughtimeAnchorRow {
  id: number;
  landmark_index: number;
  server_name: string;
  server_public_key_hex: string;
  midpoint_sec: number;
  radius_sec: number;
  srep_sha256_hex: string;
  request_packet_hex: string;
  response_packet_hex: string;
  anchored_at_ms: number;
}

export interface AppendedPublicLeafResult {
  bucketKey: string;
  leafIndex: number;
  contentHashHex: string;
  bindingHashHex: string;
  leafHex: string;
  quarantineOrigin: {
    quarantineLeafIndex: number;
    commitmentHex: string;
  } | null;
}

export interface AppendedQuarantineLeafResult {
  bucketKey: string;
  leafIndex: number;
  commitmentHex: string;
  randomizerHex: string;
  leafHex: string;
}

/**
 * Appends a public proof leaf (`0x01`) sequentially to its contest bucket
 * (`curve:YYYY-MM-DD:<curve_id>` or `vault:<slug>`). If promoted from HTTP 202
 * quarantine (`pendingId` supplied), links the new leaf back to its original
 * salted `0x02` commitment leaf in the same bucket.
 */
export async function appendPublicTlogLeaf(
  db: DbClient,
  params: {
    proofInput: CanonicalLeafProofInput;
    utcDate: string | null;
    receivedAtMs: number;
    solveMs: number;
    submissionId?: number | null;
    specialSubmissionId?: number | null;
    pendingId?: number | null;
    nowMs?: number;
  }
): Promise<AppendedPublicLeafResult | null> {
  const scope = params.proofInput.kind === "curve" ? "curve" : "vault";
  const targetId =
    params.proofInput.kind === "curve"
      ? params.proofInput.curveId
      : params.proofInput.specialSlug;
  const bucketKey =
    params.proofInput.kind === "curve"
      ? dailyBucketKey(params.utcDate ?? "", params.proofInput.curveId)
      : vaultBucketKey(params.proofInput.specialSlug);
  const round = params.proofInput.kind === "curve" ? params.proofInput.round : null;
  const contentHash = computePublicProofContentHash(params.proofInput);
  const contentHashHex = bytesToHex(contentHash);
  const nowMs = params.nowMs ?? Date.now();

  try {
    let quarantineOrigin: { quarantineLeafIndex: number; commitmentHex: string } | null = null;
    if (params.pendingId) {
      const opening = await db
        .prepare(
          `SELECT leaf_index, commitment_hex FROM tlog_quarantine_openings WHERE pending_id = ?`
        )
        .bind(params.pendingId)
        .first<{ leaf_index: number; commitment_hex: string }>();
      if (opening) {
        quarantineOrigin = {
          quarantineLeafIndex: Number(opening.leaf_index),
          commitmentHex: opening.commitment_hex,
        };
      }
    }

    for (let attempt = 0; attempt < 5; attempt++) {
      const maxRow = await db
        .prepare(`SELECT MAX(leaf_index) AS max_idx FROM tlog_leaves WHERE bucket_key = ?`)
        .bind(bucketKey)
        .first<{ max_idx: number | null }>();
      const leafIndex = maxRow && maxRow.max_idx !== null ? Number(maxRow.max_idx) + 1 : 0;

      const leafBytes = encodePublicBucketLeaf({
        leafIndex,
        isFinal: false,
        receivedAtMs: params.receivedAtMs,
        solveMs: params.solveMs,
        contentHash32B: contentHash,
        binding: params.proofInput.binding ?? null,
        quarantineOrigin: quarantineOrigin
          ? {
              quarantineLeafIndex: quarantineOrigin.quarantineLeafIndex,
              commitment32B: hexToBytes(quarantineOrigin.commitmentHex),
            }
          : null,
      });
      const leafHex = bytesToHex(leafBytes);
      const decoded = decodeBucketLeaf(leafBytes);
      const bindingHashHex =
        decoded.leafType === TLOG_LEAF_TYPE_PUBLIC ? decoded.bindingHashHex : ZERO_32_HEX;

      try {
        await db
          .prepare(
            `INSERT INTO tlog_leaves (
               bucket_key, scope, utc_date, target_id, round, leaf_index, leaf_type, is_final,
               received_at_ms, solve_ms, content_hash_hex, binding_hash_hex,
               quarantine_origin_leaf_index, quarantine_origin_commitment_hex,
               leaf_hex, submission_id, special_submission_id, pending_id, created_at_ms
             ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)`
          )
          .bind(
            bucketKey,
            scope,
            params.utcDate,
            targetId,
            round,
            leafIndex,
            TLOG_LEAF_TYPE_PUBLIC,
            Math.max(0, Math.floor(params.receivedAtMs)),
            Math.max(0, Math.floor(params.solveMs)),
            contentHashHex,
            bindingHashHex,
            quarantineOrigin?.quarantineLeafIndex ?? null,
            quarantineOrigin?.commitmentHex ?? null,
            leafHex,
            params.submissionId ?? null,
            params.specialSubmissionId ?? null,
            Math.max(0, Math.floor(nowMs))
          )
          .run();

        return {
          bucketKey,
          leafIndex,
          contentHashHex,
          bindingHashHex,
          leafHex,
          quarantineOrigin,
        };
      } catch (err) {
        if (isUniqueConstraintError(err) && attempt < 4) {
          // Check if the exact submission was already logged idempotently
          if (params.submissionId) {
            const existing = await db
              .prepare(`SELECT * FROM tlog_leaves WHERE submission_id = ?`)
              .bind(params.submissionId)
              .first<TlogLeafRow>();
            if (existing) {
              return {
                bucketKey: existing.bucket_key,
                leafIndex: Number(existing.leaf_index),
                contentHashHex: existing.content_hash_hex,
                bindingHashHex: existing.binding_hash_hex,
                leafHex: existing.leaf_hex,
                quarantineOrigin:
                  existing.quarantine_origin_leaf_index !== null &&
                  existing.quarantine_origin_commitment_hex
                    ? {
                        quarantineLeafIndex: Number(existing.quarantine_origin_leaf_index),
                        commitmentHex: existing.quarantine_origin_commitment_hex,
                      }
                    : null,
              };
            }
          }
          continue;
        }
        throw err;
      }
    }
    throw new Error(`Exceeded retries assigning leaf_index in bucket ${bucketKey}`);
  } catch (err) {
    if (isMissingTlogTableError(err)) return null;
    throw err;
  }
}

/**
 * Appends a salted hiding quarantine commitment leaf (`0x02`) into the curve's
 * or Vault key's own bucket on `HTTP 202` receipt, hiding handle, signature,
 * and proof contents while locking exact arrival order and `solve_ms`.
 */
export async function appendQuarantineTlogLeaf(
  db: DbClient,
  params: {
    proofInput: CanonicalLeafProofInput;
    utcDate: string | null;
    receivedAtMs: number;
    solveMs: number;
    pendingId: number;
    randomizerHex?: string; // optional deterministic override for tests
    nowMs?: number;
  }
): Promise<AppendedQuarantineLeafResult | null> {
  const scope = params.proofInput.kind === "curve" ? "curve" : "vault";
  const targetId =
    params.proofInput.kind === "curve"
      ? params.proofInput.curveId
      : params.proofInput.specialSlug;
  const bucketKey =
    params.proofInput.kind === "curve"
      ? dailyBucketKey(params.utcDate ?? "", params.proofInput.curveId)
      : vaultBucketKey(params.proofInput.specialSlug);
  const round = params.proofInput.kind === "curve" ? params.proofInput.round : null;
  const randomizerHex = (params.randomizerHex ?? generateQuarantineRandomizerHex()).toLowerCase();
  const commitment = computeQuarantineCommitment(hexToBytes(randomizerHex), params.proofInput);
  const commitmentHex = bytesToHex(commitment);
  const nowMs = params.nowMs ?? Date.now();

  try {
    for (let attempt = 0; attempt < 5; attempt++) {
      const maxRow = await db
        .prepare(`SELECT MAX(leaf_index) AS max_idx FROM tlog_leaves WHERE bucket_key = ?`)
        .bind(bucketKey)
        .first<{ max_idx: number | null }>();
      const leafIndex = maxRow && maxRow.max_idx !== null ? Number(maxRow.max_idx) + 1 : 0;

      const leafBytes = encodeQuarantineBucketLeaf({
        leafIndex,
        isFinal: false,
        receivedAtMs: params.receivedAtMs,
        solveMs: params.solveMs,
        commitment32B: commitment,
      });
      const leafHex = bytesToHex(leafBytes);

      try {
        await db.batch([
          db
            .prepare(
              `INSERT INTO tlog_leaves (
                 bucket_key, scope, utc_date, target_id, round, leaf_index, leaf_type, is_final,
                 received_at_ms, solve_ms, content_hash_hex, binding_hash_hex,
                 quarantine_origin_leaf_index, quarantine_origin_commitment_hex,
                 leaf_hex, submission_id, special_submission_id, pending_id, created_at_ms
               ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, NULL, NULL, ?, NULL, NULL, ?, ?)`
            )
            .bind(
              bucketKey,
              scope,
              params.utcDate,
              targetId,
              round,
              leafIndex,
              TLOG_LEAF_TYPE_QUARANTINE,
              Math.max(0, Math.floor(params.receivedAtMs)),
              Math.max(0, Math.floor(params.solveMs)),
              commitmentHex,
              ZERO_32_HEX,
              leafHex,
              params.pendingId,
              Math.max(0, Math.floor(nowMs))
            ),
          db
            .prepare(
              `INSERT INTO tlog_quarantine_openings (
                 pending_id, bucket_key, leaf_index, commitment_hex, randomizer_hex, created_at_ms
               ) VALUES (?, ?, ?, ?, ?, ?)`
            )
            .bind(
              params.pendingId,
              bucketKey,
              leafIndex,
              commitmentHex,
              randomizerHex,
              Math.max(0, Math.floor(nowMs))
            ),
        ]);

        return {
          bucketKey,
          leafIndex,
          commitmentHex,
          randomizerHex,
          leafHex,
        };
      } catch (err) {
        if (isUniqueConstraintError(err) && attempt < 4) continue;
        throw err;
      }
    }
    throw new Error(`Exceeded retries assigning quarantine leaf_index in bucket ${bucketKey}`);
  } catch (err) {
    if (isMissingTlogTableError(err)) return null;
    throw err;
  }
}

export async function getQuarantineOpeningForPending(
  db: DbClient,
  pendingId: number
): Promise<{
  bucketKey: string;
  leafIndex: number;
  commitmentHex: string;
  randomizerHex: string;
  sealedLandmarkIndex: number | null;
} | null> {
  try {
    const row = await db
      .prepare(
        `SELECT o.bucket_key, o.leaf_index, o.commitment_hex, o.randomizer_hex,
                l.sealed_landmark_index
         FROM tlog_quarantine_openings o
         LEFT JOIN tlog_leaves l ON l.pending_id = o.pending_id
         WHERE o.pending_id = ?`
      )
      .bind(pendingId)
      .first<{
        bucket_key: string;
        leaf_index: number;
        commitment_hex: string;
        randomizer_hex: string;
        sealed_landmark_index: number | null;
      }>();
    if (!row) return null;
    return {
      bucketKey: row.bucket_key,
      leafIndex: Number(row.leaf_index),
      commitmentHex: row.commitment_hex,
      randomizerHex: row.randomizer_hex,
      sealedLandmarkIndex:
        row.sealed_landmark_index !== null ? Number(row.sealed_landmark_index) : null,
    };
  } catch (err) {
    if (isMissingTlogTableError(err)) return null;
    throw err;
  }
}

// ---------------------------------------------------------------------------
// Specialized SEAL Snapshot Computation over D1 Bucket Runs
// ---------------------------------------------------------------------------

export interface ComputedSealSnapshot {
  totalLeafCount: number;
  dayCount: number;
  vaultLeafCount: number;
  vaultHeadHex: string;
  vaultBucketHeads: Array<{ slug: SpecialKeySlug; bucketKey: string; leafCount: number; headHex: string }>;
  dayHeads: TlogDayHeadEntry[];
  dayBucketsByDate: Map<
    string,
    Array<{ curveId: CurveId; bucketKey: string; leafCount: number; headHex: string }>
  >;
  pubSnapshotHex: string;
}

/**
 * Recomputes the canonical Bucketized SEAL Public Snapshot across all leaves
 * matching the supplied filter (`maxLeafId` when sealing, or `sealedLandmarkIndex`
 * when reproducing an archived Landmark).
 */
export async function computeSealSnapshotFromDb(
  db: DbClient,
  filter: { maxLeafId?: number; maxLandmarkIndex?: number } = {}
): Promise<ComputedSealSnapshot> {
  let rows: TlogLeafRow[] = [];
  if (filter.maxLandmarkIndex !== undefined) {
    const res = await db
      .prepare(
        `SELECT * FROM tlog_leaves
         WHERE sealed_landmark_index IS NOT NULL AND sealed_landmark_index <= ?
         ORDER BY bucket_key ASC, leaf_index ASC`
      )
      .bind(filter.maxLandmarkIndex)
      .all<TlogLeafRow>();
    rows = res.results ?? [];
  } else if (filter.maxLeafId !== undefined) {
    const res = await db
      .prepare(
        `SELECT * FROM tlog_leaves
         WHERE id <= ?
         ORDER BY bucket_key ASC, leaf_index ASC`
      )
      .bind(filter.maxLeafId)
      .all<TlogLeafRow>();
    rows = res.results ?? [];
  } else {
    const res = await db
      .prepare(`SELECT * FROM tlog_leaves ORDER BY bucket_key ASC, leaf_index ASC`)
      .all<TlogLeafRow>();
    rows = res.results ?? [];
  }

  const byBucket = new Map<string, Uint8Array[]>();
  const activeDatesSet = new Set<string>();
  let totalLeafCount = 0;

  for (const r of rows) {
    totalLeafCount++;
    const arr = byBucket.get(r.bucket_key) ?? [];
    arr.push(hexToBytes(r.leaf_hex));
    byBucket.set(r.bucket_key, arr);
    if (r.scope === "curve" && r.utc_date) {
      activeDatesSet.add(r.utc_date);
    }
  }

  // Vault head across all SPECIAL_KEYS in canonical order
  let vaultLeafCount = 0;
  const vaultBucketHeadBytes: Uint8Array[] = [];
  const vaultBucketHeads: ComputedSealSnapshot["vaultBucketHeads"] = [];
  for (const spec of SPECIAL_KEYS) {
    const key = vaultBucketKey(spec.slug);
    const leaves = byBucket.get(key) ?? [];
    vaultLeafCount += leaves.length;
    const head = computeBucketHead(key, leaves);
    vaultBucketHeadBytes.push(head);
    vaultBucketHeads.push({
      slug: spec.slug,
      bucketKey: key,
      leafCount: leaves.length,
      headHex: bytesToHex(head),
    });
  }
  const vaultHeadBytes = computeVaultHead({
    vaultLeafCount,
    vaultBucketHeads: vaultBucketHeadBytes,
  });

  // Active daily snapshots sorted ascending by utcDate
  const activeDates = [...activeDatesSet].sort();
  const dayHeads: TlogDayHeadEntry[] = [];
  const dayHeadBytesList: Uint8Array[] = [];
  const dayBucketsByDate = new Map<
    string,
    Array<{ curveId: CurveId; bucketKey: string; leafCount: number; headHex: string }>
  >();

  for (const utcDate of activeDates) {
    const anchor = dailyAnchorForDate(utcDate);
    let dayLeafCount = 0;
    const bucketHeadBytesList: Uint8Array[] = [];
    const bucketSummaries: Array<{
      curveId: CurveId;
      bucketKey: string;
      leafCount: number;
      headHex: string;
    }> = [];

    for (const meta of ALL_CURVES) {
      const key = dailyBucketKey(utcDate, meta.id);
      const leaves = byBucket.get(key) ?? [];
      dayLeafCount += leaves.length;
      const head = computeBucketHead(key, leaves);
      bucketHeadBytesList.push(head);
      bucketSummaries.push({
        curveId: meta.id,
        bucketKey: key,
        leafCount: leaves.length,
        headHex: bytesToHex(head),
      });
    }

    const dayHeadBytes = computeDayHead({
      utcDate,
      drandRound: anchor.round,
      dayLeafCount,
      bucketHeads: bucketHeadBytesList,
    });
    dayHeadBytesList.push(dayHeadBytes);
    dayBucketsByDate.set(utcDate, bucketSummaries);
    dayHeads.push({
      utcDate,
      drandRound: anchor.round,
      dayLeafCount,
      dayHeadHex: bytesToHex(dayHeadBytes),
    });
  }

  const pubSnapshotBytes = computePublicSnapshot({
    dayCount: activeDates.length,
    totalLeafCount,
    vaultHead: vaultHeadBytes,
    dayHeads: dayHeadBytesList,
  });

  return {
    totalLeafCount,
    dayCount: activeDates.length,
    vaultLeafCount,
    vaultHeadHex: bytesToHex(vaultHeadBytes),
    vaultBucketHeads,
    dayHeads,
    dayBucketsByDate,
    pubSnapshotHex: bytesToHex(pubSnapshotBytes),
  };
}

// ---------------------------------------------------------------------------
// Landmark Sealing (MTL Mode Signed Ladder + Optional RFC 10049 TCP Roughtime)
// ---------------------------------------------------------------------------

export interface SealLandmarkOptions {
  keypair: MtlKeypair;
  drandBeacon: {
    round: number;
    randomnessHex: string;
    signatureHex: string;
  };
  nowMs?: number;
  respectSchedule?: boolean;
  forceIfEmpty?: boolean;
  mtlRandomizerHex?: string; // optional deterministic override for tests
  roughtimeServers?: readonly RoughtimeServerConfig[];
  enableTcpRoughtime?: boolean;
}

export type SealLandmarkResult =
  | {
      status: "sealed";
      landmarkIndex: number;
      slotKey: string;
      sealedLeafCount: number;
      totalLeafCount: number;
      pubSnapshotHex: string;
      signedLadderHex: string;
      roughtimeAnchored: number;
    }
  | {
      status: "skipped_empty" | "skipped_within_slot" | "skipped_unavailable";
      latestLandmarkIndex: number | null;
    };

export async function loadMtlNodeMap(db: DbClient): Promise<Map<string, Uint8Array>> {
  const res = await db
    .prepare(`SELECT left_index, right_index, hash_hex FROM tlog_mtl_nodes`)
    .all<{ left_index: number; right_index: number; hash_hex: string }>();
  const map = new Map<string, Uint8Array>();
  for (const r of res.results ?? []) {
    map.set(mtlNodeKey(Number(r.left_index), Number(r.right_index)), hexToBytes(r.hash_hex));
  }
  return map;
}

/**
 * Seals all unsealed `tlog_leaves` into a new MTL Mode Signed Ladder Landmark
 * (`ML-DSA-65-MTL-SHAKE-192`), respecting the 98-slot/day tapered cadence and
 * skipping empty windows.
 */
export async function sealTransparencyLandmark(
  db: DbClient,
  opts: SealLandmarkOptions
): Promise<SealLandmarkResult> {
  const nowMs = Math.max(0, Math.floor(opts.nowMs ?? Date.now()));
  const slot = landmarkSlotForTime(nowMs);

  try {
    const [unsealedRow, latestLm, latestRt] = await Promise.all([
      db
        .prepare(
          `SELECT COUNT(*) AS cnt, MAX(id) AS max_id
           FROM tlog_leaves
           WHERE sealed_landmark_index IS NULL`
        )
        .first<{ cnt: number; max_id: number | null }>(),
      db
        .prepare(`SELECT * FROM tlog_landmarks ORDER BY landmark_index DESC LIMIT 1`)
        .first<TlogLandmarkRow>(),
      db
        .prepare(
          `SELECT srep_sha256_hex FROM tlog_roughtime_anchors
           ORDER BY landmark_index DESC, id DESC LIMIT 1`
        )
        .first<{ srep_sha256_hex: string }>(),
    ]);

    const unsealedCount = Number(unsealedRow?.cnt ?? 0);
    const maxLeafId = unsealedRow?.max_id !== null && unsealedRow?.max_id !== undefined
      ? Number(unsealedRow.max_id)
      : undefined;
    const prevLandmarkIndex = latestLm ? Number(latestLm.landmark_index) : null;

    if (unsealedCount === 0 && !opts.forceIfEmpty) {
      return { status: "skipped_empty", latestLandmarkIndex: prevLandmarkIndex };
    }

    if (opts.respectSchedule && latestLm && latestLm.slot_key === slot.slotKey) {
      return { status: "skipped_within_slot", latestLandmarkIndex: prevLandmarkIndex };
    }

    const landmarkIndex = prevLandmarkIndex === null ? 0 : prevLandmarkIndex + 1;
    const snapshot = await computeSealSnapshotFromDb(
      db,
      maxLeafId !== undefined ? { maxLeafId } : {}
    );
    const prevRoughtimeSrepSha256Hex = latestRt?.srep_sha256_hex ?? ZERO_32_HEX;

    const record: LandmarkRecord = {
      landmarkIndex,
      sealedAtMs: nowMs,
      drandRound: opts.drandBeacon.round,
      drandRandomnessHex: opts.drandBeacon.randomnessHex.toLowerCase(),
      pubSnapshotHex: snapshot.pubSnapshotHex,
      totalLeafCount: snapshot.totalLeafCount,
      dayCount: snapshot.dayCount,
      prevRoughtimeSrepSha256Hex,
    };

    const landmarkMsgBytes = encodeLandmarkMessage(record);
    const mtlRandBytes = opts.mtlRandomizerHex
      ? hexToBytes(opts.mtlRandomizerHex)
      : crypto.getRandomValues(new Uint8Array(TLOG_MTL_N_BYTES));
    const mtlLeafHash = mtlHashLeaf(
      opts.keypair.sid,
      landmarkIndex,
      mtlRandBytes,
      landmarkMsgBytes
    );

    const nodeMap = await loadMtlNodeMap(db);
    const createdNodes = mtlAppendLeafToNodeSet(
      nodeMap,
      opts.keypair.sid,
      landmarkIndex,
      mtlLeafHash
    );
    const ladder = mtlExtractLadder(nodeMap, opts.keypair.sid, landmarkIndex + 1);
    const signedLadder = mtlSignLadder(opts.keypair.secretKey, ladder);
    const ladderHex = bytesToHex(encodeMtlLadder(ladder));
    const signedLadderBytes = encodeMtlSignedLadder(signedLadder);
    const signedLadderHex = bytesToHex(signedLadderBytes);

    const batchStmts: D1PreparedStatement[] = [
      db
        .prepare(
          `INSERT INTO tlog_landmarks (
             landmark_index, slot_key, sealed_at_ms, drand_round, drand_randomness_hex,
             drand_signature_hex, pub_snapshot_hex, vault_head_hex, day_heads_json,
             total_leaf_count, day_count, prev_roughtime_srep_sha256_hex,
             landmark_message_hex, mtl_sid_hex, mtl_randomizer_hex, mtl_leaf_hash_hex,
             mtl_ladder_hex, mtl_signature_hex, mtl_signed_ladder_hex, mtl_public_key_hex
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          landmarkIndex,
          slot.slotKey,
          nowMs,
          opts.drandBeacon.round,
          opts.drandBeacon.randomnessHex.toLowerCase(),
          opts.drandBeacon.signatureHex.toLowerCase(),
          snapshot.pubSnapshotHex,
          snapshot.vaultHeadHex,
          JSON.stringify(snapshot.dayHeads),
          snapshot.totalLeafCount,
          snapshot.dayCount,
          prevRoughtimeSrepSha256Hex,
          bytesToHex(landmarkMsgBytes),
          opts.keypair.sidHex,
          bytesToHex(mtlRandBytes),
          bytesToHex(mtlLeafHash),
          ladderHex,
          bytesToHex(signedLadder.signature),
          signedLadderHex,
          opts.keypair.publicKeyHex
        ),
    ];

    for (const node of createdNodes) {
      batchStmts.push(
        db
          .prepare(
            `INSERT OR REPLACE INTO tlog_mtl_nodes (left_index, right_index, hash_hex)
             VALUES (?, ?, ?)`
          )
          .bind(node.leftIndex, node.rightIndex, bytesToHex(node.hash))
      );
    }

    if (maxLeafId !== undefined) {
      batchStmts.push(
        db
          .prepare(
            `UPDATE tlog_leaves
             SET sealed_landmark_index = ?
             WHERE id <= ? AND sealed_landmark_index IS NULL`
          )
          .bind(landmarkIndex, maxLeafId)
      );
    }

    try {
      await db.batch(batchStmts);
    } catch (err) {
      if (isUniqueConstraintError(err)) {
        // Another concurrent Worker sealed this exact landmark_index first
        return { status: "skipped_within_slot", latestLandmarkIndex: landmarkIndex };
      }
      throw err;
    }

    // Optional non-blocking RFC 10049 TCP Roughtime anchor (best-effort)
    let roughtimeAnchored = 0;
    if (opts.enableTcpRoughtime) {
      const servers = (opts.roughtimeServers ?? KNOWN_ROUGHTIME_SERVERS).filter(
        (s) => s.protocol === "tcp"
      );
      const nonce32B = deriveRoughtimeNonceForLadder(signedLadderBytes);
      for (const srv of servers) {
        const res = await queryRoughtimeTcpWorker({ server: srv, nonce32B, timeoutMs: 1800 });
        if (res) {
          const saved = await storeVerifiedRoughtimeAnchor(db, {
            landmarkIndex,
            serverName: srv.name,
            verified: res.verified,
            requestPacketHex: bytesToHex(res.requestPacket),
            responsePacketHex: bytesToHex(res.responsePacket),
            anchoredAtMs: Date.now(),
          });
          if (saved) roughtimeAnchored++;
        }
      }
    }

    return {
      status: "sealed",
      landmarkIndex,
      slotKey: slot.slotKey,
      sealedLeafCount: unsealedCount,
      totalLeafCount: snapshot.totalLeafCount,
      pubSnapshotHex: snapshot.pubSnapshotHex,
      signedLadderHex,
      roughtimeAnchored,
    };
  } catch (err) {
    if (isMissingTlogTableError(err)) {
      return { status: "skipped_unavailable", latestLandmarkIndex: null };
    }
    throw err;
  }
}

export async function storeVerifiedRoughtimeAnchor(
  db: DbClient,
  params: {
    landmarkIndex: number;
    serverName: string;
    verified: VerifiedRoughtimeReceipt;
    requestPacketHex: string;
    responsePacketHex: string;
    anchoredAtMs: number;
  }
): Promise<boolean> {
  try {
    await db
      .prepare(
        `INSERT OR IGNORE INTO tlog_roughtime_anchors (
           landmark_index, server_name, server_public_key_hex, midpoint_sec, radius_sec,
           srep_sha256_hex, request_packet_hex, response_packet_hex, anchored_at_ms
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        params.landmarkIndex,
        params.serverName,
        params.verified.serverPublicKeyHex,
        params.verified.midpointSec,
        params.verified.radiusSec,
        params.verified.srepSha256Hex,
        params.requestPacketHex.toLowerCase(),
        params.responsePacketHex.toLowerCase(),
        Math.max(0, Math.floor(params.anchoredAtMs))
      )
      .run();
    return true;
  } catch (err) {
    if (isMissingTlogTableError(err)) return false;
    throw err;
  }
}

/**
 * Verifies and ingests an externally obtained RFC 10049 Roughtime `SREP`
 * receipt (from any UDP or TCP RFC 10049 server) for a sealed Landmark.
 */
export async function ingestExternalRoughtimeAnchor(
  db: DbClient,
  params: {
    landmarkIndex: number;
    serverName: string;
    serverPublicKeyHex: string;
    requestPacketHex: string;
    responsePacketHex: string;
    nowMs?: number;
  }
): Promise<
  | { ok: true; verified: VerifiedRoughtimeReceipt }
  | { ok: false; status: number; error: string }
> {
  try {
    const lm = await db
      .prepare(
        `SELECT landmark_index, mtl_signed_ladder_hex FROM tlog_landmarks WHERE landmark_index = ?`
      )
      .bind(params.landmarkIndex)
      .first<{ landmark_index: number; mtl_signed_ladder_hex: string }>();
    if (!lm) {
      return { ok: false, status: 404, error: `Landmark #${params.landmarkIndex} not found` };
    }

    const signedLadderBytes = hexToBytes(lm.mtl_signed_ladder_hex);
    const expectedNonce32B = deriveRoughtimeNonceForLadder(signedLadderBytes);
    const requestPacket = hexToBytes(params.requestPacketHex);
    const responsePacket = hexToBytes(params.responsePacketHex);
    const serverPublicKey32B = hexToBytes(params.serverPublicKeyHex);

    const verified = verifyRoughtimeResponsePacket({
      requestPacket,
      responsePacket,
      expectedNonce32B,
      serverPublicKey32B,
    });
    if (!verified.valid) {
      return { ok: false, status: 422, error: verified.error };
    }

    await storeVerifiedRoughtimeAnchor(db, {
      landmarkIndex: params.landmarkIndex,
      serverName: params.serverName.trim().slice(0, 64) || "roughtime-server",
      verified,
      requestPacketHex: bytesToHex(requestPacket),
      responsePacketHex: bytesToHex(responsePacket),
      anchoredAtMs: params.nowMs ?? Date.now(),
    });
    return { ok: true, verified };
  } catch (err) {
    return {
      ok: false,
      status: 400,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

// ---------------------------------------------------------------------------
// Public Query & Bundle Proof Builders
// ---------------------------------------------------------------------------

export interface TlogWindowEntry {
  leafIndex: number;
  leafType: 1 | 2;
  scope: "curve" | "vault";
  bucketKey: string;
  utcDate: string | null;
  targetId: string;
  round: number | null;
  receivedAtMs: number;
  solveMs: number;
  contentHashHex: string;
  sealedLandmarkIndex: number | null;
  submissionId: number | null;
  specialSubmissionId: number | null;
  handle: string | null;
  binding: string | null;
}

interface TlogLeafWithPublicMetaRow extends TlogLeafRow {
  public_handle: string | null;
  public_binding: string | null;
}

function shiftUtcDate(utcDate: string, deltaDays: number): string {
  const ms = Date.parse(`${utcDate}T00:00:00Z`);
  return new Date(ms + deltaDays * 86_400_000).toISOString().slice(0, 10);
}

function mapWindowEntry(r: TlogLeafWithPublicMetaRow): TlogWindowEntry {
  const leafType: 1 | 2 = Number(r.leaf_type) === 2 ? 2 : 1;
  return {
    leafIndex: Number(r.leaf_index),
    leafType,
    scope: r.scope,
    bucketKey: r.bucket_key,
    utcDate: r.utc_date,
    targetId: r.target_id,
    round: r.round !== null ? Number(r.round) : null,
    receivedAtMs: Number(r.received_at_ms),
    solveMs: Number(r.solve_ms),
    contentHashHex: r.content_hash_hex,
    sealedLandmarkIndex:
      r.sealed_landmark_index !== null ? Number(r.sealed_landmark_index) : null,
    submissionId: leafType === 1 && r.submission_id !== null ? Number(r.submission_id) : null,
    specialSubmissionId:
      leafType === 1 && r.special_submission_id !== null ? Number(r.special_submission_id) : null,
    handle: leafType === 1 ? (r.public_handle ?? null) : null,
    binding: leafType === 1 ? (r.public_binding ?? null) : null,
  };
}

function formatLandmarkPayload(
  row: TlogLandmarkRow,
  anchors: TlogRoughtimeAnchorRow[],
  condensedSigHex?: string,
  extra?: {
    totalLandmarks?: number;
    windowEntries?: TlogWindowEntry[];
  }
) {
  const ladder = decodeMtlLadder(hexToBytes(row.mtl_ladder_hex));
  const dayHeads = JSON.parse(row.day_heads_json) as TlogDayHeadEntry[];
  const idx = Number(row.landmark_index);
  const totalLandmarks = extra?.totalLandmarks ?? idx + 1;
  const windowEntries = extra?.windowEntries;
  return {
    beta: true as const,
    landmarkIndex: idx,
    slotKey: row.slot_key,
    sealedAtMs: Number(row.sealed_at_ms),
    sealedAtUtc: new Date(Number(row.sealed_at_ms)).toISOString(),
    navigation: {
      prevLandmarkIndex: idx > 0 ? idx - 1 : null,
      nextLandmarkIndex: idx + 1 < totalLandmarks ? idx + 1 : null,
      totalLandmarks,
    },
    ...(windowEntries !== undefined
      ? { windowLeafCount: windowEntries.length, windowEntries }
      : {}),
    drand: {
      round: Number(row.drand_round),
      randomnessHex: row.drand_randomness_hex,
      signatureHex: row.drand_signature_hex,
    },
    snapshot: {
      pubSnapshotHex: row.pub_snapshot_hex,
      vaultHeadHex: row.vault_head_hex,
      dayHeads,
      totalLeafCount: Number(row.total_leaf_count),
      dayCount: Number(row.day_count),
    },
    prevRoughtimeSrepSha256Hex: row.prev_roughtime_srep_sha256_hex,
    landmarkMessageHex: row.landmark_message_hex,
    mtl: {
      suite: TLOG_MTL_SUITE,
      sidHex: row.mtl_sid_hex,
      publicKeyHex: row.mtl_public_key_hex,
      randomizerHex: row.mtl_randomizer_hex,
      leafHashHex: row.mtl_leaf_hash_hex,
      rungCount: ladder.rungs.length,
      rungs: ladder.rungs.map((r) => ({
        leftIndex: r.leftIndex,
        rightIndex: r.rightIndex,
        hashHex: bytesToHex(r.hash),
      })),
      ladderHex: row.mtl_ladder_hex,
      signatureHex: row.mtl_signature_hex,
      signedLadderHex: row.mtl_signed_ladder_hex,
      ...(condensedSigHex ? { condensedSignatureHex: condensedSigHex } : {}),
    },
    roughtimeNonceHex: bytesToHex(
      deriveRoughtimeNonceForLadder(hexToBytes(row.mtl_signed_ladder_hex))
    ),
    roughtimeAnchors: anchors.map((a) => ({
      serverName: a.server_name,
      serverPublicKeyHex: a.server_public_key_hex,
      midpointSec: Number(a.midpoint_sec),
      radiusSec: Number(a.radius_sec),
      srepSha256Hex: a.srep_sha256_hex,
      requestPacketHex: a.request_packet_hex,
      responsePacketHex: a.response_packet_hex,
      anchoredAtMs: Number(a.anchored_at_ms),
    })),
  };
}

export async function getTlogStatusSummary(db: DbClient, keypair: MtlKeypair | null) {
  try {
    const [counts, latestLm] = await Promise.all([
      db
        .prepare(
          `SELECT
             COUNT(*) AS total_leaves,
             SUM(CASE WHEN sealed_landmark_index IS NULL THEN 1 ELSE 0 END) AS unsealed_leaves,
             SUM(CASE WHEN leaf_type = 2 THEN 1 ELSE 0 END) AS quarantine_leaves
           FROM tlog_leaves`
        )
        .first<{
          total_leaves: number;
          unsealed_leaves: number | null;
          quarantine_leaves: number | null;
        }>(),
      db
        .prepare(`SELECT * FROM tlog_landmarks ORDER BY landmark_index DESC LIMIT 1`)
        .first<TlogLandmarkRow>(),
    ]);

    const anchors = latestLm
      ? (
          await db
            .prepare(
              `SELECT * FROM tlog_roughtime_anchors WHERE landmark_index = ? ORDER BY id ASC`
            )
            .bind(latestLm.landmark_index)
            .all<TlogRoughtimeAnchorRow>()
        ).results ?? []
      : [];

    const totalLandmarks = latestLm ? Number(latestLm.landmark_index) + 1 : 0;

    return {
      protocol: TLOG_PROTOCOL_ID,
      mtlSuite: TLOG_MTL_SUITE,
      beta: true as const,
      configured: keypair !== null || latestLm !== null,
      sidHex: keypair?.sidHex ?? latestLm?.mtl_sid_hex ?? null,
      mlDsaPublicKeyHex: keypair?.publicKeyHex ?? latestLm?.mtl_public_key_hex ?? null,
      taperedSchedule: TLOG_TAPERED_PHASES,
      totalLeaves: Number(counts?.total_leaves ?? 0),
      unsealedLeaves: Number(counts?.unsealed_leaves ?? 0),
      quarantineLeaves: Number(counts?.quarantine_leaves ?? 0),
      totalLandmarks,
      latestLandmarkIndex: latestLm ? Number(latestLm.landmark_index) : null,
      latestLandmark: latestLm
        ? formatLandmarkPayload(latestLm, anchors, undefined, { totalLandmarks })
        : null,
    };
  } catch (err) {
    if (isMissingTlogTableError(err)) {
      return {
        protocol: TLOG_PROTOCOL_ID,
        mtlSuite: TLOG_MTL_SUITE,
        beta: true as const,
        configured: false,
        sidHex: keypair?.sidHex ?? null,
        mlDsaPublicKeyHex: keypair?.publicKeyHex ?? null,
        taperedSchedule: TLOG_TAPERED_PHASES,
        totalLeaves: 0,
        unsealedLeaves: 0,
        quarantineLeaves: 0,
        totalLandmarks: 0,
        latestLandmarkIndex: null,
        latestLandmark: null,
      };
    }
    throw err;
  }
}

export async function listTlogLandmarks(
  db: DbClient,
  opts?: { limit?: number; offset?: number }
) {
  const limit = Math.max(1, Math.min(100, Math.trunc(opts?.limit ?? 30)));
  const offset = Math.max(0, Math.trunc(opts?.offset ?? 0));
  try {
    const [countRow, rowsRes] = await Promise.all([
      db
        .prepare(`SELECT COUNT(*) AS total FROM tlog_landmarks`)
        .first<{ total: number }>(),
      db
        .prepare(
          `SELECT
             l.landmark_index,
             l.slot_key,
             l.sealed_at_ms,
             l.drand_round,
             l.pub_snapshot_hex,
             l.total_leaf_count,
             l.day_count,
             l.mtl_sid_hex,
             l.mtl_signature_hex,
             COUNT(lf.id) AS window_leaf_count,
             SUM(CASE WHEN lf.leaf_type = 1 THEN 1 ELSE 0 END) AS window_public_count,
             SUM(CASE WHEN lf.leaf_type = 2 THEN 1 ELSE 0 END) AS window_quarantine_count
           FROM tlog_landmarks l
           LEFT JOIN tlog_leaves lf ON lf.sealed_landmark_index = l.landmark_index
           GROUP BY l.landmark_index
           ORDER BY l.landmark_index DESC
           LIMIT ? OFFSET ?`
        )
        .bind(limit, offset)
        .all<{
          landmark_index: number;
          slot_key: string;
          sealed_at_ms: number;
          drand_round: number;
          pub_snapshot_hex: string;
          total_leaf_count: number;
          day_count: number;
          mtl_sid_hex: string;
          mtl_signature_hex: string;
          window_leaf_count: number;
          window_public_count: number | null;
          window_quarantine_count: number | null;
        }>(),
    ]);

    const totalLandmarks = Number(countRow?.total ?? 0);
    const items = (rowsRes.results ?? []).map((r) => ({
      landmarkIndex: Number(r.landmark_index),
      slotKey: r.slot_key,
      sealedAtMs: Number(r.sealed_at_ms),
      sealedAtUtc: new Date(Number(r.sealed_at_ms)).toISOString(),
      drandRound: Number(r.drand_round),
      pubSnapshotHex: r.pub_snapshot_hex,
      totalLeafCount: Number(r.total_leaf_count),
      dayCount: Number(r.day_count),
      windowLeafCount: Number(r.window_leaf_count ?? 0),
      windowPublicCount: Number(r.window_public_count ?? 0),
      windowQuarantineCount: Number(r.window_quarantine_count ?? 0),
      mtlSidHex: r.mtl_sid_hex,
      signaturePreviewHex: r.mtl_signature_hex.slice(0, 32),
      signatureBytes: Math.floor(r.mtl_signature_hex.length / 2),
    }));

    return {
      protocol: TLOG_PROTOCOL_ID,
      mtlSuite: TLOG_MTL_SUITE,
      beta: true as const,
      totalLandmarks,
      limit,
      offset,
      hasMore: offset + items.length < totalLandmarks,
      landmarks: items,
    };
  } catch (err) {
    if (isMissingTlogTableError(err)) {
      return {
        protocol: TLOG_PROTOCOL_ID,
        mtlSuite: TLOG_MTL_SUITE,
        beta: true as const,
        totalLandmarks: 0,
        limit,
        offset,
        hasMore: false,
        landmarks: [],
      };
    }
    throw err;
  }
}

export async function getTlogLandmarkPayload(db: DbClient, landmarkIndex?: number) {
  try {
    const row =
      landmarkIndex !== undefined
        ? await db
            .prepare(`SELECT * FROM tlog_landmarks WHERE landmark_index = ?`)
            .bind(landmarkIndex)
            .first<TlogLandmarkRow>()
        : await db
            .prepare(`SELECT * FROM tlog_landmarks ORDER BY landmark_index DESC LIMIT 1`)
            .first<TlogLandmarkRow>();
    if (!row) return null;

    const latestRow = await db
      .prepare(`SELECT landmark_index FROM tlog_landmarks ORDER BY landmark_index DESC LIMIT 1`)
      .first<{ landmark_index: number }>();
    const totalLandmarks = latestRow ? Number(latestRow.landmark_index) + 1 : Number(row.landmark_index) + 1;

    const [anchorsRes, nodeMap, windowLeavesRes] = await Promise.all([
      db
        .prepare(`SELECT * FROM tlog_roughtime_anchors WHERE landmark_index = ? ORDER BY id ASC`)
        .bind(row.landmark_index)
        .all<TlogRoughtimeAnchorRow>(),
      loadMtlNodeMap(db),
      db
        .prepare(
          `SELECT l.*,
                  CASE WHEN l.leaf_type = 1 THEN COALESCE(s.handle, ss.handle) ELSE NULL END AS public_handle,
                  CASE WHEN l.leaf_type = 1 THEN COALESCE(s.binding, ss.binding) ELSE NULL END AS public_binding
           FROM tlog_leaves l
           LEFT JOIN submissions s ON l.leaf_type = 1 AND l.submission_id = s.id
           LEFT JOIN special_submissions ss ON l.leaf_type = 1 AND l.special_submission_id = ss.id
           WHERE l.sealed_landmark_index = ?
           ORDER BY l.received_at_ms ASC, l.id ASC`
        )
        .bind(row.landmark_index)
        .all<TlogLeafWithPublicMetaRow>(),
    ]);

    const authPath = mtlBuildAuthPath(
      nodeMap,
      hexToBytes(row.mtl_sid_hex),
      Number(row.landmark_index),
      totalLandmarks,
      hexToBytes(row.mtl_randomizer_hex)
    );
    const condensedHex = bytesToHex(encodeMtlCondensedSignature(authPath));
    const windowEntries = (windowLeavesRes.results ?? []).map(mapWindowEntry);
    return formatLandmarkPayload(row, anchorsRes.results ?? [], condensedHex, {
      totalLandmarks,
      windowEntries,
    });
  } catch (err) {
    if (isMissingTlogTableError(err)) return null;
    throw err;
  }
}

export interface BucketProofPayload {
  protocol: string;
  beta: true;
  scope: "curve" | "vault";
  bucketKey: string;
  utcDate: string | null;
  targetId: string;
  leafCount: number;
  isUnbroken: boolean;
  bucketHeadHex: string;
  navigation: {
    prevUtcDate: string | null;
    nextUtcDate: string | null;
    prevSlug: SpecialKeySlug | null;
    nextSlug: SpecialKeySlug | null;
  };
  leaves: Array<{
    leafIndex: number;
    leafType: number;
    leafHex: string;
    decoded: DecodedBucketLeaf;
    sealedLandmarkIndex: number | null;
    submissionId: number | null;
    specialSubmissionId: number | null;
    handle: string | null;
    binding: string | null;
  }>;
  dayContext?: {
    utcDate: string;
    drandRound: number;
    dayLeafCount: number;
    dayHeadHex: string;
    bucketHeads: Array<{ curveId: CurveId; bucketKey: string; leafCount: number; headHex: string }>;
  };
  vaultContext?: {
    vaultLeafCount: number;
    vaultHeadHex: string;
    vaultBucketHeads: Array<{
      slug: SpecialKeySlug;
      bucketKey: string;
      leafCount: number;
      headHex: string;
    }>;
  };
  snapshot: {
    landmarkIndex: number | null;
    pubSnapshotHex: string;
    vaultHeadHex: string;
    dayHeads: TlogDayHeadEntry[];
    totalLeafCount: number;
    dayCount: number;
  };
  landmark: ReturnType<typeof formatLandmarkPayload> | null;
}

/**
 * Returns the complete two-read Bucketized SEAL Snapshot proof for any daily
 * curve bucket `(utcDate, curveId)` or Vault bucket `(specialSlug)`, proving
 * either exact `#1` rank or `Unbroken` (`leafCount = 0`) against a sealed MTL
 * Signed Ladder Landmark.
 */
export async function getTlogBucketProof(
  db: DbClient,
  target:
    | { scope: "curve"; utcDate: string; curveId: CurveId }
    | { scope: "vault"; specialSlug: SpecialKeySlug },
  requestedLandmarkIndex?: number
): Promise<BucketProofPayload | null> {
  try {
    const lmRow =
      requestedLandmarkIndex !== undefined
        ? await db
            .prepare(`SELECT * FROM tlog_landmarks WHERE landmark_index = ?`)
            .bind(requestedLandmarkIndex)
            .first<TlogLandmarkRow>()
        : await db
            .prepare(`SELECT * FROM tlog_landmarks ORDER BY landmark_index DESC LIMIT 1`)
            .first<TlogLandmarkRow>();

    const maxLandmarkIndex = lmRow ? Number(lmRow.landmark_index) : undefined;
    const bucketKey =
      target.scope === "curve"
        ? dailyBucketKey(target.utcDate, target.curveId)
        : vaultBucketKey(target.specialSlug);

    const leavesRes =
      maxLandmarkIndex !== undefined
        ? await db
            .prepare(
              `SELECT l.*,
                      CASE WHEN l.leaf_type = 1 THEN COALESCE(s.handle, ss.handle) ELSE NULL END AS public_handle,
                      CASE WHEN l.leaf_type = 1 THEN COALESCE(s.binding, ss.binding) ELSE NULL END AS public_binding
               FROM tlog_leaves l
               LEFT JOIN submissions s ON l.leaf_type = 1 AND l.submission_id = s.id
               LEFT JOIN special_submissions ss ON l.leaf_type = 1 AND l.special_submission_id = ss.id
               WHERE l.bucket_key = ? AND l.sealed_landmark_index IS NOT NULL AND l.sealed_landmark_index <= ?
               ORDER BY l.leaf_index ASC`
            )
            .bind(bucketKey, maxLandmarkIndex)
            .all<TlogLeafWithPublicMetaRow>()
        : await db
            .prepare(
              `SELECT l.*,
                      CASE WHEN l.leaf_type = 1 THEN COALESCE(s.handle, ss.handle) ELSE NULL END AS public_handle,
                      CASE WHEN l.leaf_type = 1 THEN COALESCE(s.binding, ss.binding) ELSE NULL END AS public_binding
               FROM tlog_leaves l
               LEFT JOIN submissions s ON l.leaf_type = 1 AND l.submission_id = s.id
               LEFT JOIN special_submissions ss ON l.leaf_type = 1 AND l.special_submission_id = ss.id
               WHERE l.bucket_key = ?
               ORDER BY l.leaf_index ASC`
            )
            .bind(bucketKey)
            .all<TlogLeafWithPublicMetaRow>();

    const leafRows = leavesRes.results ?? [];
    const leafBytes = leafRows.map((r) => hexToBytes(r.leaf_hex));
    const bucketHeadHex = bytesToHex(computeBucketHead(bucketKey, leafBytes));

    const snap = await computeSealSnapshotFromDb(
      db,
      maxLandmarkIndex !== undefined ? { maxLandmarkIndex } : {}
    );

    const landmarkPayload = lmRow
      ? await getTlogLandmarkPayload(db, Number(lmRow.landmark_index))
      : null;

    let dayContext: BucketProofPayload["dayContext"];
    let vaultContext: BucketProofPayload["vaultContext"];

    if (target.scope === "curve") {
      const existingBuckets = snap.dayBucketsByDate.get(target.utcDate);
      const existingDayHead = snap.dayHeads.find((d) => d.utcDate === target.utcDate);
      if (existingBuckets && existingDayHead) {
        dayContext = {
          utcDate: target.utcDate,
          drandRound: existingDayHead.drandRound,
          dayLeafCount: existingDayHead.dayLeafCount,
          dayHeadHex: existingDayHead.dayHeadHex,
          bucketHeads: existingBuckets,
        };
      } else {
        // Date has zero logged leaves across all curves -> empty day outside active dayHeads
        const anchor = dailyAnchorForDate(target.utcDate);
        dayContext = {
          utcDate: target.utcDate,
          drandRound: anchor.round,
          dayLeafCount: 0,
          dayHeadHex: bytesToHex(
            computeDayHead({
              utcDate: target.utcDate,
              drandRound: anchor.round,
              dayLeafCount: 0,
              bucketHeads: ALL_CURVES.map((c) => computeBucketHead(dailyBucketKey(target.utcDate, c.id), [])),
            })
          ),
          bucketHeads: ALL_CURVES.map((c) => {
            const bk = dailyBucketKey(target.utcDate, c.id);
            return {
              curveId: c.id,
              bucketKey: bk,
              leafCount: 0,
              headHex: bytesToHex(computeBucketHead(bk, [])),
            };
          }),
        };
      }
    } else {
      vaultContext = {
        vaultLeafCount: snap.vaultLeafCount,
        vaultHeadHex: snap.vaultHeadHex,
        vaultBucketHeads: snap.vaultBucketHeads,
      };
    }

    let navigation: BucketProofPayload["navigation"];
    if (target.scope === "curve") {
      const prevDate = shiftUtcDate(target.utcDate, -1);
      const nextDate = shiftUtcDate(target.utcDate, 1);
      const today = todayUtcDate();
      navigation = {
        prevUtcDate: prevDate >= DRAND_QUICKNET.minContestDate ? prevDate : null,
        nextUtcDate: nextDate <= today ? nextDate : null,
        prevSlug: null,
        nextSlug: null,
      };
    } else {
      const idx = SPECIAL_KEYS.findIndex((s) => s.slug === target.specialSlug);
      navigation = {
        prevUtcDate: null,
        nextUtcDate: null,
        prevSlug: idx > 0 ? SPECIAL_KEYS[idx - 1].slug : null,
        nextSlug: idx >= 0 && idx + 1 < SPECIAL_KEYS.length ? SPECIAL_KEYS[idx + 1].slug : null,
      };
    }

    return {
      protocol: TLOG_PROTOCOL_ID,
      beta: true,
      scope: target.scope,
      bucketKey,
      utcDate: target.scope === "curve" ? target.utcDate : null,
      targetId: target.scope === "curve" ? target.curveId : target.specialSlug,
      leafCount: leafRows.length,
      isUnbroken: leafRows.length === 0,
      bucketHeadHex,
      navigation,
      leaves: leafRows.map((r) => {
        const lt = Number(r.leaf_type);
        return {
          leafIndex: Number(r.leaf_index),
          leafType: lt,
          leafHex: r.leaf_hex,
          decoded: decodeBucketLeaf(hexToBytes(r.leaf_hex)),
          sealedLandmarkIndex:
            r.sealed_landmark_index !== null ? Number(r.sealed_landmark_index) : null,
          submissionId: lt === 1 && r.submission_id !== null ? Number(r.submission_id) : null,
          specialSubmissionId:
            lt === 1 && r.special_submission_id !== null ? Number(r.special_submission_id) : null,
          handle: lt === 1 ? (r.public_handle ?? null) : null,
          binding: lt === 1 ? (r.public_binding ?? null) : null,
        };
      }),
      ...(dayContext ? { dayContext } : {}),
      ...(vaultContext ? { vaultContext } : {}),
      snapshot: {
        landmarkIndex: lmRow ? Number(lmRow.landmark_index) : null,
        pubSnapshotHex: snap.pubSnapshotHex,
        vaultHeadHex: snap.vaultHeadHex,
        dayHeads: snap.dayHeads,
        totalLeafCount: snap.totalLeafCount,
        dayCount: snap.dayCount,
      },
      landmark: landmarkPayload,
    };
  } catch (err) {
    if (isMissingTlogTableError(err)) return null;
    throw err;
  }
}

export interface BundleTransparencyLogProof {
  protocol: string;
  mtlSuite: string;
  beta: true;
  status: "sealed" | "unsealed";
  bucketKey: string;
  leafIndex: number;
  leafHex: string;
  contentHashHex: string;
  quarantineOrigin: {
    quarantineLeafIndex: number;
    commitmentHex: string;
  } | null;
  bucketLeafRunHex: string[];
  bucketHeadHex: string;
  dayContext?: {
    utcDate: string;
    drandRound: number;
    dayLeafCount: number;
    dayHeadHex: string;
    bucketHeadsHex: string[];
  };
  vaultContext?: {
    vaultLeafCount: number;
    vaultHeadHex: string;
    vaultBucketHeadsHex: string[];
  };
  snapshot?: {
    pubSnapshotHex: string;
    vaultHeadHex: string;
    dayHeads: TlogDayHeadEntry[];
    totalLeafCount: number;
    dayCount: number;
  };
  landmark?: {
    landmarkIndex: number;
    slotKey: string;
    sealedAtMs: number;
    windowLeafCount?: number;
    prevLandmarkIndex?: number | null;
    nextLandmarkIndex?: number | null;
    totalLandmarks?: number;
    drandRound: number;
    drandRandomnessHex: string;
    prevRoughtimeSrepSha256Hex: string;
    landmarkMessageHex: string;
    mtlSidHex: string;
    mtlPublicKeyHex: string;
    mlDsaSignatureHex?: string;
    condensedSignatureHex: string;
    signedLadderHex: string;
    roughtimeAnchors: Array<{
      serverName: string;
      serverPublicKeyHex: string;
      midpointSec: number;
      radiusSec: number;
      srepSha256Hex: string;
      requestPacketHex: string;
      responsePacketHex: string;
    }>;
  };
}

/**
 * Builds the self-contained `transparencyLog` inclusion proof embedded into
 * `GET /api/proof/:id/bundle` and `GET /api/special/proof/:id/bundle`.
 */
export async function getBundleTransparencyLogProof(
  db: DbClient,
  ref: { kind: "curve"; submissionId: number } | { kind: "special"; specialSubmissionId: number }
): Promise<BundleTransparencyLogProof | null> {
  try {
    const leaf =
      ref.kind === "curve"
        ? await db
            .prepare(`SELECT * FROM tlog_leaves WHERE submission_id = ?`)
            .bind(ref.submissionId)
            .first<TlogLeafRow>()
        : await db
            .prepare(`SELECT * FROM tlog_leaves WHERE special_submission_id = ?`)
            .bind(ref.specialSubmissionId)
            .first<TlogLeafRow>();
    if (!leaf) return null;

    const quarantineOrigin =
      leaf.quarantine_origin_leaf_index !== null && leaf.quarantine_origin_commitment_hex
        ? {
            quarantineLeafIndex: Number(leaf.quarantine_origin_leaf_index),
            commitmentHex: leaf.quarantine_origin_commitment_hex,
          }
        : null;

    if (leaf.sealed_landmark_index === null) {
      const bucketRows = (
        await db
          .prepare(`SELECT leaf_hex FROM tlog_leaves WHERE bucket_key = ? ORDER BY leaf_index ASC`)
          .bind(leaf.bucket_key)
          .all<{ leaf_hex: string }>()
      ).results ?? [];
      const runHex = bucketRows.map((r) => r.leaf_hex);
      return {
        protocol: TLOG_PROTOCOL_ID,
        mtlSuite: TLOG_MTL_SUITE,
        beta: true,
        status: "unsealed",
        bucketKey: leaf.bucket_key,
        leafIndex: Number(leaf.leaf_index),
        leafHex: leaf.leaf_hex,
        contentHashHex: leaf.content_hash_hex,
        quarantineOrigin,
        bucketLeafRunHex: runHex,
        bucketHeadHex: bytesToHex(
          computeBucketHead(
            leaf.bucket_key,
            runHex.map((h) => hexToBytes(h))
          )
        ),
      };
    }

    const landmarkIdx = Number(leaf.sealed_landmark_index);
    const target =
      leaf.scope === "curve" && leaf.utc_date && isCurveId(leaf.target_id)
        ? ({ scope: "curve", utcDate: leaf.utc_date, curveId: leaf.target_id } as const)
        : leaf.scope === "vault" && isSpecialKeySlug(leaf.target_id)
          ? ({ scope: "vault", specialSlug: leaf.target_id } as const)
          : null;
    if (!target) return null;

    const bucketProof = await getTlogBucketProof(db, target, landmarkIdx);
    if (!bucketProof || !bucketProof.landmark) return null;

    // Validate ladder decodability before embedding
    decodeMtlSignedLadder(hexToBytes(bucketProof.landmark.mtl.signedLadderHex));

    return {
      protocol: TLOG_PROTOCOL_ID,
      mtlSuite: TLOG_MTL_SUITE,
      beta: true,
      status: "sealed",
      bucketKey: leaf.bucket_key,
      leafIndex: Number(leaf.leaf_index),
      leafHex: leaf.leaf_hex,
      contentHashHex: leaf.content_hash_hex,
      quarantineOrigin,
      bucketLeafRunHex: bucketProof.leaves.map((l) => l.leafHex),
      bucketHeadHex: bucketProof.bucketHeadHex,
      ...(bucketProof.dayContext
        ? {
            dayContext: {
              utcDate: bucketProof.dayContext.utcDate,
              drandRound: bucketProof.dayContext.drandRound,
              dayLeafCount: bucketProof.dayContext.dayLeafCount,
              dayHeadHex: bucketProof.dayContext.dayHeadHex,
              bucketHeadsHex: bucketProof.dayContext.bucketHeads.map((b) => b.headHex),
            },
          }
        : {}),
      ...(bucketProof.vaultContext
        ? {
            vaultContext: {
              vaultLeafCount: bucketProof.vaultContext.vaultLeafCount,
              vaultHeadHex: bucketProof.vaultContext.vaultHeadHex,
              vaultBucketHeadsHex: bucketProof.vaultContext.vaultBucketHeads.map((b) => b.headHex),
            },
          }
        : {}),
      snapshot: {
        pubSnapshotHex: bucketProof.snapshot.pubSnapshotHex,
        vaultHeadHex: bucketProof.snapshot.vaultHeadHex,
        dayHeads: bucketProof.snapshot.dayHeads,
        totalLeafCount: bucketProof.snapshot.totalLeafCount,
        dayCount: bucketProof.snapshot.dayCount,
      },
      landmark: {
        landmarkIndex: bucketProof.landmark.landmarkIndex,
        slotKey: bucketProof.landmark.slotKey,
        sealedAtMs: bucketProof.landmark.sealedAtMs,
        windowLeafCount: bucketProof.landmark.windowLeafCount,
        prevLandmarkIndex: bucketProof.landmark.navigation.prevLandmarkIndex,
        nextLandmarkIndex: bucketProof.landmark.navigation.nextLandmarkIndex,
        totalLandmarks: bucketProof.landmark.navigation.totalLandmarks,
        drandRound: bucketProof.landmark.drand.round,
        drandRandomnessHex: bucketProof.landmark.drand.randomnessHex,
        prevRoughtimeSrepSha256Hex: bucketProof.landmark.prevRoughtimeSrepSha256Hex,
        landmarkMessageHex: bucketProof.landmark.landmarkMessageHex,
        mtlSidHex: bucketProof.landmark.mtl.sidHex,
        mtlPublicKeyHex: bucketProof.landmark.mtl.publicKeyHex,
        mlDsaSignatureHex: bucketProof.landmark.mtl.signatureHex,
        condensedSignatureHex: bucketProof.landmark.mtl.condensedSignatureHex ?? "",
        signedLadderHex: bucketProof.landmark.mtl.signedLadderHex,
        roughtimeAnchors: bucketProof.landmark.roughtimeAnchors.map((a) => ({
          serverName: a.serverName,
          serverPublicKeyHex: a.serverPublicKeyHex,
          midpointSec: a.midpointSec,
          radiusSec: a.radiusSec,
          srepSha256Hex: a.srepSha256Hex,
          requestPacketHex: a.requestPacketHex,
          responsePacketHex: a.responsePacketHex,
        })),
      },
    };
  } catch (err) {
    if (isMissingTlogTableError(err)) return null;
    throw err;
  }
}
