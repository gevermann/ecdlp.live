import { useCallback, useEffect, useState, type CSSProperties } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { ArrowLeft, ArrowRight, ChevronDown, ChevronRight, RefreshCw } from "lucide-react";
import { CurveGlyph } from "@/components/CurveGlyph";
import { HallOfFameScalingChart } from "@/components/HallOfFameScalingChart";
import { Pow2, Sup } from "@/components/MathText";
import { Button } from "@/components/ui/button";
import {
  fetchHallOfFame,
  type BreachedCanaryAlert,
  type BreachedSpecialKeyAlert,
  type HallOfFameCurveRecord,
  type HallOfFameResponse,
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
  getActivePairingCurves,
  getActivePrimeCurves,
  isBelowProductionLine,
  todayUtcDate,
  type CurveId,
  type CurveTrack,
} from "@worker/curves";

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

export function HallOfFamePage({
  onBreachedCanaries,
  onBreachedSpecialKeys,
}: HallOfFamePageProps) {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const activeTrack: CurveTrack =
    searchParams.get("track")?.toLowerCase() === "pairing" ? "pairing" : "prime";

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

  function selectTrack(next: CurveTrack) {
    if (next === "pairing") {
      setSearchParams({ track: "pairing" }, { replace: true });
    } else {
      setSearchParams({}, { replace: true });
    }
  }

  const today = todayUtcDate();
  const activePrimeCurves = getActivePrimeCurves(today);
  const activePairingCurves = getActivePairingCurves(today);

  const byId = new Map<CurveId, HallOfFameCurveRecord>(
    (data?.curveRecords ?? []).map((r) => [r.curveId, r])
  );

  const trackCurveIds: readonly CurveId[] = (
    activeTrack === "pairing" ? activePairingCurves : activePrimeCurves
  ).map((c) => c.id);

  const columns = trackCurveIds.map((id) => {
    const rec = byId.get(id);
    const records: LeaderboardEntry[] =
      rec?.topRecords && rec.topRecords.length > 0
        ? rec.topRecords
        : rec?.fastestRecord
          ? [rec.fastestRecord]
          : [];
    const totalSolves = rec?.totalSolves ?? records.length;
    const remaining = Math.max(0, totalSolves - records.length);
    return {
      curveId: id,
      pres: CURVE_PRESENTATION[id],
      isProduction: isBelowProductionLine(id),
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
    const scalePct = Math.min(100, Math.max(8, Math.round((col.pres.log2Work / SHARED_LOG2_SCALE_MAX) * 100)));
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
        {/* Open-paper mineral column header — zero top accent bar or spreadsheet box chrome */}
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
              "flex items-center gap-1 text-[11px] xl:text-[11.5px] leading-tight tracking-[-0.02em] whitespace-nowrap transition-colors",
              isSolvedCurve
                ? "font-semibold text-ink group-hover:text-oxblood"
                : "font-medium text-ink-secondary group-hover:text-oxblood"
            )}
          >
            <CurveGlyph curveId={col.curveId} color={col.pres.accent} size={10} />
            <span className="truncate">{shortColumnName(col.curveId)}</span>
          </div>

          <div className="mt-1.5 flex items-baseline justify-between gap-1 tabular">
            <span
              style={{ color: col.pres.accent }}
              className="text-[11.5px] font-semibold leading-none"
            >
              <Pow2 exp={col.pres.log2Work} approx={col.pres.rhoApprox} />
            </span>
            <span
              className="text-[9.5px] text-ink-muted leading-none"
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

        {/* Floating vibrant specimen tiles ONLY where verified breaks exist — zero empty grid boxes */}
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

            {/* Artistic-director "stacked archive pages" depth skirt spilling onto open rag paper */}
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
          <div className="px-2 pt-2.5 text-[11px] font-editorial italic text-ink-faint/80">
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
          to={activeTrack === "pairing" ? "/pairings" : "/"}
          className="inline-flex items-center gap-1.5 text-xs text-ink-secondary hover:text-oxblood transition-colors"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Back to leaderboard</span>
        </Link>

        <h1 className="font-editorial text-[clamp(1.85rem,3.4vw,2.4rem)] font-medium tracking-[-0.02em] leading-[1.08] text-ink">
          Hall of Fame
        </h1>

        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[12.5px] text-ink-muted">
          <span>Top 5 fastest verified breaks per curve</span>
          {data && (
            <>
              <span className="hidden sm:inline text-ink-faint">·</span>
              <span className="tabular">
                <span className="font-medium text-ink">
                  {trackTotalSolves.toLocaleString("en-US")}
                </span>{" "}
                verified breaks across{" "}
                <span className="font-medium text-ink">
                  {trackSolvedCurves} of {columns.length}
                </span>{" "}
                {activeTrack === "pairing" ? "pairing curves" : "prime curves"}
              </span>
            </>
          )}
        </div>
      </section>

      {/* Parallel Track Switcher — exact parity with HomePage */}
      <div
        role="tablist"
        aria-label="Hall of Fame track"
        className="flex flex-wrap items-baseline justify-between gap-3"
      >
        <div className="flex items-center gap-5">
          <button
            type="button"
            role="tab"
            data-testid="hof-tab-prime"
            aria-selected={activeTrack === "prime"}
            onClick={() => selectTrack("prime")}
            className={cn(
              "inline-flex items-baseline gap-1.5 pb-2 text-[13.5px] border-b-2 transition-colors cursor-pointer whitespace-nowrap",
              activeTrack === "prime"
                ? "border-oxblood text-ink font-semibold"
                : "border-transparent text-ink-secondary hover:text-ink"
            )}
          >
            <span>Prime curves</span>
            <span className="text-xs text-ink-muted tabular">({activePrimeCurves.length})</span>
          </button>
          <button
            type="button"
            role="tab"
            data-testid="hof-tab-pairing"
            aria-selected={activeTrack === "pairing"}
            onClick={() => selectTrack("pairing")}
            className={cn(
              "inline-flex items-baseline gap-1.5 pb-2 text-[13.5px] border-b-2 transition-colors cursor-pointer whitespace-nowrap",
              activeTrack === "pairing"
                ? "border-oxblood text-ink font-semibold"
                : "border-transparent text-ink-secondary hover:text-ink"
            )}
          >
            <span>Pairing-friendly</span>
            <span className="text-xs text-ink-muted tabular">({activePairingCurves.length})</span>
          </button>
        </div>

        {solvedColumns.length > 0 && (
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
      ) : data ? (
        <div className="space-y-9">
          {/* Desktop (>= lg): Open-paper mineral stalactite gallery (two stacked bands when >13 curves so every curve name stays unclipped) */}
          <section
            aria-label="Fastest verified breaks gallery"
            data-testid="hof-desktop-gallery"
            className="hidden lg:block"
          >
            {columns.length > 12 ? (
              <div className="space-y-4">
                {/* Pre-production curves (12 columns across full width, zero truncation) */}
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

                {/* Guarded production curves (6 columns across full width, zero clipping) */}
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
            ].map((group, groupIdx) => (
              <div key={group.key} className="space-y-[2px]">
                {groupIdx === 1 && (
                  <div
                    aria-label="Production use line"
                    className="flex items-center gap-3 py-2.5 px-0.5"
                  >
                    <span className="font-editorial italic text-[12.5px] font-medium text-prod-line shrink-0">
                      Production use line
                    </span>
                    <div className="flex-1 border-t-[1.5px] border-dashed border-prod-line/70" />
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

                        {/* Log-time duration bar at foot of row so time scale reads while scanning */}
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
                                ? `+${col.remaining.toLocaleString("en-US")} more verified breaks`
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

          {/* Subtle monograph log-log chart: observed breaks vs. expected generic algorithm scaling */}
          <HallOfFameScalingChart
            track={activeTrack}
            recordsById={byId}
            onOpenCurve={(curveId) => navigate(`/curve/${curveId}`)}
          />
        </div>
      ) : null}
    </main>
  );
}
