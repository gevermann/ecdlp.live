import { useState } from "react";
import { Check, CheckCircle2, Copy, Download, ShieldCheck, AlertCircle, Trophy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn, formatDurationMs, middleTruncate } from "@/lib/format";
import { checkSignatureInBrowser } from "@/lib/crypto";
import { proofBundleUrl, type LeaderboardEntry } from "@/lib/api";
import { ALL_CURVES, type CurveId } from "@worker/curves";

interface LeaderboardPanelProps {
  scope: "daily" | "alltime";
  onScopeChange: (scope: "daily" | "alltime") => void;
  curveFilter: CurveId | "all";
  onCurveFilterChange: (curve: CurveId | "all") => void;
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
  onOpenCurve,
  utcDate,
  entries,
  loading,
}: LeaderboardPanelProps) {
  const [auditState, setAuditState] = useState<
    Record<number, { status: "checking" | "valid" | "invalid"; label?: string }>
  >({});
  const [copiedId, setCopiedId] = useState<number | null>(null);

  async function reverifyEntry(entry: LeaderboardEntry) {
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
    window.setTimeout(() => {
      setCopiedId((cur) => (cur === entry.id ? null : cur));
    }, 1400);
  }

  return (
    <section className="rounded-[4px] border border-[#232B27] bg-[#0D100F] overflow-hidden">
      {/* Header + Scope Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#232B27] px-4 py-3">
        <div className="flex items-center gap-3">
          <h2 className="text-sm font-semibold text-[#EEF2ED]">
            Verified Proof Ledger
          </h2>
          <div
            role="tablist"
            aria-label="Leaderboard scope"
            className="inline-flex rounded-[4px] border border-[#232B27] bg-[#070809] p-0.5"
          >
            <button
              role="tab"
              type="button"
              aria-selected={scope === "daily"}
              onClick={() => onScopeChange("daily")}
              className={cn(
                "px-2.5 py-1 text-xs font-medium rounded-[2px] cursor-pointer whitespace-nowrap",
                scope === "daily"
                  ? "bg-[#1A221E] text-[#EEF2ED]"
                  : "text-[#9CA9A0] hover:text-[#EEF2ED]"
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
                "px-2.5 py-1 text-xs font-medium rounded-[2px] cursor-pointer whitespace-nowrap",
                scope === "alltime"
                  ? "bg-[#1A221E] text-[#EEF2ED]"
                  : "text-[#9CA9A0] hover:text-[#EEF2ED]"
              )}
            >
              All-Time Fastest
            </button>
          </div>
        </div>

        {/* Curve filter bar */}
        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            onClick={() => onCurveFilterChange("all")}
            className={cn(
              "px-2 py-1 rounded-[2px] font-mono text-[11px] border cursor-pointer whitespace-nowrap",
              curveFilter === "all"
                ? "border-[#B8FF00]/50 bg-[#B8FF00]/10 text-[#B8FF00]"
                : "border-[#232B27] bg-[#070809] text-[#9CA9A0] hover:text-[#EEF2ED]"
            )}
          >
            All
          </button>
          {ALL_CURVES.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => onCurveFilterChange(c.id)}
              className={cn(
                "px-2 py-1 rounded-[2px] font-mono text-[11px] border cursor-pointer whitespace-nowrap",
                curveFilter === c.id
                  ? "border-[#B8FF00]/50 bg-[#B8FF00]/10 text-[#B8FF00]"
                  : "border-[#232B27] bg-[#070809] text-[#9CA9A0] hover:text-[#EEF2ED]"
              )}
            >
              {c.displayName.split(" ")[0]}
            </button>
          ))}
        </div>
      </div>

      {/* Table body */}
      {loading ? (
        <div className="px-4 py-10 text-center font-mono text-xs text-[#9CA9A0]">
          Loading verified proofs…
        </div>
      ) : entries.length === 0 ? (
        <div className="px-4 py-10 text-center space-y-1">
          <div className="text-sm font-medium text-[#EEF2ED]">
            No confirmed breaks yet for this filter.
          </div>
          <p className="text-xs text-[#9CA9A0]">
            Run the in-browser 36-bit Pollard&apos;s rho solver or submit a signed proof via CLI to claim First Blood.
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#232B27] bg-[#0A0C0B] font-mono text-[11px] text-[#69776E]">
                <th className="py-2.5 pl-4 pr-3 font-medium">RANK</th>
                <th className="py-2.5 px-3 font-medium">HANDLE</th>
                <th className="py-2.5 px-3 font-medium">CURVE</th>
                <th className="py-2.5 px-3 font-medium">ELAPSED (UTC)</th>
                <th
                  className="py-2.5 px-3 font-medium"
                  title="Optional self-reported local solver compute time (unverified)"
                >
                  COMPUTE (SELF)
                </th>
                <th className="py-2.5 px-3 font-medium">ROUND / DATE</th>
                <th className="py-2.5 px-3 font-medium">SIGNATURE PROOF</th>
                <th className="py-2.5 pl-3 pr-4 text-right font-medium">AUDIT / BUNDLE</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1D2420] text-xs">
              {entries.map((entry) => {
                const audit = auditState[entry.id];
                const isFirst = entry.rank === 1;
                return (
                  <tr
                    key={entry.id}
                    className="hover:bg-[#131815] transition-colors duration-100"
                  >
                    <td className="py-3 pl-4 pr-3 font-mono tabular whitespace-nowrap">
                      {isFirst ? (
                        <span className="inline-flex items-center gap-1 rounded-[2px] border border-[#B8FF00]/45 bg-[#B8FF00]/10 px-1.5 py-0.5 text-[11px] font-semibold text-[#B8FF00]">
                          <Trophy className="h-3 w-3 shrink-0" />
                          #1
                        </span>
                      ) : (
                        <span className="text-[#9CA9A0]">#{entry.rank}</span>
                      )}
                    </td>
                    <td className="py-3 px-3 max-w-[180px]">
                      <div
                        className="font-mono font-medium text-[#EEF2ED] truncate"
                        title={entry.handle}
                      >
                        {entry.handle}
                      </div>
                      {entry.clientMeta && (
                        <div
                          className="text-[11px] text-[#69776E] truncate mt-0.5"
                          title={entry.clientMeta}
                        >
                          {entry.clientMeta}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-3 font-mono whitespace-nowrap">
                      {onOpenCurve ? (
                        <a
                          href={`/curve/${entry.curveId}`}
                          onClick={(e) => {
                            e.preventDefault();
                            onOpenCurve(entry.curveId);
                          }}
                          className="rounded-[2px] border border-[#232B27] bg-[#070809] px-1.5 py-0.5 text-[#EEF2ED] hover:border-[#B8FF00]/50 hover:text-[#B8FF00]"
                        >
                          {entry.curveId}
                        </a>
                      ) : (
                        <span className="rounded-[2px] border border-[#232B27] bg-[#070809] px-1.5 py-0.5 text-[#EEF2ED]">
                          {entry.curveId}
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-3 font-mono font-semibold text-[#B8FF00] tabular whitespace-nowrap">
                      {formatDurationMs(entry.solveMs)}
                    </td>
                    <td className="py-3 px-3 font-mono text-[#9CA9A0] tabular whitespace-nowrap">
                      {entry.computeMs !== null ? formatDurationMs(entry.computeMs) : "—"}
                    </td>
                    <td className="py-3 px-3 font-mono text-[#9CA9A0] tabular whitespace-nowrap">
                      #{entry.round} · {entry.utcDate}
                    </td>
                    <td className="py-3 px-3 font-mono text-[#9CA9A0] whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <span title={entry.signatureHex}>
                          {middleTruncate(entry.signatureHex, 8, 8)}
                        </span>
                        <button
                          type="button"
                          onClick={() => copySig(entry)}
                          aria-label="Copy signature hex"
                          className="p-1 text-[#69776E] hover:text-[#EEF2ED] cursor-pointer"
                        >
                          {copiedId === entry.id ? (
                            <Check className="h-3.5 w-3.5 text-[#B8FF00]" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" />
                          )}
                        </button>
                      </div>
                    </td>
                    <td className="py-3 pl-3 pr-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        {audit?.status === "valid" ? (
                          <span
                            title={audit.label}
                            className="inline-flex items-center gap-1 font-mono text-[11px] text-[#B8FF00]"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                            Verified
                          </span>
                        ) : audit?.status === "invalid" ? (
                          <span className="inline-flex items-center gap-1 font-mono text-[11px] text-[#FF3B3B]">
                            <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                            Mismatch
                          </span>
                        ) : (
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={audit?.status === "checking" || !entry.beaconRandomnessHex}
                            onClick={() => void reverifyEntry(entry)}
                          >
                            <ShieldCheck className="h-3.5 w-3.5" />
                            <span>{audit?.status === "checking" ? "Checking…" : "Re-verify"}</span>
                          </Button>
                        )}
                        <a
                          href={proofBundleUrl(entry.id)}
                          download
                          title="Download self-contained offline verification bundle (.json)"
                          aria-label={`Download offline verification bundle for proof #${entry.id}`}
                          className="pressable inline-flex h-8 w-8 items-center justify-center rounded-[4px] border border-[#232B27] bg-[#070809] text-[#9CA9A0] hover:border-[#36423C] hover:text-[#EEF2ED]"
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
  );
}
