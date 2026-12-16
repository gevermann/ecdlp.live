import packageJson from "../../package.json";
import {
  formatWorkAscii,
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
import { escapeXml } from "./xml";

const CURVE_LASTMOD: Partial<Record<CurveId, string>> = {
  "eccp-109": "2026-12-07",
  "ss-192": "2026-12-07",
  "ss-256": "2026-12-07",
  "mnt4-126": "2026-12-07",
};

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
    { path: "/log", lastmod: "2026-12-10", changefreq: "daily", priority: "0.7" },
    { path: "/how-it-works", lastmod: "2026-12-08", changefreq: "monthly", priority: "0.8" },
    { path: "/protocol", lastmod: "2026-12-08", changefreq: "monthly", priority: "0.8" },
    { path: "/algorithms", lastmod: "2026-12-06", changefreq: "monthly", priority: "0.7" },
    { path: "/subexponential", lastmod: "2026-12-16", changefreq: "monthly", priority: "0.7" },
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
  utcDate: string = todayUtcDate(),
  ignoreStartDate = false
): string {
  const origin = publicOrigin.replace(/\/+$/, "");
  const activeCurves = getActiveCurves(utcDate, ignoreStartDate);
  const primeCurves = getActivePrimeCurves(utcDate, ignoreStartDate);
  const pairingCurves = getActivePairingCurves(utcDate, ignoreStartDate);
  const primeLadder = getActivePrimeLadderCurves(utcDate, ignoreStartDate);
  const pairingLadder = getActivePairingLadderCurves(utcDate, ignoreStartDate);
  const auxCurves = getActiveAuxiliaryCurves(utcDate, ignoreStartDate);

  const primeLadderAbove = primeLadder.filter((c) => !c.belowProductionLine);
  const primeLadderProd = primeLadder.filter((c) => c.belowProductionLine);
  const primeAuxCount = primeCurves.length - primeLadder.length;
  const pairingAuxCount = pairingCurves.length - pairingLadder.length;

  const hasFourQ = isCurveActiveOnDate("fourq", utcDate, ignoreStartDate);
  const hasEd448 = isCurveActiveOnDate("ed448", utcDate, ignoreStartDate);
  const hasGlv = isCurveActiveOnDate("secp144k1", utcDate, ignoreStartDate) || hasFourQ;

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
    `> Daily elliptic curve discrete logarithm (ECDLP) speedrun leaderboard and live production-curve cryptographic canary, built by cryptography.consulting. ecdlp.live establishes verifiable empirical upper bounds on how long it takes to break elliptic curve cryptography across security levels (not lower bounds or asymptotic complexity; the absence of a submitted solution does not mean no solution exists). Every day at 00:00:00 UTC, public drand quicknet BLS12-381 randomness derives ${activeCurves.length} fresh elliptic curve public keys via RFC 9380 hash-to-curve (\`rfc9380-v1\`) across two curated main ladders (${primeLadder.length} prime-field curves + ${pairingLadder.length} pairing-friendly curves)${auxIntro} with no private key ever generated or known.`,
    "",
    "## Core Pages",
    "",
    `- [Prime Curves Leaderboard](${origin}/): Curated main ladder of ${primeLadder.length} prime-field curves ordered incrementally across diverse curve families (${primeLadderAbove.map((c) => `\`${c.displayName}\``).join(", ")}, down to the Production Use Line: ${primeLadderProd.map((c) => `\`${c.displayName}\``).join(", ")}).`,
    `- [Pairing-Friendly Curves Ladder](${origin}/pairings): Curated main ladder of ${pairingLadder.length} pairing-friendly curves (${pairingLadder.map((c) => `\`${c.displayName}\``).join(", ")}) calibrated on the same log2 scale as Prime curves.`,
    ...(auxLine ? [auxLine] : []),
    `- [How It Works & Explanation](${origin}/how-it-works): Empirical upper-bounds goal, daily challenge lifecycle, fairness, and offline validation rules.`,
    `- [ecdlp.live-v1 Protocol Specification](${origin}/protocol): Normative cryptographic spec (drand quicknet BLS12-381 anchor, RFC 9380 suites & Z constants, SEC 1 v2.0 / RFC 8032 / RFC 7748${hasFourQ ? " / FourQlib" : ""} wire formats, strict anti-malleability & nonce-reuse rules, quarantine lifecycle, zero-network in-browser bundle verifier at \`/protocol#verify-bundle\`, Clause 9 disclosure properties, and Clause 10 Ordered Transparency Log (beta) with Bucketized SEAL Snapshots and MTL Mode Signed Ladders).`,
    `- [Ordered Transparency Log (Beta)](${origin}/log): Browseable time-bucket checkpoints signed with \`ML-DSA-65-MTL-SHAKE-192\`, per-curve Bucketized SEAL Snapshot proofs, and forward/back bucket navigation.`,
    `- [Public REST API Reference](${origin}/how-it-works?tab=api): Public read, stateless verify, submission, Vault, and pending-receipt endpoints, rate limits, HTTP status codes, and curl quickstart.`,
    `- [ECDLP Algorithms & Interactive Pollard's Rho](${origin}/algorithms): Generic ECDLP algorithms (Brute force, Baby-Step Giant-Step, Pollard's rho, Pollard's Kangaroo, Shor's quantum algorithm)${hasGlv ? ", GLV" + (hasFourQ ? " / 4D GLV-GLS" : "") + " automorphisms" : ""}, and two-front pairing attacks (MOV / Frey-Rück and exTNFS).`,
    `- [drand Beacon History](${origin}/history): Historical UTC days with verifiable League of Entropy drand quicknet BLS12-381 beacons and derived daily public keys across all ${activeCurves.length} curves.`,
    `- [Hall of Fame](${origin}/hall-of-fame): Fastest verified breaks across every curve (Prime and Pairing-friendly tracks), ranked by elapsed time since challenge published.`,
    `- [The Vault: Famous Public Keys](${origin}/vault): ${SPECIAL_KEYS.length} famous real-world elliptic curve public keys tracked below the Production Use Line (ordered from easiest to hardest), held for independent offline validation before publishing.`,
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
    `- Prebuilt executables (macOS arm64/x64, static Linux x64/arm64, Windows x64 + SHA-256 & SLSA provenance): https://github.com/grittygrease/ecdlp.live/releases/tag/v${packageJson.version}`,
    "- Live challenge & first-solve tracker on X: https://x.com/ecdlplive",
    `- Build from source via Cargo: \`cargo install --git https://github.com/grittygrease/ecdlp.live.git --tag v${packageJson.version} --locked ecdlp-solver\``,
    `- Atom feed (records, daily first solves, >=64-bit breaks & canary alerts): \`GET ${origin}/feed.xml\``,
    `- Daily overview JSON: \`GET ${origin}/api/overview?date=YYYY-MM-DD\``,
    `- Tiered proof ledger JSON: \`GET ${origin}/api/leaderboard?scope=daily&curve=all&track=prime|pairing&date=YYYY-MM-DD\``,
    `- Curve detail JSON: \`GET ${origin}/api/curve/<curve_id>?date=YYYY-MM-DD\``,
    `- Offline proof bundle JSON: \`GET ${origin}/api/proof/<id>/bundle\``,
    `- Stateless signature verifier: \`POST ${origin}/api/verify\``,
    `- Proof submission endpoint: \`POST ${origin}/api/submissions\` (returns \`201\` immediately for \`<2^60\` curves; returns \`202 pending_validation\` with locked timestamp for \`>=2^60\` and production canaries)`,
    `- Vault keys status & submissions: \`GET ${origin}/api/special\`, \`GET ${origin}/api/special/<slug>\`, \`POST ${origin}/api/special/<slug>/verify\`, \`POST ${origin}/api/special/<slug>/submissions\``,
    `- Private pending receipt status check: \`GET ${origin}/api/pending-status/<receipt_token>\``,
    `- Ordered transparency log (Clause 10, beta): \`GET ${origin}/api/tlog/status\`, \`GET ${origin}/api/tlog/landmarks\`, \`GET ${origin}/api/tlog/ladder[/<index>]\`, \`GET ${origin}/api/tlog/bucket/curve/<YYYY-MM-DD>/<curve_id>\`, \`GET ${origin}/api/tlog/bucket/vault/<slug>\`, \`POST ${origin}/api/tlog/landmark/<index>/timestamp\``,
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
  utcDate: string = todayUtcDate(),
  ignoreStartDate = false
): string {
  const origin = publicOrigin.replace(/\/+$/, "");
  const activeCurves = getActiveCurves(utcDate, ignoreStartDate);
  const primeLadder = getActivePrimeLadderCurves(utcDate, ignoreStartDate);
  const pairingLadder = getActivePairingLadderCurves(utcDate, ignoreStartDate);
  const auxCurves = getActiveAuxiliaryCurves(utcDate, ignoreStartDate);
  const prodCurves = activeCurves.filter((c) => c.belowProductionLine);

  const hasFourQ = isCurveActiveOnDate("fourq", utcDate, ignoreStartDate);
  const hasEd448 = isCurveActiveOnDate("ed448", utcDate, ignoreStartDate);
  const hasP521 = isCurveActiveOnDate("p521", utcDate, ignoreStartDate);
  const hasBls24509 = isCurveActiveOnDate("bls24-509", utcDate, ignoreStartDate);
  const hasSs512 = isCurveActiveOnDate("ss-512", utcDate, ignoreStartDate);
  const hasCurve125 = isCurveActiveOnDate("curve125", utcDate, ignoreStartDate);
  const sha512EcdsaCurves = [
    ...(hasP521 ? ["`P-521`"] : []),
    ...(hasBls24509 ? ["`BLS24-509`"] : []),
    ...(hasSs512 ? ["`SS-512`"] : []),
  ];
  const sha512EcdsaClause =
    sha512EcdsaCurves.length === 0
      ? ""
      : sha512EcdsaCurves.length === 1
        ? `, SHA-512 on ${sha512EcdsaCurves[0]}`
        : `, SHA-512 on ${sha512EcdsaCurves.slice(0, -1).join(", ")} and ${sha512EcdsaCurves[sha512EcdsaCurves.length - 1]}`;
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
      ? "- **Ed25519 & Ed448:** Compressed **RFC 8032** (`§5.1.2` 32-byte little-endian `y` with `sign(x)` in bit 255 for Ed25519; `§5.2.2` 57-byte little-endian `y` with `sign(x)` in bit 455 for Ed448), plus the birational **RFC 7748** Montgomery `u`-coordinate (32-byte LE X25519 for Ed25519; 56-byte LE 4-isogenous X448 `u = y^2 / x^2 mod p` for Ed448)."
      : "- **Ed25519:** Compressed **RFC 8032 §5.1.2** (32-byte little-endian `y` with `sign(x)` in bit 255), plus the birational **RFC 7748** 32-byte little-endian Montgomery `u`-coordinate (X25519).",
    ...(hasFourQ
      ? [
          "- **FourQ (`GF((2^127 - 1)^2)`):** Canonical 32-byte Microsoft FourQlib point encoding `LE16(y0) || LE16(y1)` with bit 127 (`bytes[15] & 0x80`) strictly `0`, `y0, y1 < 2^127 - 1`, and bit 255 (`bytes[31] >> 7`) equal to bit 126 of `x0` if `x0 != 0` else bit 126 of `x1` (`x == 0 => sign == 0`). Both `Q` and signature nonce `R` must lie in the prime-order subgroup `E(GF(p^2))[N]` (`[N]P == O`, `[392]P != O`).",
        ]
      : []),
  ];

  const verifierLines: string[] = [
    "- **Canonical message:** `ecdlp.live|v1|<curve_id>|<round>|<handle>` (or `ecdlp.live|v1|<curve_id>|<round>|<handle>|<binding>` when the optional `binding` field is supplied).",
    "- **Handle format:** `^[A-Za-z0-9_]{1,15}$`",
    "- **Optional identity binding (`binding`):** `^[A-Za-z0-9_-]{1,256}$` (case-preserving; up to 1,024 bits in hex or 1,536 bits in base64url). Lets anonymous solvers bind a 512-bit digest or wider commitment at submission time using a domain-separated, length-prefixed hash `SHA-512(\"ecdlp.live:binding:v1:\" || u32_be(len(x)) || x || salt)` (with `x = pq_pk` for later post-quantum signing under `ML-DSA` / `SLH-DSA`, or `x = identity` with a 512-bit random salt for 256-bit quantum preimage security on one-time reveal).",
    `- **ECDSA verifier rules:** Fixed-width IEEE P1363 \`r||s\` encoding (ASN.1 DER rejected; SHA-256 on most curves, SHA-384 on \`P-384\`${sha512EcdsaClause}; per FIPS 186-4, truncate leftmost \`bitlen(n)\` bits when \`digest_bits > bitlen(n)\` and use the full digest integer without truncation when \`digest_bits <= bitlen(n)\`) and low-\`s\` canonicalization (\`1 <= s <= floor(n/2)\`). Any valid nonce (random or RFC 6979) verifies; reference solvers sign per RFC 6979 as a signer safety practice.`,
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
    `**Social render images:** ${origin}${OG_PRIME_IMAGE_PATH} (Prime curves) · ${origin}${OG_PAIRING_IMAGE_PATH} (Pairing-friendly curves)`,
    "**Official X tracker:** https://x.com/ecdlplive",
    "",
    "## Summary",
    "",
    "`ecdlp.live` establishes verifiable empirical upper bounds on how long it takes to break elliptic curve cryptography across security levels. It does not establish lower bounds or asymptotic complexity, and the absence of a submitted solution does not mean no solution exists.",
    "",
    `At \`00:00:00 UTC\` every day, public randomness from the League of Entropy \`drand quicknet\` beacon deterministically derives ${activeCurves.length} fresh elliptic curve public keys \`Q\` via RFC 9380 \`hash_to_curve\` (\`derivationVersion: "rfc9380-v1"\`) across two curated main ladders (${primeLadder.length} prime-field curves + ${pairingLadder.length} pairing-friendly curves)${auxSentence}. No private key is ever generated, known, or stored by anyone.`,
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
    "## Key Derivation (Full RFC 9380, Map Version `rfc9380-v1`)",
    "",
    "- **Input message:** `ecdlp.live:v1:round:<round>:<randomness_32B>` (raw 32-byte binary randomness, not ASCII hex)",
    "- **Domain Separation Tag (DST):** `ECDLP.LIVE-V1-with-<SUITE_ID>`",
    "- **Map:** RFC 9380 random-oracle two-point sum (`hash_to_curve`), zero try-and-increment loops, verified byte-for-byte between Rust (`ecdlp-core`) and TypeScript (`worker/src/crypto.ts`).",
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
    "- **Official ranking metric:** Elapsed wall-clock time from the `00:00:00 UTC` drand round timestamp to submission arrival (`solveMs = receivedAtMs - beaconTimeSec * 1000`). `receivedAtMs` is stamped once the complete `POST /api/submissions` request body (including `signature_hex`) arrives, before D1 reads, parallel hedged drand beacon fetch, and signature verification; pre-beacon arrivals are rejected with HTTP 422 (`pre_beacon_arrival`) rather than clamped to 0, while `verifiedAtMs` records the post-verification instant.",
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
    "- **Canonical Vault message:** `ecdlp.live|v1|special|<slug>|<handle>` (or `ecdlp.live|v1|special|<slug>|<handle>|<binding>` when optional `binding` is supplied; domain-separated so it cannot be replayed on Bitcoin, TLS, DNSSEC, SSH, or drand).",
    "- **Offline validation gate:** Every Vault submission returns `202 Accepted` (`status: \"pending_validation\"`) with a locked receipt timestamp and private `receiptToken`. Public state shows only an anonymous `Pending validation` indicator (canary upright, banner off, signature private) until confirmed offline via `scripts/independent-verify-bundle.py`.",
    "",
    "## Disclosure & Privacy Properties (`ecdlp.live-v1` Clause 9)",
    "",
    `- **Zero-network in-browser verifier:** \`${origin}/protocol#verify-bundle\` verifies full daily bundles, Vault bundles, and minimal offline bundles (\`schema\`, \`drand.{round,randomnessHex,signatureHex}\`, \`curve.id\`, \`proof.{handle,binding?,signatureHex}\`) completely locally (BLS12-381 pairing + RFC 9380 derivation + canonical signature check + Clause 10 SEAL/MTL checks) with 0 network requests.`,
    "- **Direct offline verification:** Because every daily key `Q` is fixed by the public `drand quicknet` beacon and RFC 9380 derivation (§3), a signer can sign offline and pass the minimal JSON bundle directly to any verifier without contacting `ecdlp.live`.",
    "",
    "## Ordered Transparency Log (`ecdlp.live-v1` Clause 10, Beta)",
    "",
    `- **Status: Beta.** Bucket cadence, wire fields, and log signing keys may evolve during beta; downloaded proof bundles remain self-contained and verifiable offline. Browse live checkpoints and curve buckets at \`${origin}/log\`.`,
    "- **Bucketized SEAL Public Snapshots:** Every accepted submission (`201` immediate, `202` quarantine, or quarantine approval) appends a fixed `129`-byte record to its ordered per-contest bucket (`curve:<YYYY-MM-DD>:<curve_id>` or `vault:<slug>`). Bucket runs fold via unkeyed `HKDF-SHA384` and `SHA-384` (`draft-sullivan-seal-concrete-01` §5.3, §5.3.1, §6.3; `256`-leaf sub-epochs above `256` leaves) into `day_head(d)`, `vault_head`, and `pub_snapshot`, enabling two-read `#1` rank proofs and zero-leaf `Unbroken` (`m_b = 0`) proofs.",
    "- **Curve-Bucket Salted Quarantine Commitments:** On `HTTP 202`, the server samples a uniform `32`-byte randomizer `rand_32B` (returned privately in `receipt.quarantineLog.openingRandomizerHex` and authenticated `GET /api/pending-status/<token>`) and logs only a blinded `0x02` commitment leaf `C = SHA-256(\"ecdlp.live:quarantine-commit:v1:\" || rand_32B || UTF8(digest_input))` inside the target curve's or Vault key's bucket, hiding handle, signature, and `binding` against offline guessing (`draft-sullivan-cfrg-raae-04` §4.7.3) while allowing unilateral opening against the sealed checkpoint. Upon approval, the disclosed `0x01` leaf links back to `(q_idx, C)`.",
    "- **Adaptive Tapered Time Buckets & MTL Mode (`ML-DSA-65-MTL-SHAKE-192`):** Checkpoints seal on a `98`-slot/day UTC schedule (`3s` for `00:00-00:02`, `30s` for `00:02-00:15`, `5m` for `00:15-01:00`, `1h` for `01:00-24:00`; empty windows skipped) into an append-only **Merkle Tree Ladder (MTL) Mode** log (`draft-harvey-cfrg-mtl-mode-09`, `n = 24 B`, `cSHAKE256`, `ML-DSA-65` Signed Ladder, Condensed `<= 460 B` proofs with §6.8 backward compatibility). Each checkpoint embeds a verified `drand quicknet` round (`not-before`) and accepts optional externally signed timestamp attestations (`not-after`).",
    "",
    "## Public REST API",
    "",
    "- `GET /api/health`: Service version, current UTC date, and daily drand round.",
    `- \`GET /api/overview?date=YYYY-MM-DD\`: Daily overview of all ${activeCurves.length} active curves${auxCurves.length > 0 ? ` (including \`auxiliary: true\` flag on the ${auxCurves.length} auxiliary ${auxCurves.length === 1 ? "curve" : "curves"})` : ""}, verified drand beacon, and canary breach status.`,
    "- `GET /api/leaderboard?scope=daily|alltime&curve=all|<curveId>&track=prime|pairing&date=YYYY-MM-DD`: Tiered verified proof ledger.",
    "- `GET /api/curve/:curveId?date=YYYY-MM-DD`: Detailed curve challenge, domain parameters (`parametersHex`), `rfc9380` suite parameters, derived public key, daily and all-time proofs, and 30-day history.",
    "- `GET /api/history?end=YYYY-MM-DD&days=N`: Verifiable drand quicknet beacon + derived key archive.",
    "- `GET /api/hall-of-fame`: Fastest verified breaks per curve and top solvers.",
    "- `GET /api/proof/:id/bundle`: Self-contained offline verification bundle JSON (drand BLS12-381 beacon, RFC 9380 metadata, public key `Q`, canonical proof).",
    `- \`POST /api/verify\`: Stateless ${activeCurves.length}-curve signature verifier (\`{ curve_id, round, handle, signature_hex, binding?, public_key_hex? }\`).`,
    "- `POST /api/submissions`: Submit a verified break (`{ curve_id, round, handle, signature_hex, binding?, public_key_hex?, compute_ms? }`). Returns `201` for `<2^60` curves or `202 pending_validation` with locked timestamp + private `receiptToken` for `>=2^60` / production canaries.",
    "- `GET /api/special`, `GET /api/special/:slug`, `POST /api/special/:slug/verify`, `POST /api/special/:slug/submissions`, `GET /api/special/proof/:id/bundle`: The Vault (Famous Public Keys) API.",
    "- `GET /api/pending-status/:token`: Private submitter status lookup for a quarantined submission receipt (`Cache-Control: no-store`), including `quarantineLog` opening commitment metadata.",
    "- `GET /api/tlog/status`, `GET /api/tlog/landmarks`, `GET /api/tlog/ladder`, `GET /api/tlog/ladder/:index`, `GET /api/tlog/bucket/curve/:utcDate/:curveId`, `GET /api/tlog/bucket/vault/:slug`, `POST /api/tlog/landmark/:index/timestamp`: Ordered Transparency Log (Clause 10, beta) signed time-bucket checkpoints, two-read Bucketized SEAL proofs, and optional external timestamp attestations.",
    "",
    "## Native Solver & Offline Verifier CLI (`ecdlp-solver`)",
    "",
    `- **Prebuilt executables (macOS arm64/x64, static Linux x64/arm64, Windows x64 + \`SHA256SUMS.txt\` & SLSA provenance):** https://github.com/grittygrease/ecdlp.live/releases/tag/v${packageJson.version}`,
    "",
    "```bash",
    "# Download prebuilt binary (example: macOS Apple Silicon)",
    `curl -fsSL https://github.com/grittygrease/ecdlp.live/releases/download/v${packageJson.version}/ecdlp-solver-darwin-arm64.tar.gz | tar -xz`,
    `./ecdlp-solver solve --curve ecdlp-52 --handle example_solver --submit ${origin}`,
    "./ecdlp-solver verify --bundle ecdlp-proof-1-ecdlp-36-example_solver.json",
    "",
    "# Or compile from source via Cargo",
    `cargo install --git https://github.com/grittygrease/ecdlp.live.git --tag v${packageJson.version} --locked ecdlp-solver`,
    "```",
    "",
  ];

  return lines.join("\n");
}
