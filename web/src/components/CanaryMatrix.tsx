import type { CSSProperties } from "react";
import { ArrowRight } from "lucide-react";
import { Pow2 } from "@/components/MathText";
import { WatchfulCanary } from "@/components/WatchfulCanary";
import { cn, formatDurationMs, formatReadableUtcDate } from "@/lib/format";
import { CURVE_PRESENTATION } from "@/lib/humanCopy";
import type { CurveOverviewItem } from "@/lib/api";
import {
  PAIRING_CURVES,
  PRIME_CURVES,
  type CurveId,
  type CurveTrack,
} from "@worker/curves";

interface CanaryMatrixProps {
  curves: CurveOverviewItem[];
  track?: CurveTrack;
  onOpenCurve: (curveId: CurveId) => void;
}

export function CanaryMatrix({
  curves,
  track = "prime",
  onOpenCurve,
}: CanaryMatrixProps) {
  const isPairingTrack = track === "pairing";
  const trackOrder: readonly CurveId[] = (
    isPairingTrack ? PAIRING_CURVES : PRIME_CURVES
  ).map((c) => c.id);

  const byId = new Map<CurveId, CurveOverviewItem>(curves.map((c) => [c.id, c]));
  const sortedCurves = trackOrder
    .map((id) => byId.get(id))
    .filter((c): c is CurveOverviewItem => Boolean(c));

  const aboveLine = sortedCurves.filter((c) => !c.belowProductionLine);
  const belowLine = sortedCurves.filter((c) => c.belowProductionLine);
  const anyProductionBreached = belowLine.some((c) => c.allTimeRecord !== null);

  const renderRow = (curve: CurveOverviewItem, idx: number) => {
    const p = CURVE_PRESENTATION[curve.id];
    const best = curve.allTimeRecord;
    const isBreachedProduction = curve.belowProductionLine && best !== null;
    const logWidthPct = Math.max(9, Math.round((p.log2Work / 192) * 100));
    // Subtle heavier ledger rule between Sprint -> Marathon and Marathon -> Legacy
    const isTierBoundary = isPairingTrack
      ? curve.id === "ss-128" || curve.id === "ss-256"
      : curve.id === "ecdlp-80" || curve.id === "eccp-109";

    const meterTooltip = p.secondaryFrontLabel
      ? `Effective classical security: ${p.log2Work}-bit on shared /192 log2 scale (${p.secondaryFrontLabel}).`
      : `Estimated Pollard's rho work: ${p.log2Work}-bit on shared /192 log2 scale (not a completion or safety percentage)`;

    const washStyle = {
      "--row-wash": p.rowWash,
      "--row-wash-hover": p.rowWashHover,
    } as CSSProperties;

    return (
      <li
        key={curve.id}
        data-curve-id={curve.id}
        data-track={curve.track}
        data-production={curve.belowProductionLine ? "true" : "false"}
        className={cn(
          idx > 0 && (isTierBoundary ? "border-t border-ink/18" : "border-t border-ink/9")
        )}
      >
        <a
          href={`/curve/${curve.id}`}
          onClick={(e) => {
            e.preventDefault();
            onOpenCurve(curve.id);
          }}
          style={washStyle}
          className="ledger-specimen-row group block sm:grid sm:grid-cols-[minmax(0,1fr)_176px_200px] sm:items-center gap-x-4 py-2.5 sm:py-[9px] px-3 sm:px-3.5"
        >
          {/* Mobile + Desktop Col 1: Specimen dot, curve identity & context */}
          <div className="min-w-0">
            <div className="flex items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 min-w-0">
                <span
                  aria-hidden="true"
                  className="inline-block h-[7px] w-[7px] rounded-full shrink-0"
                  style={{ backgroundColor: p.accent }}
                />
                <span className="text-[15px] leading-[1.25] font-semibold tracking-[-0.015em] text-ink group-hover:text-oxblood transition-colors">
                  {p.curveName}
                </span>
                <span
                  style={{ color: p.accent }}
                  className="text-[11.5px] leading-[1.25] font-medium whitespace-nowrap"
                >
                  {p.bandLabel}
                </span>
                {p.specAlias && (
                  <span className="hidden md:inline text-xs leading-[1.25] text-ink-muted">
                    · {p.specAlias}
                  </span>
                )}
              </div>

              {/* Mobile-only compact work indicator so difficulty never disappears at 390px */}
              <span
                className="sm:hidden text-xs font-semibold tabular shrink-0"
                style={{ color: p.accent }}
                title={meterTooltip}
              >
                <Pow2 exp={p.log2Work} approx={p.rhoApprox} suffix="ops" />
              </span>
            </div>

            <p className="hidden sm:block mt-0.5 pl-[15px] text-[12.5px] leading-[1.25] text-ink-body truncate">
              {p.useCase}
            </p>
            <p className="sm:hidden mt-0.5 pl-[15px] text-[12.5px] text-ink-body leading-snug">
              {p.mobileSummary}
            </p>
          </div>

          {/* Desktop Col 2: Vernier drafting log2 work scale (shared /192 scale across both tracks) */}
          <div className="hidden sm:flex items-center gap-2.5" title={meterTooltip}>
            <div
              role="meter"
              aria-label={
                isPairingTrack
                  ? `Effective classical security: ${p.log2Work}-bit (shared /192 log2 scale)`
                  : `Estimated Pollard's rho work: ${p.log2Work}-bit (shared /192 log2 scale)`
              }
              aria-valuemin={0}
              aria-valuemax={192}
              aria-valuenow={p.log2Work}
              className="relative flex-1 h-[5px] rounded-[1px] bg-ink/12 overflow-visible"
            >
              {/* Delicate vernier calibration hairlines at 2^64 (33.3%) and 2^128 (66.7%) */}
              <span
                aria-hidden="true"
                className="pointer-events-none absolute left-1/3 -top-[2px] h-[9px] w-px bg-ink/16"
              />
              <span
                aria-hidden="true"
                className="pointer-events-none absolute left-2/3 -top-[2px] h-[9px] w-px bg-ink/16"
              />
              <div
                className="relative h-full rounded-[1px] transition-all duration-300"
                style={{
                  width: `${logWidthPct}%`,
                  backgroundColor: p.accent,
                }}
              />
            </div>
            <span className="text-xs font-semibold text-ink tabular w-12 text-right shrink-0">
              <Pow2 exp={p.log2Work} approx={p.rhoApprox} />
            </span>
          </div>

          {/* Mobile + Desktop Col 3: All-time fastest verified proof */}
          <div className="mt-2 pt-2 pl-[15px] border-t border-ink/8 sm:mt-0 sm:pt-0 sm:pl-0 sm:border-t-0 flex items-center justify-between sm:justify-end gap-2.5 shrink-0 sm:text-right">
            <div className="min-w-0">
              {isBreachedProduction && best ? (
                <>
                  <div className="text-xs font-semibold text-crimson tabular whitespace-nowrap">
                    Breached · {formatDurationMs(best.solveMs)}
                  </div>
                  <div className="text-[11.5px] text-ink-body whitespace-nowrap">
                    {best.handle} · {formatReadableUtcDate(best.utcDate)}
                  </div>
                </>
              ) : best ? (
                <>
                  <div className="text-[13.5px] leading-[1.25] font-semibold text-ink tabular whitespace-nowrap">
                    {formatDurationMs(best.solveMs)}
                  </div>
                  <div className="mt-0.5 text-[11.5px] leading-[1.25] text-ink-body whitespace-nowrap">
                    <span>{best.handle}</span>
                    {" · "}
                    <span className="text-ink-muted">{formatReadableUtcDate(best.utcDate)}</span>
                  </div>
                </>
              ) : (
                <div className="text-xs text-ink-muted italic font-editorial tracking-[0.005em] whitespace-nowrap">
                  Unbroken
                </div>
              )}
            </div>
            <ArrowRight className="h-3.5 w-3.5 text-ink-muted/80 group-hover:text-oxblood transition-transform duration-150 group-hover:translate-x-0.5 shrink-0" />
          </div>
        </a>
      </li>
    );
  };

  const lineColor = anyProductionBreached
    ? "var(--accent-crimson)"
    : "var(--accent-prod-line)";

  return (
    <section
      aria-labelledby="speedrun-ladder-heading"
      data-ladder-track={track}
      className="space-y-1"
    >
      {/* Clean column headers aligned flush with specimen ledger rows */}
      <div className="hidden sm:grid sm:grid-cols-[minmax(0,1fr)_176px_200px] items-baseline gap-x-4 px-3.5 pb-1 leading-4 text-xs font-medium text-ink-muted">
        <h2 id="speedrun-ladder-heading" className="font-medium pl-[15px]">
          Curve
        </h2>
        <span
          className="metric-dotted justify-self-start"
          title={
            isPairingTrack
              ? "Effective classical work on the shared /192 log2 scale across both tracks: min(curve Pollard's rho, pairing target-field MOV/exTNFS)."
              : `Expected Pollard's rho operations (√n) on the shared /192 log2 scale across all ${sortedCurves.length} curves.`
          }
        >
          Expected ops
        </span>
        <span
          className="metric-dotted text-right justify-self-end pr-6"
          title="Fastest verified break of all time for each curve (elapsed time since challenge published)."
        >
          All-time best
        </span>
      </div>
      <div className="sm:hidden flex items-baseline justify-between px-3 pb-1 text-xs font-medium text-ink-muted">
        <h2 id="speedrun-ladder-heading-mobile" className="font-medium">
          Curve ladder
        </h2>
        <span className="text-[11.5px]">All-time best</span>
      </div>

      {/* Above Production Use Line — open-paper specimen ledger framed solely by top/bottom ink hairlines */}
      <ul className="border-t border-b border-ink/14">{aboveLine.map(renderRow)}</ul>

      {/* Production Use Line — continuous dashed crimson wire with painterly finch perched directly on it */}
      <div
        role="separator"
        aria-label={
          isPairingTrack
            ? "Production use threshold — pairing curves below secure live Ethereum, Zcash, Filecoin, and drand consensus; first verified signature triggers a global breach alert"
            : "Production use threshold — curves below protect live internet infrastructure; first verified signature triggers a global breach alert"
        }
        data-testid="production-use-line"
        className="pt-1 pb-1.5 space-y-1"
      >
        <div className="flex items-end gap-3">
          <span
            className="font-editorial italic text-[14px] font-medium mb-[3px] shrink-0 leading-none"
            style={{ color: lineColor }}
          >
            Production use line
          </span>

          <div
            data-testid="production-line-canary"
            className="flex-1 min-w-[116px]"
          >
            <WatchfulCanary
              breached={anyProductionBreached}
              lineColor={lineColor}
            />
          </div>

          {anyProductionBreached && (
            <span className="hidden sm:inline mb-[4px] text-xs font-semibold text-crimson shrink-0 leading-none">
              Production curve breached
            </span>
          )}
        </div>
        {anyProductionBreached && (
          <p className="sm:hidden text-[11.5px] font-medium text-crimson leading-snug">
            A production curve below has a verified break.
          </p>
        )}
      </div>

      {/* Below Production Use Line — guarded load-bearing curves */}
      <ul className="border-t border-b border-ink/16">{belowLine.map(renderRow)}</ul>
    </section>
  );
}
