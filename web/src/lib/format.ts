export function cn(...inputs: Array<string | false | null | undefined>): string {
  return inputs.filter(Boolean).join(" ");
}

export function formatReadableUtcDate(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  if (!y || !m || !d) return iso;
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

export function middleTruncate(value: string, head = 10, tail = 8): string {
  if (value.length <= head + tail + 1) return value;
  return `${value.slice(0, head)}…${value.slice(-tail)}`;
}

export function formatDurationMs(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return "—";
  if (ms < 1000) {
    return `${Math.round(ms)}ms`;
  }
  const totalSec = Math.floor(ms / 1000);
  const remMs = Math.floor(ms % 1000);
  const totalHours = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;

  const pad2 = (n: number) => String(n).padStart(2, "0");
  const pad3 = (n: number) => String(n).padStart(3, "0");

  if (totalHours > 0) {
    return `${totalHours.toLocaleString("en-US")}h ${pad2(mins)}m ${pad2(secs)}s`;
  }
  if (mins > 0) {
    return `${mins}m ${pad2(secs)}.${pad3(remMs)}s`;
  }
  return `${secs}.${pad3(remMs)}s`;
}

/**
 * Rounded 2-unit duration for summary leaderboards (exact ms preserved on hover & detail pages):
 *   < 1s   -> 412ms
 *   < 10s  -> 1.2s
 *   < 60s  -> 42s
 *   < 60m  -> 4m 19s (or 4m when exact)
 *   < 24h  -> 1h 22m (or 2h when exact)
 *   >= 24h -> 2d 4h  (or 3d when exact)
 */
export function formatCompactDurationMs(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return "-";
  const roundedMs = Math.round(ms);
  if (roundedMs < 1000) {
    return `${roundedMs}ms`;
  }
  const tenths = Math.round(ms / 100);
  if (tenths < 100) {
    return `${(tenths / 10).toFixed(1)}s`;
  }
  const roundedSec = Math.round(ms / 1000);
  if (roundedSec < 60) {
    return `${roundedSec}s`;
  }
  const pad2 = (n: number) => String(n).padStart(2, "0");
  if (roundedSec < 3600) {
    const mins = Math.floor(roundedSec / 60);
    const secs = roundedSec % 60;
    return secs === 0 ? `${mins}m` : `${mins}m ${pad2(secs)}s`;
  }
  const roundedMin = Math.round(ms / 60_000);
  if (roundedMin < 1440) {
    const hours = Math.floor(roundedMin / 60);
    const mins = roundedMin % 60;
    return mins === 0 ? `${hours}h` : `${hours}h ${pad2(mins)}m`;
  }
  const roundedHr = Math.round(ms / 3_600_000);
  const days = Math.floor(roundedHr / 24);
  const hours = roundedHr % 24;
  return hours === 0 ? `${days.toLocaleString("en-US")}d` : `${days.toLocaleString("en-US")}d ${hours}h`;
}

export function formatResetRemaining(sec: number): string {
  const clamped = Math.max(0, Math.floor(sec));
  if (clamped === 0) return "";
  if (clamped < 60) return "<1m";
  const h = Math.floor(clamped / 3600);
  const m = Math.floor((clamped % 3600) / 60);
  if (h > 0) {
    return m > 0 ? `${h}h ${m}m` : `${h}h`;
  }
  return `${m}m`;
}

export function formatSolveCount(count: number): string {
  if (count === 0) return "0 solves";
  if (count === 1) return "1 solve";
  return `${count.toLocaleString("en-US")} solves`;
}

export function formatCompactOps(ops: number): string {
  if (ops >= 1_000_000_000) return `${(ops / 1_000_000_000).toFixed(2)}B`;
  if (ops >= 1_000_000) return `${(ops / 1_000_000).toFixed(2)}M`;
  if (ops >= 1_000) return `${(ops / 1_000).toFixed(1)}k`;
  return String(ops);
}
