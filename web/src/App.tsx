import { Suspense, useEffect, useRef, useState } from "react";
import { Navigate, Route, Routes, useLocation, useNavigate, useParams } from "react-router";
import { TelemetryHeader } from "@/components/TelemetryHeader";
import { CanaryBreachedBanner } from "@/components/CanaryBreachedBanner";
import { StagingBanner, isStagingEnvironment } from "@/components/StagingBanner";
import { Footer } from "@/components/Footer";
import { HomePage } from "@/components/HomePage";
import { RouteErrorBoundary } from "@/components/RouteErrorBoundary";
import type { BreachedCanaryAlert, BreachedSpecialKeyAlert } from "@/lib/api";
import { lazyWithRetry } from "@/lib/lazyWithRetry";
import { useSolarTheme } from "@/lib/solarTheme";
import {
  ALL_CURVES,
  dailyAnchorForDate,
  DRAND_QUICKNET,
  isCurveActiveOnDate,
  isCurveId,
  todayUtcDate,
  type CurveId,
  type CurveTrack,
} from "@worker/curves";
import { getSpecialKeySpec, isSpecialKeySlug, type SpecialKeySlug } from "@worker/specialKeys";

const HowItWorksPage = lazyWithRetry(() =>
  import("@/components/HowItWorksPage").then((m) => ({ default: m.HowItWorksPage }))
);
const AlgorithmsPage = lazyWithRetry(() =>
  import("@/components/AlgorithmsPage").then((m) => ({ default: m.AlgorithmsPage }))
);
const SubexponentialPage = lazyWithRetry(() =>
  import("@/components/SubexponentialPage").then((m) => ({ default: m.SubexponentialPage }))
);
const HallOfFamePage = lazyWithRetry(() =>
  import("@/components/HallOfFamePage").then((m) => ({ default: m.HallOfFamePage }))
);
const DrandHistoryPage = lazyWithRetry(() =>
  import("@/components/DrandHistoryPage").then((m) => ({ default: m.DrandHistoryPage }))
);
const CurveDetailPage = lazyWithRetry(() =>
  import("@/components/CurveDetailPage").then((m) => ({ default: m.CurveDetailPage }))
);
const ProofDetailPage = lazyWithRetry(() =>
  import("@/components/ProofDetailPage").then((m) => ({ default: m.ProofDetailPage }))
);
const SolverProfilePage = lazyWithRetry(() =>
  import("@/components/SolverProfilePage").then((m) => ({ default: m.SolverProfilePage }))
);
const AdminPage = lazyWithRetry(() =>
  import("@/components/AdminPage").then((m) => ({ default: m.AdminPage }))
);
const FamousKeysPage = lazyWithRetry(() =>
  import("@/components/FamousKeysPage").then((m) => ({ default: m.FamousKeysPage }))
);
const FamousKeyDetailPage = lazyWithRetry(() =>
  import("@/components/FamousKeyDetailPage").then((m) => ({ default: m.FamousKeyDetailPage }))
);
const TransparencyLogPage = lazyWithRetry(() =>
  import("@/components/TransparencyLogPage").then((m) => ({ default: m.TransparencyLogPage }))
);

function RouteLoadingFallback() {
  return (
    <main className="mx-auto w-full max-w-[920px] flex-1 px-5 pt-7 sm:px-8 space-y-4">
      <div className="h-7 w-48 bg-linen/70 animate-pulse rounded-[2px]" />
      <div className="h-24 w-full bg-linen/50 animate-pulse rounded-[2px]" />
      <div className="h-32 w-full bg-linen/40 animate-pulse rounded-[2px]" />
    </main>
  );
}

function VaultSlugRedirect() {
  const { slug } = useParams<{ slug: string }>();
  const location = useLocation();
  const target = slug ? `/vault/${encodeURIComponent(slug)}${location.search}` : "/vault";
  return <Navigate to={target} replace />;
}

function isValidDayParam(raw: string | undefined): raw is string {
  if (!raw || !/^\d{4}-\d{2}-\d{2}$/.test(raw)) return false;
  if (raw < DRAND_QUICKNET.minContestDate) return false;
  try {
    return dailyAnchorForDate(raw).utcDate === raw;
  } catch {
    return false;
  }
}

function DayChallengeRoute({
  onBreachedCanaries,
  onBreachedSpecialKeys,
}: {
  onBreachedCanaries: (breaches: BreachedCanaryAlert[]) => void;
  onBreachedSpecialKeys: (breaches: BreachedSpecialKeyAlert[]) => void;
}) {
  const { utcDate } = useParams<{ utcDate: string }>();
  const location = useLocation();
  if (!isValidDayParam(utcDate)) {
    return <Navigate to="/" replace />;
  }
  const trackParam = new URLSearchParams(location.search).get("track")?.trim().toLowerCase();
  const activeTrack: CurveTrack = trackParam === "pairing" ? "pairing" : "prime";
  return (
    <HomePage
      activeTrack={activeTrack}
      requestedDate={utcDate}
      onBreachedCanaries={onBreachedCanaries}
      onBreachedSpecialKeys={onBreachedSpecialKeys}
    />
  );
}

export function App() {
  const location = useLocation();
  const navigate = useNavigate();
  const [breachedCanaries, setBreachedCanaries] = useState<BreachedCanaryAlert[]>([]);
  const [breachedSpecialKeys, setBreachedSpecialKeys] = useState<BreachedSpecialKeyAlert[]>([]);
  const prevPathRef = useRef<string>("");

  // Quiet background IP-solar monitor (zero UI, transitions live across sunrise/sunset; honors ?theme=light|dark)
  useSolarTheme(location.search);

  const isStaging = isStagingEnvironment();

  const pathname = location.pathname.replace(/\/+$/, "").toLowerCase() || "/";

  // Sync document title & scroll position cleanly on route transitions
  useEffect(() => {
    const prevPath = prevPathRef.current;
    prevPathRef.current = pathname;

    const prefix = isStaging ? "[STAGING] " : "";
    const tabParam = new URLSearchParams(location.search).get("tab")?.trim().toLowerCase();
    const isTrackToggle =
      (prevPath === "/" && pathname === "/pairings") ||
      (prevPath === "/pairings" && pathname === "/");
    const isHowPath = (p: string) =>
      p === "/how-it-works" || p === "/protocol" || p === "/spec";
    const isHowTabToggle = isHowPath(prevPath) && isHowPath(pathname);

    if (!location.hash && !((isTrackToggle || isHowTabToggle) && window.scrollY < 180)) {
      window.scrollTo({ top: 0 });
    }

    if (
      pathname === "/protocol" ||
      pathname === "/spec" ||
      (pathname === "/how-it-works" && (tabParam === "protocol" || tabParam === "spec"))
    ) {
      document.title = `${prefix}ecdlp.live-v1 Protocol Specification | ecdlp.live`;
    } else if (pathname === "/how-it-works" && tabParam === "api") {
      document.title = `${prefix}REST API Reference | ecdlp.live`;
    } else if (pathname === "/how-it-works" || pathname === "/how" || pathname === "/about") {
      document.title = `${prefix}How ecdlp.live works | ecdlp.live`;
    } else if (pathname === "/algorithms" || pathname === "/algo") {
      document.title = `${prefix}ECDLP Algorithms & Visual Deep Dive | ecdlp.live`;
    } else if (pathname === "/subexponential" || pathname === "/subexp") {
      document.title = `${prefix}How the Dec 2026 Subexponential Elliptic Curve Attack Works | ecdlp.live`;
    } else if (pathname === "/pairings" || pathname === "/pairing-friendly" || pathname === "/bls12-381") {
      document.title = `${prefix}Pairing-Friendly Curves | ecdlp.live`;
    } else if (pathname === "/history" || pathname === "/drand" || pathname === "/drand-history") {
      document.title = `${prefix}drand History & Daily Challenges | ecdlp.live`;
    } else if (pathname === "/log" || pathname.startsWith("/log/")) {
      const lmMatch = pathname.match(/^\/log\/(?:landmark|bucket\/time)\/(\d+)$/);
      if (lmMatch) {
        document.title = `${prefix}Time Bucket #${lmMatch[1]} · Transparency Log (Beta) | ecdlp.live`;
      } else {
        document.title = `${prefix}Ordered Transparency Log (Beta) | ecdlp.live`;
      }
    } else if (pathname === "/hall-of-fame" || pathname === "/hof" || pathname === "/records") {
      document.title = `${prefix}Hall of Fame | ecdlp.live`;
    } else if (pathname === "/vault" || pathname === "/famous" || pathname === "/special") {
      document.title = `${prefix}The Vault: Famous Public Keys | ecdlp.live`;
    } else if (
      pathname.startsWith("/vault/") ||
      pathname.startsWith("/famous/") ||
      pathname.startsWith("/special/")
    ) {
      const seg = pathname.startsWith("/vault/")
        ? pathname.slice("/vault/".length)
        : pathname.startsWith("/famous/")
          ? pathname.slice("/famous/".length)
          : pathname.slice("/special/".length);
      if (isSpecialKeySlug(seg)) {
        const spec = getSpecialKeySpec(seg);
        const curveLabel = ALL_CURVES.find((c) => c.id === spec.curveId)?.displayName ?? spec.curveId;
        document.title = `${prefix}${spec.name} (${curveLabel}) | The Vault | ecdlp.live`;
      } else {
        document.title = `${prefix}${seg} | The Vault | ecdlp.live`;
      }
    } else if (pathname === "/admin") {
      document.title = `${prefix}Admin | ecdlp.live`;
    } else if (pathname.startsWith("/proof/")) {
      const seg = pathname.slice("/proof/".length);
      // Preserve rich SSR title if already populated; ProofDetailPage updates with exact handle/curve once loaded
      if (!document.title.includes(" | ecdlp.live") || document.title.startsWith(`${prefix}ecdlp.live |`)) {
        document.title = `${prefix}Verified Proof #${seg} | ecdlp.live`;
      }
    } else if (pathname.startsWith("/solver/") || pathname.startsWith("/u/")) {
      const cleanRaw = location.pathname.replace(/\/+$/, "");
      const rawSeg = cleanRaw.toLowerCase().startsWith("/solver/")
        ? cleanRaw.slice("/solver/".length)
        : cleanRaw.slice("/u/".length);
      let decoded = rawSeg;
      try {
        decoded = decodeURIComponent(rawSeg);
      } catch {}
      document.title = `${prefix}${decoded} | ecdlp.live`;
    } else if (pathname.startsWith("/day/")) {
      const seg = pathname.slice("/day/".length);
      if (isValidDayParam(seg)) {
        const launchMs = Date.parse(`${DRAND_QUICKNET.announcementDate}T00:00:00Z`);
        const targetMs = Date.parse(`${seg}T00:00:00Z`);
        const diffDays = Math.round((targetMs - launchMs) / 86_400_000);
        const dayHeading =
          Number.isFinite(diffDays) && diffDays >= 0
            ? `Challenge #${diffDays + 1} (${seg} UTC)`
            : `${seg} UTC Daily Challenge`;
        document.title = `${prefix}${dayHeading} | ecdlp.live`;
      } else {
        document.title = `${prefix}ecdlp.live | Daily Elliptic Curve Key Recovery Challenges`;
      }
    } else if (pathname.startsWith("/curve/")) {
      const seg = pathname.slice("/curve/".length);
      if (isCurveId(seg) && isCurveActiveOnDate(seg, todayUtcDate(), isStaging)) {
        const label = ALL_CURVES.find((c) => c.id === seg)?.displayName ?? seg;
        const dateParam = new URLSearchParams(location.search).get("date")?.trim();
        const dateSuffix = dateParam && /^\d{4}-\d{2}-\d{2}$/.test(dateParam) ? ` (${dateParam} UTC)` : "";
        document.title = `${prefix}${label}${dateSuffix} | ecdlp.live`;
      } else {
        document.title = `${prefix}ecdlp.live | Daily Elliptic Curve Key Recovery Challenges`;
      }
    } else {
      document.title = `${prefix}ecdlp.live | Daily Elliptic Curve Key Recovery Challenges`;
    }
  }, [pathname, location.search, location.hash, isStaging]);

  // Honor #hash anchors cleanly even when the target route is React.lazy()-loaded
  useEffect(() => {
    const rawHash = location.hash?.replace(/^#/, "").trim();
    if (!rawHash) return;
    let id = rawHash;
    try {
      id = decodeURIComponent(rawHash);
    } catch {}

    let cancelled = false;
    let attempts = 0;
    let timerId: number | null = null;

    const tryScroll = () => {
      if (cancelled) return;
      const el = document.getElementById(id);
      if (el) {
        el.scrollIntoView({ behavior: "auto", block: "start" });
        return;
      }
      attempts += 1;
      if (attempts < 40) {
        timerId = window.setTimeout(tryScroll, 50);
      }
    };

    // Wait one frame for Suspense/layout settle, then retry briefly if lazy chunk is loading
    const rafId = window.requestAnimationFrame(tryScroll);
    return () => {
      cancelled = true;
      window.cancelAnimationFrame(rafId);
      if (timerId !== null) window.clearTimeout(timerId);
    };
  }, [pathname, location.hash]);

  function openCurveFromBanner(curveId: CurveId, targetDate?: string) {
    const today = todayUtcDate();
    const qs =
      targetDate && targetDate !== today ? `?date=${encodeURIComponent(targetDate)}` : "";
    navigate(`/curve/${curveId}${qs}`);
  }

  function openSpecialFromBanner(slug: SpecialKeySlug) {
    navigate(`/vault/${slug}`);
  }

  return (
    <div className="min-h-screen flex flex-col text-ink">
      {isStaging && <StagingBanner />}
      <CanaryBreachedBanner
        breaches={breachedCanaries}
        specialBreaches={breachedSpecialKeys}
        isStaging={isStaging}
        onOpenCurve={openCurveFromBanner}
        onOpenSpecial={openSpecialFromBanner}
      />

      <TelemetryHeader />

      <RouteErrorBoundary resetKey={location.pathname + location.search}>
        <Suspense fallback={<RouteLoadingFallback />}>
          <Routes>
            <Route
              path="/"
              element={
                <HomePage
                  activeTrack="prime"
                  onBreachedCanaries={setBreachedCanaries}
                  onBreachedSpecialKeys={setBreachedSpecialKeys}
                />
              }
            />
            <Route
              path="/day/:utcDate"
              element={
                <DayChallengeRoute
                  onBreachedCanaries={setBreachedCanaries}
                  onBreachedSpecialKeys={setBreachedSpecialKeys}
                />
              }
            />
            <Route
              path="/curve/:curveId"
              element={
                <CurveDetailPage
                  onBreachedCanaries={setBreachedCanaries}
                  onBreachedSpecialKeys={setBreachedSpecialKeys}
                />
              }
            />
            <Route path="/proof/:proofId" element={<ProofDetailPage />} />
            <Route
              path="/solver/:handle"
              element={
                <SolverProfilePage
                  onBreachedCanaries={setBreachedCanaries}
                  onBreachedSpecialKeys={setBreachedSpecialKeys}
                />
              }
            />
            <Route
              path="/u/:handle"
              element={
                <SolverProfilePage
                  onBreachedCanaries={setBreachedCanaries}
                  onBreachedSpecialKeys={setBreachedSpecialKeys}
                />
              }
            />
            <Route
              path="/vault"
              element={
                <FamousKeysPage
                  onBreachedCanaries={setBreachedCanaries}
                  onBreachedSpecialKeys={setBreachedSpecialKeys}
                />
              }
            />
            <Route
              path="/vault/:slug"
              element={
                <FamousKeyDetailPage
                  onBreachedCanaries={setBreachedCanaries}
                  onBreachedSpecialKeys={setBreachedSpecialKeys}
                />
              }
            />
            <Route path="/famous" element={<Navigate to="/vault" replace />} />
            <Route path="/famous/:slug" element={<VaultSlugRedirect />} />
            <Route path="/special" element={<Navigate to="/vault" replace />} />
            <Route path="/special/:slug" element={<VaultSlugRedirect />} />
            <Route path="/how-it-works" element={<HowItWorksPage />} />
            <Route path="/protocol" element={<HowItWorksPage initialTab="protocol" />} />
            <Route path="/spec" element={<HowItWorksPage initialTab="protocol" />} />
            <Route path="/how" element={<Navigate to="/how-it-works" replace />} />
            <Route path="/about" element={<Navigate to="/how-it-works" replace />} />
            <Route path="/algorithms" element={<AlgorithmsPage />} />
            <Route path="/algo" element={<Navigate to="/algorithms" replace />} />
            <Route path="/subexponential" element={<SubexponentialPage />} />
            <Route path="/subexp" element={<Navigate to="/subexponential" replace />} />
            <Route
              path="/pairings"
              element={
                <HomePage
                  activeTrack="pairing"
                  onBreachedCanaries={setBreachedCanaries}
                  onBreachedSpecialKeys={setBreachedSpecialKeys}
                />
              }
            />
            <Route path="/pairing-friendly" element={<Navigate to="/pairings" replace />} />
            <Route path="/bls12-381" element={<Navigate to="/pairings" replace />} />
            <Route
              path="/history"
              element={
                <DrandHistoryPage
                  onBreachedCanaries={setBreachedCanaries}
                  onBreachedSpecialKeys={setBreachedSpecialKeys}
                />
              }
            />
            <Route path="/drand" element={<Navigate to="/history" replace />} />
            <Route path="/drand-history" element={<Navigate to="/history" replace />} />
            <Route path="/log" element={<TransparencyLogPage mode="overview" />} />
            <Route path="/log/landmark/:index" element={<TransparencyLogPage mode="landmark" />} />
            <Route
              path="/log/bucket/time/:index"
              element={<TransparencyLogPage mode="landmark" />}
            />
            <Route
              path="/log/bucket/curve/:utcDate/:curveId"
              element={<TransparencyLogPage mode="curve-bucket" />}
            />
            <Route
              path="/log/bucket/vault/:slug"
              element={<TransparencyLogPage mode="vault-bucket" />}
            />
            <Route
              path="/hall-of-fame"
              element={
                <HallOfFamePage
                  onBreachedCanaries={setBreachedCanaries}
                  onBreachedSpecialKeys={setBreachedSpecialKeys}
                />
              }
            />
            <Route path="/hof" element={<Navigate to="/hall-of-fame" replace />} />
            <Route path="/records" element={<Navigate to="/hall-of-fame" replace />} />
            <Route path="/admin" element={<AdminPage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Suspense>
      </RouteErrorBoundary>

      <Footer />
    </div>
  );
}

export default App;
