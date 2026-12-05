import { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  fetchDrandHistory,
  type DrandHistoryResponse,
  type HistoryChallengeItem,
  type HistoryDayItem,
} from "@/lib/api";
import { cn, formatDurationMs, formatSolveCount, middleTruncate } from "@/lib/format";
import { CURVE_PRESENTATION } from "@/lib/humanCopy";
import { verifyDrandQuicknetBeacon } from "@worker/crypto";
import { DIFFICULTY_ORDER, DRAND_QUICKNET, isBelowProductionLine, type CurveId } from "@worker/curves";

interface DrandHistoryPageProps {
  onNavigateArena: () => void;
  onOpenCurve: (curveId: CurveId, utcDate?: string) => void;
}

const DISPLAY_ORDER: readonly CurveId[] = DIFFICULTY_ORDER;

function formatShortTabLabel(id: CurveId): string {
  switch (id) {
    case "secp256k1":
      return "secp256k1";
    case "p256":
      return "P-256";
    case "ed25519":
      return "Ed25519";
    case "p384":
      return "P-384";
    case "p192":
      return "P-192";
    case "p160":
      return "P-160";
    case "secp112r1":
      return "secp112r1";
    case "ecdlp-36":
      return "ECDLP-36";
    case "ecdlp-52":
      return "ECDLP-52";
    case "ecdlp-64":
      return "ECDLP-64";
  }
}

export function DrandHistoryPage({
  onNavigateArena,
  onOpenCurve,
}: DrandHistoryPageProps) {
  const [meta, setMeta] = useState<Omit<DrandHistoryResponse, "days"> | null>(null);
  const [days, setDays] = useState<HistoryDayItem[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [loadingMore, setLoadingMore] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [curveFilter, setCurveFilter] = useState<CurveId | "all">("all");
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [blsChecks, setBlsChecks] = useState<
    Record<number, { status: "checking" | "valid" | "invalid"; ms?: number }>
  >({});
  const [verifyingAll, setVerifyingAll] = useState<boolean>(false);

  const loadInitial = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchDrandHistory();
      const { days: initialDays, ...rest } = res;
      setMeta(rest);
      setDays(initialDays);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load drand history");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadInitial();
  }, [loadInitial]);

  async function loadEarlierDays() {
    if (!meta?.nextEndDate || loadingMore) return;
    setLoadingMore(true);
    setError(null);
    try {
      const res = await fetchDrandHistory({ end: meta.nextEndDate, days: 7 });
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
      setError(err instanceof Error ? err.message : "Failed to load earlier drand days");
    } finally {
      setLoadingMore(false);
    }
  }

  function copyValue(key: string, text: string) {
    void navigator.clipboard.writeText(text);
    setCopiedKey(key);
    window.setTimeout(() => {
      setCopiedKey((curr) => (curr === key ? null : curr));
    }, 1500);
  }

  function verifySingleSeed(day: HistoryDayItem) {
    const round = day.beacon.round;
    setBlsChecks((prev) => ({ ...prev, [round]: { status: "checking" } }));
    // Yield a frame so checking state paints before BLS pairing executes
    window.setTimeout(() => {
      const t0 = performance.now();
      const ok = verifyDrandQuicknetBeacon(
        round,
        day.beacon.randomnessHex,
        day.beacon.signatureHex
      );
      const ms = Math.max(1, Math.round(performance.now() - t0));
      setBlsChecks((prev) => ({
        ...prev,
        [round]: { status: ok ? "valid" : "invalid", ms },
      }));
    }, 16);
  }

  async function verifyAllSeeds() {
    if (days.length === 0 || verifyingAll) return;
    setVerifyingAll(true);
    for (const day of days) {
      const round = day.beacon.round;
      setBlsChecks((prev) => ({ ...prev, [round]: { status: "checking" } }));
      await new Promise((r) => window.setTimeout(r, 16));
      const t0 = performance.now();
      const ok = verifyDrandQuicknetBeacon(
        round,
        day.beacon.randomnessHex,
        day.beacon.signatureHex
      );
      const ms = Math.max(1, Math.round(performance.now() - t0));
      setBlsChecks((prev) => ({
        ...prev,
        [round]: { status: ok ? "valid" : "invalid", ms },
      }));
    }
    setVerifyingAll(false);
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

  function orderedChallenges(items: HistoryChallengeItem[]): HistoryChallengeItem[] {
    const byId = new Map(items.map((c) => [c.curveId, c]));
    const ordered = DISPLAY_ORDER.map((id) => byId.get(id)).filter(
      (c): c is HistoryChallengeItem => Boolean(c)
    );
    if (curveFilter === "all") return ordered;
    return ordered.filter((c) => c.curveId === curveFilter);
  }

  return (
    <main className="mx-auto w-full max-w-[1060px] flex-1 px-5 pt-8 sm:px-8 space-y-10">
      {/* Header */}
      <section className="flex flex-col gap-6 md:flex-row md:items-end md:justify-between border-b border-[#1B1414]/15 pb-7">
        <div className="space-y-2.5 max-w-[64ch]">
          <button
            type="button"
            onClick={onNavigateArena}
            className="inline-flex items-center gap-1.5 text-xs text-[#5E504C] hover:text-[#6D2222] transition-colors cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Back to leaderboard</span>
          </button>
          <h1 className="font-display text-3xl sm:text-5xl font-semibold uppercase tracking-[0.015em] text-[#1B1414] leading-[1.03]">
            drand History &amp; h2c Challenges
          </h1>
          <p className="text-[15px] leading-relaxed text-[#5E504C]">
            Every daily 00:00 UTC League of Entropy{" "}
            <span className="font-mono text-xs text-[#1B1414]">drand quicknet</span>{" "}
            seed back to launch announcement (
            <span className="font-mono text-xs text-[#1B1414]">
              {meta?.announcementDate ?? DRAND_QUICKNET.announcementDate}
            </span>
            ), paired with all 10 Nothing-Up-My-Sleeve hash-to-curve public key targets. Any past day remains open for verification and submission.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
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
                  ? `All ${days.length} seeds BLS-verified`
                  : "Verify all seeds in browser"}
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

      {/* Chain anchor summary + Curve filter tabs */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2 text-xs text-[#5E504C]">
          <div className="font-mono text-[11px] text-[#84736D]">
            quicknet chain{" "}
            <span className="text-[#1B1414]">
              {DRAND_QUICKNET.chainHash.slice(0, 18)}…
            </span>{" "}
            · BLS12-381 G1/G2 · 3s period
          </div>
          {days.length > 0 && (
            <div className="font-mono text-[11px] text-[#5E504C] tabular">
              Showing {days.length} {days.length === 1 ? "day" : "days"} (
              {days[0].utcDate} → {days[days.length - 1].utcDate})
            </div>
          )}
        </div>

        <div
          role="tablist"
          aria-label="Filter challenges by curve"
          className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-[#1B1414]/15 pb-3 text-xs"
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
            All 10 curves
          </button>
          {DISPLAY_ORDER.map((id) => (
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
              {formatShortTabLabel(id)}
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
        <div className="space-y-6 py-4">
          {[0, 1, 2].map((n) => (
            <div
              key={n}
              className="h-44 border-b border-[#1B1414]/10 bg-[#EBE3D5]/30 animate-pulse"
            />
          ))}
        </div>
      ) : (
        <div className="space-y-14">
          {days.map((day) => {
            const check = blsChecks[day.beacon.round];
            const filtered = orderedChallenges(day.challenges);
            const isToday = day.utcDate === meta?.todayDate;

            return (
              <article
                key={day.utcDate}
                aria-labelledby={`day-${day.utcDate}`}
                className="space-y-3"
              >
                {/* Day Header */}
                <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-2 border-b border-[#1B1414]/25 pb-2.5">
                  <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                    <h2
                      id={`day-${day.utcDate}`}
                      className="font-display text-xl sm:text-2xl font-semibold uppercase tracking-[0.02em] text-[#1B1414] tabular"
                    >
                      {day.utcDate}{" "}
                      <span className="font-mono text-xs font-normal text-[#84736D] lowercase">
                        00:00 utc
                      </span>
                    </h2>
                    <span className="font-mono text-xs text-[#6D2222] tabular">
                      round #{day.beacon.round.toLocaleString("en-US")}
                    </span>
                    {isToday && (
                      <span className="font-mono text-[11px] uppercase tracking-[0.05em] text-[#27543E]">
                        · active today
                      </span>
                    )}
                    {day.isAnnouncementDay && (
                      <span className="font-mono text-[11px] uppercase tracking-[0.05em] text-[#6D2222]">
                        · announcement day
                      </span>
                    )}
                    {day.isPreAnnouncement && (
                      <span className="font-mono text-[11px] uppercase tracking-[0.05em] text-[#84736D]">
                        · pre-announcement archive
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
                    <span className="font-mono text-[#5E504C] tabular">
                      {day.totalBreaks > 0
                        ? formatSolveCount(day.totalBreaks)
                        : "0 breaks"}
                    </span>

                    {check?.status === "valid" ? (
                      <span className="inline-flex items-center gap-1 font-mono text-[11px] text-[#27543E] tabular">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        BLS12-381 verified ({check.ms}ms)
                      </span>
                    ) : check?.status === "invalid" ? (
                      <span className="inline-flex items-center gap-1 font-mono text-[11px] text-[#A61C1C]">
                        <AlertCircle className="h-3.5 w-3.5" />
                        BLS mismatch
                      </span>
                    ) : (
                      <button
                        type="button"
                        disabled={check?.status === "checking"}
                        onClick={() => verifySingleSeed(day)}
                        className="editorial-link text-[#6D2222] cursor-pointer disabled:opacity-50"
                      >
                        {check?.status === "checking" ? "Checking BLS…" : "Verify BLS in browser"}
                      </button>
                    )}

                    <a
                      href={`${DRAND_QUICKNET.endpoints[0]}/public/${day.beacon.round}`}
                      target="_blank"
                      rel="noreferrer"
                      title="Inspect raw beacon directly on api.drand.sh"
                      className="inline-flex items-center gap-1 text-[#84736D] hover:text-[#1B1414] transition-colors"
                    >
                      <span>drand.sh</span>
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  </div>
                </div>

                {/* Seed & BLS Signature Ledger Strip */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 bg-[#FAF7F1] border-b border-[#1B1414]/10 px-3.5 py-3 text-[11px] font-mono">
                  <div className="flex items-center justify-between gap-2 min-w-0">
                    <div className="min-w-0 truncate">
                      <span className="text-[#84736D] mr-2">seed (32B):</span>
                      <span
                        title={day.beacon.randomnessHex}
                        className="text-[#1B1414]"
                      >
                        {middleTruncate(day.beacon.randomnessHex, 18, 16)}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        copyValue(`seed-${day.utcDate}`, day.beacon.randomnessHex)
                      }
                      aria-label={`Copy drand randomness for ${day.utcDate}`}
                      className="inline-flex items-center gap-1 text-[#5E504C] hover:text-[#6D2222] shrink-0 cursor-pointer"
                    >
                      {copiedKey === `seed-${day.utcDate}` ? (
                        <>
                          <Check className="h-3 w-3 text-[#27543E]" />
                          <span className="text-[#27543E]">Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3 w-3" />
                          <span>Copy</span>
                        </>
                      )}
                    </button>
                  </div>

                  <div className="flex items-center justify-between gap-2 min-w-0">
                    <div className="min-w-0 truncate">
                      <span className="text-[#84736D] mr-2">bls12-381 sig:</span>
                      <span
                        title={day.beacon.signatureHex}
                        className="text-[#5E504C]"
                      >
                        {middleTruncate(day.beacon.signatureHex, 16, 14)}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        copyValue(`sig-${day.utcDate}`, day.beacon.signatureHex)
                      }
                      aria-label={`Copy BLS12-381 signature for ${day.utcDate}`}
                      className="inline-flex items-center gap-1 text-[#5E504C] hover:text-[#6D2222] shrink-0 cursor-pointer"
                    >
                      {copiedKey === `sig-${day.utcDate}` ? (
                        <>
                          <Check className="h-3 w-3 text-[#27543E]" />
                          <span className="text-[#27543E]">Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3 w-3" />
                          <span>Copy</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>

                {/* h2c-Derived Public Key Challenges Table */}
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-[#1B1414]/12 text-[11px] text-[#84736D]">
                        <th className="py-2 pr-3 font-normal">Curve</th>
                        <th className="py-2 px-2.5 font-normal">ctr</th>
                        <th className="py-2 px-3 font-normal">
                          h2c-derived public key Q (compressed)
                        </th>
                        <th className="py-2 px-3 font-normal text-right">
                          Round status
                        </th>
                        <th className="py-2 pl-3 font-normal text-right">
                          Challenge
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#1B1414]/10 border-b border-[#1B1414]/12">
                      {filtered.map((ch, idx) => {
                        const pres = CURVE_PRESENTATION[ch.curveId];
                        const pkKey = `pk-${day.utcDate}-${ch.curveId}`;
                        const uKey = `u-${day.utcDate}-${ch.curveId}`;
                        const showProdDivider =
                          curveFilter === "all" &&
                          idx > 0 &&
                          isBelowProductionLine(ch.curveId) &&
                          !isBelowProductionLine(filtered[idx - 1].curveId);
                        return (
                          <tr
                            key={ch.curveId}
                            style={{ borderLeftColor: pres.accent }}
                            className={cn(
                              "border-l-[3px] hover:bg-[#EBE3D5]/40 transition-colors",
                              showProdDivider && "border-t-2 border-t-[#A61C24]/70"
                            )}
                          >
                            <td className="py-2.5 pl-2.5 pr-3 whitespace-nowrap">
                              <span className="font-mono font-semibold text-[#1B1414]">
                                {pres.curveName}
                              </span>{" "}
                              <span
                                style={{ color: pres.accent, backgroundColor: pres.tint }}
                                className="inline-flex rounded-[2px] px-1 font-mono text-[10px] tabular"
                              >
                                {ch.bits}b
                              </span>
                            </td>

                            <td className="py-2.5 px-2.5 font-mono text-[11px] text-[#84736D] tabular whitespace-nowrap">
                              {ch.publicKey.counter}
                            </td>

                            <td className="py-2.5 px-3 font-mono text-[11px] text-[#1B1414]">
                              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
                                <span
                                  title={ch.publicKey.compressedHex}
                                  className="tabular"
                                >
                                  {middleTruncate(ch.publicKey.compressedHex, 14, 12)}
                                </span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    copyValue(pkKey, ch.publicKey.compressedHex)
                                  }
                                  aria-label={`Copy ${ch.displayName} public key for ${day.utcDate}`}
                                  className="inline-flex items-center gap-0.5 text-[#84736D] hover:text-[#6D2222] cursor-pointer"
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
                                    onClick={() =>
                                      copyValue(uKey, ch.publicKey.x25519UHex!)
                                    }
                                    title={`X25519 Montgomery u: ${ch.publicKey.x25519UHex}`}
                                    className="text-[10px] text-[#84736D] hover:text-[#6D2222] cursor-pointer"
                                  >
                                    {copiedKey === uKey ? "X25519 u copied" : "copy X25519 u"}
                                  </button>
                                )}
                              </div>
                            </td>

                            <td className="py-2.5 px-3 text-right whitespace-nowrap tabular">
                              {ch.solveCount > 0 && ch.fastestSolveMs !== null ? (
                                <span className="inline-flex items-center justify-end gap-1.5 font-mono text-[11px] text-[#1B1414]">
                                  <span className="h-1.5 w-1.5 rounded-full bg-[#27543E]" />
                                  <span>{formatDurationMs(ch.fastestSolveMs)}</span>
                                  {ch.firstBloodHandle && (
                                    <span className="text-[#84736D]">
                                      · {ch.firstBloodHandle}
                                    </span>
                                  )}
                                </span>
                              ) : (
                                <span className="font-mono text-[11px] text-[#84736D]">
                                  —
                                </span>
                              )}
                            </td>

                            <td className="py-2.5 pl-3 text-right whitespace-nowrap">
                              <a
                                href={`/curve/${ch.curveId}?date=${day.utcDate}`}
                                onClick={(e) => {
                                  e.preventDefault();
                                  onOpenCurve(ch.curveId, day.utcDate);
                                }}
                                className="inline-flex items-center gap-1 text-[#6D2222] hover:underline font-medium"
                              >
                                <span>Open</span>
                                <ArrowRight className="h-3 w-3" />
                              </a>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </article>
            );
          })}

          {/* Load earlier pre-announcement days */}
          {meta && (
            <section className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-t border-[#1B1414]/15 pt-6 text-xs text-[#5E504C]">
              <div>
                drand quicknet genesis archive runs back to{" "}
                <span className="font-mono text-[#1B1414]">{meta.minContestDate}</span>.
                {meta.hasMore && meta.nextEndDate && (
                  <>
                    {" "}
                    Next batch starts at{" "}
                    <span className="font-mono text-[#1B1414]">{meta.nextEndDate}</span>.
                  </>
                )}
              </div>

              {meta.hasMore ? (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={loadingMore}
                  onClick={() => void loadEarlierDays()}
                >
                  {loadingMore ? (
                    <>
                      <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                      <span>Fetching earlier drand beacons…</span>
                    </>
                  ) : (
                    <span>Load 7 earlier pre-announcement days</span>
                  )}
                </Button>
              ) : (
                <span className="font-mono text-[11px] text-[#84736D]">
                  Reached drand quicknet genesis ({meta.minContestDate})
                </span>
              )}
            </section>
          )}
        </div>
      )}
    </main>
  );
}
