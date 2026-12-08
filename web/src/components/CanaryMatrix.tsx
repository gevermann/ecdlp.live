import type { CSSProperties } from "react";
import { ArrowRight } from "lucide-react";
import { CurveGlyph } from "@/components/CurveGlyph";
import { Pow2, Sup } from "@/components/MathText";
import { WatchfulCanary } from "@/components/WatchfulCanary";
import {
  cn,
  formatCompactDurationMs,
  formatDurationMs,
  formatReadableUtcDate,
} from "@/lib/format";
import { CURVE_PRESENTATION, SHARED_LOG2_SCALE_MAX } from "@/lib/humanCopy";
import type { CurveOverviewItem } from "@/lib/api";
import {
  PAIRING_LADDER_CURVES,
  PRIME_LADDER_CURVES,
  type CurveId,
  type CurveTrack,
} from "@worker/curves";

interface CanaryMatrixProps {
  curves: CurveOverviewItem[];
  track?: CurveTrack;
  anySpecialBreached?: boolean;
  onOpenCurve: (curveId: CurveId) => void;
}

export function CanaryMatrix({
  curves,
  track = "prime",
  anySpecialBreached = false,
  onOpenCurve,
}: CanaryMatrixProps) {
  const isPairingTrack = track === "pairing";
  const trackOrder: readonly CurveId[] = (
    isPairingTrack ? PAIRING_LADDER_CURVES : PRIME_LADDER_CURVES
  ).map((c) => c.id);

  const byId = new Map<CurveId, CurveOverviewItem>(curves.map((c) => [c.id, c]));
  const sortedCurves = trackOrder
    .map((id) => byId.get(id))
    .filter((c): c is CurveOverviewItem => Boolean(c));

  const aboveLine = sortedCurves.filter((c) => !c.belowProductionLine);
  const belowLine = sortedCurves.filter((c) => c.belowProductionLine);
  // Check ALL production curves on this track (including auxiliary production canaries like FourQ & BrainpoolP256r1)
  const anyProductionBreached = curves.some(
    (c) => c.track === track && c.belowProductionLine && c.allTimeRecord !== null
  );
  const anyCanaryBreached = anyProductionBreached || anySpecialBreached;

  const renderRow = (curve: CurveOverviewItem, idx: number, isPreProductionRow = false) => {
    const p = CURVE_PRESENTATION[curve.id];
    const best = curve.allTimeRecord;
    const isBreachedProduction = curve.belowProductionLine && best !== null;
    const logWidthPct = Math.min(100, Math.max(7, Math.round((p.log2Work / SHARED_LOG2_SCALE_MAX) * 100)));
    const workUnit = curve.expectedRhoOps.split(" ").slice(1).join(" ") || "ops";
    // Open-paper tier breath between Sprint -> Marathon and Marathon -> Legacy
    const isTierBoundary = isPairingTrack
      ? curve.id === "ss-128" || curve.id === "mnt4-126"
      : curve.id === "ecdlp-80" || curve.id === "eccp-109";

    const meterTooltip = p.secondaryFrontLabel
      ? `Effective classical security: ${p.log2Work}-bit on shared /${SHARED_LOG2_SCALE_MAX} log2 scale (${p.secondaryFrontLabel}).`
      : `Estimated Pollard's rho work: ${p.log2Work}-bit on shared /${SHARED_LOG2_SCALE_MAX} log2 scale (not a completion or safety percentage)`;

    const washStyle = {
      "--row-wash": p.rowWash,
      "--row-wash-hover": p.rowWashHover,
    } as CSSProperties;

    return (
      <li
        key={curve.id}
        data-curve-id={curve.id}
        data-track={curve.track}
        data-production={curve.belowProductionLine ? "true" : "false"}
        className={cn(idx > 0 && isTierBoundary && "pt-1.5")}
      >
        <a
          href={`/curve/${curve.id}`}
          onClick={(e) => {
            e.preventDefault();
            onOpenCurve(curve.id);
          }}
          style={washStyle}
          className="ledger-specimen-row group block sm:grid sm:grid-cols-[minmax(0,1fr)_144px_148px] lg:grid-cols-[minmax(0,1fr)_176px_200px] sm:items-center gap-x-4 py-2.5 sm:py-[9px] px-3 sm:px-3.5"
        >
          {/* Mobile + Desktop Col 1: Real E(R) curve glyph, curve identity & context */}
          <div
            className={cn(
              "min-w-0",
              isPreProductionRow && "sm:pr-[74px] lg:pr-[92px]"
            )}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 min-w-0">
                <CurveGlyph curveId={curve.id} color={p.accent} size={14} />
                <span className="text-[15px] leading-[1.25] font-semibold tracking-[-0.015em] text-ink group-hover:text-oxblood transition-colors">
                  {p.curveName}
                </span>
                <span
                  style={{ color: p.accent }}
                  className="text-[11.5px] leading-[1.25] font-medium whitespace-nowrap"
                >
                  {p.bandLabel}
                </span>
                {p.specAlias && (
                  <span className="hidden md:inline text-xs leading-[1.25] text-ink-muted">
                    · {p.specAlias}
                  </span>
                )}
              </div>

              {/* Mobile-only compact work indicator so difficulty never disappears at 390px */}
              <span
                className="sm:hidden text-xs font-semibold tabular shrink-0"
                style={{ color: p.accent }}
                title={meterTooltip}
              >
                <Pow2 exp={p.log2Work} approx={p.rhoApprox} suffix={workUnit} />
              </span>
            </div>

            <p className="hidden sm:block mt-0.5 pl-[22px] text-[12.5px] leading-[1.25] text-ink-body truncate">
              {p.useCase}
            </p>
            <p
              className={cn(
                "sm:hidden mt-0.5 pl-[22px] text-[12.5px] text-ink-body leading-snug",
                isPreProductionRow && "pr-[68px]"
              )}
            >
              {p.mobileSummary}
            </p>
          </div>

          {/* Desktop Col 2: Vernier drafting log2 work scale (shared /264 scale across both tracks) */}
          <div className="hidden sm:flex items-center gap-2.5" title={meterTooltip}>
            <div
              role="meter"
              aria-label={
                isPairingTrack
                  ? `Effective classical security: ${p.log2Work}-bit (shared /${SHARED_LOG2_SCALE_MAX} log2 scale)`
                  : `Estimated Pollard's rho work: ${p.log2Work}-bit (shared /${SHARED_LOG2_SCALE_MAX} log2 scale)`
              }
              aria-valuemin={0}
              aria-valuemax={SHARED_LOG2_SCALE_MAX}
              aria-valuenow={p.log2Work}
              className="relative flex-1 h-[5px] rounded-[1px] bg-ink/12 overflow-visible"
            >
              {/* Delicate vernier calibration hairlines at 2^64 (24.2%), 2^128 (48.5%), and 2^192 (72.7%) */}
              <span
                aria-hidden="true"
                style={{ left: `${(64 / SHARED_LOG2_SCALE_MAX) * 100}%` }}
                className="pointer-events-none absolute -top-[2px] h-[9px] w-px bg-ink/16"
              />
              <span
                aria-hidden="true"
                style={{ left: `${(128 / SHARED_LOG2_SCALE_MAX) * 100}%` }}
                className="pointer-events-none absolute -top-[2px] h-[9px] w-px bg-ink/16"
              />
              <span
                aria-hidden="true"
                style={{ left: `${(192 / SHARED_LOG2_SCALE_MAX) * 100}%` }}
                className="pointer-events-none absolute -top-[2px] h-[9px] w-px bg-ink/16"
              />
              <div
                className="relative h-full rounded-[1px] transition-all duration-300"
                style={{
                  width: `${logWidthPct}%`,
                  backgroundColor: p.accent,
                }}
              />
              {/* Subtle 16-bit (~65,000x) etched graduations aligned to the shared /264 track */}
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-0"
                style={{
                  backgroundImage:
                    "repeating-linear-gradient(to right, transparent 0, transparent calc(100% - 1px), var(--bg-paper) calc(100% - 1px), var(--bg-paper) 100%)",
                  backgroundSize: `${(16 / SHARED_LOG2_SCALE_MAX) * 100}% 100%`,
                  opacity: 0.45,
                }}
              />
            </div>
            <span className="text-[11.5px] font-medium text-ink-secondary tabular w-[52px] text-right shrink-0 whitespace-nowrap">
              <Pow2 exp={p.log2Work} approx={p.rhoApprox} />
            </span>
          </div>

          {/* Mobile + Desktop Col 3: All-time fastest verified proof */}
          <div className="mt-1.5 pt-0.5 pl-[22px] sm:mt-0 sm:pt-0 sm:pl-0 flex items-center justify-between sm:justify-end gap-2.5 shrink-0 sm:text-right">
            <div className={cn("min-w-0", isPreProductionRow && "pr-[74px] sm:pr-0 overflow-hidden")}>
              {isBreachedProduction && best ? (
                <>
                  <div
                    title={`Exact elapsed: ${formatDurationMs(best.solveMs)}`}
                    className="text-xs font-semibold text-crimson tabular whitespace-nowrap"
                  >
                    Breached · {formatCompactDurationMs(best.solveMs)}
                  </div>
                  <div className="text-[11.5px] text-ink-body whitespace-nowrap">
                    {best.handle} · {formatReadableUtcDate(best.utcDate)}
                  </div>
                </>
              ) : best ? (
                <>
                  <div
                    title={`Exact elapsed: ${formatDurationMs(best.solveMs)}`}
                    className="text-[13.5px] leading-[1.25] font-semibold text-ink tabular whitespace-nowrap"
                  >
                    {formatCompactDurationMs(best.solveMs)}
                  </div>
                  <div className="mt-0.5 text-[11.5px] leading-[1.25] text-ink-body whitespace-nowrap">
                    <span>{best.handle}</span>
                    {" · "}
                    <span className="text-ink-muted">{formatReadableUtcDate(best.utcDate)}</span>
                  </div>
                </>
              ) : (curve.pendingValidationCount ?? 0) > 0 ? (
                <div className="text-xs text-ochre italic font-editorial tracking-[0.005em] whitespace-nowrap">
                  Pending validation
                </div>
              ) : (
                <div className="text-xs text-ink-muted italic font-editorial tracking-[0.005em] whitespace-nowrap">
                  Unbroken
                </div>
              )}
            </div>
            <ArrowRight className="h-3.5 w-3.5 text-ink-muted/80 group-hover:text-oxblood transition-transform duration-150 group-hover:translate-x-0.5 shrink-0" />
          </div>
        </a>
      </li>
    );
  };

  const lineColor = anyCanaryBreached
    ? "var(--accent-crimson)"
    : "var(--accent-prod-line)";

  return (
    <section
      aria-labelledby="speedrun-ladder-heading"
      data-ladder-track={track}
      className="space-y-1"
    >
      {/* Clean column headers aligned flush with specimen ledger rows */}
      <div className="hidden sm:grid sm:grid-cols-[minmax(0,1fr)_144px_148px] lg:grid-cols-[minmax(0,1fr)_176px_200px] items-baseline gap-x-4 px-3.5 pb-1.5 leading-4 text-xs font-medium text-ink-muted">
        <h2 id="speedrun-ladder-heading" className="font-medium pl-[22px]">
          Curve
        </h2>
        <span
          className="justify-self-stretch flex items-baseline gap-2.5"
          title={
            isPairingTrack
              ? `Effective classical work on the shared /${SHARED_LOG2_SCALE_MAX} log2 scale (ticks every 16 bits, ~65,000x harder per notch; major marks at 2^64, 2^128, 2^192).`
              : `Expected Pollard's rho operations (√n) on the shared /${SHARED_LOG2_SCALE_MAX} log2 scale (ticks every 16 bits, ~65,000x harder per notch; major marks at 2^64, 2^128, 2^192).`
          }
        >
          <span className="relative flex-1 min-w-0 flex items-baseline">
            <span className="metric-dotted">
              {isPairingTrack ? "Expected work" : "Expected ops"}
            </span>
          </span>
          <span
            aria-hidden="true"
            className="hidden lg:inline text-[10px] font-mono text-ink-muted tabular w-[52px] text-right shrink-0 whitespace-nowrap"
          >
            log₂
          </span>
        </span>
        <span
          className="metric-dotted text-right justify-self-end pr-6"
          title="Fastest verified break of all time for each curve (elapsed time since challenge published)."
        >
          All-time best
        </span>
      </div>
      <div className="sm:hidden flex items-baseline justify-between px-3 pb-1 text-xs font-medium text-ink-muted">
        <h2 id="speedrun-ladder-heading-mobile" className="font-medium">
          Curve ladder
        </h2>
        <span className="text-[11.5px]">{isPairingTrack ? "Expected work" : "Expected ops"}</span>
      </div>

      {/* Above Production Use Line — open-paper mineral washes separated by crisp 2px cotton-rag seams */}
      <ul className="space-y-[2px]">
        {aboveLine.map((curve, idx) => renderRow(curve, idx, idx === aboveLine.length - 1))}
      </ul>

      {/* Production Use Line — Concept 5 Tapered Gallery Wire with grid-anchored perched finch */}
      <div
        role="separator"
        aria-label={
          isPairingTrack
            ? "Production use line: pairing curves below secure live Ethereum, Zcash, Filecoin, and drand consensus; first verified signature triggers a global breach alert"
            : "Production use line: curves below protect live internet infrastructure; first verified signature triggers a global breach alert"
        }
        data-testid="production-use-line"
        className="relative z-10 pointer-events-none"
      >
        <div data-testid="production-line-canary" className="w-full">
          <WatchfulCanary
            breached={anyCanaryBreached}
            lineColor={lineColor}
          />
        </div>
        {anyCanaryBreached && (
          <p className="pt-1 text-center text-[11.5px] font-medium text-crimson leading-snug">
            {anyProductionBreached && anySpecialBreached
              ? "A production curve and a famous public key have verified breaks."
              : anySpecialBreached
                ? "A famous public key has a verified break."
                : "A production curve below has a verified break."}
          </p>
        )}
      </div>

      {/* Below Production Use Line — guarded load-bearing curves */}
      <ul className="space-y-[2px]">{belowLine.map((curve, idx) => renderRow(curve, idx))}</ul>

      {isPairingTrack && (
        <p className="pt-2.5 px-3 sm:px-3.5 text-[11.5px] leading-relaxed text-ink-muted">
          Target-field NFS estimates (<span className="font-mono text-[11px]">~2<Sup>k</Sup></span>) measure
          one-time precomputation for a fixed prime <span className="font-mono text-[11px]">p</span>{" "}
          in curve-op-equivalent scale; once precomputed, daily keys require only the shorter
          online descent.
        </p>
      )}
    </section>
  );
}
