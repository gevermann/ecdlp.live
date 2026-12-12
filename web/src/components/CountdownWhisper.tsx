import { useEffect, useState } from "react";
import { X } from "@/components/icons";
import {
  cn,
  formatReadableUtcDate,
  formatResetRemaining,
} from "@/lib/format";
import {
  useDropCountdown,
  type DropCountdownState,
} from "@/lib/useDropCountdown";

function shortUtcMonthDay(iso: string): string {
  return formatReadableUtcDate(iso).replace(/,\s*\d{4}$/, "");
}

/**
 * Calm inline UTC drop indicator matching main's quiet masthead rhythm.
 * Displays `Next keys in Xh Ym` (or `45s` in the final minute, never freezing on `<1m`)
 * with zero extra labels or layout shifts.
 */
export function CountdownWhisper({
  nextDropSec,
  countdown: externalCountdown,
  onReadyRefresh,
  className,
}: {
  nextDropSec: number | null;
  countdown?: DropCountdownState;
  onReadyRefresh?: () => void;
  className?: string;
}) {
  const internalCountdown = useDropCountdown({
    nextDropSec: externalCountdown ? null : nextDropSec,
    disabled: Boolean(externalCountdown),
    onRollover: onReadyRefresh
      ? async () => {
          onReadyRefresh();
          return true;
        }
      : undefined,
  });

  const state = externalCountdown ?? internalCountdown;
  const { phase, remainingSec, meta, syncError, retrySync } = state;

  if (!meta) return null;

  if (phase === "syncing") {
    if (syncError) {
      return (
        <span className={cn("tabular", className)}>
          New keys available
          {" · "}
          <button
            type="button"
            onClick={retrySync}
            className="editorial-link text-oxblood font-medium cursor-pointer"
          >
            Refresh
          </button>
        </span>
      );
    }
    return <span className={cn("tabular", className)}>Updating…</span>;
  }

  return (
    <span className={cn("tabular", className)} title="Daily keys rotate at 00:00 UTC">
      Next keys in {formatResetRemaining(remainingSec)}
    </span>
  );
}

/**
 * Minimal centered archival countdown moment shown exclusively during the final
 * 10 seconds before 00:00 UTC (and for 1.8s as the new keys go live).
 * Zero box chrome, zero left bar, zero progress bar, dismissible via Esc or click.
 */
export function DropCountdownMoment({
  countdown,
}: {
  countdown: DropCountdownState;
}) {
  const {
    phase,
    remainingMs,
    meta,
    syncError,
    retrySync,
    liveDismissed,
  } = countdown;

  const targetKey = meta ? `${meta.targetUtcDate}:${meta.targetMs}` : null;
  const [dismissedKey, setDismissedKey] = useState<string | null>(null);

  const isActive =
    Boolean(meta) &&
    dismissedKey !== targetKey &&
    (phase === "imminent" ||
      phase === "syncing" ||
      (phase === "live" && !liveDismissed));

  useEffect(() => {
    if (!isActive || !targetKey) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setDismissedKey(targetKey);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isActive, targetKey]);

  if (!isActive || !meta || !targetKey) return null;

  const shortDate = shortUtcMonthDay(meta.targetUtcDate);
  const secondsLeft = Math.max(1, Math.ceil(remainingMs / 1000));
  const isFinalThree = phase === "imminent" && secondsLeft <= 3;
  const isSyncing = phase === "syncing";
  const isLive = phase === "live";

  const wireStyle = {
    background: isLive
      ? "linear-gradient(90deg, transparent 0%, var(--accent-moss) 22%, var(--accent-moss) 78%, transparent 100%)"
      : "linear-gradient(90deg, transparent 0%, var(--accent-prod-line) 22%, var(--accent-prod-line) 78%, transparent 100%)",
  };

  return (
    <div
      role="dialog"
      aria-modal="false"
      aria-label={`${shortDate} daily key countdown`}
      data-testid="drop-countdown-moment"
      data-drop-phase={phase}
      onClick={() => setDismissedKey(targetKey)}
      className="fixed inset-0 z-40 flex items-center justify-center bg-paper/92 backdrop-blur-[2px] px-6 animate-reveal"
    >
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setDismissedKey(targetKey);
        }}
        aria-label="Dismiss countdown"
        className="fixed top-5 right-5 p-2 text-ink-muted hover:text-ink transition-colors cursor-pointer"
      >
        <X className="h-4 w-4" aria-hidden="true" />
      </button>

      <div
        onClick={(e) => e.stopPropagation()}
        className="flex flex-col items-center text-center select-none"
      >
        <span
          aria-hidden="true"
          className="block w-28 h-px mb-6"
          style={wireStyle}
        />

        {isLive ? (
          <p className="font-editorial italic text-[22px] font-medium tracking-[-0.015em] text-moss leading-tight py-2">
            {shortDate} keys live
          </p>
        ) : (
          <>
            <p className="font-editorial italic text-base text-ink-secondary leading-none">
              {shortDate}
            </p>

            {isSyncing && syncError ? (
              <div className="my-5 flex items-baseline gap-2 text-xs">
                <span className="text-ochre font-medium">Beacon delayed</span>
                <span aria-hidden="true" className="text-ink-muted">·</span>
                <button
                  type="button"
                  onClick={retrySync}
                  className="editorial-link text-oxblood font-medium cursor-pointer"
                >
                  Retry
                </button>
              </div>
            ) : (
              <div
                data-testid="daily-drop-clock"
                className={cn(
                  "my-4 font-mono tabular text-[34px] font-medium tracking-[-0.02em] leading-none transition-colors",
                  isSyncing
                    ? "text-ochre"
                    : isFinalThree
                      ? "text-oxblood"
                      : "text-ink"
                )}
              >
                {isSyncing ? "0" : secondsLeft}
              </div>
            )}

            <p className="font-mono text-xs text-ink-muted tabular leading-none">
              00:00 UTC
            </p>
          </>
        )}

        <span
          aria-hidden="true"
          className="block w-28 h-px mt-6"
          style={wireStyle}
        />
      </div>
    </div>
  );
}
