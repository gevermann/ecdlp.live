import { Suspense, useEffect, useState } from "react";
import { Navigate, Route, Routes, useLocation, useNavigate } from "react-router";
import { TelemetryHeader } from "@/components/TelemetryHeader";
import { CanaryBreachedBanner } from "@/components/CanaryBreachedBanner";
import { Footer } from "@/components/Footer";
import { HomePage } from "@/components/HomePage";
import { RouteErrorBoundary } from "@/components/RouteErrorBoundary";
import type { BreachedCanaryAlert } from "@/lib/api";
import { lazyWithRetry } from "@/lib/lazyWithRetry";
import { ALL_CURVES, isCurveId, todayUtcDate, type CurveId } from "@worker/curves";

const HowItWorksPage = lazyWithRetry(() =>
  import("@/components/HowItWorksPage").then((m) => ({ default: m.HowItWorksPage }))
);
const AlgorithmsPage = lazyWithRetry(() =>
  import("@/components/AlgorithmsPage").then((m) => ({ default: m.AlgorithmsPage }))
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
const AdminPage = lazyWithRetry(() =>
  import("@/components/AdminPage").then((m) => ({ default: m.AdminPage }))
);

type PageWidth = "default" | "wide" | "xl";

const PAGE_WIDTH_CLASS: Record<PageWidth, string> = {
  default: "max-w-[920px]",
  wide: "max-w-[1060px]",
  xl: "max-w-[1280px]",
};

function RouteLoadingFallback({ width = "default" }: { width?: PageWidth }) {
  return (
    <main
      className={`mx-auto w-full ${PAGE_WIDTH_CLASS[width]} flex-1 px-5 pt-10 sm:px-8 space-y-4`}
    >
      <div className="h-7 w-48 bg-[#EBE3D5]/70 animate-pulse rounded-[2px]" />
      <div className="h-24 w-full bg-[#EBE3D5]/50 animate-pulse rounded-[2px]" />
      <div className="h-32 w-full bg-[#EBE3D5]/40 animate-pulse rounded-[2px]" />
    </main>
  );
}

export function App() {
  const location = useLocation();
  const navigate = useNavigate();
  const [breachedCanaries, setBreachedCanaries] = useState<BreachedCanaryAlert[]>([]);

  const pathname = location.pathname.replace(/\/+$/, "").toLowerCase() || "/";
  const pageWidth: PageWidth =
    pathname === "/hall-of-fame" || pathname === "/hof" || pathname === "/records"
      ? "xl"
      : pathname === "/algorithms" || pathname === "/architecture" || pathname === "/admin"
        ? "wide"
        : "default";

  // Sync document title & scroll position cleanly on route transitions
  useEffect(() => {
    if (pathname === "/protocol") {
      document.title = "Protocol & REST API — ecdlp.live";
      window.setTimeout(() => {
        document.getElementById("protocol")?.scrollIntoView({ behavior: "smooth" });
      }, 120);
      return;
    }

    window.scrollTo({ top: 0 });

    if (pathname === "/how-it-works" || pathname === "/how" || pathname === "/about") {
      document.title = "How the challenge works — ecdlp.live";
    } else if (pathname === "/algorithms" || pathname === "/architecture") {
      document.title = "ECDLP Algorithms & Visual Deep Dive — ecdlp.live";
    } else if (pathname === "/history" || pathname === "/drand") {
      document.title = "drand History & Daily Challenges — ecdlp.live";
    } else if (pathname === "/hall-of-fame" || pathname === "/hof" || pathname === "/records") {
      document.title = "Hall of Fame — ecdlp.live";
    } else if (pathname === "/admin") {
      document.title = "Admin — ecdlp.live";
    } else if (pathname.startsWith("/proof/")) {
      const seg = pathname.slice("/proof/".length);
      document.title = `Verified Proof #${seg} — ecdlp.live`;
    } else if (pathname.startsWith("/curve/")) {
      const seg = pathname.slice("/curve/".length);
      const label = isCurveId(seg)
        ? (ALL_CURVES.find((c) => c.id === seg)?.displayName ?? seg)
        : seg;
      document.title = `${label} — ecdlp.live`;
    } else {
      document.title = "ecdlp.live — Elliptic Curve Speedrun Leaderboard";
    }
  }, [pathname]);

  function openCurveFromBanner(curveId: CurveId, targetDate?: string) {
    const today = todayUtcDate();
    const qs =
      targetDate && targetDate !== today ? `?date=${encodeURIComponent(targetDate)}` : "";
    navigate(`/curve/${curveId}${qs}`);
  }

  return (
    <div className="min-h-screen flex flex-col text-[#1B1414]">
      <CanaryBreachedBanner
        breaches={breachedCanaries}
        onOpenCurve={openCurveFromBanner}
      />

      <TelemetryHeader width={pageWidth} />

      <RouteErrorBoundary resetKey={location.pathname + location.search}>
        <Suspense fallback={<RouteLoadingFallback width={pageWidth} />}>
          <Routes>
            <Route path="/" element={<HomePage onBreachedCanaries={setBreachedCanaries} />} />
            <Route
              path="/curve/:curveId"
              element={<CurveDetailPage onBreachedCanaries={setBreachedCanaries} />}
            />
            <Route path="/proof/:proofId" element={<ProofDetailPage />} />
            <Route path="/how-it-works" element={<HowItWorksPage />} />
            <Route path="/protocol" element={<HowItWorksPage scrollProtocol />} />
            <Route path="/how" element={<Navigate to="/how-it-works" replace />} />
            <Route path="/about" element={<Navigate to="/how-it-works" replace />} />
            <Route path="/algorithms" element={<AlgorithmsPage />} />
            <Route path="/architecture" element={<Navigate to="/algorithms" replace />} />
            <Route
              path="/history"
              element={<DrandHistoryPage onBreachedCanaries={setBreachedCanaries} />}
            />
            <Route path="/drand" element={<Navigate to="/history" replace />} />
            <Route path="/drand-history" element={<Navigate to="/history" replace />} />
            <Route
              path="/hall-of-fame"
              element={<HallOfFamePage onBreachedCanaries={setBreachedCanaries} />}
            />
            <Route path="/hof" element={<Navigate to="/hall-of-fame" replace />} />
            <Route path="/records" element={<Navigate to="/hall-of-fame" replace />} />
            <Route path="/admin" element={<AdminPage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Suspense>
      </RouteErrorBoundary>

      <Footer width={pageWidth} />
    </div>
  );
}

export default App;
