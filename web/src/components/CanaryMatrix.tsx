import { ShieldCheck, ShieldAlert, Zap, ChevronRight, Trophy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn, formatDurationMs, formatSolveCount } from "@/lib/format";
import type { CurveOverviewItem } from "@/lib/api";
import type { CurveId } from "@worker/curves";

interface CanaryMatrixProps {
  curves: CurveOverviewItem[];
  onOpenCurve: (curveId: CurveId) => void;
  onFocusQuickSolve: () => void;
  utcDate: string;
}

export function CanaryMatrix({
  curves,
  onOpenCurve,
  onFocusQuickSolve,
  utcDate,
}: CanaryMatrixProps) {
  const dailyCurves = curves.filter((c) => c.tier === "daily");
  const canaryCurves = curves.filter((c) => c.tier !== "daily");

  const renderGroup = (title: string, subtitle: string, items: CurveOverviewItem[]) => (
    <section className="rounded-[4px] border border-[#232B27] bg-[#0D100F] overflow-hidden">
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[#232B27] px-4 py-3">
        <h2 className="text-sm font-semibold tracking-[-0.01em] text-[#EEF2ED]">{title}</h2>
        <span className="text-xs text-[#69776E]">{subtitle}</span>
      </div>

      {/* Desktop column header */}
      <div className="hidden md:grid md:grid-cols-[minmax(0,1.75fr)_minmax(0,0.85fr)_minmax(0,1.25fr)_minmax(0,1.25fr)_84px] items-center gap-3 border-b border-[#232B27] bg-[#0A0C0B] px-4 py-2 font-mono text-[11px] text-[#69776E]">
        <span>CURVE</span>
        <span>EXPECTED WORK</span>
        <span>DAILY ({utcDate})</span>
        <span>ALL-TIME RECORD</span>
        <span className="text-right">ACTION</span>
      </div>

      <div className="divide-y divide-[#1D2420]">
        {items.map((curve) => {
          const isCanary = curve.tier === "canary";
          const isSteppingStone = curve.tier === "stepping";
          const brokenToday = curve.dailySolveCount > 0;
          const brokenEver = curve.allTimeRecord !== null;

          return (
            <div
              key={curve.id}
              role="link"
              tabIndex={0}
              onClick={() => onOpenCurve(curve.id)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  onOpenCurve(curve.id);
                }
              }}
              className="grid grid-cols-1 md:grid-cols-[minmax(0,1.75fr)_minmax(0,0.85fr)_minmax(0,1.25fr)_minmax(0,1.25fr)_84px] items-center gap-3 px-4 py-3.5 cursor-pointer transition-colors duration-100 hover:bg-[#131815]"
            >
              {/* Curve identity */}
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  {isCanary ? (
                    brokenEver ? (
                      <ShieldAlert className="h-4 w-4 text-[#FF3B3B] shrink-0" />
                    ) : (
                      <ShieldCheck className="h-4 w-4 text-[#B8FF00] shrink-0" />
                    )
                  ) : (
                    <span
                      className={cn(
                        "h-2 w-2 rounded-full shrink-0",
                        brokenToday
                          ? "bg-[#B8FF00]"
                          : isSteppingStone
                            ? "bg-[#38BDF8]"
                            : "bg-[#F5A623]"
                      )}
                    />
                  )}
                  <a
                    href={`/curve/${curve.id}`}
                    onClick={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      onOpenCurve(curve.id);
                    }}
                    className="font-mono text-sm font-semibold text-[#EEF2ED] hover:text-[#B8FF00] truncate"
                  >
                    {curve.displayName}
                  </a>
                  <span className="rounded-[2px] border border-[#232B27] bg-[#070809] px-1.5 py-0.5 font-mono text-[10px] text-[#9CA9A0] tabular whitespace-nowrap shrink-0">
                    {curve.bits}b
                  </span>
                  {curve.webcryptoNative && (
                    <span className="rounded-[2px] border border-[#38BDF8]/30 bg-[#38BDF8]/10 px-1.5 py-0.5 font-mono text-[10px] text-[#38BDF8] whitespace-nowrap shrink-0">
                      WebCrypto
                    </span>
                  )}
                </div>
                <div className="mt-1 text-xs text-[#9CA9A0] truncate" title={curve.usageNote}>
                  {curve.usageNote}
                </div>
              </div>

              {/* Expected Rho work */}
              <div className="flex items-center justify-between md:block min-w-0">
                <span className="font-mono text-[11px] text-[#69776E] md:hidden">WORK</span>
                <div className="font-mono text-xs text-[#EEF2ED] tabular">
                  {curve.expectedRhoOps}
                </div>
                <div className="hidden md:block font-mono text-[11px] text-[#69776E] mt-0.5">
                  {curve.sigScheme}
                </div>
              </div>

              {/* Daily status — solve duration on line 1, handle + count cleanly on line 2 */}
              <div className="flex items-center justify-between md:block min-w-0">
                <span className="font-mono text-[11px] text-[#69776E] md:hidden">DAILY</span>
                {brokenToday && curve.dailyFirstBlood ? (
                  <div className="min-w-0 text-right md:text-left">
                    <div
                      className={cn(
                        "font-mono text-xs font-semibold tabular whitespace-nowrap",
                        isCanary ? "text-[#FF3B3B]" : "text-[#B8FF00]"
                      )}
                    >
                      {formatDurationMs(curve.dailyFirstBlood.solveMs)}
                    </div>
                    <div
                      className="font-mono text-[11px] text-[#9CA9A0] mt-0.5 flex items-center gap-1 justify-end md:justify-start min-w-0"
                      title={`1st: ${curve.dailyFirstBlood.handle} · ${formatSolveCount(curve.dailySolveCount)}`}
                    >
                      <span className="truncate">1st: {curve.dailyFirstBlood.handle}</span>
                      <span className="text-[#69776E] shrink-0 whitespace-nowrap">
                        · {formatSolveCount(curve.dailySolveCount)}
                      </span>
                    </div>
                  </div>
                ) : (
                  <span className="inline-flex items-center rounded-[2px] border border-[#232B27] bg-[#070809] px-2 py-0.5 font-mono text-[11px] text-[#9CA9A0] whitespace-nowrap shrink-0">
                    UNBROKEN
                  </span>
                )}
              </div>

              {/* All-time record */}
              <div className="flex items-center justify-between md:block min-w-0">
                <span className="font-mono text-[11px] text-[#69776E] md:hidden">ALL-TIME</span>
                {curve.allTimeRecord ? (
                  <div className="min-w-0 text-right md:text-left">
                    <div className="inline-flex items-center gap-1 font-mono text-xs font-medium text-[#EEF2ED] tabular whitespace-nowrap">
                      <Trophy className="h-3 w-3 text-[#F5A623] shrink-0" />
                      {formatDurationMs(curve.allTimeRecord.solveMs)}
                    </div>
                    <div
                      className="font-mono text-[11px] text-[#69776E] mt-0.5 flex items-center gap-1 justify-end md:justify-start min-w-0"
                      title={`${curve.allTimeRecord.handle} (${curve.allTimeRecord.utcDate})`}
                    >
                      <span className="truncate">{curve.allTimeRecord.handle}</span>
                      <span className="shrink-0 tabular whitespace-nowrap">
                        · {curve.allTimeRecord.utcDate.slice(5)}
                      </span>
                    </div>
                  </div>
                ) : (
                  <span className="font-mono text-xs text-[#69776E] whitespace-nowrap">
                    Unbroken
                  </span>
                )}
              </div>

              {/* Action */}
              <div className="flex justify-end">
                {curve.browserSolvable ? (
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={(e) => {
                      e.stopPropagation();
                      onFocusQuickSolve();
                    }}
                  >
                    <Zap className="h-3 w-3" />
                    <span>Solve</span>
                  </Button>
                ) : (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={(e) => {
                      e.stopPropagation();
                      onOpenCurve(curve.id);
                    }}
                  >
                    <span>View</span>
                    <ChevronRight className="h-3.5 w-3.5" />
                  </Button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );

  return (
    <div className="space-y-5">
      {renderGroup(
        "Daily Playable Ladder",
        "Click any curve for dedicated Daily & All-Time leaderboards + historical charts",
        dailyCurves
      )}
      {renderGroup(
        "Standardized Stepping Stones & Production Canaries",
        "secp112r1, NIST P-192, Bitcoin, TLS & SSH · Historical daily proofs accepted",
        canaryCurves
      )}
    </div>
  );
}
