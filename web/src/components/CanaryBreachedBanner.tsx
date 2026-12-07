import { ArrowUpRight, Download } from "lucide-react";
import { formatDurationMs, formatReadableUtcDate } from "@/lib/format";
import { proofBundleUrl, type BreachedCanaryAlert } from "@/lib/api";
import type { CurveId } from "@worker/curves";

interface CanaryBreachedBannerProps {
  breaches: BreachedCanaryAlert[];
  isStaging?: boolean;
  onOpenCurve: (curveId: CurveId, utcDate?: string) => void;
}

/**
 * Global deep-crimson alert banner raised the first time ANY curve
 * below the Production Use Line (Ed25519/X25519, secp256k1, P-256, P-384)
 * receives a cryptographically validated signature.
 */
export function CanaryBreachedBanner({
  breaches,
  isStaging = false,
  onOpenCurve,
}: CanaryBreachedBannerProps) {
  if (breaches.length === 0) return null;

  const primary = breaches[0];
  const others = breaches.slice(1);

  return (
    <div
      role="alert"
      data-testid="production-breach-banner"
      className="bg-[#6B1018] text-[#F4EFE6] border-b-2 border-[#3E080D]"
    >
      <div className="mx-auto flex max-w-[1060px] flex-col gap-3 px-5 py-3.5 sm:px-8 lg:flex-row lg:items-center lg:justify-between">
        <div className="space-y-0.5 min-w-0">
          <div className="text-base sm:text-lg font-semibold tracking-[-0.015em] text-[#FAF7F1]">
            Production curve breached: {primary.displayName} validated signature recorded
            {isStaging ? " (Staging test)" : ""}
          </div>
          <p className="text-xs text-[#F4EFE6]/85 tabular">
            First break below production line by {primary.handle} · round #{primary.round} (
            {formatReadableUtcDate(primary.utcDate)}) · {formatDurationMs(primary.solveMs)}
            {others.length > 0 && (
              <>
                {` · +${others.length} other production ${others.length === 1 ? "curve" : "curves"} (`}
                {others.map((b, i) => (
                  <span key={b.id}>
                    {i > 0 ? ", " : ""}
                    <button
                      type="button"
                      onClick={() => onOpenCurve(b.curveId, b.utcDate)}
                      className="underline underline-offset-2 hover:text-white cursor-pointer"
                    >
                      {b.displayName}
                    </button>
                  </span>
                ))}
                {")"}
              </>
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => onOpenCurve(primary.curveId, primary.utcDate)}
            className="pressable inline-flex h-8 items-center gap-1.5 rounded-[3px] border border-[#F4EFE6]/40 px-3 text-xs text-[#FAF7F1] hover:bg-[#F4EFE6]/12 cursor-pointer"
          >
            <span>Inspect proof</span>
            <ArrowUpRight className="h-3.5 w-3.5" />
          </button>

          <a
            href={proofBundleUrl(primary.id)}
            download
            className="pressable inline-flex h-8 items-center gap-1.5 rounded-[3px] bg-[#FAF7F1] px-3.5 text-xs font-medium text-[#6B1018] hover:bg-white"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Download verification bundle</span>
          </a>
        </div>
      </div>
    </div>
  );
}
