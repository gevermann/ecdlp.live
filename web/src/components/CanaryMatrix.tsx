import { ArrowRight } from "lucide-react";
import { WatchfulCanary } from "@/components/WatchfulCanary";
import { cn, formatDurationMs } from "@/lib/format";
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

  const renderRow = (curve: CurveOverviewItem) => {
    const p = CURVE_PRESENTATION[curve.id];
    const best = curve.allTimeRecord;
    const isBreachedProduction = curve.belowProductionLine && best !== null;
    const logWidthPct = Math.max(9, Math.round((p.log2Work / 192) * 100));
    const rhoGhostPct =
      p.rhoLog2Work && p.rhoLog2Work > p.log2Work
        ? Math.min(99, Math.round((p.rhoLog2Work / 192) * 100))
        : null;
    // Subtle micro-rhythm tier breathing on the Prime ladder so Marathon (80/96b) & Legacy stand out
    const addTierBreathing =
      !isPairingTrack && (curve.id === "ecdlp-80" || curve.id === "eccp-109");

    const meterTooltip = p.secondaryFrontLabel
      ? `Effective classical security: ${p.rhoShort} (${p.log2Work}-bit on shared /192 log₂ scale). ${p.secondaryFrontLabel}.`
      : `Estimated Pollard's rho work: ${p.rhoShort} ops (${p.log2Work}-bit log₂ scale, not a completion or safety percentage)`;

    return (
      <li
        key={curve.id}
        data-curve-id={curve.id}
        data-track={curve.track}
        data-production={curve.belowProductionLine ? "true" : "false"}
        className={cn(addTierBreathing && "pt-2")}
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
          className="group block sm:grid sm:grid-cols-[minmax(0,1fr)_176px_200px] sm:items-center gap-x-4 rounded-[3px] border py-2.5 sm:py-2 px-4 transition-colors duration-150 hover:brightness-[0.97]"
        >
          {/* Mobile + Desktop Col 1: Curve identity, category & solver/domain context */}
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
                {p.embeddingDegree !== undefined && (
                  <span className="font-mono text-[11px] leading-[1.25] text-[#574A45] whitespace-nowrap">
                    k={p.embeddingDegree}
                  </span>
                )}
                {p.specAlias && (
                  <span className="hidden md:inline text-xs leading-[1.25] text-[#574A45]">
                    · {p.specAlias}
                  </span>
                )}
                {p.drandAnchorNote && (
                  <span className="hidden md:inline font-mono text-[11px] leading-[1.25] font-medium text-[#27543E] whitespace-nowrap">
                    · {p.drandAnchorNote}
                  </span>
                )}
              </div>

              {/* Mobile-only compact work indicator so difficulty never disappears at 390px */}
              <span
                className="sm:hidden font-mono text-xs font-semibold tabular shrink-0"
                style={{ color: p.accent }}
                title={meterTooltip}
              >
                {p.rhoShort}
                {isPairingTrack ? "" : " ops"}
              </span>
            </div>

            <p className="hidden sm:block mt-0.5 text-[12.5px] leading-[1.25] text-[#4C3F3B] truncate">
              {p.useCase}
            </p>
            <p className="sm:hidden mt-0.5 text-[12.5px] text-[#4C3F3B] leading-snug">
              {p.mobileSummary}
            </p>
          </div>

          {/* Desktop Col 2: Explicit logarithmic work meter (shared /192 log2 scale across both tracks) */}
          <div className="hidden sm:flex flex-col justify-center gap-1" title={meterTooltip}>
            <div className="flex items-center gap-2.5">
              <div
                role="meter"
                aria-label={
                  isPairingTrack
                    ? `Effective classical security: ${p.rhoShort} (shared log2 scale)`
                    : `Estimated Pollard's rho work: ${p.rhoShort} operations (logarithmic scale)`
                }
                aria-valuemin={0}
                aria-valuemax={192}
                aria-valuenow={p.log2Work}
                className="relative flex-1 h-[6px] rounded-full bg-[#1B1414]/12 overflow-hidden"
              >
                {/* Ghost upper front showing G1 Pollard's rho when GT MOV/exTNFS is the tighter limit */}
                {rhoGhostPct !== null && (
                  <div
                    aria-hidden="true"
                    className="absolute inset-y-0 left-0 rounded-full border-r-[2px] border-[#1B1414]/45 bg-[#1B1414]/10"
                    style={{ width: `${rhoGhostPct}%` }}
                  />
                )}
                <div
                  className="relative h-full rounded-full transition-all duration-300"
                  style={{
                    width: `${logWidthPct}%`,
                    backgroundColor: p.accent,
                  }}
                />
              </div>
              <span className="font-mono text-xs font-semibold text-[#1B1414] tabular w-12 text-right shrink-0">
                {p.rhoShort}
              </span>
            </div>
            {p.bottleneckLabel && (
              <div className="font-mono text-[10px] leading-none text-[#574A45] truncate">
                {p.bottleneckLabel}
              </div>
            )}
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
                <div className="text-xs font-medium text-[#524541] whitespace-nowrap">
                  No verified solution
                </div>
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
    <section
      aria-labelledby="speedrun-ladder-heading"
      data-ladder-track={track}
      className="space-y-1.5"
    >
      {/* Clean column headers aligned flush with row px-4 padding */}
      <div className="hidden sm:grid sm:grid-cols-[minmax(0,1fr)_176px_200px] items-baseline gap-x-4 px-4 pb-0.5 leading-4 text-xs font-medium text-[#574A45]">
        <h2 id="speedrun-ladder-heading" className="font-medium">
          {isPairingTrack ? "Pairing curve (G₁)" : "Curve"}
        </h2>
        <span
          className="metric-dotted justify-self-start"
          title={
            isPairingTrack
              ? "Effective classical work: min(G₁ Pollard's rho, G_T MOV/exTNFS), plotted on the exact same /192 log₂ scale as Prime curves. Faint bar extension marks G₁ rho when G_T is weaker."
              : `Expected Pollard's rho operations (√n). Bar width uses a logarithmic scale (log₂ ops) so all ${sortedCurves.length} curves fit on one ladder.`
          }
        >
          {isPairingTrack ? "Effective work" : "Expected ops"}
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
          {isPairingTrack ? "Pairing ladder" : "Curve ladder"}
        </h2>
        <span className="text-[11.5px]">All-time best</span>
      </div>

      {/* Above Production Use Line */}
      <ul className="space-y-1.5 sm:space-y-[5px]">{aboveLine.map(renderRow)}</ul>

      {/* Production Use Line — single continuous dashed rule passing directly under perched canary */}
      <div
        role="separator"
        aria-label={
          isPairingTrack
            ? "Production use threshold — pairing curves below secure live Ethereum, Zcash, Filecoin, and drand consensus; first verified signature triggers a global breach alert"
            : "Production use threshold — curves below protect live internet infrastructure; first verified signature triggers a global breach alert"
        }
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
