import { useCallback, useEffect, useRef, useState } from "react";
import { Link, Navigate, useParams, useSearchParams } from "react-router";
import { ArrowLeft, Calendar, ChevronLeft, ChevronRight, Clock, RefreshCw } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { ChallengeBench } from "@/components/ChallengeBench";
import { CurveGlyph } from "@/components/CurveGlyph";
import { isStagingEnvironment } from "@/components/StagingBanner";
import { Pow2, renderMathInline } from "@/components/MathText";
import { ProofLedgerTable } from "@/components/ProofLedgerTable";
import {
  fetchCurveDetail,
  type BreachedCanaryAlert,
  type BreachedSpecialKeyAlert,
  type CurveDetailResponse,
  type CurveHistoryPoint,
} from "@/lib/api";
import {
  cn,
  formatCompactDurationMs,
  formatDurationMs,
  formatReadableUtcDate,
  formatSolveCount,
} from "@/lib/format";
import { CURVE_DOSSIER } from "@/lib/curveDossier";
import { CURVE_PRESENTATION } from "@/lib/humanCopy";
import { useDropCountdown } from "@/lib/useDropCountdown";
import {
  DRAND_QUICKNET,
  getCurveMeta,
  getCurveMinDate,
  isCurveActiveOnDate,
  isCurveId,
  OFFLINE_VALIDATION_MIN_SECURITY_BITS,
  requiresOfflineValidation,
  todayUtcDate,
  type CurveId,
} from "@worker/curves";

interface CurveDetailPageProps {
  onBreachedCanaries?: (breaches: BreachedCanaryAlert[]) => void;
  onBreachedSpecialKeys?: (breaches: BreachedSpecialKeyAlert[]) => void;
}

function HistoricalTrendChart({
  history,
  curveName,
  accent,
}: {
  history: CurveHistoryPoint[];
  curveName: string;
  accent: string;
}) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  // Exclude pre-launch backfilled November archive days (solved weeks after their 00:00 UTC anchor)
  // so multi-week backfill timestamps do not crush real post-launch solve times flat on the axis.
  const chartHistory = history.filter((pt) => pt.utcDate >= DRAND_QUICKNET.announcementDate);

  if (chartHistory.length < 2) {
    return null;
  }

  const maxSolveMs = Math.max(...chartHistory.map((h) => h.fastestSolveMs), 1);
  const w = 680;
  const h = 156;
  const padL = 82;
  const padR = 16;
  const padT = 16;
  const padB = 26;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;

  const barStep = plotW / Math.max(chartHistory.length, 1);
  const barW = Math.min(32, Math.max(8, barStep * 0.5));
  const activePoint =
    hoveredIdx !== null ? chartHistory[hoveredIdx] : chartHistory[chartHistory.length - 1];
  const maxDateLabels = 6;
  const dateLabelStep =
    chartHistory.length <= maxDateLabels
      ? 1
      : Math.ceil((chartHistory.length - 1) / (maxDateLabels - 1));
  const showDateLabel = (i: number) =>
    i === 0 ||
    i === chartHistory.length - 1 ||
    (i % dateLabelStep === 0 && chartHistory.length - 1 - i >= Math.ceil(dateLabelStep * 0.6));

  return (
    <div className="space-y-2.5 pt-2">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-xs font-medium text-ink-subtle">
          Daily fastest breaks since launch ({chartHistory.length} days)
        </h3>
        {activePoint && (
          <div className="text-xs text-ink-subtle tabular">
            <span className="text-ink">{formatReadableUtcDate(activePoint.utcDate)}</span> ·{" "}
            <span className="text-oxblood font-medium">
              {formatDurationMs(activePoint.fastestSolveMs)}
            </span>{" "}
            ({formatSolveCount(activePoint.solveCount)}
            {activePoint.firstBloodHandle ? `, 1st ${activePoint.firstBloodHandle}` : ""})
          </div>
        )}
      </div>

      <div className="overflow-x-auto pt-1">
        <svg
          viewBox={`0 0 ${w} ${h}`}
          className="w-full h-[140px] min-w-[340px]"
          role="img"
          aria-label={`Historical fastest break times for ${curveName}`}
        >
          {[0, 0.5, 1].map((frac) => {
            const y = padT + (1 - frac) * plotH;
            return (
              <g key={frac}>
                <line
                  x1={padL}
                  y1={y}
                  x2={w - padR}
                  y2={y}
                  stroke="var(--ink-primary)"
                  strokeOpacity="0.12"
                  strokeWidth={1}
                />
                <text
                  x={padL - 8}
                  y={y + 3.5}
                  textAnchor="end"
                  fill="var(--ink-faint)"
                  fontSize="11"
                  fontFamily="Archivo, sans-serif"
                >
                  {frac === 0 ? "0s" : formatCompactDurationMs(Math.round(maxSolveMs * frac))}
                </text>
              </g>
            );
          })}

          {chartHistory.map((pt, i) => {
            const cx = padL + barStep * i + barStep / 2;
            const norm = pt.fastestSolveMs / maxSolveMs;
            const bh = Math.max(4, norm * plotH);
            const y = padT + plotH - bh;
            const isHovered = hoveredIdx === i;
            const labelVisible = isHovered || showDateLabel(i);

            return (
              <g
                key={pt.utcDate}
                tabIndex={0}
                role="button"
                aria-label={`${formatReadableUtcDate(pt.utcDate)}: fastest ${formatDurationMs(pt.fastestSolveMs)}, ${formatSolveCount(pt.solveCount)}`}
                onMouseEnter={() => setHoveredIdx(i)}
                onMouseLeave={() => setHoveredIdx(null)}
                onClick={() => setHoveredIdx(i)}
                onFocus={() => setHoveredIdx(i)}
                onBlur={() => setHoveredIdx(null)}
                className="cursor-pointer focus:outline-none"
              >
                <rect
                  x={cx - barW / 2}
                  y={y}
                  width={barW}
                  height={bh}
                  rx={1.5}
                  fill={accent}
                  fillOpacity={isHovered ? 0.96 : 0.72}
                />
                {labelVisible && (
                  <text
                    x={cx}
                    y={h - 8}
                    textAnchor="middle"
                    fill={isHovered ? "var(--ink-primary)" : "var(--ink-faint)"}
                    fontSize="11"
                    fontFamily="Archivo, sans-serif"
                  >
                    {pt.utcDate.slice(5)}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}

export function CurveDetailPage({
  onBreachedCanaries,
  onBreachedSpecialKeys,
}: CurveDetailPageProps) {
  const { curveId: rawCurveId } = useParams<{ curveId: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const dateInputRef = useRef<HTMLInputElement | null>(null);

  const [todayDate, setTodayDate] = useState<string>(() => todayUtcDate());
  const includeScheduled = isStagingEnvironment();
  const validCurveId =
    rawCurveId &&
    isCurveId(rawCurveId.toLowerCase()) &&
    isCurveActiveOnDate(rawCurveId.toLowerCase() as CurveId, todayDate, includeScheduled)
      ? (rawCurveId.toLowerCase() as CurveId)
      : null;

  const curveId: CurveId = validCurveId ?? "ecdlp-36";
  const minCurveDate = getCurveMinDate(curveId, includeScheduled);

  const rawDate = searchParams.get("date")?.trim();
  const utcDate =
    rawDate &&
    /^\d{4}-\d{2}-\d{2}$/.test(rawDate) &&
    rawDate >= minCurveDate &&
    rawDate <= todayDate
      ? rawDate
      : todayDate;

  const onDateChange = useCallback(
    (nextDate: string) => {
      if (nextDate === todayDate) {
        setSearchParams({}, { replace: true });
      } else {
        setSearchParams({ date: nextDate }, { replace: true });
      }
    },
    [setSearchParams, todayDate]
  );

  const [detail, setDetail] = useState<CurveDetailResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<"daily" | "alltime">("daily");
  const userChoseTabRef = useRef<boolean>(false);

  // Reset user tab override when switching curve or challenge date so smart default applies cleanly
  useEffect(() => {
    userChoseTabRef.current = false;
  }, [curveId, utcDate]);

  const loadDetail = useCallback(
    async (signal?: AbortSignal) => {
      if (!validCurveId) return;
      setLoading(true);
      setError(null);
      try {
        const res = await fetchCurveDetail(curveId, utcDate, signal);
        if (signal?.aborted) return;
        setDetail(res);
        if (!userChoseTabRef.current) {
          setTab(
            res.dailyEntries.length === 0 && res.allTimeEntries.length > 0
              ? "alltime"
              : "daily"
          );
        }
        onBreachedCanaries?.(res.breachedCanaries ?? []);
        onBreachedSpecialKeys?.(res.breachedSpecialKeys ?? []);
      } catch (err) {
        if (signal?.aborted) return;
        setError(err instanceof Error ? err.message : "Failed to load curve details");
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [curveId, validCurveId, utcDate, onBreachedCanaries, onBreachedSpecialKeys]
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadDetail(controller.signal);
    return () => controller.abort();
  }, [loadDetail]);

  const isHistorical = utcDate !== todayDate;

  const handleCurveDropRollover = useCallback(
    async (targetUtcDate: string, ctx: { preview: boolean }): Promise<boolean> => {
      if (!validCurveId) return false;
      if (ctx.preview) {
        const res = await fetchCurveDetail(curveId, utcDate);
        setDetail(res);
        onBreachedCanaries?.(res.breachedCanaries ?? []);
        onBreachedSpecialKeys?.(res.breachedSpecialKeys ?? []);
        return true;
      }
      const res = await fetchCurveDetail(curveId, targetUtcDate, undefined, {
        explicitDate: true,
      });
      if (res.beacon.utcDate !== targetUtcDate) return false;
      setTodayDate(targetUtcDate);
      setDetail(res);
      if (!userChoseTabRef.current) {
        setTab(
          res.dailyEntries.length === 0 && res.allTimeEntries.length > 0
            ? "alltime"
            : "daily"
        );
      }
      onBreachedCanaries?.(res.breachedCanaries ?? []);
      onBreachedSpecialKeys?.(res.breachedSpecialKeys ?? []);
      return true;
    },
    [curveId, validCurveId, utcDate, onBreachedCanaries, onBreachedSpecialKeys]
  );

  useDropCountdown({
    nextDropSec: detail?.nextDropSec ?? null,
    disabled: !validCurveId || isHistorical,
    onRollover: handleCurveDropRollover,
  });

  if (!validCurveId) {
    return <Navigate to="/" replace />;
  }

  function shiftUtcDate(daysDelta: number) {
    const [y, m, d] = utcDate.split("-").map(Number);
    if (!y || !m || !d) return;
    const next = new Date(Date.UTC(y, m - 1, d + daysDelta))
      .toISOString()
      .slice(0, 10);
    if (next < minCurveDate || next > todayDate) return;
    onDateChange(next);
  }

  function openDatePicker() {
    const el = dateInputRef.current;
    if (!el) return;
    if (typeof el.showPicker === "function") {
      try {
        el.showPicker();
        return;
      } catch {
        // Fallback below if browser restricts showPicker
      }
    }
    el.focus();
    el.click();
  }

  const activeEntries =
    tab === "daily" ? (detail?.dailyEntries ?? []) : (detail?.allTimeEntries ?? []);
  const pres = CURVE_PRESENTATION[curveId];
  const dossier = CURVE_DOSSIER[curveId];
  const staticMeta = getCurveMeta(curveId);
  const isPairingCurve = staticMeta.track === "pairing";
  const isStaleDetail = detail !== null && (detail.curve.id !== curveId || detail.beacon.utcDate !== utcDate);

  const proofsBlock = detail ? (
    <section
      aria-label="Verified proofs"
      className={cn("space-y-3.5 transition-opacity", isStaleDetail && "opacity-60")}
    >
      {(detail.curve.pendingValidationCount ?? 0) > 0 && (
        <div
          data-testid="pending-validation-callout"
          className="border-l-2 border-ochre/70 bg-ochre/[0.06] pl-3.5 pr-3 py-2.5 text-xs space-y-1"
        >
          <div className="font-medium text-ochre inline-flex items-center gap-1.5">
            <Clock className="h-3.5 w-3.5 shrink-0" />
            <span>
              {detail.curve.pendingValidationCount === 1
                ? "1 submission pending offline validation"
                : `${detail.curve.pendingValidationCount} submissions pending offline validation`}
            </span>
          </div>
          <p className="text-ink-body leading-relaxed">
            Verified on receipt with elapsed time locked; awaiting offline audit before publication.
          </p>
        </div>
      )}

      {detail.curve.totalCurveSolves === 0 ? (
        <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs">
          <h2 className="font-editorial text-[22px] font-medium tracking-[-0.015em] text-ink">
            Verified proofs
          </h2>
          <span className="font-editorial italic text-ink-muted">No published solution yet.</span>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-baseline justify-between gap-3 pb-1">
            <div className="flex flex-wrap items-baseline gap-x-5 gap-y-2 min-w-0">
              <h2 className="font-editorial text-[22px] font-medium tracking-[-0.015em] text-ink">
                Verified proofs
              </h2>
              <div
                role="tablist"
                aria-label="Leaderboard scope"
                className="flex flex-nowrap items-center gap-5 overflow-x-auto max-w-full border-b border-ink/12 text-xs [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
              >
                <button
                  role="tab"
                  type="button"
                  aria-selected={tab === "daily"}
                  onClick={() => {
                    userChoseTabRef.current = true;
                    setTab("daily");
                  }}
                  className={cn(
                    "py-1.5 -mb-px border-b-2 cursor-pointer transition-colors whitespace-nowrap shrink-0",
                    tab === "daily"
                      ? "border-oxblood text-ink font-semibold"
                      : "border-transparent text-ink-secondary hover:text-ink"
                  )}
                >
                  Daily ({Math.max(detail.curve.dailySolveCount ?? 0, detail.dailyEntries.length).toLocaleString("en-US")})
                </button>
                <button
                  role="tab"
                  type="button"
                  aria-selected={tab === "alltime"}
                  onClick={() => {
                    userChoseTabRef.current = true;
                    setTab("alltime");
                  }}
                  className={cn(
                    "py-1.5 -mb-px border-b-2 cursor-pointer transition-colors whitespace-nowrap shrink-0",
                    tab === "alltime"
                      ? "border-oxblood text-ink font-semibold"
                      : "border-transparent text-ink-secondary hover:text-ink"
                  )}
                >
                  All-time ({Math.max(detail.curve.totalCurveSolves ?? 0, detail.allTimeEntries.length).toLocaleString("en-US")})
                </button>
              </div>
            </div>
          </div>

          {activeEntries.length === 0 ? (
            <p className="py-2 text-sm text-ink-muted">
              No verified proofs on {formatReadableUtcDate(utcDate)} UTC.
            </p>
          ) : (
            <ProofLedgerTable
              entries={activeEntries}
              totalCount={
                tab === "daily"
                  ? Math.max(detail.curve.dailySolveCount ?? 0, detail.dailyEntries.length)
                  : Math.max(detail.curve.totalCurveSolves ?? 0, detail.allTimeEntries.length)
              }
              showDateSubtitle={tab === "alltime"}
              curveAccent={pres.accent}
              initialCount={8}
            />
          )}

          <HistoricalTrendChart
            history={detail.history}
            curveName={detail.curve.displayName}
            accent={pres.accent}
          />
        </>
      )}
    </section>
  ) : null;

  const bestAllTime = detail?.allTimeEntries[0] ?? detail?.curve.allTimeRecord ?? null;
  const bestDaily = detail?.dailyEntries[0] ?? null;
  const dailyCount = detail
    ? Math.max(detail.curve.dailySolveCount ?? 0, detail.dailyEntries.length)
    : 0;
  const isScheduledPreview = Boolean(staticMeta.startDate && staticMeta.startDate > todayDate);
  const isQuarantined = requiresOfflineValidation(curveId);
  const shortActiveDate = formatReadableUtcDate(utcDate).replace(/,\s*\d{4}$/, "");

  return (
    <main className="mx-auto w-full max-w-[920px] flex-1 px-5 pt-7 sm:px-8 space-y-8">
      <div className="space-y-4">
        {/* Quiet Wayfinding & Accessible UTC Date Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
          <Link
            to={isPairingCurve ? "/pairings" : "/"}
            className="inline-flex items-center gap-1.5 py-1.5 text-ink-secondary hover:text-oxblood transition-colors"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>{isPairingCurve ? "Back to pairing ladder" : "Back to leaderboard"}</span>
          </Link>

          <div className="flex flex-wrap items-center gap-1 text-ink-secondary">
            <button
              type="button"
              onClick={() => shiftUtcDate(-1)}
              disabled={utcDate <= minCurveDate}
              aria-label="Previous UTC day"
              className="inline-flex h-9 w-9 sm:h-7 sm:w-7 items-center justify-center rounded-[2px] text-ink-secondary hover:bg-linen/70 hover:text-ink disabled:opacity-35 cursor-pointer transition-colors"
            >
              <ChevronLeft className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
            </button>

            <div className="relative inline-flex items-center">
              <button
                type="button"
                onClick={openDatePicker}
                title="Jump to any UTC challenge date"
                className="inline-flex min-h-[36px] sm:min-h-[28px] items-center gap-1.5 px-2 py-1 rounded-[2px] text-ink font-medium hover:bg-linen/70 hover:text-oxblood transition-colors cursor-pointer whitespace-nowrap"
              >
                <Calendar className="h-3.5 w-3.5 text-ink-muted" />
                <span>{formatReadableUtcDate(utcDate)} UTC</span>
              </button>
              <input
                ref={dateInputRef}
                id="ecdlp-challenge-date"
                name="date"
                type="date"
                aria-label="Challenge UTC date"
                value={utcDate}
                min={minCurveDate}
                max={todayDate}
                onChange={(e) => {
                  if (e.target.value) onDateChange(e.target.value);
                }}
                className="sr-only"
                tabIndex={-1}
              />
            </div>

            <button
              type="button"
              onClick={() => shiftUtcDate(1)}
              disabled={utcDate >= todayDate}
              aria-label="Next UTC day"
              className="inline-flex h-9 w-9 sm:h-7 sm:w-7 items-center justify-center rounded-[2px] text-ink-secondary hover:bg-linen/70 hover:text-ink disabled:opacity-35 cursor-pointer transition-colors"
            >
              <ChevronRight className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
            </button>

            {isHistorical && (
              <button
                type="button"
                onClick={() => onDateChange(todayDate)}
                className="ml-2 py-1.5 editorial-link text-oxblood cursor-pointer whitespace-nowrap"
              >
                Back to today
              </button>
            )}
          </div>
        </div>

        {error && (
          <div className="border-y border-crimson/30 py-3.5 flex items-center justify-between gap-3 text-sm text-crimson">
            <span>{error}</span>
            <Button variant="outline" size="sm" onClick={() => void loadDetail()}>
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Retry</span>
            </Button>
          </div>
        )}

        {loading && !detail ? (
          <div className="space-y-4">
            <div className="h-20 rounded-[2px] bg-linen/40 animate-pulse" />
            <div className="h-36 rounded-[2px] bg-linen/35 animate-pulse" />
          </div>
        ) : detail ? (
          /* Editorial Masthead & 4-Column Vital Spec Strip */
          <section className="space-y-4">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
              <CurveGlyph
                curveId={detail.curve.id}
                color={pres.accent}
                size={24}
              />
              <h1 className="font-editorial text-[28px] sm:text-[34px] font-medium tracking-[-0.02em] text-ink leading-[1.08]">
                {pres.curveName}
              </h1>
              <span
                style={{ color: pres.accent }}
                className="text-xs font-medium translate-y-[2px]"
              >
                {pres.bandLabel}
              </span>
              {staticMeta.auxiliary && (
                <span className="text-xs text-ink-muted translate-y-[2px]">
                  · Auxiliary
                </span>
              )}
            </div>

            <dl className="border-y border-ink/12 py-3 grid grid-cols-2 sm:grid-cols-4 gap-x-6 gap-y-3">
              <div className="min-w-0">
                <dt className="text-xs text-ink-muted">Group &amp; scheme</dt>
                <dd className="mt-1 text-sm font-medium text-ink leading-snug">
                  {curveId === "fourq"
                    ? renderMathInline("246-bit GF(p^2)")
                    : detail.curve.fieldBits && detail.curve.fieldBits !== detail.curve.bits
                      ? `${detail.curve.bits}-bit order`
                      : `${detail.curve.bits}-bit`}
                  {isPairingCurve && detail.curve.embeddingDegree !== undefined
                    ? ` · k = ${detail.curve.embeddingDegree}`
                    : ""}
                </dd>
                <dd className="mt-0.5 text-xs text-ink-muted truncate">
                  {detail.curve.sigScheme}
                  {pres.specAlias ? ` · ${pres.specAlias}` : ""}
                </dd>
              </div>

              <div className="min-w-0">
                <dt className="text-xs text-ink-muted">Expected work</dt>
                <dd
                  style={{ color: pres.accent }}
                  className="mt-1 text-sm font-semibold leading-snug tabular"
                >
                  <Pow2
                    exp={pres.log2Work}
                    suffix={pres.noPrecompLog2 > pres.log2Work ? "online" : "ops"}
                  />
                </dd>
                <dd className="mt-0.5 text-xs text-ink-muted tabular">
                  {pres.noPrecompLog2 > pres.log2Work ? (
                    <>
                      <Pow2 exp={pres.noPrecompLog2} /> cold-start
                    </>
                  ) : (
                    "No precomp speedup"
                  )}
                </dd>
              </div>

              <div className="min-w-0">
                <dt className="text-xs text-ink-muted">All-time fastest</dt>
                {bestAllTime ? (
                  <>
                    <dd
                      title={`Elapsed since 00:00 UTC: ${formatDurationMs(bestAllTime.solveMs)}`}
                      className="mt-1 text-sm font-semibold text-ink leading-snug tabular"
                    >
                      {formatCompactDurationMs(bestAllTime.solveMs)}
                    </dd>
                    <dd className="mt-0.5 text-xs text-ink-muted truncate tabular">
                      {bestAllTime.handle} ·{" "}
                      {formatReadableUtcDate(bestAllTime.utcDate).replace(/,\s*\d{4}$/, "")}
                    </dd>
                  </>
                ) : (detail.curve.pendingValidationCount ?? 0) > 0 ? (
                  <>
                    <dd className="mt-1 font-editorial italic text-sm text-ochre leading-snug">
                      Pending audit
                    </dd>
                    <dd className="mt-0.5 text-xs text-ink-muted">
                      {detail.curve.pendingValidationCount} quarantined
                    </dd>
                  </>
                ) : isScheduledPreview && staticMeta.startDate ? (
                  <>
                    <dd className="mt-1 font-editorial italic text-sm text-ochre leading-snug">
                      Starts {formatReadableUtcDate(staticMeta.startDate).replace(/,\s*\d{4}$/, "")}
                    </dd>
                    <dd className="mt-0.5 text-xs text-ink-muted">Staging preview</dd>
                  </>
                ) : (
                  <>
                    <dd className="mt-1 font-editorial italic text-sm text-ink-muted leading-snug">
                      Unbroken
                    </dd>
                    <dd className="mt-0.5 text-xs text-ink-muted">No verified proofs</dd>
                  </>
                )}
              </div>

              <div className="min-w-0">
                <dt className="text-xs text-ink-muted">
                  {isHistorical ? `${shortActiveDate} UTC` : "Status"}
                </dt>
                {dailyCount > 0 && bestDaily ? (
                  <>
                    <dd className="mt-1 text-sm font-semibold text-ink leading-snug tabular">
                      {formatSolveCount(dailyCount)}
                    </dd>
                    <dd className="mt-0.5 text-xs text-ink-muted truncate tabular">
                      Fastest {formatCompactDurationMs(bestDaily.solveMs)} ({bestDaily.handle})
                    </dd>
                  </>
                ) : detail.curve.belowProductionLine ? (
                  <>
                    <dd className="mt-1 text-sm font-medium text-prod-line leading-snug">
                      Production canary
                    </dd>
                    <dd className="mt-0.5 text-xs text-ink-muted">Offline audit required</dd>
                  </>
                ) : isQuarantined ? (
                  <>
                    <dd className="mt-1 text-sm font-medium text-ink leading-snug">
                      Offline audit
                    </dd>
                    <dd className="mt-0.5 text-xs text-ink-muted tabular">
                      ≥ <Pow2 exp={OFFLINE_VALIDATION_MIN_SECURITY_BITS} /> quarantine
                    </dd>
                  </>
                ) : (
                  <>
                    <dd className="mt-1 text-sm font-medium text-ink leading-snug">
                      {isScheduledPreview ? "Scheduled" : "Open"}
                    </dd>
                    <dd className="mt-0.5 text-xs text-ink-muted">
                      {isScheduledPreview
                        ? "Dry-run only"
                        : `0 solves on ${shortActiveDate}`}
                    </dd>
                  </>
                )}
              </div>
            </dl>
          </section>
        ) : null}
      </div>

      {detail && (
        <>
          {/* Unified Challenge Workbench (Q + Solver/CLI/Submit) -> Verified Proofs */}
          <ChallengeBench
            curve={detail.curve}
            round={detail.beacon.round}
            utcDate={detail.beacon.utcDate}
            todayDate={todayDate}
            beaconTimeSec={detail.beacon.beaconTimeSec}
            randomnessHex={detail.beacon.randomnessHex}
            dailyEntries={detail.dailyEntries}
            proofsSlot={proofsBlock}
            onSubmitted={() => {
              void loadDetail();
            }}
          />

          {/* Readable 14px Editorial Reference Notes */}
          <section
            aria-labelledby="curve-notes-heading"
            className="border-t border-ink/12 pt-6 space-y-4"
          >
            <h2
              id="curve-notes-heading"
              className="font-editorial text-[22px] font-medium tracking-[-0.015em] text-ink"
            >
              Curve notes
            </h2>

            <dl className="space-y-4 text-sm">
              <div className="sm:grid sm:grid-cols-[136px_minmax(0,1fr)] sm:gap-6">
                <dt className="text-xs font-medium text-ink-muted sm:pt-[3px]">Family</dt>
                <dd className="mt-1 sm:mt-0 text-ink leading-[1.65] max-w-[66ch]">
                  {renderMathInline(dossier.category)}
                </dd>
              </div>

              {dossier.whereUsed ? (
                <div className="sm:grid sm:grid-cols-[136px_minmax(0,1fr)] sm:gap-6">
                  <dt className="text-xs font-medium text-ink-muted sm:pt-[3px]">Where used</dt>
                  <dd className="mt-1 sm:mt-0 text-ink-body leading-[1.68] max-w-[66ch]">
                    {renderMathInline(dossier.whereUsed)}
                  </dd>
                </div>
              ) : dossier.origin ? (
                <div className="sm:grid sm:grid-cols-[136px_minmax(0,1fr)] sm:gap-6">
                  <dt className="text-xs font-medium text-ink-muted sm:pt-[3px]">Origin</dt>
                  <dd className="mt-1 sm:mt-0 text-ink-body leading-[1.68] max-w-[66ch]">
                    {renderMathInline(dossier.origin)}
                  </dd>
                </div>
              ) : null}

              <div className="sm:grid sm:grid-cols-[136px_minmax(0,1fr)] sm:gap-6">
                <dt className="text-xs font-medium text-ink-muted sm:pt-[3px]">Known attacks</dt>
                <dd className="mt-1 sm:mt-0 text-ink-body leading-[1.68] max-w-[66ch]">
                  {renderMathInline(dossier.weaknesses)}
                </dd>
              </div>
            </dl>
          </section>
        </>
      )}
    </main>
  );
}
