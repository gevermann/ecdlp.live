import packageJson from "../../package.json";
import {
  ALL_CURVES,
  dailyAnchorForDate,
  DRAND_QUICKNET,
  formatWorkAscii,
  getActiveAuxiliaryCurves,
  getActiveCurves,
  getActivePairingLadderCurves,
  getActivePrimeLadderCurves,
  getCurveMeta,
  getCurveMinDate,
  isCurveActiveOnDate,
  isCurveId,
  todayUtcDate,
  validateHandle,
} from "./curves";
import { getSpecialKeySpec, isSpecialKeySlug, SPECIAL_KEYS } from "./specialKeys";
import { formatCompactDurationMs, formatExactDurationMs } from "./durationFormat";
import { getProofBundleRecord, getSolverMetaSummary } from "./db/reads";
import type { DbClient } from "./db/types";
import type { SolarThemeResolution } from "./solar";

export const OG_PRIME_IMAGE_PATH = "/og-image.png?v=5.0.0";
export const OG_PAIRING_IMAGE_PATH = "/og-pairings.png?v=5.0.0";
export const OG_SUBEXPONENTIAL_IMAGE_PATH = "/og-subexponential.png?v=5.0.0";
export const PROOF_OG_IMAGE_VERSION = packageJson.version;
export const SOLVER_OG_IMAGE_VERSION = packageJson.version;

export function proofOgImagePath(proofId: number): string {
  return `/api/proof/${proofId}/og.png?v=${PROOF_OG_IMAGE_VERSION}`;
}

export function solverOgImagePath(handle: string, totalSolves?: number): string {
  const ver =
    totalSolves !== undefined
      ? `${SOLVER_OG_IMAGE_VERSION}-${totalSolves}`
      : SOLVER_OG_IMAGE_VERSION;
  return `/api/solver/${encodeURIComponent(handle)}/og.png?v=${ver}`;
}

export interface RouteMetaTags {
  title: string;
  description: string;
  canonicalUrl: string;
  ogType?: string;
  robots?: string;
  heading?: string;
  imageUrl?: string;
  imageAlt?: string;
  twitterSite?: string;
  envMeta?: "staging" | "production";
}

export interface ResolveMetaOptions {
  publicOrigin?: string;
  isStaging?: boolean;
  twitterHandle?: string | null;
  todayDate?: string;
}

function applyEnvironmentMeta(meta: RouteMetaTags, opts?: ResolveMetaOptions): RouteMetaTags {
  const rawHandle = (opts?.twitterHandle ?? "").trim().replace(/^@+/, "");
  const twitterSite = rawHandle ? `@${rawHandle}` : undefined;
  const withTwitter = twitterSite ? { ...meta, twitterSite } : meta;
  if (!opts?.isStaging) return withTwitter;
  return {
    ...withTwitter,
    title: withTwitter.title.startsWith("[STAGING]")
      ? withTwitter.title
      : `[STAGING] ${withTwitter.title}`,
    robots: "noindex, nofollow",
    envMeta: "staging",
  };
}

export async function resolveRouteMetaTags(
  url: URL,
  db?: DbClient,
  opts?: ResolveMetaOptions
): Promise<RouteMetaTags | null> {
  const pathname = url.pathname.replace(/\/+$/, "").toLowerCase() || "/";
  const origin = (opts?.publicOrigin || "https://ecdlp.live").replace(/\/+$/, "");
  const today = opts?.todayDate ?? todayUtcDate();
  const includeScheduled = Boolean(opts?.isStaging);
  const activeCurves = getActiveCurves(today, includeScheduled);

  // 1. Canonical verified proof certificate: /proof/:id
  const proofMatch = pathname.match(/^\/proof\/(\d+)$/);
  if (proofMatch && db) {
    const id = Number(proofMatch[1]);
    if (Number.isInteger(id) && id >= 1) {
      const record = await getProofBundleRecord(db, id);
      if (
        record &&
        isCurveId(record.submission.curve_id) &&
        isCurveActiveOnDate(record.submission.curve_id, today, includeScheduled)
      ) {
        const sub = record.submission;
        const meta = getCurveMeta(sub.curve_id as Parameters<typeof getCurveMeta>[0]);
        const verb = meta.belowProductionLine ? "breached" : "solved";
        const elapsed = formatCompactDurationMs(sub.solve_ms);
        const computeNote =
          sub.compute_ms !== null
            ? ` (self-reported compute: ${formatExactDurationMs(sub.compute_ms)})`
            : "";
        const imagePath = proofOgImagePath(sub.id);
        return applyEnvironmentMeta(
          {
            title: `${sub.handle} ${verb} ${meta.displayName} (${sub.utc_date} UTC) | ecdlp.live`,
            description: `Verified proof #${sub.id}: ${sub.handle} ${verb} ${meta.displayName} in ${elapsed} elapsed since 00:00 UTC${computeNote}. Inspect the signature or download the offline verification bundle.`,
            canonicalUrl: `${origin}/proof/${sub.id}`,
            ogType: "article",
            heading: `${sub.handle} ${verb} ${meta.displayName} (${sub.utc_date} UTC)`,
            imageUrl: `${origin}${imagePath}`,
            imageAlt: `Verified ${meta.displayName} proof #${sub.id}: ${sub.handle} ${verb} ${meta.displayName} in ${elapsed} on ${sub.utc_date} UTC.`,
          },
          opts
        );
      }
    }
  }

  // 2. Per-solver minimal history page: /solver/:handle
  const rawPathname = url.pathname.replace(/\/+$/, "") || "/";
  const solverMatch = rawPathname.match(/^\/(?:solver|u)\/([^/]+)$/i);
  if (solverMatch) {
    let rawHandle = solverMatch[1];
    try {
      rawHandle = decodeURIComponent(rawHandle);
    } catch {
      // Keep raw segment if malformed percent-encoding
    }
    if (validateHandle(rawHandle)) {
      const summary = db ? await getSolverMetaSummary(db, rawHandle) : null;
      const displayHandle = summary?.handle ?? rawHandle;
      const winsClause =
        summary && summary.dailyWins > 0
          ? ` (${summary.dailyWins} daily ${summary.dailyWins === 1 ? "win" : "wins"})`
          : "";
      const description = summary
        ? `${displayHandle}: ${summary.totalSolves} verified elliptic curve ${summary.totalSolves === 1 ? "break" : "breaks"} across ${summary.curvesBrokenCount} ${summary.curvesBrokenCount === 1 ? "curve" : "curves"}${winsClause} since ${summary.firstSeenUtcDate} UTC. Inspect personal bests, signed proofs, and offline audit bundles.`
        : `Verified elliptic curve break history for ${displayHandle} on ecdlp.live.`;
      const imagePath = summary
        ? solverOgImagePath(displayHandle, summary.totalSolves)
        : OG_PRIME_IMAGE_PATH;
      const imageAlt = summary
        ? `${displayHandle} solver history on ecdlp.live: ${summary.totalSolves} verified ${summary.totalSolves === 1 ? "break" : "breaks"} across ${summary.curvesBrokenCount} ${summary.curvesBrokenCount === 1 ? "curve" : "curves"}${winsClause}.`
        : `Verified elliptic curve break history for ${displayHandle} on ecdlp.live.`;
      return applyEnvironmentMeta(
        {
          title: `${displayHandle} | ecdlp.live`,
          description,
          canonicalUrl: `${origin}/solver/${encodeURIComponent(displayHandle)}`,
          ogType: "profile",
          heading: `${displayHandle}: Verified Breaks`,
          imageUrl: `${origin}${imagePath}`,
          imageAlt,
        },
        opts
      );
    }
  }

  // 3. Per-curve challenge page: /curve/:curveId(?date=YYYY-MM-DD)
  const curveMatch = pathname.match(/^\/curve\/([a-z0-9-]+)$/);
  if (
    curveMatch &&
    isCurveId(curveMatch[1]) &&
    isCurveActiveOnDate(curveMatch[1], today, includeScheduled)
  ) {
    const curveId = curveMatch[1];
    const meta = getCurveMeta(curveId);
    const minCurveDate = getCurveMinDate(meta, includeScheduled);
    const rawDate = url.searchParams.get("date")?.trim();
    const validDate =
      rawDate &&
      /^\d{4}-\d{2}-\d{2}$/.test(rawDate) &&
      rawDate >= minCurveDate &&
      rawDate <= today
        ? rawDate
        : null;
    const dateSuffix = validDate ? ` (${validDate} UTC)` : "";
    const qs = validDate ? `?date=${encodeURIComponent(validDate)}` : "";
    const work = formatWorkAscii(meta);
    const description = meta.browserSolvable
      ? `Crack the ${meta.bits}-bit ${meta.displayName} challenge (${work}) right in your browser, or race with your own solver.`
      : meta.track === "pairing"
        ? `${meta.displayName} (${meta.bits}-bit pairing curve, ${work}) daily challenge: a fresh public key derived deterministically from drand. Solve locally or inspect verified proofs.`
        : `${meta.displayName} (${meta.bits}-bit, ${work}) daily challenge: a fresh public key derived deterministically from drand. Solve locally or inspect verified proofs.`;
    const imagePath =
      meta.track === "pairing" ? OG_PAIRING_IMAGE_PATH : OG_PRIME_IMAGE_PATH;
    return applyEnvironmentMeta(
      {
        title: `${meta.displayName}${dateSuffix} | ecdlp.live`,
        description,
        canonicalUrl: `${origin}/curve/${curveId}${qs}`,
        heading: `${meta.displayName}${dateSuffix} Challenge`,
        imageUrl: `${origin}${imagePath}`,
        imageAlt: `${meta.displayName} (${work}) daily elliptic curve discrete logarithm challenge on ecdlp.live.`,
      },
      opts
    );
  }

  // 3b. Per-day challenge permalink: /day/YYYY-MM-DD (used by daily drop & reminder tweets for fresh OG cards)
  const dayMatch = pathname.match(/^\/day\/(\d{4}-\d{2}-\d{2})$/);
  if (dayMatch) {
    const dateParam = dayMatch[1];
    let anchor: ReturnType<typeof dailyAnchorForDate> | null = null;
    try {
      const candidate = dailyAnchorForDate(dateParam);
      if (candidate.utcDate === dateParam && dateParam >= DRAND_QUICKNET.minContestDate) {
        anchor = candidate;
      }
    } catch {
      anchor = null;
    }

    const todayMs = Date.parse(`${today}T00:00:00Z`);
    const targetMs = Date.parse(`${dateParam}T00:00:00Z`);
    const maxFutureDays = 2;
    const isWithinAllowedHorizon =
      Number.isFinite(todayMs) &&
      Number.isFinite(targetMs) &&
      targetMs <= todayMs + maxFutureDays * 86_400_000;

    if (anchor && isWithinAllowedHorizon) {
      const launchMs = Date.parse(`${DRAND_QUICKNET.announcementDate}T00:00:00Z`);
      const diffDays = Math.round((targetMs - launchMs) / 86_400_000);
      const challengeNum = Number.isFinite(diffDays) && diffDays >= 0 ? diffDays + 1 : null;
      const dayCurves = getActiveCurves(dateParam, includeScheduled);
      const dayPrimeLadder = getActivePrimeLadderCurves(dateParam, includeScheduled);
      const dayPairingLadder = getActivePairingLadderCurves(dateParam, includeScheduled);
      const debutCurves = ALL_CURVES.filter((c) => c.startDate === dateParam);
      const isUpcoming = dateParam > today;
      const trackParam = url.searchParams.get("track")?.trim().toLowerCase();
      const isPairingTrack = trackParam === "pairing";
      const baseImage = isPairingTrack ? OG_PAIRING_IMAGE_PATH : OG_PRIME_IMAGE_PATH;
      const dayImagePath = baseImage.includes("?")
        ? `${baseImage}-${encodeURIComponent(dateParam)}`
        : `${baseImage}?day=${encodeURIComponent(dateParam)}`;

      const heading =
        challengeNum !== null
          ? `Challenge #${challengeNum} (${dateParam} UTC)`
          : `${dateParam} UTC Daily Challenge`;

      let description: string;
      if (isUpcoming) {
        const debutClause =
          debutCurves.length > 0
            ? ` (including ${debutCurves.length} new ${debutCurves.length === 1 ? "curve" : "curves"}: ${debutCurves.map((c) => c.displayName).join(", ")})`
            : "";
        description = `${heading} drops at 00:00 UTC from drand quicknet #${anchor.round} with ${dayCurves.length} fresh elliptic curve public keys across ${dayPrimeLadder.length} main prime and ${dayPairingLadder.length} main pairing curves${debutClause}.`;
      } else {
        let daySolvedCurves = 0;
        let dayProofs = 0;
        let allTimeBrokenCurves = 0;
        if (db) {
          try {
            const [dayStats, everStats] = await Promise.all([
              db
                .prepare(
                  "SELECT COUNT(DISTINCT curve_id) AS curves_solved, COALESCE(SUM(solve_count), 0) AS total_solves FROM daily_winners WHERE round = ?"
                )
                .bind(anchor.round)
                .first<{ curves_solved: number; total_solves: number }>(),
              db
                .prepare("SELECT COUNT(*) AS broken_ever FROM curve_records WHERE total_solves > 0")
                .first<{ broken_ever: number }>(),
            ]);
            daySolvedCurves = Number(dayStats?.curves_solved ?? 0);
            dayProofs = Number(dayStats?.total_solves ?? 0);
            allTimeBrokenCurves = Number(everStats?.broken_ever ?? 0);
          } catch {
            // Gracefully degrade to static curve counts if D1 stats lookup fails
          }
        }
        const statsClause =
          dayProofs > 0
            ? `${daySolvedCurves} ${daySolvedCurves === 1 ? "curve" : "curves"} solved on this day (${dayProofs} verified ${dayProofs === 1 ? "proof" : "proofs"}; ${allTimeBrokenCurves} broken all-time).`
            : allTimeBrokenCurves > 0
              ? `${allTimeBrokenCurves} curves broken all-time; inspect today's keys or submit a verified proof.`
              : `Inspect today's derived public keys or submit a verified proof.`;
        description = `${heading} (drand #${anchor.round}): ${dayCurves.length} fresh prime and pairing-friendly elliptic curve public keys derived via RFC 9380. ${statsClause}`;
      }

      const qs = isPairingTrack ? "?track=pairing" : "";
      return applyEnvironmentMeta(
        {
          title: `${heading} | ecdlp.live`,
          description,
          canonicalUrl: `${origin}/day/${dateParam}${qs}`,
          heading,
          imageUrl: `${origin}${dayImagePath}`,
          imageAlt: `${heading} on ecdlp.live across ${dayCurves.length} elliptic curve challenges (drand quicknet #${anchor.round}).`,
        },
        opts
      );
    }
  }

  if (pathname === "/vault" || pathname === "/famous" || pathname === "/special") {
    return applyEnvironmentMeta(
      {
        title: "The Vault: Famous Public Keys | ecdlp.live",
        description: `Tracking ${SPECIAL_KEYS.length} notable real-world elliptic curve public keys across BN254, BLS12-381, Ed25519, secp256k1, P-256, and P-384. Valid signatures enter offline validation before publishing or flipping the global canary.`,
        canonicalUrl: `${origin}/vault`,
        heading: "The Vault: Famous Public Keys",
        imageUrl: `${origin}${OG_PRIME_IMAGE_PATH}`,
        imageAlt: `The Vault on ecdlp.live tracking ${SPECIAL_KEYS.length} famous real-world elliptic curve public keys below the Production Use Line.`,
      },
      opts
    );
  }

  const vaultMatch = pathname.match(/^\/(?:vault|famous|special)\/([a-z0-9-]+)$/);
  if (vaultMatch && isSpecialKeySlug(vaultMatch[1])) {
    const spec = getSpecialKeySpec(vaultMatch[1]);
    const meta = getCurveMeta(spec.curveId);
    const imagePath =
      meta.track === "pairing" ? OG_PAIRING_IMAGE_PATH : OG_PRIME_IMAGE_PATH;
    return applyEnvironmentMeta(
      {
        title: `${spec.name} (${meta.displayName}) | The Vault | ecdlp.live`,
        description: `${spec.shortContext}. ${spec.breachInterpretation}`,
        canonicalUrl: `${origin}/vault/${spec.slug}`,
        heading: `${spec.name} (${meta.displayName})`,
        imageUrl: `${origin}${imagePath}`,
        imageAlt: `${spec.name} (${meta.displayName}) tracked in The Vault on ecdlp.live.`,
      },
      opts
    );
  }

  if (pathname === "/hall-of-fame" || pathname === "/hof" || pathname === "/records") {
    return applyEnvironmentMeta(
      {
        title: "Hall of Fame | ecdlp.live",
        description: `Fastest verified elliptic curve breaks across all ${activeCurves.length} curves, ranked by elapsed time since challenge published.`,
        canonicalUrl: `${origin}/hall-of-fame`,
        heading: "Hall of Fame: Fastest Verified Breaks",
        imageUrl: `${origin}${OG_PRIME_IMAGE_PATH}`,
        imageAlt: `ecdlp.live Hall of Fame showing the fastest verified breaks across all ${activeCurves.length} curves and observed vs. generic scaling.`,
      },
      opts
    );
  }

  if (pathname === "/protocol" || pathname === "/spec") {
    return applyEnvironmentMeta(
      {
        title: "ecdlp.live-v1 Protocol Specification | ecdlp.live",
        description:
          "Formal cryptographic protocol specification (ecdlp.live-v1): drand quicknet BLS12-381 schedule, RFC 9380 NUMS derivation, wire formats, strict anti-malleability rules, offline proof bundles, and Clause 10 ordered transparency log (beta).",
        canonicalUrl: `${origin}/protocol`,
        heading: "ecdlp.live-v1 Protocol Specification",
        imageUrl: `${origin}${OG_PRIME_IMAGE_PATH}`,
        imageAlt: "Formal ecdlp.live-v1 cryptographic protocol specification, RFC 9380 suites, verification rules, and beta transparency log.",
      },
      opts
    );
  }

  if (pathname === "/log" || pathname.startsWith("/log/")) {
    const landmarkMatch = pathname.match(/^\/log\/(?:landmark|bucket\/time)\/(\d+)$/);
    if (landmarkMatch) {
      const lmIdx = landmarkMatch[1];
      return applyEnvironmentMeta(
        {
          title: `Time Bucket #${lmIdx} · Transparency Log (Beta) | ecdlp.live`,
          description: `Sealed transparency log time bucket #${lmIdx} (beta): ML-DSA-65-MTL-SHAKE-192 Signed Ladder, SEAL snapshot heads, and included solutions on ecdlp.live.`,
          canonicalUrl: `${origin}/log/landmark/${lmIdx}`,
          heading: `Transparency Log Time Bucket #${lmIdx} (Beta)`,
          imageUrl: `${origin}${OG_PRIME_IMAGE_PATH}`,
          imageAlt: `ecdlp.live beta ordered transparency log checkpoint #${lmIdx} signed with ML-DSA-65-MTL-SHAKE-192.`,
        },
        opts
      );
    }
    const curveBucketMatch = pathname.match(/^\/log\/bucket\/curve\/(\d{4}-\d{2}-\d{2})\/([a-z0-9-]+)$/);
    if (curveBucketMatch) {
      const [, utcDate, curveId] = curveBucketMatch;
      return applyEnvironmentMeta(
        {
          title: `${curveId} (${utcDate}) · Transparency Log (Beta) | ecdlp.live`,
          description: `Bucketized SEAL public snapshot proof for ${curveId} on ${utcDate} UTC in the ecdlp.live beta ordered transparency log.`,
          canonicalUrl: `${origin}/log/bucket/curve/${utcDate}/${curveId}`,
          heading: `${curveId} Bucket (${utcDate} UTC) · Transparency Log (Beta)`,
          imageUrl: `${origin}${OG_PRIME_IMAGE_PATH}`,
          imageAlt: `ecdlp.live beta transparency log SEAL bucket for ${curveId} on ${utcDate} UTC.`,
        },
        opts
      );
    }
    const vaultBucketMatch = pathname.match(/^\/log\/bucket\/vault\/([a-z0-9-]+)$/);
    if (vaultBucketMatch) {
      const [, slug] = vaultBucketMatch;
      return applyEnvironmentMeta(
        {
          title: `${slug} · Vault Transparency Log (Beta) | ecdlp.live`,
          description: `Bucketized SEAL public snapshot proof for Vault target ${slug} in the ecdlp.live beta ordered transparency log.`,
          canonicalUrl: `${origin}/log/bucket/vault/${slug}`,
          heading: `${slug} Vault Bucket · Transparency Log (Beta)`,
          imageUrl: `${origin}${OG_PRIME_IMAGE_PATH}`,
          imageAlt: `ecdlp.live beta transparency log SEAL bucket for Vault target ${slug}.`,
        },
        opts
      );
    }
    return applyEnvironmentMeta(
      {
        title: "Ordered Transparency Log (Beta) | ecdlp.live",
        description:
          "Beta ordered transparency log for ecdlp.live: segmented Bucketized SEAL public snapshots, ML-DSA-65-MTL-SHAKE-192 signed time-bucket checkpoints, and per-curve verification.",
        canonicalUrl: `${origin}/log`,
        heading: "Ordered Transparency Log (Beta)",
        imageUrl: `${origin}${OG_PRIME_IMAGE_PATH}`,
        imageAlt: "ecdlp.live beta ordered transparency log with Bucketized SEAL snapshots and ML-DSA-65 Signed Ladders.",
      },
      opts
    );
  }

  if (pathname === "/how-it-works" || pathname === "/how" || pathname === "/about") {
    const tab = url.searchParams.get("tab")?.trim().toLowerCase();
    if (tab === "protocol" || tab === "spec") {
      return applyEnvironmentMeta(
        {
          title: "ecdlp.live-v1 Protocol Specification | ecdlp.live",
          description:
            "Formal cryptographic protocol specification (ecdlp.live-v1): drand quicknet BLS12-381 schedule, RFC 9380 NUMS derivation, wire formats, strict anti-malleability rules, offline proof bundles, disclosure properties, and Clause 10 ordered transparency log (beta).",
          canonicalUrl: `${origin}/protocol`,
          heading: "ecdlp.live-v1 Protocol Specification",
          imageUrl: `${origin}${OG_PRIME_IMAGE_PATH}`,
          imageAlt: "Formal ecdlp.live-v1 cryptographic protocol specification, zero-network offline bundle verifier, and beta transparency log.",
        },
        opts
      );
    }
    if (tab === "api") {
      return applyEnvironmentMeta(
        {
          title: "REST API Reference | ecdlp.live",
          description:
            "Public REST API endpoints, stateless signature verifier, proof submission rules, rate limits, and offline verification bundles for ecdlp.live.",
          canonicalUrl: `${origin}/how-it-works?tab=api`,
          heading: "Public REST API Reference",
          imageUrl: `${origin}${OG_PRIME_IMAGE_PATH}`,
          imageAlt: "ecdlp.live public REST API endpoints and curl quickstart.",
        },
        opts
      );
    }
    return applyEnvironmentMeta(
      {
        title: "How ecdlp.live works | ecdlp.live",
        description:
          "How daily elliptic curve challenges are generated from drand via RFC 9380 without precomputation, the formal ecdlp.live-v1 protocol spec, and the public REST API.",
        canonicalUrl: `${origin}/how-it-works`,
        heading: "How the daily elliptic curve challenge works",
        imageUrl: `${origin}${OG_PRIME_IMAGE_PATH}`,
        imageAlt: "How ecdlp.live derives daily elliptic curve challenges from drand via RFC 9380.",
      },
      opts
    );
  }

  if (pathname === "/algorithms" || pathname === "/algo") {
    return applyEnvironmentMeta(
      {
        title: "ECDLP Algorithms & Visual Deep Dive | ecdlp.live",
        description:
          "Interactive walkthrough of elliptic curve math and Pollard's rho, plus a comparison of classical and quantum ECDLP algorithms.",
        canonicalUrl: `${origin}/algorithms`,
        heading: "ECDLP Algorithms & Pollard's Rho Explorer",
        imageUrl: `${origin}${OG_PRIME_IMAGE_PATH}`,
        imageAlt: "Interactive elliptic curve group law, Pollard's rho, and pairing attack walkthrough on ecdlp.live.",
      },
      opts
    );
  }

  if (pathname === "/subexponential" || pathname === "/subexp") {
    return applyEnvironmentMeta(
      {
        title: "How the Dec 2026 Subexponential Elliptic Curve Attack Works | ecdlp.live",
        description:
          "Four interactive visual plates explaining Kaiyi Zhang's December 2026 L_q[1/2, sqrt(12)] elliptic curve discrete log preprint on a 19-point curve, plus far-horizon scaling in context.",
        canonicalUrl: `${origin}/subexponential`,
        heading: "How the Dec 2026 Subexponential Elliptic Curve Attack Works",
        imageUrl: `${origin}${OG_SUBEXPONENTIAL_IMAGE_PATH}`,
        imageAlt: "Interactive visual plates illustrating nodal curve pinching and single-child Gram halving on ecdlp.live.",
      },
      opts
    );
  }

  if (
    pathname === "/pairings" ||
    pathname === "/pairing-friendly" ||
    pathname === "/bls12-381"
  ) {
    const pairingLadder = getActivePairingLadderCurves(today, includeScheduled);
    const nonProdNames = pairingLadder
      .filter((c) => !c.belowProductionLine)
      .map((c) => c.displayName);
    const allNames = pairingLadder.map((c) => c.displayName);
    const allNamesFormatted =
      allNames.length > 1
        ? `${allNames.slice(0, -1).join(", ")}, and ${allNames[allNames.length - 1]}`
        : allNames[0] ?? "BLS12-381";
    return applyEnvironmentMeta(
      {
        title: "Pairing-Friendly Curves | ecdlp.live",
        description: `Live daily pairing-friendly elliptic curve challenges from warm-up Tate pairing MOV transfers (${nonProdNames.join(", ")}) to BN254, BLS12-381, and BLS24-509 canaries on the shared log2 security scale.`,
        canonicalUrl: `${origin}/pairings`,
        heading: "Pairing-Friendly Elliptic Curves",
        imageUrl: `${origin}${OG_PAIRING_IMAGE_PATH}`,
        imageAlt: `ecdlp.live pairing-friendly elliptic curve ladder across ${pairingLadder.length} main curves: ${allNamesFormatted}.`,
      },
      opts
    );
  }

  if (pathname === "/history" || pathname === "/drand" || pathname === "/drand-history") {
    return applyEnvironmentMeta(
      {
        title: "drand History & Daily Challenges | ecdlp.live",
        description: `Archive of past daily challenges, public keys across all ${activeCurves.length} curves, and verifiable drand randomness beacons.`,
        canonicalUrl: `${origin}/history`,
        heading: "Daily Challenge & drand Beacon History",
        imageUrl: `${origin}${OG_PRIME_IMAGE_PATH}`,
        imageAlt: `Daily drand quicknet beacon archive and derived public keys across all ${activeCurves.length} curves on ecdlp.live.`,
      },
      opts
    );
  }

  if (pathname === "/admin") {
    return applyEnvironmentMeta(
      {
        title: "Admin | ecdlp.live",
        description: "Administrative moderation console for ecdlp.live.",
        canonicalUrl: `${origin}/admin`,
        robots: "noindex, nofollow",
        heading: "Admin Console",
        imageUrl: `${origin}${OG_PRIME_IMAGE_PATH}`,
        imageAlt: "ecdlp.live administrative console.",
      },
      opts
    );
  }

  if (opts?.isStaging) {
    return applyEnvironmentMeta(
      {
        title: "ecdlp.live | Daily Elliptic Curve Key Recovery Challenges",
        description:
          "Staging environment for ecdlp.live (separate D1 database, not indexed for search).",
        canonicalUrl: `${origin}${pathname === "/" ? "/" : pathname}`,
        robots: "noindex, nofollow",
        imageUrl: `${origin}${OG_PRIME_IMAGE_PATH}`,
      },
      opts
    );
  }

  const rawHandle = (opts?.twitterHandle ?? "").trim().replace(/^@+/, "");
  if (pathname === "/") {
    const primeLadder = getActivePrimeLadderCurves(today, includeScheduled);
    const pairingLadder = getActivePairingLadderCurves(today, includeScheduled);
    const auxCurves = getActiveAuxiliaryCurves(today, includeScheduled);
    const hardestPrime = primeLadder[primeLadder.length - 1]?.displayName ?? "P-384";
    const hardestPairing = pairingLadder[pairingLadder.length - 1]?.displayName ?? "BLS24-509";
    const auxPart =
      auxCurves.length > 0
        ? `, and ${auxCurves.length} auxiliary ${auxCurves.length === 1 ? "challenge" : "challenges"}${isCurveActiveOnDate("fourq", today, includeScheduled) ? " including FourQ" : ""}`
        : "";
    return applyEnvironmentMeta(
      {
        title: "ecdlp.live | Daily Elliptic Curve Key Recovery Challenges",
        description:
          "Empirical wall-clock upper bounds on daily elliptic curve key recovery challenges across prime-field and pairing-friendly curves, derived at 00:00 UTC from drand quicknet via RFC 9380.",
        canonicalUrl: `${origin}/`,
        imageUrl: `${origin}${OG_PRIME_IMAGE_PATH}`,
        imageAlt: `ecdlp.live daily elliptic curve challenge ladder across ${primeLadder.length} main prime curves (ECDLP-36 through ${hardestPrime}), ${pairingLadder.length} main pairing-friendly curves (SS-36 through ${hardestPairing})${auxPart}.`,
      },
      opts
    );
  }
  void rawHandle;

  return null;
}

/**
 * Rewrites static SPA index.html meta tags, IP-derived solar day/night theme attributes,
 * and zero-JS semantic shell at the Cloudflare edge so search crawlers, AI answer engines,
 * social unfurlers, and browsers receive exact route metadata and first-byte dark/light
 * theming without executing JS or relaxing CSP.
 */
export function rewriteHtmlWithMeta(
  response: Response,
  meta: RouteMetaTags | null,
  solar?: SolarThemeResolution,
  todayDate: string = todayUtcDate(),
  includeScheduled = false
): Response {
  if (typeof HTMLRewriter === "undefined") {
    return response;
  }

  const activeTotalCount = getActiveCurves(todayDate, includeScheduled).length;
  const activePrimeLadderCount = getActivePrimeLadderCurves(todayDate, includeScheduled).length;
  const activePairingLadderCount = getActivePairingLadderCurves(todayDate, includeScheduled).length;
  const activeAuxCount = getActiveAuxiliaryCurves(todayDate, includeScheduled).length;

  let rewriter = new HTMLRewriter()
    .on("[data-curve-start]", {
      element(el) {
        const startDate = el.getAttribute("data-curve-start");
        if (!includeScheduled && startDate && startDate > todayDate) {
          el.remove();
        }
      },
    })
    .on("[data-seo-total-count]", {
      element(el) {
        el.setInnerContent(String(activeTotalCount));
      },
    })
    .on("[data-seo-prime-count]", {
      element(el) {
        el.setInnerContent(String(activePrimeLadderCount));
      },
    })
    .on("[data-seo-pairing-count]", {
      element(el) {
        el.setInnerContent(String(activePairingLadderCount));
      },
    })
    .on("[data-seo-aux-count]", {
      element(el) {
        el.setInnerContent(String(activeAuxCount));
      },
    })
    .on("[data-seo-vault-count]", {
      element(el) {
        el.setInnerContent(String(SPECIAL_KEYS.length));
      },
    });

  if (solar) {
    rewriter = rewriter
      .on("html", {
        element(el) {
          el.setAttribute("data-theme", solar.theme);
          el.setAttribute("data-solar-source", solar.source);
          if (solar.nextTransitionMs !== null) {
            el.setAttribute("data-solar-next", String(solar.nextTransitionMs));
          }
        },
      })
      .on('meta[name="theme-color"]', {
        element(el) {
          el.setAttribute("content", solar.themeColor);
        },
      });
  }

  if (meta) {
    rewriter = rewriter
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
      .on('meta[property="og:image"]', {
        element(el) {
          if (meta.imageUrl) el.setAttribute("content", meta.imageUrl);
        },
      })
      .on('meta[property="og:image:secure_url"]', {
        element(el) {
          if (meta.imageUrl) el.setAttribute("content", meta.imageUrl);
        },
      })
      .on('meta[property="og:image:alt"]', {
        element(el) {
          if (meta.imageAlt) el.setAttribute("content", meta.imageAlt);
        },
      })
      .on('meta[name="twitter:site"]', {
        element(el) {
          if (meta.twitterSite) el.setAttribute("content", meta.twitterSite);
        },
      })
      .on('meta[name="twitter:creator"]', {
        element(el) {
          if (meta.twitterSite) el.setAttribute("content", meta.twitterSite);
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
      .on('meta[name="twitter:image"]', {
        element(el) {
          if (meta.imageUrl) el.setAttribute("content", meta.imageUrl);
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

    if (meta.envMeta) {
      const envVal = meta.envMeta;
      rewriter = rewriter.on("head", {
        element(el) {
          el.append(`<meta name="ecdlp-env" content="${envVal}" />`, { html: true });
        },
      });
    }
  }

  return rewriter.transform(response);
}
