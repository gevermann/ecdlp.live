import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  ExternalLink,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  ApiError,
  fetchDrandHistory,
  type BreachedCanaryAlert,
  type DrandHistoryResponse,
  type HistoryChallengeItem,
  type HistoryDayItem,
} from "@/lib/api";
import { cn, formatDurationMs, formatSolveCount, middleTruncate } from "@/lib/format";
import { CURVE_PRESENTATION } from "@/lib/humanCopy";
import { useCopyFeedback } from "@/lib/useCopyFeedback";
import {
  ALL_CURVES,
  DRAND_QUICKNET,
  getCurveMeta,
  isBelowProductionLine,
  PAIRING_CURVES,
  PRIME_CURVES,
  type CurveId,
  type CurveTrack,
} from "@worker/curves";

interface DrandHistoryPageProps {
  onBreachedCanaries?: (breaches: BreachedCanaryAlert[]) => void;
}

const DISPLAY_ORDER: readonly CurveId[] = ALL_CURVES.map((c) => c.id);

export function DrandHistoryPage({ onBreachedCanaries }: DrandHistoryPageProps) {
  const [meta, setMeta] = useState<Omit<DrandHistoryResponse, "days"> | null>(null);
  const [days, setDays] = useState<HistoryDayItem[]>([]);
  const [expandedDays, setExpandedDays] = useState<Record<string, boolean>>({});
  const [loading, setLoading] = useState<boolean>(true);
  const [loadingMore, setLoadingMore] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [trackFilter, setTrackFilter] = useState<"all" | CurveTrack>("all");
  const [curveFilter, setCurveFilter] = useState<CurveId | "all">("all");
  const { copiedKey, copy } = useCopyFeedback(1500);
  const [blsChecks, setBlsChecks] = useState<
    Record<number, { status: "checking" | "valid" | "invalid"; ms?: number }>
  >({});
  const [verifyingAll, setVerifyingAll] = useState<boolean>(false);
  const cancelledRef = useRef(false);

  useEffect(() => {
    cancelledRef.current = false;
    return () => {
      cancelledRef.current = true;
    };
  }, []);

  const loadInitial = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true);
      setError(null);
      try {
        const res = await fetchDrandHistory(undefined, signal);
        if (signal?.aborted) return;
        const { days: initialDays, ...rest } = res;
        setMeta(rest);
        setDays(initialDays);
        if (initialDays.length > 0) {
          setExpandedDays({ [initialDays[0].utcDate]: true });
        }
        onBreachedCanaries?.(res.breachedCanaries ?? []);
      } catch (err) {
        if (signal?.aborted) return;
        setError(err instanceof Error ? err.message : "Failed to load drand history");
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [onBreachedCanaries]
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadInitial(controller.signal);
    return () => controller.abort();
  }, [loadInitial]);

  async function loadEarlierDays() {
    if (!meta?.nextEndDate || loadingMore) return;
    setLoadingMore(true);
    setError(null);
    try {
      let res: DrandHistoryResponse;
      try {
        res = await fetchDrandHistory({ end: meta.nextEndDate, days: 3 });
      } catch (firstErr) {
        if (firstErr instanceof ApiError && firstErr.status === 429) {
          res = await fetchDrandHistory({ end: meta.nextEndDate, days: 2 });
        } else {
          throw firstErr;
        }
      }
      if (cancelledRef.current) return;
      const { days: olderDays, ...rest } = res;
      setMeta(rest);
      setDays((prev) => {
        const seen = new Set(prev.map((d) => d.utcDate));
        const merged = [...prev];
        for (const d of olderDays) {
          if (!seen.has(d.utcDate)) merged.push(d);
        }
        return merged;
      });
    } catch (err) {
      if (!cancelledRef.current) {
        setError(err instanceof Error ? err.message : "Failed to load earlier drand days");
      }
    } finally {
      if (!cancelledRef.current) setLoadingMore(false);
    }
  }

  function toggleDay(utcDate: string) {
    setExpandedDays((prev) => ({ ...prev, [utcDate]: !prev[utcDate] }));
  }

  async function verifySingleSeed(day: HistoryDayItem) {
    const round = day.beacon.round;
    setBlsChecks((prev) => ({ ...prev, [round]: { status: "checking" } }));
    try {
      const { verifyDrandQuicknetBeacon } = await import("@worker/drandVerify");
      await new Promise((r) => window.setTimeout(r, 16));
      if (cancelledRef.current) return;
      const t0 = performance.now();
      const ok = verifyDrandQuicknetBeacon(
        round,
        day.beacon.randomnessHex,
        day.beacon.signatureHex
      );
      const ms = Math.max(1, Math.round(performance.now() - t0));
      if (cancelledRef.current) return;
      setBlsChecks((prev) => ({
        ...prev,
        [round]: { status: ok ? "valid" : "invalid", ms },
      }));
    } catch {
      if (!cancelledRef.current) {
        setBlsChecks((prev) => ({ ...prev, [round]: { status: "invalid" } }));
      }
    }
  }

  async function verifyAllSeeds() {
    if (days.length === 0 || verifyingAll) return;
    setVerifyingAll(true);
    try {
      const { verifyDrandQuicknetBeacon } = await import("@worker/drandVerify");
      for (const day of days) {
        if (cancelledRef.current) break;
        const round = day.beacon.round;
        setBlsChecks((prev) => ({ ...prev, [round]: { status: "checking" } }));
        await new Promise((r) => window.setTimeout(r, 16));
        if (cancelledRef.current) break;
        const t0 = performance.now();
        const ok = verifyDrandQuicknetBeacon(
          round,
          day.beacon.randomnessHex,
          day.beacon.signatureHex
        );
        const ms = Math.max(1, Math.round(performance.now() - t0));
        if (cancelledRef.current) break;
        setBlsChecks((prev) => ({
          ...prev,
          [round]: { status: ok ? "valid" : "invalid", ms },
        }));
      }
    } finally {
      if (!cancelledRef.current) setVerifyingAll(false);
    }
  }

  function exportJson() {
    if (!meta || days.length === 0) return;
    const payload = {
      schema: "ecdlp.live/drand-history-export/v1",
      exportedAtUtc: new Date().toISOString(),
      announcementDate: meta.announcementDate,
      drand: {
        network: "quicknet",
        scheme: "bls-unchained-g1-rfc9380",
        chainHash: meta.chainHash,
        groupPublicKeyHex: meta.groupPublicKeyHex,
      },
      days,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: "application/json;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `ecdlp-drand-history-${days[0].utcDate}-to-${days[days.length - 1].utcDate}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const verifiedCount = days.filter(
    (d) => blsChecks[d.beacon.round]?.status === "valid"
  ).length;

  const visibleCurveIds: readonly CurveId[] = (
    trackFilter === "prime"
      ? PRIME_CURVES
      : trackFilter === "pairing"
        ? PAIRING_CURVES
        : ALL_CURVES
  ).map((c) => c.id);

  function selectTrackFilter(next: "all" | CurveTrack) {
    setTrackFilter(next);
    if (
      curveFilter !== "all" &&
      next !== "all" &&
      getCurveMeta(curveFilter).track !== next
    ) {
      setCurveFilter("all");
    }
  }

  function orderedChallenges(items: HistoryChallengeItem[]): HistoryChallengeItem[] {
    const byId = new Map(items.map((c) => [c.curveId, c]));
    const ordered = visibleCurveIds
      .map((id) => byId.get(id))
      .filter((c): c is HistoryChallengeItem => Boolean(c));
    if (curveFilter === "all") return ordered;
    return ordered.filter((c) => c.curveId === curveFilter);
  }

  return (
    <main className="mx-auto w-full max-w-[920px] flex-1 px-5 pt-8 sm:px-8 space-y-8">
      {/* Header */}
      <section className="flex flex-col gap-5 md:flex-row md:items-end md:justify-between border-b border-[#1B1414]/15 pb-6">
        <div className="space-y-2 max-w-[58ch]">
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 text-xs text-[#5E504C] hover:text-[#6D2222] transition-colors"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Back to leaderboard</span>
          </Link>
          <h1 className="text-2xl sm:text-[32px] font-semibold tracking-[-0.025em] text-[#1B1414] leading-[1.15]">
            drand History
          </h1>
          <p className="text-sm leading-relaxed text-[#5E504C]">
            Daily 00:00 UTC drand seeds and derived public keys across all {DISPLAY_ORDER.length} curves.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Button
            variant="primary"
            size="sm"
            disabled={loading || days.length === 0 || verifyingAll}
            onClick={() => void verifyAllSeeds()}
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            <span>
              {verifyingAll
                ? `Verifying (${verifiedCount}/${days.length})…`
                : verifiedCount === days.length && days.length > 0
                  ? `All ${days.length} verified`
                  : "Verify all BLS"}
            </span>
          </Button>

          <Button
            variant="outline"
            size="sm"
            disabled={loading || days.length === 0}
            onClick={exportJson}
          >
            <Download className="h-3.5 w-3.5" />
            <span>Export JSON</span>
          </Button>
        </div>
      </section>

      {/* Track + Curve filter tabs */}
      <section className="space-y-2.5 border-b border-[#1B1414]/15 pb-3">
        <div
          role="tablist"
          aria-label="Filter challenges by track"
          className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs"
        >
          {(
            [
              { id: "all", label: `All tracks (${ALL_CURVES.length})` },
              { id: "prime", label: `Prime curves (${PRIME_CURVES.length})` },
              { id: "pairing", label: `Pairing-friendly (${PAIRING_CURVES.length})` },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={trackFilter === t.id}
              onClick={() => selectTrackFilter(t.id)}
              className={cn(
                "pb-0.5 transition-colors cursor-pointer",
                trackFilter === t.id
                  ? "font-semibold text-[#1B1414] underline underline-offset-4 decoration-[#6D2222]"
                  : "text-[#5E504C] hover:text-[#1B1414]"
              )}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div
          role="tablist"
          aria-label="Filter challenges by curve"
          className="flex flex-wrap items-center gap-x-3.5 gap-y-1.5 text-xs"
        >
          <button
            type="button"
            role="tab"
            aria-selected={curveFilter === "all"}
            onClick={() => setCurveFilter("all")}
            className={cn(
              "pb-0.5 transition-colors cursor-pointer",
              curveFilter === "all"
                ? "font-medium text-[#6D2222] underline underline-offset-4 decoration-[#6D2222]"
                : "text-[#5E504C] hover:text-[#1B1414]"
            )}
          >
            All ({visibleCurveIds.length})
          </button>
          {visibleCurveIds.map((id) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={curveFilter === id}
              onClick={() => setCurveFilter(id)}
              className={cn(
                "pb-0.5 font-mono transition-colors cursor-pointer",
                curveFilter === id
                  ? "font-medium text-[#6D2222] underline underline-offset-4 decoration-[#6D2222]"
                  : "text-[#5E504C] hover:text-[#1B1414]"
              )}
            >
              {CURVE_PRESENTATION[id].curveName}
            </button>
          ))}
        </div>
      </section>

      {error && (
        <div className="border-t border-b border-[#A61C1C]/30 py-3.5 flex items-center justify-between gap-3 text-sm text-[#A61C1C]">
          <span>{error}</span>
          <Button variant="outline" size="sm" onClick={() => void loadInitial()}>
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Retry</span>
          </Button>
        </div>
      )}

      {loading && days.length === 0 ? (
        <div className="space-y-3 py-4">
          {[0, 1, 2].map((n) => (
            <div
              key={n}
              className="h-14 border-b border-[#1B1414]/10 bg-[#EBE3D5]/30 animate-pulse"
            />
          ))}
        </div>
      ) : (
        <div className="divide-y divide-[#1B1414]/15 border-b border-[#1B1414]/15">
          {days.map((day) => {
            const check = blsChecks[day.beacon.round];
            const filtered = orderedChallenges(day.challenges);
            const isToday = day.utcDate === meta?.todayDate;
            const isOpen = curveFilter !== "all" || Boolean(expandedDays[day.utcDate]);

            return (
              <article key={day.utcDate} aria-labelledby={`day-${day.utcDate}`} className="py-3.5">
                {/* Compact Accordion Day Header */}
                <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => toggleDay(day.utcDate)}
                    className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-left cursor-pointer group"
                  >
                    {isOpen ? (
                      <ChevronDown className="h-4 w-4 text-[#6D5D57] group-hover:text-[#6D2222]" />
                    ) : (
                      <ChevronRight className="h-4 w-4 text-[#6D5D57] group-hover:text-[#6D2222]" />
                    )}
                    <h2
                      id={`day-${day.utcDate}`}
                      className="font-mono text-base font-semibold text-[#1B1414] group-hover:text-[#6D2222] transition-colors tabular"
                    >
                      {day.utcDate}
                    </h2>
                    <span className="font-mono text-xs text-[#6D2222] tabular">
                      #{day.beacon.round.toLocaleString("en-US")}
                    </span>
                    {isToday && (
                      <span className="font-mono text-[11px] text-[#27543E]">· today</span>
                    )}
                    {day.isAnnouncementDay && (
                      <span className="font-mono text-[11px] text-[#6D2222]">· launch</span>
                    )}
                    {day.isPreAnnouncement && (
                      <span className="font-mono text-[11px] text-[#6D5D57]">· archive</span>
                    )}
                  </button>

                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
                    <span className="font-mono text-[#5E504C] tabular">
                      {day.totalBreaks > 0 ? formatSolveCount(day.totalBreaks) : "0 breaks"}
                    </span>

                    {check?.status === "valid" ? (
                      <span className="inline-flex items-center gap-1 font-mono text-[11px] text-[#27543E] tabular">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        BLS OK ({check.ms}ms)
                      </span>
                    ) : check?.status === "invalid" ? (
                      <span className="inline-flex items-center gap-1 font-mono text-[11px] text-[#A61C1C]">
                        <AlertCircle className="h-3.5 w-3.5" />
                        Mismatch
                      </span>
                    ) : (
                      <button
                        type="button"
                        disabled={check?.status === "checking"}
                        onClick={() => void verifySingleSeed(day)}
                        className="editorial-link text-[#6D2222] cursor-pointer disabled:opacity-50"
                      >
                        {check?.status === "checking" ? "Checking…" : "Verify BLS"}
                      </button>
                    )}

                    <a
                      href={`${DRAND_QUICKNET.endpoints[0]}/public/${day.beacon.round}`}
                      target="_blank"
                      rel="noreferrer"
                      title="Inspect raw beacon on api.drand.sh"
                      className="inline-flex items-center gap-1 text-[#6D5D57] hover:text-[#1B1414] transition-colors"
                    >
                      <span>drand.sh</span>
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  </div>
                </div>

                {/* Expanded Day Body */}
                {isOpen && (
                  <div className="animate-reveal mt-3 space-y-3 pl-0 sm:pl-6">
                    {/* Seed & BLS Signature Strip */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 bg-[#FAF7F1] border-y border-[#1B1414]/10 px-3 py-2.5 text-[11px] font-mono">
                      <div className="flex items-center justify-between gap-2 min-w-0">
                        <div className="min-w-0 truncate">
                          <span className="text-[#6D5D57] mr-2">seed:</span>
                          <span title={day.beacon.randomnessHex} className="text-[#1B1414]">
                            {middleTruncate(day.beacon.randomnessHex, 16, 14)}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => copy(`seed-${day.utcDate}`, day.beacon.randomnessHex)}
                          aria-label={`Copy drand randomness for ${day.utcDate}`}
                          className="inline-flex items-center gap-1 text-[#5E504C] hover:text-[#6D2222] shrink-0 cursor-pointer"
                        >
                          {copiedKey === `seed-${day.utcDate}` ? (
                            <Check className="h-3 w-3 text-[#27543E]" />
                          ) : (
                            <Copy className="h-3 w-3" />
                          )}
                        </button>
                      </div>

                      <div className="flex items-center justify-between gap-2 min-w-0">
                        <div className="min-w-0 truncate">
                          <span className="text-[#6D5D57] mr-2">bls sig:</span>
                          <span title={day.beacon.signatureHex} className="text-[#5E504C]">
                            {middleTruncate(day.beacon.signatureHex, 14, 12)}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => copy(`sig-${day.utcDate}`, day.beacon.signatureHex)}
                          aria-label={`Copy BLS12-381 signature for ${day.utcDate}`}
                          className="inline-flex items-center gap-1 text-[#5E504C] hover:text-[#6D2222] shrink-0 cursor-pointer"
                        >
                          {copiedKey === `sig-${day.utcDate}` ? (
                            <Check className="h-3 w-3 text-[#27543E]" />
                          ) : (
                            <Copy className="h-3 w-3" />
                          )}
                        </button>
                      </div>
                    </div>

                    {/* Derived Public Key Table */}
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="border-b border-[#1B1414]/12 text-[11px] text-[#6D5D57]">
                            <th className="py-1.5 pr-3 font-normal">Curve</th>
                            <th className="py-1.5 px-3 font-normal">Public key Q</th>
                            <th className="py-1.5 px-3 font-normal text-right">Fastest</th>
                            <th className="py-1.5 pl-3 font-normal text-right" />
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#1B1414]/8">
                          {filtered.map((ch, idx) => {
                            const pres = CURVE_PRESENTATION[ch.curveId];
                            const pkKey = `pk-${day.utcDate}-${ch.curveId}`;
                            const uKey = `u-${day.utcDate}-${ch.curveId}`;
                            const showProdDivider =
                              curveFilter === "all" &&
                              idx > 0 &&
                              getCurveMeta(ch.curveId).track ===
                                getCurveMeta(filtered[idx - 1].curveId).track &&
                              isBelowProductionLine(ch.curveId) &&
                              !isBelowProductionLine(filtered[idx - 1].curveId);
                            return (
                              <tr
                                key={ch.curveId}
                                className={cn(
                                  "hover:bg-[#EBE3D5]/40 transition-colors",
                                  showProdDivider && "border-t-2 border-dashed border-t-[#A61C24]/70"
                                )}
                              >
                                <td className="py-2 pr-3 whitespace-nowrap">
                                  <span className="inline-flex items-center gap-2 font-mono font-semibold text-[#1B1414]">
                                    <span
                                      aria-hidden="true"
                                      style={{ backgroundColor: pres.accent }}
                                      className="h-2 w-2 rounded-full shrink-0"
                                    />
                                    <span>{pres.curveName}</span>
                                  </span>
                                </td>

                                <td className="py-2 px-3 font-mono text-[11px] text-[#1B1414]">
                                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                                    <span title={ch.publicKey.compressedHex} className="tabular">
                                      {middleTruncate(ch.publicKey.compressedHex, 18, 14)}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() => copy(pkKey, ch.publicKey.compressedHex)}
                                      aria-label={`Copy ${ch.displayName} public key for ${day.utcDate}`}
                                      className="inline-flex items-center text-[#6D5D57] hover:text-[#6D2222] cursor-pointer"
                                    >
                                      {copiedKey === pkKey ? (
                                        <Check className="h-3 w-3 text-[#27543E]" />
                                      ) : (
                                        <Copy className="h-3 w-3" />
                                      )}
                                    </button>
                                    {ch.publicKey.x25519UHex && (
                                      <button
                                        type="button"
                                        onClick={() => copy(uKey, ch.publicKey.x25519UHex!)}
                                        title={`X25519 Montgomery u (RFC 7748 §4.1): ${ch.publicKey.x25519UHex}`}
                                        className="text-[10px] text-[#6D5D57] hover:text-[#6D2222] cursor-pointer"
                                      >
                                        {copiedKey === uKey ? "u copied" : "X25519 u"}
                                      </button>
                                    )}
                                  </div>
                                </td>

                                <td className="py-2 px-3 text-right whitespace-nowrap tabular">
                                  {ch.solveCount > 0 && ch.fastestSolveMs !== null ? (
                                    <span className="inline-flex items-center justify-end gap-1.5 font-mono text-[11px] text-[#1B1414]">
                                      <span className="h-1.5 w-1.5 rounded-full bg-[#27543E]" />
                                      <span>{formatDurationMs(ch.fastestSolveMs)}</span>
                                      {ch.firstBloodHandle && (
                                        <span className="text-[#6D5D57]">· {ch.firstBloodHandle}</span>
                                      )}
                                    </span>
                                  ) : (
                                    <span className="font-mono text-[11px] text-[#6D5D57]">—</span>
                                  )}
                                </td>

                                <td className="py-2 pl-3 text-right whitespace-nowrap">
                                  <Link
                                    to={`/curve/${ch.curveId}?date=${day.utcDate}`}
                                    className="inline-flex items-center gap-1 text-[#6D2222] hover:underline font-medium"
                                  >
                                    <span>Open</span>
                                    <ArrowRight className="h-3 w-3" />
                                  </Link>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      {/* Load earlier days when archive extends further back */}
      {meta?.hasMore && (
        <section className="flex justify-end pt-2">
          <Button
            variant="outline"
            size="sm"
            disabled={loadingMore}
            onClick={() => void loadEarlierDays()}
          >
            {loadingMore ? (
              <>
                <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                <span>Fetching earlier days…</span>
              </>
            ) : (
              <span>Load 7 earlier days</span>
            )}
          </Button>
        </section>
      )}
    </main>
  );
}
