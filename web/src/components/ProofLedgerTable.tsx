import { Link } from "react-router";
import { AlertCircle, ArrowUpRight, CheckCircle2 } from "lucide-react";
import { CurveGlyph } from "@/components/CurveGlyph";
import type { LeaderboardEntry } from "@/lib/api";
import { formatDurationMs, formatReadableUtcDate } from "@/lib/format";
import { CURVE_PRESENTATION } from "@/lib/humanCopy";
import { useProofAudit } from "@/lib/useProofAudit";
import type { CurveId } from "@worker/curves";

interface ProofLedgerTableProps {
  entries: LeaderboardEntry[];
  showCurveColumn?: boolean;
  showDateSubtitle?: boolean;
  onOpenCurve?: (curveId: CurveId) => void;
}

function formatSolverMetaCaption(clientMeta: string | null): string | null {
  if (!clientMeta) return null;
  const trimmed = clientMeta.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("browser-wasm-mov")) return "browser MOV (WASM)";
  if (trimmed.startsWith("browser-wasm-rho")) return "browser rho (WASM)";
  return trimmed;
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
      {/* Mobile card stack (< sm): clean booktabs framing */}
      <ul className="sm:hidden divide-y divide-ink/8 border-t-[1.5px] border-t-ink/24 border-b border-b-ink/18">
        {entries.map((entry) => {
          const audit = auditState[entry.id];
          const metaCaption = formatSolverMetaCaption(entry.clientMeta);
          return (
            <li key={entry.id} className="py-3 space-y-1.5 text-xs">
              <div className="flex items-baseline justify-between gap-2">
                <div className="flex items-baseline gap-2 min-w-0">
                  <span className="text-oxblood font-semibold tabular">
                    #{entry.rank}
                  </span>
                  <Link
                    to={`/solver/${encodeURIComponent(entry.handle)}`}
                    className="font-semibold text-ink hover:text-oxblood hover:underline underline-offset-4 decoration-ink/30 truncate transition-colors"
                  >
                    {entry.handle}
                  </Link>
                  {showCurveColumn && (
                    <span className="text-[11.5px] text-ink-muted shrink-0">
                      · {CURVE_PRESENTATION[entry.curveId].curveName}
                    </span>
                  )}
                </div>
                <div className="text-right shrink-0">
                  <div className="font-semibold text-ink tabular whitespace-nowrap">
                    {formatDurationMs(entry.solveMs)}
                  </div>
                  {entry.computeMs !== null && (
                    <div
                      title="Self-reported local compute time (unverified); ranking uses verifiable elapsed time since 00:00 UTC drand drop"
                      className="text-[11px] text-ink-muted tabular whitespace-nowrap"
                    >
                      self-reported compute {formatDurationMs(entry.computeMs)}
                    </div>
                  )}
                </div>
              </div>

              {metaCaption && (
                <div
                  title={entry.clientMeta ?? undefined}
                  className="text-[11.5px] text-ink-muted truncate"
                >
                  {metaCaption}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 pt-0.5 text-[11.5px]">
                <span className="text-ink-muted tabular">{formatReadableUtcDate(entry.utcDate)} UTC</span>

                <div className="inline-flex items-center gap-3">
                  {audit?.status === "valid" ? (
                    <span
                      title={audit.label}
                      className="inline-flex items-center gap-1 text-xs font-medium text-moss"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Verified
                    </span>
                  ) : audit?.status === "invalid" ? (
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-crimson">
                      <AlertCircle className="h-3.5 w-3.5" />
                      Mismatch
                    </span>
                  ) : (
                    <button
                      type="button"
                      disabled={audit?.status === "checking" || !entry.beaconRandomnessHex}
                      onClick={() => void verifyProof(entry)}
                      className="editorial-link py-0.5 text-xs text-ink-secondary cursor-pointer disabled:opacity-40"
                    >
                      {audit?.status === "checking" ? "Verifying…" : "Verify"}
                    </button>
                  )}

                  <Link
                    to={`/proof/${entry.id}`}
                    className="inline-flex items-center gap-0.5 py-0.5 text-xs font-medium text-oxblood hover:underline"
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

      {/* Desktop table (>= sm): fine-press booktabs rules */}
      <div className="hidden sm:block overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs border-b border-ink/18">
          <thead>
            <tr className="border-b-[1.5px] border-ink/26 text-[11.5px] text-ink-muted">
              <th className="py-2 pr-3 font-normal">#</th>
              <th className="py-2 px-3 font-normal">Handle</th>
              {showCurveColumn && <th className="py-2 px-3 font-normal">Curve</th>}
              <th
                className="py-2 px-3 font-normal"
                title="Verifiable elapsed time since 00:00 UTC drand drop (self-reported local compute shown beneath when supplied)"
              >
                <span className="metric-dotted">Solve time</span>
              </th>
              <th className="py-2 pl-3 text-right font-normal">Proof</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-ink/8">
            {entries.map((entry) => {
              const audit = auditState[entry.id];
              const metaCaption = formatSolverMetaCaption(entry.clientMeta);
              return (
                <tr key={entry.id} className="hover:bg-linen/40">
                  <td className="py-3 pr-3 tabular text-oxblood font-medium align-top">
                    {entry.rank}
                  </td>
                  <td className="py-3 px-3 max-w-[290px] align-top">
                    <div className="flex items-baseline gap-2 min-w-0">
                      <Link
                        to={`/solver/${encodeURIComponent(entry.handle)}`}
                        className="font-medium text-ink hover:text-oxblood hover:underline underline-offset-4 decoration-ink/30 truncate transition-colors"
                      >
                        {entry.handle}
                      </Link>
                      {showDateSubtitle && (
                        <span className="text-[11.5px] text-ink-muted tabular shrink-0">
                          {formatReadableUtcDate(entry.utcDate)}
                        </span>
                      )}
                    </div>
                    {metaCaption && (
                      <div
                        title={entry.clientMeta ?? undefined}
                        className="mt-0.5 text-[11.5px] text-ink-muted truncate"
                      >
                        {metaCaption}
                      </div>
                    )}
                  </td>
                  {showCurveColumn && (
                    <td className="py-3 px-3 whitespace-nowrap align-top">
                      <span className="inline-flex items-center gap-1.5">
                        <CurveGlyph
                          curveId={entry.curveId}
                          color={CURVE_PRESENTATION[entry.curveId].accent}
                          size={13}
                        />
                        {onOpenCurve ? (
                          <a
                            href={`/curve/${entry.curveId}`}
                            onClick={(e) => {
                              e.preventDefault();
                              onOpenCurve(entry.curveId);
                            }}
                            className="editorial-link text-ink"
                          >
                            {CURVE_PRESENTATION[entry.curveId].curveName}
                          </a>
                        ) : (
                          <span>{CURVE_PRESENTATION[entry.curveId].curveName}</span>
                        )}
                      </span>
                    </td>
                  )}
                  <td className="py-3 px-3 font-medium text-ink tabular whitespace-nowrap align-top">
                    <div>{formatDurationMs(entry.solveMs)}</div>
                    {entry.computeMs !== null && (
                      <div
                        title="Self-reported local compute time (unverified); ranking uses verifiable elapsed time since 00:00 UTC drand drop"
                        className="mt-0.5 font-normal text-[11.5px] text-ink-muted tabular"
                      >
                        self-reported compute {formatDurationMs(entry.computeMs)}
                      </div>
                    )}
                  </td>
                  <td className="py-3 pl-3 text-right whitespace-nowrap align-top">
                    <div className="inline-flex items-center gap-3.5">
                      {audit?.status === "valid" ? (
                        <span
                          title={audit.label}
                          className="inline-flex items-center gap-1 text-xs font-medium text-moss"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Verified
                        </span>
                      ) : audit?.status === "invalid" ? (
                        <span className="inline-flex items-center gap-1 text-xs font-medium text-crimson">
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
                          className="editorial-link text-xs text-ink-secondary cursor-pointer disabled:opacity-40"
                        >
                          {audit?.status === "checking" ? "Verifying…" : "Verify signature"}
                        </button>
                      )}
                      <Link
                        to={`/proof/${entry.id}`}
                        title={`Inspect proof #${entry.id}, signature, and offline JSON bundle`}
                        className="inline-flex items-center gap-0.5 text-xs font-medium text-oxblood hover:underline"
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
