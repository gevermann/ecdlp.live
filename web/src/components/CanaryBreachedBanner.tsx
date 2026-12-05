import { Download, ShieldAlert, ArrowUpRight } from "lucide-react";
import { formatDurationMs } from "@/lib/format";
import { proofBundleUrl, type BreachedCanaryAlert } from "@/lib/api";
import type { CurveId } from "@worker/curves";

interface CanaryBreachedBannerProps {
  breaches: BreachedCanaryAlert[];
  onOpenCurve: (curveId: CurveId) => void;
}

/**
 * Full-width high-visibility crimson crisis banner rendered only when a 256/384-bit
 * production canary curve (secp256k1, P-256, Ed25519/X25519, or P-384) has a verified break.
 */
export function CanaryBreachedBanner({
  breaches,
  onOpenCurve,
}: CanaryBreachedBannerProps) {
  if (breaches.length === 0) return null;

  const primary = breaches[0];

  return (
    <div
      role="alert"
      className="border-b border-[#FF3B3B] bg-[#24090B] text-[#FFE8E8]"
    >
      <div className="mx-auto flex max-w-[1360px] flex-col gap-3 px-4 py-3.5 sm:px-6 lg:flex-row lg:items-center lg:justify-between lg:px-8">
        <div className="flex items-start gap-3 min-w-0">
          <span className="mt-0.5 inline-flex h-7 w-7 items-center justify-center rounded-[4px] border border-[#FF3B3B] bg-[#FF3B3B]/20 text-[#FF5252] shrink-0">
            <ShieldAlert className="h-4 w-4" />
          </span>
          <div className="min-w-0 space-y-0.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-xs font-bold tracking-[0.06em] text-[#FF5252]">
                CANARY BREACHED
              </span>
              <span className="font-mono text-xs text-[#FFB3B3]">
                {breaches.length === 1
                  ? `${primary.displayName} discrete log cryptographically verified broken`
                  : `${breaches.length} production canary curves verified broken (${breaches.map((b) => b.displayName).join(", ")})`}
              </span>
            </div>
            <p className="font-mono text-[11px] text-[#E6B8B8] tabular">
              First Blood: <strong className="text-white">{primary.handle}</strong> · round #
              {primary.round} ({primary.utcDate}) · elapsed{" "}
              <strong className="text-white">{formatDurationMs(primary.solveMs)}</strong>
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => onOpenCurve(primary.curveId)}
            className="pressable inline-flex h-8 items-center gap-1.5 rounded-[4px] border border-[#FF6B6B]/60 bg-[#3B1014] px-3 text-xs font-medium text-white hover:bg-[#4F151A] cursor-pointer"
          >
            <span>Inspect {primary.displayName}</span>
            <ArrowUpRight className="h-3.5 w-3.5" />
          </button>

          <a
            href={proofBundleUrl(primary.id)}
            download
            className="pressable inline-flex h-8 items-center gap-1.5 rounded-[4px] border border-[#FF3B3B] bg-[#FF3B3B] px-3 text-xs font-semibold text-[#070809] hover:bg-[#FF5959]"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Download Offline Verification Bundle</span>
          </a>
        </div>
      </div>
    </div>
  );
}
