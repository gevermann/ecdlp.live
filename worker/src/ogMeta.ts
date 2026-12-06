import {
  DRAND_QUICKNET,
  getCurveMeta,
  isCurveId,
  todayUtcDate,
} from "./curves";
import { getProofBundleRecord } from "./db/reads";
import type { DbClient } from "./db/types";

export interface RouteMetaTags {
  title: string;
  description: string;
  canonicalUrl: string;
  ogType?: string;
  robots?: string;
  heading?: string;
  imageAlt?: string;
}

function formatDurationCompact(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return "0ms";
  if (ms < 1000) return `${Math.round(ms)}ms`;
  const totalSec = Math.floor(ms / 1000);
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (h > 0) return `${h}h ${m}m ${s}s`;
  if (m > 0) return `${m}m ${s}s`;
  return `${(ms / 1000).toFixed(2)}s`;
}

export async function resolveRouteMetaTags(
  url: URL,
  db?: DbClient
): Promise<RouteMetaTags | null> {
  const pathname = url.pathname.replace(/\/+$/, "").toLowerCase() || "/";

  // 1. Canonical verified proof certificate: /proof/:id
  const proofMatch = pathname.match(/^\/proof\/(\d+)$/);
  if (proofMatch && db) {
    const id = Number(proofMatch[1]);
    if (Number.isInteger(id) && id >= 1) {
      const record = await getProofBundleRecord(db, id);
      if (record) {
        const sub = record.submission;
        const meta = getCurveMeta(sub.curve_id as Parameters<typeof getCurveMeta>[0]);
        const elapsed = formatDurationCompact(sub.solve_ms);
        return {
          title: `${sub.handle} solved ${meta.displayName} (${sub.utc_date} UTC) — ecdlp.live`,
          description: `Verified proof #${sub.id}: ${sub.handle} broke ${meta.displayName} in ${elapsed} (${sub.utc_date} UTC, elapsed since challenge published). Inspect the signature or download the offline verification bundle.`,
          canonicalUrl: `https://ecdlp.live/proof/${sub.id}`,
          ogType: "article",
          heading: `${sub.handle} solved ${meta.displayName} (${sub.utc_date} UTC)`,
          imageAlt: `Verified ${meta.displayName} proof #${sub.id} by ${sub.handle} on ${sub.utc_date} UTC — ${elapsed} solve time.`,
        };
      }
    }
  }

  // 2. Per-curve challenge page: /curve/:curveId(?date=YYYY-MM-DD)
  const curveMatch = pathname.match(/^\/curve\/([a-z0-9-]+)$/);
  if (curveMatch && isCurveId(curveMatch[1])) {
    const curveId = curveMatch[1];
    const meta = getCurveMeta(curveId);
    const rawDate = url.searchParams.get("date")?.trim();
    const today = todayUtcDate();
    const validDate =
      rawDate &&
      /^\d{4}-\d{2}-\d{2}$/.test(rawDate) &&
      rawDate >= DRAND_QUICKNET.minContestDate &&
      rawDate <= today
        ? rawDate
        : null;
    const dateSuffix = validDate ? ` (${validDate} UTC)` : "";
    const qs = validDate ? `?date=${encodeURIComponent(validDate)}` : "";
    const description =
      curveId === "ecdlp-36"
        ? `Crack the 36-bit ECDLP-36 challenge (~${meta.expectedRhoOps}) right in your browser, or race with your own solver.`
        : `${meta.displayName} (${meta.bits}-bit, ~${meta.expectedRhoOps}) daily challenge — a fresh public key nobody knows the private key to. Solve locally or inspect verified proofs.`;
    return {
      title: `${meta.displayName}${dateSuffix} — ecdlp.live`,
      description,
      canonicalUrl: `https://ecdlp.live/curve/${curveId}${qs}`,
      heading: `${meta.displayName}${dateSuffix} Challenge`,
      imageAlt: `${meta.displayName} daily elliptic-curve discrete logarithm challenge on ecdlp.live.`,
    };
  }

  if (pathname === "/hall-of-fame" || pathname === "/hof" || pathname === "/records") {
    return {
      title: "Hall of Fame — ecdlp.live",
      description:
        "Fastest verified elliptic-curve breaks across all 10 curves, ranked by elapsed time since challenge published.",
      canonicalUrl: "https://ecdlp.live/hall-of-fame",
      heading: "Hall of Fame — Fastest Verified Breaks",
    };
  }

  if (pathname === "/how-it-works" || pathname === "/protocol") {
    return {
      title: "How ecdlp.live works",
      description:
        "How daily elliptic-curve challenges are generated without anyone knowing the private key, why we track real-world breaking times, and the REST API.",
      canonicalUrl: "https://ecdlp.live/how-it-works",
      heading: "How the daily elliptic-curve challenge works",
    };
  }

  if (pathname === "/algorithms" || pathname === "/algo") {
    return {
      title: "ECDLP Algorithms & Visual Deep Dive — ecdlp.live",
      description:
        "Interactive walkthrough of elliptic-curve math and Pollard's rho, plus a comparison of classical and quantum ECDLP algorithms.",
      canonicalUrl: "https://ecdlp.live/algorithms",
      heading: "ECDLP Algorithms & Pollard's Rho Explorer",
    };
  }

  if (pathname === "/history" || pathname === "/drand") {
    return {
      title: "Daily Challenge History — ecdlp.live",
      description:
        "Archive of past daily challenges, public keys across all 10 curves, and verifiable drand randomness beacons.",
      canonicalUrl: "https://ecdlp.live/history",
      heading: "Daily Challenge & drand Beacon History",
    };
  }

  if (pathname === "/admin") {
    return {
      title: "Admin — ecdlp.live",
      description: "Administrative moderation console for ecdlp.live.",
      canonicalUrl: "https://ecdlp.live/admin",
      robots: "noindex, nofollow",
      heading: "Admin Console",
    };
  }

  return null;
}

/**
 * Rewrites static SPA index.html meta tags and zero-JS semantic shell at the Cloudflare edge
 * so search crawlers, AI answer engines, and social unfurlers (X, Bluesky, Slack, Discord, iMessage)
 * see exact curve, date, and verified proof metadata without executing JS.
 */
export function rewriteHtmlWithMeta(response: Response, meta: RouteMetaTags): Response {
  if (typeof HTMLRewriter === "undefined") {
    return response;
  }

  const rewriter = new HTMLRewriter()
    .on("title", {
      element(el) {
        el.setInnerContent(meta.title);
      },
    })
    .on('link[rel="canonical"]', {
      element(el) {
        el.setAttribute("href", meta.canonicalUrl);
      },
    })
    .on('meta[name="description"]', {
      element(el) {
        el.setAttribute("content", meta.description);
      },
    })
    .on('meta[name="robots"]', {
      element(el) {
        if (meta.robots) el.setAttribute("content", meta.robots);
      },
    })
    .on('meta[property="og:title"]', {
      element(el) {
        el.setAttribute("content", meta.title);
      },
    })
    .on('meta[property="og:description"]', {
      element(el) {
        el.setAttribute("content", meta.description);
      },
    })
    .on('meta[property="og:url"]', {
      element(el) {
        el.setAttribute("content", meta.canonicalUrl);
      },
    })
    .on('meta[property="og:type"]', {
      element(el) {
        if (meta.ogType) el.setAttribute("content", meta.ogType);
      },
    })
    .on('meta[property="og:image:alt"]', {
      element(el) {
        if (meta.imageAlt) el.setAttribute("content", meta.imageAlt);
      },
    })
    .on('meta[name="twitter:title"]', {
      element(el) {
        el.setAttribute("content", meta.title);
      },
    })
    .on('meta[name="twitter:description"]', {
      element(el) {
        el.setAttribute("content", meta.description);
      },
    })
    .on('meta[name="twitter:image:alt"]', {
      element(el) {
        if (meta.imageAlt) el.setAttribute("content", meta.imageAlt);
      },
    })
    .on("[data-seo-heading]", {
      element(el) {
        if (meta.heading) el.setInnerContent(meta.heading);
      },
    })
    .on("[data-seo-summary]", {
      element(el) {
        el.setInnerContent(meta.description);
      },
    });

  return rewriter.transform(response);
}
