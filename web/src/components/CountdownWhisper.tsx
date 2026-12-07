import { useEffect, useState } from "react";
import { cn, formatResetRemaining } from "@/lib/format";

/**
 * Calm minute-aligned UTC reset indicator (zero 1 Hz seconds ticking).
 * Transitions cleanly to a refresh prompt when midnight UTC passes while open.
 */
export function CountdownWhisper({
  nextDropSec,
  onReadyRefresh,
  className,
}: {
  nextDropSec: number | null;
  onReadyRefresh?: () => void;
  className?: string;
}) {
  const [remainingSec, setRemainingSec] = useState<number>(() =>
    nextDropSec ? Math.max(0, nextDropSec - Math.floor(Date.now() / 1000)) : 0
  );

  useEffect(() => {
    if (!nextDropSec) return;
    let timerId: number | null = null;

    const scheduleNext = () => {
      const nowMs = Date.now();
      const remMs = nextDropSec * 1000 - nowMs;
      const remSec = Math.max(0, Math.ceil(remMs / 1000));
      setRemainingSec(remSec);

      if (remMs <= 0) return;

      // Align updates to minute boundaries (or exact rollover when <60s remain)
      const msToNextMinute = 60_000 - (nowMs % 60_000) + 120;
      const delay = remMs < 60_000 ? remMs + 250 : Math.min(msToNextMinute, remMs + 250);
      timerId = window.setTimeout(scheduleNext, delay);
    };

    scheduleNext();
    return () => {
      if (timerId !== null) window.clearTimeout(timerId);
    };
  }, [nextDropSec]);

  if (!nextDropSec) return null;

  if (remainingSec <= 0) {
    return (
      <span className={cn("tabular", className)}>
        New keys available
        {onReadyRefresh && (
          <>
            {" · "}
            <button
              type="button"
              onClick={onReadyRefresh}
              className="editorial-link text-[#6D2222] font-medium cursor-pointer"
            >
              Refresh
            </button>
          </>
        )}
      </span>
    );
  }

  return (
    <span className={cn("tabular", className)}>
      Next keys at 00:00 UTC ({formatResetRemaining(remainingSec)})
    </span>
  );
}
