import { useState } from "react";
import { AlertCircle, Check, CheckCircle2, Copy, Download } from "lucide-react";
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
                : "text-[#84736D] hover:text-[#1B1414]"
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
                : "text-[#84736D] hover:text-[#1B1414]"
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
                : "text-[#84736D] hover:text-[#1B1414]"
            )}
          >
            all
          </button>
          {ALL_CURVES.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => onCurveFilterChange(c.id)}
              className={cn(
                "cursor-pointer whitespace-nowrap",
                curveFilter === c.id
                  ? "text-[#6D2222] font-medium underline underline-offset-4"
                  : "text-[#84736D] hover:text-[#1B1414]"
              )}
            >
              {c.displayName.split(" ")[0]}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <p className="py-6 text-xs text-[#84736D]">Loading verified proofs…</p>
      ) : entries.length === 0 ? (
        <p className="py-6 text-sm text-[#84736D]">
          No confirmed breaks recorded for this filter.
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[#1B1414]/15 text-[11px] text-[#84736D]">
                <th className="py-2 pr-3 font-normal">#</th>
                <th className="py-2 px-3 font-normal">Handle</th>
                <th className="py-2 px-3 font-normal">Curve</th>
                <th className="py-2 px-3 font-normal">Elapsed (UTC)</th>
                <th className="py-2 px-3 font-normal">Compute (self)</th>
                <th className="py-2 px-3 font-normal">Proof</th>
                <th className="py-2 pl-3 text-right font-normal">Audit</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1B1414]/10">
              {entries.map((entry) => {
                const audit = auditState[entry.id];
                return (
                  <tr key={entry.id} className="hover:bg-[#EBE3D5]/40">
                    <td className="py-3 pr-3 font-mono tabular text-[#6D2222] font-medium">
                      {entry.rank}
                    </td>
                    <td className="py-3 px-3 max-w-[160px]">
                      <div className="font-mono font-medium text-[#1B1414] truncate">
                        {entry.handle}
                      </div>
                      <div className="font-mono text-[10px] text-[#84736D]">
                        {entry.utcDate} · #{entry.round}
                      </div>
                    </td>
                    <td className="py-3 px-3 font-mono whitespace-nowrap">
                      {onOpenCurve ? (
                        <a
                          href={`/curve/${entry.curveId}`}
                          onClick={(e) => {
                            e.preventDefault();
                            onOpenCurve(entry.curveId);
                          }}
                          className="editorial-link text-[#1B1414]"
                        >
                          {entry.curveId}
                        </a>
                      ) : (
                        <span>{entry.curveId}</span>
                      )}
                    </td>
                    <td className="py-3 px-3 font-mono font-medium text-[#1B1414] tabular whitespace-nowrap">
                      {formatDurationMs(entry.solveMs)}
                    </td>
                    <td className="py-3 px-3 font-mono text-[#5E504C] tabular whitespace-nowrap">
                      {entry.computeMs !== null ? formatDurationMs(entry.computeMs) : "—"}
                    </td>
                    <td className="py-3 px-3 font-mono text-[#5E504C] whitespace-nowrap">
                      <span className="inline-flex items-center gap-1">
                        <span title={entry.signatureHex}>
                          {middleTruncate(entry.signatureHex, 7, 7)}
                        </span>
                        <button
                          type="button"
                          onClick={() => copySig(entry)}
                          aria-label="Copy signature hex"
                          className="p-0.5 text-[#84736D] hover:text-[#1B1414] cursor-pointer"
                        >
                          {copiedId === entry.id ? (
                            <Check className="h-3 w-3 text-[#27543E]" />
                          ) : (
                            <Copy className="h-3 w-3" />
                          )}
                        </button>
                      </span>
                    </td>
                    <td className="py-3 pl-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-2.5">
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
                            disabled={audit?.status === "checking" || !entry.beaconRandomnessHex}
                            onClick={() => void reverifyEntry(entry)}
                            className="editorial-link text-xs text-[#5E504C] cursor-pointer disabled:opacity-40"
                          >
                            {audit?.status === "checking" ? "Checking…" : "Verify"}
                          </button>
                        )}
                        <a
                          href={proofBundleUrl(entry.id)}
                          download
                          title="Download self-contained offline verification bundle (.json)"
                          aria-label={`Download offline verification bundle for proof #${entry.id}`}
                          className="text-[#84736D] hover:text-[#6D2222] transition-colors"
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
