import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, Calendar, Clock, RefreshCw } from "lucide-react";
import { TelemetryHeader } from "@/components/TelemetryHeader";
import { CanaryBreachedBanner } from "@/components/CanaryBreachedBanner";
import { CanaryMatrix } from "@/components/CanaryMatrix";
import { ChallengeBench } from "@/components/ChallengeBench";
import { LeaderboardPanel } from "@/components/LeaderboardPanel";
import { ProtocolModal } from "@/components/ProtocolModal";
import { Footer } from "@/components/Footer";
import { Button } from "@/components/ui/button";
import {
  fetchLeaderboard,
  fetchOverview,
  type LeaderboardEntry,
  type OverviewResponse,
} from "@/lib/api";
import {
  ensureWasmReady,
  verifyBeaconInBrowser,
  type BrowserBeaconVerification,
} from "@/lib/crypto";
import { formatCountdownSec, middleTruncate } from "@/lib/format";
import {
  ALL_CURVES,
  DRAND_QUICKNET,
  isCurveId,
  todayUtcDate,
  type CurveId,
} from "@worker/curves";

const ArchitecturePage = lazy(() =>
  import("@/components/ArchitecturePage").then((m) => ({
    default: m.ArchitecturePage,
  }))
);

const AdminPage = lazy(() =>
  import("@/components/AdminPage").then((m) => ({
    default: m.AdminPage,
  }))
);

const CurveDetailPage = lazy(() =>
  import("@/components/CurveDetailPage").then((m) => ({
    default: m.CurveDetailPage,
  }))
);

type PageRoute =
  | { page: "arena" }
  | { page: "curve"; curveId: CurveId }
  | { page: "architecture" }
  | { page: "admin" };

function parseRoute(pathname: string): PageRoute {
  const clean = pathname.replace(/\/+$/, "").toLowerCase();
  if (clean === "/architecture" || clean === "/design" || clean === "/protocol") {
    return { page: "architecture" };
  }
  if (clean === "/admin") {
    return { page: "admin" };
  }
  if (clean.startsWith("/curve/")) {
    const seg = clean.slice("/curve/".length);
    if (isCurveId(seg)) {
      return { page: "curve", curveId: seg };
    }
  }
  return { page: "arena" };
}

function routeToPath(route: PageRoute): string {
  switch (route.page) {
    case "architecture":
      return "/architecture";
    case "admin":
      return "/admin";
    case "curve":
      return `/curve/${route.curveId}`;
    default:
      return "/";
  }
}

function ArenaDateToolbar({
  utcDate,
  todayDate,
  onDateChange,
  round,
  randomnessHex,
  nextDropSec,
}: {
  utcDate: string;
  todayDate: string;
  onDateChange: (nextDate: string) => void;
  round: number | null;
  randomnessHex: string | null;
  nextDropSec: number | null;
}) {
  const [countdownSec, setCountdownSec] = useState<number>(() =>
    nextDropSec ? Math.max(0, nextDropSec - Math.floor(Date.now() / 1000)) : 0
  );

  useEffect(() => {
    if (!nextDropSec) return;
    const tick = () => {
      setCountdownSec(Math.max(0, nextDropSec - Math.floor(Date.now() / 1000)));
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [nextDropSec]);

  const isHistorical = utcDate !== todayDate;

  return (
    <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-[4px] border border-[#232B27] bg-[#0D100F] px-3.5 py-2">
      <div className="flex flex-wrap items-center gap-2 font-mono text-xs text-[#9CA9A0] min-w-0">
        <span className="text-[#EEF2ED] font-medium">00:00:00 UTC Anchor</span>
        {round !== null && (
          <>
            <span className="text-[#36423C]">·</span>
            <span className="tabular">
              drand quicknet <span className="text-[#EEF2ED]">#{round}</span>
            </span>
          </>
        )}
        {randomnessHex && (
          <span
            title={`Randomness: ${randomnessHex}`}
            className="hidden md:inline text-[#69776E] tabular"
          >
            ({middleTruncate(randomnessHex, 8, 6)})
          </span>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <label className="inline-flex items-center gap-1.5 rounded-[4px] border border-[#232B27] bg-[#070809] px-2.5 h-8 text-xs text-[#9CA9A0] focus-within:border-[#B8FF00]">
          <Calendar className="h-3.5 w-3.5 text-[#9CA9A0] shrink-0" />
          <span className="sr-only">Challenge UTC date</span>
          <input
            type="date"
            value={utcDate}
            min={DRAND_QUICKNET.minContestDate}
            max={todayDate}
            onChange={(e) => {
              if (e.target.value) onDateChange(e.target.value);
            }}
            className="bg-transparent font-mono text-xs text-[#EEF2ED] outline-none tabular cursor-pointer"
          />
          {isHistorical && (
            <span className="rounded-[2px] bg-[#38BDF8]/15 px-1.5 py-0.5 font-mono text-[10px] text-[#38BDF8] whitespace-nowrap shrink-0">
              HIST
            </span>
          )}
        </label>

        {!isHistorical && nextDropSec && (
          <div
            title="Time remaining until the next 00:00:00 UTC drand quicknet daily challenge"
            className="inline-flex items-center gap-1.5 rounded-[4px] border border-[#232B27] bg-[#070809] px-2.5 h-8 font-mono text-xs text-[#9CA9A0] tabular whitespace-nowrap shrink-0"
          >
            <Clock className="h-3.5 w-3.5 text-[#9CA9A0] shrink-0" />
            <span>next drop</span>
            <span className="text-[#EEF2ED]">{formatCountdownSec(countdownSec)}</span>
          </div>
        )}
      </div>
    </div>
  );
}

export function App() {
  const today = todayUtcDate();
  const [route, setRoute] = useState<PageRoute>(() =>
    parseRoute(window.location.pathname)
  );
  const [utcDate, setUtcDate] = useState<string>(today);
  const [overview, setOverview] = useState<OverviewResponse | null>(null);
  const [overviewError, setOverviewError] = useState<string | null>(null);
  const [loadingOverview, setLoadingOverview] = useState<boolean>(true);

  const [beaconCheck, setBeaconCheck] = useState<BrowserBeaconVerification | null>(null);
  const [verifyingBeacon, setVerifyingBeacon] = useState<boolean>(true);

  const [lbScope, setLbScope] = useState<"daily" | "alltime">("daily");
  const [lbCurve, setLbCurve] = useState<CurveId | "all">("all");
  const [lbEntries, setLbEntries] = useState<LeaderboardEntry[]>([]);
  const [loadingLb, setLoadingLb] = useState<boolean>(true);

  const [protocolOpen, setProtocolOpen] = useState<boolean>(false);
  const quickSolveRef = useRef<HTMLDivElement | null>(null);

  // Browser back/forward SPA route sync
  useEffect(() => {
    const onPopState = () => {
      setRoute(parseRoute(window.location.pathname));
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  useEffect(() => {
    if (route.page === "architecture") {
      document.title = "ecdlp.live — Cryptographic Design & Visual ECDLP Tutorial";
    } else if (route.page === "admin") {
      document.title = "ecdlp.live — Submissions Admin Console";
    } else if (route.page === "curve") {
      const label =
        ALL_CURVES.find((c) => c.id === route.curveId)?.displayName ?? route.curveId;
      document.title = `ecdlp.live — ${label} Daily & All-Time Leaderboard`;
    } else {
      document.title = "ecdlp.live — Daily Elliptic Curve Discrete Log Arena & Canary";
    }
  }, [route]);

  const navigateRoute = useCallback((nextRoute: PageRoute) => {
    const nextPath = routeToPath(nextRoute);
    if (window.location.pathname !== nextPath) {
      window.history.pushState({}, "", nextPath);
    }
    setRoute(nextRoute);
    window.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior });
  }, []);

  const navigateCurve = useCallback(
    (curveId: CurveId) => {
      navigateRoute({ page: "curve", curveId });
    },
    [navigateRoute]
  );

  const scrollToQuickSolve = useCallback(() => {
    quickSolveRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, []);

  // Warm up Rust/WASM module without blocking first paint
  useEffect(() => {
    void ensureWasmReady();
  }, []);

  const loadOverview = useCallback(async (targetDate: string) => {
    setLoadingOverview(true);
    setOverviewError(null);
    try {
      const data = await fetchOverview(targetDate);
      setOverview(data);

      // Independently fetch & verify drand quicknet BLS12-381 beacon directly in browser
      setVerifyingBeacon(true);
      const bCheck = await verifyBeaconInBrowser(targetDate, data.beacon);
      setBeaconCheck(bCheck);
      setVerifyingBeacon(false);
    } catch (err) {
      setOverviewError(
        err instanceof Error ? err.message : "Failed to load daily challenge"
      );
      setVerifyingBeacon(false);
    } finally {
      setLoadingOverview(false);
    }
  }, []);

  const loadLeaderboard = useCallback(
    async (scope: "daily" | "alltime", curve: CurveId | "all", targetDate: string) => {
      setLoadingLb(true);
      try {
        const res = await fetchLeaderboard({ scope, curve, utcDate: targetDate });
        setLbEntries(res.entries);
      } catch {
        setLbEntries([]);
      } finally {
        setLoadingLb(false);
      }
    },
    []
  );

  useEffect(() => {
    void loadOverview(utcDate);
  }, [utcDate, loadOverview]);

  useEffect(() => {
    void loadLeaderboard(lbScope, lbCurve, utcDate);
  }, [lbScope, lbCurve, utcDate, loadLeaderboard]);

  const curve36 =
    overview?.curves.find((c) => c.id === "ecdlp-36") ?? overview?.curves[0] ?? null;

  const canaries = overview?.curves.filter((c) => c.tier === "canary") ?? [];
  const unbrokenCanaries = canaries.filter((c) => c.allTimeRecord === null).length;
  const brokenTodayCount =
    overview?.curves.filter((c) => c.dailySolveCount > 0).length ?? 0;

  return (
    <div className="min-h-screen bg-[#070809] text-[#EEF2ED] flex flex-col">
      <TelemetryHeader
        activePage={route.page}
        onNavigate={(page) => navigateRoute({ page })}
        round={overview?.beacon.round ?? null}
        randomnessHex={overview?.beacon.randomnessHex ?? null}
        beaconCheck={beaconCheck}
        verifyingBeacon={verifyingBeacon}
        onReverifyBeacon={() => {
          if (!overview) return;
          setVerifyingBeacon(true);
          void verifyBeaconInBrowser(utcDate, overview.beacon).then((res) => {
            setBeaconCheck(res);
            setVerifyingBeacon(false);
          });
        }}
        onOpenProtocol={() => setProtocolOpen(true)}
      />

      {/* High-Visibility Crimson Canary Crisis Banner (only renders if a 256/384-bit canary is broken) */}
      <CanaryBreachedBanner
        breaches={overview?.breachedCanaries ?? []}
        onOpenCurve={navigateCurve}
      />

      {route.page === "admin" ? (
        <Suspense
          fallback={
            <main className="mx-auto w-full max-w-[1360px] flex-1 px-4 pt-10 sm:px-6 lg:px-8 font-mono text-xs text-[#9CA9A0]">
              Loading admin console…
            </main>
          }
        >
          <AdminPage onNavigateArena={() => navigateRoute({ page: "arena" })} />
        </Suspense>
      ) : route.page === "architecture" ? (
        <Suspense
          fallback={
            <main className="mx-auto w-full max-w-[1360px] flex-1 px-4 pt-10 sm:px-6 lg:px-8 font-mono text-xs text-[#9CA9A0]">
              Loading cryptographic architecture…
            </main>
          }
        >
          <ArchitecturePage
            onNavigateArena={(selectCurve36) => {
              navigateRoute({ page: "arena" });
              if (selectCurve36) {
                window.setTimeout(() => scrollToQuickSolve(), 60);
              }
            }}
          />
        </Suspense>
      ) : route.page === "curve" ? (
        <Suspense
          fallback={
            <main className="mx-auto w-full max-w-[1360px] flex-1 px-4 pt-10 sm:px-6 lg:px-8 font-mono text-xs text-[#9CA9A0]">
              Loading curve telemetry…
            </main>
          }
        >
          <CurveDetailPage
            curveId={route.curveId}
            utcDate={utcDate}
            todayDate={today}
            onDateChange={setUtcDate}
            onSelectCurveRoute={navigateCurve}
            onNavigateArena={() => navigateRoute({ page: "arena" })}
            onGlobalDataChanged={() => {
              void loadOverview(utcDate);
              void loadLeaderboard(lbScope, lbCurve, utcDate);
            }}
          />
        </Suspense>
      ) : (
        <main className="mx-auto w-full max-w-[1360px] flex-1 px-4 pt-6 sm:px-6 lg:px-8 space-y-5">
          {/* Compact Operational Headline & Live Canary Telemetry Strip */}
          <section className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between border-b border-[#232B27] pb-5">
            <div className="max-w-2xl space-y-1.5">
              <h1 className="text-2xl sm:text-3xl font-bold tracking-[-0.03em] text-[#EEF2ED]">
                Daily Elliptic Curve Discrete Log Arena
              </h1>
              <p className="text-sm text-[#9CA9A0] leading-relaxed">
                Live cryptographic canary for Bitcoin, TLS, and SSH curves alongside a 9-curve daily speedrun ladder anchored to{" "}
                <code className="font-mono text-xs text-[#EEF2ED]">drand quicknet</code>. Break{" "}
                <code className="font-mono text-xs text-[#B8FF00]">ECDLP-36</code> right in your browser or click any curve for full daily &amp; all-time leaderboards.
              </p>
            </div>

            {/* 3 clean operational telemetry counters */}
            <div className="grid grid-cols-3 gap-2.5 sm:gap-3 shrink-0">
              <div className="rounded-[4px] border border-[#232B27] bg-[#0D100F] px-3.5 py-2.5">
                <div className="font-mono text-[10px] text-[#69776E]">256/384b CANARIES</div>
                <div className="mt-1 font-mono text-base font-semibold tabular text-[#EEF2ED]">
                  {overview ? (
                    <span
                      className={
                        unbrokenCanaries === canaries.length
                          ? "text-[#B8FF00]"
                          : "text-[#FF3B3B]"
                      }
                    >
                      {unbrokenCanaries}/{canaries.length} INTACT
                    </span>
                  ) : (
                    "—"
                  )}
                </div>
              </div>

              <div className="rounded-[4px] border border-[#232B27] bg-[#0D100F] px-3.5 py-2.5">
                <div className="font-mono text-[10px] text-[#69776E]">BROKEN TODAY</div>
                <div className="mt-1 font-mono text-base font-semibold tabular text-[#EEF2ED]">
                  {overview ? `${brokenTodayCount}/${overview.curves.length}` : "—"}
                </div>
              </div>

              <div className="rounded-[4px] border border-[#232B27] bg-[#0D100F] px-3.5 py-2.5">
                <div className="font-mono text-[10px] text-[#69776E]">VERIFIED PROOFS</div>
                <div className="mt-1 font-mono text-base font-semibold tabular text-[#EEF2ED]">
                  {overview ? overview.totalVerifiedBreaks.toLocaleString("en-US") : "—"}
                </div>
              </div>
            </div>
          </section>

          {/* Daily UTC Anchor & Next-Drop Toolbar */}
          <ArenaDateToolbar
            utcDate={utcDate}
            todayDate={today}
            onDateChange={setUtcDate}
            round={overview?.beacon.round ?? null}
            randomnessHex={overview?.beacon.randomnessHex ?? null}
            nextDropSec={overview?.nextDropSec ?? null}
          />

          {/* Error state */}
          {overviewError && (
            <div className="rounded-[4px] border border-[#FF3B3B]/50 bg-[#FF3B3B]/10 p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-sm text-[#FF8A8A]">
                <AlertTriangle className="h-4 w-4 text-[#FF3B3B] shrink-0" />
                <span>{overviewError}</span>
              </div>
              <Button variant="secondary" size="sm" onClick={() => void loadOverview(utcDate)}>
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Retry</span>
              </Button>
            </div>
          )}

          {/* Primary Split Workspace: 9-Curve Overview Matrix (left) + 36-bit Quick-Solve Bench (right) */}
          {loadingOverview && !overview ? (
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
              <div className="xl:col-span-7 h-[520px] rounded-[4px] border border-[#232B27] bg-[#0D100F] animate-pulse" />
              <div className="xl:col-span-5 h-[520px] rounded-[4px] border border-[#232B27] bg-[#0D100F] animate-pulse" />
            </div>
          ) : overview && curve36 ? (
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
              <div className="xl:col-span-7 min-w-0">
                <CanaryMatrix
                  curves={overview.curves}
                  onOpenCurve={navigateCurve}
                  onFocusQuickSolve={scrollToQuickSolve}
                  utcDate={utcDate}
                />
              </div>

              <div ref={quickSolveRef} className="xl:col-span-5 min-w-0 xl:sticky xl:top-4">
                <ChallengeBench
                  curve={curve36}
                  round={overview.beacon.round}
                  utcDate={utcDate}
                  randomnessHex={overview.beacon.randomnessHex}
                  onSelectCurve={navigateCurve}
                  onOpenCurveDetail={navigateCurve}
                  onSubmitted={() => {
                    void loadOverview(utcDate);
                    void loadLeaderboard(lbScope, lbCurve, utcDate);
                  }}
                />
              </div>
            </div>
          ) : null}

          {/* Full-Width Verified Proof Ledger */}
          <LeaderboardPanel
            scope={lbScope}
            onScopeChange={setLbScope}
            curveFilter={lbCurve}
            onCurveFilterChange={setLbCurve}
            onOpenCurve={navigateCurve}
            utcDate={utcDate}
            entries={lbEntries}
            loading={loadingLb}
          />
        </main>
      )}

      <Footer
        onOpenArchitecture={() => navigateRoute({ page: "architecture" })}
        onOpenAdmin={() => navigateRoute({ page: "admin" })}
      />
      <ProtocolModal
        open={protocolOpen}
        onOpenChange={setProtocolOpen}
        onOpenArchitecture={() => {
          setProtocolOpen(false);
          navigateRoute({ page: "architecture" });
        }}
      />
    </div>
  );
}
export default App;
