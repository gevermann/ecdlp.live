import { describe, expect, it } from "vitest";
import {
  computeDropProgress,
  computeNextTickDelayMs,
  computeUpcomingDropMeta,
  DROP_APPROACHING_WINDOW_MS,
  DROP_FINAL_MINUTE_MS,
  DROP_IMMINENT_MS,
  resolveDropPhase,
} from "@/lib/useDropCountdown";
import { formatDropClock, formatResetRemaining } from "@/lib/format";
import { dailyAnchorForDate } from "@worker/curves";

describe("useDropCountdown pure timing & formatting", () => {
  it("computes the exact upcoming UTC midnight drand round and timestamp", () => {
    const dec11 = dailyAnchorForDate("2026-12-11");
    const meta = computeUpcomingDropMeta(dec11.midnightSec);
    expect(meta).not.toBeNull();
    expect(meta?.targetUtcDate).toBe("2026-12-11");
    expect(meta?.round).toBe(dec11.round);
    expect(meta?.targetMs).toBe(dec11.beaconTimeSec * 1000);
    expect(meta?.challengeNumber).toBe(6); // Dec 6 = #1, Dec 11 = #6
  });

  it("transitions smoothly across quiet -> approaching -> final-minute -> imminent -> syncing -> live", () => {
    expect(resolveDropPhase(DROP_APPROACHING_WINDOW_MS + 5_000, "idle")).toBe("quiet");
    expect(resolveDropPhase(DROP_APPROACHING_WINDOW_MS + 5_000, "idle", true)).toBe("approaching");
    expect(resolveDropPhase(DROP_APPROACHING_WINDOW_MS, "idle")).toBe("approaching");
    expect(resolveDropPhase(DROP_FINAL_MINUTE_MS + 1, "idle")).toBe("approaching");
    expect(resolveDropPhase(DROP_FINAL_MINUTE_MS, "idle")).toBe("final-minute");
    expect(resolveDropPhase(DROP_IMMINENT_MS + 1, "idle")).toBe("final-minute");
    expect(resolveDropPhase(DROP_IMMINENT_MS, "idle")).toBe("imminent");
    expect(resolveDropPhase(0, "idle")).toBe("syncing");
    expect(resolveDropPhase(4_000, "syncing")).toBe("syncing");
    expect(resolveDropPhase(86_395_000, "live")).toBe("live");
  });

  it("aligns tick cadence cleanly (minute quiet, 1 Hz approaching/final-minute, 10 Hz imminent unless reduced-motion)", () => {
    // Quiet wake-up aligns to exact entry into the 10m approaching window when <1m away from T-10m
    expect(computeNextTickDelayMs(DROP_APPROACHING_WINDOW_MS + 12_000, "quiet", false)).toBe(12_040);
    // Approaching / final-minute tick at ~1s boundaries
    expect(computeNextTickDelayMs(42_500, "final-minute", false)).toBe(525);
    // Imminent ticks at ~100ms boundaries when motion allowed, 1s when reduced-motion
    expect(computeNextTickDelayMs(3_460, "imminent", false)).toBe(72);
    expect(computeNextTickDelayMs(3_460, "imminent", true)).toBe(485);
  });

  it("formats HH:MM:SS, MM:SS, MM:SS.t tenths, and seconds without freezing at <1m", () => {
    expect(formatResetRemaining(32)).toBe("32s");
    expect(formatResetRemaining(90)).toBe("1m");
    expect(formatResetRemaining(5_400)).toBe("1h 30m");

    expect(formatDropClock(5_422_000)).toBe("01:30:22");
    expect(formatDropClock(299_100)).toBe("05:00");
    expect(formatDropClock(32_000)).toBe("00:32");
    expect(formatDropClock(9_410, { showTenths: true })).toBe("00:09.5");
    expect(formatDropClock(9_410, { showTenths: false })).toBe("00:10");
    expect(formatDropClock(0, { showTenths: true })).toBe("00:00.0");
  });

  it("clamps hairline progress smoothly across [0, 1]", () => {
    expect(computeDropProgress(DROP_APPROACHING_WINDOW_MS + 1000)).toBe(0);
    expect(computeDropProgress(DROP_APPROACHING_WINDOW_MS / 2)).toBeCloseTo(0.5, 5);
    expect(computeDropProgress(0)).toBe(1);
    expect(computeDropProgress(-500)).toBe(1);
  });
});
