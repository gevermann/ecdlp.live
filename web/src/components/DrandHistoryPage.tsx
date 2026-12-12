import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  ExternalLink,
  RefreshCw,
  ShieldCheck,
  X,
} from "@/components/icons";
import { Button } from "@/components/ui/button";
import { CurveGlyph } from "@/components/CurveGlyph";
import { HallOfFameScalingChart } from "@/components/HallOfFameScalingChart";
import { ProductionUseLineRule } from "@/components/ProductionUseLineRule";
import { isStagingEnvironment } from "@/components/StagingBanner";
import {
  ApiError,
  fetchDrandHistory,
  fetchHallOfFame,
  type BreachedCanaryAlert,
  type BreachedSpecialKeyAlert,
  type DrandHistoryResponse,
  type HallOfFameCurveRecord,
  type HallOfFameResponse,
  type HistoryChallengeItem,
  type HistoryDayItem,
} from "@/lib/api";
import {
  cn,
  formatDurationMs,
  formatReadableUtcDate,
  formatSolveCount,
  middleTruncate,
} from "@/lib/format";
import { CURVE_PRESENTATION } from "@/lib/humanCopy";
import { useCopyFeedback } from "@/lib/useCopyFeedback";
import {
  DRAND_QUICKNET,
  getActiveCurves,
  getActivePairingCurves,
  getActivePrimeCurves,
  getCurveMeta,
  getCurveMinDate,
  isBelowProductionLine,
  isCurveActiveOnDate,
  isCurveId,
  todayUtcDate,
  type CurveId,
  type CurveTrack,
} from "@worker/curves";

interface DrandHistoryPageProps {
  onBreachedCanaries?: (breaches: BreachedCanaryAlert[]) => void;
  onBreachedSpecialKeys?: (breaches: BreachedSpecialKeyAlert[]) => void;
}

function secondaryCoordMeta(curveId: CurveId): { label: string; title: string } {
  if (curveId === "ed448") {
    return {
      label: "X448 u",
      title: "X448 Montgomery u (RFC 7748 §4.2 · 56B LE)",
    };
  }
  if (curveId === "curve125") {
    return {
      label: "Mont. u",
      title: "Montgomery u = X - A/3 (Curve125 · 16B BE)",
    };
  }
  return {
    label: "X25519 u",
    title: "X25519 Montgomery u (RFC 7748 §4.1 · 32B LE)",
  };
}

function shortCurveLabel(curveId: CurveId): string {
  if (curveId === "ed25519") return "Ed25519";
  if (curveId === "ed448") return "Ed448";
  return CURVE_PRESENTATION[curveId].curveName;
}

function summarizeDayBreaks(
  challenges: HistoryChallengeItem[],
  trackFilter: "all" | CurveTrack,
  curveFilter: CurveId | "all"
): {
  totalBreaks: number;
  hardest: HistoryChallengeItem | null;
  others: HistoryChallengeItem[];
} {
  const scoped =
    curveFilter !== "all"
      ? challenges.filter((c) => c.curveId === curveFilter)
      : trackFilter === "all"
        ? challenges
        : challenges.filter((c) => getCurveMeta(c.curveId).track === trackFilter);

  const totalBreaks = scoped.reduce((acc, c) => acc + c.solveCount, 0);
  const solved = scoped.filter((c) => c.solveCount > 0 && c.fastestSolveMs !== null);
  if (solved.length === 0) {
    return { totalBreaks, hardest: null, others: [] };
  }

  solved.sort((a, b) => {
    const aProd = isBelowProductionLine(a.curveId);
    const bProd = isBelowProductionLine(b.curveId);
    if (aProd !== bProd) return aProd ? -1 : 1;
    const aMeta = getCurveMeta(a.curveId);
    const bMeta = getCurveMeta(b.curveId);
    if (aMeta.effectiveSecurityBits !== bMeta.effectiveSecurityBits) {
      return bMeta.effectiveSecurityBits - aMeta.effectiveSecurityBits;
    }
    if (aMeta.bits !== bMeta.bits) return bMeta.bits - aMeta.bits;
    return (a.fastestSolveMs ?? Infinity) - (b.fastestSolveMs ?? Infinity);
  });

  return {
    totalBreaks,
    hardest: solved[0],
    others: solved.slice(1),
  };
}

export function DrandHistoryPage({
  onBreachedCanaries,
  onBreachedSpecialKeys,
}: DrandHistoryPageProps) {
  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const dateInputRef = useRef<HTMLInputElement | null>(null);
  const todayDate = todayUtcDate();

  const rawEnd = searchParams.get("end")?.trim();
  const activeEndDate =
    rawEnd &&
    /^\d{4}-\d{2}-\d{2}$/.test(rawEnd) &&
    rawEnd >= DRAND_QUICKNET.minContestDate &&
    rawEnd <= todayDate
      ? rawEnd
      : null;

  const includeScheduled = isStagingEnvironment();
  const rawCurveParam = searchParams.get("curve")?.trim().toLowerCase();
  const initialCurveFilter: CurveId | "all" =
    rawCurveParam &&
    isCurveId(rawCurveParam) &&
    isCurveActiveOnDate(rawCurveParam, todayDate, includeScheduled)
      ? rawCurveParam
      : "all";

  const [meta, setMeta] = useState<Omit<DrandHistoryResponse, "days"> | null>(null);
  const effectiveTodayDate = meta?.todayDate ?? todayDate;
  const activeCurves = getActiveCurves(effectiveTodayDate, includeScheduled);
  const activePrimeCurves = getActivePrimeCurves(effectiveTodayDate, includeScheduled);
  const activePairingCurves = getActivePairingCurves(effectiveTodayDate, includeScheduled);
  const activePrimeIds: readonly CurveId[] = activePrimeCurves.map((c) => c.id);
  const activePairingIds: readonly CurveId[] = activePairingCurves.map((c) => c.id);
  const [days, setDays] = useState<HistoryDayItem[]>([]);
  const [expandedDays, setExpandedDays] = useState<Record<string, boolean>>({});
  const [loading, setLoading] = useState<boolean>(true);
  const [loadingMore, setLoadingMore] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [trackFilter, setTrackFilter] = useState<"all" | CurveTrack>(() =>
    initialCurveFilter !== "all" ? getCurveMeta(initialCurveFilter).track : "all"
  );
  const [chartTrack, setChartTrack] = useState<CurveTrack>(() =>
    initialCurveFilter !== "all" ? getCurveMeta(initialCurveFilter).track : "prime"
  );
  const [curveFilter, setCurveFilter] = useState<CurveId | "all">(initialCurveFilter);
  const [hofData, setHofData] = useState<HallOfFameResponse | null>(null);
  const { copiedKey, copy } = useCopyFeedback(1500);
  const [blsChecks, setBlsChecks] = useState<
    Record<number, { status: "checking" | "valid" | "invalid" }>
  >({});
  const [verifyingAll, setVerifyingAll] = useState<boolean>(false);
  const cancelledRef = useRef(false);

  const recordsById = useMemo(
    () => new Map<CurveId, HallOfFameCurveRecord>((hofData?.curveRecords ?? []).map((r) => [r.curveId, r])),
    [hofData]
  );

  useEffect(() => {
    const controller = new AbortController();
    fetchHallOfFame(controller.signal)
      .then((res) => {
        if (!controller.signal.aborted) setHofData(res);
      })
      .catch(() => {
        // Non-blocking: daily archive renders even if scaling aggregates fail transiently
      });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (location.hash.replace(/^#/, "").toLowerCase() !== "scaling") return;
    const timer = window.setTimeout(() => {
      document.getElementById("scaling")?.scrollIntoView({ behavior: "smooth" });
    }, 80);
    return () => window.clearTimeout(timer);
  }, [location.hash, hofData]);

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
        const query = activeEndDate ? { end: activeEndDate, days: 7 } : undefined;
        const res = await fetchDrandHistory(query, signal);
        if (signal?.aborted) return;
        const { days: initialDays, ...rest } = res;
        setMeta(rest);
        setDays(initialDays);
        // Keep all days collapsed by default when browsing all curves so the multi-day archive sits above the fold
        setExpandedDays(activeEndDate && initialDays.length > 0 ? { [initialDays[0].utcDate]: true } : {});
        onBreachedCanaries?.(res.breachedCanaries ?? []);
        onBreachedSpecialKeys?.(res.breachedSpecialKeys ?? []);
      } catch (err) {
        if (signal?.aborted) return;
        setError(err instanceof Error ? err.message : "Failed to load drand history");
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [activeEndDate, onBreachedCanaries, onBreachedSpecialKeys]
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
        res = await fetchDrandHistory({ end: meta.nextEndDate, days: 7 });
      } catch (firstErr) {
        if (firstErr instanceof ApiError && firstErr.status === 429) {
          res = await fetchDrandHistory({ end: meta.nextEndDate, days: 3 });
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

  function updateEndDate(nextEnd: string | null) {
    const next = new URLSearchParams(searchParams);
    if (!nextEnd || nextEnd === todayDate) {
      next.delete("end");
    } else {
      next.set("end", nextEnd);
    }
    setSearchParams(next, { replace: true });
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
      const ok = verifyDrandQuicknetBeacon(
        round,
        day.beacon.randomnessHex,
        day.beacon.signatureHex
      );
      if (cancelledRef.current) return;
      setBlsChecks((prev) => ({
        ...prev,
        [round]: { status: ok ? "valid" : "invalid" },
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
        const ok = verifyDrandQuicknetBeacon(
          round,
          day.beacon.randomnessHex,
          day.beacon.signatureHex
        );
        if (cancelledRef.current) break;
        setBlsChecks((prev) => ({
          ...prev,
          [round]: { status: ok ? "valid" : "invalid" },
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
  const allVerified = days.length > 0 && verifiedCount === days.length;

  const visibleCurveCount =
    trackFilter === "prime"
      ? activePrimeCurves.length
      : trackFilter === "pairing"
        ? activePairingCurves.length
        : activeCurves.length;

  function selectTrackFilter(next: "all" | CurveTrack) {
    setTrackFilter(next);
    if (next === "prime" || next === "pairing") {
      setChartTrack(next);
    }
    if (
      curveFilter !== "all" &&
      next !== "all" &&
      getCurveMeta(curveFilter).track !== next
    ) {
      setCurveFilter("all");
      const nextParams = new URLSearchParams(searchParams);
      nextParams.delete("curve");
      setSearchParams(nextParams, { replace: true });
    }
  }

  function handleCurveSelect(value: string) {
    const nextParams = new URLSearchParams(searchParams);
    if (value === "all") {
      setCurveFilter("all");
      nextParams.delete("curve");
    } else if (isCurveId(value)) {
      setCurveFilter(value);
      nextParams.set("curve", value);
    }
    setSearchParams(nextParams, { replace: true });
  }

  function buildTrackGroups(items: HistoryChallengeItem[]): Array<{
    key: string;
    heading: string | null;
    rows: HistoryChallengeItem[];
  }> {
    const byId = new Map(items.map((c) => [c.curveId, c]));

    if (curveFilter !== "all") {
      const single = byId.get(curveFilter);
      return single ? [{ key: curveFilter, heading: null, rows: [single] }] : [];
    }

    const pickIds = (ids: readonly CurveId[]) =>
      ids
        .map((id) => byId.get(id))
        .filter((c): c is HistoryChallengeItem => Boolean(c));

    if (trackFilter === "prime") {
      return [{ key: "prime", heading: null, rows: pickIds(activePrimeIds) }];
    }
    if (trackFilter === "pairing") {
      return [{ key: "pairing", heading: null, rows: pickIds(activePairingIds) }];
    }

    const groups: Array<{ key: string; heading: string | null; rows: HistoryChallengeItem[] }> = [];
    const primeRows = pickIds(activePrimeIds);
    const pairingRows = pickIds(activePairingIds);
    if (primeRows.length > 0) {
      const hasFourQ = primeRows.some((c) => c.curveId === "fourq");
      groups.push({
        key: "prime",
        heading: `${hasFourQ ? "Prime & extension curves" : "Prime curves"} (${primeRows.length})`,
        rows: primeRows,
      });
    }
    if (pairingRows.length > 0) {
      groups.push({
        key: "pairing",
        heading: `Pairing-friendly curves (${pairingRows.length})`,
        rows: pairingRows,
      });
    }
    return groups;
  }

  function renderSpecimenList(
    day: HistoryDayItem,
    rows: HistoryChallengeItem[],
    showProdLine: boolean
  ) {
    return (
      <div className="space-y-1">
        <div className="hidden sm:grid sm:grid-cols-[190px_minmax(0,1fr)_168px_56px] items-baseline gap-x-3 px-3 pb-1 text-[11px] font-medium text-ink-muted">
          <span className="pl-[22px]">Curve</span>
          <span>Public key Q</span>
          <span className="text-right">Fastest break</span>
          <span />
        </div>

        <ul className="space-y-[2px]">
          {rows.map((ch, idx) => {
            const pres = CURVE_PRESENTATION[ch.curveId];
            const pkKey = `pk-${day.utcDate}-${ch.curveId}`;
            const uKey = `u-${day.utcDate}-${ch.curveId}`;
            const secondaryCoord = ch.publicKey.x25519UHex
              ? secondaryCoordMeta(ch.curveId)
              : null;
            const isFirstProd =
              showProdLine &&
              isBelowProductionLine(ch.curveId) &&
              (idx === 0 || !isBelowProductionLine(rows[idx - 1].curveId));
            const hasSolve = ch.solveCount > 0 && ch.fastestSolveMs !== null;
            const washStyle = {
              "--row-wash": pres.rowWash,
              "--row-wash-hover": pres.rowWashHover,
            } as CSSProperties;

            return (
              <Fragment key={ch.curveId}>
                {isFirstProd && (
                  <li className="py-2.5 px-1">
                    <ProductionUseLineRule />
                  </li>
                )}

                <li
                  data-history-curve={ch.curveId}
                  style={washStyle}
                  className="ledger-specimen-row px-3 py-2 sm:grid sm:grid-cols-[190px_minmax(0,1fr)_168px_56px] sm:items-center gap-x-3"
                >
                  {/* Curve identity + mobile Open link */}
                  <div className="flex items-center justify-between gap-2 min-w-0">
                    <Link
                      to={`/curve/${ch.curveId}?date=${day.utcDate}`}
                      className="group inline-flex items-center gap-2 min-w-0 text-sm font-semibold text-ink hover:text-oxblood transition-colors"
                    >
                      <CurveGlyph curveId={ch.curveId} color={pres.accent} size={14} />
                      <span className="truncate">{pres.curveName}</span>
                      {getCurveMeta(ch.curveId).auxiliary && (
                        <span className="text-[11px] font-normal text-ink-muted shrink-0">aux</span>
                      )}
                    </Link>

                    <Link
                      to={`/curve/${ch.curveId}?date=${day.utcDate}`}
                      className="sm:hidden inline-flex items-center gap-1 text-xs font-medium text-oxblood hover:underline shrink-0"
                    >
                      <span>Open</span>
                      <ArrowRight className="h-3 w-3" />
                    </Link>
                  </div>

                  {/* Public key Q + copy controls */}
                  <div className="mt-1 pl-[22px] sm:mt-0 sm:pl-0 flex flex-wrap items-center gap-x-2 gap-y-0.5 min-w-0 font-mono text-[11px] text-ink">
                    <span
                      title={ch.publicKey.compressedHex}
                      className="tabular truncate max-w-full"
                    >
                      {middleTruncate(ch.publicKey.compressedHex, 16, 12)}
                    </span>
                    <button
                      type="button"
                      onClick={() => copy(pkKey, ch.publicKey.compressedHex)}
                      aria-label={`Copy ${ch.displayName} public key for ${day.utcDate}`}
                      className="inline-flex items-center p-1.5 -m-1.5 text-ink-muted hover:text-oxblood shrink-0 cursor-pointer transition-colors"
                    >
                      {copiedKey === pkKey ? (
                        <Check className="h-3 w-3 text-moss" />
                      ) : (
                        <Copy className="h-3 w-3" />
                      )}
                    </button>
                    {ch.publicKey.x25519UHex && secondaryCoord && (
                      <button
                        type="button"
                        onClick={() => copy(uKey, ch.publicKey.x25519UHex!)}
                        aria-label={`Copy ${ch.displayName} ${secondaryCoord.label} for ${day.utcDate}`}
                        title={`${secondaryCoord.title}: ${ch.publicKey.x25519UHex}`}
                        className="font-sans text-[11px] text-ink-muted hover:text-oxblood shrink-0 cursor-pointer transition-colors"
                      >
                        {copiedKey === uKey ? "u copied" : secondaryCoord.label}
                      </button>
                    )}
                  </div>

                  {/* Fastest break (quiet open space when unsolved) */}
                  <div
                    className={cn(
                      "sm:text-right whitespace-nowrap tabular",
                      hasSolve ? "mt-1 pl-[22px] sm:mt-0 sm:pl-0" : "hidden sm:block"
                    )}
                  >
                    {hasSolve && ch.fastestSolveMs !== null && (
                      <span className="inline-flex items-center sm:justify-end gap-1.5 text-xs text-ink">
                        <span className="h-1.5 w-1.5 rounded-full bg-moss shrink-0" />
                        <span className="font-semibold">{formatDurationMs(ch.fastestSolveMs)}</span>
                        {ch.firstBloodHandle && (
                          <span className="text-ink-muted truncate max-w-[92px]">
                            · {ch.firstBloodHandle}
                          </span>
                        )}
                      </span>
                    )}
                  </div>

                  {/* Desktop Open link */}
                  <div className="hidden sm:flex justify-end">
                    <Link
                      to={`/curve/${ch.curveId}?date=${day.utcDate}`}
                      className="group inline-flex items-center gap-1 text-xs font-medium text-oxblood hover:underline whitespace-nowrap"
                    >
                      <span>Open</span>
                      <ArrowRight className="h-3 w-3 transition-transform duration-150 group-hover:translate-x-0.5" />
                    </Link>
                  </div>
                </li>
              </Fragment>
            );
          })}
        </ul>
      </div>
    );
  }

  return (
    <main className="w-full flex-1 pt-7 space-y-8">
      <div className="mx-auto w-full max-w-[920px] px-5 sm:px-8 space-y-7">
      {/* Editorial Masthead + Quiet Archival Utilities */}
      <section className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-2 max-w-[58ch]">
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 py-1.5 text-xs text-ink-secondary hover:text-oxblood transition-colors"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Back to leaderboard</span>
          </Link>
          <h1 className="font-editorial text-[28px] sm:text-[34px] font-medium tracking-[-0.02em] text-ink leading-[1.08]">
            drand History
          </h1>
          <p className="text-sm leading-relaxed text-ink-secondary">
            Daily 00:00 UTC drand quicknet beacons and derived public keys across all{" "}
            {activeCurves.length} curves.{" "}
            <a href="#scaling" className="editorial-link text-oxblood whitespace-nowrap">
              Jump to scaling chart ↓
            </a>{" "}
            ·{" "}
            <Link to="/log" className="editorial-link text-ink-secondary hover:text-oxblood whitespace-nowrap">
              Transparency log (beta) →
            </Link>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="relative inline-flex items-center">
            <Button
              variant="outline"
              size="sm"
              onClick={openDatePicker}
              title="Jump archive window to any UTC date"
            >
              <Calendar className="h-3.5 w-3.5" />
              <span>
                {activeEndDate ? formatReadableUtcDate(activeEndDate) : "Jump to date"}
              </span>
            </Button>
            <input
              ref={dateInputRef}
              type="date"
              aria-label="Jump history to UTC date"
              value={activeEndDate ?? todayDate}
              min={meta?.minContestDate ?? DRAND_QUICKNET.minContestDate}
              max={todayDate}
              onChange={(e) => {
                if (e.target.value) updateEndDate(e.target.value);
              }}
              className="sr-only"
              tabIndex={-1}
            />
          </div>

          <Button
            variant="outline"
            size="sm"
            disabled={loading || days.length === 0 || verifyingAll}
            onClick={() => void verifyAllSeeds()}
            className={cn(allVerified && "border-moss/40 text-moss hover:text-moss")}
          >
            {allVerified ? (
              <CheckCircle2 className="h-3.5 w-3.5" />
            ) : (
              <ShieldCheck className="h-3.5 w-3.5" />
            )}
            <span>
              {verifyingAll
                ? `Verifying (${verifiedCount}/${days.length})…`
                : allVerified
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

      {activeEndDate && activeEndDate !== todayDate && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-l-2 border-oxblood/45 pl-3 py-1 text-xs">
          <span className="text-ink-secondary">
            Viewing archive ending{" "}
            <span className="font-medium text-ink">{formatReadableUtcDate(activeEndDate)} UTC</span>
          </span>
          <button
            type="button"
            onClick={() => updateEndDate(null)}
            className="editorial-link text-oxblood cursor-pointer"
          >
            Back to latest
          </button>
        </div>
      )}

      {/* Single-Row Track Tabs + Compact Grouped Curve Picker */}
      <section
        aria-label="Filter archive by track or curve"
        className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3 border-b border-ink/12"
      >
        <div
          role="tablist"
          aria-label="Filter challenges by track"
          className="flex flex-nowrap items-center gap-4 sm:gap-5 -mb-px w-full sm:w-auto overflow-x-auto max-w-full border-b border-ink/12 sm:border-b-0 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {(
            [
              { id: "all", label: "All", count: activeCurves.length },
              { id: "prime", label: "Prime curves", count: activePrimeCurves.length },
              { id: "pairing", label: "Pairing-friendly", count: activePairingCurves.length },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={trackFilter === t.id}
              onClick={() => selectTrackFilter(t.id)}
              className={cn(
                "inline-flex items-baseline gap-1.5 pb-2.5 text-sm border-b-2 transition-colors cursor-pointer whitespace-nowrap shrink-0",
                trackFilter === t.id
                  ? "border-oxblood text-ink font-semibold"
                  : "border-transparent text-ink-secondary hover:text-ink"
              )}
            >
              <span>{t.label}</span>
              <span className="text-xs text-ink-muted tabular">({t.count})</span>
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2 pb-2">
          <label
            htmlFor="history-curve-select"
            className="text-xs text-ink-muted whitespace-nowrap"
          >
            Curve
          </label>
          <div className="relative flex items-center">
            {curveFilter !== "all" && (
              <span
                aria-hidden="true"
                className="pointer-events-none absolute left-2.5 flex items-center"
              >
                <CurveGlyph
                  curveId={curveFilter}
                  color={CURVE_PRESENTATION[curveFilter].accent}
                  size={12}
                />
              </span>
            )}
            <select
              id="history-curve-select"
              aria-label="Filter archive to a specific curve"
              value={curveFilter}
              onChange={(e) => handleCurveSelect(e.target.value)}
              className={cn(
                "h-8 appearance-none rounded-[2px] border border-ink/18 bg-paper-lift pr-7 text-xs font-medium text-ink transition-colors hover:border-ink/35 focus-visible:outline-2 focus-visible:outline-oxblood cursor-pointer",
                curveFilter !== "all" ? "pl-7" : "pl-2.5"
              )}
            >
              <option value="all">All ({visibleCurveCount})</option>
              {trackFilter === "all" ? (
                <>
                  <optgroup label={`Prime curves (${activePrimeCurves.length})`}>
                    {activePrimeIds.map((id) => (
                      <option key={id} value={id}>
                        {CURVE_PRESENTATION[id].curveName}
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label={`Pairing-friendly (${activePairingCurves.length})`}>
                    {activePairingIds.map((id) => (
                      <option key={id} value={id}>
                        {CURVE_PRESENTATION[id].curveName}
                      </option>
                    ))}
                  </optgroup>
                </>
              ) : (
                (trackFilter === "prime" ? activePrimeIds : activePairingIds).map((id) => (
                  <option key={id} value={id}>
                    {CURVE_PRESENTATION[id].curveName}
                  </option>
                ))
              )}
            </select>
            <ChevronDown
              aria-hidden="true"
              className="pointer-events-none absolute right-2 h-3.5 w-3.5 text-ink-muted"
            />
          </div>

          {curveFilter !== "all" && (
            <button
              type="button"
              onClick={() => handleCurveSelect("all")}
              aria-label="Clear curve filter"
              className="inline-flex items-center gap-0.5 text-xs text-ink-muted hover:text-oxblood transition-colors cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
              <span>Clear</span>
            </button>
          )}
        </div>
      </section>

      {error && (
        <div className="border-y border-crimson/30 py-3.5 flex items-center justify-between gap-3 text-sm text-crimson">
          <span>{error}</span>
          <Button variant="outline" size="sm" onClick={() => void loadInitial()}>
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Retry</span>
          </Button>
        </div>
      )}

      {loading && days.length === 0 ? (
        <div className="space-y-3 py-2" aria-label="Loading drand history">
          {[0, 1, 2, 3, 4].map((n) => (
            <div key={n} className="h-16 border-b border-ink/12 bg-linen/30 animate-pulse" />
          ))}
        </div>
      ) : (
        <div className="divide-y divide-ink/12 border-b border-ink/12">
          {days.map((day) => {
            const check = blsChecks[day.beacon.round];
            const trackGroups = buildTrackGroups(day.challenges);
            const isToday = day.utcDate === meta?.todayDate;
            const isOpen =
              (curveFilter !== "all" && trackGroups.length > 0) ||
              Boolean(expandedDays[day.utcDate]);
            const digest = summarizeDayBreaks(day.challenges, trackFilter, curveFilter);
            const hardestPres = digest.hardest ? CURVE_PRESENTATION[digest.hardest.curveId] : null;

            return (
              <article key={day.utcDate} aria-labelledby={`day-${day.utcDate}`} className="py-4">
                {/* Editorial Day Accordion Header */}
                <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => toggleDay(day.utcDate)}
                    className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1 text-left cursor-pointer group"
                  >
                    <span className="self-center text-ink-muted group-hover:text-oxblood transition-colors">
                      {isOpen ? (
                        <ChevronDown className="h-4 w-4" />
                      ) : (
                        <ChevronRight className="h-4 w-4" />
                      )}
                    </span>
                    <h2
                      id={`day-${day.utcDate}`}
                      className="font-editorial text-[22px] font-medium tracking-[-0.015em] text-ink group-hover:text-oxblood transition-colors leading-none"
                    >
                      {formatReadableUtcDate(day.utcDate)}
                    </h2>
                    <span className="font-mono text-xs text-oxblood tabular">
                      #{day.beacon.round.toLocaleString("en-US")}
                    </span>
                    {isToday && (
                      <span className="text-xs font-medium text-moss">· today</span>
                    )}
                    {day.isAnnouncementDay && (
                      <span className="text-xs text-oxblood">· launch</span>
                    )}
                    {day.isPreAnnouncement && (
                      <span className="text-xs text-ink-muted">· archive</span>
                    )}
                  </button>

                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs tabular">
                    {digest.totalBreaks > 0 ? (
                      <span className="inline-flex items-center gap-1.5 font-medium text-ink">
                        <span className="h-1.5 w-1.5 rounded-full bg-moss" />
                        {formatSolveCount(digest.totalBreaks)}
                      </span>
                    ) : (
                      <span className="font-editorial italic text-ink-muted">Unbroken</span>
                    )}

                    {check?.status === "valid" ? (
                      <span className="inline-flex items-center gap-1 text-moss">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        BLS OK
                      </span>
                    ) : check?.status === "invalid" ? (
                      <span className="inline-flex items-center gap-1 text-crimson">
                        <AlertCircle className="h-3.5 w-3.5" />
                        Mismatch
                      </span>
                    ) : (
                      <button
                        type="button"
                        disabled={check?.status === "checking"}
                        onClick={() => void verifySingleSeed(day)}
                        className="editorial-link text-oxblood cursor-pointer disabled:opacity-50"
                      >
                        {check?.status === "checking" ? "Checking…" : "Verify BLS"}
                      </button>
                    )}

                    <a
                      href={`${DRAND_QUICKNET.endpoints[0]}/public/${day.beacon.round}`}
                      target="_blank"
                      rel="noreferrer"
                      title="Inspect raw beacon on api.drand.sh"
                      className="inline-flex items-center gap-1 text-ink-muted hover:text-ink transition-colors"
                    >
                      <span>drand.sh</span>
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  </div>
                </div>

                {/* Collapsed Day Break Digest: hardest curve broken + other cracked curves at a glance */}
                {!isOpen && digest.hardest && hardestPres && digest.hardest.fastestSolveMs !== null && (
                  <div className="mt-2 pl-0 sm:pl-6 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-secondary">
                    <span className="text-ink-muted">Hardest:</span>
                    <Link
                      to={`/curve/${digest.hardest.curveId}?date=${day.utcDate}`}
                      className="inline-flex items-center gap-1.5 font-semibold text-ink hover:text-oxblood transition-colors"
                    >
                      <CurveGlyph
                        curveId={digest.hardest.curveId}
                        color={hardestPres.accent}
                        size={12}
                      />
                      <span>{shortCurveLabel(digest.hardest.curveId)}</span>
                    </Link>
                    <span className="font-medium text-ink tabular">
                      {formatDurationMs(digest.hardest.fastestSolveMs)}
                    </span>
                    {digest.hardest.firstBloodHandle && (
                      <Link
                        to={`/solver/${encodeURIComponent(digest.hardest.firstBloodHandle)}`}
                        className="text-ink-muted hover:text-oxblood hover:underline underline-offset-2 transition-colors"
                      >
                        by {digest.hardest.firstBloodHandle}
                      </Link>
                    )}
                    {digest.others.length > 0 && (
                      <>
                        <span aria-hidden="true" className="hidden sm:inline text-ink-muted">
                          ·
                        </span>
                        <span className="text-ink-muted">
                          also{" "}
                          {digest.others.map((c, idx) => (
                            <Fragment key={c.curveId}>
                              {idx > 0 && ", "}
                              <Link
                                to={`/curve/${c.curveId}?date=${day.utcDate}`}
                                className="hover:text-oxblood hover:underline underline-offset-2 transition-colors"
                              >
                                {shortCurveLabel(c.curveId)}
                              </Link>
                            </Fragment>
                          ))}
                        </span>
                      </>
                    )}
                  </div>
                )}

                {/* Expanded Day Body */}
                {isOpen && (
                  <div className="animate-reveal mt-3.5 space-y-5 pl-0 sm:pl-6">
                    {/* Left-ruled archival beacon strip */}
                    <div className="border-l-2 border-oxblood/40 pl-3.5 py-0.5 grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-1.5 text-xs">
                      <div className="flex items-center justify-between gap-2 min-w-0">
                        <div className="min-w-0 truncate">
                          <span className="text-ink-muted mr-2">Seed</span>
                          <span
                            title={day.beacon.randomnessHex}
                            className="font-mono text-[11px] text-ink tabular"
                          >
                            {middleTruncate(day.beacon.randomnessHex, 16, 14)}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => copy(`seed-${day.utcDate}`, day.beacon.randomnessHex)}
                          aria-label={`Copy drand randomness for ${day.utcDate}`}
                          className="inline-flex items-center p-1.5 -m-1.5 text-ink-muted hover:text-oxblood shrink-0 cursor-pointer transition-colors"
                        >
                          {copiedKey === `seed-${day.utcDate}` ? (
                            <Check className="h-3 w-3 text-moss" />
                          ) : (
                            <Copy className="h-3 w-3" />
                          )}
                        </button>
                      </div>

                      <div className="flex items-center justify-between gap-2 min-w-0">
                        <div className="min-w-0 truncate">
                          <span className="text-ink-muted mr-2">BLS sig</span>
                          <span
                            title={day.beacon.signatureHex}
                            className="font-mono text-[11px] text-ink-secondary tabular"
                          >
                            {middleTruncate(day.beacon.signatureHex, 14, 12)}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => copy(`sig-${day.utcDate}`, day.beacon.signatureHex)}
                          aria-label={`Copy BLS12-381 signature for ${day.utcDate}`}
                          className="inline-flex items-center p-1.5 -m-1.5 text-ink-muted hover:text-oxblood shrink-0 cursor-pointer transition-colors"
                        >
                          {copiedKey === `sig-${day.utcDate}` ? (
                            <Check className="h-3 w-3 text-moss" />
                          ) : (
                            <Copy className="h-3 w-3" />
                          )}
                        </button>
                      </div>
                    </div>

                    {/* Track-separated open-paper mineral specimen ledgers */}
                    {trackGroups.length > 0 ? (
                      <div className="space-y-6">
                        {trackGroups.map((group) => (
                          <div key={group.key} className="space-y-2">
                            {group.heading && (
                              <h3 className="font-editorial italic text-sm font-medium text-ink-secondary">
                                {group.heading}
                              </h3>
                            )}
                            {renderSpecimenList(day, group.rows, curveFilter === "all")}
                          </div>
                        ))}
                      </div>
                    ) : curveFilter !== "all" ? (
                      <p className="text-xs font-editorial italic text-ink-muted">
                        {CURVE_PRESENTATION[curveFilter].curveName} was not active prior to{" "}
                        {formatReadableUtcDate(getCurveMinDate(curveFilter, includeScheduled))} UTC.
                      </p>
                    ) : null}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      {/* Load earlier days when archive extends further back */}
      {meta?.hasMore && (
        <section className="flex justify-end pt-1">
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
              <span>Load earlier days</span>
            )}
          </Button>
        </section>
      )}
      </div>

      {/* Observed breaks vs. generic scaling chart (920px header above 1280px SVG plate) */}
      <div className="pt-2">
        <HallOfFameScalingChart
          sectionId="scaling"
          track={chartTrack}
          utcDate={hofData?.utcDate ?? effectiveTodayDate}
          recordsById={recordsById}
          onTrackChange={setChartTrack}
          onOpenCurve={(curveId) => navigate(`/curve/${curveId}`)}
        />
      </div>
    </main>
  );
}
