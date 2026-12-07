import { useCallback, useEffect, useRef, useState } from "react";
import { Link, Navigate, useParams, useSearchParams } from "react-router";
import { ArrowLeft, Calendar, ChevronLeft, ChevronRight, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ChallengeBench } from "@/components/ChallengeBench";
import { ProofLedgerTable } from "@/components/ProofLedgerTable";
import {
  fetchCurveDetail,
  type BreachedCanaryAlert,
  type CurveDetailResponse,
  type CurveHistoryPoint,
} from "@/lib/api";
import { cn, formatDurationMs, formatReadableUtcDate, formatSolveCount } from "@/lib/format";
import { CURVE_PRESENTATION } from "@/lib/humanCopy";
import {
  DRAND_QUICKNET,
  getCurveMeta,
  isCurveId,
  todayUtcDate,
  type CurveId,
} from "@worker/curves";

interface CurveDetailPageProps {
  onBreachedCanaries?: (breaches: BreachedCanaryAlert[]) => void;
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

  return (
    <div className="space-y-2.5 pt-2">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-xs font-medium text-[#5E504C]">
          Daily fastest breaks ({history.length} days)
        </h3>
        {activePoint && (
          <div className="text-xs text-[#5E504C] tabular">
            <span className="text-[#1B1414]">{activePoint.utcDate}</span> ·{" "}
            <span className="text-[#6D2222] font-medium">
              {formatDurationMs(activePoint.fastestSolveMs)}
            </span>{" "}
            ({formatSolveCount(activePoint.solveCount)}
            {activePoint.firstBloodHandle ? `, 1st ${activePoint.firstBloodHandle}` : ""})
          </div>
        )}
      </div>

      <div className="overflow-x-auto border-y border-[#1B1414]/10 bg-[#FAF7F1] py-2">
        <svg
          viewBox={`0 0 ${w} ${h}`}
          className="w-full h-[144px] min-w-[340px]"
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
                  stroke="#1B1414"
                  strokeOpacity="0.09"
                  strokeWidth={1}
                />
                <text
                  x={padL - 8}
                  y={y + 3.5}
                  textAnchor="end"
                  fill="#6D5D57"
                  fontSize="10"
                  fontFamily="Archivo, sans-serif"
                >
                  {formatDurationMs(Math.round(maxSolveMs * frac))}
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

            return (
              <g
                key={pt.utcDate}
                onMouseEnter={() => setHoveredIdx(i)}
                onMouseLeave={() => setHoveredIdx(null)}
                className="cursor-pointer"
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
                <text
                  x={cx}
                  y={h - 8}
                  textAnchor="middle"
                  fill={isHovered ? "#1B1414" : "#6D5D57"}
                  fontSize="10"
                  fontFamily="Archivo, sans-serif"
                >
                  {pt.utcDate.slice(5)}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}

export function CurveDetailPage({ onBreachedCanaries }: CurveDetailPageProps) {
  const { curveId: rawCurveId } = useParams<{ curveId: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const dateInputRef = useRef<HTMLInputElement | null>(null);

  const todayDate = todayUtcDate();
  const rawDate = searchParams.get("date")?.trim();
  const utcDate =
    rawDate &&
    /^\d{4}-\d{2}-\d{2}$/.test(rawDate) &&
    rawDate >= DRAND_QUICKNET.minContestDate &&
    rawDate <= todayDate
      ? rawDate
      : todayDate;

  const validCurveId =
    rawCurveId && isCurveId(rawCurveId.toLowerCase())
      ? (rawCurveId.toLowerCase() as CurveId)
      : null;

  const curveId: CurveId = validCurveId ?? "ecdlp-36";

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
      } catch (err) {
        if (signal?.aborted) return;
        setError(err instanceof Error ? err.message : "Failed to load curve details");
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [curveId, validCurveId, utcDate, onBreachedCanaries]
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
    if (next < DRAND_QUICKNET.minContestDate || next > todayDate) return;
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
      {detail.curve.totalCurveSolves === 0 ? (
        <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs">
          <h2 className="text-sm font-semibold text-[#1B1414]">Verified proofs</h2>
          <span className="text-[#574A45]">No verified solution yet.</span>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-baseline justify-between gap-3 pb-1">
            <div className="flex items-baseline gap-5">
              <h2 className="text-sm font-semibold text-[#1B1414]">Verified proofs</h2>
              <div
                role="tablist"
                aria-label="Leaderboard scope"
                className="flex items-center gap-4 text-xs"
              >
                <button
                  role="tab"
                  type="button"
                  aria-selected={tab === "daily"}
                  onClick={() => setTab("daily")}
                  className={cn(
                    "py-1 cursor-pointer transition-colors",
                    tab === "daily"
                      ? "text-[#1B1414] font-semibold underline underline-offset-4 decoration-[#6D2222]"
                      : "text-[#574A45] hover:text-[#1B1414]"
                  )}
                >
                  Daily ({detail.dailyEntries.length})
                </button>
                <button
                  role="tab"
                  type="button"
                  aria-selected={tab === "alltime"}
                  onClick={() => setTab("alltime")}
                  className={cn(
                    "py-1 cursor-pointer transition-colors",
                    tab === "alltime"
                      ? "text-[#1B1414] font-semibold underline underline-offset-4 decoration-[#6D2222]"
                      : "text-[#574A45] hover:text-[#1B1414]"
                  )}
                >
                  All-time ({detail.allTimeEntries.length})
                </button>
              </div>
            </div>
          </div>

          {activeEntries.length === 0 ? (
            <p className="py-2 text-sm text-[#574A45]">
              No verified solution recorded for {pres.curveName} on{" "}
              {formatReadableUtcDate(utcDate)} UTC.
            </p>
          ) : (
            <ProofLedgerTable
              entries={activeEntries}
              showDateSubtitle={tab === "alltime"}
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
          className="inline-flex items-center gap-1.5 py-1.5 text-[#524541] hover:text-[#6D2222] transition-colors"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>{isPairingCurve ? "Back to pairing-friendly ladder" : "Back to leaderboard"}</span>
        </Link>

        <div className="flex flex-wrap items-center gap-1 text-[#524541]">
          <button
            type="button"
            onClick={() => shiftUtcDate(-1)}
            disabled={utcDate <= DRAND_QUICKNET.minContestDate}
            aria-label="Previous UTC day"
            className="inline-flex h-9 w-9 sm:h-7 sm:w-7 items-center justify-center rounded-[2px] text-[#524541] hover:bg-[#EBE3D5]/70 hover:text-[#1B1414] disabled:opacity-35 cursor-pointer transition-colors"
          >
            <ChevronLeft className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
          </button>

          <div className="relative inline-flex items-center">
            <button
              type="button"
              onClick={openDatePicker}
              title="Jump to any UTC challenge date"
              className="inline-flex min-h-[36px] sm:min-h-[28px] items-center gap-1.5 px-2 py-1 rounded-[2px] text-[#1B1414] font-medium hover:bg-[#EBE3D5]/70 hover:text-[#6D2222] transition-colors cursor-pointer whitespace-nowrap"
            >
              <Calendar className="h-3.5 w-3.5 text-[#574A45]" />
              <span>{formatReadableUtcDate(utcDate)} UTC</span>
            </button>
            <input
              ref={dateInputRef}
              type="date"
              aria-label="Challenge UTC date"
              value={utcDate}
              min={DRAND_QUICKNET.minContestDate}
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
            className="inline-flex h-9 w-9 sm:h-7 sm:w-7 items-center justify-center rounded-[2px] text-[#524541] hover:bg-[#EBE3D5]/70 hover:text-[#1B1414] disabled:opacity-35 cursor-pointer transition-colors"
          >
            <ChevronRight className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
          </button>

          {isHistorical && (
            <button
              type="button"
              onClick={() => onDateChange(todayDate)}
              className="ml-2 py-1.5 editorial-link text-[#6D2222] cursor-pointer whitespace-nowrap"
            >
              Back to today
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="border-y border-[#A61C1C]/30 py-3.5 flex items-center justify-between gap-3 text-sm text-[#A61C1C]">
          <span>{error}</span>
          <Button variant="outline" size="sm" onClick={() => void loadDetail()}>
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Retry</span>
          </Button>
        </div>
      )}

      {loading && !detail ? (
        <div className="space-y-4">
          <div className="h-20 rounded-[3px] bg-[#EBE3D5]/40 animate-pulse" />
          <div className="h-36 rounded-[3px] bg-[#EBE3D5]/35 animate-pulse" />
        </div>
      ) : detail ? (
        <>
          {/* Row 3: Crisp Editorial Masthead */}
          <section className="space-y-1.5 pt-1">
            <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
              <h1 className="text-[26px] sm:text-[32px] font-semibold tracking-[-0.025em] text-[#1B1414] leading-none">
                {pres.curveName}
              </h1>
              <span
                style={{ color: pres.accent }}
                className="text-xs font-semibold"
              >
                {pres.bandLabel}
              </span>
            </div>

            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1 text-xs text-[#574A45]">
              <span>{detail.curve.bits}-bit</span>
              {isPairingCurve && detail.curve.embeddingDegree !== undefined && (
                <>
                  <span>·</span>
                  <span>k={detail.curve.embeddingDegree}</span>
                </>
              )}
              <span>·</span>
              <span>{detail.curve.sigScheme}</span>
              {pres.specAlias && (
                <>
                  <span>·</span>
                  <span>{pres.specAlias}</span>
                </>
              )}
              <span>·</span>
              <span className="font-medium text-[#1B1414] tabular">
                {pres.rhoShort.startsWith("~")
                  ? `${pres.rhoShort} ops`
                  : `~${pres.rhoShort} ops`}
              </span>
            </div>
            {pres.pairingComparison && (
              <div
                className="pt-2.5 max-w-[440px] space-y-1.5 text-xs"
                aria-label={`Security comparison: curve group ${pres.pairingComparison.groupOps} vs pairing target field ${pres.pairingComparison.targetOps}`}
              >
                <div className="grid grid-cols-[88px_minmax(0,1fr)_144px] sm:grid-cols-[96px_minmax(0,1fr)_172px] items-center gap-3">
                  <span className="text-[#574A45] whitespace-nowrap">Curve (G₁)</span>
                  <div className="h-[5px] rounded-full bg-[#1B1414]/10 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-[#1B1414]/28"
                      style={{ width: "100%" }}
                    />
                  </div>
                  <span className="text-[#574A45] tabular whitespace-nowrap">
                    <span className="font-medium">{pres.pairingComparison.groupOps}</span>
                    <span className="text-[#6D5D57]"> · rho</span>
                  </span>
                </div>

                <div className="grid grid-cols-[88px_minmax(0,1fr)_144px] sm:grid-cols-[96px_minmax(0,1fr)_172px] items-center gap-3">
                  <span className="font-medium text-[#1B1414] whitespace-nowrap">
                    Target (F<sub>p{pres.pairingComparison.extensionSuper}</sub>)
                  </span>
                  <div className="h-[5px] rounded-full bg-[#1B1414]/10 overflow-hidden">
                    <div
                      className="h-full rounded-full"
                      style={{
                        width: `${Math.max(
                          12,
                          Math.round(
                            (pres.pairingComparison.targetLog2 /
                              pres.pairingComparison.groupLog2) *
                              100
                          )
                        )}%`,
                        backgroundColor: pres.accent,
                      }}
                    />
                  </div>
                  <span className="text-[#1B1414] tabular whitespace-nowrap">
                    <span className="font-semibold">{pres.pairingComparison.targetOps}</span>
                    <span className="text-[#574A45]">
                      {" "}· {pres.pairingComparison.targetMethod}
                    </span>
                  </span>
                </div>
              </div>
            )}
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
