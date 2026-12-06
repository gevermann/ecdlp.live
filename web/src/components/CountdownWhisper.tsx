import { useEffect, useState } from "react";
import { cn, formatCountdownSec } from "@/lib/format";

/**
 * Isolated 1 Hz countdown leaf component so ticking never re-renders parent page trees.
 */
export function CountdownWhisper({
  nextDropSec,
  label = "Next challenge in",
  className,
}: {
  nextDropSec: number | null;
  label?: string;
  className?: string;
}) {
  const [countdownSec, setCountdownSec] = useState<number>(() =>
    nextDropSec ? Math.max(0, nextDropSec - Math.floor(Date.now() / 1000)) : 0
  );

  useEffect(() => {
    if (!nextDropSec) return;
    const tick = () => {
      setCountdownSec(Math.max(0, nextDropSec - Math.floor(Date.now() / 1000)));
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [nextDropSec]);

  if (!nextDropSec) return null;
  return (
    <span className={cn("font-mono tabular", className)}>
      {label} {formatCountdownSec(countdownSec)}
    </span>
  );
}
