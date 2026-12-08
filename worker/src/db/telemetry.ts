import { isCurveId, todayUtcDate } from "../curves";
import type { DbClient, SubmitterTelemetry } from "./types";

const DEFAULT_FORENSICS_RETENTION_DAYS = 90;

/**
 * Records ONLY numerical aggregate count of failed attempts (zero PII stored).
 */
export async function recordFailedAttempt(
  db: DbClient,
  curveId: string,
  reason: string
): Promise<void> {
  const utcDate = todayUtcDate();
  const safeCurve = isCurveId(curveId) ? curveId : "unknown";
  const now = Date.now();
  try {
    await db
      .prepare(
        `INSERT INTO failed_attempt_stats (utc_date, curve_id, reason, attempt_count, updated_at_ms)
         VALUES (?, ?, ?, 1, ?)
         ON CONFLICT(utc_date, curve_id, reason)
         DO UPDATE SET attempt_count = attempt_count + 1, updated_at_ms = excluded.updated_at_ms`
      )
      .bind(utcDate, safeCurve, reason, now)
      .run();
  } catch {
    // Never break request flow if telemetry write fails
  }
}

/**
 * Extracts submitter network telemetry from Cloudflare request properties & headers.
 * Stored ONLY on verified submissions in the isolated `submission_forensics` table.
 */
export function extractSubmitterTelemetry(req: Request): SubmitterTelemetry {
  const cf = (req as Request & { cf?: IncomingRequestCfProperties }).cf;
  const cfCountry =
    typeof cf?.country === "string" ? cf.country : req.headers.get("cf-ipcountry");
  const cfRegion = typeof cf?.region === "string" ? cf.region : null;
  const cfCity = typeof cf?.city === "string" ? cf.city : null;
  const cfAsn = typeof cf?.asn === "number" ? cf.asn : null;
  const cfAsOrg = typeof cf?.asOrganization === "string" ? cf.asOrganization : null;
  const cfColo = typeof cf?.colo === "string" ? cf.colo : null;
  const tlsParts = [
    typeof cf?.tlsVersion === "string" ? cf.tlsVersion : null,
    typeof cf?.httpProtocol === "string" ? cf.httpProtocol : null,
  ].filter(Boolean);

  const ip =
    req.headers.get("cf-connecting-ip")?.trim() ||
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    null;
  const userAgent = (req.headers.get("user-agent") ?? "").trim().slice(0, 320) || null;
  const origin =
    (req.headers.get("origin") ?? req.headers.get("referer") ?? "").trim().slice(0, 240) ||
    null;
  const rayId = (req.headers.get("cf-ray") ?? "").trim().slice(0, 64) || null;

  return {
    ip,
    country: cfCountry ? cfCountry.slice(0, 8) : null,
    region: cfRegion ? cfRegion.slice(0, 80) : null,
    city: cfCity ? cfCity.slice(0, 80) : null,
    asn: cfAsn,
    asOrg: cfAsOrg ? cfAsOrg.slice(0, 120) : null,
    colo: cfColo ? cfColo.slice(0, 16) : null,
    tls: tlsParts.length > 0 ? tlsParts.join(" / ").slice(0, 48) : null,
    userAgent,
    origin,
    rayId,
  };
}

/**
 * Deletes aged submitter network forensics past the retention window (default 90 days)
 * without mutating the permanent cryptographic proof ledger in `submissions`.
 */
export async function pruneAgedForensics(
  db: DbClient,
  retentionDays = DEFAULT_FORENSICS_RETENTION_DAYS
): Promise<number> {
  const cutoffMs = Date.now() - retentionDays * 86_400_000;
  const del = await db
    .prepare("DELETE FROM submission_forensics WHERE captured_at_ms < ?")
    .bind(cutoffMs)
    .run();

  const deleted = Number(del.meta?.changes ?? 0);

  // Also scrub aged network PII from pending_validations without deleting quarantine audit history
  let scrubbedPending = 0;
  try {
    const scrub = await db
      .prepare(
        `UPDATE pending_validations
         SET submitter_ip = NULL,
             submitter_country = NULL,
             submitter_region = NULL,
             submitter_city = NULL,
             submitter_asn = NULL,
             submitter_as_org = NULL,
             submitter_colo = NULL,
             submitter_tls = NULL,
             submitter_user_agent = NULL,
             submitter_origin = NULL,
             submitter_ray_id = NULL
         WHERE submitted_at_ms < ?
           AND (submitter_ip IS NOT NULL OR submitter_user_agent IS NOT NULL OR submitter_ray_id IS NOT NULL)`
      )
      .bind(cutoffMs)
      .run();
    scrubbedPending = Number(scrub.meta?.changes ?? 0);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (!msg.includes("no such table: pending_validations")) {
      throw err;
    }
  }

  if (deleted > 0 || scrubbedPending > 0) {
    await db
      .prepare(
        `INSERT INTO admin_audit_log (action, target_id, actor_hint, details_json, created_at_ms)
         VALUES ('prune_forensics', NULL, 'cron:daily', ?, ?)`
      )
      .bind(
        JSON.stringify({ deletedRows: deleted, scrubbedPendingRows: scrubbedPending, retentionDays, cutoffMs }),
        Date.now()
      )
      .run();
  }
  return deleted;
}
