import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router";
import { ChevronDown, ChevronUp, RefreshCw } from "lucide-react";
import { CanaryMatrix } from "@/components/CanaryMatrix";
import { CountdownWhisper } from "@/components/CountdownWhisper";
import { Button } from "@/components/ui/button";
import {
  fetchLeaderboard,
  fetchOverview,
  type BreachedCanaryAlert,
  type LeaderboardEntry,
  type OverviewResponse,
} from "@/lib/api";
import { cn, formatReadableUtcDate } from "@/lib/format";
import { lazyWithRetry } from "@/lib/lazyWithRetry";
import {
  PAIRING_CURVES,
  PRIME_CURVES,
  todayUtcDate,
  type CurveId,
  type CurveTrack,
} from "@worker/curves";

const LeaderboardPanel = lazyWithRetry(() =>
  import("@/components/LeaderboardPanel").then((m) => ({
    default: m.LeaderboardPanel,
  }))
);

const PairingReferenceSection = lazyWithRetry(() =>
  import("@/components/PairingReferenceSection").then((m) => ({
    default: m.PairingReferenceSection,
  }))
);

interface HomePageProps {
  activeTrack?: CurveTrack;
  onBreachedCanaries: (breaches: BreachedCanaryAlert[]) => void;
}

export function HomePage({
  activeTrack = "prime",
  onBreachedCanaries,
}: HomePageProps) {
  const navigate = useNavigate();
  const today = todayUtcDate();
  const [overview, setOverview] = useState<OverviewResponse | null>(null);
  const [overviewError, setOverviewError] = useState<string | null>(null);
  const [loadingOverview, setLoadingOverview] = useState<boolean>(true);

  const [ledgerOpen, setLedgerOpen] = useState<boolean>(false);
  const [lbScope, setLbScope] = useState<"daily" | "alltime">("daily");
  const [lbCurve, setLbCurve] = useState<CurveId | "all">("all");
  const [lbEntries, setLbEntries] = useState<LeaderboardEntry[]>([]);
  const [loadingLb, setLoadingLb] = useState<boolean>(false);

  const overviewAbortRef = useRef<AbortController | null>(null);

  // Reset per-curve ledger filter when switching tracks so we never query a curve from the other track
  useEffect(() => {
    setLbCurve("all");
  }, [activeTrack]);

  const loadOverview = useCallback(
    async (targetDate: string) => {
      overviewAbortRef.current?.abort();
      const ac = new AbortController();
      overviewAbortRef.current = ac;
      setLoadingOverview(true);
      setOverviewError(null);
      try {
        const data = await fetchOverview(targetDate, ac.signal);
        if (ac.signal.aborted) return;
        setOverview(data);
        onBreachedCanaries(data.breachedCanaries);
      } catch (err) {
        if (ac.signal.aborted) return;
        setOverviewError(
          err instanceof Error ? err.message : "Could not load today's challenges"
        );
      } finally {
        if (!ac.signal.aborted) setLoadingOverview(false);
      }
    },
    [onBreachedCanaries]
  );

  useEffect(() => {
    void loadOverview(today);
    return () => {
      overviewAbortRef.current?.abort();
    };
  }, [today, loadOverview]);

  useEffect(() => {
    if (!ledgerOpen) return;
    const ac = new AbortController();
    setLoadingLb(true);
    fetchLeaderboard(
      { scope: lbScope, curve: lbCurve, utcDate: today, track: activeTrack },
      ac.signal
    )
      .then((res) => {
        if (!ac.signal.aborted) setLbEntries(res.entries);
      })
      .catch(() => {
        if (!ac.signal.aborted) setLbEntries([]);
      })
      .finally(() => {
        if (!ac.signal.aborted) setLoadingLb(false);
      });
    return () => ac.abort();
  }, [ledgerOpen, lbScope, lbCurve, today, activeTrack]);

  const openCurve = useCallback(
    (curveId: CurveId) => {
      navigate(`/curve/${curveId}`);
    },
    [navigate]
  );

  const isPairing = activeTrack === "pairing";
  const skeletonAboveCount = isPairing ? 4 : 8;
  const skeletonBelowCount = isPairing ? 2 : 4;

  return (
    <main className="mx-auto w-full max-w-[920px] flex-1 px-5 sm:px-8">
      <section className="pt-4 pb-3 sm:pt-5 sm:pb-3.5 space-y-1.5">
        <h1 className="text-[clamp(1.6rem,3.1vw,2.15rem)] font-semibold tracking-[-0.025em] leading-[1.10] text-[#1B1414]">
          How fast can{" "}
          <em className="italic font-bold text-[#6D2222] pr-0.5">you</em> break an
          elliptic curve?
        </h1>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12.5px] leading-[1.35] text-[#574A45]">
          <span className="font-medium text-[#1B1414]">
            {formatReadableUtcDate(today)}
          </span>

          {overview && (
            <CountdownWhisper
              nextDropSec={overview.nextDropSec}
              className="text-[#574A45]"
            />
          )}
        </div>
      </section>

      {/* Parallel Track Switcher — anchored directly above the ladder inside the exact 920px rail */}
      <div
        data-testid="track-switcher"
        className="mb-3.5 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1.5 border-b border-[#1B1414]/14"
      >
        <div
          role="tablist"
          aria-label="Challenge track"
          className="flex items-center gap-5 -mb-px"
        >
          <Link
            to="/"
            role="tab"
            aria-selected={!isPairing}
            data-testid="track-tab-prime"
            className={cn(
              "inline-flex items-baseline gap-1.5 pb-2 text-[13px] sm:text-[13.5px] border-b-2 transition-colors whitespace-nowrap",
              !isPairing
                ? "border-[#6D2222] text-[#1B1414] font-semibold"
                : "border-transparent text-[#524541] hover:text-[#1B1414]"
            )}
          >
            <span>Prime curves</span>
            <span className="font-mono text-[11px] text-[#574A45] tabular">
              ({PRIME_CURVES.length})
            </span>
          </Link>

          <Link
            to="/pairings"
            role="tab"
            aria-selected={isPairing}
            data-testid="track-tab-pairing"
            className={cn(
              "inline-flex items-baseline gap-1.5 pb-2 text-[13px] sm:text-[13.5px] border-b-2 transition-colors whitespace-nowrap",
              isPairing
                ? "border-[#6D2222] text-[#1B1414] font-semibold"
                : "border-transparent text-[#524541] hover:text-[#1B1414]"
            )}
          >
            <span>Pairing-friendly</span>
            <span className="font-mono text-[11px] text-[#574A45] tabular">
              ({PAIRING_CURVES.length})
            </span>
          </Link>
        </div>

        <p className="hidden md:block pb-2 font-mono text-[11px] text-[#574A45]">
          {isPairing
            ? "Two-front min(G₁ rho, G_T exTNFS) · e: G₁ × G₂ → G_T"
            : "1D Pollard's rho hardness · k ≈ r"}
        </p>
      </div>

      {overviewError && (
        <div className="mb-8 border-t border-b border-[#A61C24]/30 py-4 flex items-center justify-between gap-4 text-sm text-[#A61C24]">
          <span>{overviewError}</span>
          <Button variant="outline" size="sm" onClick={() => void loadOverview(today)}>
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Retry</span>
          </Button>
        </div>
      )}

      {loadingOverview && !overview ? (
        <div className="space-y-1.5 sm:space-y-[5px] py-2" aria-label="Loading daily challenge ladder">
          {Array.from({ length: skeletonAboveCount }, (_, n) => (
            <div
              key={`pre-${n}`}
              className="h-[55px] rounded-[3px] border border-[#1B1414]/10 bg-[#EBE3D5]/35 animate-pulse"
            />
          ))}
          <div className="py-3">
            <div className="h-[2px] border-b-2 border-dashed border-[#7F1226]/30" />
          </div>
          {Array.from({ length: skeletonBelowCount }, (_, n) => (
            <div
              key={`prod-${n}`}
              className="h-[55px] rounded-[3px] border border-[#1B1414]/10 bg-[#EBE3D5]/35 animate-pulse"
            />
          ))}
        </div>
      ) : overview ? (
        <CanaryMatrix
          curves={overview.curves}
          track={activeTrack}
          onOpenCurve={openCurve}
        />
      ) : null}

      {/* Parallel Equivalence Strip on Pairing track — calibrates Pairing curves directly against Prime curves */}
      {isPairing && (
        <section
          aria-label="Parallel security calibration against prime curves"
          data-testid="pairing-equivalence-strip"
          className="mt-5 grid grid-cols-1 sm:grid-cols-3 border-y border-[#1B1414]/12 divide-y sm:divide-y-0 sm:divide-x divide-[#1B1414]/12 text-xs"
        >
          <div className="py-3 sm:pr-4 space-y-0.5">
            <div className="font-mono text-[11.5px] font-semibold text-[#1B1414]">
              <Link to="/curve/bn254" className="hover:text-[#6D2222]">
                BN254 (~2¹⁰⁰)
              </Link>{" "}
              <span className="text-[#574A45]">↔</span>{" "}
              <Link to="/curve/p192" className="hover:text-[#6D2222]">
                P-192 (2⁹⁶)
              </Link>
            </div>
            <p className="text-[#524541] leading-snug">
              3,044-bit F_(p¹²) exTNFS drops BN254 ~27 bits below its 2¹²⁷ G₁ rho front.
            </p>
          </div>

          <div className="py-3 sm:px-4 space-y-0.5">
            <div className="font-mono text-[11.5px] font-semibold text-[#1B1414]">
              <Link to="/curve/bls12-381" className="hover:text-[#6D2222]">
                BLS12-381 (~2¹²⁴)
              </Link>{" "}
              <span className="text-[#574A45]">↔</span>{" "}
              <Link to="/curve/ed25519" className="hover:text-[#6D2222]">
                Ed25519 / P-256
              </Link>
            </div>
            <p className="text-[#524541] leading-snug">
              Balanced two-front security across G₁ and 4,569-bit F_(p¹²); anchors drand.
            </p>
          </div>

          <div className="py-3 sm:pl-4 space-y-0.5">
            <div className="font-mono text-[11.5px] font-semibold text-[#1B1414]">
              <span className="text-[#6D2222]">381-bit p</span>{" "}
              <span className="text-[#574A45]">≠</span>{" "}
              <Link to="/curve/p384" className="hover:text-[#6D2222]">
                P-384 (2¹⁹²)
              </Link>
            </div>
            <p className="text-[#524541] leading-snug">
              The wider prime defends F_(p¹²) against SexTNFS; subgroup order r stays 255-bit.
            </p>
          </div>
        </section>
      )}

      <section className={cn(isPairing ? "mt-6" : "mt-9")}>
        {loadingOverview && !overview ? (
          <div className="text-xs text-[#574A45] py-1">Loading verified proof ledger…</div>
        ) : overview ? (
          <button
            type="button"
            onClick={() => setLedgerOpen((v) => !v)}
            aria-expanded={ledgerOpen}
            className="inline-flex items-center gap-1.5 py-1.5 text-sm text-[#524541] hover:text-[#6D2222] transition-colors cursor-pointer"
          >
            <span className="editorial-link">
              {ledgerOpen
                ? "Hide verified proof ledger"
                : isPairing
                  ? "View pairing verified proof ledger"
                  : "View verified proof ledger"}
            </span>
            {ledgerOpen ? (
              <ChevronUp className="h-3.5 w-3.5" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" />
            )}
          </button>
        ) : null}

        {ledgerOpen && (
          <div className="animate-reveal mt-6">
            <Suspense
              fallback={
                <div className="py-6 text-xs text-[#6D5D57]">Loading verified ledger…</div>
              }
            >
              <LeaderboardPanel
                scope={lbScope}
                onScopeChange={setLbScope}
                curveFilter={lbCurve}
                onCurveFilterChange={setLbCurve}
                track={activeTrack}
                onOpenCurve={openCurve}
                utcDate={today}
                entries={lbEntries}
                loading={loadingLb}
              />
            </Suspense>
          </div>
        )}
      </section>

      {/* Below-the-fold Pairing Technical Reference on /pairings */}
      {isPairing && (
        <Suspense
          fallback={
            <div className="mt-10 py-6 text-xs text-[#6D5D57]">
              Loading pairing security reference…
            </div>
          }
        >
          <PairingReferenceSection beacon={overview?.beacon ?? null} />
        </Suspense>
      )}
    </main>
  );
}
