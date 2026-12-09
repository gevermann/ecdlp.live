import {
  getActiveAuxiliaryCurves,
  getActiveCurves,
  getActivePairingCurves,
  getActivePairingLadderCurves,
  getActivePrimeCurves,
  getActivePrimeLadderCurves,
  isCurveActiveOnDate,
  RFC9380_SPECS,
  todayUtcDate,
  type CurveId,
  type CurveMetadata,
} from "./curves";
import { OG_PAIRING_IMAGE_PATH, OG_PRIME_IMAGE_PATH } from "./ogMeta";
import { SPECIAL_KEYS } from "./specialKeys";

const CURVE_LASTMOD: Partial<Record<CurveId, string>> = {
  "eccp-109": "2026-12-07",
  "ss-192": "2026-12-07",
  "ss-256": "2026-12-07",
  "mnt4-126": "2026-12-07",
};

function formatWorkAscii(meta: CurveMetadata): string {
  const approx = meta.expectedRhoOps.startsWith("~") ? "~" : "";
  const unit = meta.expectedRhoOps.split(" ").slice(1).join(" ") || "ops";
  return `${approx}2^${meta.effectiveSecurityBits} ${unit}`;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function curveSitemapChangefreq(meta: CurveMetadata): string {
  if (meta.belowProductionLine || meta.tier === "daily" || meta.id === "ecdlp-80" || meta.id === "ecdlp-96") {
    return "daily";
  }
  return "weekly";
}

function curveSitemapPriority(meta: CurveMetadata): string {
  if (meta.belowProductionLine) return "0.9";
  if (meta.id === "ecdlp-36" || meta.id === "ss-36") return "0.8";
  if (meta.id === "secp112r1" || meta.id === "p160" || meta.id === "p192") return "0.6";
  return "0.7";
}

/**
 * Generates `/sitemap.xml` dynamically for `utcDate`, omitting curves whose `startDate > utcDate`.
 */
export function buildSitemapXml(
  publicOrigin: string,
  utcDate: string = todayUtcDate()
): string {
  const origin = publicOrigin.replace(/\/+$/, "");
  const activeCurves = getActiveCurves(utcDate);

  const staticEntries: Array<{ path: string; lastmod: string; changefreq: string; priority: string }> = [
    { path: "/", lastmod: utcDate, changefreq: "daily", priority: "1.0" },
    { path: "/hall-of-fame", lastmod: "2026-12-06", changefreq: "daily", priority: "0.8" },
    { path: "/history", lastmod: "2026-12-06", changefreq: "daily", priority: "0.8" },
    { path: "/how-it-works", lastmod: "2026-12-08", changefreq: "monthly", priority: "0.8" },
    { path: "/protocol", lastmod: "2026-12-08", changefreq: "monthly", priority: "0.8" },
    { path: "/algorithms", lastmod: "2026-12-06", changefreq: "monthly", priority: "0.7" },
    { path: "/pairings", lastmod: utcDate, changefreq: "daily", priority: "0.9" },
  ];

  const lines: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
  ];

  for (const entry of staticEntries) {
    lines.push(
      `  <url><loc>${escapeXml(`${origin}${entry.path}`)}</loc><lastmod>${entry.lastmod}</lastmod><changefreq>${entry.changefreq}</changefreq><priority>${entry.priority}</priority></url>`
    );
  }

  for (const meta of activeCurves) {
    const lastmod = meta.startDate ?? CURVE_LASTMOD[meta.id] ?? "2026-12-06";
    lines.push(
      `  <url><loc>${escapeXml(`${origin}/curve/${meta.id}`)}</loc><lastmod>${lastmod}</lastmod><changefreq>${curveSitemapChangefreq(meta)}</changefreq><priority>${curveSitemapPriority(meta)}</priority></url>`
    );
  }

  lines.push(
    `  <url><loc>${escapeXml(`${origin}/vault`)}</loc><lastmod>2026-12-08</lastmod><changefreq>weekly</changefreq><priority>0.8</priority></url>`
  );
  for (const spec of SPECIAL_KEYS) {
    lines.push(
      `  <url><loc>${escapeXml(`${origin}/vault/${spec.slug}`)}</loc><lastmod>2026-12-08</lastmod><changefreq>weekly</changefreq><priority>0.7</priority></url>`
    );
  }

  lines.push("</urlset>", "");
  return lines.join("\n");
}

function formatCurveSummaryLine(origin: string, meta: CurveMetadata): string {
  const auxPrefix = meta.auxiliary ? "Auxiliary; " : "";
  const prodPrefix = meta.belowProductionLine
    ? meta.auxiliary
      ? "Auxiliary production canary below Production Use Line"
      : "Production canary below Production Use Line"
    : "";
  const work = formatWorkAscii(meta);
  if (meta.track === "pairing") {
    const kLabel = meta.embeddingDegree !== undefined ? `k=${meta.embeddingDegree}` : "pairing";
    const gtLabel =
      meta.targetFieldBits !== undefined
        ? `, ${meta.targetFieldBits}b GF(p^${meta.embeddingDegree ?? "k"})`
        : "";
    if (meta.belowProductionLine) {
      return `- [${meta.displayName}](${origin}/curve/${meta.id}): Production pairing canary (${meta.bits}b r${gtLabel}, ${work}; ${meta.usageNote}).`;
    }
    return `- [${meta.displayName}](${origin}/curve/${meta.id}): ${auxPrefix}${kLabel} pairing curve (${meta.bits}b r${gtLabel}, ${work}; ${meta.usageNote}).`;
  }
  if (prodPrefix) {
    return `- [${meta.displayName}](${origin}/curve/${meta.id}): ${prodPrefix} (${work}; ${meta.usageNote}).`;
  }
  return `- [${meta.displayName}](${origin}/curve/${meta.id}): ${auxPrefix}${meta.bits}-bit curve (${work}; ${meta.usageNote}).`;
}

/**
 * Generates `/llms.txt` dynamically for `utcDate`, omitting curves whose `startDate > utcDate`.
 */
export function buildLlmsTxt(
  publicOrigin: string,
  utcDate: string = todayUtcDate()
): string {
  const origin = publicOrigin.replace(/\/+$/, "");
  const activeCurves = getActiveCurves(utcDate);
  const primeCurves = getActivePrimeCurves(utcDate);
  const pairingCurves = getActivePairingCurves(utcDate);
  const primeLadder = getActivePrimeLadderCurves(utcDate);
  const pairingLadder = getActivePairingLadderCurves(utcDate);
  const auxCurves = getActiveAuxiliaryCurves(utcDate);

  const primeLadderAbove = primeLadder.filter((c) => !c.belowProductionLine);
  const primeLadderProd = primeLadder.filter((c) => c.belowProductionLine);
  const primeAuxCount = primeCurves.length - primeLadder.length;
  const pairingAuxCount = pairingCurves.length - pairingLadder.length;

  const hasFourQ = isCurveActiveOnDate("fourq", utcDate);
  const hasEd448 = isCurveActiveOnDate("ed448", utcDate);
  const hasGlv = isCurveActiveOnDate("secp144k1", utcDate) || hasFourQ;

  const auxIntro =
    auxCurves.length > 0
      ? ` plus ${auxCurves.length} auxiliary ${auxCurves.length === 1 ? "challenge" : "challenges"}${hasFourQ ? " (including FourQ over GF((2^127 - 1)^2))" : ""}`
      : "";

  const auxLine =
    auxCurves.length > 0
      ? `- Auxiliary Challenges (${auxCurves.length} ${auxCurves.length === 1 ? "curve" : "curves"}, expandable below The Vault on the home page): ${auxCurves
          .map((c) => `\`${c.displayName}\` (${c.effectiveSecurityBits}b${c.belowProductionLine ? ", production canary" : ""})`)
          .join(", ")}.`
      : null;

  const lines: string[] = [
    "# ecdlp.live",
    "",
    `> Daily elliptic-curve discrete logarithm (ECDLP) speedrun leaderboard and live production-curve cryptographic canary, built by cryptography.consulting. ecdlp.live establishes verifiable empirical upper bounds on how long it takes to break elliptic-curve cryptography across security levels (not lower bounds or asymptotic complexity; the absence of a submitted solution does not mean no solution exists). Every day at 00:00:00 UTC, public drand quicknet BLS12-381 randomness derives ${activeCurves.length} fresh elliptic-curve public keys via IETF RFC 9380 hash-to-curve (\`rfc9380-v1\`) across two curated main ladders (${primeLadder.length} prime-field curves + ${pairingLadder.length} pairing-friendly curves)${auxIntro} with no private key ever generated or known.`,
    "",
    "## Core Pages",
    "",
    `- [Prime Curves Leaderboard](${origin}/): Curated main ladder of ${primeLadder.length} prime-field curves ordered incrementally across diverse curve families (${primeLadderAbove.map((c) => `\`${c.displayName}\``).join(", ")}, down to the Production Use Line: ${primeLadderProd.map((c) => `\`${c.displayName}\``).join(", ")}).`,
    `- [Pairing-Friendly Curves Ladder](${origin}/pairings): Curated main ladder of ${pairingLadder.length} pairing-friendly curves (${pairingLadder.map((c) => `\`${c.displayName}\``).join(", ")}) calibrated on the same log2 scale as Prime curves.`,
    ...(auxLine ? [auxLine] : []),
    `- [How It Works & Explanation](${origin}/how-it-works): Empirical upper-bounds goal, daily challenge lifecycle, fairness, and offline validation rules.`,
    `- [ecdlp.live-v1 Protocol Specification](${origin}/protocol): Normative cryptographic spec (drand quicknet BLS12-381 anchor, RFC 9380 suites & Z constants, SEC 1 v2.0 / RFC 8032 / RFC 7748${hasFourQ ? " / FourQlib" : ""} wire formats, strict anti-malleability & nonce-reuse rules, quarantine lifecycle, zero-network in-browser bundle verifier at \`/protocol#verify-bundle\`, and Clause 9 Private Bilateral Proofs under NDA).`,
    `- [Public REST API Reference](${origin}/how-it-works?tab=api): Public read, stateless verify, submission, Vault, and pending-receipt endpoints, rate limits, HTTP status codes, and curl quickstart.`,
    `- [ECDLP Algorithms & Interactive Pollard's Rho](${origin}/algorithms): Generic ECDLP algorithms (Brute force, Baby-Step Giant-Step, Pollard's rho, Pollard's Kangaroo, Shor's quantum algorithm)${hasGlv ? ", GLV" + (hasFourQ ? " / 4D GLV-GLS" : "") + " automorphisms" : ""}, and two-front pairing attacks (MOV / Frey-Rück and exTNFS).`,
    `- [drand Beacon History](${origin}/history): Historical UTC days with verifiable League of Entropy drand quicknet BLS12-381 beacons and derived daily public keys across all ${activeCurves.length} curves.`,
    `- [Hall of Fame](${origin}/hall-of-fame): Fastest verified breaks across every curve (Prime and Pairing-friendly tracks), ranked by elapsed time since challenge published.`,
    `- [The Vault: Famous Public Keys](${origin}/vault): ${SPECIAL_KEYS.length} famous real-world elliptic-curve public keys tracked below the Production Use Line (ordered from easiest to hardest), held for independent offline validation before publishing.`,
    `- [Full Technical Reference (Markdown)](${origin}/llms-full.txt): Complete self-contained specification of all ${activeCurves.length} curves, The Vault, RFC 9380 suites, wire formats, API endpoints, and offline verification commands.`,
    "",
    `## ${hasFourQ ? "Prime & Extension-Field Track" : "Prime-Field Track"} (${primeCurves.length} Curves: ${primeLadder.length} Main Ladder${primeAuxCount > 0 ? ` + ${primeAuxCount} Auxiliary` : ""})`,
    "",
    ...primeCurves.map((m) => formatCurveSummaryLine(origin, m)),
    "",
    `## Pairing-Friendly Track (${pairingCurves.length} Curves: ${pairingLadder.length} Main Ladder${pairingAuxCount > 0 ? ` + ${pairingAuxCount} Auxiliary` : ""})`,
    "",
    ...pairingCurves.map((m) => formatCurveSummaryLine(origin, m)),
    "",
    `## The Vault: Famous Public Keys (${SPECIAL_KEYS.length} Real-World Keys)`,
    "",
    ...SPECIAL_KEYS.map((spec) => {
      const m = activeCurves.find((c) => c.id === spec.curveId);
      const curveLabel = m ? `${m.displayName} (${formatWorkAscii(m)})` : spec.curveId;
      return `- [${spec.name}](${origin}/vault/${spec.slug}): ${curveLabel}, ${spec.shortContext}.`;
    }),
    "",
    "## Public Read/Verify API & Open Source",
    "",
    "- Open-source repository & Rust CLI (`ecdlp-solver`): https://github.com/grittygrease/ecdlp.live",
    "- Companion scholarly monograph, frontier tables & solver archive: https://ecdlp.dev",
    "- Prebuilt executables (macOS arm64/x64, static Linux x64/arm64, Windows x64 + SHA-256 & SLSA provenance): https://github.com/grittygrease/ecdlp.live/releases/latest",
    "- Live challenge & first-solve tracker on X: https://x.com/ecdlplive",
    "- Build from source via Cargo: `cargo install --git https://github.com/grittygrease/ecdlp.live.git --locked ecdlp-solver`",
    `- Atom feed (records, daily first solves, >=64-bit breaks & canary alerts): \`GET ${origin}/feed.xml\``,
    `- Daily overview JSON: \`GET ${origin}/api/overview?date=YYYY-MM-DD\``,
    `- Tiered proof ledger JSON: \`GET ${origin}/api/leaderboard?scope=daily&curve=all&track=prime|pairing&date=YYYY-MM-DD\``,
    `- Curve detail JSON: \`GET ${origin}/api/curve/<curve_id>?date=YYYY-MM-DD\``,
    `- Offline proof bundle JSON: \`GET ${origin}/api/proof/<id>/bundle\``,
    `- Stateless signature verifier: \`POST ${origin}/api/verify\``,
    `- Proof submission endpoint: \`POST ${origin}/api/submissions\` (returns \`201\` immediately for \`<2^60\` curves; returns \`202 pending_validation\` with locked timestamp for \`>=2^60\` and production canaries)`,
    `- Vault keys status & submissions: \`GET ${origin}/api/special\`, \`GET ${origin}/api/special/<slug>\`, \`POST ${origin}/api/special/<slug>/verify\`, \`POST ${origin}/api/special/<slug>/submissions\``,
    `- Private pending receipt status check: \`GET ${origin}/api/pending-status/<receipt_token>\``,
    "",
  ];

  // Keep `hasEd448` referenced only if needed by future extensions
  void hasEd448;
  return lines.join("\n");
}

function tierDisplayLabel(meta: CurveMetadata): string {
  const aux = meta.auxiliary ? "Auxiliary · " : "";
  if (meta.belowProductionLine) {
    return meta.track === "pairing"
      ? `${aux}Production pairing canary`
      : `${aux}Production canary`;
  }
  if (meta.track === "pairing") {
    const k = meta.embeddingDegree !== undefined ? ` (k=${meta.embeddingDegree})` : "";
    return `${aux}Pairing ${meta.tier}${k}`;
  }
  if (meta.browserSolvable) return `${aux}Browser warm-up`;
  if (meta.tier === "daily") return `${aux}Daily sprint`;
  return `${aux}Stepping stone`;
}

/**
 * Generates `/llms-full.txt` dynamically for `utcDate`, omitting curves whose `startDate > utcDate`.
 */
export function buildLlmsFullTxt(
  publicOrigin: string,
  utcDate: string = todayUtcDate()
): string {
  const origin = publicOrigin.replace(/\/+$/, "");
  const activeCurves = getActiveCurves(utcDate);
  const primeLadder = getActivePrimeLadderCurves(utcDate);
  const pairingLadder = getActivePairingLadderCurves(utcDate);
  const auxCurves = getActiveAuxiliaryCurves(utcDate);
  const prodCurves = activeCurves.filter((c) => c.belowProductionLine);

  const hasFourQ = isCurveActiveOnDate("fourq", utcDate);
  const hasEd448 = isCurveActiveOnDate("ed448", utcDate);
  const hasP521 = isCurveActiveOnDate("p521", utcDate);
  const hasCurve125 = isCurveActiveOnDate("curve125", utcDate);
  const swCount = activeCurves.filter(
    (c) => c.id !== "ed25519" && c.id !== "ed448" && c.id !== "fourq"
  ).length;

  const auxSentence =
    auxCurves.length > 0
      ? ` plus ${auxCurves.length} auxiliary ${auxCurves.length === 1 ? "challenge" : "challenges"} (${auxCurves.map((c) => `\`${c.displayName}\``).join(", ")}, expandable below The Vault on the home page)`
      : "";

  const tableRows = activeCurves.map((meta) => {
    const spec = RFC9380_SPECS[meta.id];
    const work = formatWorkAscii(meta);
    return `| \`${meta.id}\` | ${tierDisplayLabel(meta)} | ${meta.bits} | \`${work}\` | \`${spec.suiteId}\` | ${spec.rfcSection} | ${spec.map} | ${spec.L}B | ${spec.zSigned} |`;
  });

  const wireFormatLines: string[] = [
    `- **Short-Weierstrass curves (${swCount} curves):** Compressed **SEC 1 v2.0 §2.3.3** (\`02 || X\` for even \`y\`, \`03 || X\` for odd \`y\`, big-endian${hasP521 ? "; 67 bytes on `P-521`" : ""}). Uncompressed \`04 || X || Y\` and separate \`(X, Y)\` coordinates are also exposed on every curve page and accepted by \`/api/verify\` and \`/api/submissions\`.${hasCurve125 ? " `curve125` also publishes its birational 16-byte big-endian Montgomery `u = X - A/3 mod p` coordinate, and" : ""} \`bls12-381\` also accepts 48-byte IETF Zcash/BLS compressed points.`,
    hasEd448
      ? "- **Ed25519 & Ed448:** Compressed **IETF RFC 8032** (`§5.1.2` 32-byte little-endian `y` with `sign(x)` in bit 255 for Ed25519; `§5.2.2` 57-byte little-endian `y` with `sign(x)` in bit 455 for Ed448), plus the birational **IETF RFC 7748** Montgomery `u`-coordinate (32-byte LE X25519 for Ed25519; 56-byte LE 4-isogenous X448 `u = y^2 / x^2 mod p` for Ed448)."
      : "- **Ed25519:** Compressed **IETF RFC 8032 §5.1.2** (32-byte little-endian `y` with `sign(x)` in bit 255), plus the birational **IETF RFC 7748** 32-byte little-endian Montgomery `u`-coordinate (X25519).",
    ...(hasFourQ
      ? [
          "- **FourQ (`GF((2^127 - 1)^2)`):** Canonical 32-byte Microsoft FourQlib point encoding `LE16(y0) || LE16(y1)` with bit 127 (`bytes[15] & 0x80`) strictly `0`, `y0, y1 < 2^127 - 1`, and bit 255 (`bytes[31] >> 7`) equal to bit 126 of `x0` if `x0 != 0` else bit 126 of `x1` (`x == 0 => sign == 0`). Both `Q` and signature nonce `R` must lie in the prime-order subgroup `E(GF(p^2))[N]` (`[N]P == O`, `[392]P != O`).",
        ]
      : []),
  ];

  const verifierLines: string[] = [
    "- **Canonical message:** `ecdlp.live|v1|<curve_id>|<round>|<handle>`",
    "- **Handle format:** `^[A-Za-z0-9_]{1,15}$`",
    `- **ECDSA verifier rules:** Fixed-width IEEE P1363 \`r||s\` encoding (ASN.1 DER rejected; SHA-256 on most curves, SHA-384 on \`P-384\`${hasP521 ? ", SHA-512 on `P-521`" : ""}) and low-\`s\` canonicalization (\`1 <= s <= floor(n/2)\`). Any valid nonce (random or RFC 6979) verifies; reference solvers sign per RFC 6979 as a signer safety practice.`,
    hasEd448
      ? "- **EdDSA verifier rules:** Strict RFC 8032 (`§5.1.7` Ed25519 and `§5.2.7` PureEd448 with empty context `\"\"`: `S < L`, canonical prime-order `R`, cofactorless verification)."
      : "- **EdDSA verifier rules:** Strict RFC 8032 (`§5.1.7` Ed25519: `S < L`, canonical prime-order `R`, cofactorless verification).",
    ...(hasFourQ
      ? [
          "- **SchnorrQ verifier rules (`fourq`):** 64-byte `R || S` (`R` 32B canonical FourQlib compressed, `S` 32B little-endian). Hardened against FourQlib malleability and torsion attacks: enforces `0 <= S < N` (rejecting FourQlib's `N <= S < 2^246` window), canonical `R` and `A` with prime-order subgroup checks (`[N]A = [N]R = O`, `[392]A != O`, `[392]R != O`), exact low-32B little-endian challenge `h = LE(SHA-512(R || A || M)[0..32]) mod N`, and cofactorless `[S]G + [h]A == R` (plus canonical re-encoding byte equality).",
        ]
      : []),
    "- **Re-randomization & nonce-reuse protection:**",
    "  - `UNIQUE(curve_id, round, handle)` blocks same-handle re-randomization (`409 duplicate_handle`).",
    "  - `UNIQUE(curve_id, round, r/R)` blocks accidental nonce reuse across distinct handles on the same `(curve_id, round)` (`409 reused_nonce`) so a buggy signer cannot accidentally leak the recovered private key `d`.",
  ];

  const lines: string[] = [
    "# ecdlp.live: Full Technical & Cryptographic Reference",
    "",
    `**URL:** ${origin}  `,
    "**Built by:** cryptography.consulting (https://cryptography.consulting)  ",
    "**Source code:** https://github.com/grittygrease/ecdlp.live  ",
    "**Companion research archive:** https://ecdlp.dev  ",
    `**Social render images:** ${origin}${OG_PRIME_IMAGE_PATH} (Prime curves) · ${origin}${OG_PAIRING_IMAGE_PATH} (Pairing-friendly curves)`,
    "**Official X tracker:** https://x.com/ecdlplive",
    "",
    "## Summary",
    "",
    "`ecdlp.live` establishes verifiable empirical upper bounds on how long it takes to break elliptic-curve cryptography across security levels. It does not establish lower bounds or asymptotic complexity, and the absence of a submitted solution does not mean no solution exists.",
    "",
    `At \`00:00:00 UTC\` every day, public randomness from the League of Entropy \`drand quicknet\` beacon deterministically derives ${activeCurves.length} fresh elliptic-curve public keys \`Q\` via IETF RFC 9380 \`hash_to_curve\` (\`derivationVersion: "rfc9380-v1"\`) across two curated main ladders (${primeLadder.length} prime-field curves + ${pairingLadder.length} pairing-friendly curves)${auxSentence}. No private key is ever generated, known, or stored by anyone.`,
    "",
    `Competitors prove they solved \`Q = [d]G\` by signing a handle-bound message without revealing \`d\`. Curves below \`2^60\` effective work publish immediately (\`201 Created\`). Any valid signature at or above \`2^60\` effective work, below the **Production Use Line** (${prodCurves.map((c) => `\`${c.displayName}\``).join(", ")}), or targeting **The Vault** (\`/vault\`) is verified on arrival, timestamp-locked (\`202 Accepted\`, \`status: "pending_validation"\`), and held privately for independent offline verification before publishing or triggering the site-wide canary breach banner.`,
    "",
    "## Daily drand Quicknet Anchor",
    "",
    "- **Network:** League of Entropy `drand quicknet` (`bls-unchained-g1-rfc9380`)",
    "- **Chain hash:** `52db9ba70e0cc0f6eaf7803dd07447a1f5477735fd3f661792ba94600c84e971`",
    "- **Genesis time:** `1692803367` (Unix seconds), **Period:** `3` seconds",
    "- **Daily anchor formula:** `round = ceil((midnight_utc_sec - 1692803367) / 3) + 1`",
    "- **BLS12-381 verification:** Verified independently in the browser, Cloudflare Worker, and Rust CLI (`ecdlp-solver`) using RFC 9380 DST `BLS_SIG_BLS12381G1_XMD:SHA-256_SSWU_RO_NUL_`.",
    "",
    "## Key Derivation (Full IETF RFC 9380, Map Version `rfc9380-v1`)",
    "",
    "- **Input message:** `ecdlp.live:v1:round:<round>:<randomness_32B>` (raw 32-byte binary randomness, not ASCII hex)",
    "- **Domain Separation Tag (DST):** `ECDLP.LIVE-V1-with-<SUITE_ID>`",
    "- **Map:** IETF RFC 9380 random-oracle two-point sum (`hash_to_curve`), zero try-and-increment loops, verified byte-for-byte between Rust (`ecdlp-core`) and TypeScript (`worker/src/crypto.ts`).",
    "",
    "| Curve | Tier | Bits | Expected Work | RFC 9380 Suite ID | Spec | Map | L | Z |",
    "|---|---|---:|---|---|---|---|---:|---:|",
    ...tableRows,
    "",
    "## Public Key Wire Formats",
    "",
    ...wireFormatLines,
    "",
    "## Proof Payload, Verifier Rules & Nonce-Reuse Protection",
    "",
    ...verifierLines,
    "",
    "## Ranking & Metrics",
    "",
    "- **Official ranking metric:** Elapsed wall-clock time since challenge published (`solveMs`).",
    "- **Ledger scaling policy:** The cross-curve Verified Proof Ledger (`/api/leaderboard`) returns only the single fastest verified proof per curve for `<= 32`-bit effective work curves (`ecdlp-36`, `ecdlp-52`, `ecdlp-64`, `ss-36`, `ss-52`) and all verified breaks for `> 32`-bit effective work curves (with isolated `LIMIT 100` buckets per stepping stone and optional `?track=prime|pairing` filtering).",
    "- **Optional client telemetry:** `POST /api/submissions` accepts an optional `compute_ms` field explicitly labeled as self-reported (unverified) in the UI, emails, feed, and offline proof bundles; official ranking always uses verifiable elapsed wall-clock time (`solveMs`) since the `00:00 UTC` drand anchor.",
    "",
    "## The Vault: Famous Public Keys (`/vault`)",
    "",
    `\`ecdlp.live/vault\` tracks ${SPECIAL_KEYS.length} famous real-world public keys ordered by ascending classical difficulty (\`BN254 ~2^100\` -> \`BLS12-381 ~2^124\` -> \`Ed25519 2^126\` -> \`secp256k1 2^128\` -> \`P-256 2^128\` -> \`P-384 2^192\`):`,
    ...SPECIAL_KEYS.map((spec) => {
      const m = activeCurves.find((c) => c.id === spec.curveId);
      return `- \`${spec.slug}\` (${spec.name}, ${m?.displayName ?? spec.curveId})`;
    }),
    "",
    "- **Canonical Vault message:** `ecdlp.live|v1|special|<slug>|<handle>` (domain-separated; cannot be replayed on Bitcoin, TLS, DNSSEC, SSH, or drand).",
    "- **Offline validation gate:** Every Vault submission returns `202 Accepted` (`status: \"pending_validation\"`) with a locked receipt timestamp and private `receiptToken`. Public state shows only an anonymous `Pending validation` indicator (canary upright, banner off, signature private) until confirmed offline via `scripts/independent-verify-bundle.py`.",
    "",
    "## Private Bilateral Proofs & Zero-Network Verification (`ecdlp.live-v1` Clause 9)",
    "",
    `- **Zero-network in-browser verifier:** \`${origin}/protocol#verify-bundle\` verifies full daily bundles, Vault bundles, and minimal bilateral NDA bundles (\`schema\`, \`drand.{round,randomnessHex,signatureHex}\`, \`curve.id\`, \`proof.{handle,signatureHex}\`) completely locally (BLS12-381 pairing + RFC 9380 derivation + canonical signature check) with 0 network requests.`,
    "- **Bilateral NDA disclosure:** Researchers who break a stepping-stone or production curve (`P-160`, `MNT4-298`, `BN254`, `P-256`, `BLS12-381`) can sign a fresh `drand`-derived daily key offline and hand the minimal JSON bundle privately to standards bodies (NIST, IETF CFRG, Ethereum Foundation) or referees without contacting `ecdlp.live`, proving capability and post-beacon freshness without revealing the private scalar or attack method.",
    "",
    "## Public REST API",
    "",
    "- `GET /api/health`: Service version, current UTC date, and daily drand round.",
    `- \`GET /api/overview?date=YYYY-MM-DD\`: Daily overview of all ${activeCurves.length} active curves${auxCurves.length > 0 ? ` (including \`auxiliary: true\` flag on the ${auxCurves.length} auxiliary ${auxCurves.length === 1 ? "curve" : "curves"})` : ""}, verified drand beacon, and canary breach status.`,
    "- `GET /api/leaderboard?scope=daily|alltime&curve=all|<curveId>&track=prime|pairing&date=YYYY-MM-DD`: Tiered verified proof ledger.",
    "- `GET /api/curve/:curveId?date=YYYY-MM-DD`: Detailed curve challenge, derived public key, daily and all-time proofs, and 30-day history.",
    "- `GET /api/history?end=YYYY-MM-DD&days=N`: Verifiable drand quicknet beacon + derived key archive.",
    "- `GET /api/hall-of-fame`: Fastest verified breaks per curve and top solvers.",
    "- `GET /api/proof/:id/bundle`: Self-contained offline verification bundle JSON (drand BLS12-381 beacon, RFC 9380 metadata, public key `Q`, canonical proof).",
    `- \`POST /api/verify\`: Stateless ${activeCurves.length}-curve signature verifier (\`{ curve_id, round, handle, signature_hex, public_key_hex? }\`).`,
    "- `POST /api/submissions`: Submit a verified break (`{ curve_id, round, handle, signature_hex, public_key_hex?, compute_ms? }`). Returns `201` for `<2^60` curves or `202 pending_validation` with locked timestamp + private `receiptToken` for `>=2^60` / production canaries.",
    "- `GET /api/special`, `GET /api/special/:slug`, `POST /api/special/:slug/verify`, `POST /api/special/:slug/submissions`, `GET /api/special/proof/:id/bundle`: The Vault (Famous Public Keys) API.",
    "- `GET /api/pending-status/:token`: Private submitter status lookup for a quarantined submission receipt (`Cache-Control: no-store`).",
    "",
    "## Native Solver & Offline Verifier CLI (`ecdlp-solver`)",
    "",
    "- **Prebuilt executables (macOS arm64/x64, static Linux x64/arm64, Windows x64 + `SHA256SUMS.txt` & SLSA provenance):** https://github.com/grittygrease/ecdlp.live/releases/latest",
    "",
    "```bash",
    "# Download prebuilt binary (example: macOS Apple Silicon)",
    "curl -fsSL https://github.com/grittygrease/ecdlp.live/releases/latest/download/ecdlp-solver-darwin-arm64.tar.gz | tar -xz",
    `./ecdlp-solver solve --curve ecdlp-52 --handle your_handle --submit ${origin}`,
    "./ecdlp-solver verify --bundle ecdlp-proof-1-ecdlp-36-your_handle.json",
    "",
    "# Or compile from source via Cargo",
    "cargo install --git https://github.com/grittygrease/ecdlp.live.git --locked ecdlp-solver",
    "```",
    "",
  ];

  return lines.join("\n");
}
