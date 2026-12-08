import { ArrowUpRight } from "lucide-react";
import { ALL_CURVES, todayUtcDate } from "@worker/curves";

/**
 * Synchronous frame-1 staging detection (prevents layout shift after hydration).
 */
export function isStagingEnvironment(): boolean {
  if (typeof window === "undefined") return false;
  if (window.location.hostname === "staging.ecdlp.live") return true;
  if (typeof document !== "undefined") {
    const meta = document.querySelector('meta[name="ecdlp-env"]');
    if (meta?.getAttribute("content") === "staging") return true;
  }
  return false;
}

/**
 * Archival warm-ochre parchment ribbon rendered above TelemetryHeader on staging.ecdlp.live.
 * Non-sticky so scrolling naturally dismisses it while keeping the header pinned at top-0.
 */
export function StagingBanner() {
  const today = todayUtcDate();
  const scheduledCount = ALL_CURVES.filter(
    (c) => c.startDate !== undefined && c.startDate > today
  ).length;
  const previewSuffix =
    scheduledCount > 0
      ? ` · Previewing ${scheduledCount} scheduled ${scheduledCount === 1 ? "curve" : "curves"}`
      : "";
  const previewMobileSuffix =
    scheduledCount > 0 ? ` · +${scheduledCount} scheduled` : "";

  return (
    <div
      role="region"
      aria-label="Staging environment notice"
      data-testid="staging-banner"
      className="w-full bg-staging-bg border-b border-b-ochre/35 text-ink-body"
    >
      <div className="mx-auto max-w-[920px] min-h-[30px] px-5 sm:px-8 py-1.5 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <div className="flex items-center gap-2 min-w-0">
          <span
            aria-hidden="true"
            className="inline-block h-1.5 w-1.5 rounded-[1px] bg-ochre shrink-0"
          />
          <span className="text-[11.5px] font-semibold tracking-[0.04em] text-staging-label">
            STAGING
          </span>
          <span className="hidden sm:inline text-[11.5px] text-ink-body">
            · Separate database · Not production{previewSuffix}
          </span>
          <span className="sm:hidden text-[11.5px] text-ink-body">
            · Separate DB{previewMobileSuffix}
          </span>
        </div>

        <a
          href="https://ecdlp.live/"
          className="editorial-link inline-flex items-center gap-1 text-[11.5px] font-medium text-oxblood whitespace-nowrap"
        >
          <span>Production (ecdlp.live)</span>
          <ArrowUpRight className="h-3 w-3" />
        </a>
      </div>
    </div>
  );
}
