export {
  formatCompactDurationMs,
  formatDurationMs,
  formatExactDurationMs,
} from "@worker/durationFormat";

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

export function formatResetRemaining(sec: number): string {
  const clamped = Math.max(0, Math.floor(sec));
  if (clamped === 0) return "";
  if (clamped < 60) return `${clamped}s`;
  const h = Math.floor(clamped / 3600);
  const m = Math.floor((clamped % 3600) / 60);
  if (h > 0) {
    return m > 0 ? `${h}h ${m}m` : `${h}h`;
  }
  return `${m}m`;
}

/**
 * Formats a live drop countdown clock in fixed-width tabular form:
 * - >= 1 hour: `HH:MM:SS` (e.g. `14:08:22`)
 * - 10s..59m59s (or when `showTenths` is false): `MM:SS` (e.g. `04:59`, `00:32`)
 * - < 10s when `showTenths` is true: `MM:SS.t` (e.g. `00:09.4`, `00:00.0`)
 */
export function formatDropClock(
  remainingMs: number,
  opts?: { showTenths?: boolean }
): string {
  const clampedMs = Math.max(0, remainingMs);
  const pad2 = (n: number) => String(n).padStart(2, "0");

  if (opts?.showTenths && clampedMs < 10_000) {
    const tenthsTotal = Math.ceil(clampedMs / 100);
    const secs = Math.floor(tenthsTotal / 10);
    const tenths = tenthsTotal % 10;
    return `00:${pad2(secs)}.${tenths}`;
  }

  const totalSec = Math.ceil(clampedMs / 1000);
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (h > 0) {
    return `${pad2(h)}:${pad2(m)}:${pad2(s)}`;
  }
  return `${pad2(m)}:${pad2(s)}`;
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

export function formatSolverMetaCaption(clientMeta: string | null): string | null {
  if (!clientMeta) return null;
  const trimmed = clientMeta.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("browser-wasm-mov")) return "browser MOV (WASM)";
  if (trimmed.startsWith("browser-wasm-rho")) return "browser rho (WASM)";
  return trimmed;
}
