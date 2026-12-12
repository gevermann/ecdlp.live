import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { isStagingEnvironment } from "@/components/StagingBanner";
import { ApiError, getServerClockOffsetMs, isServerClockSynced } from "@/lib/api";
import { dailyAnchorForDate, DRAND_QUICKNET } from "@worker/curves";

/** Final 10 minutes before 00:00 UTC: elevate from quiet whisper to live observatory countdown. */
export const DROP_APPROACHING_WINDOW_MS = 10 * 60 * 1000;
/** Final 60 seconds: warm pigment from ochre to oxblood and switch copy to final-minute cadence. */
export const DROP_FINAL_MINUTE_MS = 60 * 1000;
/** Final 10 seconds: 10 Hz tenths (`00:09.4`) unless prefers-reduced-motion is active. */
export const DROP_IMMINENT_MS = 10 * 1000;
/** Duration to display the calm moss confirmation once new daily keys load. */
export const DROP_LIVE_BANNER_TTL_MS = 1800;

export type DropCountdownPhase =
  | "quiet"
  | "approaching"
  | "final-minute"
  | "imminent"
  | "syncing"
  | "live";

export interface UpcomingDropMeta {
  targetUtcDate: string;
  targetMs: number;
  round: number;
  challengeNumber: number | null;
}

export function computeChallengeDayNumber(utcDate: string): number | null {
  const launchMs = Date.parse(`${DRAND_QUICKNET.announcementDate}T00:00:00Z`);
  const targetMs = Date.parse(`${utcDate}T00:00:00Z`);
  if (!Number.isFinite(launchMs) || !Number.isFinite(targetMs)) return null;
  const diff = Math.round((targetMs - launchMs) / 86_400_000);
  return diff >= 0 ? diff + 1 : null;
}

export function computeUpcomingDropMeta(
  nextDropSec: number | null,
  explicitTargetDate?: string
): UpcomingDropMeta | null {
  let targetUtcDate: string | null = null;
  if (explicitTargetDate && /^\d{4}-\d{2}-\d{2}$/.test(explicitTargetDate)) {
    targetUtcDate = explicitTargetDate;
  } else if (typeof nextDropSec === "number" && Number.isFinite(nextDropSec) && nextDropSec > 0) {
    targetUtcDate = new Date(nextDropSec * 1000).toISOString().slice(0, 10);
  }
  if (!targetUtcDate) return null;

  try {
    const anchor = dailyAnchorForDate(targetUtcDate);
    return {
      targetUtcDate: anchor.utcDate,
      targetMs: anchor.beaconTimeSec * 1000,
      round: anchor.round,
      challengeNumber: computeChallengeDayNumber(anchor.utcDate),
    };
  } catch {
    return null;
  }
}

export function resolveDropPhase(
  remainingMs: number,
  syncState: "idle" | "syncing" | "live",
  alwaysActive = false
): DropCountdownPhase {
  if (syncState === "live") return "live";
  if (syncState === "syncing" || remainingMs <= 0) return "syncing";
  if (remainingMs <= DROP_IMMINENT_MS) return "imminent";
  if (remainingMs <= DROP_FINAL_MINUTE_MS) return "final-minute";
  if (remainingMs <= DROP_APPROACHING_WINDOW_MS || alwaysActive) return "approaching";
  return "quiet";
}

export function computeNextTickDelayMs(
  remainingMs: number,
  phase: DropCountdownPhase,
  prefersReducedMotion: boolean
): number {
  if (remainingMs <= 0 || phase === "syncing" || phase === "live") return 1000;
  if (phase === "imminent" && !prefersReducedMotion) {
    const rem = remainingMs % 100;
    return Math.max(40, Math.min(110, rem === 0 ? 100 : rem + 12));
  }
  if (phase === "imminent" || phase === "final-minute" || phase === "approaching") {
    const rem = remainingMs % 1000;
    return Math.max(100, Math.min(1050, rem === 0 ? 1000 : rem + 25));
  }
  // Quiet phase (>10m left): align cleanly to minute boundary or exact entry into the 10m window
  const msUntilActive = remainingMs - DROP_APPROACHING_WINDOW_MS;
  const msToMinute = remainingMs % 60_000 || 60_000;
  return Math.max(250, Math.min(msToMinute + 80, msUntilActive + 40));
}

export function computeDropProgress(
  remainingMs: number,
  windowMs: number = DROP_APPROACHING_WINDOW_MS
): number {
  if (windowMs <= 0) return 1;
  if (remainingMs <= 0) return 1;
  if (remainingMs >= windowMs) return 0;
  return Math.max(0, Math.min(1, 1 - remainingMs / windowMs));
}

/**
 * Reads `?previewDrop=<seconds>` on staging / localhost so contributors can watch the
 * complete countdown -> drand sync -> live reveal transition without waiting for 00:00 UTC.
 */
export function parseStagingPreviewDropSec(search?: string): number | null {
  if (typeof window === "undefined") return null;
  if (!isStagingEnvironment()) return null;
  const raw = new URLSearchParams(search ?? window.location.search).get("previewDrop");
  if (!raw) return null;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < 3 || parsed > 600) return null;
  return Math.round(parsed);
}

export interface DropCountdownState {
  phase: DropCountdownPhase;
  remainingMs: number;
  remainingSec: number;
  /** Fraction 0..1 across the active countdown window (useful for the hairline progress rule). */
  progress: number;
  /** Target UTC date and drand quicknet round about to go live (or just gone live). */
  meta: UpcomingDropMeta | null;
  /** True when the client clock has synced to Cloudflare/origin UTC. */
  clockSynced: boolean;
  /** True when running a staging `?previewDrop=` simulation. */
  isPreview: boolean;
  /** True when prefers-reduced-motion disables 10 Hz tenths. */
  reducedMotion: boolean;
  /** Current retry attempt while syncing at 00:00 UTC. */
  syncAttempt: number;
  /** Non-null if rollover sync exhausted retries or hit an unexpected error. */
  syncError: string | null;
  /** Trigger an immediate manual sync attempt (used for fallback Retry button). */
  retrySync: () => void;
  /** Dismiss the calm "keys are live" confirmation strip early. */
  dismissLive: () => void;
  /** True after the live banner was dismissed or auto-settled. */
  liveDismissed: boolean;
}

const RETRY_DELAYS_MS = [350, 750, 1100, 1500, 2000, 2500, 3000, 3000, 3000, 3000, 3000, 3000];

export function useDropCountdown(opts: {
  nextDropSec: number | null;
  /** Optional future UTC date (e.g. `/day/2026-12-12`) to count down to directly. */
  explicitTargetDate?: string;
  /** Keep the full observatory countdown strip active even when >10m away (e.g. upcoming day route). */
  alwaysActive?: boolean;
  /** Disabled on historical archive routes where no live rollover should fire. */
  disabled?: boolean;
  /**
   * Async callback fired automatically at 00:00:00 UTC to load the newly emitted day.
   * Return `true` once the new day is live, or `false` to keep retrying briefly.
   */
  onRollover?: (targetUtcDate: string, ctx: { preview: boolean }) => Promise<boolean>;
}): DropCountdownState {
  const {
    nextDropSec,
    explicitTargetDate,
    alwaysActive = false,
    disabled = false,
    onRollover,
  } = opts;

  const previewSecRef = useRef<number | null>(undefined as unknown as number | null);
  const previewTargetMsRef = useRef<number | null>(null);
  if (previewSecRef.current === undefined) {
    const parsed = parseStagingPreviewDropSec();
    previewSecRef.current = parsed;
    previewTargetMsRef.current = parsed !== null ? Date.now() + parsed * 1000 : null;
  }

  const isPreview = !disabled && previewSecRef.current !== null && previewTargetMsRef.current !== null;

  const baseMeta = useMemo(
    () => (disabled ? null : computeUpcomingDropMeta(nextDropSec, explicitTargetDate)),
    [disabled, nextDropSec, explicitTargetDate]
  );

  const meta: UpcomingDropMeta | null = useMemo(() => {
    if (!baseMeta) return null;
    if (isPreview && previewTargetMsRef.current !== null) {
      return {
        ...baseMeta,
        targetMs: previewTargetMsRef.current,
      };
    }
    return baseMeta;
  }, [baseMeta, isPreview]);

  const effectiveNowMs = useCallback(
    () => (isPreview ? Date.now() : Date.now() + getServerClockOffsetMs()),
    [isPreview]
  );

  const [reducedMotion, setReducedMotion] = useState<boolean>(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  });

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onChange = (e: MediaQueryListEvent) => setReducedMotion(e.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  const [remainingMs, setRemainingMs] = useState<number>(() =>
    meta ? Math.max(0, meta.targetMs - effectiveNowMs()) : 0
  );
  const [syncState, setSyncState] = useState<"idle" | "syncing" | "live">("idle");
  const [syncAttempt, setSyncAttempt] = useState<number>(0);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [liveDismissed, setLiveDismissed] = useState<boolean>(false);
  const [liveMeta, setLiveMeta] = useState<UpcomingDropMeta | null>(null);

  const onRolloverRef = useRef(onRollover);
  onRolloverRef.current = onRollover;
  const triggeredTargetRef = useRef<string | null>(null);
  const syncRunIdRef = useRef<number>(0);

  // Reset sync state cleanly if we advance to a brand-new drop day after a prior rollover
  const dropKey = meta ? `${meta.targetUtcDate}:${meta.targetMs}` : null;
  const prevDropKeyRef = useRef<string | null>(dropKey);
  useEffect(() => {
    if (dropKey !== prevDropKeyRef.current) {
      prevDropKeyRef.current = dropKey;
      if (meta) {
        const nextRem = Math.max(0, meta.targetMs - effectiveNowMs());
        setRemainingMs(nextRem);
        if (nextRem > 0 && syncState !== "live") {
          setSyncState("idle");
          setSyncAttempt(0);
          setSyncError(null);
        }
      }
    }
  }, [dropKey, meta, effectiveNowMs, syncState]);

  const runSync = useCallback(
    (target: UpcomingDropMeta) => {
      const runId = ++syncRunIdRef.current;
      setSyncState("syncing");
      setSyncError(null);
      setLiveDismissed(false);

      const attemptOnce = async (idx: number) => {
        if (syncRunIdRef.current !== runId) return;
        setSyncAttempt(idx + 1);
        const handler = onRolloverRef.current;
        if (!handler) {
          setLiveMeta(target);
          setSyncState("live");
          return;
        }
        try {
          if (isPreview && idx === 0) {
            // Brief realistic beacon-fetch beat during staging preview so the syncing state is visible
            await new Promise((resolve) => window.setTimeout(resolve, 900));
            if (syncRunIdRef.current !== runId) return;
          }
          const ok = await handler(target.targetUtcDate, { preview: isPreview });
          if (syncRunIdRef.current !== runId) return;
          if (ok) {
            setLiveMeta(target);
            setSyncState("live");
            setSyncError(null);
            return;
          }
        } catch (err) {
          if (syncRunIdRef.current !== runId) return;
          if (err instanceof ApiError && err.status === 425 && idx < RETRY_DELAYS_MS.length) {
            const waitMs = Math.max(
              350,
              Math.min(3500, (err.retryAfterSec ?? 1) * 1000)
            );
            window.setTimeout(() => void attemptOnce(idx + 1), waitMs);
            return;
          }
          if (idx >= RETRY_DELAYS_MS.length - 1) {
            setSyncError(
              err instanceof Error ? err.message : "Could not load the new daily beacon"
            );
            return;
          }
        }

        if (idx >= RETRY_DELAYS_MS.length - 1) {
          setSyncError("New drand beacon is taking longer than expected.");
          return;
        }
        const delayMs = RETRY_DELAYS_MS[idx] ?? 2500;
        window.setTimeout(() => void attemptOnce(idx + 1), delayMs);
      };

      void attemptOnce(0);
    },
    [isPreview]
  );

  // Auto-settle the calm "keys are live" strip after 15 seconds
  useEffect(() => {
    if (syncState !== "live" || liveDismissed) return;
    const id = window.setTimeout(() => {
      setLiveDismissed(true);
      setSyncState("idle");
    }, DROP_LIVE_BANNER_TTL_MS);
    return () => window.clearTimeout(id);
  }, [syncState, liveDismissed]);

  // Self-aligning countdown scheduler with visibilitychange catch-up
  useEffect(() => {
    if (disabled || !meta) return;
    let timerId: number | null = null;
    let cancelled = false;

    const tick = () => {
      if (cancelled) return;
      const rem = Math.max(0, meta.targetMs - effectiveNowMs());
      setRemainingMs(rem);

      if (rem <= 0) {
        const key = `${meta.targetUtcDate}:${meta.targetMs}`;
        if (triggeredTargetRef.current !== key) {
          triggeredTargetRef.current = key;
          runSync(meta);
        }
        return;
      }

      const phaseNow = resolveDropPhase(rem, "idle", alwaysActive);
      const delay = computeNextTickDelayMs(rem, phaseNow, reducedMotion);
      timerId = window.setTimeout(tick, delay);
    };

    tick();

    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        if (timerId !== null) {
          window.clearTimeout(timerId);
          timerId = null;
        }
        tick();
      }
    };
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      cancelled = true;
      if (timerId !== null) window.clearTimeout(timerId);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [disabled, meta, effectiveNowMs, alwaysActive, reducedMotion, runSync]);

  const retrySync = useCallback(() => {
    if (meta) runSync(meta);
  }, [meta, runSync]);

  const dismissLive = useCallback(() => {
    setLiveDismissed(true);
    setSyncState("idle");
  }, []);

  const activeMeta = syncState === "live" && liveMeta ? liveMeta : meta;
  const phase: DropCountdownPhase =
    disabled || !activeMeta
      ? "quiet"
      : resolveDropPhase(remainingMs, syncState, alwaysActive);

  const progressWindowMs =
    isPreview && previewSecRef.current !== null
      ? Math.min(DROP_APPROACHING_WINDOW_MS, previewSecRef.current * 1000)
      : DROP_APPROACHING_WINDOW_MS;

  return {
    phase,
    remainingMs,
    remainingSec: Math.max(0, Math.ceil(remainingMs / 1000)),
    progress:
      phase === "syncing" || phase === "live"
        ? 1
        : computeDropProgress(remainingMs, progressWindowMs),
    meta: activeMeta,
    clockSynced: isPreview || isServerClockSynced(),
    isPreview,
    reducedMotion,
    syncAttempt,
    syncError,
    retrySync,
    dismissLive,
    liveDismissed,
  };
}
