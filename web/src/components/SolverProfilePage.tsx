import { useCallback, useEffect, useState, type CSSProperties } from "react";
import { Link, useParams } from "react-router";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  RefreshCw,
} from "@/components/icons";
import { CurveGlyph } from "@/components/CurveGlyph";
import { Button } from "@/components/ui/button";
import {
  ApiError,
  fetchSolverHistory,
  type BreachedCanaryAlert,
  type BreachedSpecialKeyAlert,
  type LeaderboardEntry,
  type SolverHistoryResponse,
} from "@/lib/api";
import { cn, formatDurationMs, formatExactDurationMs, formatReadableUtcDate, formatSolverMetaCaption } from "@/lib/format";
import { CURVE_PRESENTATION } from "@/lib/humanCopy";
import { useProofAudit } from "@/lib/useProofAudit";
import { validateHandle, type CurveId } from "@worker/curves";
import { SOLVER_LINKS, linksForProfile, xProfileUrl } from "@worker/solverLinks";

interface SolverProfilePageProps {
  onBreachedCanaries?: (breaches: BreachedCanaryAlert[]) => void;
  onBreachedSpecialKeys?: (breaches: BreachedSpecialKeyAlert[]) => void;
}

const PAGE_SIZE = 100;
const INITIAL_VISIBLE_PROOFS = 10;
const UNFOLD_STEP = 15;

/**
 * Remounts the profile whenever the route handle changes, so a pending or failed request
 * for the new handle can never render the previous solver's profile or contact link.
 */
export function SolverProfilePage(props: SolverProfilePageProps) {
  const { handle = "" } = useParams<{ handle: string }>();
  return <SolverProfileView key={handle.trim()} {...props} />;
}

function SolverProfileView({
  onBreachedCanaries,
  onBreachedSpecialKeys,
}: SolverProfilePageProps) {
  const { handle: rawParam = "" } = useParams<{ handle: string }>();
  const rawHandle = rawParam.trim();
  const isHandleValid = validateHandle(rawHandle);

  const [data, setData] = useState<SolverHistoryResponse | null>(null);
  const [entries, setEntries] = useState<LeaderboardEntry[]>([]);
  const [hasMore, setHasMore] = useState<boolean>(false);
  const [visibleCount, setVisibleCount] = useState<number>(INITIAL_VISIBLE_PROOFS);
  const [curveFilter, setCurveFilter] = useState<CurveId | "all">("all");
  const [loading, setLoading] = useState<boolean>(isHandleValid);
  const [loadingMore, setLoadingMore] = useState<boolean>(false);
  const [notFound, setNotFound] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(
    isHandleValid ? null : "Invalid solver handle."
  );

  const { auditState, verifyProof } = useProofAudit();

  useEffect(() => {
    setVisibleCount(INITIAL_VISIBLE_PROOFS);
  }, [curveFilter]);

  const load = useCallback(
    async (curve: CurveId | "all", signal?: AbortSignal) => {
      if (!isHandleValid) {
        setLoading(false);
        setNotFound(false);
        setError("Invalid solver handle.");
        return;
      }
      setLoading(true);
      setError(null);
      setNotFound(false);
      try {
        const res = await fetchSolverHistory(
          rawHandle,
          { curve, limit: PAGE_SIZE, offset: 0 },
          signal
        );
        if (signal?.aborted) return;
        setData(res);
        setEntries(res.entries);
        setHasMore(res.hasMore);
        onBreachedCanaries?.(res.breachedCanaries ?? []);
        onBreachedSpecialKeys?.(res.breachedSpecialKeys ?? []);
      } catch (err) {
        if (signal?.aborted) return;
        if (err instanceof ApiError && err.status === 404) {
          setNotFound(true);
          setData(null);
          setEntries([]);
          setHasMore(false);
        } else {
          setError(err instanceof Error ? err.message : "Could not load solver history");
        }
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [rawHandle, isHandleValid, onBreachedCanaries, onBreachedSpecialKeys]
  );

  useEffect(() => {
    const ac = new AbortController();
    void load(curveFilter, ac.signal);
    return () => ac.abort();
  }, [load, curveFilter]);

  async function loadMore() {
    if (!data || loadingMore || !hasMore) return;
    setLoadingMore(true);
    try {
      const res = await fetchSolverHistory(data.handle, {
        curve: curveFilter,
        limit: PAGE_SIZE,
        offset: entries.length,
      });
      setEntries((prev) => {
        const seen = new Set(prev.map((e) => e.id));
        return [...prev, ...res.entries.filter((e) => !seen.has(e.id))];
      });
      setHasMore(res.hasMore);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load earlier proofs");
    } finally {
      setLoadingMore(false);
    }
  }

  const shownEntries = entries.slice(0, visibleCount);
  const remainingLoaded = Math.max(0, entries.length - shownEntries.length);
  const totalKnownRemaining = Math.max(
    remainingLoaded,
    curveFilter === "all" && data ? Math.max(0, data.totalSolves - shownEntries.length) : remainingLoaded
  );
  const isUnfolded = shownEntries.length > INITIAL_VISIBLE_PROOFS;
  const foldMask =
    "linear-gradient(to bottom, rgba(0,0,0,0.9) 0%, rgba(0,0,0,0.45) 55%, rgba(0,0,0,0) 100%)";
  const foldHeightPx =
    totalKnownRemaining > 0 || hasMore
      ? Math.round(14 + Math.log10(Math.max(1, totalKnownRemaining) + 1) * 16)
      : 0;
  const foldColor =
    curveFilter !== "all" ? CURVE_PRESENTATION[curveFilter].accent : "var(--ink-primary)";
  const foldSkirtStyle: CSSProperties = {
    height: `${foldHeightPx}px`,
    backgroundImage: `repeating-linear-gradient(to bottom, color-mix(in srgb, ${foldColor} 22%, transparent) 0px, color-mix(in srgb, ${foldColor} 22%, transparent) 1.5px, transparent 1.5px, transparent 5.5px)`,
    WebkitMaskImage: foldMask,
    maskImage: foldMask,
  };

  function handleUnfoldMore() {
    if (remainingLoaded > 0) {
      setVisibleCount((c) => c + UNFOLD_STEP);
    } else if (hasMore) {
      setVisibleCount((c) => c + UNFOLD_STEP);
      void loadMore();
    }
  }

  const displayHandle = data?.handle ?? rawHandle;
  const links = data ? linksForProfile(SOLVER_LINKS, data.handle, rawHandle) : null;
  const dateRange =
    data && data.firstSeenUtcDate === data.lastSeenUtcDate
      ? formatReadableUtcDate(data.firstSeenUtcDate)
      : data
        ? `${formatReadableUtcDate(data.firstSeenUtcDate)} – ${formatReadableUtcDate(data.lastSeenUtcDate)}`
        : null;

  return (
    <main className="mx-auto w-full max-w-[920px] flex-1 px-5 pt-7 sm:px-8 space-y-10">
      <section className="space-y-4">
        <div>
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 py-1.5 text-xs text-ink-secondary hover:text-oxblood transition-colors"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Back to leaderboard</span>
          </Link>
        </div>

        {loading && !data ? (
          <div className="space-y-4">
            <div className="h-9 w-48 bg-linen/60 animate-pulse rounded-[2px]" />
            <div className="h-4 w-72 bg-linen/45 animate-pulse rounded-[2px]" />
            <div className="space-y-[2px] pt-3">
              {Array.from({ length: 4 }, (_, i) => (
                <div key={i} className="h-10 bg-linen/30 animate-pulse" />
              ))}
            </div>
          </div>
        ) : notFound ? (
          <div className="space-y-2 py-2">
            <h1 className="font-editorial text-[28px] sm:text-[34px] font-medium tracking-[-0.02em] text-ink leading-[1.08]">
              {rawHandle}
            </h1>
            <p className="text-sm text-ink-muted">
              No verified proofs for this handle.
            </p>
          </div>
        ) : error && !data ? (
          <div className="border-y border-crimson/30 py-3.5 flex items-center justify-between gap-3 text-sm text-crimson">
            <span>{error}</span>
            {isHandleValid && (
              <Button variant="outline" size="sm" onClick={() => void load(curveFilter)}>
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Retry</span>
              </Button>
            )}
          </div>
        ) : data ? (
          /* Minimal Editorial Masthead */
          <div className="space-y-1.5">
            <h1 className="font-editorial text-[28px] sm:text-[34px] font-medium tracking-[-0.02em] text-ink leading-[1.08]">
              {displayHandle}
            </h1>
            <p className="text-xs text-ink-muted tabular">
              <span>
                {data.totalSolves} verified {data.totalSolves === 1 ? "proof" : "proofs"}
              </span>
              <span className="mx-1.5 text-ink/30">·</span>
              <span>
                {data.curvesBrokenCount} {data.curvesBrokenCount === 1 ? "curve" : "curves"}
              </span>
              {data.dailyWins > 0 && (
                <>
                  <span className="mx-1.5 text-ink/30">·</span>
                  <span>
                    {data.dailyWins} daily {data.dailyWins === 1 ? "win" : "wins"}
                  </span>
                </>
              )}
              {dateRange && (
                <>
                  <span className="mx-1.5 text-ink/30">·</span>
                  <span>{dateRange}</span>
                </>
              )}
            </p>
            {links?.x && (
              <p className="text-xs text-ink-muted">
                <a
                  href={xProfileUrl(links.x)}
                  target="_blank"
                  rel="noopener noreferrer"
                  title="Maintainer-reviewed contact for this handle. Handles are unauthenticated, so anyone can submit proofs under one; the contact does not attribute every proof listed here."
                  className="group inline-flex items-center gap-0.5 py-1 text-ink-secondary hover:text-oxblood transition-colors"
                >
                  <span>X contact @{links.x}</span>
                  <ArrowUpRight className="h-3 w-3 text-ink-muted/75 group-hover:text-oxblood" />
                </a>
              </p>
            )}
          </div>
        ) : null}
      </section>

      {data && (
        <>

          {/* Compact Personal Bests Strip (hardest -> easiest, open-paper mineral washes) */}
          {data.curveBests.length > 0 && (
            <section aria-label="Personal bests by curve" className="space-y-1.5">
              <div className="flex items-baseline justify-between px-3 sm:px-3.5 text-xs text-ink-muted">
                <span className="pl-[22px]">Curves broken</span>
                <span className="pr-6">Fastest</span>
              </div>
              <ul className="space-y-[2px]">
                {data.curveBests.map((item) => {
                  const pres = CURVE_PRESENTATION[item.curveId];
                  const washStyle = {
                    "--row-wash": pres.rowWash,
                    "--row-wash-hover": pres.rowWashHover,
                  } as CSSProperties;

                  return (
                    <li key={item.curveId}>
                      <div
                        style={washStyle}
                        className="ledger-specimen-row flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2 px-3 sm:px-3.5 text-xs"
                      >
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 min-w-0">
                          <CurveGlyph
                            curveId={item.curveId}
                            color={pres.accent}
                            size={14}
                          />
                          <Link
                            to={`/curve/${item.curveId}`}
                            className="text-sm font-semibold tracking-[-0.01em] text-ink hover:text-oxblood transition-colors"
                          >
                            {pres.curveName}
                          </Link>
                          {item.holdsAllTimeRecord && (
                            <span className="text-xs leading-[1.25] font-medium text-oxblood">
                              Record
                            </span>
                          )}
                          <span className="text-[11px] text-ink-muted tabular">
                            {item.solveCount}×
                          </span>
                        </div>

                        <Link
                          to={`/proof/${item.fastestProofId}`}
                          title={`Inspect fastest ${pres.curveName} proof #${item.fastestProofId}`}
                          className="group inline-flex items-center gap-2 text-right whitespace-nowrap shrink-0"
                        >
                          <span className="text-sm font-semibold text-ink group-hover:text-oxblood transition-colors tabular">
                            {formatDurationMs(item.fastestSolveMs)}
                          </span>
                          <span className="hidden sm:inline text-xs text-ink-muted tabular">
                            {formatReadableUtcDate(item.fastestUtcDate)}
                          </span>
                          <ArrowRight className="h-3.5 w-3.5 text-ink-muted/75 group-hover:text-oxblood transition-transform duration-150 group-hover:translate-x-0.5" />
                        </Link>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}

          {/* Chronological Proof History */}
          <section aria-labelledby="solver-history-heading" className="space-y-4">
            <div className="space-y-3">
              <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2">
                <h2
                  id="solver-history-heading"
                  className="font-editorial text-[22px] font-medium tracking-[-0.015em] text-ink leading-tight"
                >
                  Proof history
                </h2>

                {data.curveBests.length > 1 &&
                  (data.curveBests.length > 6 ? (
                    <div className="flex items-center gap-2 text-xs">
                      <label htmlFor="solver-curve-select" className="text-ink-muted">
                        Curve
                      </label>
                      <div className="relative flex items-center">
                        <select
                          id="solver-curve-select"
                          aria-label="Filter proofs by curve"
                          value={curveFilter}
                          onChange={(e) =>
                            setCurveFilter(e.target.value as CurveId | "all")
                          }
                          className="h-8 appearance-none rounded-[2px] border border-ink/18 bg-paper-lift pl-2.5 pr-7 text-xs font-medium text-ink transition-colors hover:border-ink/35 focus-visible:outline-2 focus-visible:outline-oxblood cursor-pointer"
                        >
                          <option value="all">All ({data.totalSolves})</option>
                          {data.curveBests.map((item) => (
                            <option key={item.curveId} value={item.curveId}>
                              {CURVE_PRESENTATION[item.curveId].curveName} ({item.solveCount})
                            </option>
                          ))}
                        </select>
                        <ChevronDown
                          aria-hidden="true"
                          className="pointer-events-none absolute right-2 h-3.5 w-3.5 text-ink-muted"
                        />
                      </div>
                    </div>
                  ) : (
                    <div
                      role="tablist"
                      aria-label="Filter proofs by curve"
                      className="flex flex-wrap items-center gap-x-3.5 gap-y-1 text-xs"
                    >
                      <button
                        type="button"
                        role="tab"
                        aria-selected={curveFilter === "all"}
                        onClick={() => setCurveFilter("all")}
                        className={cn(
                          "cursor-pointer py-1 transition-colors",
                          curveFilter === "all"
                            ? "text-oxblood font-medium underline underline-offset-4 decoration-oxblood"
                            : "text-ink-secondary hover:text-ink"
                        )}
                      >
                        All ({data.totalSolves})
                      </button>
                      {data.curveBests.map((item) => (
                        <button
                          key={item.curveId}
                          type="button"
                          role="tab"
                          aria-selected={curveFilter === item.curveId}
                          onClick={() => setCurveFilter(item.curveId)}
                          className={cn(
                            "cursor-pointer py-1 whitespace-nowrap transition-colors",
                            curveFilter === item.curveId
                              ? "text-oxblood font-medium underline underline-offset-4 decoration-oxblood"
                              : "text-ink-secondary hover:text-ink"
                          )}
                        >
                          {CURVE_PRESENTATION[item.curveId].curveName.split(" ")[0]}
                        </button>
                      ))}
                    </div>
                  ))}
              </div>
            </div>

            {loading ? (
              <p className="py-4 text-xs text-ink-muted">Loading proofs…</p>
            ) : entries.length === 0 ? (
              <p className="py-4 text-xs text-ink-muted">No proofs for this curve.</p>
            ) : (
              <>
                {/* Mobile list (< sm) */}
                <ul className="sm:hidden divide-y divide-ink/12 border-t border-t-ink/24 border-b border-b-ink/12">
                  {shownEntries.map((entry) => {
                    const pres = CURVE_PRESENTATION[entry.curveId];
                    const audit = auditState[entry.id];
                    const metaCaption = formatSolverMetaCaption(entry.clientMeta);
                    return (
                      <li key={entry.id} className="py-3 space-y-1.5 text-xs">
                        <div className="flex items-baseline justify-between gap-2">
                          <Link
                            to={`/curve/${entry.curveId}`}
                            className="inline-flex items-center gap-1.5 font-semibold text-ink hover:text-oxblood"
                          >
                            <CurveGlyph curveId={entry.curveId} color={pres.accent} size={13} />
                            <span>{pres.curveName}</span>
                          </Link>
                          <div className="text-right tabular shrink-0">
                            <div className="font-semibold text-ink whitespace-nowrap">
                              {formatDurationMs(entry.solveMs)}
                            </div>
                            {entry.computeMs !== null && (
                              <div
                                title="Self-reported local compute time (unverified); ranking uses verifiable elapsed time since 00:00 UTC drand drop"
                                className="text-[11px] text-ink-muted whitespace-nowrap"
                              >
                                self-reported {formatExactDurationMs(entry.computeMs)}
                              </div>
                            )}
                          </div>
                        </div>

                        {metaCaption && (
                          <div className="text-[11px] text-ink-muted truncate">{metaCaption}</div>
                        )}

                        <div className="flex items-center justify-between gap-3 text-xs">
                          <span className="text-ink-muted tabular">
                            {formatReadableUtcDate(entry.utcDate)} UTC
                          </span>
                          <div className="inline-flex items-center gap-3">
                            {audit?.status === "valid" ? (
                              <span
                                title={audit.label}
                                className="inline-flex items-center gap-1 text-xs font-medium text-moss"
                              >
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                Verified
                              </span>
                            ) : audit?.status === "invalid" ? (
                              <span className="inline-flex items-center gap-1 text-xs font-medium text-crimson">
                                <AlertCircle className="h-3.5 w-3.5" />
                                Mismatch
                              </span>
                            ) : (
                              <button
                                type="button"
                                disabled={audit?.status === "checking" || !entry.beaconRandomnessHex}
                                onClick={() => void verifyProof(entry)}
                                className="editorial-link py-1.5 -my-1 text-xs text-ink-secondary cursor-pointer disabled:opacity-40"
                              >
                                {audit?.status === "checking" ? "Verifying…" : "Verify"}
                              </button>
                            )}
                            <Link
                              to={`/proof/${entry.id}`}
                              className="inline-flex items-center gap-0.5 py-1.5 -my-1 text-xs font-medium text-oxblood hover:underline"
                            >
                              <span>Proof #{entry.id}</span>
                              <ArrowUpRight className="h-3.5 w-3.5" />
                            </Link>
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ul>

                {/* Desktop booktabs table (>= sm) */}
                <div className="hidden sm:block overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs border-t border-t-ink/24 border-b border-b-ink/12">
                    <thead>
                      <tr className="border-b border-ink/12 text-[11px] text-ink-muted">
                        <th className="py-2 pr-3 font-normal w-[144px]">Date (UTC)</th>
                        <th className="py-2 px-3 font-normal w-[190px]">Curve</th>
                        <th
                          className="py-2 px-3 font-normal"
                          title="Verifiable elapsed time since 00:00 UTC drand drop (self-reported local compute shown beneath when supplied)"
                        >
                          <span className="metric-dotted">Solve time</span>
                        </th>
                        <th className="py-2 pl-3 text-right font-normal w-[195px]">Proof</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-ink/12">
                      {shownEntries.map((entry) => {
                        const pres = CURVE_PRESENTATION[entry.curveId];
                        const audit = auditState[entry.id];
                        const metaCaption = formatSolverMetaCaption(entry.clientMeta);
                        return (
                          <tr key={entry.id} className="hover:bg-linen/35 transition-colors">
                            <td className="py-3 pr-3 text-ink-muted tabular whitespace-nowrap align-top">
                              {formatReadableUtcDate(entry.utcDate)}
                            </td>
                            <td className="py-3 px-3 whitespace-nowrap align-top">
                              <Link
                                to={`/curve/${entry.curveId}`}
                                className="inline-flex items-center gap-1.5 font-medium text-ink hover:text-oxblood transition-colors"
                              >
                                <CurveGlyph
                                  curveId={entry.curveId}
                                  color={pres.accent}
                                  size={13}
                                />
                                <span>{pres.curveName}</span>
                              </Link>
                            </td>
                            <td className="py-3 px-3 align-top">
                              <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
                                <span className="font-medium text-ink tabular whitespace-nowrap">
                                  {formatDurationMs(entry.solveMs)}
                                </span>
                                {entry.computeMs !== null && (
                                  <span
                                    title="Self-reported local compute time (unverified); ranking uses verifiable elapsed time since 00:00 UTC drand drop"
                                    className="text-[11px] text-ink-muted tabular whitespace-nowrap"
                                  >
                                    self-reported {formatExactDurationMs(entry.computeMs)}
                                  </span>
                                )}
                              </div>
                              {metaCaption && (
                                <div
                                  title={entry.clientMeta ?? undefined}
                                  className="mt-0.5 text-[11px] text-ink-muted truncate max-w-[340px]"
                                >
                                  {metaCaption}
                                </div>
                              )}
                            </td>
                            <td className="py-3 pl-3 text-right whitespace-nowrap align-top">
                              <div className="inline-flex items-center gap-3.5">
                                {audit?.status === "valid" ? (
                                  <span
                                    title={audit.label}
                                    className="inline-flex items-center gap-1 text-xs font-medium text-moss"
                                  >
                                    <CheckCircle2 className="h-3.5 w-3.5" />
                                    Verified
                                  </span>
                                ) : audit?.status === "invalid" ? (
                                  <span className="inline-flex items-center gap-1 text-xs font-medium text-crimson">
                                    <AlertCircle className="h-3.5 w-3.5" />
                                    Mismatch
                                  </span>
                                ) : (
                                  <button
                                    type="button"
                                    disabled={
                                      audit?.status === "checking" || !entry.beaconRandomnessHex
                                    }
                                    onClick={() => void verifyProof(entry)}
                                    className="editorial-link text-xs text-ink-secondary cursor-pointer disabled:opacity-40"
                                  >
                                    {audit?.status === "checking" ? "Verifying…" : "Verify"}
                                  </button>
                                )}
                                <Link
                                  to={`/proof/${entry.id}`}
                                  title={`Inspect proof #${entry.id}`}
                                  className="inline-flex items-center gap-0.5 text-xs font-medium text-oxblood hover:underline"
                                >
                                  <span>#{entry.id}</span>
                                  <ArrowUpRight className="h-3 w-3" />
                                </Link>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {(remainingLoaded > 0 || hasMore || isUnfolded) && (
                  <div className="pt-2.5 space-y-1.5">
                    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1.5 text-xs">
                      <span className="font-editorial italic text-xs text-ink-muted tabular">
                        {remainingLoaded > 0 || hasMore
                          ? `Showing 1–${shownEntries.length} of ${
                              curveFilter === "all" ? data.totalSolves.toLocaleString("en-US") : `${entries.length}${hasMore ? "+" : ""}`
                            } proofs`
                          : `All ${shownEntries.length.toLocaleString("en-US")} proofs shown`}
                      </span>
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                        {(remainingLoaded > 0 || hasMore) && (
                          <button
                            type="button"
                            disabled={loadingMore}
                            onClick={handleUnfoldMore}
                            className="group inline-flex items-center gap-1 font-medium text-oxblood hover:underline underline-offset-4 cursor-pointer disabled:opacity-50"
                          >
                            <span>
                              {loadingMore
                                ? "Loading earlier…"
                                : remainingLoaded > 0
                                  ? `Unfold ${Math.min(UNFOLD_STEP, remainingLoaded)} more`
                                  : "Load earlier"}
                            </span>
                            <ChevronDown className="h-3.5 w-3.5 transition-transform duration-150 group-hover:translate-y-0.5" />
                          </button>
                        )}
                        {isUnfolded && (
                          <button
                            type="button"
                            onClick={() => setVisibleCount(INITIAL_VISIBLE_PROOFS)}
                            className="inline-flex items-center gap-1 text-ink-muted hover:text-ink cursor-pointer"
                          >
                            <span>Collapse</span>
                            <ChevronUp className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    {(remainingLoaded > 0 || hasMore) && (
                      <button
                        type="button"
                        disabled={loadingMore}
                        onClick={handleUnfoldMore}
                        aria-label="Unfold more verified proofs"
                        style={foldSkirtStyle}
                        className="block w-full cursor-pointer opacity-80 hover:opacity-100 transition-opacity"
                      />
                    )}
                  </div>
                )}
              </>
            )}
          </section>
        </>
      )}
    </main>
  );
}
