import { useCallback, useEffect, useState, type CSSProperties } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { ArrowLeft, ArrowRight, ChevronDown, ChevronRight, RefreshCw } from "lucide-react";
import { CurveGlyph } from "@/components/CurveGlyph";
import { isStagingEnvironment } from "@/components/StagingBanner";
import { HallOfFameScalingChart } from "@/components/HallOfFameScalingChart";
import { Pow2, Sup } from "@/components/MathText";
import { Button } from "@/components/ui/button";
import {
  fetchHallOfFame,
  type BreachedCanaryAlert,
  type BreachedSpecialKeyAlert,
  type HallOfFameCurveRecord,
  type HallOfFameResponse,
  type HallOfFameSpecialKeyRecord,
  type LeaderboardEntry,
} from "@/lib/api";
import {
  cn,
  formatCompactDurationMs,
  formatDurationMs,
  formatReadableUtcDate,
} from "@/lib/format";
import { CURVE_PRESENTATION, SHARED_LOG2_SCALE_MAX } from "@/lib/humanCopy";
import {
  getActiveAuxiliaryCurves,
  getActivePairingLadderCurves,
  getActivePrimeLadderCurves,
  getCurveMeta,
  isBelowProductionLine,
  todayUtcDate,
  type CurveId,
  type CurveMetadata,
} from "@worker/curves";
import { SPECIAL_KEYS } from "@worker/specialKeys";

type HallOfFameTab = "prime" | "pairing" | "auxiliary" | "vault";

interface HallOfFamePageProps {
  onBreachedCanaries?: (breaches: BreachedCanaryAlert[]) => void;
  onBreachedSpecialKeys?: (breaches: BreachedSpecialKeyAlert[]) => void;
}

function shortColumnName(curveId: CurveId): string {
  if (curveId === "ed25519") return "Ed25519";
  if (curveId === "ed448") return "Ed448";
  if (curveId === "fourq") return "FourQ";
  if (curveId === "brainpoolp256r1") return "BP256r1";
  return CURVE_PRESENTATION[curveId].curveName;
}

/** Order-of-magnitude decimal exponent for 2^log2Work (e.g. 2^56 -> 10^17, 2^128 -> 10^39). */
function decimalOrderExp(log2Work: number): number {
  return Math.round(log2Work * Math.LOG10E * Math.LN2);
}

/**
 * Logarithmic width % (10%..96%) encoding elapsed duration from ~500ms to ~7 days
 * so 854ms vs. 29h 03m 01s reads immediately as a scale jump.
 */
function logTimeBarPct(solveMs: number): number {
  const clamped = Math.max(500, Math.min(solveMs, 7 * 86_400_000));
  const minLog = Math.log10(500);
  const maxLog = Math.log10(7 * 86_400_000);
  const norm = (Math.log10(clamped) - minLog) / (maxLog - minLog);
  return Math.round(10 + norm * 86);
}

/**
 * Logarithmic pixel depth for the fading "stacked archive pages" tail beneath columns
 * whose full ledger extends past the top-5 Hall of Fame preview.
 */
function skirtHeightPx(remaining: number): number {
  if (remaining <= 0) return 0;
  return Math.round(16 + Math.log10(remaining + 1) * 30);
}

function parseTab(param: string | null): HallOfFameTab {
  const v = param?.toLowerCase();
  if (v === "pairing") return "pairing";
  if (v === "auxiliary" || v === "aux") return "auxiliary";
  if (v === "vault" || v === "special") return "vault";
  return "prime";
}

export function HallOfFamePage({
  onBreachedCanaries,
  onBreachedSpecialKeys,
}: HallOfFamePageProps) {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const activeTab: HallOfFameTab = parseTab(searchParams.get("track"));

  const [data, setData] = useState<HallOfFameResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [expandedMobile, setExpandedMobile] = useState<Record<string, boolean>>({});

  const load = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true);
      setError(null);
      try {
        const res = await fetchHallOfFame(signal);
        if (signal?.aborted) return;
        setData(res);
        onBreachedCanaries?.(res.breachedCanaries ?? []);
        onBreachedSpecialKeys?.(res.breachedSpecialKeys ?? []);
      } catch (err) {
        if (signal?.aborted) return;
        setError(err instanceof Error ? err.message : "Failed to load Hall of Fame");
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [onBreachedCanaries, onBreachedSpecialKeys]
  );

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  function selectTab(next: HallOfFameTab) {
    const nextParams = new URLSearchParams(searchParams);
    if (next === "prime") {
      nextParams.delete("track");
    } else {
      nextParams.set("track", next);
    }
    setSearchParams(nextParams, { replace: true });
  }

  const today = data?.utcDate ?? todayUtcDate();
  const includeScheduled = isStagingEnvironment();
  const activePrimeLadder = getActivePrimeLadderCurves(today, includeScheduled);
  const activePairingLadder = getActivePairingLadderCurves(today, includeScheduled);
  const activeAuxiliary = getActiveAuxiliaryCurves(today, includeScheduled);

  const byId = new Map<CurveId, HallOfFameCurveRecord>(
    (data?.curveRecords ?? []).map((r) => [r.curveId, r])
  );

  const specialRecords: HallOfFameSpecialKeyRecord[] =
    data?.specialKeyRecords && data.specialKeyRecords.length > 0
      ? data.specialKeyRecords
      : SPECIAL_KEYS.map((spec) => ({
          slug: spec.slug,
          name: spec.name,
          curveId: spec.curveId,
          year: spec.year,
          keyNature: spec.keyNature,
          shortContext: spec.shortContext,
          totalSolves: 0,
          pendingValidationCount: 0,
          firstBreak: null,
          topRecords: [],
        }));

  const tabCurves: readonly CurveMetadata[] =
    activeTab === "pairing"
      ? activePairingLadder
      : activeTab === "auxiliary"
        ? activeAuxiliary
        : activePrimeLadder;

  const columns = tabCurves.map((meta) => {
    const rec = byId.get(meta.id);
    const records: LeaderboardEntry[] =
      rec?.topRecords && rec.topRecords.length > 0
        ? rec.topRecords
        : rec?.fastestRecord
          ? [rec.fastestRecord]
          : [];
    const totalSolves = rec?.totalSolves ?? records.length;
    const remaining = Math.max(0, totalSolves - records.length);
    return {
      curveId: meta.id,
      meta,
      pres: CURVE_PRESENTATION[meta.id],
      isProduction: isBelowProductionLine(meta.id),
      records,
      totalSolves,
      pendingValidationCount: rec?.pendingValidationCount ?? 0,
      remaining,
    };
  });

  const aboveColumns = columns.filter((c) => !c.isProduction);
  const prodColumns = columns.filter((c) => c.isProduction);
  const solvedColumns = columns.filter((c) => c.totalSolves > 0);
  const allMobileExpanded =
    solvedColumns.length > 0 && solvedColumns.every((c) => Boolean(expandedMobile[c.curveId]));
  const anyProdBreached = prodColumns.some((c) => c.totalSolves > 0);
  const trackTotalSolves = columns.reduce((sum, c) => sum + c.totalSolves, 0);
  const trackSolvedCurves = solvedColumns.length;

  const vaultBrokenCount = specialRecords.filter((s) => s.totalSolves > 0).length;
  const vaultTotalSolves = specialRecords.reduce((sum, s) => sum + s.totalSolves, 0);
  const vaultPendingCount = specialRecords.reduce((sum, s) => sum + s.pendingValidationCount, 0);

  const isAuxTab = activeTab === "auxiliary";
  const isVaultTab = activeTab === "vault";
  const hasMixedAuxTracks =
    isAuxTab &&
    activeAuxiliary.some((c) => c.track === "prime") &&
    activeAuxiliary.some((c) => c.track === "pairing");

  function toggleMobileCurve(curveId: CurveId) {
    setExpandedMobile((prev) => ({ ...prev, [curveId]: !prev[curveId] }));
  }

  function toggleAllMobileCurves() {
    if (allMobileExpanded) {
      setExpandedMobile({});
      return;
    }
    const next: Record<string, boolean> = {};
    for (const c of solvedColumns) next[c.curveId] = true;
    setExpandedMobile(next);
  }

  const prodWireStyle: CSSProperties = {
    background: `linear-gradient(180deg, transparent 0%, ${
      anyProdBreached ? "var(--accent-crimson)" : "var(--accent-prod-line)"
    } 10%, ${
      anyProdBreached ? "var(--accent-crimson)" : "var(--accent-prod-line)"
    } 72%, transparent 100%)`,
  };

  function renderDesktopColumn(col: (typeof columns)[number]) {
    const isSolvedCurve = col.totalSolves > 0;
    const scalePct = Math.min(
      100,
      Math.max(8, Math.round((col.pres.log2Work / SHARED_LOG2_SCALE_MAX) * 100))
    );
    const decExp = decimalOrderExp(col.pres.log2Work);
    const hPx = skirtHeightPx(col.remaining);
    const maskGrad =
      "linear-gradient(to bottom, rgba(0,0,0,0.92) 0%, rgba(0,0,0,0.52) 52%, rgba(0,0,0,0) 100%)";

    return (
      <div
        key={col.curveId}
        data-hof-curve={col.curveId}
        data-hof-solved={isSolvedCurve ? "true" : "false"}
        className="min-w-0 flex flex-col"
      >
        {/* Open-paper mineral column header: zero top accent bar or spreadsheet box chrome */}
        <Link
          to={`/curve/${col.curveId}`}
          style={{
            backgroundColor: isSolvedCurve
              ? `color-mix(in srgb, ${col.pres.accent} 22%, var(--bg-paper-lift))`
              : `color-mix(in srgb, ${col.pres.accent} 5.5%, var(--bg-paper-lift))`,
          }}
          className="group block px-1.5 py-2.5 transition-colors hover:brightness-[0.98]"
        >
          <div
            className={cn(
              "flex items-center justify-between gap-1 text-[11px] xl:text-[11.5px] leading-tight tracking-[-0.02em] whitespace-nowrap transition-colors",
              isSolvedCurve
                ? "font-semibold text-ink group-hover:text-oxblood"
                : "font-medium text-ink-secondary group-hover:text-oxblood"
            )}
          >
            <span className="inline-flex items-center gap-1 min-w-0">
              <CurveGlyph curveId={col.curveId} color={col.pres.accent} size={10} />
              <span className="truncate">{shortColumnName(col.curveId)}</span>
            </span>
            {hasMixedAuxTracks && (
              <span className="text-[9.5px] font-normal text-ink-muted shrink-0">
                {col.meta.track === "pairing" ? "Pairing" : "Prime"}
              </span>
            )}
          </div>

          <div className="mt-1.5 flex items-baseline justify-between gap-1 tabular">
            <span
              style={{ color: col.pres.accent }}
              className="text-[11.5px] font-semibold leading-none"
            >
              <Pow2 exp={col.pres.log2Work} approx={col.pres.rhoApprox} />
            </span>
            <span
              className={cn(
                "text-[9.5px] leading-none",
                isSolvedCurve ? "text-ink-secondary" : "text-ink-muted"
              )}
              title={`~10^${decExp} expected operations`}
            >
              ~10<Sup>{decExp}</Sup>
            </span>
          </div>

          {/* Vernier log2 scale micro-bar (shared /264 scale) */}
          <div
            aria-hidden="true"
            className="relative mt-1.5 h-[3px] w-full rounded-[1px] bg-ink/10 overflow-visible"
          >
            <span
              style={{ left: `${(64 / SHARED_LOG2_SCALE_MAX) * 100}%` }}
              className="pointer-events-none absolute -top-[1px] h-[5px] w-px bg-ink/16"
            />
            <span
              style={{ left: `${(128 / SHARED_LOG2_SCALE_MAX) * 100}%` }}
              className="pointer-events-none absolute -top-[1px] h-[5px] w-px bg-ink/16"
            />
            <span
              style={{ left: `${(192 / SHARED_LOG2_SCALE_MAX) * 100}%` }}
              className="pointer-events-none absolute -top-[1px] h-[5px] w-px bg-ink/16"
            />
            <div
              className="h-full rounded-[1px]"
              style={{
                width: `${scalePct}%`,
                backgroundColor: col.pres.accent,
                opacity: isSolvedCurve ? 0.92 : 0.42,
              }}
            />
          </div>
        </Link>

        {/* Floating vibrant specimen tiles ONLY where verified breaks exist */}
        {isSolvedCurve ? (
          <div className="mt-[2px] flex flex-col gap-[2px]">
            {col.records.map((entry, rowIdx) => {
              const mixPct = rowIdx === 0 ? 28 : Math.max(14, 23 - rowIdx * 2);
              const hoverMixPct = Math.min(36, mixPct + 6);
              const barPct = logTimeBarPct(entry.solveMs);
              const tileStyle = {
                "--row-wash": `linear-gradient(180deg, color-mix(in srgb, ${col.pres.accent} ${mixPct}%, var(--bg-paper-lift)) 0%, color-mix(in srgb, ${col.pres.accent} ${Math.max(10, mixPct - 4)}%, var(--bg-paper-lift)) 100%)`,
                "--row-wash-hover": `color-mix(in srgb, ${col.pres.accent} ${hoverMixPct}%, var(--bg-paper-lift))`,
              } as CSSProperties;

              return (
                <div
                  key={entry.id}
                  data-hof-cell-solved="true"
                  style={tileStyle}
                  className="ledger-specimen-row relative overflow-hidden px-1.5 pt-2 pb-2.5 transition-colors"
                >
                  <Link
                    to={`/proof/${entry.id}`}
                    title={`#${rowIdx + 1} · Proof #${entry.id} · ${entry.handle} · Exact ${formatDurationMs(entry.solveMs)} · ${formatReadableUtcDate(entry.utcDate)} UTC${entry.computeMs !== null ? ` · self-reported compute ${formatDurationMs(entry.computeMs)}` : ""}`}
                    className={cn(
                      "block text-ink hover:text-oxblood transition-colors tabular tracking-[-0.02em] whitespace-nowrap leading-tight truncate",
                      rowIdx === 0 ? "text-[12px] font-semibold" : "text-[11.5px] font-medium"
                    )}
                  >
                    {formatCompactDurationMs(entry.solveMs)}
                  </Link>

                  <Link
                    to={`/solver/${encodeURIComponent(entry.handle)}`}
                    title={`View ${entry.handle}'s verified proof history (${formatReadableUtcDate(entry.utcDate)} UTC)`}
                    className="mt-0.5 block text-[11px] text-ink-body hover:text-oxblood hover:underline underline-offset-2 decoration-ink/30 truncate transition-colors"
                  >
                    {entry.handle}
                  </Link>

                  {/* Subtle log-time duration rule at base of tile */}
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute left-1.5 bottom-1 h-[2px] rounded-[1px]"
                    style={{
                      width: `calc((100% - 12px) * ${barPct / 100})`,
                      backgroundColor: col.pres.accent,
                      opacity: rowIdx === 0 ? 0.78 : 0.45,
                    }}
                  />
                </div>
              );
            })}

            {/* Stacked archive pages depth skirt spilling onto open rag paper */}
            {col.remaining > 0 && (
              <Link
                to={`/curve/${col.curveId}`}
                data-hof-skirt-curve={col.curveId}
                data-hof-remaining={col.remaining}
                title={`${col.totalSolves.toLocaleString("en-US")} verified breaks total (${col.remaining.toLocaleString("en-US")} more beyond top 5); click to inspect full ledger`}
                className="group block focus-visible:outline-2 focus-visible:outline-oxblood"
              >
                <div
                  className="px-2 pt-1.5 pb-1 text-[10.5px] font-semibold tabular transition-colors group-hover:text-oxblood"
                  style={{
                    color: col.pres.accent,
                    backgroundColor: `color-mix(in srgb, ${col.pres.accent} 13%, var(--bg-paper))`,
                  }}
                >
                  +{col.remaining.toLocaleString("en-US")}
                </div>
                <div
                  aria-hidden="true"
                  style={{
                    height: `${hPx}px`,
                    backgroundImage: `repeating-linear-gradient(to bottom, color-mix(in srgb, ${col.pres.accent} 30%, var(--bg-paper)) 0px, color-mix(in srgb, ${col.pres.accent} 30%, var(--bg-paper)) 2px, transparent 2px, transparent 5px)`,
                    WebkitMaskImage: maskGrad,
                    maskImage: maskGrad,
                  }}
                />
              </Link>
            )}
          </div>
        ) : col.pendingValidationCount > 0 ? (
          <div className="px-2 pt-2.5 text-[11px] font-editorial italic text-ochre">
            Pending validation
          </div>
        ) : (
          <div className="px-2 pt-2.5 text-[11px] font-editorial italic text-ink-faint">
            Unbroken
          </div>
        )}
      </div>
    );
  }

  return (
    <main className="mx-auto w-full max-w-[1280px] flex-1 px-5 pt-5 sm:px-8 space-y-6">
      {/* Masthead matching the home page's quiet editorial rhythm */}
      <section className="relative space-y-1.5 pt-1">
        <Link
          to={
            activeTab === "pairing"
              ? "/pairings"
              : activeTab === "vault"
                ? "/vault"
                : "/"
          }
          className="inline-flex items-center gap-1.5 py-1.5 text-xs text-ink-secondary hover:text-oxblood transition-colors"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>
            {activeTab === "vault"
              ? "Back to The Vault"
              : activeTab === "pairing"
                ? "Back to pairing-friendly ladder"
                : "Back to leaderboard"}
          </span>
        </Link>

        <h1 className="font-editorial text-[clamp(1.85rem,3.4vw,2.4rem)] font-medium tracking-[-0.02em] leading-[1.08] text-ink">
          Hall of Fame
        </h1>

        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[12.5px] text-ink-muted">
          <span>
            {isVaultTab
              ? "Verified breaks across famous real-world public keys"
              : "Top 5 fastest verified breaks per curve"}
          </span>
          {data && (
            <>
              <span className="hidden sm:inline text-ink-faint">·</span>
              {isVaultTab ? (
                <span className="tabular">
                  {vaultBrokenCount > 0 ? (
                    <>
                      <span className="font-medium text-crimson">
                        {vaultTotalSolves.toLocaleString("en-US")}
                      </span>{" "}
                      verified {vaultTotalSolves === 1 ? "break" : "breaks"} across{" "}
                      <span className="font-medium text-crimson">
                        {vaultBrokenCount} of {specialRecords.length}
                      </span>{" "}
                      famous public keys
                    </>
                  ) : vaultPendingCount > 0 ? (
                    <span className="font-medium text-ochre">
                      {vaultPendingCount} pending offline validation across {specialRecords.length} famous public keys
                    </span>
                  ) : (
                    <>
                      <span className="font-medium text-ink">0 of {specialRecords.length}</span>{" "}
                      famous public keys broken
                    </>
                  )}
                </span>
              ) : (
                <span className="tabular">
                  <span className="font-medium text-ink">
                    {trackTotalSolves.toLocaleString("en-US")}
                  </span>{" "}
                  verified {trackTotalSolves === 1 ? "break" : "breaks"} across{" "}
                  <span className="font-medium text-ink">
                    {trackSolvedCurves} of {columns.length}
                  </span>{" "}
                  {activeTab === "pairing"
                    ? "pairing curves"
                    : activeTab === "auxiliary"
                      ? columns.length === 1
                        ? "auxiliary curve"
                        : "auxiliary curves"
                      : "prime curves"}
                </span>
              )}
            </>
          )}
        </div>
      </section>

      {/* Track & Challenge Switcher: full parity across Prime, Pairing, Auxiliary, and The Vault */}
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <div
          role="tablist"
          aria-label="Hall of Fame category"
          className="flex flex-wrap items-center gap-x-3.5 sm:gap-x-5 gap-y-1"
        >
          <button
            type="button"
            role="tab"
            data-testid="hof-tab-prime"
            aria-selected={activeTab === "prime"}
            onClick={() => selectTab("prime")}
            className={cn(
              "inline-flex items-baseline gap-1.5 pb-2 text-[13.5px] border-b-2 transition-colors cursor-pointer whitespace-nowrap",
              activeTab === "prime"
                ? "border-oxblood text-ink font-semibold"
                : "border-transparent text-ink-secondary hover:text-ink"
            )}
          >
            <span>Prime curves</span>
            <span className="text-xs text-ink-muted tabular">({activePrimeLadder.length})</span>
          </button>

          <button
            type="button"
            role="tab"
            data-testid="hof-tab-pairing"
            aria-selected={activeTab === "pairing"}
            onClick={() => selectTab("pairing")}
            className={cn(
              "inline-flex items-baseline gap-1.5 pb-2 text-[13.5px] border-b-2 transition-colors cursor-pointer whitespace-nowrap",
              activeTab === "pairing"
                ? "border-oxblood text-ink font-semibold"
                : "border-transparent text-ink-secondary hover:text-ink"
            )}
          >
            <span>Pairing-friendly</span>
            <span className="text-xs text-ink-muted tabular">({activePairingLadder.length})</span>
          </button>

          {activeAuxiliary.length > 0 && (
            <button
              type="button"
              role="tab"
              data-testid="hof-tab-auxiliary"
              aria-selected={activeTab === "auxiliary"}
              onClick={() => selectTab("auxiliary")}
              className={cn(
                "inline-flex items-baseline gap-1.5 pb-2 text-[13.5px] border-b-2 transition-colors cursor-pointer whitespace-nowrap",
                activeTab === "auxiliary"
                  ? "border-oxblood text-ink font-semibold"
                  : "border-transparent text-ink-secondary hover:text-ink"
              )}
            >
              <span>Auxiliary</span>
              <span className="text-xs text-ink-muted tabular">({activeAuxiliary.length})</span>
            </button>
          )}

          <button
            type="button"
            role="tab"
            data-testid="hof-tab-vault"
            aria-selected={activeTab === "vault"}
            onClick={() => selectTab("vault")}
            className={cn(
              "inline-flex items-baseline gap-1.5 pb-2 text-[13.5px] border-b-2 transition-colors cursor-pointer whitespace-nowrap",
              activeTab === "vault"
                ? "border-oxblood text-ink font-semibold"
                : "border-transparent text-ink-secondary hover:text-ink"
            )}
          >
            <span>The Vault</span>
            <span className="text-xs text-ink-muted tabular">({SPECIAL_KEYS.length})</span>
          </button>
        </div>

        {!isVaultTab && solvedColumns.length > 0 && (
          <button
            type="button"
            onClick={toggleAllMobileCurves}
            className="lg:hidden pb-2 text-xs text-oxblood hover:underline underline-offset-2 cursor-pointer whitespace-nowrap"
          >
            {allMobileExpanded ? "Collapse top 5" : "Expand all top 5"}
          </button>
        )}
      </div>

      {error && (
        <div className="border-y border-crimson/30 py-3.5 flex items-center justify-between gap-3 text-sm text-crimson">
          <span>{error}</span>
          <Button variant="outline" size="sm" onClick={() => void load()}>
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Retry</span>
          </Button>
        </div>
      )}

      {loading && !data ? (
        <div className="grid grid-cols-3 sm:grid-cols-6 gap-1">
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className="h-56 bg-linen/30 animate-pulse" />
          ))}
        </div>
      ) : data && isVaultTab ? (
        /* The Vault: Famous Public Keys / Special Challenges Hall of Fame */
        <section
          aria-label="Famous public keys Hall of Fame"
          data-testid="hof-vault-section"
          className="space-y-4"
        >
          <p className="text-xs text-ink-secondary max-w-[74ch]">
            Historical and production elliptic-curve keys tracked as permanent special challenges.
            Valid signatures enter offline validation before publishing or flipping the global canary.
          </p>

          <div className="space-y-1">
            <div className="hidden sm:grid sm:grid-cols-[minmax(0,1fr)_188px_220px] items-baseline gap-x-4 px-3.5 pb-1.5 text-xs font-medium text-ink-muted">
              <span className="pl-[22px]">Famous public key</span>
              <span>Curve &amp; work</span>
              <span className="text-right pr-6">Hall of Fame status</span>
            </div>

            <ul className="space-y-[2px]" data-testid="hof-vault-list">
              {specialRecords.map((item) => {
                const pres = CURVE_PRESENTATION[item.curveId];
                const meta = getCurveMeta(item.curveId);
                const decExp = decimalOrderExp(pres.log2Work);
                const scalePct = Math.min(
                  100,
                  Math.max(8, Math.round((pres.log2Work / SHARED_LOG2_SCALE_MAX) * 100))
                );
                const isBreached = item.totalSolves > 0 && item.firstBreak !== null;
                const firstDate = item.firstBreak
                  ? new Date(item.firstBreak.verifiedAtMs).toISOString().slice(0, 10)
                  : null;
                const washStyle = {
                  "--row-wash": isBreached
                    ? `linear-gradient(90deg, color-mix(in srgb, var(--accent-crimson) 18%, var(--bg-paper-lift)) 0%, color-mix(in srgb, var(--accent-crimson) 7%, var(--bg-paper-lift)) 100%)`
                    : pres.rowWash,
                  "--row-wash-hover": isBreached
                    ? `color-mix(in srgb, var(--accent-crimson) 22%, var(--bg-paper-lift))`
                    : pres.rowWashHover,
                } as CSSProperties;

                return (
                  <li key={item.slug} data-hof-special={item.slug}>
                    <Link
                      to={`/vault/${item.slug}`}
                      style={washStyle}
                      className="ledger-specimen-row group block sm:grid sm:grid-cols-[minmax(0,1fr)_188px_220px] sm:items-center gap-x-4 py-2.5 px-3 sm:px-3.5 transition-colors"
                    >
                      <div className="min-w-0">
                        <div className="flex items-baseline gap-2 min-w-0">
                          <CurveGlyph curveId={item.curveId} color={pres.accent} size={13} />
                          <span className="text-[14px] font-semibold tracking-[-0.015em] text-ink group-hover:text-oxblood transition-colors truncate">
                            {item.name}
                          </span>
                          <span className="text-[11px] text-ink-muted tabular shrink-0">
                            {item.year}
                          </span>
                        </div>
                        <p className="mt-0.5 pl-[21px] text-xs text-ink-secondary sm:truncate">
                          {item.shortContext}
                        </p>
                      </div>

                      <div className="mt-1.5 pl-[21px] sm:mt-0 sm:pl-0 flex items-center gap-2.5 tabular">
                        <div className="flex-1 min-w-0 space-y-1">
                          <div className="flex items-baseline justify-between gap-2 text-[11.5px]">
                            <span
                              style={{ color: pres.accent }}
                              className="font-semibold whitespace-nowrap"
                            >
                              {shortColumnName(item.curveId)}
                            </span>
                            <span className="text-ink-muted whitespace-nowrap">
                              <Pow2 exp={pres.log2Work} approx={pres.rhoApprox} />{" "}
                              <span className="text-[10px] text-ink-faint">
                                (~10<Sup>{decExp}</Sup>)
                              </span>
                            </span>
                          </div>
                          <div
                            aria-hidden="true"
                            className="relative h-[3px] w-full rounded-[1px] bg-ink/10"
                          >
                            <div
                              className="h-full rounded-[1px]"
                              style={{
                                width: `${scalePct}%`,
                                backgroundColor: pres.accent,
                                opacity: isBreached ? 0.95 : 0.55,
                              }}
                            />
                          </div>
                        </div>
                      </div>

                      <div className="mt-1.5 pl-[21px] sm:mt-0 sm:pl-0 flex items-center justify-between sm:justify-end gap-2.5 sm:text-right">
                        <div className="min-w-0">
                          {isBreached && item.firstBreak && firstDate ? (
                            <>
                              <div className="text-xs font-semibold text-crimson whitespace-nowrap">
                                Breached · {item.firstBreak.handle}
                              </div>
                              <div className="text-[11px] text-ink-body tabular whitespace-nowrap">
                                {formatReadableUtcDate(firstDate)}
                                {item.totalSolves > 1 ? ` · +${item.totalSolves - 1} more` : ""}
                              </div>
                            </>
                          ) : item.pendingValidationCount > 0 ? (
                            <div className="font-editorial italic text-xs text-ochre whitespace-nowrap">
                              Pending validation
                            </div>
                          ) : (
                            <div
                              className="font-editorial italic text-xs text-ink-muted whitespace-nowrap"
                              title={`Expected work: ${meta.expectedRhoOps}`}
                            >
                              Unbroken
                            </div>
                          )}
                        </div>
                        <ArrowRight className="h-3.5 w-3.5 text-ink-muted/80 group-hover:text-oxblood transition-transform duration-150 group-hover:translate-x-0.5 shrink-0" />
                      </div>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>

          <div className="pt-1 flex justify-end">
            <Link
              to="/vault"
              className="inline-flex items-center gap-1.5 text-xs text-oxblood hover:underline underline-offset-2"
            >
              <span>Inspect public keys &amp; submit in The Vault</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </section>
      ) : data ? (
        <div className="space-y-9">
          {isAuxTab && (
            <p className="text-xs text-ink-secondary max-w-[74ch]">
              Historical, specialized, and secondary curves tracked alongside the main Prime and
              Pairing ladders. Every active auxiliary curve also appears on its track&apos;s scaling
              chart.
            </p>
          )}

          {/* Desktop (>= lg): Open-paper mineral stalactite gallery */}
          <section
            aria-label="Fastest verified breaks gallery"
            data-testid="hof-desktop-gallery"
            className="hidden lg:block"
          >
            {isAuxTab ? (
              <div className="space-y-4">
                {aboveColumns.length > 0 && (
                  <div
                    className="grid gap-[3px]"
                    style={{
                      gridTemplateColumns: `repeat(${aboveColumns.length}, minmax(150px, 210px))`,
                    }}
                  >
                    {aboveColumns.map(renderDesktopColumn)}
                  </div>
                )}

                {prodColumns.length > 0 && (
                  <>
                    <div
                      aria-label="Production use line"
                      className="flex items-center gap-3 pt-1 select-none"
                      title="Production use line: auxiliary curves below carry production-level security margins"
                    >
                      <span
                        className={cn(
                          "font-editorial italic text-[13px] font-medium shrink-0",
                          anyProdBreached ? "text-crimson" : "text-prod-line"
                        )}
                      >
                        Production use line
                      </span>
                      <div
                        aria-hidden="true"
                        className="flex-1 h-[1.5px]"
                        style={{
                          background: `linear-gradient(90deg, ${
                            anyProdBreached ? "var(--accent-crimson)" : "var(--accent-prod-line)"
                          } 0%, ${
                            anyProdBreached ? "var(--accent-crimson)" : "var(--accent-prod-line)"
                          } 82%, transparent 100%)`,
                        }}
                      />
                    </div>

                    <div
                      className="grid gap-[3px]"
                      style={{
                        gridTemplateColumns: `repeat(${prodColumns.length}, minmax(150px, 210px))`,
                      }}
                    >
                      {prodColumns.map(renderDesktopColumn)}
                    </div>
                  </>
                )}
              </div>
            ) : columns.length > 12 ? (
              <div className="space-y-4">
                {/* Pre-production curves across full width, zero truncation */}
                <div
                  className="grid gap-[3px]"
                  style={{
                    gridTemplateColumns: `repeat(${aboveColumns.length}, minmax(0, 1fr))`,
                  }}
                >
                  {aboveColumns.map(renderDesktopColumn)}
                </div>

                {/* Horizontal Production Use Line separating pre-production stepping stones from production canaries */}
                <div
                  aria-label="Production use line"
                  className="flex items-center gap-3 pt-1 select-none"
                  title="Production use line: curves below protect live internet infrastructure"
                >
                  <span
                    className={cn(
                      "font-editorial italic text-[13px] font-medium shrink-0",
                      anyProdBreached ? "text-crimson" : "text-prod-line"
                    )}
                  >
                    Production use line
                  </span>
                  <div
                    aria-hidden="true"
                    className="flex-1 h-[1.5px]"
                    style={{
                      background: `linear-gradient(90deg, ${
                        anyProdBreached ? "var(--accent-crimson)" : "var(--accent-prod-line)"
                      } 0%, ${
                        anyProdBreached ? "var(--accent-crimson)" : "var(--accent-prod-line)"
                      } 82%, transparent 100%)`,
                    }}
                  />
                </div>

                {/* Guarded production curves across full width */}
                <div
                  className="grid gap-[3px]"
                  style={{
                    gridTemplateColumns: `repeat(${prodColumns.length}, minmax(0, 1fr))`,
                  }}
                >
                  {prodColumns.map(renderDesktopColumn)}
                </div>
              </div>
            ) : (
              <div className="flex items-stretch gap-[3px]">
                {/* Pre-production curves */}
                <div
                  className="grid gap-[3px] flex-1 min-w-0"
                  style={{
                    gridTemplateColumns: `repeat(${aboveColumns.length}, minmax(0, 1fr))`,
                  }}
                >
                  {aboveColumns.map(renderDesktopColumn)}
                </div>

                {/* Tapered vertical Production Use Line */}
                {prodColumns.length > 0 && (
                  <>
                    <div
                      aria-label="Production use line"
                      className="relative flex flex-col items-center px-1.5 shrink-0 select-none"
                      title="Production use line: curves to the right protect live infrastructure"
                    >
                      <span aria-hidden="true" style={prodWireStyle} className="w-[1.5px] flex-1" />
                    </div>

                    {/* Guarded production curves */}
                    <div
                      className="grid gap-[3px] shrink-0"
                      style={{
                        width: `${Math.round((prodColumns.length / columns.length) * 100)}%`,
                        gridTemplateColumns: `repeat(${prodColumns.length}, minmax(0, 1fr))`,
                      }}
                    >
                      {prodColumns.map(renderDesktopColumn)}
                    </div>
                  </>
                )}
              </div>
            )}
          </section>

          {/* Mobile & Tablet (< lg): Open-paper scannable specimen ledger with tap-to-expand Top 5 */}
          <section
            aria-label="Fastest verified breaks list"
            data-testid="hof-mobile-ledger"
            className="lg:hidden space-y-[2px]"
          >
            {[
              { key: "above", items: aboveColumns },
              { key: "prod", items: prodColumns },
            ]
              .filter((g) => g.items.length > 0)
              .map((group) => (
                <div key={group.key} className="space-y-[2px]">
                  {group.key === "prod" && (
                    <div
                      role="separator"
                      aria-label="Production use line"
                      className="flex items-center gap-3 py-2.5 px-0.5"
                    >
                      <span
                        className={cn(
                          "font-editorial italic text-[12.5px] font-medium shrink-0",
                          anyProdBreached ? "text-crimson" : "text-prod-line"
                        )}
                      >
                        Production use line
                      </span>
                      <div
                        className={cn(
                          "flex-1 border-t-[1.5px] border-dashed",
                          anyProdBreached ? "border-crimson/70" : "border-prod-line/70"
                        )}
                      />
                    </div>
                  )}

                  {group.items.map((col) => {
                    const decExp = decimalOrderExp(col.pres.log2Work);
                    const isSolved = col.totalSolves > 0 && col.records.length > 0;
                    const first = col.records[0];
                    const isExpanded = Boolean(expandedMobile[col.curveId]);

                    if (!isSolved || !first) {
                      const quietWash = {
                        "--row-wash": `linear-gradient(90deg, color-mix(in srgb, ${col.pres.accent} 7%, var(--bg-paper-lift)) 0%, color-mix(in srgb, ${col.pres.accent} 3%, var(--bg-paper-lift)) 100%)`,
                        "--row-wash-hover": `color-mix(in srgb, ${col.pres.accent} 12%, var(--bg-paper-lift))`,
                      } as CSSProperties;

                      return (
                        <Link
                          key={col.curveId}
                          to={`/curve/${col.curveId}`}
                          data-hof-mobile-curve={col.curveId}
                          style={quietWash}
                          className="ledger-specimen-row flex items-baseline justify-between gap-3 px-3 py-2"
                        >
                          <div className="flex items-baseline gap-2 min-w-0">
                            <span className="inline-flex items-center gap-1.5 text-[13px] font-medium text-ink-secondary">
                              <CurveGlyph curveId={col.curveId} color={col.pres.accent} size={12} />
                              <span className="truncate">{shortColumnName(col.curveId)}</span>
                            </span>
                            <span
                              style={{ color: col.pres.accent }}
                              className="text-[11px] font-medium opacity-80 tabular whitespace-nowrap"
                            >
                              <Pow2 exp={col.pres.log2Work} approx={col.pres.rhoApprox} />
                            </span>
                            <span className="text-[10px] text-ink-faint tabular whitespace-nowrap">
                              ~10<Sup>{decExp}</Sup>
                            </span>
                            {hasMixedAuxTracks && (
                              <span className="text-[10px] text-ink-muted shrink-0">
                                · {col.meta.track === "pairing" ? "Pairing" : "Prime"}
                              </span>
                            )}
                          </div>
                          <span
                            className={cn(
                              "font-editorial italic text-[11.5px] shrink-0",
                              col.pendingValidationCount > 0 ? "text-ochre" : "text-ink-faint"
                            )}
                          >
                            {col.pendingValidationCount > 0 ? "Pending validation" : "Unbroken"}
                          </span>
                        </Link>
                      );
                    }

                    const firstBarPct = logTimeBarPct(first.solveMs);
                    const solvedWash = {
                      "--row-wash": `linear-gradient(90deg, color-mix(in srgb, ${col.pres.accent} 24%, var(--bg-paper-lift)) 0%, color-mix(in srgb, ${col.pres.accent} 13%, var(--bg-paper-lift)) 65%, color-mix(in srgb, ${col.pres.accent} 7%, var(--bg-paper-lift)) 100%)`,
                      "--row-wash-hover": `color-mix(in srgb, ${col.pres.accent} 28%, var(--bg-paper-lift))`,
                    } as CSSProperties;

                    return (
                      <div
                        key={col.curveId}
                        data-hof-mobile-curve={col.curveId}
                        data-hof-mobile-expanded={isExpanded ? "true" : "false"}
                        className="space-y-[1px]"
                      >
                        <button
                          type="button"
                          aria-expanded={isExpanded}
                          onClick={() => toggleMobileCurve(col.curveId)}
                          style={solvedWash}
                          className="ledger-specimen-row relative w-full text-left px-3 pt-2.5 pb-3 cursor-pointer"
                        >
                          <div className="flex items-baseline justify-between gap-2">
                            <div className="flex items-baseline gap-2 min-w-0">
                              <span className="inline-flex items-center gap-1.5 text-[14px] font-semibold text-ink">
                                <CurveGlyph curveId={col.curveId} color={col.pres.accent} size={13} />
                                <span className="truncate">{shortColumnName(col.curveId)}</span>
                              </span>
                              <span
                                style={{ color: col.pres.accent }}
                                className="text-[11.5px] font-semibold tabular whitespace-nowrap"
                              >
                                <Pow2 exp={col.pres.log2Work} approx={col.pres.rhoApprox} />
                              </span>
                              <span className="text-[10.5px] text-ink-muted tabular whitespace-nowrap">
                                ~10<Sup>{decExp}</Sup>
                              </span>
                              {hasMixedAuxTracks && (
                                <span className="text-[10px] text-ink-muted shrink-0">
                                  · {col.meta.track === "pairing" ? "Pairing" : "Prime"}
                                </span>
                              )}
                            </div>

                            <div className="inline-flex items-center gap-1.5 shrink-0">
                              <span
                                title={`Exact elapsed: ${formatDurationMs(first.solveMs)}`}
                                className="text-[13.5px] font-semibold text-ink tabular whitespace-nowrap"
                              >
                                {formatCompactDurationMs(first.solveMs)}
                              </span>
                              {isExpanded ? (
                                <ChevronDown className="h-3.5 w-3.5 text-ink-muted" />
                              ) : (
                                <ChevronRight className="h-3.5 w-3.5 text-ink-muted" />
                              )}
                            </div>
                          </div>

                          <div className="mt-1 pl-[19px] flex items-baseline justify-between gap-2 text-xs">
                            <span className="text-ink-body truncate">
                              <span className="text-ink-muted">#1</span> {first.handle}
                            </span>
                            <span
                              style={{ color: col.pres.accent }}
                              className="text-[11px] font-medium tabular shrink-0"
                            >
                              {col.totalSolves.toLocaleString("en-US")}{" "}
                              {col.totalSolves === 1 ? "break" : "breaks"}
                            </span>
                          </div>

                          {/* Log-time duration bar at foot of row */}
                          <span
                            aria-hidden="true"
                            className="pointer-events-none absolute left-3 bottom-1 h-[2px] rounded-[1px]"
                            style={{
                              width: `calc((100% - 24px) * ${firstBarPct / 100})`,
                              backgroundColor: col.pres.accent,
                              opacity: 0.72,
                            }}
                          />
                        </button>

                        {/* Expanded Top 5 stepped mineral rows */}
                        {isExpanded && (
                          <div className="animate-reveal space-y-[1px]">
                            <ol className="space-y-[1px]">
                              {col.records.map((entry, idx) => {
                                const mixPct = Math.max(10, 19 - idx * 2);
                                const rowBarPct = logTimeBarPct(entry.solveMs);
                                const rowStyle = {
                                  backgroundColor: `color-mix(in srgb, ${col.pres.accent} ${mixPct}%, var(--bg-paper-lift))`,
                                } as CSSProperties;

                                return (
                                  <li
                                    key={entry.id}
                                    style={rowStyle}
                                    className="relative px-3 py-2 flex items-baseline justify-between gap-3 text-xs"
                                  >
                                    <div className="flex items-baseline gap-2.5 min-w-0">
                                      <span className="text-[11px] font-mono text-ink-muted tabular w-3.5 shrink-0">
                                        #{idx + 1}
                                      </span>
                                      <Link
                                        to={`/solver/${encodeURIComponent(entry.handle)}`}
                                        className="font-medium text-ink hover:text-oxblood truncate"
                                      >
                                        {entry.handle}
                                      </Link>
                                    </div>
                                    <Link
                                      to={`/proof/${entry.id}`}
                                      title={`Exact elapsed: ${formatDurationMs(entry.solveMs)}`}
                                      className={cn(
                                        "tabular whitespace-nowrap shrink-0 text-ink hover:text-oxblood",
                                        idx === 0 ? "font-semibold" : "font-medium"
                                      )}
                                    >
                                      {formatCompactDurationMs(entry.solveMs)}
                                    </Link>
                                    <span
                                      aria-hidden="true"
                                      className="pointer-events-none absolute left-3 bottom-0.5 h-[1.5px] rounded-[1px]"
                                      style={{
                                        width: `calc((100% - 24px) * ${rowBarPct / 100})`,
                                        backgroundColor: col.pres.accent,
                                        opacity: idx === 0 ? 0.65 : 0.35,
                                      }}
                                    />
                                  </li>
                                );
                              })}
                            </ol>

                            <Link
                              to={`/curve/${col.curveId}`}
                              style={{
                                color: col.pres.accent,
                                backgroundColor: `color-mix(in srgb, ${col.pres.accent} 8%, var(--bg-paper))`,
                              }}
                              className="flex items-center justify-between px-3 py-2 text-xs font-medium tabular hover:underline underline-offset-2"
                            >
                              <span>
                                {col.remaining > 0
                                  ? `+${col.remaining.toLocaleString("en-US")} more verified ${col.remaining === 1 ? "break" : "breaks"}`
                                  : `Inspect ${shortColumnName(col.curveId)} ledger`}
                              </span>
                              <ArrowRight className="h-3.5 w-3.5 shrink-0" />
                            </Link>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              ))}
          </section>

          {/* Subtle monograph log-log chart (shown on Prime and Pairing tracks; includes auxiliary curves on each track) */}
          {(activeTab === "prime" || activeTab === "pairing") && (
            <HallOfFameScalingChart
              track={activeTab}
              utcDate={today}
              recordsById={byId}
              onOpenCurve={(curveId) => navigate(`/curve/${curveId}`)}
            />
          )}
        </div>
      ) : null}
    </main>
  );
}
