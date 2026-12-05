import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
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
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;

  const pad2 = (n: number) => String(n).padStart(2, "0");
  const pad3 = (n: number) => String(n).padStart(3, "0");

  if (days > 0) {
    return `${days}d ${pad2(hours)}h ${pad2(mins)}m ${pad2(secs)}s`;
  }
  if (hours > 0) {
    return `${hours}h ${pad2(mins)}m ${pad2(secs)}s`;
  }
  if (mins > 0) {
    return `${mins}m ${pad2(secs)}.${pad3(remMs)}s`;
  }
  return `${secs}.${pad3(remMs)}s`;
}

export function formatCountdownSec(sec: number): string {
  const clamped = Math.max(0, Math.floor(sec));
  const h = Math.floor(clamped / 3600);
  const m = Math.floor((clamped % 3600) / 60);
  const s = clamped % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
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
