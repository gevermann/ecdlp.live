import { useEffect, useState, type CSSProperties } from "react";
import { Link } from "react-router";
import { AlertCircle, ArrowUpRight, CheckCircle2, ChevronDown, ChevronUp } from "lucide-react";
import { CurveGlyph } from "@/components/CurveGlyph";
import type { LeaderboardEntry } from "@/lib/api";
import { cn, formatDurationMs, formatReadableUtcDate } from "@/lib/format";
import { CURVE_PRESENTATION } from "@/lib/humanCopy";
import { useProofAudit } from "@/lib/useProofAudit";
import type { CurveId } from "@worker/curves";

interface ProofLedgerTableProps {
  entries: LeaderboardEntry[];
  totalCount?: number;
  showCurveColumn?: boolean;
  showDateSubtitle?: boolean;
  curveAccent?: string;
  initialCount?: number;
  stepCount?: number;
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

/** Logarithmic depth hint (px) for stacked folded folio lines beneath the visible ledger. */
function folioFoldDepthPx(remaining: number): number {
  if (remaining <= 0) return 0;
  return Math.round(14 + Math.log10(remaining + 1) * 16);
}

export function ProofLedgerTable({
  entries,
  totalCount,
  showCurveColumn = false,
  showDateSubtitle = false,
  curveAccent,
  initialCount = 8,
  stepCount = 15,
  onOpenCurve,
}: ProofLedgerTableProps) {
  const { auditState, verifyProof } = useProofAudit();
  const [visibleCount, setVisibleCount] = useState<number>(initialCount);

  const datasetKey = `${entries.length}:${entries[0]?.id ?? 0}:${entries[entries.length - 1]?.id ?? 0}:${initialCount}`;
  useEffect(() => {
    setVisibleCount(initialCount);
  }, [datasetKey, initialCount]);

  const clampedVisible = Math.min(entries.length, visibleCount);
  const shownEntries = entries.slice(0, clampedVisible);
  const remaining = Math.max(0, entries.length - clampedVisible);
  const nextStep = Math.min(stepCount, remaining);
  const isExpanded = clampedVisible > initialCount;
  const foldColor = curveAccent ?? "var(--ink-primary)";
  const foldHeightPx = folioFoldDepthPx(remaining);
  const foldMask =
    "linear-gradient(to bottom, rgba(0,0,0,0.9) 0%, rgba(0,0,0,0.45) 55%, rgba(0,0,0,0) 100%)";

  const foldSkirtStyle: CSSProperties = {
    height: `${foldHeightPx}px`,
    backgroundImage: `repeating-linear-gradient(to bottom, color-mix(in srgb, ${foldColor} 22%, transparent) 0px, color-mix(in srgb, ${foldColor} 22%, transparent) 1.5px, transparent 1.5px, transparent 5.5px)`,
    WebkitMaskImage: foldMask,
    maskImage: foldMask,
  };

  return (
    <div className="space-y-0">
      {/* Mobile list (< sm): clean booktabs framing */}
      <ul className="sm:hidden divide-y divide-ink/8 border-t-[1.5px] border-t-ink/24 border-b border-b-ink/18">
        {shownEntries.map((entry) => {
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

              <div
                className={cn(
                  "flex flex-wrap items-center gap-3 pt-0.5 text-[11.5px]",
                  showDateSubtitle ? "justify-between" : "justify-end"
                )}
              >
                {showDateSubtitle && (
                  <span className="text-ink-muted tabular">
                    {formatReadableUtcDate(entry.utcDate)} UTC
                  </span>
                )}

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
                      className="editorial-link py-1.5 -my-1 text-xs text-ink-secondary cursor-pointer disabled:opacity-40"
                    >
                      {audit?.status === "checking" ? "Verifying…" : "Verify"}
                    </button>
                  )}

                  <Link
                    to={`/proof/${entry.id}`}
                    className="inline-flex items-center gap-0.5 py-1.5 -my-1 text-xs font-medium text-oxblood hover:underline"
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
            {shownEntries.map((entry) => {
              const audit = auditState[entry.id];
              const metaCaption = formatSolverMetaCaption(entry.clientMeta);
              return (
                <tr key={entry.id} className="hover:bg-linen/40 transition-colors">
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

      {/* Whimsical folded archival folio footer when ledger extends beyond visible window */}
      {(remaining > 0 || isExpanded || (totalCount !== undefined && totalCount > entries.length)) && (
        <div data-testid="ledger-folio-fold" className="pt-2.5 space-y-1.5">
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1.5 text-xs">
            <span className="font-editorial italic text-[13px] text-ink-muted tabular">
              {totalCount !== undefined && totalCount > entries.length
                ? remaining > 0
                  ? `Showing 1–${clampedVisible} of ${totalCount.toLocaleString("en-US")} verified proofs (top ${entries.length} listed)`
                  : `Top ${entries.length} of ${totalCount.toLocaleString("en-US")} verified proofs unfolded`
                : remaining > 0
                  ? `Showing 1–${clampedVisible} of ${entries.length.toLocaleString("en-US")} verified proofs`
                  : `All ${entries.length.toLocaleString("en-US")} verified proofs unfolded`}
            </span>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              {remaining > 0 && (
                <>
                  <button
                    type="button"
                    onClick={() => setVisibleCount((c) => Math.min(entries.length, c + stepCount))}
                    className="group inline-flex items-center gap-1 font-medium text-oxblood hover:underline underline-offset-4 cursor-pointer"
                  >
                    <span>
                      Unfold {nextStep} more{remaining > nextStep ? ` (+${remaining} folded)` : ""}
                    </span>
                    <ChevronDown className="h-3.5 w-3.5 transition-transform duration-150 group-hover:translate-y-0.5" />
                  </button>
                  {remaining > stepCount && (
                    <button
                      type="button"
                      onClick={() => setVisibleCount(entries.length)}
                      className="editorial-link text-ink-muted hover:text-ink cursor-pointer"
                    >
                      Show all ({entries.length})
                    </button>
                  )}
                </>
              )}
              {isExpanded && (
                <button
                  type="button"
                  onClick={() => setVisibleCount(initialCount)}
                  className="inline-flex items-center gap-1 text-ink-muted hover:text-ink cursor-pointer"
                >
                  <span>Fold back to top {initialCount}</span>
                  <ChevronUp className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>

          {/* Fading stacked-folio lines hinting at the folded pages beneath */}
          {remaining > 0 && (
            <button
              type="button"
              onClick={() => setVisibleCount((c) => Math.min(entries.length, c + stepCount))}
              aria-label={`Unfold ${nextStep} more verified proofs`}
              style={foldSkirtStyle}
              className="block w-full cursor-pointer opacity-80 hover:opacity-100 transition-opacity"
            />
          )}
        </div>
      )}
    </div>
  );
}
