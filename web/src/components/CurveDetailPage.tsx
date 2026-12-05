import { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Trophy,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { ChallengeBench } from "@/components/ChallengeBench";
import {
  fetchCurveDetail,
  proofBundleUrl,
  type CurveDetailResponse,
  type CurveHistoryPoint,
  type LeaderboardEntry,
} from "@/lib/api";
import { checkSignatureInBrowser } from "@/lib/crypto";
import {
  cn,
  formatCountdownSec,
  formatDurationMs,
  formatSolveCount,
  middleTruncate,
} from "@/lib/format";
import { ALL_CURVES, DRAND_QUICKNET, type CurveId } from "@worker/curves";

interface CurveDetailPageProps {
  curveId: CurveId;
  utcDate: string;
  todayDate: string;
  onDateChange: (nextDate: string) => void;
  onSelectCurveRoute: (curveId: CurveId) => void;
  onNavigateArena: () => void;
  onGlobalDataChanged: () => void;
}

function HistoricalTrendChart({
  history,
  curveName,
  expectedRhoOps,
}: {
  history: CurveHistoryPoint[];
  curveName: string;
  expectedRhoOps: string;
}) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  if (history.length === 0) {
    return (
      <section className="rounded-[4px] border border-[#232B27] bg-[#0D100F] p-5 space-y-2">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-sm font-semibold text-[#EEF2ED]">
            Historical Daily Break Times
          </h2>
          <span className="font-mono text-[11px] text-[#69776E]">
            Expected Pollard&apos;s rho work: {expectedRhoOps}
          </span>
        </div>
        <div className="rounded-[2px] border border-[#1E2521] bg-[#070809] px-4 py-8 text-center space-y-1">
          <div className="font-mono text-xs text-[#9CA9A0]">
            {curveName} has zero confirmed breaks across all historical drand rounds.
          </div>
          <p className="text-xs text-[#69776E]">
            The first verified proof submitted for any daily anchor round will initialize this curve&apos;s historical timeline.
          </p>
        </div>
      </section>
    );
  }

  const maxSolveMs = Math.max(...history.map((h) => h.fastestSolveMs), 1);
  const w = 680;
  const h = 180;
  const padL = 56;
  const padR = 16;
  const padT = 18;
  const padB = 28;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;

  const barStep = plotW / Math.max(history.length, 1);
  const barW = Math.min(34, Math.max(8, barStep * 0.56));
  const activePoint = hoveredIdx !== null ? history[hoveredIdx] : history[history.length - 1];

  return (
    <section className="rounded-[4px] border border-[#232B27] bg-[#0D100F] p-4 sm:p-5 space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-sm font-semibold text-[#EEF2ED]">
          Historical Daily Fastest Break ({history.length}{" "}
          {history.length === 1 ? "day" : "days"})
        </h2>
        {activePoint && (
          <div className="font-mono text-[11px] text-[#9CA9A0] tabular">
            <span className="text-[#EEF2ED]">{activePoint.utcDate}</span> · #
            {activePoint.round} ·{" "}
            <span className="text-[#B8FF00]">
              {formatDurationMs(activePoint.fastestSolveMs)}
            </span>{" "}
            ({formatSolveCount(activePoint.solveCount)}
            {activePoint.firstBloodHandle ? `, 1st ${activePoint.firstBloodHandle}` : ""})
          </div>
        )}
      </div>

      <div className="overflow-x-auto rounded-[2px] border border-[#232B27] bg-[#070809] p-2">
        <svg
          viewBox={`0 0 ${w} ${h}`}
          className="w-full h-[170px] min-w-[340px]"
          role="img"
          aria-label={`Historical fastest break times for ${curveName}`}
        >
          {/* Horizontal gridlines */}
          {[0, 0.5, 1].map((frac) => {
            const y = padT + (1 - frac) * plotH;
            return (
              <g key={frac}>
                <line
                  x1={padL}
                  y1={y}
                  x2={w - padR}
                  y2={y}
                  stroke="#18201C"
                  strokeWidth={1}
                />
                <text
                  x={padL - 8}
                  y={y + 3.5}
                  textAnchor="end"
                  fill="#69776E"
                  fontSize="9.5"
                  fontFamily="JetBrains Mono, monospace"
                >
                  {formatDurationMs(Math.round(maxSolveMs * frac))}
                </text>
              </g>
            );
          })}

          {/* Bars + line */}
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
                  fill={isHovered ? "#D4FF66" : "#B8FF00"}
                  fillOpacity={isHovered ? 0.95 : 0.72}
                />
                <text
                  x={cx}
                  y={h - 10}
                  textAnchor="middle"
                  fill={isHovered ? "#EEF2ED" : "#69776E"}
                  fontSize="9.5"
                  fontFamily="JetBrains Mono, monospace"
                >
                  {pt.utcDate.slice(5)}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    </section>
  );
}

export function CurveDetailPage({
  curveId,
  utcDate,
  todayDate,
  onDateChange,
  onSelectCurveRoute,
  onNavigateArena,
  onGlobalDataChanged,
}: CurveDetailPageProps) {
  const [detail, setDetail] = useState<CurveDetailResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<"daily" | "alltime">("daily");
  const [copiedId, setCopiedId] = useState<number | null>(null);
  const [auditState, setAuditState] = useState<
    Record<number, { status: "checking" | "valid" | "invalid"; label?: string }>
  >({});
  const [countdownSec, setCountdownSec] = useState<number>(0);

  const loadDetail = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchCurveDetail(curveId, utcDate);
      setDetail(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load curve data");
    } finally {
      setLoading(false);
    }
  }, [curveId, utcDate]);

  useEffect(() => {
    void loadDetail();
  }, [loadDetail]);

  useEffect(() => {
    if (!detail?.nextDropSec) return;
    const tick = () =>
      setCountdownSec(
        Math.max(0, detail.nextDropSec - Math.floor(Date.now() / 1000))
      );
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [detail?.nextDropSec]);

  async function reverifyRow(entry: LeaderboardEntry) {
    if (!entry.beaconRandomnessHex) return;
    setAuditState((prev) => ({ ...prev, [entry.id]: { status: "checking" } }));
    try {
      const res = await checkSignatureInBrowser(
        entry.curveId,
        entry.round,
        entry.beaconRandomnessHex,
        entry.handle,
        entry.signatureHex
      );
      setAuditState((prev) => ({
        ...prev,
        [entry.id]: {
          status: res.valid ? "valid" : "invalid",
          label: `${res.engineLabel} (${res.checkMs}ms)`,
        },
      }));
    } catch {
      setAuditState((prev) => ({ ...prev, [entry.id]: { status: "invalid" } }));
    }
  }

  function copySig(entry: LeaderboardEntry) {
    navigator.clipboard.writeText(entry.signatureHex).catch(() => {});
    setCopiedId(entry.id);
    window.setTimeout(() => setCopiedId((c) => (c === entry.id ? null : c)), 1300);
  }

  const isHistorical = utcDate !== todayDate;
  const activeEntries =
    tab === "daily" ? (detail?.dailyEntries ?? []) : (detail?.allTimeEntries ?? []);

  return (
    <main className="mx-auto w-full max-w-[1360px] flex-1 px-4 pt-5 sm:px-6 lg:px-8 space-y-6">
      {/* Top Curve Navigation + Date Toolbar */}
      <section className="flex flex-wrap items-center justify-between gap-3 border-b border-[#232B27] pb-4">
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={onNavigateArena}>
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>All Curves</span>
          </Button>
          <div className="flex flex-wrap items-center gap-1">
            {ALL_CURVES.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => onSelectCurveRoute(c.id)}
                className={cn(
                  "px-2 py-1 rounded-[2px] font-mono text-[11px] border cursor-pointer whitespace-nowrap",
                  c.id === curveId
                    ? "border-[#B8FF00]/60 bg-[#B8FF00]/12 text-[#B8FF00]"
                    : "border-[#232B27] bg-[#0D100F] text-[#9CA9A0] hover:text-[#EEF2ED]"
                )}
              >
                {c.displayName.split(" ")[0]}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex items-center gap-1.5 rounded-[4px] border border-[#232B27] bg-[#0D100F] px-2.5 h-8 text-xs text-[#9CA9A0] focus-within:border-[#B8FF00]">
            <Calendar className="h-3.5 w-3.5 shrink-0" />
            <span className="sr-only">Challenge UTC date</span>
            <input
              type="date"
              value={utcDate}
              min={DRAND_QUICKNET.minContestDate}
              max={todayDate}
              onChange={(e) => {
                if (e.target.value) onDateChange(e.target.value);
              }}
              className="bg-transparent font-mono text-xs text-[#EEF2ED] outline-none tabular cursor-pointer"
            />
            {isHistorical && (
              <span className="rounded-[2px] bg-[#38BDF8]/15 px-1.5 py-0.5 font-mono text-[10px] text-[#38BDF8]">
                HIST
              </span>
            )}
          </label>
          {!isHistorical && detail && (
            <div className="inline-flex items-center gap-1.5 rounded-[4px] border border-[#232B27] bg-[#0D100F] px-2.5 h-8 font-mono text-xs text-[#9CA9A0] tabular whitespace-nowrap">
              <Clock className="h-3.5 w-3.5 shrink-0" />
              <span>next drop</span>
              <span className="text-[#EEF2ED]">{formatCountdownSec(countdownSec)}</span>
            </div>
          )}
        </div>
      </section>

      {error && (
        <div className="rounded-[4px] border border-[#FF3B3B]/50 bg-[#FF3B3B]/10 p-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-sm text-[#FF8A8A]">
            <AlertTriangle className="h-4 w-4 text-[#FF3B3B]" />
            <span>{error}</span>
          </div>
          <Button variant="secondary" size="sm" onClick={() => void loadDetail()}>
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Retry</span>
          </Button>
        </div>
      )}

      {loading && !detail ? (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
          <div className="xl:col-span-7 h-[480px] rounded-[4px] border border-[#232B27] bg-[#0D100F] animate-pulse" />
          <div className="xl:col-span-5 h-[480px] rounded-[4px] border border-[#232B27] bg-[#0D100F] animate-pulse" />
        </div>
      ) : detail ? (
        <>
          {/* Curve Hero Strip */}
          <section className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between border-b border-[#232B27] pb-5">
            <div className="space-y-1.5 min-w-0">
              <div className="flex flex-wrap items-center gap-2.5">
                {detail.curve.tier === "canary" ? (
                  detail.curve.allTimeRecord ? (
                    <ShieldAlert className="h-5 w-5 text-[#FF3B3B] shrink-0" />
                  ) : (
                    <ShieldCheck className="h-5 w-5 text-[#B8FF00] shrink-0" />
                  )
                ) : null}
                <h1 className="font-mono text-2xl sm:text-3xl font-bold tracking-[-0.03em] text-[#EEF2ED]">
                  {detail.curve.displayName}
                </h1>
                <span className="rounded-[2px] border border-[#36423C] bg-[#141917] px-2 py-0.5 font-mono text-xs text-[#EEF2ED] tabular">
                  {detail.curve.bits}-bit
                </span>
                <span
                  className={cn(
                    "rounded-[2px] px-2 py-0.5 font-mono text-xs",
                    detail.curve.webcryptoNative
                      ? "border border-[#38BDF8]/35 bg-[#38BDF8]/10 text-[#38BDF8]"
                      : "border border-[#232B27] bg-[#0D100F] text-[#9CA9A0]"
                  )}
                >
                  {detail.curve.sigScheme} ·{" "}
                  {detail.curve.webcryptoNative ? "WebCrypto Native" : "Rust / WASM"}
                </span>
              </div>
              <p className="text-sm text-[#9CA9A0]">
                {detail.curve.alias} — {detail.curve.usageNote}. Expected Pollard&apos;s rho work:{" "}
                <code className="font-mono text-xs text-[#EEF2ED]">
                  {detail.curve.expectedRhoOps}
                </code>
                .
              </p>
            </div>

            <div className="grid grid-cols-3 gap-2.5 shrink-0">
              <div className="rounded-[4px] border border-[#232B27] bg-[#0D100F] px-3.5 py-2.5">
                <div className="font-mono text-[10px] text-[#69776E]">TODAY ({utcDate.slice(5)})</div>
                <div className="mt-1 font-mono text-sm font-semibold tabular text-[#EEF2ED]">
                  {detail.curve.dailyFirstBlood ? (
                    <span className="text-[#B8FF00]">
                      {formatDurationMs(detail.curve.dailyFirstBlood.solveMs)}
                    </span>
                  ) : (
                    "UNBROKEN"
                  )}
                </div>
              </div>
              <div className="rounded-[4px] border border-[#232B27] bg-[#0D100F] px-3.5 py-2.5">
                <div className="font-mono text-[10px] text-[#69776E]">ALL-TIME RECORD</div>
                <div className="mt-1 font-mono text-sm font-semibold tabular text-[#EEF2ED]">
                  {detail.curve.allTimeRecord ? (
                    <span className="text-[#F5A623]">
                      {formatDurationMs(detail.curve.allTimeRecord.solveMs)}
                    </span>
                  ) : (
                    "UNBROKEN"
                  )}
                </div>
              </div>
              <div className="rounded-[4px] border border-[#232B27] bg-[#0D100F] px-3.5 py-2.5">
                <div className="font-mono text-[10px] text-[#69776E]">TOTAL BREAKS</div>
                <div className="mt-1 font-mono text-sm font-semibold tabular text-[#EEF2ED]">
                  {detail.curve.totalCurveSolves.toLocaleString("en-US")}
                </div>
              </div>
            </div>
          </section>

          {/* Main Split: Historical Chart + Full Per-Curve Leaderboard (Left) & Active Challenge Bench (Right) */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
            <div className="xl:col-span-7 space-y-6 min-w-0">
              <HistoricalTrendChart
                history={detail.history}
                curveName={detail.curve.displayName}
                expectedRhoOps={detail.curve.expectedRhoOps}
              />

              {/* Dedicated Per-Curve Leaderboard */}
              <section className="rounded-[4px] border border-[#232B27] bg-[#0D100F] overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#232B27] px-4 py-3">
                  <div className="flex items-center gap-3">
                    <h2 className="text-sm font-semibold text-[#EEF2ED]">
                      {detail.curve.displayName} Leaderboard
                    </h2>
                    <div
                      role="tablist"
                      aria-label="Curve leaderboard scope"
                      className="inline-flex rounded-[4px] border border-[#232B27] bg-[#070809] p-0.5"
                    >
                      <button
                        role="tab"
                        type="button"
                        aria-selected={tab === "daily"}
                        onClick={() => setTab("daily")}
                        className={cn(
                          "px-2.5 py-1 text-xs font-medium rounded-[2px] cursor-pointer whitespace-nowrap",
                          tab === "daily"
                            ? "bg-[#1A221E] text-[#EEF2ED]"
                            : "text-[#9CA9A0] hover:text-[#EEF2ED]"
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
                          "px-2.5 py-1 text-xs font-medium rounded-[2px] cursor-pointer whitespace-nowrap",
                          tab === "alltime"
                            ? "bg-[#1A221E] text-[#EEF2ED]"
                            : "text-[#9CA9A0] hover:text-[#EEF2ED]"
                        )}
                      >
                        All-Time ({detail.allTimeEntries.length})
                      </button>
                    </div>
                  </div>
                  <span className="font-mono text-[11px] text-[#69776E]">
                    Ranked by elapsed time from 00:00 UTC drop
                  </span>
                </div>

                {activeEntries.length === 0 ? (
                  <div className="px-4 py-10 text-center space-y-1">
                    <div className="text-sm font-medium text-[#EEF2ED]">
                      No verified breaks recorded for {detail.curve.displayName}
                      {tab === "daily" ? ` on ${utcDate}` : ""}.
                    </div>
                    <p className="text-xs text-[#9CA9A0]">
                      Submit a valid signature using the bench on the right to claim First Blood.
                    </p>
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-[#232B27] bg-[#0A0C0B] font-mono text-[11px] text-[#69776E]">
                          <th className="py-2.5 pl-4 pr-2 font-medium">RANK</th>
                          <th className="py-2.5 px-3 font-medium">HANDLE</th>
                          <th className="py-2.5 px-3 font-medium">ELAPSED (UTC)</th>
                          <th
                            className="py-2.5 px-3 font-medium"
                            title="Optional self-reported local solver compute time (unverified)"
                          >
                            COMPUTE (SELF)
                          </th>
                          <th className="py-2.5 px-3 font-medium">PROOF</th>
                          <th className="py-2.5 pl-3 pr-4 text-right font-medium">AUDIT</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#1D2420]">
                        {activeEntries.map((entry) => {
                          const audit = auditState[entry.id];
                          return (
                            <tr key={entry.id} className="hover:bg-[#131815]">
                              <td className="py-3 pl-4 pr-2 font-mono tabular whitespace-nowrap">
                                {entry.rank === 1 ? (
                                  <span className="inline-flex items-center gap-1 rounded-[2px] border border-[#B8FF00]/45 bg-[#B8FF00]/10 px-1.5 py-0.5 text-[11px] font-semibold text-[#B8FF00]">
                                    <Trophy className="h-3 w-3 shrink-0" />
                                    #1
                                  </span>
                                ) : (
                                  <span className="text-[#9CA9A0]">#{entry.rank}</span>
                                )}
                              </td>
                              <td className="py-3 px-3 max-w-[160px]">
                                <div className="font-mono font-medium text-[#EEF2ED] truncate">
                                  {entry.handle}
                                </div>
                                <div className="font-mono text-[10px] text-[#69776E] tabular">
                                  {entry.utcDate} · #{entry.round}
                                </div>
                              </td>
                              <td className="py-3 px-3 font-mono font-semibold text-[#B8FF00] tabular whitespace-nowrap">
                                {formatDurationMs(entry.solveMs)}
                              </td>
                              <td className="py-3 px-3 font-mono text-[#9CA9A0] tabular whitespace-nowrap">
                                {entry.computeMs !== null ? formatDurationMs(entry.computeMs) : "—"}
                              </td>
                              <td className="py-3 px-3 font-mono text-[#9CA9A0] whitespace-nowrap">
                                <div className="inline-flex items-center gap-1">
                                  <span title={entry.signatureHex}>
                                    {middleTruncate(entry.signatureHex, 6, 6)}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => copySig(entry)}
                                    aria-label="Copy signature hex"
                                    className="p-1 text-[#69776E] hover:text-[#EEF2ED] cursor-pointer"
                                  >
                                    {copiedId === entry.id ? (
                                      <Check className="h-3 w-3 text-[#B8FF00]" />
                                    ) : (
                                      <Copy className="h-3 w-3" />
                                    )}
                                  </button>
                                </div>
                              </td>
                              <td className="py-3 pl-3 pr-4 text-right whitespace-nowrap">
                                <div className="inline-flex items-center gap-1.5">
                                  {audit?.status === "valid" ? (
                                    <span
                                      title={audit.label}
                                      className="inline-flex items-center gap-1 font-mono text-[11px] text-[#B8FF00]"
                                    >
                                      <CheckCircle2 className="h-3.5 w-3.5" />
                                      Verified
                                    </span>
                                  ) : audit?.status === "invalid" ? (
                                    <span className="inline-flex items-center gap-1 font-mono text-[11px] text-[#FF3B3B]">
                                      <AlertCircle className="h-3.5 w-3.5" />
                                      Mismatch
                                    </span>
                                  ) : (
                                    <Button
                                      variant="outline"
                                      size="sm"
                                      disabled={
                                        audit?.status === "checking" || !entry.beaconRandomnessHex
                                      }
                                      onClick={() => void reverifyRow(entry)}
                                    >
                                      <ShieldCheck className="h-3.5 w-3.5" />
                                      <span>{audit?.status === "checking" ? "…" : "Verify"}</span>
                                    </Button>
                                  )}
                                  <a
                                    href={proofBundleUrl(entry.id)}
                                    download
                                    title="Download self-contained offline verification bundle (.json)"
                                    className="pressable inline-flex h-8 w-8 items-center justify-center rounded-[4px] border border-[#232B27] bg-[#070809] text-[#9CA9A0] hover:border-[#36423C] hover:text-[#EEF2ED]"
                                  >
                                    <Download className="h-3.5 w-3.5" />
                                  </a>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            </div>

            <div className="xl:col-span-5 min-w-0 xl:sticky xl:top-4">
              <ChallengeBench
                curve={detail.curve}
                round={detail.beacon.round}
                utcDate={utcDate}
                randomnessHex={detail.beacon.randomnessHex}
                onSelectCurve={onSelectCurveRoute}
                onSubmitted={() => {
                  void loadDetail();
                  onGlobalDataChanged();
                }}
              />
            </div>
          </div>
        </>
      ) : null}
    </main>
  );
}
