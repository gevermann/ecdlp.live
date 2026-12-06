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
    <section className="space-y-4 border-t border-[#1B1414]/15 pt-5">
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
                ? "text-[#6D2222] font-medium underline underline-offset-4 decoration-[#6D2222]"
                : "text-[#6D5D57] hover:text-[#1B1414]"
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
                ? "text-[#6D2222] font-medium underline underline-offset-4 decoration-[#6D2222]"
                : "text-[#6D5D57] hover:text-[#1B1414]"
            )}
          >
            All-time fastest
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[11px]">
          <button
            type="button"
            onClick={() => onCurveFilterChange("all")}
            className={cn(
              "cursor-pointer",
              curveFilter === "all"
                ? "text-[#6D2222] font-medium underline underline-offset-4"
                : "text-[#6D5D57] hover:text-[#1B1414]"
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
                  ? "text-[#6D2222] font-medium underline underline-offset-4"
                  : "text-[#6D5D57] hover:text-[#1B1414]"
              )}
            >
              {c.displayName.split(" ")[0]}
            </button>
          ))}
        </div>
      </div>

      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-[11.5px] text-[#6D5D57]">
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
                className="editorial-link text-[#6D2222] cursor-pointer"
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
        <p className="py-6 text-xs text-[#6D5D57]">Loading verified proofs…</p>
      ) : entries.length === 0 ? (
        <p className="py-6 text-sm text-[#6D5D57]">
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
