import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { Calendar, ChevronDown, ChevronUp, RefreshCw } from "lucide-react";
import { TelemetryHeader } from "@/components/TelemetryHeader";
import { CanaryBreachedBanner } from "@/components/CanaryBreachedBanner";
import { CanaryMatrix } from "@/components/CanaryMatrix";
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

const HowItWorksPage = lazy(() =>
  import("@/components/HowItWorksPage").then((m) => ({
    default: m.HowItWorksPage,
  }))
);

const AlgorithmsPage = lazy(() =>
  import("@/components/AlgorithmsPage").then((m) => ({
    default: m.AlgorithmsPage,
  }))
);

const HallOfFamePage = lazy(() =>
  import("@/components/HallOfFamePage").then((m) => ({
    default: m.HallOfFamePage,
  }))
);

const DrandHistoryPage = lazy(() =>
  import("@/components/DrandHistoryPage").then((m) => ({
    default: m.DrandHistoryPage,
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
  | { page: "how-it-works" }
  | { page: "algorithms" }
  | { page: "history" }
  | { page: "hall-of-fame" }
  | { page: "admin" };

function parseRoute(pathname: string): PageRoute {
  const clean = pathname.replace(/\/+$/, "").toLowerCase();
  if (clean === "/how-it-works" || clean === "/how" || clean === "/about") {
    return { page: "how-it-works" };
  }
  if (
    clean === "/algorithms" ||
    clean === "/architecture" ||
    clean === "/design" ||
    clean === "/protocol"
  ) {
    return { page: "algorithms" };
  }
  if (
    clean === "/history" ||
    clean === "/drand" ||
    clean === "/drand-history" ||
    clean === "/seeds"
  ) {
    return { page: "history" };
  }
  if (clean === "/hall-of-fame" || clean === "/hof" || clean === "/records") {
    return { page: "hall-of-fame" };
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

function parseDateFromSearch(search: string, today: string): string | null {
  const raw = new URLSearchParams(search).get("date")?.trim();
  if (!raw || !/^\d{4}-\d{2}-\d{2}$/.test(raw)) return null;
  if (raw < DRAND_QUICKNET.minContestDate || raw > today) return null;
  return raw;
}

function routeToPath(route: PageRoute, dateQuery?: string, today?: string): string {
  switch (route.page) {
    case "how-it-works":
      return "/how-it-works";
    case "algorithms":
      return "/algorithms";
    case "history":
      return "/history";
    case "hall-of-fame":
      return "/hall-of-fame";
    case "admin":
      return "/admin";
    case "curve":
      if (dateQuery && today && dateQuery !== today) {
        return `/curve/${route.curveId}?date=${encodeURIComponent(dateQuery)}`;
      }
      return `/curve/${route.curveId}`;
    default:
      return "/";
  }
}

function formatReadableUtcDate(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  if (!y || !m || !d) return iso;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

function CountdownWhisper({ nextDropSec }: { nextDropSec: number | null }) {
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

  if (!nextDropSec) return null;
  return (
    <span className="font-mono tabular">
      Next locks in {formatCountdownSec(countdownSec)}
    </span>
  );
}

export function App() {
  const today = todayUtcDate();
  const [route, setRoute] = useState<PageRoute>(() =>
    parseRoute(window.location.pathname)
  );
  const [utcDate, setUtcDate] = useState<string>(
    () => parseDateFromSearch(window.location.search, today) ?? today
  );
  const [overview, setOverview] = useState<OverviewResponse | null>(null);
  const [overviewError, setOverviewError] = useState<string | null>(null);
  const [loadingOverview, setLoadingOverview] = useState<boolean>(true);

  const [beaconCheck, setBeaconCheck] = useState<BrowserBeaconVerification | null>(null);
  const [verifyingBeacon, setVerifyingBeacon] = useState<boolean>(true);

  const [verifyDrawerOpen, setVerifyDrawerOpen] = useState<boolean>(false);
  const [ledgerOpen, setLedgerOpen] = useState<boolean>(false);

  const [lbScope, setLbScope] = useState<"daily" | "alltime">("daily");
  const [lbCurve, setLbCurve] = useState<CurveId | "all">("all");
  const [lbEntries, setLbEntries] = useState<LeaderboardEntry[]>([]);
  const [loadingLb, setLoadingLb] = useState<boolean>(false);

  const [protocolOpen, setProtocolOpen] = useState<boolean>(false);

  useEffect(() => {
    const onPopState = () => {
      setRoute(parseRoute(window.location.pathname));
      const d = parseDateFromSearch(window.location.search, today);
      if (d) setUtcDate(d);
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [today]);

  useEffect(() => {
    if (route.page === "how-it-works") {
      document.title = "How the challenge works — ecdlp.live";
    } else if (route.page === "algorithms") {
      document.title = "ECDLP Algorithms & Visual Deep Dive — ecdlp.live";
    } else if (route.page === "history") {
      document.title = "drand History & h2c Challenges — ecdlp.live";
    } else if (route.page === "hall-of-fame") {
      document.title = "Hall of Fame — ecdlp.live";
    } else if (route.page === "admin") {
      document.title = "Admin — ecdlp.live";
    } else if (route.page === "curve") {
      const label =
        ALL_CURVES.find((c) => c.id === route.curveId)?.displayName ?? route.curveId;
      document.title = `${label} — ecdlp.live`;
    } else {
      document.title = "ecdlp.live — Elliptic Curve Speedrun Leaderboard";
    }
  }, [route]);

  const navigateRoute = useCallback(
    (nextRoute: PageRoute, targetDate?: string) => {
      const effectiveDate = targetDate ?? (nextRoute.page === "curve" ? utcDate : undefined);
      if (targetDate) {
        setUtcDate(targetDate);
      }
      const nextUrl = routeToPath(nextRoute, effectiveDate, today);
      const currentUrl = window.location.pathname + window.location.search;
      if (currentUrl !== nextUrl) {
        window.history.pushState({}, "", nextUrl);
      }
      setRoute(nextRoute);
      window.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior });
    },
    [today, utcDate]
  );

  const navigateCurve = useCallback(
    (curveId: CurveId, targetDate?: string) => {
      navigateRoute({ page: "curve", curveId }, targetDate);
    },
    [navigateRoute]
  );

  const handleDateChange = useCallback(
    (nextDate: string) => {
      setUtcDate(nextDate);
      if (route.page === "curve") {
        const nextUrl = routeToPath(route, nextDate, today);
        if (window.location.pathname + window.location.search !== nextUrl) {
          window.history.replaceState({}, "", nextUrl);
        }
      }
    },
    [route, today]
  );

  useEffect(() => {
    void ensureWasmReady();
  }, []);

  const loadOverview = useCallback(async (targetDate: string) => {
    setLoadingOverview(true);
    setOverviewError(null);
    try {
      const data = await fetchOverview(targetDate);
      setOverview(data);

      setVerifyingBeacon(true);
      const bCheck = await verifyBeaconInBrowser(targetDate, data.beacon);
      setBeaconCheck(bCheck);
      setVerifyingBeacon(false);
    } catch (err) {
      setOverviewError(
        err instanceof Error ? err.message : "Could not load today's locks"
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
    if (ledgerOpen) {
      void loadLeaderboard(lbScope, lbCurve, utcDate);
    }
  }, [ledgerOpen, lbScope, lbCurve, utcDate, loadLeaderboard]);

  const breachedCanaries = overview?.breachedCanaries ?? [];
  const isHistorical = utcDate !== today;
  const isWidePage =
    route.page === "algorithms" ||
    route.page === "history" ||
    route.page === "hall-of-fame" ||
    route.page === "admin";

  return (
    <div className="min-h-screen flex flex-col text-[#1B1414]">
      <CanaryBreachedBanner
        breaches={breachedCanaries}
        onOpenCurve={navigateCurve}
      />

      <TelemetryHeader
        activePage={route.page}
        onNavigate={(page) => navigateRoute({ page })}
      />

      {route.page === "admin" ? (
        <Suspense
          fallback={
            <main className="mx-auto w-full max-w-[1060px] flex-1 px-5 pt-16 sm:px-8 text-sm text-[#84736D]">
              Loading admin console…
            </main>
          }
        >
          <AdminPage onNavigateArena={() => navigateRoute({ page: "arena" })} />
        </Suspense>
      ) : route.page === "how-it-works" ? (
        <Suspense
          fallback={
            <main className="mx-auto w-full max-w-[860px] flex-1 px-5 pt-16 sm:px-8 text-sm text-[#84736D]">
              Loading…
            </main>
          }
        >
          <HowItWorksPage
            onNavigateArena={(open36) => {
              if (open36) {
                navigateCurve("ecdlp-36");
              } else {
                navigateRoute({ page: "arena" });
              }
            }}
            onOpenAlgorithms={() => navigateRoute({ page: "algorithms" })}
            onOpenHallOfFame={() => navigateRoute({ page: "hall-of-fame" })}
            onOpenProtocol={() => setProtocolOpen(true)}
          />
        </Suspense>
      ) : route.page === "algorithms" ? (
        <Suspense
          fallback={
            <main className="mx-auto w-full max-w-[1060px] flex-1 px-5 pt-16 sm:px-8 text-sm text-[#84736D]">
              Loading algorithm guide…
            </main>
          }
        >
          <AlgorithmsPage
            onNavigateArena={(open36) => {
              if (open36) {
                navigateCurve("ecdlp-36");
              } else {
                navigateRoute({ page: "arena" });
              }
            }}
            onOpenHowItWorks={() => navigateRoute({ page: "how-it-works" })}
          />
        </Suspense>
      ) : route.page === "history" ? (
        <Suspense
          fallback={
            <main className="mx-auto w-full max-w-[1060px] flex-1 px-5 pt-16 sm:px-8 text-sm text-[#84736D]">
              Loading drand history…
            </main>
          }
        >
          <DrandHistoryPage
            onNavigateArena={() => navigateRoute({ page: "arena" })}
            onOpenCurve={navigateCurve}
          />
        </Suspense>
      ) : route.page === "hall-of-fame" ? (
        <Suspense
          fallback={
            <main className="mx-auto w-full max-w-[1060px] flex-1 px-5 pt-16 sm:px-8 text-sm text-[#84736D]">
              Loading Hall of Fame…
            </main>
          }
        >
          <HallOfFamePage
            onNavigateArena={() => navigateRoute({ page: "arena" })}
            onOpenCurve={navigateCurve}
          />
        </Suspense>
      ) : route.page === "curve" ? (
        <Suspense
          fallback={
            <main className="mx-auto w-full max-w-[920px] flex-1 px-5 pt-16 sm:px-8 text-sm text-[#84736D]">
              Loading curve dossier…
            </main>
          }
        >
          <CurveDetailPage
            curveId={route.curveId}
            utcDate={utcDate}
            todayDate={today}
            onDateChange={handleDateChange}
            onSelectCurveRoute={navigateCurve}
            onNavigateArena={() => navigateRoute({ page: "arena" })}
            onGlobalDataChanged={() => {
              void loadOverview(utcDate);
              if (ledgerOpen) void loadLeaderboard(lbScope, lbCurve, utcDate);
            }}
          />
        </Suspense>
      ) : (
        <main className="mx-auto w-full max-w-[920px] flex-1 px-5 sm:px-8">
          {/* One-Liner Speedrun Masthead */}
          <section className="pt-5 pb-5 sm:pt-6 sm:pb-6">
            <div className="space-y-2 min-w-0">
              <h1 className="font-display text-[clamp(1.65rem,3.45vw,2.45rem)] font-semibold uppercase leading-[1.02] tracking-[0.015em] text-[#1B1414]">
                How fast can you break an elliptic curve<span className="text-[#6D2222]">?</span>
              </h1>

              {/* Quiet living telemetry whisper + expandable transparency/date line */}
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[#84736D]">
                <span>{formatReadableUtcDate(utcDate)}</span>
                <span aria-hidden="true">·</span>
                {!isHistorical && overview ? (
                  <>
                    <CountdownWhisper nextDropSec={overview.nextDropSec} />
                    <span aria-hidden="true">·</span>
                  </>
                ) : (
                  <>
                    <span className="text-[#6D2222]">Historical day</span>
                    <span aria-hidden="true">·</span>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => setVerifyDrawerOpen((v) => !v)}
                  aria-expanded={verifyDrawerOpen}
                  className="editorial-link text-[#5E504C] cursor-pointer"
                >
                  {verifyingBeacon
                    ? "Verifying randomness…"
                    : beaconCheck?.verified
                      ? "Verified live"
                      : "Inspect randomness"}
                </button>
                <span aria-hidden="true">·</span>
                <a
                  href="/history"
                  onClick={(e) => {
                    e.preventDefault();
                    navigateRoute({ page: "history" });
                  }}
                  className="editorial-link text-[#6D2222] font-medium"
                >
                  drand history
                </a>
              </div>
            </div>

            {verifyDrawerOpen && (
              <div className="animate-reveal mt-5 w-full border-t border-b border-[#1B1414]/12 py-4 px-2 text-left text-xs text-[#5E504C] space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span>
                    {beaconCheck?.verified ? (
                      <>
                        Your browser independently verified League of Entropy{" "}
                        <strong className="font-medium text-[#1B1414]">
                          drand quicknet
                        </strong>{" "}
                        round{" "}
                        <span className="font-mono text-[#1B1414]">
                          #{overview?.beacon.round}
                        </span>{" "}
                        via BLS12-381 ({beaconCheck.verifyMs}ms).
                      </>
                    ) : (
                      "Unable to verify drand beacon directly from browser."
                    )}
                  </span>
                  {overview && (
                    <button
                      type="button"
                      onClick={() => {
                        setVerifyingBeacon(true);
                        void verifyBeaconInBrowser(utcDate, overview.beacon).then((res) => {
                          setBeaconCheck(res);
                          setVerifyingBeacon(false);
                        });
                      }}
                      className="editorial-link text-[#6D2222] cursor-pointer shrink-0"
                    >
                      Re-check
                    </button>
                  )}
                </div>

                {overview?.beacon.randomnessHex && (
                  <div className="font-mono text-[11px] text-[#84736D] break-all">
                    seed: {middleTruncate(overview.beacon.randomnessHex, 18, 14)}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <label className="inline-flex items-center gap-2 text-xs text-[#5E504C]">
                    <Calendar className="h-3.5 w-3.5 text-[#84736D]" />
                    <span>Inspect another UTC day:</span>
                    <input
                      type="date"
                      value={utcDate}
                      min={DRAND_QUICKNET.minContestDate}
                      max={today}
                      onChange={(e) => {
                        if (e.target.value) setUtcDate(e.target.value);
                      }}
                      className="rounded-[3px] border border-[#1B1414]/20 bg-[#FAF7F1] px-2 py-1 font-mono text-xs text-[#1B1414] outline-none focus:border-[#6D2222] cursor-pointer"
                    />
                  </label>
                  {isHistorical && (
                    <button
                      type="button"
                      onClick={() => setUtcDate(today)}
                      className="editorial-link text-xs text-[#6D2222] cursor-pointer"
                    >
                      Return to today
                    </button>
                  )}
                  <a
                    href="/history"
                    onClick={(e) => {
                      e.preventDefault();
                      navigateRoute({ page: "history" });
                    }}
                    className="editorial-link text-xs text-[#6D2222]"
                  >
                    Browse all daily drand seeds &amp; h2c keys →
                  </a>
                </div>
              </div>
            )}
          </section>

          {overviewError && (
            <div className="mb-10 border-t border-b border-[#A61C1C]/30 py-4 flex items-center justify-between gap-4 text-sm text-[#A61C1C]">
              <span>{overviewError}</span>
              <Button variant="outline" size="sm" onClick={() => void loadOverview(utcDate)}>
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Retry</span>
              </Button>
            </div>
          )}

          {loadingOverview && !overview ? (
            <div className="space-y-4 py-8">
              {[0, 1, 2, 3, 4].map((n) => (
                <div
                  key={n}
                  className="h-14 border-b border-[#1B1414]/10 bg-[#EBE3D5]/30 animate-pulse"
                />
              ))}
            </div>
          ) : overview ? (
            <CanaryMatrix
              curves={overview.curves}
              onOpenCurve={navigateCurve}
            />
          ) : null}

          {/* Quiet Disclosure Row */}
          <section className="mt-12">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <button
                type="button"
                onClick={() => setLedgerOpen((v) => !v)}
                aria-expanded={ledgerOpen}
                className="inline-flex items-center gap-1.5 text-sm text-[#5E504C] hover:text-[#6D2222] transition-colors cursor-pointer"
              >
                <span className="editorial-link">
                  {ledgerOpen
                    ? "Hide verified proof ledger"
                    : `View verified proof ledger (${overview?.totalVerifiedBreaks ?? 0} total)`}
                </span>
                {ledgerOpen ? (
                  <ChevronUp className="h-3.5 w-3.5" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5" />
                )}
              </button>

              <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-[#5E504C]">
                <a
                  href="/history"
                  onClick={(e) => {
                    e.preventDefault();
                    navigateRoute({ page: "history" });
                  }}
                  className="editorial-link text-[#6D2222]"
                >
                  drand History
                </a>
                <a
                  href="/hall-of-fame"
                  onClick={(e) => {
                    e.preventDefault();
                    navigateRoute({ page: "hall-of-fame" });
                  }}
                  className="editorial-link"
                >
                  Hall of Fame
                </a>
                <a
                  href="/how-it-works"
                  onClick={(e) => {
                    e.preventDefault();
                    navigateRoute({ page: "how-it-works" });
                  }}
                  className="editorial-link"
                >
                  How it works
                </a>
                <a
                  href="/algorithms"
                  onClick={(e) => {
                    e.preventDefault();
                    navigateRoute({ page: "algorithms" });
                  }}
                  className="editorial-link"
                >
                  Algorithms
                </a>
              </div>
            </div>

            {ledgerOpen && (
              <div className="animate-reveal mt-6">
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
              </div>
            )}
          </section>
        </main>
      )}

      <Footer
        wide={isWidePage}
        onOpenHowItWorks={() => navigateRoute({ page: "how-it-works" })}
        onOpenAlgorithms={() => navigateRoute({ page: "algorithms" })}
        onOpenHistory={() => navigateRoute({ page: "history" })}
        onOpenHallOfFame={() => navigateRoute({ page: "hall-of-fame" })}
        onOpenProtocol={() => setProtocolOpen(true)}
      />

      <ProtocolModal
        open={protocolOpen}
        onOpenChange={setProtocolOpen}
        onOpenArchitecture={() => {
          setProtocolOpen(false);
          navigateRoute({ page: "algorithms" });
        }}
      />
    </div>
  );
}
export default App;
