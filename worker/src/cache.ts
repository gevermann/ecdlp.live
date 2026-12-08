import type { Context } from "hono";
import type { CurveId } from "./curves";

/**
 * Returns remaining seconds until the next 00:00:00 UTC boundary (clamped >= 1s)
 * so dateless / today edge caches expire precisely at UTC midnight.
 */
export function secUntilNextUtcMidnight(nowMs = Date.now()): number {
  const nowSec = Math.floor(nowMs / 1000);
  const nextMidnightSec = (Math.floor(nowSec / 86400) + 1) * 86400;
  return Math.max(1, nextMidnightSec - nowSec);
}

/**
 * Safely schedules background work via `c.executionCtx.waitUntil` without crashing
 * in unit tests where Hono runs outside a Cloudflare Workers ExecutionContext.
 */
export function safeWaitUntil<E extends object>(
  c: Context<{ Bindings: E }>,
  promise: Promise<unknown>
): void {
  try {
    c.executionCtx.waitUntil(promise);
  } catch {
    void promise.catch(() => {});
  }
}

/**
 * Long-lived immutable cache headers for already-emitted drand quicknet beacons.
 */
export function applyImmutableBeaconCache<E extends object>(
  c: Context<{ Bindings: E }>,
  round: number
): void {
  c.header("Cache-Control", "public, max-age=31536000, immutable");
  c.header("Cache-Tag", `beacon:${round}`);
}

/**
 * Edge cache for dateless `/api/beacon/daily` — stays valid all UTC day until midnight.
 */
export function applyDatelessDailyBeaconCache<E extends object>(
  c: Context<{ Bindings: E }>,
  round: number,
  nowMs: number = Date.now()
): void {
  const sMaxAge = secUntilNextUtcMidnight(nowMs);
  c.header("Cache-Control", `public, max-age=0, s-maxage=${sMaxAge}, must-revalidate`);
  c.header("Cache-Tag", `beacon:${round}`);
}

/**
 * Edge-only caching (`max-age=0` in browser on ALL mutable routes so historical
 * and daily post-submit reloads never see stale browser cache; `s-maxage` at the edge
 * purged synchronously on mutations).
 */
export function applyMutableApiCache<E extends object>(
  c: Context<{ Bindings: E }>,
  opts: { isTodayOrDateless: boolean; tags: string[]; nowMs?: number }
): void {
  const sMaxAge = opts.isTodayOrDateless
    ? Math.min(300, secUntilNextUtcMidnight(opts.nowMs))
    : 3600;
  c.header("Cache-Control", `public, max-age=0, s-maxage=${sMaxAge}, must-revalidate`);
  c.header("Cache-Tag", opts.tags.join(", "));
}

/**
 * Deterministic ETag + isolated `proof:<id>` tag for offline verification bundles.
 * Never tagged with a blanket tag so unrelated solves never evict cached bundles.
 */
export function applyProofBundleCache<E extends object>(
  c: Context<{ Bindings: E }>,
  proofId: number,
  verifiedAtMs: number
): string {
  const etag = `"proof-${proofId}-${verifiedAtMs}"`;
  c.header("Cache-Control", "public, max-age=60, s-maxage=86400, must-revalidate");
  c.header("ETag", etag);
  c.header("Cache-Tag", `proof:${proofId}`);
  return etag;
}

export function applySpecialProofBundleCache<E extends object>(
  c: Context<{ Bindings: E }>,
  proofId: number,
  verifiedAtMs: number
): string {
  const etag = `"special-proof-${proofId}-${verifiedAtMs}"`;
  c.header("Cache-Control", "public, max-age=60, s-maxage=86400, must-revalidate");
  c.header("ETag", etag);
  c.header("Cache-Tag", `special-proof:${proofId}`);
  return etag;
}

/**
 * Long-lived edge & crawler cache for per-proof 1200x630 Open Graph PNG preview cards.
 * Tagged with `proof:<id>` so admin moderation automatically purges the preview too.
 */
export function applyProofOgImageCache<E extends object>(
  c: Context<{ Bindings: E }>,
  proofId: number,
  verifiedAtMs: number,
  templateVersion: string
): string {
  const etag = `"proof-og-v${templateVersion}-${proofId}-${verifiedAtMs}"`;
  c.header("Cache-Control", "public, max-age=86400, s-maxage=604800, must-revalidate");
  c.header("ETag", etag);
  c.header("Cache-Tag", `proof:${proofId}`);
  return etag;
}

/**
 * Edge & crawler cache for per-solver 1200x630 Open Graph PNG dossier cards.
 * Tagged with `solver:<handle>` so new verified submissions automatically purge it.
 */
export function applySolverOgImageCache<E extends object>(
  c: Context<{ Bindings: E }>,
  handle: string,
  fingerprint: string,
  templateVersion: string,
  nowMs = Date.now()
): string {
  const cleanHandle = handle.toLowerCase();
  const etag = `"solver-og-v${templateVersion}-${cleanHandle}-${fingerprint}"`;
  const sMaxAge = Math.min(3600, secUntilNextUtcMidnight(nowMs));
  const browserMaxAge = Math.min(300, sMaxAge);
  c.header("Cache-Control", `public, max-age=${browserMaxAge}, s-maxage=${sMaxAge}, must-revalidate`);
  c.header("ETag", etag);
  c.header("Cache-Tag", `solver:${cleanHandle}, canary`);
  return etag;
}

/**
 * Synchronously purges ONLY the affected Workers Cache tags after a verified submission
 * or admin deletion — keeping unrelated curves, proof bundles, and history pages warm.
 * Purges `"canary"` only when a production-curve canary breach changes.
 */
export async function purgeSubmissionCaches<E extends object>(
  c: Context<{ Bindings: E }>,
  opts: {
    curveId: CurveId;
    round: number;
    handle?: string;
    submissionId?: number;
    isProductionBreach?: boolean;
  }
): Promise<void> {
  const tags = [
    "overview",
    "hof",
    "lb:all",
    `curve:${opts.curveId}`,
    `round:${opts.round}`,
  ];
  if (opts.handle) {
    tags.push(`solver:${opts.handle.toLowerCase()}`);
  }
  if (opts.isProductionBreach) {
    tags.push("canary");
  }
  if (opts.submissionId !== undefined) {
    tags.push(`proof:${opts.submissionId}`);
  }
  try {
    const cacheCtx = (c.executionCtx as ExecutionContext | undefined)?.cache;
    if (cacheCtx) {
      const res = await cacheCtx.purge({ tags });
      if (res && res.success === false) {
        console.error(
          JSON.stringify({
            event: "cache_purge_failed",
            tags,
            errors: res.errors ?? [],
          })
        );
      }
    }
  } catch (err) {
    // Ignore "no ExecutionContext" in Node/Vitest; log real Workers runtime purge errors
    const msg = err instanceof Error ? err.message : String(err);
    if (!msg.includes("no ExecutionContext")) {
      console.error(JSON.stringify({ event: "cache_purge_error", tags, error: msg }));
    }
  }
}

export async function purgeSpecialSubmissionCaches<E extends object>(
  c: Context<{ Bindings: E }>,
  opts: {
    slug: string;
    proofId?: number;
  }
): Promise<void> {
  const tags = ["special", `special:${opts.slug}`, "overview", "hof", "canary"];
  if (opts.proofId !== undefined) {
    tags.push(`special-proof:${opts.proofId}`);
  }
  try {
    const cacheCtx = (c.executionCtx as ExecutionContext | undefined)?.cache;
    if (cacheCtx) {
      const res = await cacheCtx.purge({ tags });
      if (res && res.success === false) {
        console.error(
          JSON.stringify({
            event: "special_cache_purge_failed",
            tags,
            errors: res.errors ?? [],
          })
        );
      }
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (!msg.includes("no ExecutionContext")) {
      console.error(JSON.stringify({ event: "special_cache_purge_error", tags, error: msg }));
    }
  }
}
