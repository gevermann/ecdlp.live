import { useCallback, useEffect, useRef, useState } from "react";
import { Link, Navigate, useParams, useSearchParams } from "react-router";
import { ArrowLeft, Calendar, ChevronLeft, ChevronRight, Clock, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ChallengeBench } from "@/components/ChallengeBench";
import { CurveGlyph } from "@/components/CurveGlyph";
import { isStagingEnvironment } from "@/components/StagingBanner";
import { Pow2 } from "@/components/MathText";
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
import { CURVE_PRESENTATION, SHARED_LOG2_SCALE_MAX } from "@/lib/humanCopy";
import {
  getCurveMeta,
  getCurveMinDate,
  isCurveActiveOnDate,
  isCurveId,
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

  if (history.length < 2) {
    return null;
  }

  const maxSolveMs = Math.max(...history.map((h) => h.fastestSolveMs), 1);
  const w = 680;
  const h = 156;
  const padL = 82;
  const padR = 16;
  const padT = 16;
  const padB = 26;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;

  const barStep = plotW / Math.max(history.length, 1);
  const barW = Math.min(32, Math.max(8, barStep * 0.5));
  const activePoint = hoveredIdx !== null ? history[hoveredIdx] : history[history.length - 1];
  const maxDateLabels = 6;
  const dateLabelStep =
    history.length <= maxDateLabels
      ? 1
      : Math.ceil((history.length - 1) / (maxDateLabels - 1));
  const showDateLabel = (i: number) =>
    i === 0 ||
    i === history.length - 1 ||
    (i % dateLabelStep === 0 && history.length - 1 - i >= Math.ceil(dateLabelStep * 0.6));

  return (
    <div className="space-y-2.5 pt-2">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-xs font-medium text-ink-subtle">
          Daily fastest breaks ({history.length} days)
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
                  strokeOpacity="0.09"
                  strokeWidth={1}
                />
                <text
                  x={padL - 8}
                  y={y + 3.5}
                  textAnchor="end"
                  fill="var(--ink-faint)"
                  fontSize="10"
                  fontFamily="Archivo, sans-serif"
                >
                  {formatCompactDurationMs(Math.round(maxSolveMs * frac))}
                </text>
              </g>
            );
          })}

          {history.map((pt, i) => {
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
                    fontSize="10"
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

  const todayDate = todayUtcDate();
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

  const loadDetail = useCallback(
    async (signal?: AbortSignal) => {
      if (!validCurveId) return;
      setLoading(true);
      setError(null);
      try {
        const res = await fetchCurveDetail(curveId, utcDate, signal);
        if (signal?.aborted) return;
        setDetail(res);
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

  if (!validCurveId) {
    return <Navigate to="/" replace />;
  }

  const isHistorical = utcDate !== todayDate;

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
            Passed initial server verification with elapsed time locked. Held for independent
            offline verification before publishing to the ledger.
          </p>
        </div>
      )}

      {detail.curve.totalCurveSolves === 0 ? (
        <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs">
          <h2 className="font-editorial text-[20px] font-medium tracking-[-0.015em] text-ink">
            Verified proofs
          </h2>
          <span className="font-editorial italic text-ink-muted">No published solution yet.</span>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-baseline justify-between gap-3 pb-1">
            <div className="flex items-baseline gap-5">
              <h2 className="font-editorial text-[20px] font-medium tracking-[-0.015em] text-ink">
                Verified proofs
              </h2>
              <div
                role="tablist"
                aria-label="Leaderboard scope"
                className="flex items-center gap-5 border-b border-ink/12 text-xs"
              >
                <button
                  role="tab"
                  type="button"
                  aria-selected={tab === "daily"}
                  onClick={() => setTab("daily")}
                  className={cn(
                    "py-1.5 -mb-px border-b-2 cursor-pointer transition-colors whitespace-nowrap",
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
                  onClick={() => setTab("alltime")}
                  className={cn(
                    "py-1.5 -mb-px border-b-2 cursor-pointer transition-colors whitespace-nowrap",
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
              No verified solution recorded for {pres.curveName} on{" "}
              {formatReadableUtcDate(utcDate)} UTC.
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

  return (
    <main className="mx-auto w-full max-w-[920px] flex-1 px-5 pt-5 sm:px-8 space-y-5">
      {/* Quiet Wayfinding & Accessible UTC Date Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
        <Link
          to={isPairingCurve ? "/pairings" : "/"}
          className="inline-flex items-center gap-1.5 py-1.5 text-ink-secondary hover:text-oxblood transition-colors"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>{isPairingCurve ? "Back to pairing-friendly ladder" : "Back to leaderboard"}</span>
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
          <div className="h-20 rounded-[3px] bg-linen/40 animate-pulse" />
          <div className="h-36 rounded-[3px] bg-linen/35 animate-pulse" />
        </div>
      ) : detail ? (
        <>
          {/* Row 3: Crisp Editorial Masthead */}
          <section className="space-y-1.5 pt-1">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
              <CurveGlyph
                curveId={detail.curve.id}
                color={pres.accent}
                size={24}
              />
              <h1 className="font-editorial text-[30px] sm:text-[38px] font-medium tracking-[-0.02em] text-ink leading-[1.06]">
                {pres.curveName}
              </h1>
              <span
                style={{ color: pres.accent }}
                className="text-xs font-medium translate-y-[2px]"
              >
                {pres.bandLabel}
              </span>
              {staticMeta.auxiliary && (
                <span className="text-[11px] text-ink-muted border border-ink/15 rounded-[2px] px-1.5 py-0.5 translate-y-[1px]">
                  Auxiliary
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-baseline gap-x-1.5 gap-y-1 text-xs text-ink-muted">
              <span>
                {curveId === "fourq"
                  ? "246-bit order (GF(p²))"
                  : detail.curve.fieldBits &&
                      detail.curve.fieldBits !== detail.curve.bits
                    ? `${detail.curve.bits}-bit order`
                    : `${detail.curve.bits}-bit`}
              </span>
              {isPairingCurve && detail.curve.embeddingDegree !== undefined && (
                <>
                  <span className="text-ink/35">·</span>
                  <span>k={detail.curve.embeddingDegree}</span>
                </>
              )}
              <span className="text-ink/35">·</span>
              <span>{detail.curve.sigScheme}</span>
              {pres.specAlias && (
                <>
                  <span className="text-ink/35">·</span>
                  <span>{pres.specAlias}</span>
                </>
              )}
              <span className="text-ink/35">·</span>
              <span className="font-medium text-ink tabular">
                <Pow2
                  exp={pres.log2Work}
                  approx={pres.rhoApprox}
                  suffix={detail.curve.expectedRhoOps.split(" ").slice(1).join(" ") || "ops"}
                />
              </span>
            </div>
            {pres.pairingComparison && (() => {
              const isG1Limited = detail.curve.limitingFront === "G1";
              const limitingBits = Math.min(
                pres.pairingComparison.groupBits,
                pres.pairingComparison.targetBits
              );
              const groupText = `${pres.rhoApprox && isG1Limited ? "~" : ""}${pres.pairingComparison.groupBits}-bit curve subgroup`;
              const targetText = `~${pres.pairingComparison.targetBits}-bit ${pres.pairingComparison.targetLabel}`;
              return (
                <div className="pt-1.5 space-y-1">
                  <div
                    className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs"
                    aria-label={`Security comparison: ${isG1Limited ? `${groupText} vs ${targetText}` : `${targetText} vs ${groupText}`} (shared /${SHARED_LOG2_SCALE_MAX} scale)`}
                  >
                    <div
                      className="h-[6px] w-36 rounded-full bg-ink/12 overflow-hidden shrink-0"
                      aria-hidden="true"
                    >
                      <div
                        className="h-full rounded-full"
                        style={{
                          width: `${Math.max(
                            7,
                            Math.round((limitingBits / SHARED_LOG2_SCALE_MAX) * 100)
                          )}%`,
                          backgroundColor: pres.accent,
                        }}
                      />
                    </div>
                    <span className="text-ink-muted tabular">
                      {isG1Limited ? (
                        <>
                          <span className="font-medium text-ink">{groupText}</span>
                          <span className="mx-1.5 text-ink/35">·</span>
                          <span>{targetText}</span>
                        </>
                      ) : (
                        <>
                          <span className="font-medium text-ink">{targetText}</span>
                          <span className="mx-1.5 text-ink/35">·</span>
                          <span>{groupText}</span>
                        </>
                      )}
                    </span>
                  </div>
                  {detail.curve.limitingFront === "GT" && (
                    <p className="text-[11.5px] text-ink-muted">
                      One-time field precomputation for fixed{" "}
                      <code className="font-mono text-[11px] text-ink">p</code>; daily keys require
                      only online individual-log descent.
                    </p>
                  )}
                </div>
              );
            })()}
          </section>

          {/* Row 4: Tinted Q Band -> Browser Cracker (36b/52b) -> Verified Proofs -> Shelved Tools */}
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
        </>
      ) : null}
    </main>
  );
}
