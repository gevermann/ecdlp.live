import { ArrowRight } from "lucide-react";
import { WatchfulCanary } from "@/components/WatchfulCanary";
import { formatDurationMs } from "@/lib/format";
import { CURVE_PRESENTATION } from "@/lib/humanCopy";
import type { CurveOverviewItem } from "@/lib/api";
import { DIFFICULTY_ORDER, type CurveId } from "@worker/curves";

interface CanaryMatrixProps {
  curves: CurveOverviewItem[];
  onOpenCurve: (curveId: CurveId) => void;
}

export function CanaryMatrix({
  curves,
  onOpenCurve,
}: CanaryMatrixProps) {
  const byId = new Map<CurveId, CurveOverviewItem>(curves.map((c) => [c.id, c]));
  const sortedCurves = DIFFICULTY_ORDER.map((id) => byId.get(id)).filter(
    (c): c is CurveOverviewItem => Boolean(c)
  );

  const aboveLine = sortedCurves.filter((c) => !c.belowProductionLine);
  const belowLine = sortedCurves.filter((c) => c.belowProductionLine);
  const anyProductionBreached = belowLine.some((c) => c.allTimeRecord !== null);

  const renderRow = (curve: CurveOverviewItem) => {
    const p = CURVE_PRESENTATION[curve.id];
    const best = curve.allTimeRecord;
    const isBreachedProduction = curve.belowProductionLine && best !== null;
    const logWidthPct = Math.max(9, Math.round((p.log2Work / 192) * 100));

    return (
      <li
        key={curve.id}
        data-curve-id={curve.id}
        data-production={curve.belowProductionLine ? "true" : "false"}
      >
        <a
          href={`/curve/${curve.id}`}
          onClick={(e) => {
            e.preventDefault();
            onOpenCurve(curve.id);
          }}
          style={{
            backgroundColor: p.rowBg,
            borderColor: p.rowBorder,
          }}
          className="group block sm:grid sm:grid-cols-[minmax(0,1fr)_168px_206px] sm:items-center gap-x-4 rounded-[3px] border py-2.5 sm:py-2 px-4 transition-colors duration-150 hover:brightness-[0.97]"
        >
          {/* Mobile + Desktop Col 1: Curve identity, category & estimated runtime */}
          <div className="min-w-0">
            <div className="flex items-center justify-between gap-2">
              <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 min-w-0">
                <span className="font-mono text-[15px] leading-[1.25] font-semibold tracking-[-0.015em] text-[#1B1414] group-hover:text-[#6D2222] transition-colors">
                  {p.curveName}
                </span>
                <span
                  style={{ color: p.accent }}
                  className="text-[11.5px] leading-[1.25] font-medium whitespace-nowrap"
                >
                  {p.bandLabel}
                </span>
                {p.specAlias && (
                  <span className="hidden md:inline text-xs leading-[1.25] text-[#574A45]">
                    · {p.specAlias}
                  </span>
                )}
              </div>

              {/* Mobile-only compact work indicator so difficulty never disappears at 390px */}
              <span
                className="sm:hidden font-mono text-xs font-semibold tabular shrink-0"
                style={{ color: p.accent }}
                title={`Estimated Pollard's rho work: ${p.rhoShort} operations (log2 scale)`}
              >
                {p.rhoShort} ops
              </span>
            </div>

            <p className="hidden sm:block mt-0.5 text-[12.5px] leading-[1.25] text-[#4C3F3B] truncate">
              {p.useCase}
            </p>
            <p className="sm:hidden mt-0.5 text-[12.5px] text-[#4C3F3B] leading-snug">
              {p.mobileSummary}
            </p>
          </div>

          {/* Desktop Col 2: Explicit logarithmic work meter (log2 Pollard's rho ops) */}
          <div
            className="hidden sm:flex items-center gap-2.5"
            title={`Estimated Pollard's rho work: ${p.rhoShort} ops (${p.log2Work}-bit log₂ scale, not a completion or safety percentage)`}
          >
            <div
              role="meter"
              aria-label={`Estimated Pollard's rho work: ${p.rhoShort} operations (logarithmic scale)`}
              aria-valuemin={0}
              aria-valuemax={192}
              aria-valuenow={p.log2Work}
              className="relative flex-1 h-[6px] rounded-full bg-[#1B1414]/12 overflow-hidden"
            >
              <div
                className="h-full rounded-full transition-all duration-300"
                style={{
                  width: `${logWidthPct}%`,
                  backgroundColor: p.accent,
                }}
              />
            </div>
            <span className="font-mono text-xs font-semibold text-[#1B1414] tabular w-11 text-right shrink-0">
              {p.rhoShort}
            </span>
          </div>

          {/* Mobile + Desktop Col 3: All-time fastest verified proof */}
          <div className="mt-2 pt-2 border-t border-[#1B1414]/10 sm:mt-0 sm:pt-0 sm:border-t-0 flex items-center justify-between sm:justify-end gap-2.5 shrink-0 sm:text-right">
            <div className="min-w-0">
              {isBreachedProduction && best ? (
                <>
                  <div className="font-mono text-xs font-semibold text-[#A61C24] tabular whitespace-nowrap">
                    Breached · {formatDurationMs(best.solveMs)}
                  </div>
                  <div className="text-[11.5px] text-[#4C3F3B] whitespace-nowrap">
                    {best.handle} · {best.utcDate}
                  </div>
                </>
              ) : best ? (
                <>
                  <div className="font-mono text-[13px] leading-[1.25] font-semibold text-[#1B1414] tabular whitespace-nowrap">
                    {formatDurationMs(best.solveMs)}
                  </div>
                  <div className="mt-0.5 text-[11.5px] leading-[1.25] text-[#4C3F3B] whitespace-nowrap">
                    <span>{best.handle}</span>
                    {" · "}
                    <span className="text-[#574A45]">{best.utcDate}</span>
                  </div>
                </>
              ) : (
                <>
                  <div className="text-xs font-medium text-[#524541] whitespace-nowrap">
                    No verified solution
                  </div>
                </>
              )}
            </div>
            <ArrowRight className="h-3.5 w-3.5 text-[#574A45] group-hover:text-[#1B1414] transition-transform duration-150 group-hover:translate-x-0.5 shrink-0" />
          </div>
        </a>
      </li>
    );
  };

  const lineColor = anyProductionBreached ? "#A61C24" : "#7F1226";

  return (
    <section aria-labelledby="speedrun-ladder-heading" className="space-y-1.5">
      {/* Clean column headers aligned flush with row px-4 padding */}
      <div className="hidden sm:grid sm:grid-cols-[minmax(0,1fr)_168px_206px] items-baseline gap-x-4 px-4 pb-0.5 leading-4 text-xs font-medium text-[#574A45]">
        <h2 id="speedrun-ladder-heading" className="font-medium">
          Curve
        </h2>
        <span
          className="metric-dotted justify-self-start"
          title={`Expected Pollard's rho operations (√n). Bar width uses a logarithmic scale (log₂ ops) so all ${sortedCurves.length} curves fit on one ladder.`}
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
      <div className="sm:hidden flex items-baseline justify-between px-0.5 pb-1 text-xs font-medium text-[#574A45]">
        <h2 id="speedrun-ladder-heading-mobile" className="font-medium">
          Curve ladder
        </h2>
        <span className="text-[11.5px]">All-time best</span>
      </div>

      {/* Above Production Use Line */}
      <ul className="space-y-1.5 sm:space-y-[5px]">{aboveLine.map(renderRow)}</ul>

      {/* Production Use Line — single continuous dashed rule passing directly under perched canary */}
      <div
        role="separator"
        aria-label="Production use threshold — curves below protect live internet infrastructure; first verified signature triggers a global breach alert"
        data-testid="production-use-line"
        className="pt-0.5 pb-1 space-y-1"
      >
        <div className="flex items-end gap-3">
          <span
            className="text-xs font-semibold mb-[6px] shrink-0 leading-none"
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
            <span className="hidden sm:inline mb-[6px] text-xs font-semibold text-[#A61C24] shrink-0 leading-none">
              Production curve breached
            </span>
          )}
        </div>
        {anyProductionBreached && (
          <p className="sm:hidden text-[11.5px] font-medium text-[#A61C24] leading-snug">
            A production curve below has a verified break.
          </p>
        )}
      </div>

      {/* Below Production Use Line */}
      <ul className="space-y-1.5 sm:space-y-[5px] pt-0.5">{belowLine.map(renderRow)}</ul>
    </section>
  );
}
