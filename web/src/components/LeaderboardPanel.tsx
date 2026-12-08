import { ChevronDown, X } from "lucide-react";
import { cn } from "@/lib/format";
import { CurveGlyph } from "@/components/CurveGlyph";
import { ProofLedgerTable } from "@/components/ProofLedgerTable";
import type { LeaderboardEntry } from "@/lib/api";
import { CURVE_PRESENTATION } from "@/lib/humanCopy";
import {
  getActiveCurves,
  getActivePairingCurves,
  getActivePrimeCurves,
  getCurveMeta,
  isLedgerFastestOnlyCurve,
  todayUtcDate,
  type CurveId,
  type CurveTrack,
} from "@worker/curves";

interface LeaderboardPanelProps {
  scope: "daily" | "alltime";
  onScopeChange: (scope: "daily" | "alltime") => void;
  curveFilter: CurveId | "all";
  onCurveFilterChange: (curve: CurveId | "all") => void;
  track?: CurveTrack;
  onOpenCurve?: (curveId: CurveId) => void;
  utcDate: string;
  entries: LeaderboardEntry[];
  loading: boolean;
}

export function LeaderboardPanel({
  scope,
  onScopeChange,
  curveFilter,
  onCurveFilterChange,
  track,
  onOpenCurve,
  utcDate,
  entries,
  loading,
}: LeaderboardPanelProps) {
  const effectiveDate = utcDate || todayUtcDate();
  const curvesForTrack =
    track === "pairing"
      ? getActivePairingCurves(effectiveDate)
      : track === "prime"
        ? getActivePrimeCurves(effectiveDate)
        : getActiveCurves(effectiveDate);

  return (
    <section className="space-y-4 pt-2">
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2.5 border-b border-ink/12">
        <div
          role="tablist"
          aria-label="Leaderboard scope"
          className="flex items-center gap-5 -mb-px text-xs"
        >
          <button
            role="tab"
            type="button"
            aria-selected={scope === "daily"}
            onClick={() => onScopeChange("daily")}
            className={cn(
              "pb-2 border-b-2 cursor-pointer transition-colors whitespace-nowrap",
              scope === "daily"
                ? "border-oxblood text-ink font-semibold"
                : "border-transparent text-ink-secondary hover:text-ink"
            )}
          >
            Daily ({utcDate})
          </button>
          <button
            role="tab"
            type="button"
            aria-selected={scope === "alltime"}
            onClick={() => onScopeChange("alltime")}
            className={cn(
              "pb-2 border-b-2 cursor-pointer transition-colors whitespace-nowrap",
              scope === "alltime"
                ? "border-oxblood text-ink font-semibold"
                : "border-transparent text-ink-secondary hover:text-ink"
            )}
          >
            All-time fastest
          </button>
        </div>

        <div className="flex items-center gap-2 pb-1.5">
          <label htmlFor="ledger-curve-select" className="text-xs text-ink-muted">
            Curve
          </label>
          <div className="relative flex items-center">
            {curveFilter !== "all" && (
              <span
                aria-hidden="true"
                className="pointer-events-none absolute left-2 flex items-center"
              >
                <CurveGlyph
                  curveId={curveFilter}
                  color={CURVE_PRESENTATION[curveFilter].accent}
                  size={12}
                />
              </span>
            )}
            <select
              id="ledger-curve-select"
              aria-label="Filter proof ledger by curve"
              value={curveFilter}
              onChange={(e) => onCurveFilterChange(e.target.value as CurveId | "all")}
              className={cn(
                "h-7 appearance-none rounded-[2px] border border-ink/18 bg-paper-lift pr-6 text-xs font-medium text-ink hover:border-ink/35 focus-visible:outline-2 focus-visible:outline-oxblood cursor-pointer",
                curveFilter !== "all" ? "pl-6" : "pl-2"
              )}
            >
              <option value="all">All ({curvesForTrack.length})</option>
              {curvesForTrack.map((c) => (
                <option key={c.id} value={c.id}>
                  {CURVE_PRESENTATION[c.id].curveName}
                </option>
              ))}
            </select>
            <ChevronDown
              aria-hidden="true"
              className="pointer-events-none absolute right-1.5 h-3 w-3 text-ink-muted"
            />
          </div>
          {curveFilter !== "all" && (
            <button
              type="button"
              onClick={() => onCurveFilterChange("all")}
              aria-label="Clear curve filter"
              className="inline-flex items-center gap-0.5 text-xs text-ink-muted hover:text-oxblood cursor-pointer"
            >
              <X className="h-3 w-3" />
              <span>Clear</span>
            </button>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-[11.5px] text-ink-faint">
        {curveFilter === "all" ? (
          <span>
            {track === "pairing"
              ? "Fastest proof only for SS-36/52 · all verified proofs for SS-128 and larger."
              : "Fastest proof only for ≤64-bit curves · all verified proofs for 80-bit and larger."}
          </span>
        ) : isLedgerFastestOnlyCurve(curveFilter) ? (
          <>
            <span>Fastest verified proof only for {getCurveMeta(curveFilter).displayName}.</span>
            {onOpenCurve && (
              <button
                type="button"
                onClick={() => onOpenCurve(curveFilter)}
                className="editorial-link text-oxblood cursor-pointer"
              >
                All {getCurveMeta(curveFilter).displayName} solves →
              </button>
            )}
          </>
        ) : (
          <span>All verified proofs for {getCurveMeta(curveFilter).displayName}.</span>
        )}
      </div>

      {loading ? (
        <p className="py-6 text-xs text-ink-faint">Loading verified proofs…</p>
      ) : entries.length === 0 ? (
        <p className="py-6 text-sm text-ink-faint">
          No confirmed breaks recorded for this filter.
        </p>
      ) : (
        <ProofLedgerTable
          entries={entries}
          showCurveColumn
          showDateSubtitle
          curveAccent={curveFilter !== "all" ? CURVE_PRESENTATION[curveFilter].accent : undefined}
          initialCount={8}
          onOpenCurve={onOpenCurve}
        />
      )}
    </section>
  );
}
