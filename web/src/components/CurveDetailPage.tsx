import { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  ArrowLeft,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  RefreshCw,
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
import { CURVE_PRESENTATION } from "@/lib/humanCopy";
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
  accent,
}: {
  history: CurveHistoryPoint[];
  curveName: string;
  accent: string;
}) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  // Only render multi-day history chart once >= 2 days of breaks exist
  if (history.length < 2) {
    return null;
  }

  const maxSolveMs = Math.max(...history.map((h) => h.fastestSolveMs), 1);
  const w = 680;
  const h = 165;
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
    <section className="space-y-3 border-b border-[#1B1414]/12 pb-6">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-xs font-medium uppercase tracking-[0.04em] text-[#5E504C]">
          Daily fastest breaks ({history.length} days)
        </h2>
        {activePoint && (
          <div className="font-mono text-xs text-[#5E504C] tabular">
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
          className="w-full h-[156px] min-w-[340px]"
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
                  fill="#84736D"
                  fontSize="9.5"
                  fontFamily="IBM Plex Mono, monospace"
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
                  fill={isHovered ? "#1B1414" : "#84736D"}
                  fontSize="9.5"
                  fontFamily="IBM Plex Mono, monospace"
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
      setError(err instanceof Error ? err.message : "Failed to load curve dossier");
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

  function shiftUtcDate(daysDelta: number) {
    const [y, m, d] = utcDate.split("-").map(Number);
    if (!y || !m || !d) return;
    const next = new Date(Date.UTC(y, m - 1, d + daysDelta))
      .toISOString()
      .slice(0, 10);
    if (next < DRAND_QUICKNET.minContestDate || next > todayDate) return;
    onDateChange(next);
  }

  const activeEntries =
    tab === "daily" ? (detail?.dailyEntries ?? []) : (detail?.allTimeEntries ?? []);
  const hasAnyComputeMs = activeEntries.some((e) => e.computeMs !== null);
  const pres = CURVE_PRESENTATION[curveId];
  const aboveLineCurves = ALL_CURVES.filter((c) => !c.belowProductionLine);
  const belowLineCurves = ALL_CURVES.filter((c) => c.belowProductionLine);

  return (
    <main className="mx-auto w-full max-w-[920px] flex-1 px-5 pt-6 sm:px-8 space-y-7">
      {/* BAND 1 — Quiet Wayfinding & Date Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#1B1414]/12 pb-3.5 text-xs">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={onNavigateArena}
            className="inline-flex items-center gap-1.5 text-[#5E504C] hover:text-[#6D2222] transition-colors cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Leaderboard</span>
          </button>

          <span className="text-[#1B1414]/20" aria-hidden="true">
            /
          </span>

          <select
            aria-label="Switch curve"
            value={curveId}
            onChange={(e) => onSelectCurveRoute(e.target.value as CurveId)}
            className="bg-transparent border-b border-[#1B1414]/25 pb-0.5 pr-1 font-mono text-xs font-medium text-[#1B1414] focus:border-[#6D2222] outline-none cursor-pointer"
          >
            <optgroup label="Daily & Legacy (above production line)">
              {aboveLineCurves.map((c) => (
                <option key={c.id} value={c.id}>
                  {CURVE_PRESENTATION[c.id].curveName} ({c.bits}b)
                </option>
              ))}
            </optgroup>
            <optgroup label="Load-Bearing Production Canaries">
              {belowLineCurves.map((c) => (
                <option key={c.id} value={c.id}>
                  {CURVE_PRESENTATION[c.id].curveName} ({c.bits}b)
                </option>
              ))}
            </optgroup>
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-[#5E504C]">
          <button
            type="button"
            onClick={() => shiftUtcDate(-1)}
            disabled={utcDate <= DRAND_QUICKNET.minContestDate}
            aria-label="Previous day's challenge"
            title="Previous day's challenge"
            className="inline-flex h-6 w-6 items-center justify-center text-[#5E504C] hover:text-[#6D2222] disabled:opacity-30 cursor-pointer"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>

          <input
            type="date"
            aria-label="Challenge UTC date"
            value={utcDate}
            min={DRAND_QUICKNET.minContestDate}
            max={todayDate}
            onChange={(e) => {
              if (e.target.value) onDateChange(e.target.value);
            }}
            className="bg-transparent border-b border-[#1B1414]/20 pb-0.5 font-mono text-xs text-[#1B1414] outline-none focus:border-[#6D2222] cursor-pointer"
          />

          <button
            type="button"
            onClick={() => shiftUtcDate(1)}
            disabled={utcDate >= todayDate}
            aria-label="Next day's challenge"
            title="Next day's challenge"
            className="inline-flex h-6 w-6 items-center justify-center text-[#5E504C] hover:text-[#6D2222] disabled:opacity-30 cursor-pointer"
          >
            <ChevronRight className="h-4 w-4" />
          </button>

          {isHistorical ? (
            <button
              type="button"
              onClick={() => onDateChange(todayDate)}
              className="editorial-link ml-2 text-[#6D2222] cursor-pointer whitespace-nowrap"
            >
              Today
            </button>
          ) : (
            detail && (
              <span className="ml-2 font-mono text-[#84736D] tabular whitespace-nowrap">
                Next drop {formatCountdownSec(countdownSec)}
              </span>
            )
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
        <div className="space-y-5">
          <div className="h-24 bg-[#EBE3D5]/40 animate-pulse" />
          <div className="h-32 bg-[#EBE3D5]/40 animate-pulse" />
        </div>
      ) : detail ? (
        <>
          {/* BAND 2 — Curve Identity, Status & One-Line Pollard's Rho + Real-World Time */}
          <section
            style={{
              backgroundColor: pres.rowBg,
              borderColor: pres.rowBorder,
              borderLeftColor: pres.accent,
            }}
            className="rounded-[3px] border border-l-[6px] px-4 py-4 space-y-2.5"
          >
            <div className="flex flex-col sm:flex-row sm:items-baseline sm:justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2.5">
                <h1 className="font-mono text-2xl sm:text-[30px] font-semibold tracking-[-0.02em] text-[#1B1414]">
                  {pres.curveName}
                </h1>
                <span
                  style={{ backgroundColor: pres.accent }}
                  className="inline-flex items-center rounded-[2px] px-2 py-0.5 font-mono text-xs font-semibold text-[#FAF7F1] tabular"
                >
                  {detail.curve.bits}-bit
                </span>
                {pres.specAlias && (
                  <span className="font-mono text-xs text-[#5E504C]">
                    {pres.specAlias}
                  </span>
                )}
              </div>

              {detail.curve.totalCurveSolves > 0 ? (
                <dl className="flex flex-wrap items-baseline gap-x-6 gap-y-2 shrink-0 text-right">
                  <div>
                    <dt className="text-[10.5px] uppercase tracking-[0.04em] text-[#84736D]">
                      Today
                    </dt>
                    <dd
                      className="font-mono text-sm font-semibold tabular"
                      style={{ color: detail.curve.dailyFirstBlood ? pres.accent : "#84736D" }}
                    >
                      {detail.curve.dailyFirstBlood
                        ? formatDurationMs(detail.curve.dailyFirstBlood.solveMs)
                        : "—"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[10.5px] uppercase tracking-[0.04em] text-[#84736D]">
                      All-time best
                    </dt>
                    <dd className="font-mono text-sm font-semibold tabular text-[#6D2222]">
                      {detail.curve.allTimeRecord
                        ? formatDurationMs(detail.curve.allTimeRecord.solveMs)
                        : "—"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[10.5px] uppercase tracking-[0.04em] text-[#84736D]">
                      Proofs
                    </dt>
                    <dd className="font-mono text-sm font-medium tabular text-[#1B1414]">
                      {detail.curve.totalCurveSolves.toLocaleString("en-US")}
                    </dd>
                  </div>
                </dl>
              ) : (
                <div className="inline-flex items-center gap-2 font-mono text-xs uppercase tracking-[0.06em] text-[#84736D] shrink-0">
                  <span
                    className="h-1.5 w-1.5 rounded-full"
                    style={{ backgroundColor: pres.accent }}
                  />
                  <span>
                    {detail.curve.belowProductionLine
                      ? "Unbroken · Production canary"
                      : "No break recorded"}
                  </span>
                </div>
              )}
            </div>

            <p className="text-sm text-[#5E504C]">
              {pres.useCase}{" "}
              <span className="text-[#84736D]">· {detail.curve.sigScheme}</span>
            </p>

            {/* Single crisp line: Expected strength (power of 2) + concrete wall-clock time */}
            <p className="font-mono text-xs text-[#5E504C] leading-relaxed">
              <span className="text-[#84736D]">Expected strength:</span>{" "}
              <span className="text-[#1B1414] font-semibold">
                {detail.curve.expectedRhoOps}
              </span>{" "}
              <span className="text-[#84736D]">—</span>{" "}
              <span style={{ color: pres.accent }} className="font-medium">
                {pres.rhoTimeEstimate}
              </span>
            </p>
          </section>

          {/* BAND 3 & 4 — Hero Public Key Q + Tier-Adaptive Action Surface */}
          <ChallengeBench
            curve={detail.curve}
            round={detail.beacon.round}
            utcDate={detail.beacon.utcDate}
            todayDate={todayDate}
            beaconTimeSec={detail.beacon.beaconTimeSec}
            randomnessHex={detail.beacon.randomnessHex}
            onSubmitted={() => {
              void loadDetail();
              onGlobalDataChanged();
            }}
          />

          {/* BAND 5 — Conditional Multi-Day Trend Chart + Verified Proofs Ledger */}
          <HistoricalTrendChart
            history={detail.history}
            curveName={detail.curve.displayName}
            accent={pres.accent}
          />

          {detail.curve.totalCurveSolves === 0 ? (
            <section className="flex flex-wrap items-baseline justify-between gap-2 pb-4 text-xs">
              <h2 className="font-medium uppercase tracking-[0.04em] text-[#5E504C]">
                Verified proofs
              </h2>
              <span className="text-[#84736D]">
                No verified breaks recorded yet — first valid signature enters the Hall of Fame.
              </span>
            </section>
          ) : (
            <section className="space-y-4">
              <div className="flex flex-wrap items-baseline justify-between gap-3 border-b border-[#1B1414]/20 pb-2.5">
                <div className="flex items-baseline gap-5">
                  <h2 className="text-xs font-medium uppercase tracking-[0.04em] text-[#5E504C]">
                    Verified proofs
                  </h2>
                  <div role="tablist" aria-label="Leaderboard scope" className="flex items-center gap-4 text-xs">
                    <button
                      role="tab"
                      type="button"
                      aria-selected={tab === "daily"}
                      onClick={() => setTab("daily")}
                      className={cn(
                        "cursor-pointer transition-colors",
                        tab === "daily"
                          ? "text-[#6D2222] font-medium underline underline-offset-4 decoration-[#6D2222]"
                          : "text-[#84736D] hover:text-[#1B1414]"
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
                        "cursor-pointer transition-colors",
                        tab === "alltime"
                          ? "text-[#6D2222] font-medium underline underline-offset-4 decoration-[#6D2222]"
                          : "text-[#84736D] hover:text-[#1B1414]"
                      )}
                    >
                      All-time ({detail.allTimeEntries.length})
                    </button>
                  </div>
                </div>
                <span className="text-[11px] text-[#84736D]">
                  Ranked by elapsed time from 00:00 UTC drop
                </span>
              </div>

              {activeEntries.length === 0 ? (
                <p className="py-4 text-sm text-[#84736D]">
                  No verified breaks recorded for {pres.curveName} on {utcDate}.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-[#1B1414]/15 text-[11px] text-[#84736D]">
                        <th className="py-2 pr-3 font-normal">#</th>
                        <th className="py-2 px-3 font-normal">Handle</th>
                        <th className="py-2 px-3 font-normal">Elapsed (UTC)</th>
                        {hasAnyComputeMs && (
                          <th
                            className="py-2 px-3 font-normal"
                            title="Optional self-reported local compute duration"
                          >
                            Compute (self)
                          </th>
                        )}
                        <th className="py-2 px-3 font-normal">Proof</th>
                        <th className="py-2 pl-3 text-right font-normal">Audit</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#1B1414]/10">
                      {activeEntries.map((entry) => {
                        const audit = auditState[entry.id];
                        return (
                          <tr key={entry.id} className="hover:bg-[#EBE3D5]/40">
                            <td className="py-3 pr-3 font-mono tabular text-[#6D2222] font-medium">
                              {entry.rank}
                            </td>
                            <td className="py-3 px-3 max-w-[180px]">
                              <div className="font-mono font-medium text-[#1B1414] truncate">
                                {entry.handle}
                              </div>
                              {tab === "alltime" && (
                                <div className="font-mono text-[10px] text-[#84736D] tabular">
                                  {entry.utcDate} · #{entry.round}
                                </div>
                              )}
                            </td>
                            <td className="py-3 px-3 font-mono font-medium text-[#1B1414] tabular whitespace-nowrap">
                              {formatDurationMs(entry.solveMs)}
                            </td>
                            {hasAnyComputeMs && (
                              <td className="py-3 px-3 font-mono text-[#5E504C] tabular whitespace-nowrap">
                                {entry.computeMs !== null ? formatDurationMs(entry.computeMs) : "—"}
                              </td>
                            )}
                            <td className="py-3 px-3 font-mono text-[#5E504C] whitespace-nowrap">
                              <span className="inline-flex items-center gap-1">
                                <span title={entry.signatureHex}>
                                  {middleTruncate(entry.signatureHex, 6, 6)}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => copySig(entry)}
                                  aria-label="Copy signature hex"
                                  className="p-0.5 text-[#84736D] hover:text-[#1B1414] cursor-pointer"
                                >
                                  {copiedId === entry.id ? (
                                    <Check className="h-3 w-3 text-[#27543E]" />
                                  ) : (
                                    <Copy className="h-3 w-3" />
                                  )}
                                </button>
                              </span>
                            </td>
                            <td className="py-3 pl-3 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-2.5">
                                {audit?.status === "valid" ? (
                                  <span
                                    title={audit.label}
                                    className="inline-flex items-center gap-1 font-mono text-[11px] text-[#27543E]"
                                  >
                                    <CheckCircle2 className="h-3.5 w-3.5" />
                                    Verified
                                  </span>
                                ) : audit?.status === "invalid" ? (
                                  <span className="inline-flex items-center gap-1 font-mono text-[11px] text-[#A61C1C]">
                                    <AlertCircle className="h-3.5 w-3.5" />
                                    Mismatch
                                  </span>
                                ) : (
                                  <button
                                    type="button"
                                    disabled={
                                      audit?.status === "checking" || !entry.beaconRandomnessHex
                                    }
                                    onClick={() => void reverifyRow(entry)}
                                    className="editorial-link text-xs text-[#5E504C] cursor-pointer disabled:opacity-40"
                                  >
                                    {audit?.status === "checking" ? "Checking…" : "Verify"}
                                  </button>
                                )}
                                <a
                                  href={proofBundleUrl(entry.id)}
                                  download
                                  title="Download self-contained offline verification bundle (.json)"
                                  aria-label={`Download offline verification bundle for proof #${entry.id}`}
                                  className="text-[#84736D] hover:text-[#6D2222] transition-colors"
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
          )}
        </>
      ) : null}
    </main>
  );
}
