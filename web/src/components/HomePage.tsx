import { Suspense, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { Link, useNavigate } from "react-router";
import { ArrowRight, ChevronDown, ChevronUp, RefreshCw } from "@/components/icons";
import { CanaryMatrix } from "@/components/CanaryMatrix";
import { ComplexityMeter } from "@/components/ComplexityMeter";
import { CountdownWhisper, DropCountdownMoment } from "@/components/CountdownWhisper";
import { CurveGlyph } from "@/components/CurveGlyph";
import { ProductionUseLineRule } from "@/components/ProductionUseLineRule";
import { isStagingEnvironment } from "@/components/StagingBanner";
import { Pow2 } from "@/components/MathText";
import { Button } from "@/components/ui/button";
import {
  fetchLeaderboard,
  fetchOverview,
  type BreachedCanaryAlert,
  type BreachedSpecialKeyAlert,
  type CurveOverviewItem,
  type LeaderboardEntry,
  type OverviewResponse,
} from "@/lib/api";
import { SPECIAL_KEYS } from "@worker/specialKeys";
import {
  cn,
  formatCompactDurationMs,
  formatDurationMs,
  formatExactDurationMs,
  formatReadableUtcDate,
} from "@/lib/format";
import { CURVE_PRESENTATION, sortCurvesByOnlineLadder } from "@/lib/humanCopy";
import { lazyWithRetry } from "@/lib/lazyWithRetry";
import { selectHomeHighlights, type RankedHomeHighlight } from "@/lib/predictedZone";
import { useDropCountdown } from "@/lib/useDropCountdown";
import {
  dailyAnchorForDate,
  DRAND_QUICKNET,
  getActiveAuxiliaryCurves,
  getActivePairingLadderCurves,
  getActivePrimeLadderCurves,
  todayUtcDate,
  type CurveId,
  type CurveTrack,
} from "@worker/curves";

const LeaderboardPanel = lazyWithRetry(() =>
  import("@/components/LeaderboardPanel").then((m) => ({
    default: m.LeaderboardPanel,
  }))
);

interface HomePageProps {
  activeTrack?: CurveTrack;
  requestedDate?: string;
  onBreachedCanaries: (breaches: BreachedCanaryAlert[]) => void;
  onBreachedSpecialKeys?: (breaches: BreachedSpecialKeyAlert[]) => void;
}

function challengeDayNumber(utcDate: string): number | null {
  const launchMs = Date.parse(`${DRAND_QUICKNET.announcementDate}T00:00:00Z`);
  const targetMs = Date.parse(`${utcDate}T00:00:00Z`);
  if (!Number.isFinite(launchMs) || !Number.isFinite(targetMs)) return null;
  const diff = Math.round((targetMs - launchMs) / 86_400_000);
  return diff >= 0 ? diff + 1 : null;
}

export function HomePage({
  activeTrack = "prime",
  requestedDate,
  onBreachedCanaries,
  onBreachedSpecialKeys,
}: HomePageProps) {
  const navigate = useNavigate();
  const [liveToday, setLiveToday] = useState<string>(() => todayUtcDate());
  const isUpcomingDayRoute = Boolean(requestedDate && requestedDate > liveToday);
  const isArchiveDayRoute = Boolean(requestedDate && requestedDate < liveToday);
  const queryDate = requestedDate && requestedDate <= liveToday ? requestedDate : liveToday;
  const [overview, setOverview] = useState<OverviewResponse | null>(null);
  const [overviewError, setOverviewError] = useState<string | null>(null);
  const [loadingOverview, setLoadingOverview] = useState<boolean>(true);

  const [ledgerOpen, setLedgerOpen] = useState<boolean>(false);
  const [auxOpen, setAuxOpen] = useState<boolean>(false);
  const [lbScope, setLbScope] = useState<"daily" | "alltime">("daily");
  const [lbCurve, setLbCurve] = useState<CurveId | "all">("all");
  const [lbEntries, setLbEntries] = useState<LeaderboardEntry[]>([]);
  const [loadingLb, setLoadingLb] = useState<boolean>(false);

  const overviewAbortRef = useRef<AbortController | null>(null);

  // Reset per-curve ledger filter when switching tracks so we never query a curve from the other track
  useEffect(() => {
    setLbCurve("all");
  }, [activeTrack]);

  const loadOverview = useCallback(
    async (targetDate: string, opts?: { explicitDate?: boolean; silent?: boolean }) => {
      overviewAbortRef.current?.abort();
      const ac = new AbortController();
      overviewAbortRef.current = ac;
      if (!opts?.silent) setLoadingOverview(true);
      setOverviewError(null);
      try {
        const data = await fetchOverview(targetDate, ac.signal, {
          explicitDate: opts?.explicitDate,
        });
        if (ac.signal.aborted) return null;
        setOverview(data);
        onBreachedCanaries(data.breachedCanaries);
        onBreachedSpecialKeys?.(data.breachedSpecialKeys ?? []);
        return data;
      } catch (err) {
        if (ac.signal.aborted) return null;
        if (!opts?.silent) {
          setOverviewError(
            err instanceof Error ? err.message : "Could not load today's challenges"
          );
        }
        throw err;
      } finally {
        if (!ac.signal.aborted && !opts?.silent) setLoadingOverview(false);
      }
    },
    [onBreachedCanaries, onBreachedSpecialKeys]
  );

  useEffect(() => {
    void loadOverview(queryDate).catch(() => {});
    return () => {
      overviewAbortRef.current?.abort();
    };
  }, [queryDate, loadOverview]);

  const isPairing = activeTrack === "pairing";
  const effectiveDate = overview?.beacon?.utcDate ?? queryDate;
  const upcomingChallengeNum =
    isUpcomingDayRoute && requestedDate ? challengeDayNumber(requestedDate) : null;
  const requestedChallengeNum = requestedDate ? challengeDayNumber(requestedDate) : null;
  void dailyAnchorForDate;

  const handleDropRollover = useCallback(
    async (targetUtcDate: string, ctx: { preview: boolean }): Promise<boolean> => {
      if (ctx.preview) {
        const refreshed = await loadOverview(effectiveDate, { silent: true });
        return Boolean(refreshed);
      }
      const data = await fetchOverview(targetUtcDate, undefined, { explicitDate: true });
      if (data.beacon.utcDate !== targetUtcDate) return false;
      setOverview(data);
      setLiveToday(targetUtcDate);
      onBreachedCanaries(data.breachedCanaries);
      onBreachedSpecialKeys?.(data.breachedSpecialKeys ?? []);
      return true;
    },
    [effectiveDate, loadOverview, onBreachedCanaries, onBreachedSpecialKeys]
  );

  const dropCountdown = useDropCountdown({
    nextDropSec: overview?.nextDropSec ?? null,
    explicitTargetDate: isUpcomingDayRoute ? requestedDate : undefined,
    disabled: isArchiveDayRoute,
    onRollover: handleDropRollover,
  });

  useEffect(() => {
    if (!ledgerOpen) return;
    const ac = new AbortController();
    setLoadingLb(true);
    fetchLeaderboard(
      { scope: lbScope, curve: lbCurve, utcDate: effectiveDate, track: activeTrack },
      ac.signal
    )
      .then((res) => {
        if (!ac.signal.aborted) setLbEntries(res.entries);
      })
      .catch(() => {
        if (!ac.signal.aborted) setLbEntries([]);
      })
      .finally(() => {
        if (!ac.signal.aborted) setLoadingLb(false);
      });
    return () => ac.abort();
  }, [ledgerOpen, lbScope, lbCurve, effectiveDate, activeTrack]);

  const openCurve = useCallback(
    (curveId: CurveId) => {
      const qs = isArchiveDayRoute && requestedDate ? `?date=${encodeURIComponent(requestedDate)}` : "";
      navigate(`/curve/${curveId}${qs}`);
    },
    [navigate, isArchiveDayRoute, requestedDate]
  );

  const includeScheduled = isStagingEnvironment();
  const activePrimeLadder = getActivePrimeLadderCurves(effectiveDate, includeScheduled);
  const activePairingLadder = getActivePairingLadderCurves(effectiveDate, includeScheduled);
  const activeAuxiliary = getActiveAuxiliaryCurves(effectiveDate, includeScheduled);
  const trackMetaList = isPairing ? activePairingLadder : activePrimeLadder;
  const skeletonAboveCount = trackMetaList.filter((c) => !c.belowProductionLine).length;
  const skeletonBelowCount = trackMetaList.filter((c) => c.belowProductionLine).length;

  // Select bottom-of-page achievement highlights:
  // - primary: global production canary breach if any exists, otherwise the hardest solved curve on the active track
  // - mostImpressive: strongest verified break strictly outside the predicted scaling zone, shown as a second row when it differs from primary
  const homeHighlights = useMemo(() => {
    if (!overview) return { primary: null, mostImpressive: null };
    return selectHomeHighlights(overview.curves, activeTrack);
  }, [overview, activeTrack]);

  // Quietly highlight the hardest broken main-ladder pairing curve when viewing the Prime track so visitors discover /pairings
  const hardestBrokenPairing = overview?.curves
    .filter((c) => c.track === "pairing" && !c.auxiliary && c.allTimeRecord !== null)
    .sort((a, b) =>
      b.effectiveSecurityBits !== a.effectiveSecurityBits
        ? b.effectiveSecurityBits - a.effectiveSecurityBits
        : b.bits - a.bits
    )[0];

  return (
    <main className="mx-auto w-full max-w-[920px] flex-1 px-5 sm:px-8">
      <section className="pt-6 pb-4 space-y-1.5">
        <h1 className="font-editorial text-[28px] sm:text-[34px] font-medium tracking-[-0.02em] leading-[1.08] text-ink">
          <em className="italic font-medium text-oxblood">Daily</em>{" "}
          elliptic curve key recovery challenges
        </h1>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs leading-[1.35] text-ink-muted">
          <span
            className="font-medium text-ink"
            title={
              !isArchiveDayRoute && !isUpcomingDayRoute
                ? formatReadableUtcDate(effectiveDate)
                : undefined
            }
          >
            {requestedChallengeNum !== null && isArchiveDayRoute
              ? `Challenge #${requestedChallengeNum} · ${formatReadableUtcDate(effectiveDate)}`
              : isArchiveDayRoute || isUpcomingDayRoute
                ? formatReadableUtcDate(effectiveDate)
                : `${formatReadableUtcDate(effectiveDate).replace(/,\s*\d{4}$/, "")} keys live`}
          </span>

          {isArchiveDayRoute ? (
            <span className="inline-flex items-center gap-2 text-ink-muted">
              <span>Archive</span>
              <span>·</span>
              <Link to="/" className="editorial-link text-oxblood">
                View today →
              </Link>
            </span>
          ) : isUpcomingDayRoute && requestedDate ? (
            <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-0.5 text-ink-muted">
              <span>
                {upcomingChallengeNum !== null
                  ? `Challenge #${upcomingChallengeNum} (${formatReadableUtcDate(requestedDate)})`
                  : formatReadableUtcDate(requestedDate)}
              </span>
              {overview && (
                <>
                  <span>·</span>
                  <CountdownWhisper
                    nextDropSec={overview.nextDropSec}
                    countdown={dropCountdown}
                    onReadyRefresh={() => void loadOverview(todayUtcDate(), { explicitDate: true }).catch(() => {})}
                    className="text-ink-muted"
                  />
                </>
              )}
            </span>
          ) : overview ? (
            <CountdownWhisper
              nextDropSec={overview.nextDropSec}
              countdown={dropCountdown}
              onReadyRefresh={() => void loadOverview(todayUtcDate(), { explicitDate: true }).catch(() => {})}
              className="text-ink-muted"
            />
          ) : null}
        </div>
      </section>

      <DropCountdownMoment countdown={dropCountdown} />

      {/* Parallel Track Switcher: active oxblood underline floats directly on paper */}
      <div
        data-testid="track-switcher"
        className="mb-4 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1.5"
      >
        <div
          role="tablist"
          aria-label="Challenge track"
          className="flex items-center gap-5"
        >
          <Link
            to={requestedDate ? `/day/${requestedDate}` : "/"}
            role="tab"
            aria-selected={!isPairing}
            data-testid="track-tab-prime"
            className={cn(
              "inline-flex items-baseline gap-1.5 pb-2 text-sm border-b-2 transition-colors whitespace-nowrap",
              !isPairing
                ? "border-oxblood text-ink font-semibold"
                : "border-transparent text-ink-secondary hover:text-ink"
            )}
          >
            <span>Prime curves</span>
            <span className="text-xs text-ink-muted tabular">
              ({activePrimeLadder.length})
            </span>
          </Link>

          <Link
            to={requestedDate ? `/day/${requestedDate}?track=pairing` : "/pairings"}
            role="tab"
            aria-selected={isPairing}
            data-testid="track-tab-pairing"
            className={cn(
              "inline-flex items-baseline gap-1.5 pb-2 text-sm border-b-2 transition-colors whitespace-nowrap",
              isPairing
                ? "border-oxblood text-ink font-semibold"
                : "border-transparent text-ink-secondary hover:text-ink"
            )}
          >
            <span>Pairing-friendly</span>
            <span className="text-xs text-ink-muted tabular">
              ({activePairingLadder.length})
            </span>
          </Link>
        </div>

        {isPairing ? (
          <p className="hidden md:block pb-2 text-xs text-ink-muted">
            <Link to="/algorithms#pairings" className="editorial-link text-oxblood">
              How pairings weaken ECDLP →
            </Link>
          </p>
        ) : hardestBrokenPairing ? (
          <p className="hidden md:block pb-2 text-xs text-ink-muted">
            <Link to="/pairings" className="editorial-link text-oxblood">
              {hardestBrokenPairing.displayName.split(" ")[0]} cracked on Pairings →
            </Link>
          </p>
        ) : null}
      </div>

      {overviewError && (
        <div className="mb-8 border-t border-b border-crimson/30 py-4 flex items-center justify-between gap-4 text-sm text-crimson">
          <span>{overviewError}</span>
          <Button variant="outline" size="sm" onClick={() => void loadOverview(queryDate)}>
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Retry</span>
          </Button>
        </div>
      )}

      {loadingOverview && !overview ? (
        <div className="py-2" aria-label="Loading daily challenge ladder">
          <div className="space-y-[2px]">
            {Array.from({ length: skeletonAboveCount }, (_, n) => (
              <div
                key={`pre-${n}`}
                className="h-[54px] bg-linen/28 animate-pulse"
              />
            ))}
          </div>
          <div className="py-6 sm:py-7">
            <div className="h-[2px] border-b-2 border-dashed border-prod-line/30" />
          </div>
          <div className="space-y-[2px]">
            {Array.from({ length: skeletonBelowCount }, (_, n) => (
              <div
                key={`prod-${n}`}
                className="h-[54px] bg-linen/28 animate-pulse"
              />
            ))}
          </div>
        </div>
      ) : overview ? (
        <>
          <CanaryMatrix
            curves={overview.curves}
            track={activeTrack}
            effectiveDate={effectiveDate}
            anySpecialBreached={(overview.breachedSpecialKeys?.length ?? 0) > 0}
            onOpenCurve={openCurve}
          />

          {/* Quiet hairline link to The Vault (Famous Public Keys) */}
          {(() => {
            const breachedCount = overview.breachedSpecialKeys?.length ?? 0;
            const pendingCount = overview.pendingSpecialValidationCount ?? 0;
            return (
              <Link
                to="/vault"
                data-testid="famous-keys-bar"
                className={cn(
                  "group mt-5 sm:mt-6 flex items-center justify-between gap-4 border-y px-3 sm:px-3.5 py-2.5 transition-colors",
                  breachedCount > 0
                    ? "border-crimson/35 bg-crimson/[0.06] hover:bg-crimson/[0.1]"
                    : pendingCount > 0
                      ? "border-ochre/35 bg-ochre/[0.05] hover:bg-ochre/[0.09]"
                      : "border-ink/12 hover:bg-linen/40"
                )}
              >
                <span className="flex flex-wrap items-baseline gap-x-1.5 min-w-0">
                  <span className="font-editorial italic text-sm text-ink group-hover:text-oxblood transition-colors shrink-0">
                    The Vault
                  </span>
                  <span className="text-xs text-ink-muted">· Famous public keys</span>
                </span>
                <span
                  className={cn(
                    "inline-flex items-center gap-1.5 text-xs tabular shrink-0 transition-colors",
                    breachedCount > 0
                      ? "font-semibold text-crimson"
                      : pendingCount > 0
                        ? "font-medium text-ochre"
                        : "text-ink-muted group-hover:text-oxblood"
                  )}
                >
                  <span>
                    {breachedCount > 0
                      ? `${breachedCount} of ${SPECIAL_KEYS.length} breached${pendingCount > 0 ? ` · ${pendingCount} pending` : ""}`
                      : pendingCount > 0
                        ? `${pendingCount} pending validation`
                        : `${SPECIAL_KEYS.length} unbroken`}
                  </span>
                  <ArrowRight className="h-3.5 w-3.5 transition-transform duration-150 group-hover:translate-x-0.5" />
                </span>
              </Link>
            );
          })()}

          {/* Very subtle collapsible Auxiliary Challenges drawer directly below The Vault */}
          {(() => {
            const byId = new Map<CurveId, CurveOverviewItem>(
              overview.curves.map((c) => [c.id, c])
            );
            const auxItems = sortCurvesByOnlineLadder(
              activeAuxiliary
                .map((m) => byId.get(m.id))
                .filter((c): c is CurveOverviewItem => Boolean(c))
            );
            if (auxItems.length === 0) return null;

            const auxBreachedCanaryCount = auxItems.filter(
              (c) => c.belowProductionLine && c.allTimeRecord !== null
            ).length;
            const auxPendingCount = auxItems.reduce(
              (acc, c) => acc + (c.pendingValidationCount ?? 0),
              0
            );
            const auxSolvedCount = auxItems.filter((c) => c.allTimeRecord !== null).length;
            const isExpanded = auxOpen || auxBreachedCanaryCount > 0;
            const auxLegacy = auxItems.filter((c) => !c.belowProductionLine);
            const auxCanaries = auxItems.filter((c) => c.belowProductionLine);
            const auxNameList = [...auxLegacy, ...auxCanaries]
              .map((c) => CURVE_PRESENTATION[c.id].curveName)
              .join(", ");
            const auxCountLabel = `${auxItems.length} ${auxItems.length === 1 ? "curve" : "curves"}`;
            const auxCanaryNames = auxCanaries.map((c) => CURVE_PRESENTATION[c.id].curveName);
            const auxCanarySentence =
              auxCanaryNames.length > 0
                ? ` ${
                    auxCanaryNames.length === 1
                      ? `${auxCanaryNames[0]} sits`
                      : `${auxCanaryNames.slice(0, -1).join(", ")} and ${auxCanaryNames[auxCanaryNames.length - 1]} sit`
                  } below the Production Use Line and enter offline validation before publishing.`
                : "";

            const renderAuxRow = (curve: CurveOverviewItem) => {
              const p = CURVE_PRESENTATION[curve.id];
              const best = curve.allTimeRecord;
              const isBreachedProd = curve.belowProductionLine && best !== null;
              const workUnit = curve.expectedRhoOps.split(" ").slice(1).join(" ") || "ops";
              const auxTooltip =
                p.noPrecompLog2 > p.log2Work
                  ? `Online with standard precomputation: 2^${p.log2Work} ops (top bar). Cold-start without precomputation: 2^${p.noPrecompLog2} ops (darker bar).`
                  : `Online and cold-start classical work: 2^${p.log2Work} ops.`;
              const washStyle = {
                "--row-wash": p.rowWash,
                "--row-wash-hover": p.rowWashHover,
              } as CSSProperties;

              return (
                <li
                  key={curve.id}
                  data-curve-id={curve.id}
                  data-auxiliary="true"
                  data-production={curve.belowProductionLine ? "true" : "false"}
                >
                  <a
                    href={`/curve/${curve.id}`}
                    onClick={(e) => {
                      e.preventDefault();
                      openCurve(curve.id);
                    }}
                    style={washStyle}
                    className="ledger-specimen-row group block sm:grid sm:grid-cols-[minmax(0,1fr)_144px_148px] lg:grid-cols-[minmax(0,1fr)_176px_200px] sm:items-center gap-x-4 py-2 sm:py-[8px] px-3 sm:px-3.5"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 min-w-0">
                          <CurveGlyph curveId={curve.id} color={p.accent} size={13} />
                          <span className="text-sm leading-[1.25] font-semibold tracking-[-0.015em] text-ink group-hover:text-oxblood transition-colors">
                            {p.curveName}
                          </span>
                          <span
                            style={{ color: p.accent }}
                            className="text-[11px] leading-[1.25] font-medium whitespace-nowrap"
                          >
                            {p.bandLabel}
                          </span>
                          {p.specAlias && (
                            <span className="hidden md:inline text-xs leading-[1.25] text-ink-muted">
                              · {p.specAlias}
                            </span>
                          )}
                        </div>
                        <span
                          className="sm:hidden text-xs font-semibold tabular shrink-0"
                          style={{ color: p.accent }}
                        >
                          <Pow2 exp={p.log2Work} suffix={workUnit} />
                        </span>
                      </div>
                      <p className="hidden sm:block mt-0.5 pl-[21px] text-xs leading-[1.25] text-ink-body truncate">
                        {p.useCase}
                      </p>
                      <p className="sm:hidden mt-0.5 pl-[21px] text-xs text-ink-body leading-snug">
                        {p.mobileSummary}
                      </p>
                    </div>

                    <ComplexityMeter
                      onlineLog2={p.log2Work}
                      noPrecompLog2={p.noPrecompLog2}
                      accent={p.accent}
                      tooltip={auxTooltip}
                      ariaLabel={`Online precomputed work 2^${p.log2Work}, cold-start 2^${p.noPrecompLog2}`}
                    />

                    <div className="mt-1 pt-0.5 pl-[21px] sm:mt-0 sm:pt-0 sm:pl-0 flex items-center justify-between sm:justify-end gap-2.5 shrink-0 sm:text-right">
                      <div className="min-w-0">
                        {isBreachedProd && best ? (
                          <>
                            <div
                              title={`Wall-clock since 00:00 UTC: ${formatDurationMs(best.solveMs)}${best.computeMs !== null ? ` · self-reported compute: ${formatExactDurationMs(best.computeMs)}` : ""}`}
                              className="text-xs font-semibold text-crimson tabular whitespace-nowrap"
                            >
                              Breached · {formatCompactDurationMs(best.solveMs)}
                            </div>
                            <div className="text-[11px] text-ink-body whitespace-nowrap">
                              {best.handle} · {formatReadableUtcDate(best.utcDate)}
                            </div>
                          </>
                        ) : best ? (
                          <>
                            <div
                              title={`Wall-clock since 00:00 UTC: ${formatDurationMs(best.solveMs)}${best.computeMs !== null ? ` · self-reported compute: ${formatExactDurationMs(best.computeMs)}` : ""}`}
                              className="text-sm leading-[1.25] font-semibold text-ink tabular whitespace-nowrap"
                            >
                              {formatCompactDurationMs(best.solveMs)}
                            </div>
                            <div className="mt-0.5 text-[11px] leading-[1.25] text-ink-body whitespace-nowrap">
                              <span>{best.handle}</span>
                              {" · "}
                              <span className="text-ink-muted">
                                {formatReadableUtcDate(best.utcDate)}
                              </span>
                            </div>
                          </>
                        ) : (curve.pendingValidationCount ?? 0) > 0 ? (
                          <div className="text-xs text-ochre italic font-editorial whitespace-nowrap">
                            Pending validation
                          </div>
                        ) : (
                          <div className="text-xs text-ink-muted italic font-editorial whitespace-nowrap">
                            Unbroken
                          </div>
                        )}
                      </div>
                      <ArrowRight className="h-3.5 w-3.5 text-ink-muted/75 group-hover:text-oxblood transition-transform duration-150 group-hover:translate-x-0.5 shrink-0" />
                    </div>
                  </a>
                </li>
              );
            };

            return (
              <section
                aria-label="Auxiliary challenges"
                data-testid="auxiliary-challenges-section"
                className="border-b border-ink/12"
              >
                <button
                  type="button"
                  data-testid="auxiliary-challenges-bar"
                  aria-expanded={isExpanded}
                  onClick={() => setAuxOpen((v) => !v)}
                  className={cn(
                    "group w-full flex items-center justify-between gap-4 px-3 sm:px-3.5 py-2.5 text-left transition-colors cursor-pointer",
                    auxBreachedCanaryCount > 0
                      ? "bg-crimson/[0.06] hover:bg-crimson/[0.1]"
                      : auxPendingCount > 0
                        ? "bg-ochre/[0.05] hover:bg-ochre/[0.09]"
                        : "hover:bg-linen/40"
                  )}
                >
                  <span className="flex flex-wrap items-baseline gap-x-1.5 min-w-0">
                    <span className="font-editorial italic text-sm text-ink group-hover:text-oxblood transition-colors shrink-0">
                      Auxiliary challenges
                    </span>
                    <span className="text-xs text-ink-muted truncate">
                      · {auxNameList}
                    </span>
                  </span>
                  <span
                    className={cn(
                      "inline-flex items-center gap-1.5 text-xs tabular shrink-0 transition-colors",
                      auxBreachedCanaryCount > 0
                        ? "font-semibold text-crimson"
                        : auxPendingCount > 0
                          ? "font-medium text-ochre"
                          : "text-ink-muted group-hover:text-oxblood"
                    )}
                  >
                    <span>
                      {auxBreachedCanaryCount > 0
                        ? `${auxBreachedCanaryCount} canary breached`
                        : auxPendingCount > 0
                          ? `${auxPendingCount} pending`
                          : auxSolvedCount > 0
                            ? `${auxCountLabel} · ${auxSolvedCount} broken`
                            : auxCountLabel}
                    </span>
                    {isExpanded ? (
                      <ChevronUp className="h-3.5 w-3.5" />
                    ) : (
                      <ChevronDown className="h-3.5 w-3.5" />
                    )}
                  </span>
                </button>

                {isExpanded && (
                  <div
                    data-testid="auxiliary-challenges-list"
                    className="animate-reveal pb-3 pt-1.5 space-y-2"
                  >
                    <p className="px-3 sm:px-3.5 text-xs leading-relaxed text-ink-muted">
                      Daily challenges outside the main ladders.
                      {auxCanarySentence}
                    </p>
                    <ul className="space-y-[2px]">
                      {auxLegacy.map((curve) => renderAuxRow(curve))}
                    </ul>
                    {auxCanaries.length > 0 && (
                      <>
                        <ProductionUseLineRule
                          label="Production canaries"
                          breached={auxBreachedCanaryCount > 0}
                          className="px-3 sm:px-3.5 pt-1"
                        />
                        <ul className="space-y-[2px]">
                          {auxCanaries.map((curve) => renderAuxRow(curve))}
                        </ul>
                      </>
                    )}
                  </div>
                )}
              </section>
            );
          })()}
        </>
      ) : null}

      {/* Bottom frontier & predicted-zone anomaly highlights: full-row clickable open-paper hairline ledger rows aligned with Vault and Auxiliary */}
      {(() => {
        const formatFloorHint = (sec: number): string => {
          if (!Number.isFinite(sec) || sec <= 0) return "<1ms";
          if (sec < 31_557_600) {
            return formatCompactDurationMs(Math.max(1, Math.round(sec * 1000)));
          }
          const years = sec / 31_557_600;
          if (years < 1000) return `${Math.round(years)} yr`;
          return `10^${Math.round(Math.log10(years))} yr`;
        };

        const renderHighlightRow = (item: RankedHomeHighlight, kind: "primary" | "impressive") => {
          const pres = CURVE_PRESENTATION[item.curve.id];
          const workSuffix = item.curve.expectedRhoOps.split(" ").slice(1).join(" ") || "ops";
          const isCanaryBreach = kind === "primary" && item.curve.belowProductionLine;
          const isImpressive = kind === "impressive";
          const isSubgeneric = item.zone.belowPrecompFrontier;
          const isPrecomp = item.zone.inPrecompFrontier;
          const showRegimeNote = (isSubgeneric || isPrecomp) && !isCanaryBreach;
          const label = isImpressive
            ? isSubgeneric
              ? "Most impressive"
              : "Precomputation break"
            : isCanaryBreach
              ? "Canary breach"
              : activeTrack === "pairing"
                ? "Best pairing break"
                : "Latest frontier break";

          return (
            <Link
              key={`${kind}-${item.curve.id}-${item.record.id}`}
              to={`/proof/${item.record.id}`}
              aria-label={`View proof #${item.record.id} for ${pres.curveName}`}
              data-testid={isImpressive ? "most-impressive-banner" : "latest-achievement-banner"}
              className={cn(
                "group block border-b px-3 sm:px-3.5 py-2.5 sm:py-3 transition-colors cursor-pointer",
                isCanaryBreach
                  ? "border-crimson/35 bg-crimson/[0.05] hover:bg-crimson/[0.09]"
                  : isSubgeneric
                    ? "border-crimson/25 bg-crimson/[0.035] hover:bg-crimson/[0.07]"
                    : isPrecomp
                      ? "border-ochre/30 bg-ochre/[0.045] hover:bg-ochre/[0.08]"
                      : "border-ink/12 hover:bg-linen/45"
              )}
            >
              <div className="flex flex-col sm:flex-row sm:items-baseline sm:justify-between gap-x-4 gap-y-1">
                <div className="min-w-0 flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5 leading-snug">
                  <span
                    className={cn(
                      "font-editorial italic text-sm transition-colors shrink-0",
                      isCanaryBreach || (isImpressive && isSubgeneric)
                        ? "text-crimson font-medium"
                        : isImpressive && isPrecomp
                          ? "text-ochre font-medium"
                          : "text-ink group-hover:text-oxblood"
                    )}
                  >
                    {label}
                  </span>
                  <span aria-hidden="true" className="text-xs text-ink-muted">
                    ·
                  </span>
                  <span
                    style={{ color: pres.accent }}
                    className="inline-flex items-center gap-1 text-xs font-semibold shrink-0"
                  >
                    <CurveGlyph
                      curveId={item.curve.id}
                      color={pres.accent}
                      size={12}
                    />
                    <span>{pres.curveName}</span>
                  </span>
                  <span
                    title={`Wall-clock since 00:00 UTC: ${formatDurationMs(item.record.solveMs)}`}
                    className="text-xs font-semibold text-ink tabular shrink-0"
                  >
                    {formatCompactDurationMs(item.record.solveMs)}
                  </span>
                  <span className="text-xs text-ink-secondary shrink-0">
                    by {item.record.handle}
                  </span>
                  <span className="text-xs text-ink-muted tabular">
                    ·{" "}
                    <Pow2
                      exp={pres.log2Work}
                      suffix={workSuffix}
                    />
                    {showRegimeNote && (
                      <>
                        {" "}
                        ·{" "}
                        <span
                          className={cn(
                            "font-medium",
                            isSubgeneric ? "text-crimson" : "text-ochre"
                          )}
                          title={
                            isSubgeneric
                              ? `Faster than the asymptotic precomputation frontier (~${formatFloorHint(item.zone.precompFloorSec)})`
                              : `Faster than the cold-start scaling cone (~${formatFloorHint(item.zone.predictedFloorSec)}), within the precomputation frontier`
                          }
                        >
                          {isSubgeneric ? "below precomputation frontier" : "precomputation frontier"}
                        </span>
                      </>
                    )}{" "}
                    · {formatReadableUtcDate(item.record.utcDate).replace(/,\s*\d{4}$/, "")}
                  </span>
                </div>

                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-oxblood group-hover:underline underline-offset-4 whitespace-nowrap shrink-0 tabular">
                  <span>View proof #{item.record.id}</span>
                  <ArrowRight className="h-3.5 w-3.5 transition-transform duration-150 group-hover:translate-x-0.5" />
                </span>
              </div>
            </Link>
          );
        };

        return (
          <>
            {homeHighlights.primary && renderHighlightRow(homeHighlights.primary, "primary")}
            {homeHighlights.mostImpressive &&
              renderHighlightRow(homeHighlights.mostImpressive, "impressive")}
          </>
        );
      })()}

      <section className="mt-6">
        <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2">
          {loadingOverview && !overview ? (
            <div className="text-xs text-ink-muted py-1">Loading verified proof ledger…</div>
          ) : overview ? (
            <button
              type="button"
              onClick={() => setLedgerOpen((v) => !v)}
              aria-expanded={ledgerOpen}
              className="inline-flex items-center gap-1.5 py-1.5 text-sm text-ink-secondary hover:text-oxblood transition-colors cursor-pointer"
            >
              <span className="editorial-link">
                {ledgerOpen
                  ? "Hide verified proof ledger"
                  : "View verified proof ledger"}
              </span>
              {ledgerOpen ? (
                <ChevronUp className="h-3.5 w-3.5" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" />
              )}
            </button>
          ) : null}
        </div>

        {ledgerOpen && (
          <div className="animate-reveal mt-6">
            <Suspense
              fallback={
                <div className="py-6 text-xs text-ink-muted">Loading verified ledger…</div>
              }
            >
              <LeaderboardPanel
                scope={lbScope}
                onScopeChange={setLbScope}
                curveFilter={lbCurve}
                onCurveFilterChange={setLbCurve}
                track={activeTrack}
                onOpenCurve={openCurve}
                utcDate={effectiveDate}
                entries={lbEntries}
                loading={loadingLb}
              />
            </Suspense>
          </div>
        )}
      </section>
    </main>
  );
}
