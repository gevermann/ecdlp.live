import { lazy, type ComponentType } from "react";

const RELOAD_KEY = "ecdlp_chunk_reload_at";
const RELOAD_COOLDOWN_MS = 15_000;

export function isChunkLoadError(err: unknown): boolean {
  const msg =
    err instanceof Error ? `${err.name}: ${err.message}` : String(err ?? "");
  return (
    /ChunkLoadError/i.test(msg) ||
    /Loading chunk [\d\w-]+ failed/i.test(msg) ||
    /Failed to fetch dynamically imported module/i.test(msg) ||
    /Importing a module script failed/i.test(msg) ||
    /error loading dynamically imported module/i.test(msg) ||
    /Expected a JavaScript(?:-or-Wasm)? module script/i.test(msg) ||
    /Unable to preload CSS/i.test(msg) ||
    /Failed to load resource/i.test(msg) ||
    /Can['’]?t load (?:the )?resource/i.test(msg) ||
    /Cannot load/i.test(msg) ||
    /Load failed/i.test(msg) ||
    /MIME type/i.test(msg)
  );
}

/**
 * Triggers a single guarded reload to pick up fresh index.html chunk hashes
 * after a new Cloudflare deployment. Returns true if a reload was initiated.
 */
export function attemptStaleChunkReload(): boolean {
  try {
    const now = Date.now();
    const last = Number(window.sessionStorage.getItem(RELOAD_KEY) || "0");
    if (Number.isFinite(last) && now - last < RELOAD_COOLDOWN_MS) {
      return false;
    }
    window.sessionStorage.setItem(RELOAD_KEY, String(now));
  } catch {
    // sessionStorage unavailable (e.g. strict privacy mode) — still allow reload once
  }
  window.location.reload();
  return true;
}

/**
 * Registers Vite's built-in `vite:preloadError` listener so stale CSS/JS
 * preloads on long-lived open tabs recover transparently instead of crashing.
 */
export function installVitePreloadRecovery(): void {
  window.addEventListener("vite:preloadError", (event) => {
    if (attemptStaleChunkReload()) {
      event.preventDefault();
    }
  });
}

/**
 * Drop-in React.lazy wrapper that detects stale post-deploy dynamic import
 * failures (e.g. Cloudflare SPA fallback serving HTML for a rotated chunk hash)
 * and reloads once cleanly instead of blanking the screen.
 */
export function lazyWithRetry<T extends ComponentType<any>>(
  factory: () => Promise<{ default: T }>
) {
  return lazy(async () => {
    try {
      return await factory();
    } catch (err) {
      // Any rejection from a dynamic import() factory (rotated post-deploy chunk hash,
      // Safari "Can't load the resource" / "Load failed", or transient preload failure)
      // triggers one guarded reload to fetch fresh index.html chunk URLs.
      if (attemptStaleChunkReload()) {
        // Keep Suspense fallback visible while the browser completes the reload
        return new Promise<{ default: T }>(() => {});
      }
      throw err;
    }
  });
}
