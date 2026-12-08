import { useCallback, useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { ArrowLeft, RefreshCw } from "lucide-react";
import { CurveGlyph } from "@/components/CurveGlyph";
import { Pow2 } from "@/components/MathText";
import { Button } from "@/components/ui/button";
import {
  fetchHallOfFame,
  type BreachedCanaryAlert,
  type BreachedSpecialKeyAlert,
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
  onBreachedSpecialKeys?: (breaches: BreachedSpecialKeyAlert[]) => void;
}

function shortColumnName(curveId: CurveId): string {
  if (curveId === "ed25519") return "Ed25519";
  return CURVE_PRESENTATION[curveId].curveName;
}

export function HallOfFamePage({
  onBreachedCanaries,
  onBreachedSpecialKeys,
}: HallOfFamePageProps) {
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
        onBreachedSpecialKeys?.(res.breachedSpecialKeys ?? []);
      } catch (err) {
        if (signal?.aborted) return;
        setError(err instanceof Error ? err.message : "Failed to load Hall of Fame");
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [onBreachedCanaries, onBreachedSpecialKeys]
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
      <section className="space-y-2">
        <Link
          to={activeTrack === "pairing" ? "/pairings" : "/"}
          className="inline-flex items-center gap-1.5 text-xs text-ink-subtle hover:text-oxblood transition-colors"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Back to leaderboard</span>
        </Link>
        <h1 className="font-editorial text-[28px] sm:text-[36px] font-medium tracking-[-0.02em] text-ink leading-tight">
          Hall of Fame
        </h1>
        <p className="text-sm text-ink-secondary">
          Fastest verified breaks per curve, ranked by elapsed time since challenge published.
        </p>
      </section>

      {/* Track Switcher: active oxblood underline floats directly on paper */}
      <div
        role="tablist"
        aria-label="Hall of Fame track"
        className="flex flex-wrap items-baseline justify-between gap-3"
      >
        <div className="flex items-center gap-5">
          <button
            type="button"
            role="tab"
            data-testid="hof-tab-prime"
            aria-selected={activeTrack === "prime"}
            onClick={() => selectTrack("prime")}
            className={cn(
              "inline-flex items-baseline gap-1.5 pb-2 text-[13.5px] border-b-2 transition-colors cursor-pointer whitespace-nowrap",
              activeTrack === "prime"
                ? "border-oxblood text-ink font-semibold"
                : "border-transparent text-ink-secondary hover:text-ink"
            )}
          >
            <span>Prime curves</span>
            <span className="text-xs text-ink-muted tabular">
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
                ? "border-oxblood text-ink font-semibold"
                : "border-transparent text-ink-secondary hover:text-ink"
            )}
          >
            <span>Pairing-friendly</span>
            <span className="text-xs text-ink-muted tabular">
              ({PAIRING_CURVES.length})
            </span>
          </button>
        </div>
      </div>

      {error && (
        <div className="border-y border-crimson/30 py-3.5 flex items-center justify-between gap-3 text-sm text-crimson">
          <span>{error}</span>
          <Button variant="outline" size="sm" onClick={() => void load()}>
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Retry</span>
          </Button>
        </div>
      )}

      {loading && !data ? (
        <div className="h-44 rounded-[3px] bg-linen/40 animate-pulse" />
      ) : data ? (
        <section className="space-y-3">
          <div className="overflow-x-auto rounded-[3px] border border-ink/14 bg-paper-lift">
            <table
              className={cn(
                "w-full border-collapse text-left",
                activeTrack === "pairing" ? "min-w-[640px]" : "min-w-[1100px]"
              )}
            >
              <thead>
                <tr className="border-b border-ink/14">
                  <th
                    scope="col"
                    className="sticky left-0 z-10 w-7 bg-paper-lift px-1.5 py-2.5 text-center text-xs font-medium text-ink-faint border-r border-ink/12 shadow-[1px_0_0_var(--rule-hairline)]"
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
                          "border-t-[4px] px-2 py-2.5 align-top border-r border-ink/10 last:border-r-0",
                          isProdBoundary && "border-l-[2px] border-l-prod-line"
                        )}
                      >
                        <Link
                          to={`/curve/${col.curveId}`}
                          className="block group"
                        >
                          <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink group-hover:text-oxblood transition-colors whitespace-nowrap">
                            <CurveGlyph
                              curveId={col.curveId}
                              color={col.pres.accent}
                              size={12}
                            />
                            <span>{shortColumnName(col.curveId)}</span>
                          </div>
                          <div
                            style={{ color: col.pres.accent }}
                            className="mt-0.5 text-[11px] font-medium tabular"
                          >
                            <Pow2 exp={col.pres.log2Work} approx={col.pres.rhoApprox} />
                          </div>
                        </Link>
                      </th>
                    );
                  })}
                </tr>
              </thead>

              <tbody className="divide-y divide-ink/10">
                {rowIndices.map((rowIdx) => (
                  <tr key={rowIdx}>
                    <td className="sticky left-0 z-10 bg-paper-lift px-1.5 py-2.5 text-center text-xs font-medium text-ink-faint tabular border-r border-ink/12 shadow-[1px_0_0_var(--rule-hairline)] align-top">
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
                            "px-2 py-2.5 align-top border-r border-ink/10 last:border-r-0",
                            isProdBoundary && "border-l-[2px] border-l-prod-line"
                          )}
                        >
                          {entry ? (
                            <div className="space-y-0.5">
                              <Link
                                to={`/proof/${entry.id}`}
                                title={`Inspect & verify proof #${entry.id} (${entry.handle}, ${entry.utcDate} UTC)`}
                                className="block text-xs font-semibold text-ink hover:text-oxblood transition-colors tabular whitespace-nowrap"
                              >
                                {formatDurationMs(entry.solveMs)}
                              </Link>
                              <Link
                                to={`/solver/${encodeURIComponent(entry.handle)}`}
                                title={`View ${entry.handle}'s verified proof history`}
                                className="block text-[11.5px] font-medium text-ink-body hover:text-oxblood hover:underline underline-offset-2 decoration-ink/30 truncate max-w-[96px] transition-colors"
                              >
                                {entry.handle}
                              </Link>
                              <Link
                                to={`/proof/${entry.id}`}
                                className="block text-[11px] text-ink-muted hover:text-ink tabular whitespace-nowrap transition-colors"
                              >
                                {formatReadableUtcDate(entry.utcDate)}
                              </Link>
                            </div>
                          ) : (
                            <span className="text-xs text-ink-muted/70">—</span>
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
