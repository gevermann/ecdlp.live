import { getCurveMeta, type CurveId } from "../curves";
import { parsePublicKeyHex, type DerivedPublicKey } from "../crypto";
import {
  getSpecialKeySpec,
  isSpecialKeySlug,
  SPECIAL_KEYS,
  specialCanonicalMessage,
  type SpecialKeySlug,
} from "../specialKeys";

const PARSED_PK_CACHE = new Map<SpecialKeySlug, DerivedPublicKey>();

/**
 * Parses and validates the exact canonical public key for a famous key spec
 * (on-curve + torsion-free prime-order subgroup check). Cached after first parse.
 */
export function getSpecialKeyPublicKey(slug: SpecialKeySlug): DerivedPublicKey {
  const cached = PARSED_PK_CACHE.get(slug);
  if (cached) return cached;
  const spec = getSpecialKeySpec(slug);
  const parsed = parsePublicKeyHex(spec.curveId, spec.rawPublicKeyHex, 0);
  PARSED_PK_CACHE.set(slug, parsed);
  return parsed;
}
import { extractNonceCommitmentHex } from "./submissions";
import {
  queryPendingCountForSpecialKey,
  queryPendingValidationSummaryCounts,
} from "./pending";
import type {
  BreachedSpecialKeyAlert,
  DbClient,
  PublicSpecialSubmissionEntry,
  SpecialSubmissionRow,
} from "./types";

const BREACHED_SPECIAL_KEYS_SQL = `
  SELECT id, slug, curve_id, handle, verified_at_ms
  FROM (
    SELECT
      id, slug, curve_id, handle, verified_at_ms,
      ROW_NUMBER() OVER (PARTITION BY slug ORDER BY verified_at_ms ASC, id ASC) AS rn
    FROM special_submissions
  )
  WHERE rn = 1
  ORDER BY verified_at_ms ASC, id ASC
`;

interface RawSpecialBreachRow {
  id: number;
  slug: string;
  curve_id: string;
  handle: string;
  verified_at_ms: number;
}

function isMissingSpecialTableError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return msg.includes("no such table: special_submissions");
}

function isUniqueConstraintError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return (
    msg.includes("UNIQUE constraint failed") ||
    msg.includes("SQLITE_CONSTRAINT_UNIQUE") ||
    msg.includes("SQLITE_CONSTRAINT")
  );
}

function mapSpecialBreachRows(
  rows: readonly RawSpecialBreachRow[]
): BreachedSpecialKeyAlert[] {
  const alerts: BreachedSpecialKeyAlert[] = [];
  for (const r of rows) {
    if (!isSpecialKeySlug(r.slug)) continue;
    const spec = getSpecialKeySpec(r.slug);
    alerts.push({
      id: r.id,
      slug: spec.slug,
      name: spec.name,
      curveId: spec.curveId,
      keyNature: spec.keyNature,
      breachInterpretation: spec.breachInterpretation,
      handle: r.handle,
      verifiedAtMs: r.verified_at_ms,
    });
  }
  return alerts;
}

function mapSpecialSubmissionRow(
  row: SpecialSubmissionRow
): PublicSpecialSubmissionEntry | null {
  if (!isSpecialKeySlug(row.slug)) return null;
  const spec = getSpecialKeySpec(row.slug);
  return {
    id: row.id,
    slug: spec.slug,
    curveId: spec.curveId,
    handle: row.handle,
    signatureHex: row.signature_hex,
    publicKeyHex: row.public_key_hex,
    verifiedAtMs: row.verified_at_ms,
    clientMeta: row.client_meta ?? null,
    verifiedBy: row.verified_by ?? null,
  };
}

/**
 * Returns the FIRST validated signature for each breached famous public key.
 * Gracefully returns `[]` if migration `0016_add_special_challenges.sql` has not yet been applied
 * (supports zero-downtime Worker deploys and pre-0016 phased migration tests).
 */
export async function queryBreachedSpecialKeys(
  db: DbClient
): Promise<BreachedSpecialKeyAlert[]> {
  try {
    const res = await db
      .prepare(BREACHED_SPECIAL_KEYS_SQL)
      .all<RawSpecialBreachRow>();
    return mapSpecialBreachRows(res.results ?? []);
  } catch (err) {
    if (isMissingSpecialTableError(err)) {
      return [];
    }
    throw err;
  }
}

export interface HallOfFameSpecialKeyRecord {
  slug: SpecialKeySlug;
  name: string;
  curveId: (typeof SPECIAL_KEYS)[number]["curveId"];
  year: string;
  keyNature: (typeof SPECIAL_KEYS)[number]["keyNature"];
  shortContext: string;
  totalSolves: number;
  pendingValidationCount: number;
  firstBreak: { id: number; handle: string; verifiedAtMs: number } | null;
  topRecords: Array<{ id: number; handle: string; verifiedAtMs: number }>;
}

/**
 * Returns chronological Hall of Fame break records (top 5 earliest verified signatures)
 * for every Famous Public Key in The Vault. Gracefully returns unbroken defaults if
 * migration 0016 has not been applied yet.
 */
export async function queryHallOfFameSpecialKeyRecords(
  db: DbClient,
  pendingSpecialCounts: Map<string, number>
): Promise<HallOfFameSpecialKeyRecord[]> {
  let countRows: Array<{ slug: string; solve_count: number }> = [];
  let rankedRows: Array<{
    id: number;
    slug: string;
    handle: string;
    verified_at_ms: number;
    rn: number;
  }> = [];

  try {
    const [countsRes, rankedRes] = await db.batch([
      db.prepare(
        "SELECT slug, COUNT(*) AS solve_count FROM special_submissions GROUP BY slug"
      ),
      db.prepare(
        `SELECT id, slug, handle, verified_at_ms, rn
         FROM (
           SELECT
             id, slug, handle, verified_at_ms,
             ROW_NUMBER() OVER (PARTITION BY slug ORDER BY verified_at_ms ASC, id ASC) AS rn
           FROM special_submissions
         )
         WHERE rn <= 5
         ORDER BY slug ASC, rn ASC`
      ),
    ]);
    countRows = (countsRes?.results ?? []) as Array<{ slug: string; solve_count: number }>;
    rankedRows = (rankedRes?.results ?? []) as Array<{
      id: number;
      slug: string;
      handle: string;
      verified_at_ms: number;
      rn: number;
    }>;
  } catch (err) {
    if (!isMissingSpecialTableError(err)) {
      throw err;
    }
  }

  const countBySlug = new Map(countRows.map((r) => [r.slug, r.solve_count]));
  const topBySlug = new Map<string, Array<{ id: number; handle: string; verifiedAtMs: number }>>();
  for (const row of rankedRows) {
    const list = topBySlug.get(row.slug) ?? [];
    list.push({ id: row.id, handle: row.handle, verifiedAtMs: row.verified_at_ms });
    topBySlug.set(row.slug, list);
  }

  return SPECIAL_KEYS.map((spec) => {
    const topRecords = topBySlug.get(spec.slug) ?? [];
    return {
      slug: spec.slug,
      name: spec.name,
      curveId: spec.curveId,
      year: spec.year,
      keyNature: spec.keyNature,
      shortContext: spec.shortContext,
      totalSolves: countBySlug.get(spec.slug) ?? topRecords.length,
      pendingValidationCount: pendingSpecialCounts.get(spec.slug) ?? 0,
      firstBreak: topRecords[0] ?? null,
      topRecords,
    };
  });
}

export async function listSpecialKeyStatuses(
  db: DbClient,
  resolvePublicKeyFn: (slug: SpecialKeySlug) => DerivedPublicKey = getSpecialKeyPublicKey
) {
  let countRows: Array<{ slug: string; solve_count: number }> = [];
  let breachedSpecialKeys: BreachedSpecialKeyAlert[] = [];
  const pendingSummary = await queryPendingValidationSummaryCounts(db);
  try {
    const [countsRes, breachesRes] = await db.batch([
      db.prepare(
        "SELECT slug, COUNT(*) AS solve_count FROM special_submissions GROUP BY slug"
      ),
      db.prepare(BREACHED_SPECIAL_KEYS_SQL),
    ]);
    countRows = (countsRes?.results ?? []) as Array<{
      slug: string;
      solve_count: number;
    }>;
    breachedSpecialKeys = mapSpecialBreachRows(
      (breachesRes?.results ?? []) as RawSpecialBreachRow[]
    );
  } catch (err) {
    if (!isMissingSpecialTableError(err)) {
      throw err;
    }
  }

  const countBySlug = new Map(countRows.map((r) => [r.slug, r.solve_count]));
  const firstBySlug = new Map(breachedSpecialKeys.map((b) => [b.slug, b]));

  const keys = SPECIAL_KEYS.map((spec) => {
    const pk = resolvePublicKeyFn(spec.slug);
    const meta = getCurveMeta(spec.curveId);
    const first = firstBySlug.get(spec.slug) ?? null;
    return {
      slug: spec.slug,
      name: spec.name,
      curveId: spec.curveId,
      curveDisplayName: meta.displayName,
      effectiveSecurityBits: meta.effectiveSecurityBits,
      expectedRhoOps: meta.expectedRhoOps,
      year: spec.year,
      keyNature: spec.keyNature,
      shortContext: spec.shortContext,
      sourceLabel: spec.sourceLabel,
      publicKeyHex: pk.compressedHex,
      solveCount: countBySlug.get(spec.slug) ?? 0,
      pendingValidationCount: pendingSummary.specialCounts.get(spec.slug) ?? 0,
      firstBreak: first
        ? {
            id: first.id,
            handle: first.handle,
            verifiedAtMs: first.verifiedAtMs,
          }
        : null,
    };
  });

  return {
    breachedSpecialKeys,
    pendingValidationTotal: pendingSummary.totalPendingSpecial,
    keys,
  };
}

export async function getSpecialKeyDetail(
  db: DbClient,
  slug: SpecialKeySlug,
  resolvePublicKeyFn: (slug: SpecialKeySlug) => DerivedPublicKey = getSpecialKeyPublicKey
) {
  const spec = getSpecialKeySpec(slug);
  const pk = resolvePublicKeyFn(slug);
  const curveMeta = getCurveMeta(spec.curveId);

  let entryRows: SpecialSubmissionRow[] = [];
  let breachedSpecialKeys: BreachedSpecialKeyAlert[] = [];
  const pendingValidationCount = await queryPendingCountForSpecialKey(db, slug);
  try {
    const [entriesRes, breachesRes] = await db.batch([
      db
        .prepare(
          `SELECT id, slug, curve_id, handle, signature_hex, nonce_r_hex, public_key_hex,
                  verified_at_ms, client_meta, verified_by
           FROM special_submissions
           WHERE slug = ?
           ORDER BY verified_at_ms ASC, id ASC
           LIMIT 50`
        )
        .bind(slug),
      db.prepare(BREACHED_SPECIAL_KEYS_SQL),
    ]);
    entryRows = (entriesRes?.results ?? []) as SpecialSubmissionRow[];
    breachedSpecialKeys = mapSpecialBreachRows(
      (breachesRes?.results ?? []) as RawSpecialBreachRow[]
    );
  } catch (err) {
    if (!isMissingSpecialTableError(err)) {
      throw err;
    }
  }

  const entries = entryRows
    .map(mapSpecialSubmissionRow)
    .filter((e): e is PublicSpecialSubmissionEntry => e !== null);
  const first = entries[0] ?? null;

  return {
    breachedSpecialKeys,
    specialKey: {
      slug: spec.slug,
      name: spec.name,
      curveId: spec.curveId,
      year: spec.year,
      keyNature: spec.keyNature,
      shortContext: spec.shortContext,
      provenanceSummary: spec.provenanceSummary,
      breachInterpretation: spec.breachInterpretation,
      sourceLabel: spec.sourceLabel,
      sourceUrl: spec.sourceUrl,
      verifyCommand: spec.verifyCommand,
      nativeEncodingLabel: spec.nativeEncodingLabel ?? null,
      nativeEncodingValue: spec.nativeEncodingValue ?? null,
      canonicalMessageTemplate: specialCanonicalMessage(spec.slug, "<handle>"),
      publicKey: pk,
      curve: {
        id: curveMeta.id,
        displayName: curveMeta.displayName,
        alias: curveMeta.alias,
        bits: curveMeta.bits,
        effectiveSecurityBits: curveMeta.effectiveSecurityBits,
        expectedRhoOps: curveMeta.expectedRhoOps,
        sigScheme: curveMeta.sigScheme,
        sigBytes: curveMeta.sigBytes,
        track: curveMeta.track,
      },
      solveCount: entries.length,
      pendingValidationCount,
      firstBreak: first
        ? {
            id: first.id,
            handle: first.handle,
            verifiedAtMs: first.verifiedAtMs,
          }
        : null,
    },
    entries,
  };
}

export async function getSpecialProofById(
  db: DbClient,
  id: number
): Promise<PublicSpecialSubmissionEntry | null> {
  try {
    const row = await db
      .prepare(
        `SELECT id, slug, curve_id, handle, signature_hex, nonce_r_hex, public_key_hex,
                verified_at_ms, client_meta, verified_by
         FROM special_submissions
         WHERE id = ?`
      )
      .bind(id)
      .first<SpecialSubmissionRow>();
    if (!row) return null;
    return mapSpecialSubmissionRow(row);
  } catch (err) {
    if (isMissingSpecialTableError(err)) {
      return null;
    }
    throw err;
  }
}

export interface RecordSpecialSubmissionInput {
  slug: SpecialKeySlug;
  curveId: CurveId;
  handle: string;
  signatureHex: string;
  publicKeyHex: string;
  verifiedAtMs: number;
  clientMeta: string | null;
  verifiedBy: string;
}

export type RecordSpecialSubmissionResult =
  | {
      status: "created";
      id: number;
      isFirstBreak: boolean;
    }
  | {
      status: "duplicate_handle";
      existingId: number;
    }
  | {
      status: "duplicate_signature";
      existingId: number;
      existingHandle: string;
    }
  | {
      status: "reused_nonce";
      existingId: number;
      existingHandle: string;
      nonceRHex: string;
    };

export async function recordSpecialSubmission(
  db: DbClient,
  input: RecordSpecialSubmissionInput
): Promise<RecordSpecialSubmissionResult> {
  const nonceRHex = extractNonceCommitmentHex(input.signatureHex);
  try {
    const results = await db.batch([
      db
        .prepare("SELECT COUNT(*) AS cnt FROM special_submissions WHERE slug = ?")
        .bind(input.slug),
      db
        .prepare(
          `INSERT INTO special_submissions (
            slug, curve_id, handle, signature_hex, nonce_r_hex, public_key_hex,
            verified_at_ms, client_meta, verified_by
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
           RETURNING id`
        )
        .bind(
          input.slug,
          input.curveId,
          input.handle,
          input.signatureHex,
          nonceRHex,
          input.publicKeyHex,
          input.verifiedAtMs,
          input.clientMeta,
          input.verifiedBy
        ),
    ]);

    const prevCount =
      ((results[0]?.results?.[0] as { cnt: number } | undefined)?.cnt ?? 0);
    const insertedRow =
      (results[1]?.results?.[0] as { id: number } | undefined) ?? null;
    const insertedId =
      insertedRow?.id ?? (results[1]?.meta?.last_row_id as number) ?? 0;

    return {
      status: "created",
      id: insertedId,
      isFirstBreak: prevCount === 0,
    };
  } catch (err) {
    if (!isUniqueConstraintError(err)) {
      throw err;
    }

    const conflict = await db
      .prepare(
        `SELECT id, handle, signature_hex, nonce_r_hex
         FROM special_submissions
         WHERE slug = ? AND (handle = ? OR signature_hex = ? OR nonce_r_hex = ?)
         ORDER BY
           CASE
             WHEN handle = ? THEN 0
             WHEN signature_hex = ? THEN 1
             ELSE 2
           END
         LIMIT 1`
      )
      .bind(
        input.slug,
        input.handle,
        input.signatureHex,
        nonceRHex,
        input.handle,
        input.signatureHex
      )
      .first<{
        id: number;
        handle: string;
        signature_hex: string;
        nonce_r_hex: string;
      }>();

    if (conflict && conflict.handle === input.handle) {
      return { status: "duplicate_handle", existingId: conflict.id };
    }
    if (conflict && conflict.signature_hex === input.signatureHex) {
      return {
        status: "duplicate_signature",
        existingId: conflict.id,
        existingHandle: conflict.handle,
      };
    }
    if (conflict && conflict.nonce_r_hex === nonceRHex) {
      return {
        status: "reused_nonce",
        existingId: conflict.id,
        existingHandle: conflict.handle,
        nonceRHex,
      };
    }

    throw err;
  }
}
