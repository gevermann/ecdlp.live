import { Suspense, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { Link, useNavigate } from "react-router";
import { ArrowRight, ChevronDown, ChevronUp, RefreshCw } from "lucide-react";
import { CanaryMatrix } from "@/components/CanaryMatrix";
import { CountdownWhisper } from "@/components/CountdownWhisper";
import { CurveGlyph } from "@/components/CurveGlyph";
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
  formatReadableUtcDate,
} from "@/lib/format";
import { CURVE_PRESENTATION, SHARED_LOG2_SCALE_MAX } from "@/lib/humanCopy";
import { lazyWithRetry } from "@/lib/lazyWithRetry";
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
  const today = todayUtcDate();
  const isUpcomingDayRoute = Boolean(requestedDate && requestedDate > today);
  const isArchiveDayRoute = Boolean(requestedDate && requestedDate < today);
  const queryDate = requestedDate && requestedDate <= today ? requestedDate : today;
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
    async (targetDate: string) => {
      overviewAbortRef.current?.abort();
      const ac = new AbortController();
      overviewAbortRef.current = ac;
      setLoadingOverview(true);
      setOverviewError(null);
      try {
        const data = await fetchOverview(targetDate, ac.signal);
        if (ac.signal.aborted) return;
        setOverview(data);
        onBreachedCanaries(data.breachedCanaries);
        onBreachedSpecialKeys?.(data.breachedSpecialKeys ?? []);
      } catch (err) {
        if (ac.signal.aborted) return;
        setOverviewError(
          err instanceof Error ? err.message : "Could not load today's challenges"
        );
      } finally {
        if (!ac.signal.aborted) setLoadingOverview(false);
      }
    },
    [onBreachedCanaries, onBreachedSpecialKeys]
  );

  useEffect(() => {
    void loadOverview(queryDate);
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

  // Select the single biggest verified achievement across all 34 curves:
  // production breaches take top priority; otherwise highest effective security work
  // (shared /264 log2 scale), breaking ties by most recent verification timestamp, then bit width.
  const latestBiggestAchievement = useMemo(() => {
    if (!overview) return null;
    const solved = overview.curves.filter(
      (c): c is CurveOverviewItem & { allTimeRecord: NonNullable<CurveOverviewItem["allTimeRecord"]> } =>
        c.allTimeRecord !== null
    );
    if (solved.length === 0) return null;
    solved.sort((a, b) => {
      if (a.belowProductionLine !== b.belowProductionLine) {
        return a.belowProductionLine ? -1 : 1;
      }
      if (a.effectiveSecurityBits !== b.effectiveSecurityBits) {
        return b.effectiveSecurityBits - a.effectiveSecurityBits;
      }
      const aTime = a.allTimeRecord.verifiedAtMs ?? 0;
      const bTime = b.allTimeRecord.verifiedAtMs ?? 0;
      if (aTime !== bTime) return bTime - aTime;
      return b.bits - a.bits;
    });
    const top = solved[0];
    const pres = CURVE_PRESENTATION[top.id];
    const workSuffix = top.expectedRhoOps.split(" ").slice(1).join(" ") || "ops";
    return {
      curve: top,
      record: top.allTimeRecord,
      pres,
      workSuffix,
      isFirstOnly: (top.totalCurveSolves ?? 0) === 1,
    };
  }, [overview]);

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
      <section className="relative pt-5 pb-3.5 sm:pt-6 sm:pb-4 space-y-1.5">
        {/* Delicate copperplate real Weierstrass curve y^2 = x^3 - 2.25x + 1.50 resting in clean right margin */}
        <svg
          viewBox="0 0 290 96"
          aria-hidden="true"
          className="pointer-events-none hidden lg:block absolute right-[-4px] top-2 w-[196px] h-[65px] overflow-visible select-none"
        >
          <defs>
            <linearGradient id="hero-ec-fade" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="var(--accent-prod-line)" stopOpacity="0.42" />
              <stop offset="76%" stopColor="var(--accent-prod-line)" stopOpacity="0.30" />
              <stop offset="100%" stopColor="var(--accent-prod-line)" stopOpacity="0" />
            </linearGradient>
          </defs>
          <path
            d="M 288.0 91.8 L 281.3 88.2 L 274.7 84.8 L 268.2 81.5 L 261.7 78.2 L 255.3 75.1 L 248.9 72.2 L 242.6 69.3 L 236.4 66.6 L 230.2 64.1 L 224.1 61.7 L 218.0 59.6 L 212.0 57.8 L 206.1 56.4 L 200.2 55.6 L 194.4 55.5 L 188.7 55.9 L 183.0 56.8 L 177.4 58.0 L 171.9 59.4 L 166.4 60.7 L 161.0 62.1 L 155.7 63.5 L 150.4 64.8 L 145.2 66.1 L 140.1 67.3 L 135.0 68.4 L 130.0 69.5 L 125.1 70.4 L 120.3 71.3 L 115.5 72.1 L 110.9 72.9 L 106.3 73.5 L 101.7 74.1 L 97.3 74.6 L 92.9 75.0 L 88.6 75.3 L 84.4 75.5 L 80.3 75.7 L 76.3 75.8 L 72.3 75.8 L 68.5 75.7 L 64.7 75.5 L 61.1 75.2 L 57.5 74.9 L 54.0 74.5 L 50.6 74.0 L 47.4 73.4 L 44.2 72.8 L 41.1 72.0 L 38.2 71.2 L 35.3 70.3 L 32.6 69.3 L 30.0 68.2 L 27.5 67.0 L 25.2 65.8 L 23.0 64.4 L 20.9 63.0 L 19.0 61.5 L 17.3 59.8 L 15.8 58.0 L 14.4 56.1 L 13.3 53.9 L 12.4 51.5 L 12.0 48.0 L 12.4 44.5 L 13.3 42.1 L 14.4 39.9 L 15.8 38.0 L 17.3 36.2 L 19.0 34.5 L 20.9 33.0 L 23.0 31.6 L 25.2 30.2 L 27.5 29.0 L 30.0 27.8 L 32.6 26.7 L 35.3 25.7 L 38.2 24.8 L 41.1 24.0 L 44.2 23.2 L 47.4 22.6 L 50.6 22.0 L 54.0 21.5 L 57.5 21.1 L 61.1 20.8 L 64.7 20.5 L 68.5 20.3 L 72.3 20.2 L 76.3 20.2 L 80.3 20.3 L 84.4 20.5 L 88.6 20.7 L 92.9 21.0 L 97.3 21.4 L 101.7 21.9 L 106.3 22.5 L 110.9 23.1 L 115.5 23.9 L 120.3 24.7 L 125.1 25.6 L 130.0 26.5 L 135.0 27.6 L 140.1 28.7 L 145.2 29.9 L 150.4 31.2 L 155.7 32.5 L 161.0 33.9 L 166.4 35.3 L 171.9 36.6 L 177.4 38.0 L 183.0 39.2 L 188.7 40.1 L 194.4 40.5 L 200.2 40.4 L 206.1 39.6 L 212.0 38.2 L 218.0 36.4 L 224.1 34.3 L 230.2 31.9 L 236.4 29.4 L 242.6 26.7 L 248.9 23.8 L 255.3 20.9 L 261.7 17.8 L 268.2 14.5 L 274.7 11.2 L 281.3 7.8 L 288.0 4.2"
            fill="none"
            stroke="url(#hero-ec-fade)"
            strokeWidth="1.35"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>

        <h1 className="relative font-editorial text-[clamp(1.85rem,3.4vw,2.45rem)] font-medium tracking-[-0.02em] leading-[1.08] text-ink max-w-[24ch] sm:max-w-none">
          How fast can{" "}
          <em className="italic font-medium text-oxblood pr-0.5">you</em> break an
          elliptic curve?
        </h1>

        <div className="relative flex flex-wrap items-center gap-x-4 gap-y-1 text-[12.5px] leading-[1.35] text-ink-muted">
          <span className="font-medium text-ink">
            {requestedChallengeNum !== null && isArchiveDayRoute
              ? `Challenge #${requestedChallengeNum} · ${formatReadableUtcDate(effectiveDate)}`
              : formatReadableUtcDate(effectiveDate)}
          </span>

          {isArchiveDayRoute ? (
            <span className="inline-flex items-center gap-2 text-ink-muted">
              <span>Archive challenge</span>
              <span>·</span>
              <Link to="/" className="editorial-link text-oxblood">
                View today →
              </Link>
            </span>
          ) : isUpcomingDayRoute && requestedDate ? (
            <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-0.5 text-ink-muted">
              <span>
                {upcomingChallengeNum !== null
                  ? `Challenge #${upcomingChallengeNum} (${formatReadableUtcDate(requestedDate)}) drops at 00:00 UTC`
                  : `${formatReadableUtcDate(requestedDate)} drops at 00:00 UTC`}
              </span>
              {overview && (
                <>
                  <span>·</span>
                  <CountdownWhisper
                    nextDropSec={overview.nextDropSec}
                    onReadyRefresh={() => void loadOverview(todayUtcDate())}
                    className="text-ink-muted"
                  />
                </>
              )}
            </span>
          ) : overview ? (
            <CountdownWhisper
              nextDropSec={overview.nextDropSec}
              onReadyRefresh={() => void loadOverview(todayUtcDate())}
              className="text-ink-muted"
            />
          ) : null}
        </div>
      </section>

      {/* Parallel Track Switcher — active oxblood underline floats directly on paper with no trailing grey track */}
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
              "inline-flex items-baseline gap-1.5 pb-2 text-[13px] sm:text-[13.5px] border-b-2 transition-colors whitespace-nowrap",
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
              "inline-flex items-baseline gap-1.5 pb-2 text-[13px] sm:text-[13.5px] border-b-2 transition-colors whitespace-nowrap",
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
          <div className="py-5">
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
                  "group mt-3 flex items-center justify-between gap-4 border-y px-3 sm:px-3.5 py-2.5 transition-colors",
                  breachedCount > 0
                    ? "border-crimson/35 bg-crimson/[0.06] hover:bg-crimson/[0.1]"
                    : pendingCount > 0
                      ? "border-ochre/35 bg-ochre/[0.05] hover:bg-ochre/[0.09]"
                      : "border-ink/10 hover:bg-linen/40"
                )}
              >
                <span className="flex flex-wrap items-baseline gap-x-1.5 min-w-0">
                  <span className="font-editorial italic text-[14.5px] text-ink group-hover:text-oxblood transition-colors">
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
            const auxItems = activeAuxiliary.map((m) => byId.get(m.id)).filter(
              (c): c is CurveOverviewItem => Boolean(c)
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
              const logWidthPct = Math.min(
                100,
                Math.max(7, Math.round((p.log2Work / SHARED_LOG2_SCALE_MAX) * 100))
              );
              const workUnit = curve.expectedRhoOps.split(" ").slice(1).join(" ") || "ops";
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
                          <span className="text-[14px] leading-[1.25] font-semibold tracking-[-0.015em] text-ink group-hover:text-oxblood transition-colors">
                            {p.curveName}
                          </span>
                          <span
                            style={{ color: p.accent }}
                            className="text-[11px] leading-[1.25] font-medium whitespace-nowrap"
                          >
                            {p.bandLabel}
                          </span>
                          {p.specAlias && (
                            <span className="hidden md:inline text-[11.5px] leading-[1.25] text-ink-muted">
                              · {p.specAlias}
                            </span>
                          )}
                        </div>
                        <span
                          className="sm:hidden text-xs font-semibold tabular shrink-0"
                          style={{ color: p.accent }}
                        >
                          <Pow2 exp={p.log2Work} approx={p.rhoApprox} suffix={workUnit} />
                        </span>
                      </div>
                      <p className="hidden sm:block mt-0.5 pl-[21px] text-[12px] leading-[1.25] text-ink-body truncate">
                        {p.useCase}
                      </p>
                      <p className="sm:hidden mt-0.5 pl-[21px] text-[12px] text-ink-body leading-snug">
                        {p.mobileSummary}
                      </p>
                    </div>

                    <div className="hidden sm:flex items-center gap-2.5">
                      <div className="relative flex-1 h-[4px] rounded-[1px] bg-ink/12 overflow-hidden">
                        <div
                          className="h-full rounded-[1px]"
                          style={{ width: `${logWidthPct}%`, backgroundColor: p.accent }}
                        />
                      </div>
                      <span className="text-[11px] font-medium text-ink-secondary tabular w-[52px] text-right shrink-0 whitespace-nowrap">
                        <Pow2 exp={p.log2Work} approx={p.rhoApprox} />
                      </span>
                    </div>

                    <div className="mt-1 pt-0.5 pl-[21px] sm:mt-0 sm:pt-0 sm:pl-0 flex items-center justify-between sm:justify-end gap-2.5 shrink-0 sm:text-right">
                      <div className="min-w-0">
                        {isBreachedProd && best ? (
                          <>
                            <div
                              title={`Exact elapsed: ${formatDurationMs(best.solveMs)}`}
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
                              title={`Exact elapsed: ${formatDurationMs(best.solveMs)}`}
                              className="text-[13px] leading-[1.25] font-semibold text-ink tabular whitespace-nowrap"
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
                className="border-b border-ink/10"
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
                    <span className="font-editorial italic text-[14.5px] text-ink group-hover:text-oxblood transition-colors shrink-0">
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
                    <p className="px-3 sm:px-3.5 text-[11.5px] leading-relaxed text-ink-muted">
                      Additional live daily challenges outside the main incremental ladders.
                      {auxCanarySentence}
                    </p>
                    <ul className="space-y-[2px]">
                      {auxLegacy.map((curve) => renderAuxRow(curve))}
                    </ul>
                    {auxCanaries.length > 0 && (
                      <>
                        <div className="flex items-center gap-2.5 px-3 sm:px-3.5 pt-1">
                          <span className="font-editorial italic text-[11px] text-prod-line/85 whitespace-nowrap">
                            Production canaries
                          </span>
                          <span
                            aria-hidden="true"
                            className="h-px flex-1 border-b border-dashed border-prod-line/35"
                          />
                        </div>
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

      {/* Latest frontier achievement dispatch — open-paper mineral wash with quiet pigment margin bar */}
      {latestBiggestAchievement && (
        <aside
          aria-label="Latest biggest verified achievement"
          data-testid="latest-achievement-banner"
          className="mt-7"
        >
          <div
            style={
              {
                backgroundColor: latestBiggestAchievement.pres.rowWash,
                borderLeftColor: latestBiggestAchievement.pres.accent,
              } as CSSProperties
            }
            className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-l-[2.5px] px-4 py-4 sm:px-5"
          >
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                <CurveGlyph
                  curveId={latestBiggestAchievement.curve.id}
                  color={latestBiggestAchievement.pres.accent}
                  size={15}
                />
                <span className="font-editorial italic text-[13.5px] font-medium text-oxblood">
                  {latestBiggestAchievement.curve.belowProductionLine
                    ? "Canary breach"
                    : latestBiggestAchievement.isFirstOnly
                      ? "Latest frontier break"
                      : "Hardest verified break"}
                </span>
                <span className="text-ink-muted">
                  · {formatReadableUtcDate(latestBiggestAchievement.record.utcDate)}
                </span>
                {latestBiggestAchievement.curve.track !== activeTrack && (
                  <span className="text-ink-muted">
                    · {latestBiggestAchievement.curve.track === "pairing" ? "Pairing-friendly" : "Prime-field"}
                  </span>
                )}
              </div>

              <h2 className="font-editorial text-[20px] sm:text-[23px] font-medium tracking-[-0.015em] leading-[1.2] text-ink">
                <Link
                  to={`/solver/${encodeURIComponent(latestBiggestAchievement.record.handle)}`}
                  className="font-semibold hover:text-oxblood hover:underline underline-offset-4 decoration-ink/30 transition-colors"
                >
                  {latestBiggestAchievement.record.handle}
                </Link>{" "}
                broke{" "}
                <Link
                  to={`/curve/${latestBiggestAchievement.curve.id}`}
                  style={{ color: latestBiggestAchievement.pres.accent }}
                  className="hover:underline underline-offset-4"
                >
                  {latestBiggestAchievement.pres.curveName}
                </Link>{" "}
                in{" "}
                <span
                  title={`Exact elapsed: ${formatDurationMs(latestBiggestAchievement.record.solveMs)}`}
                  className="tabular"
                >
                  {formatCompactDurationMs(latestBiggestAchievement.record.solveMs)}
                </span>
              </h2>

              <p className="text-xs leading-relaxed text-ink-body">
                <Pow2
                  exp={latestBiggestAchievement.pres.log2Work}
                  approx={latestBiggestAchievement.pres.rhoApprox}
                  suffix={latestBiggestAchievement.workSuffix}
                  className="font-medium text-ink"
                />
                {" · "}
                <span>{latestBiggestAchievement.pres.useCase}</span>
              </p>
            </div>

            <Link
              to={`/proof/${latestBiggestAchievement.record.id}`}
              className="group inline-flex items-center gap-1.5 text-xs font-medium text-oxblood hover:underline underline-offset-4 whitespace-nowrap shrink-0 self-start sm:self-center"
            >
              <span>Inspect proof #{latestBiggestAchievement.record.id}</span>
              <ArrowRight className="h-3.5 w-3.5 transition-transform duration-150 group-hover:translate-x-0.5" />
            </Link>
          </div>
        </aside>
      )}

      <section className="mt-7">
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
                <div className="py-6 text-xs text-ink-faint">Loading verified ledger…</div>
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
