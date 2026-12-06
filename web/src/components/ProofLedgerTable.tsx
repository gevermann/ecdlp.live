import { Link } from "react-router";
import { AlertCircle, ArrowUpRight, CheckCircle2 } from "lucide-react";
import type { LeaderboardEntry } from "@/lib/api";
import { formatDurationMs } from "@/lib/format";
import { useProofAudit } from "@/lib/useProofAudit";
import type { CurveId } from "@worker/curves";

interface ProofLedgerTableProps {
  entries: LeaderboardEntry[];
  showCurveColumn?: boolean;
  showDateSubtitle?: boolean;
  onOpenCurve?: (curveId: CurveId) => void;
}

export function ProofLedgerTable({
  entries,
  showCurveColumn = false,
  showDateSubtitle = false,
  onOpenCurve,
}: ProofLedgerTableProps) {
  const { auditState, verifyProof } = useProofAudit();

  return (
    <>
      {/* Mobile card stack (< sm): clean two-row layout with only universal verified fields */}
      <ul className="sm:hidden divide-y divide-[#1B1414]/12 border-y border-[#1B1414]/12">
        {entries.map((entry) => {
          const audit = auditState[entry.id];
          return (
            <li key={entry.id} className="py-3 space-y-1.5 text-xs">
              <div className="flex items-baseline justify-between gap-2">
                <div className="flex items-baseline gap-2 min-w-0">
                  <span className="font-mono text-[#6D2222] font-semibold tabular">
                    #{entry.rank}
                  </span>
                  <span className="font-mono font-semibold text-[#1B1414] truncate">
                    {entry.handle}
                  </span>
                  {showCurveColumn && (
                    <span className="font-mono text-[11.5px] text-[#574A45]">
                      · {entry.curveId}
                    </span>
                  )}
                </div>
                <div className="font-mono font-semibold text-[#1B1414] tabular whitespace-nowrap">
                  {formatDurationMs(entry.solveMs)}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-0.5 text-[11.5px]">
                <span className="text-[#574A45]">{entry.utcDate} UTC</span>

                <div className="inline-flex items-center gap-3">
                  {audit?.status === "valid" ? (
                    <span
                      title={audit.label}
                      className="inline-flex items-center gap-1 font-mono text-xs font-medium text-[#27543E]"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Verified
                    </span>
                  ) : audit?.status === "invalid" ? (
                    <span className="inline-flex items-center gap-1 font-mono text-xs font-medium text-[#A61C24]">
                      <AlertCircle className="h-3.5 w-3.5" />
                      Mismatch
                    </span>
                  ) : (
                    <button
                      type="button"
                      disabled={audit?.status === "checking" || !entry.beaconRandomnessHex}
                      onClick={() => void verifyProof(entry)}
                      className="editorial-link py-0.5 text-xs text-[#524541] cursor-pointer disabled:opacity-40"
                    >
                      {audit?.status === "checking" ? "Verifying…" : "Verify"}
                    </button>
                  )}

                  <Link
                    to={`/proof/${entry.id}`}
                    className="inline-flex items-center gap-0.5 py-0.5 text-xs font-medium text-[#6D2222] hover:underline"
                  >
                    <span>Proof</span>
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </Link>
                </div>
              </div>
            </li>
          );
        })}
      </ul>

      {/* Desktop table (>= sm) */}
      <div className="hidden sm:block overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="border-b border-[#1B1414]/15 text-[11.5px] text-[#574A45]">
              <th className="py-2 pr-3 font-normal">#</th>
              <th className="py-2 px-3 font-normal">Handle</th>
              {showCurveColumn && <th className="py-2 px-3 font-normal">Curve</th>}
              <th
                className="py-2 px-3 font-normal"
                title="Elapsed time since challenge published"
              >
                <span className="metric-dotted">Solve time</span>
              </th>
              <th className="py-2 pl-3 text-right font-normal">Proof</th>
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
                  <td className="py-3 px-3 max-w-[200px]">
                    <div className="font-mono font-medium text-[#1B1414] truncate">
                      {entry.handle}
                    </div>
                    {showDateSubtitle && (
                      <div className="font-mono text-[11px] text-[#574A45] tabular">
                        {entry.utcDate} UTC
                      </div>
                    )}
                  </td>
                  {showCurveColumn && (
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
                  )}
                  <td className="py-3 px-3 font-mono font-medium text-[#1B1414] tabular whitespace-nowrap">
                    {formatDurationMs(entry.solveMs)}
                  </td>
                  <td className="py-3 pl-3 text-right whitespace-nowrap">
                    <div className="inline-flex items-center gap-3.5">
                      {audit?.status === "valid" ? (
                        <span
                          title={audit.label}
                          className="inline-flex items-center gap-1 font-mono text-[11.5px] font-medium text-[#27543E]"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Verified
                        </span>
                      ) : audit?.status === "invalid" ? (
                        <span className="inline-flex items-center gap-1 font-mono text-[11.5px] font-medium text-[#A61C24]">
                          <AlertCircle className="h-3.5 w-3.5" />
                          Mismatch
                        </span>
                      ) : (
                        <button
                          type="button"
                          disabled={
                            audit?.status === "checking" || !entry.beaconRandomnessHex
                          }
                          onClick={() => void verifyProof(entry)}
                          className="editorial-link text-xs text-[#524541] cursor-pointer disabled:opacity-40"
                        >
                          {audit?.status === "checking" ? "Verifying…" : "Verify signature"}
                        </button>
                      )}
                      <Link
                        to={`/proof/${entry.id}`}
                        title={`Inspect proof #${entry.id}, signature, and offline JSON bundle`}
                        className="inline-flex items-center gap-0.5 text-xs font-medium text-[#6D2222] hover:underline"
                      >
                        <span>Proof</span>
                        <ArrowUpRight className="h-3 w-3" />
                      </Link>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}
