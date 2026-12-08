import { ArrowUpRight, Download } from "lucide-react";
import { formatDurationMs, formatReadableUtcDate } from "@/lib/format";
import {
  proofBundleUrl,
  specialProofBundleUrl,
  type BreachedCanaryAlert,
  type BreachedSpecialKeyAlert,
} from "@/lib/api";
import { getCurveMeta, type CurveId } from "@worker/curves";
import type { SpecialKeySlug } from "@worker/specialKeys";

interface CanaryBreachedBannerProps {
  breaches: BreachedCanaryAlert[];
  specialBreaches?: BreachedSpecialKeyAlert[];
  isStaging?: boolean;
  onOpenCurve: (curveId: CurveId, utcDate?: string) => void;
  onOpenSpecial?: (slug: SpecialKeySlug) => void;
}

/**
 * Global deep-crimson alert banner raised the first time ANY curve below the
 * Production Use Line OR ANY tracked Famous Public Key receives a cryptographically
 * validated signature.
 */
export function CanaryBreachedBanner({
  breaches,
  specialBreaches = [],
  isStaging = false,
  onOpenCurve,
  onOpenSpecial,
}: CanaryBreachedBannerProps) {
  if (breaches.length === 0 && specialBreaches.length === 0) return null;

  const hasSpecial = specialBreaches.length > 0;
  const hasProd = breaches.length > 0;
  const breachSource = hasSpecial && hasProd ? "both" : hasSpecial ? "special" : "production";

  // When a famous key is breached, elevate it with an unmistakable broadsheet alert;
  // when a production curve is breached, preserve existing production headline + links.
  if (hasSpecial) {
    const primarySpecial = specialBreaches[0];
    const otherSpecials = specialBreaches.slice(1);
    const curveMeta = getCurveMeta(primarySpecial.curveId);
    const verifiedUtcDate = new Date(primarySpecial.verifiedAtMs).toISOString().slice(0, 10);

    return (
      <div
        role="alert"
        data-testid="production-breach-banner"
        data-breach-source={breachSource}
        className="bg-[#6B1018] text-[#F4EFE6] border-b-2 border-[#3E080D]"
      >
        <div className="mx-auto flex max-w-[1060px] flex-col gap-4 px-5 py-6 sm:px-8 sm:py-7 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-1.5 min-w-0">
            <div className="font-editorial text-2xl sm:text-[30px] font-semibold tracking-[-0.02em] leading-[1.15] text-[#FAF7F1]">
              Famous public key breached: {primarySpecial.name} ({curveMeta.displayName})
              {isStaging ? " (Staging test)" : ""}
            </div>
            <p className="text-sm text-[#F4EFE6]/90 leading-snug">
              Validated signature recorded by{" "}
              <span className="font-semibold text-white">{primarySpecial.handle}</span> ·{" "}
              <span className="tabular">{formatReadableUtcDate(verifiedUtcDate)} UTC</span>.{" "}
              {primarySpecial.breachInterpretation}
            </p>
            {(otherSpecials.length > 0 || breaches.length > 0) && (
              <p className="text-xs text-[#F4EFE6]/80 tabular pt-0.5">
                {otherSpecials.length > 0 && (
                  <>
                    +{otherSpecials.length} other famous{" "}
                    {otherSpecials.length === 1 ? "key" : "keys"} (
                    {otherSpecials.map((s, i) => (
                      <span key={s.id}>
                        {i > 0 ? ", " : ""}
                        <button
                          type="button"
                          onClick={() => onOpenSpecial?.(s.slug)}
                          className="underline underline-offset-2 hover:text-white cursor-pointer"
                        >
                          {s.name}
                        </button>
                      </span>
                    ))}
                    )
                  </>
                )}
                {otherSpecials.length > 0 && breaches.length > 0 ? " · " : ""}
                {breaches.length > 0 && (
                  <>
                    Also breached below the Production Use Line:{" "}
                    {breaches.map((b, i) => (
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
                  </>
                )}
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => onOpenSpecial?.(primarySpecial.slug)}
              className="pressable inline-flex h-9 items-center gap-1.5 rounded-[3px] border border-[#F4EFE6]/45 px-3.5 text-xs font-medium text-[#FAF7F1] hover:bg-[#F4EFE6]/12 cursor-pointer"
            >
              <span>Inspect proof</span>
              <ArrowUpRight className="h-3.5 w-3.5" />
            </button>

            <a
              href={specialProofBundleUrl(primarySpecial.id)}
              download
              className="pressable inline-flex h-9 items-center gap-1.5 rounded-[3px] bg-[#FAF7F1] px-4 text-xs font-semibold text-[#6B1018] hover:bg-white"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Download verification bundle</span>
            </a>
          </div>
        </div>
      </div>
    );
  }

  const primary = breaches[0];
  const others = breaches.slice(1);

  return (
    <div
      role="alert"
      data-testid="production-breach-banner"
      data-breach-source={breachSource}
      className="bg-[#6B1018] text-[#F4EFE6] border-b-2 border-[#3E080D]"
    >
      <div className="mx-auto flex max-w-[1060px] flex-col gap-3.5 px-5 py-5 sm:px-8 sm:py-6 lg:flex-row lg:items-center lg:justify-between">
        <div className="space-y-1 min-w-0">
          <div className="font-editorial text-xl sm:text-[26px] font-semibold tracking-[-0.02em] leading-[1.15] text-[#FAF7F1]">
            Production curve breached: {primary.displayName} validated signature recorded
            {isStaging ? " (Staging test)" : ""}
          </div>
          <p className="text-xs sm:text-[13px] text-[#F4EFE6]/85 tabular">
            First break below the Production Use Line by {primary.handle} · round #{primary.round} (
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
            className="pressable inline-flex h-9 items-center gap-1.5 rounded-[3px] border border-[#F4EFE6]/45 px-3.5 text-xs font-medium text-[#FAF7F1] hover:bg-[#F4EFE6]/12 cursor-pointer"
          >
            <span>Inspect proof</span>
            <ArrowUpRight className="h-3.5 w-3.5" />
          </button>

          <a
            href={proofBundleUrl(primary.id)}
            download
            className="pressable inline-flex h-9 items-center gap-1.5 rounded-[3px] bg-[#FAF7F1] px-4 text-xs font-semibold text-[#6B1018] hover:bg-white"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Download verification bundle</span>
          </a>
        </div>
      </div>
    </div>
  );
}
