import { useCallback, useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { ArrowLeft, RefreshCw } from "lucide-react";
import { CurveGlyph } from "@/components/CurveGlyph";
import { HallOfFameScalingChart } from "@/components/HallOfFameScalingChart";
import { Pow2, Sup } from "@/components/MathText";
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

/** Order-of-magnitude decimal exponent for 2^log2Work (e.g. 2^56 -> 10^17, 2^128 -> 10^38). */
function decimalOrderExp(log2Work: number): number {
  return Math.round(log2Work * Math.LOG10E * Math.LN2);
}

/**
 * Logarithmic width % (10%..96%) encoding elapsed time from ~500ms to ~7 days
 * so 854ms vs. 29h 03m 01s is immediately legible as a scale jump at a glance.
 */
function logTimeBarPct(solveMs: number): number {
  const clamped = Math.max(500, Math.min(solveMs, 7 * 86_400_000));
  const minLog = Math.log10(500); // ~2.70
  const maxLog = Math.log10(7 * 86_400_000); // ~8.78
  const norm = (Math.log10(clamped) - minLog) / (maxLog - minLog);
  return Math.round(10 + norm * 86);
}

/**
 * Logarithmic pixel depth for the fading "stacked archive pages" skirt beneath columns
 * whose full ledger extends past the top-5 Hall of Fame preview.
 */
function skirtHeightPx(remaining: number): number {
  if (remaining <= 0) return 0;
  return Math.round(14 + Math.log10(remaining + 1) * 29);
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
    const totalSolves = rec?.totalSolves ?? records.length;
    const remaining = Math.max(0, totalSolves - records.length);
    return {
      curveId: id,
      pres: CURVE_PRESENTATION[id],
      isProduction: isBelowProductionLine(id),
      records,
      totalSolves,
      remaining,
    };
  });

  const rowCount = Math.max(1, ...columns.map((c) => c.records.length));
  const rowIndices = Array.from({ length: rowCount }, (_, i) => i);
  const anyExtendedColumns = columns.some((c) => c.remaining > 0);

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
          Top 5 verified breaks per curve, ranked by elapsed time since challenge published.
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
        <div className="space-y-8">
          {/* Open-paper mineral ledger with vibrant solved blocks & tapering stacked-record tails */}
          <section aria-label="Fastest verified breaks matrix">
            <div className="overflow-x-auto">
              <table
                className={cn(
                  "w-full border-collapse text-left",
                  activeTrack === "pairing" ? "min-w-[720px]" : "min-w-[1120px]"
                )}
              >
                <thead>
                  <tr className="border-b border-ink/14">
                    <th
                      scope="col"
                      className="sticky left-0 z-10 w-7 bg-paper px-1.5 py-2.5 text-center text-xs font-medium text-ink-faint border-r border-ink/12"
                    >
                      #
                    </th>
                    {columns.map((col, idx) => {
                      const isProdBoundary =
                        col.isProduction && idx > 0 && !columns[idx - 1].isProduction;
                      const isSolvedCurve = col.totalSolves > 0;
                      const scalePct = Math.max(10, Math.round((col.pres.log2Work / 192) * 100));
                      const decExp = decimalOrderExp(col.pres.log2Work);

                      return (
                        <th
                          key={col.curveId}
                          scope="col"
                          data-hof-curve={col.curveId}
                          data-hof-solved={isSolvedCurve ? "true" : "false"}
                          style={{
                            backgroundColor: isSolvedCurve
                              ? `color-mix(in srgb, ${col.pres.accent} 20%, var(--bg-paper-lift))`
                              : `color-mix(in srgb, ${col.pres.accent} 5%, var(--bg-paper-lift))`,
                            borderTopColor: isSolvedCurve
                              ? col.pres.accent
                              : `color-mix(in srgb, ${col.pres.accent} 52%, transparent)`,
                            borderTopStyle: "solid",
                            ...(isProdBoundary ? { borderLeftStyle: "dashed" as const } : {}),
                          }}
                          className={cn(
                            "border-t-[4px] px-2 py-2.5 align-top border-r border-ink/8 last:border-r-0",
                            isProdBoundary && "border-l-[2px] border-l-prod-line"
                          )}
                        >
                          <Link to={`/curve/${col.curveId}`} className="block group space-y-1">
                            <div
                              className={cn(
                                "inline-flex items-center gap-1.5 text-xs tracking-[-0.01em] whitespace-nowrap transition-colors",
                                isSolvedCurve
                                  ? "font-semibold text-ink group-hover:text-oxblood"
                                  : "font-medium text-ink-secondary group-hover:text-oxblood"
                              )}
                            >
                              <CurveGlyph
                                curveId={col.curveId}
                                color={col.pres.accent}
                                size={12}
                              />
                              <span>{shortColumnName(col.curveId)}</span>
                            </div>

                            <div className="flex items-baseline justify-between gap-1 tabular">
                              <span
                                style={{ color: col.pres.accent }}
                                className="text-[11.5px] font-semibold leading-none"
                              >
                                <Pow2 exp={col.pres.log2Work} approx={col.pres.rhoApprox} />
                              </span>
                              <span
                                className="text-[10px] text-ink-muted leading-none"
                                title={`~10^${decExp} expected operations`}
                              >
                                ~10<Sup>{decExp}</Sup>
                              </span>
                            </div>

                            {/* Log2 work scale micro-bar (shared /192 scale) */}
                            <div
                              aria-hidden="true"
                              className="h-[2.5px] w-full rounded-[1px] bg-ink/10 overflow-hidden"
                            >
                              <div
                                className="h-full rounded-[1px]"
                                style={{
                                  width: `${scalePct}%`,
                                  backgroundColor: col.pres.accent,
                                  opacity: isSolvedCurve ? 0.92 : 0.45,
                                }}
                              />
                            </div>
                          </Link>
                        </th>
                      );
                    })}
                  </tr>
                </thead>

                <tbody className="divide-y divide-ink/8 border-b border-ink/12">
                  {rowIndices.map((rowIdx) => (
                    <tr key={rowIdx}>
                      <td className="sticky left-0 z-10 bg-paper px-1.5 py-2.5 text-center text-xs font-medium text-ink-faint tabular border-r border-ink/12 align-top">
                        {rowIdx + 1}
                      </td>
                      {columns.map((col, idx) => {
                        const entry = col.records[rowIdx];
                        const isProdBoundary =
                          col.isProduction && idx > 0 && !columns[idx - 1].isProduction;

                        // Vibrant stepped mineral pigment for solved cells; quiet near-bare paper for empty frontier
                        const solvedMixPct = rowIdx === 0 ? 25 : Math.max(13, 21 - rowIdx * 2);
                        const cellBg = entry
                          ? `color-mix(in srgb, ${col.pres.accent} ${solvedMixPct}%, var(--bg-paper-lift))`
                          : `color-mix(in srgb, ${col.pres.accent} 3%, var(--bg-paper-lift))`;

                        return (
                          <td
                            key={col.curveId}
                            data-hof-cell-solved={entry ? "true" : "false"}
                            style={{
                              backgroundColor: cellBg,
                              ...(isProdBoundary ? { borderLeftStyle: "dashed" as const } : {}),
                            }}
                            className={cn(
                              "relative px-2 py-2.5 align-top border-r border-ink/8 last:border-r-0",
                              isProdBoundary && "border-l-[2px] border-l-prod-line"
                            )}
                          >
                            {entry ? (
                              <div className="space-y-0.5 pb-1">
                                <Link
                                  to={`/proof/${entry.id}`}
                                  title={`Proof #${entry.id} · ${entry.handle} · ${formatReadableUtcDate(entry.utcDate)} UTC${entry.computeMs !== null ? ` · self-reported compute ${formatDurationMs(entry.computeMs)}` : ""}`}
                                  className={cn(
                                    "block text-ink hover:text-oxblood transition-colors tabular whitespace-nowrap leading-tight",
                                    rowIdx === 0
                                      ? "text-[13px] font-semibold"
                                      : "text-xs font-medium"
                                  )}
                                >
                                  {formatDurationMs(entry.solveMs)}
                                </Link>
                                <Link
                                  to={`/solver/${encodeURIComponent(entry.handle)}`}
                                  title={`View ${entry.handle}'s verified proof history (${formatReadableUtcDate(entry.utcDate)} UTC)`}
                                  className="block text-[11px] text-ink-body hover:text-oxblood hover:underline underline-offset-2 decoration-ink/30 truncate max-w-[92px] transition-colors"
                                >
                                  {entry.handle}
                                </Link>
                                {/* Subtle log-time hairline showing duration magnitude (ms -> days) */}
                                <span
                                  aria-hidden="true"
                                  className="pointer-events-none absolute left-2 bottom-1 h-[2px] rounded-[1px]"
                                  style={{
                                    width: `calc((100% - 16px) * ${logTimeBarPct(entry.solveMs) / 100})`,
                                    backgroundColor: col.pres.accent,
                                    opacity: rowIdx === 0 ? 0.72 : 0.44,
                                  }}
                                />
                              </div>
                            ) : (
                              <div className="h-[30px]" aria-hidden="true" />
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>

                {/* Artistic-director "stacked archive pages" skirt: visually hints at the full column depth past rank #5 */}
                {anyExtendedColumns && (
                  <tfoot data-testid="hof-record-depth-skirt">
                    <tr>
                      <td className="sticky left-0 z-10 bg-paper px-1.5 pt-2 align-top text-center text-[10px] text-ink-faint border-r border-transparent">
                        ⋮
                      </td>
                      {columns.map((col) => {
                        const hPx = skirtHeightPx(col.remaining);

                        if (col.remaining <= 0) {
                          return <td key={col.curveId} className="p-0 align-top" />;
                        }

                        const maskGrad =
                          "linear-gradient(to bottom, rgba(0,0,0,0.92) 0%, rgba(0,0,0,0.52) 52%, rgba(0,0,0,0) 100%)";

                        return (
                          <td
                            key={col.curveId}
                            data-hof-skirt-curve={col.curveId}
                            data-hof-remaining={col.remaining}
                            className="p-0 align-top"
                          >
                            <Link
                              to={`/curve/${col.curveId}`}
                              title={`${col.totalSolves.toLocaleString("en-US")} verified breaks total (${col.remaining.toLocaleString("en-US")} more beyond top 5) — click to inspect full ledger`}
                              className="group block focus-visible:outline-2 focus-visible:outline-oxblood"
                            >
                              <div
                                className="px-2 pt-1.5 pb-1 text-[10.5px] font-medium tabular transition-colors group-hover:text-oxblood"
                                style={{
                                  color: col.pres.accent,
                                  backgroundColor: `color-mix(in srgb, ${col.pres.accent} 12%, var(--bg-paper))`,
                                }}
                              >
                                +{col.remaining.toLocaleString("en-US")}
                              </div>
                              <div
                                aria-hidden="true"
                                style={{
                                  height: `${hPx}px`,
                                  backgroundImage: `repeating-linear-gradient(to bottom, color-mix(in srgb, ${col.pres.accent} 26%, var(--bg-paper)) 0px, color-mix(in srgb, ${col.pres.accent} 26%, var(--bg-paper)) 2px, transparent 2px, transparent 5px)`,
                                  WebkitMaskImage: maskGrad,
                                  maskImage: maskGrad,
                                }}
                              />
                            </Link>
                          </td>
                        );
                      })}
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
          </section>

          {/* Subtle monograph log-log chart: observed breaks vs. expected generic algorithm scaling */}
          <HallOfFameScalingChart track={activeTrack} recordsById={byId} />
        </div>
      ) : null}
    </main>
  );
}
