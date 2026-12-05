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

export function CanaryMatrix({ curves, onOpenCurve }: CanaryMatrixProps) {
  const byId = new Map<CurveId, CurveOverviewItem>(curves.map((c) => [c.id, c]));
  const sortedCurves = DIFFICULTY_ORDER.map((id) => byId.get(id)).filter(
    (c): c is CurveOverviewItem => Boolean(c)
  );

  const aboveLine = sortedCurves.filter((c) => !c.belowProductionLine);
  const belowLine = sortedCurves.filter((c) => c.belowProductionLine);
  const anyProductionBreached = belowLine.some((c) => c.allTimeRecord !== null);

  const renderRow = (curve: CurveOverviewItem) => {
    const p = CURVE_PRESENTATION[curve.id];
    const solvedToday = curve.dailySolveCount > 0 && curve.dailyFirstBlood !== null;
    const best = curve.allTimeRecord;
    const isBreachedProduction = curve.belowProductionLine && best !== null;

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
            borderLeftColor: p.accent,
          }}
          className="group grid grid-cols-[minmax(0,1fr)_auto] sm:grid-cols-[minmax(0,1fr)_168px_176px] items-center gap-x-4 gap-y-1 rounded-[3px] border border-l-[6px] py-3 pl-3.5 pr-3 transition-all duration-150 hover:brightness-[0.97]"
        >
          {/* Curve Name FIRST + bold colored bit block + secondary use case */}
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <span className="font-mono text-[15.5px] font-semibold tracking-[-0.015em] text-[#1B1414] group-hover:text-[#6D2222] transition-colors">
                {p.curveName}
              </span>
              <span
                style={{ backgroundColor: p.accent }}
                className="inline-flex items-center rounded-[2px] px-1.5 py-[1.5px] font-mono text-[11px] font-semibold text-[#FAF7F1] tabular"
              >
                {curve.bits}b
              </span>
              {p.specAlias && (
                <span className="hidden md:inline font-mono text-[11px] text-[#5E504C]">
                  {p.specAlias}
                </span>
              )}
            </div>
            <p className="mt-0.5 text-[12.5px] text-[#3F3431] truncate">
              {p.useCase}
            </p>
          </div>

          {/* Bold Difficulty Spectrum Bar */}
          <div className="hidden sm:flex flex-col items-start gap-1">
            <div className="w-full h-2.5 rounded-[2px] bg-[#1B1414]/12 overflow-hidden">
              <div
                className="h-full rounded-[1px] transition-all duration-300"
                style={{
                  width: `${p.difficultyPct}%`,
                  backgroundColor: p.accent,
                }}
              />
            </div>
            <div className="flex w-full items-baseline justify-between gap-2 font-mono text-[10.5px] tabular">
              <span style={{ color: p.accent }} className="font-semibold uppercase tracking-[0.04em]">
                {p.bandLabel}
              </span>
              <span className="text-[#5E504C]">{p.rhoShort}</span>
            </div>
          </div>

          {/* Speed / Fastest confirmed break */}
          <div className="flex items-center justify-end gap-2.5 shrink-0 text-right">
            <div className="min-w-0">
              {isBreachedProduction && best ? (
                <>
                  <div className="font-mono text-xs font-semibold text-[#A61C24] tabular whitespace-nowrap">
                    BREACHED · {formatDurationMs(best.solveMs)}
                  </div>
                  <div className="font-mono text-[11px] text-[#3F3431] whitespace-nowrap">
                    {best.handle} · {best.utcDate}
                  </div>
                </>
              ) : solvedToday && curve.dailyFirstBlood ? (
                <>
                  <div className="inline-flex items-center justify-end gap-1.5 font-mono text-[14px] font-semibold text-[#1B1414] tabular whitespace-nowrap">
                    <span
                      className="h-2 w-2 rounded-full shrink-0"
                      style={{ backgroundColor: p.accent }}
                    />
                    <span>{formatDurationMs(curve.dailyFirstBlood.solveMs)}</span>
                  </div>
                  <div className="font-mono text-[11px] text-[#3F3431] whitespace-nowrap tabular">
                    {curve.dailyFirstBlood.handle}
                    {best && best.solveMs < curve.dailyFirstBlood.solveMs
                      ? ` · best ${formatDurationMs(best.solveMs)}`
                      : " · best"}
                  </div>
                </>
              ) : best ? (
                <>
                  <div className="font-mono text-[13px] font-semibold text-[#1B1414] tabular whitespace-nowrap">
                    {formatDurationMs(best.solveMs)}
                  </div>
                  <div className="font-mono text-[11px] text-[#5E504C] whitespace-nowrap">
                    best · {best.handle}
                  </div>
                </>
              ) : (
                <>
                  <div className="font-mono text-sm font-medium text-[#5E504C] tabular">—</div>
                  <div className="font-mono text-[10.5px] text-[#5E504C]/80 whitespace-nowrap">
                    No break yet
                  </div>
                </>
              )}
            </div>
            <ArrowRight
              style={{ color: p.accent }}
              className="h-3.5 w-3.5 transition-transform duration-150 group-hover:translate-x-0.5 shrink-0"
            />
          </div>
        </a>
      </li>
    );
  };

  return (
    <section aria-labelledby="speedrun-ladder-heading" className="space-y-2">
      {/* Column Header */}
      <div className="grid grid-cols-[minmax(0,1fr)_auto] sm:grid-cols-[minmax(0,1fr)_168px_176px] items-baseline gap-x-4 px-1 pb-1 text-[11px] uppercase tracking-[0.05em] text-[#5E504C]">
        <h2 id="speedrun-ladder-heading" className="font-medium">
          Curve · sorted by difficulty (easiest → hardest)
        </h2>
        <span className="hidden sm:inline text-[#84736D]">Difficulty</span>
        <span className="text-right text-[#84736D] pr-6">Fastest break</span>
      </div>

      {/* Above Production Use Line: Warm-up, Daily Sprints, Legacy Benchmarks */}
      <ul className="space-y-1.5">{aboveLine.map(renderRow)}</ul>

      {/* THE PRODUCTION USE LINE — with the Watchful Canary perched directly on the divide */}
      <div
        role="separator"
        aria-label="Production use threshold"
        data-testid="production-use-line"
        className="relative pt-3 pb-1.5"
      >
        <div className="relative flex items-end justify-between gap-3">
          <div className="flex items-end bg-[#F4EFE6] pr-2.5 pb-1.5 z-10">
            <span
              className="inline-flex items-center gap-1.5 rounded-[2px] px-2 py-0.5 font-display text-[11px] font-semibold uppercase tracking-[0.09em] text-[#FAF7F1]"
              style={{ backgroundColor: anyProductionBreached ? "#A61C24" : "#7F1226" }}
            >
              <span>Production use line</span>
            </span>
          </div>

          {/* Canary literally perched on the dividing line */}
          <div
            data-testid="production-line-canary"
            className="relative z-10 -mb-[2px] px-1 shrink-0"
          >
            <WatchfulCanary breached={anyProductionBreached} perchedOnLine />
          </div>

          <span className="hidden sm:inline bg-[#F4EFE6] pl-3 pb-1.5 font-mono text-[11px] font-medium text-[#5E504C] z-10 leading-none">
            {anyProductionBreached
              ? "ALERT: validated signature recorded below this line"
              : "Load-bearing curves below · 1st validated break raises alert"}
          </span>

          {/* Continuous bold crimson dividing line running directly beneath the canary's feet */}
          <div
            className="pointer-events-none absolute inset-x-0 bottom-0 border-b-[2.5px] border-dashed"
            style={{ borderColor: anyProductionBreached ? "#A61C24" : "#7F1226" }}
          />
        </div>

        <p className="mt-1.5 sm:hidden font-mono text-[10.5px] text-[#5E504C]">
          {anyProductionBreached
            ? "ALERT: validated signature recorded below this line"
            : "Load-bearing curves below · 1st validated break raises alert"}
        </p>
      </div>

      {/* Below Production Use Line: Live Internet Cryptography */}
      <ul className="space-y-1.5 pt-0.5">{belowLine.map(renderRow)}</ul>
    </section>
  );
}
