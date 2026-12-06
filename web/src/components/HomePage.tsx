import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router";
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
import { formatReadableUtcDate } from "@/lib/format";
import { lazyWithRetry } from "@/lib/lazyWithRetry";
import { todayUtcDate, type CurveId } from "@worker/curves";

const LeaderboardPanel = lazyWithRetry(() =>
  import("@/components/LeaderboardPanel").then((m) => ({
    default: m.LeaderboardPanel,
  }))
);

interface HomePageProps {
  onBreachedCanaries: (breaches: BreachedCanaryAlert[]) => void;
}

export function HomePage({ onBreachedCanaries }: HomePageProps) {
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
    fetchLeaderboard({ scope: lbScope, curve: lbCurve, utcDate: today }, ac.signal)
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
  }, [ledgerOpen, lbScope, lbCurve, today]);

  const openCurve = useCallback(
    (curveId: CurveId) => {
      navigate(`/curve/${curveId}`);
    },
    [navigate]
  );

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
          {[0, 1, 2, 3, 4, 5, 6, 7].map((n) => (
            <div
              key={`pre-${n}`}
              className="h-[55px] rounded-[3px] border border-[#1B1414]/10 bg-[#EBE3D5]/35 animate-pulse"
            />
          ))}
          <div className="py-3">
            <div className="h-[2px] border-b-2 border-dashed border-[#7F1226]/30" />
          </div>
          {[0, 1, 2, 3].map((n) => (
            <div
              key={`prod-${n}`}
              className="h-[55px] rounded-[3px] border border-[#1B1414]/10 bg-[#EBE3D5]/35 animate-pulse"
            />
          ))}
        </div>
      ) : overview ? (
        <CanaryMatrix curves={overview.curves} onOpenCurve={openCurve} />
      ) : null}

      <section className="mt-9">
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
                onOpenCurve={openCurve}
                utcDate={today}
                entries={lbEntries}
                loading={loadingLb}
              />
            </Suspense>
          </div>
        )}
      </section>
    </main>
  );
}
