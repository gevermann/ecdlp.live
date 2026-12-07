import { cn } from "@/lib/format";
import { ProofLedgerTable } from "@/components/ProofLedgerTable";
import type { LeaderboardEntry } from "@/lib/api";
import {
  ALL_CURVES,
  getCurveMeta,
  isLedgerFastestOnlyCurve,
  PAIRING_CURVES,
  PRIME_CURVES,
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
  const curvesForTrack =
    track === "pairing"
      ? PAIRING_CURVES
      : track === "prime"
        ? PRIME_CURVES
        : ALL_CURVES;

  return (
    <section className="space-y-4 border-t border-ink/15 pt-5">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <div role="tablist" aria-label="Leaderboard scope" className="flex items-center gap-4 text-xs">
          <button
            role="tab"
            type="button"
            aria-selected={scope === "daily"}
            onClick={() => onScopeChange("daily")}
            className={cn(
              "cursor-pointer transition-colors",
              scope === "daily"
                ? "text-oxblood font-medium underline underline-offset-4 decoration-oxblood"
                : "text-ink-faint hover:text-ink"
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
              "cursor-pointer transition-colors",
              scope === "alltime"
                ? "text-oxblood font-medium underline underline-offset-4 decoration-oxblood"
                : "text-ink-faint hover:text-ink"
            )}
          >
            All-time fastest
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
          <button
            type="button"
            onClick={() => onCurveFilterChange("all")}
            className={cn(
              "cursor-pointer",
              curveFilter === "all"
                ? "text-oxblood font-medium underline underline-offset-4"
                : "text-ink-faint hover:text-ink"
            )}
          >
            all
          </button>
          {curvesForTrack.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => onCurveFilterChange(c.id)}
              className={cn(
                "cursor-pointer whitespace-nowrap",
                curveFilter === c.id
                  ? "text-oxblood font-medium underline underline-offset-4"
                  : "text-ink-faint hover:text-ink"
              )}
            >
              {c.displayName.split(" ")[0]}
            </button>
          ))}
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
          onOpenCurve={onOpenCurve}
        />
      )}
    </section>
  );
}
