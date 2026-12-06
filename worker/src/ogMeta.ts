import {
  DRAND_QUICKNET,
  getCurveMeta,
  H2C_DERIVATION_VERSION,
  isCurveId,
  RFC9380_SPECS,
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
        const computePart =
          sub.compute_ms !== null ? ` (${formatDurationCompact(sub.compute_ms)} local compute)` : "";
        const category = meta.belowProductionLine
          ? "Production canary"
          : meta.tier === "stepping"
            ? "Legacy stepping stone"
            : meta.id === "ecdlp-36"
              ? "Browser warm-up"
              : "Daily sprint";
        return {
          title: `${sub.handle} solved ${meta.displayName} (${sub.utc_date} UTC) — ecdlp.live`,
          description: `Verified ${category} proof #${sub.id} on ${meta.displayName}: ${elapsed} solve time on ${sub.utc_date} UTC${computePart}. Independently verifiable via drand round #${sub.round} and RFC 9380 (${H2C_DERIVATION_VERSION}).`,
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
    const h2c = RFC9380_SPECS[curveId];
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
    return {
      title: `${meta.displayName}${dateSuffix} — ecdlp.live`,
      description: `${meta.displayName} (${meta.bits}-bit, ${meta.expectedRhoOps} Pollard's rho work) daily elliptic-curve challenge. Derived via ${h2c.rfcSection} (${h2c.suiteId}, ${H2C_DERIVATION_VERSION}) with zero private keys.`,
      canonicalUrl: `https://ecdlp.live/curve/${curveId}${qs}`,
      heading: `${meta.displayName}${dateSuffix} Challenge`,
      imageAlt: `${meta.displayName} daily elliptic-curve discrete logarithm challenge on ecdlp.live.`,
    };
  }

  if (pathname === "/hall-of-fame" || pathname === "/hof" || pathname === "/records") {
    return {
      title: "Hall of Fame — ecdlp.live",
      description:
        "Fastest verified elliptic-curve breaks across all 10 curves, from 36-bit browser warm-ups to production canaries.",
      canonicalUrl: "https://ecdlp.live/hall-of-fame",
      heading: "Hall of Fame — Fastest Verified Breaks",
    };
  }

  if (pathname === "/how-it-works" || pathname === "/protocol") {
    return {
      title: "How ecdlp.live works — drand BLS12-381 & RFC 9380",
      description:
        "How ecdlp.live derives daily elliptic-curve public keys with no private keys using drand quicknet (BLS12-381) and full IETF RFC 9380 hash-to-curve.",
      canonicalUrl: "https://ecdlp.live/how-it-works",
      heading: "How the daily elliptic-curve challenge works",
    };
  }

  if (pathname === "/algorithms" || pathname === "/algo") {
    return {
      title: "ECDLP Algorithms & Interactive Pollard's Rho — ecdlp.live",
      description:
        "Compare Baby-Step Giant-Step, Pollard's rho, distinguished points, Crandall batching, and Shor's quantum algorithm with an interactive Pollard's rho cycle explorer.",
      canonicalUrl: "https://ecdlp.live/algorithms",
      heading: "ECDLP Algorithms & Pollard's Rho Explorer",
    };
  }

  if (pathname === "/history" || pathname === "/drand") {
    return {
      title: "drand Quicknet Beacon & Daily Key History — ecdlp.live",
      description:
        "Archive of daily 00:00 UTC League of Entropy drand quicknet BLS12-381 beacons and RFC 9380 derived elliptic-curve public keys across all 10 curves.",
      canonicalUrl: "https://ecdlp.live/history",
      heading: "drand Quicknet Beacon & Daily Key Archive",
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
