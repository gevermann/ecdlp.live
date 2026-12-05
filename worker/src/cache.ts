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
 * Applies long-lived immutable cache headers to already-emitted drand quicknet beacons.
 */
export function applyImmutableBeaconCache<E extends object>(
  c: Context<{ Bindings: E }>,
  round: number
): void {
  c.header("Cache-Control", "public, max-age=31536000, immutable");
  c.header("Cache-Tag", `beacon:${round}`);
}

/**
 * Applies edge-only caching (`max-age=0` in browser so post-submit reloads are fresh,
 * `s-maxage` at Cloudflare edge bounded by UTC midnight + purged synchronously on writes).
 */
export function applyMutableApiCache<E extends object>(
  c: Context<{ Bindings: E }>,
  opts: { isTodayOrDateless: boolean; tags: string[] }
): void {
  const sMaxAge = opts.isTodayOrDateless
    ? Math.min(300, secUntilNextUtcMidnight())
    : 3600;
  const browserMaxAge = opts.isTodayOrDateless ? 0 : 30;
  c.header(
    "Cache-Control",
    `public, max-age=${browserMaxAge}, s-maxage=${sMaxAge}, must-revalidate`
  );
  c.header("Cache-Tag", opts.tags.join(", "));
}

/**
 * Applies deterministic ETag + edge cache headers to self-contained offline proof bundles.
 */
export function applyProofBundleCache<E extends object>(
  c: Context<{ Bindings: E }>,
  proofId: number,
  verifiedAtMs: number
): void {
  c.header("Cache-Control", "public, max-age=60, s-maxage=86400, must-revalidate");
  c.header("ETag", `"proof-${proofId}-${verifiedAtMs}"`);
  c.header("Cache-Tag", `proof:${proofId}, submissions`);
}

/**
 * Synchronously purges affected Workers Cache tags after any verified submission or
 * admin deletion so leaderboard reads and production canary alerts reflect mutations immediately.
 */
export async function purgeSubmissionCaches<E extends object>(
  c: Context<{ Bindings: E }>,
  opts: { curveId: CurveId; round: number; submissionId?: number }
): Promise<void> {
  const tags = [
    "overview",
    "hof",
    "submissions",
    `curve:${opts.curveId}`,
    `round:${opts.round}`,
  ];
  if (opts.submissionId !== undefined) {
    tags.push(`proof:${opts.submissionId}`);
  }
  try {
    const cacheCtx = (c.executionCtx as ExecutionContext | undefined)?.cache;
    if (cacheCtx) {
      await cacheCtx.purge({ tags });
    }
  } catch {
    // Ignore outside Cloudflare Workers runtime (e.g., Node/Vitest)
  }
}
