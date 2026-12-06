import { useCallback, useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { ArrowLeft, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  fetchHallOfFame,
  type BreachedCanaryAlert,
  type HallOfFameCurveRecord,
  type HallOfFameResponse,
  type LeaderboardEntry,
} from "@/lib/api";
import { cn, formatDurationMs, formatReadableUtcDate } from "@/lib/format";
import { CURVE_PRESENTATION } from "@/lib/humanCopy";
import {
  isBelowProductionLine,
  PAIRING_CURVES,
  PRIME_CURVES,
  type CurveId,
  type CurveTrack,
} from "@worker/curves";

interface HallOfFamePageProps {
  onBreachedCanaries?: (breaches: BreachedCanaryAlert[]) => void;
}

function shortColumnName(curveId: CurveId): string {
  if (curveId === "ed25519") return "Ed25519";
  return CURVE_PRESENTATION[curveId].curveName;
}

export function HallOfFamePage({ onBreachedCanaries }: HallOfFamePageProps) {
  const [searchParams, setSearchParams] = useSearchParams();
  const activeTrack: CurveTrack =
    searchParams.get("track")?.toLowerCase() === "pairing" ? "pairing" : "prime";

  const [data, setData] = useState<HallOfFameResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true);
      setError(null);
      try {
        const res = await fetchHallOfFame(signal);
        if (signal?.aborted) return;
        setData(res);
        onBreachedCanaries?.(res.breachedCanaries ?? []);
      } catch (err) {
        if (signal?.aborted) return;
        setError(err instanceof Error ? err.message : "Failed to load Hall of Fame");
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [onBreachedCanaries]
  );

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  function selectTrack(next: CurveTrack) {
    if (next === "pairing") {
      setSearchParams({ track: "pairing" }, { replace: true });
    } else {
      setSearchParams({}, { replace: true });
    }
  }

  const byId = new Map<CurveId, HallOfFameCurveRecord>(
    (data?.curveRecords ?? []).map((r) => [r.curveId, r])
  );

  const trackCurveIds: readonly CurveId[] = (
    activeTrack === "pairing" ? PAIRING_CURVES : PRIME_CURVES
  ).map((c) => c.id);

  const columns = trackCurveIds.map((id) => {
    const rec = byId.get(id);
    const records: LeaderboardEntry[] =
      rec?.topRecords && rec.topRecords.length > 0
        ? rec.topRecords
        : rec?.fastestRecord
          ? [rec.fastestRecord]
          : [];
    return {
      curveId: id,
      pres: CURVE_PRESENTATION[id],
      isProduction: isBelowProductionLine(id),
      records,
    };
  });

  const rowCount = Math.max(1, ...columns.map((c) => c.records.length));
  const rowIndices = Array.from({ length: rowCount }, (_, i) => i);

  return (
    <main className="mx-auto w-full max-w-[1280px] flex-1 px-5 pt-8 sm:px-8 space-y-6">
      <section className="space-y-2 border-b border-[#1B1414]/12 pb-5">
        <Link
          to={activeTrack === "pairing" ? "/pairings" : "/"}
          className="inline-flex items-center gap-1.5 text-xs text-[#5E504C] hover:text-[#6D2222] transition-colors"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Back to leaderboard</span>
        </Link>
        <h1 className="text-2xl sm:text-[32px] font-semibold tracking-[-0.025em] text-[#1B1414] leading-tight">
          Hall of Fame
        </h1>
        <p className="text-sm text-[#524541]">
          Fastest verified breaks per curve, ranked by elapsed time since challenge published.
        </p>
      </section>

      {/* Track Switcher so Prime (12) and Pairing-friendly (6) never cram into 18 narrow columns */}
      <div
        role="tablist"
        aria-label="Hall of Fame track"
        className="flex flex-wrap items-baseline justify-between gap-3 border-b border-[#1B1414]/14"
      >
        <div className="flex items-center gap-5 -mb-px">
          <button
            type="button"
            role="tab"
            data-testid="hof-tab-prime"
            aria-selected={activeTrack === "prime"}
            onClick={() => selectTrack("prime")}
            className={cn(
              "inline-flex items-baseline gap-1.5 pb-2 text-[13.5px] border-b-2 transition-colors cursor-pointer whitespace-nowrap",
              activeTrack === "prime"
                ? "border-[#6D2222] text-[#1B1414] font-semibold"
                : "border-transparent text-[#524541] hover:text-[#1B1414]"
            )}
          >
            <span>Prime curves</span>
            <span className="font-mono text-[11px] text-[#574A45] tabular">
              ({PRIME_CURVES.length})
            </span>
          </button>
          <button
            type="button"
            role="tab"
            data-testid="hof-tab-pairing"
            aria-selected={activeTrack === "pairing"}
            onClick={() => selectTrack("pairing")}
            className={cn(
              "inline-flex items-baseline gap-1.5 pb-2 text-[13.5px] border-b-2 transition-colors cursor-pointer whitespace-nowrap",
              activeTrack === "pairing"
                ? "border-[#6D2222] text-[#1B1414] font-semibold"
                : "border-transparent text-[#524541] hover:text-[#1B1414]"
            )}
          >
            <span>Pairing-friendly</span>
            <span className="font-mono text-[11px] text-[#574A45] tabular">
              ({PAIRING_CURVES.length})
            </span>
          </button>
        </div>

        <span className="hidden sm:inline pb-2 font-mono text-[11px] text-[#574A45]">
          Dashed crimson divider marks the Production Use Line
        </span>
      </div>

      {error && (
        <div className="border-y border-[#A61C1C]/30 py-3.5 flex items-center justify-between gap-3 text-sm text-[#A61C1C]">
          <span>{error}</span>
          <Button variant="outline" size="sm" onClick={() => void load()}>
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Retry</span>
          </Button>
        </div>
      )}

      {loading && !data ? (
        <div className="h-44 rounded-[3px] bg-[#EBE3D5]/40 animate-pulse" />
      ) : data ? (
        <section className="space-y-3">
          <div className="overflow-x-auto rounded-[3px] border border-[#1B1414]/14 bg-[#FAF7F1]">
            <table
              className={cn(
                "w-full border-collapse text-left",
                activeTrack === "pairing" ? "min-w-[640px]" : "min-w-[1100px]"
              )}
            >
              <thead>
                <tr className="border-b border-[#1B1414]/14">
                  <th
                    scope="col"
                    className="sticky left-0 z-10 w-7 bg-[#FAF7F1] px-1.5 py-2.5 text-center font-mono text-[11px] font-medium text-[#6D5D57] border-r border-[#1B1414]/12 shadow-[1px_0_0_rgba(27,20,20,0.12)]"
                  >
                    #
                  </th>
                  {columns.map((col, idx) => {
                    const isProdBoundary =
                      col.isProduction && idx > 0 && !columns[idx - 1].isProduction;
                    return (
                      <th
                        key={col.curveId}
                        scope="col"
                        style={{
                          backgroundColor: col.pres.rowBg,
                          borderTopColor: col.pres.accent,
                          borderTopStyle: "solid",
                          ...(isProdBoundary ? { borderLeftStyle: "dashed" as const } : {}),
                        }}
                        className={cn(
                          "border-t-[4px] px-2 py-2.5 align-top border-r border-[#1B1414]/10 last:border-r-0",
                          isProdBoundary && "border-l-[2px] border-l-[#7F1226]"
                        )}
                      >
                        <Link
                          to={`/curve/${col.curveId}`}
                          className="block group"
                        >
                          <div className="font-mono text-[11px] font-semibold text-[#1B1414] group-hover:text-[#6D2222] transition-colors whitespace-nowrap">
                            {shortColumnName(col.curveId)}
                          </div>
                          <div
                            style={{ color: col.pres.accent }}
                            className="mt-0.5 font-mono text-[10.5px] font-medium tabular"
                          >
                            {col.pres.rhoShort}
                            {col.pres.embeddingDegree !== undefined
                              ? ` · k=${col.pres.embeddingDegree}`
                              : ""}
                          </div>
                        </Link>
                      </th>
                    );
                  })}
                </tr>
              </thead>

              <tbody className="divide-y divide-[#1B1414]/10">
                {rowIndices.map((rowIdx) => (
                  <tr key={rowIdx}>
                    <td className="sticky left-0 z-10 bg-[#FAF7F1] px-1.5 py-2.5 text-center font-mono text-xs font-medium text-[#6D5D57] tabular border-r border-[#1B1414]/12 shadow-[1px_0_0_rgba(27,20,20,0.12)] align-top">
                      {rowIdx + 1}
                    </td>
                    {columns.map((col, idx) => {
                      const entry = col.records[rowIdx];
                      const isProdBoundary =
                        col.isProduction && idx > 0 && !columns[idx - 1].isProduction;
                      return (
                        <td
                          key={col.curveId}
                          style={{
                            backgroundColor: col.pres.rowBg,
                            ...(isProdBoundary ? { borderLeftStyle: "dashed" as const } : {}),
                          }}
                          className={cn(
                            "px-2 py-2.5 align-top border-r border-[#1B1414]/10 last:border-r-0",
                            isProdBoundary && "border-l-[2px] border-l-[#7F1226]"
                          )}
                        >
                          {entry ? (
                            <Link
                              to={`/proof/${entry.id}`}
                              title={`Inspect & verify proof #${entry.id} (${entry.handle}, ${entry.utcDate} UTC)`}
                              className="block space-y-0.5 group"
                            >
                              <div className="font-mono text-[11px] font-semibold text-[#1B1414] group-hover:text-[#6D2222] transition-colors tabular whitespace-nowrap">
                                {formatDurationMs(entry.solveMs)}
                              </div>
                              <div className="text-[11px] font-medium text-[#3F3431] truncate max-w-[96px]">
                                {entry.handle}
                              </div>
                              <div className="text-[10.5px] text-[#574A45] whitespace-nowrap">
                                {formatReadableUtcDate(entry.utcDate)}
                              </div>
                            </Link>
                          ) : (
                            <span className="font-mono text-xs text-[#574A45]/70">—</span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}
    </main>
  );
}
