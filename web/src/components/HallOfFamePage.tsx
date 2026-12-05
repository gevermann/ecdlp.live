import { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Download,
  RefreshCw,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  fetchHallOfFame,
  proofBundleUrl,
  type HallOfFameCurveRecord,
  type HallOfFameResponse,
  type LeaderboardEntry,
} from "@/lib/api";
import { checkSignatureInBrowser } from "@/lib/crypto";
import { formatDurationMs, formatSolveCount } from "@/lib/format";
import { CURVE_PRESENTATION } from "@/lib/humanCopy";
import { DIFFICULTY_ORDER, isBelowProductionLine, type CurveId } from "@worker/curves";

interface HallOfFamePageProps {
  onNavigateArena: () => void;
  onOpenCurve: (curveId: CurveId) => void;
}

const ABOVE_LINE_ORDER: CurveId[] = DIFFICULTY_ORDER.filter(
  (id) => !isBelowProductionLine(id)
);

const BELOW_LINE_ORDER: CurveId[] = DIFFICULTY_ORDER.filter((id) =>
  isBelowProductionLine(id)
);

export function HallOfFamePage({
  onNavigateArena,
  onOpenCurve,
}: HallOfFamePageProps) {
  const [data, setData] = useState<HallOfFameResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [auditState, setAuditState] = useState<
    Record<number, { status: "checking" | "valid" | "invalid"; label?: string }>
  >({});

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchHallOfFame();
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load Hall of Fame");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function verifyEntry(entry: LeaderboardEntry) {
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

  const byId = new Map<CurveId, HallOfFameCurveRecord>(
    (data?.curveRecords ?? []).map((r) => [r.curveId, r])
  );
  const aboveRecords = ABOVE_LINE_ORDER.map((id) => byId.get(id)).filter(
    (r): r is HallOfFameCurveRecord => Boolean(r)
  );
  const belowRecords = BELOW_LINE_ORDER.map((id) => byId.get(id)).filter(
    (r): r is HallOfFameCurveRecord => Boolean(r)
  );
  const inauguralBreaks = (data?.curveRecords ?? []).filter(
    (r) => r.firstEverBreak !== null
  );

  const renderRecordRows = (title: string, items: HallOfFameCurveRecord[]) => (
    <section className="space-y-3">
      <div className="flex items-baseline justify-between border-b border-[#1B1414]/22 pb-2.5">
        <h2 className="text-xs font-medium uppercase tracking-[0.04em] text-[#5E504C]">
          {title}
        </h2>
        <span className="text-xs text-[#84736D]">Fastest all-time record</span>
      </div>

      <ul className="divide-y divide-[#1B1414]/12 border-b border-[#1B1414]/12">
        {items.map((rec) => {
          const pres = CURVE_PRESENTATION[rec.curveId];
          const fast = rec.fastestRecord;
          const audit = fast ? auditState[fast.id] : undefined;

          return (
            <li
              key={rec.curveId}
              style={{ borderLeftColor: pres.accent }}
              className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-l-[3.5px] py-3.5 pl-3.5 pr-2 hover:bg-[#EBE3D5]/45 transition-colors"
            >
              <a
                href={`/curve/${rec.curveId}`}
                onClick={(e) => {
                  e.preventDefault();
                  onOpenCurve(rec.curveId);
                }}
                className="group min-w-0 flex-1"
              >
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  <span className="font-mono text-[15px] font-semibold text-[#1B1414] group-hover:text-[#6D2222] transition-colors">
                    {pres.curveName}
                  </span>
                  <span
                    style={{ color: pres.accent, backgroundColor: pres.tint }}
                    className="inline-flex items-center rounded-[2px] px-1.5 py-[1px] font-mono text-[11px] font-medium tabular"
                  >
                    {rec.bits}b
                  </span>
                </div>
                <p className="mt-0.5 text-xs text-[#5E504C]">
                  {rec.totalSolves > 0
                    ? `${pres.useCase} · ${formatSolveCount(rec.totalSolves)} verified`
                    : pres.useCase}
                </p>
              </a>

              {fast ? (
                <div className="flex flex-wrap items-center justify-between sm:justify-end gap-x-6 gap-y-2 shrink-0">
                  <div className="text-left sm:text-right">
                    <div className="font-mono text-sm font-medium text-[#6D2222] tabular">
                      {formatDurationMs(fast.solveMs)}
                      {fast.computeMs !== null && (
                        <span className="ml-2 text-xs font-normal text-[#84736D]">
                          ({formatDurationMs(fast.computeMs)} compute)
                        </span>
                      )}
                    </div>
                    <div className="font-mono text-xs text-[#1B1414]">
                      {fast.handle}{" "}
                      <span className="text-[#84736D]">
                        · {fast.utcDate} · #{fast.round}
                      </span>
                    </div>
                  </div>

                  <div className="inline-flex items-center gap-3 text-xs">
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
                        disabled={audit?.status === "checking" || !fast.beaconRandomnessHex}
                        onClick={() => void verifyEntry(fast)}
                        className="editorial-link text-[#5E504C] cursor-pointer disabled:opacity-40"
                      >
                        {audit?.status === "checking" ? "Checking…" : "Verify"}
                      </button>
                    )}

                    <a
                      href={proofBundleUrl(fast.id)}
                      download
                      title="Download self-contained offline verification bundle (.json)"
                      aria-label={`Download offline verification bundle for ${rec.displayName} record`}
                      className="text-[#84736D] hover:text-[#6D2222] transition-colors"
                    >
                      <Download className="h-3.5 w-3.5" />
                    </a>

                    <a
                      href={`/curve/${rec.curveId}`}
                      onClick={(e) => {
                        e.preventDefault();
                        onOpenCurve(rec.curveId);
                      }}
                      aria-label={`Open ${rec.displayName} leaderboard`}
                      className="text-[#84736D] hover:text-[#6D2222] transition-colors"
                    >
                      <ArrowRight className="h-3.5 w-3.5" />
                    </a>
                  </div>
                </div>
              ) : (
                <a
                  href={`/curve/${rec.curveId}`}
                  onClick={(e) => {
                    e.preventDefault();
                    onOpenCurve(rec.curveId);
                  }}
                  className="inline-flex items-center gap-2.5 text-sm text-[#84736D] hover:text-[#6D2222] shrink-0"
                >
                  <span>Unclaimed</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </a>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );

  return (
    <main className="mx-auto w-full max-w-[1060px] flex-1 px-5 pt-8 sm:px-8 space-y-12">
      {/* Header */}
      <section className="flex flex-col gap-5 md:flex-row md:items-end md:justify-between border-b border-[#1B1414]/15 pb-7">
        <div className="space-y-2.5 max-w-[60ch]">
          <button
            type="button"
            onClick={onNavigateArena}
            className="inline-flex items-center gap-1.5 text-xs text-[#5E504C] hover:text-[#6D2222] transition-colors cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Back to leaderboard</span>
          </button>
          <h1 className="font-display text-3xl sm:text-5xl font-semibold uppercase tracking-[0.015em] text-[#1B1414] leading-[1.03]">
            Hall of Fame
          </h1>
          <p className="text-[15px] leading-relaxed text-[#5E504C]">
            All-time fastest confirmed discrete-log breaks for every curve on <span className="font-mono text-xs text-[#1B1414]">ecdlp.live</span>, alongside inaugural first-ever breaks and top daily winners.
          </p>
        </div>

        {data && (
          <dl className="flex flex-wrap items-baseline gap-x-8 gap-y-3 shrink-0">
            <div>
              <dt className="text-[11px] uppercase tracking-[0.04em] text-[#84736D]">
                Curves broken
              </dt>
              <dd className="mt-0.5 font-mono text-lg font-medium tabular text-[#6D2222]">
                {data.totals.curvesEverBroken}/{data.totals.totalCurves}
              </dd>
            </div>
            <div>
              <dt className="text-[11px] uppercase tracking-[0.04em] text-[#84736D]">
                Verified breaks
              </dt>
              <dd className="mt-0.5 font-mono text-lg font-medium tabular text-[#1B1414]">
                {data.totals.totalVerifiedBreaks.toLocaleString("en-US")}
              </dd>
            </div>
            <div>
              <dt className="text-[11px] uppercase tracking-[0.04em] text-[#84736D]">
                Solvers
              </dt>
              <dd className="mt-0.5 font-mono text-lg font-medium tabular text-[#1B1414]">
                {data.totals.uniqueSolvers.toLocaleString("en-US")}
              </dd>
            </div>
          </dl>
        )}
      </section>

      {error && (
        <div className="border-t border-b border-[#A61C1C]/30 py-3.5 flex items-center justify-between gap-3 text-sm text-[#A61C1C]">
          <span>{error}</span>
          <Button variant="outline" size="sm" onClick={() => void load()}>
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Retry</span>
          </Button>
        </div>
      )}

      {loading && !data ? (
        <div className="space-y-4 py-6">
          {[0, 1, 2, 3, 4].map((n) => (
            <div
              key={n}
              className="h-14 border-b border-[#1B1414]/10 bg-[#EBE3D5]/35 animate-pulse"
            />
          ))}
        </div>
      ) : data ? (
        <>
          {/* Section 1: Fastest Record Holders per Curve (difficulty order + production line) */}
          <div className="space-y-10">
            {renderRecordRows("Above production line · warm-up, sprints & legacy", aboveRecords)}
            {renderRecordRows("Below production line · live internet cryptography", belowRecords)}
          </div>

          {/* Section 2: Top Daily Winners (Career Standings) */}
          <section className="space-y-4 pt-2">
            <div className="flex items-baseline justify-between border-b border-[#1B1414]/22 pb-2.5">
              <h2 className="text-xs font-medium uppercase tracking-[0.04em] text-[#5E504C]">
                Most daily wins
              </h2>
              <span className="text-xs text-[#84736D]">
                Ranked by 1st-place daily finishes
              </span>
            </div>

            {data.topSolvers.length === 0 ? (
              <p className="py-6 text-sm text-[#84736D]">No daily winners recorded yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-[#1B1414]/15 text-[11px] text-[#84736D]">
                      <th className="py-2 pr-3 font-normal">#</th>
                      <th className="py-2 px-3 font-normal">Handle</th>
                      <th className="py-2 px-3 font-normal">Daily wins</th>
                      <th className="py-2 px-3 font-normal">Verified breaks</th>
                      <th className="py-2 px-3 font-normal">Curves conquered</th>
                      <th className="py-2 pl-3 text-right font-normal">Fastest break</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1B1414]/10">
                    {data.topSolvers.map((s) => (
                      <tr key={s.handle} className="hover:bg-[#EBE3D5]/40">
                        <td className="py-3 pr-3 font-mono font-medium text-[#6D2222] tabular">
                          {s.rank}
                        </td>
                        <td className="py-3 px-3 font-mono font-medium text-[#1B1414]">
                          {s.handle}
                        </td>
                        <td className="py-3 px-3 font-mono font-medium text-[#1B1414] tabular">
                          {s.dailyWins}
                        </td>
                        <td className="py-3 px-3 font-mono text-[#5E504C] tabular">
                          {s.totalSolves}
                        </td>
                        <td className="py-3 px-3 font-mono text-[#5E504C]">
                          {s.curvesBroken.join(", ")}
                        </td>
                        <td className="py-3 pl-3 text-right font-mono text-[#1B1414] tabular whitespace-nowrap">
                          {formatDurationMs(s.fastestSolveMs)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* Section 3: Inaugural First-Ever Breaks */}
          {inauguralBreaks.length > 0 && (
            <section className="space-y-4 pt-2">
              <div className="flex items-baseline justify-between border-b border-[#1B1414]/22 pb-2.5">
                <h2 className="text-xs font-medium uppercase tracking-[0.04em] text-[#5E504C]">
                  Inaugural first-ever breaks
                </h2>
                <span className="text-xs text-[#84736D]">
                  First human in history to break each curve here
                </span>
              </div>

              <ul className="divide-y divide-[#1B1414]/10 border-b border-[#1B1414]/12">
                {inauguralBreaks.map((rec) => {
                  const first = rec.firstEverBreak!;
                  const pres = CURVE_PRESENTATION[rec.curveId];
                  return (
                    <li
                      key={rec.curveId}
                      className="flex flex-wrap items-baseline justify-between gap-3 py-3 text-xs"
                    >
                      <div className="flex items-baseline gap-2.5">
                        <span className="font-mono font-semibold text-[#1B1414]">
                          {pres.curveName}
                        </span>
                        <span className="text-[#84736D]">{pres.useCase}</span>
                      </div>
                      <div className="font-mono text-[#5E504C] tabular">
                        <strong className="font-medium text-[#1B1414]">{first.handle}</strong> ·{" "}
                        {first.utcDate} · round #{first.round} · {formatDurationMs(first.solveMs)}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
        </>
      ) : null}
    </main>
  );
}
