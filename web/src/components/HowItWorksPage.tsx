import { Fragment, useEffect, useState, type CSSProperties } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import { ArrowLeft, ArrowRight, ChevronDown, ExternalLink } from "@/components/icons";
import { CopyButton } from "@/components/CopyButton";
import { CurveGlyph } from "@/components/CurveGlyph";
import { OfflineBundleVerifier } from "@/components/OfflineBundleVerifier";
import { ProductionUseLineRule } from "@/components/ProductionUseLineRule";
import { isStagingEnvironment } from "@/components/StagingBanner";
import { Pow2, Sub, Sup } from "@/components/MathText";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/format";
import { CURVE_PRESENTATION } from "@/lib/humanCopy";
import {
  buildActiveCurveRegistryJson,
  buildPlainTextProtocolSpec,
  getFullCurveDomainSpec,
  PROTOCOL_GOLDEN_VECTORS,
  SPEC_BEACON_ALGO,
  SPEC_BUNDLE_SCHEMA,
  SPEC_H2C_FOURQ_ALGO,
  SPEC_H2C_PIPELINE,
  SPEC_H2C_SSWU_ALGO,
  SPEC_H2C_SVDW_ALGO,
  SPEC_TLOG_MTL_ALGO,
  SPEC_TLOG_SEAL_ALGO,
  SPEC_VERIFY_ECDSA_ALGO,
  SPEC_VERIFY_EDDSA_ALGO,
  SPEC_VERIFY_FOURQ_ALGO,
} from "@/lib/protocolSpec";
import { TLOG_TAPERED_PHASES } from "@worker/transparencyLog";
import { useCopyFeedback } from "@/lib/useCopyFeedback";
import {
  BINDING_MAX_LEN,
  CLIENT_META_MAX_LEN,
  dailyAnchorForDate,
  DRAND_QUICKNET,
  getActiveCurves,
  getActivePairingCurves,
  getActivePrimeCurves,
  H2C_DERIVATION_VERSION,
  isBelowProductionLine,
  isCurveActiveOnDate,
  OFFLINE_VALIDATION_MIN_SECURITY_BITS,
  RFC9380_SPECS,
  todayUtcDate,
} from "@worker/curves";
import { SPECIAL_KEYS } from "@worker/specialKeys";

export type HowItWorksTab = "explanation" | "protocol" | "api";

interface HowItWorksPageProps {
  initialTab?: HowItWorksTab;
}

interface ApiEndpointDoc {
  method: "GET" | "POST";
  path: string;
  body?: string;
  summary: string;
}

function resolveTab(
  pathname: string,
  search: string,
  hash: string,
  initialTab?: HowItWorksTab
): HowItWorksTab {
  const normPath = pathname.replace(/\/+$/, "").toLowerCase();
  const params = new URLSearchParams(search);
  const tabParam = params.get("tab")?.trim().toLowerCase();
  if (tabParam === "protocol" || tabParam === "spec") return "protocol";
  if (tabParam === "api") return "api";
  if (tabParam === "explanation" || tabParam === "overview") return "explanation";

  const cleanHash = hash.replace(/^#/, "").toLowerCase();
  if (
    cleanHash === "protocol" ||
    cleanHash === "spec" ||
    cleanHash.startsWith("spec-") ||
    cleanHash === "verify-bundle"
  ) {
    return "protocol";
  }
  if (cleanHash === "api" || cleanHash.startsWith("api-")) {
    return "api";
  }

  if (normPath === "/protocol" || normPath === "/spec") return "protocol";
  return initialTab ?? "explanation";
}

function CopyTextButton({
  copyKey,
  copiedKey,
  onCopy,
  label = "Copy",
  className,
}: {
  copyKey: string;
  copiedKey: string | null;
  onCopy: () => void;
  label?: string;
  className?: string;
}) {
  return (
    <CopyButton
      copied={copiedKey === copyKey}
      onClick={onCopy}
      label={label}
      className={cn("px-2", className)}
    />
  );
}

function EndpointList({ endpoints }: { endpoints: readonly ApiEndpointDoc[] }) {
  return (
    <ul className="divide-y divide-ink/12 border-t border-t-ink/24 border-b border-b-ink/12 bg-paper-lift/65">
      {endpoints.map((ep) => (
        <li key={`${ep.method}:${ep.path}`} className="px-3.5 sm:px-4 py-3 space-y-1">
          <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5 font-mono text-xs">
            <span
              className={
                ep.method === "POST"
                  ? "font-semibold text-oxblood shrink-0"
                  : "font-semibold text-moss shrink-0"
              }
            >
              {ep.method}
            </span>
            <span className="text-ink [overflow-wrap:anywhere]">{ep.path}</span>
            {ep.body && (
              <span className="text-ink-subtle text-xs [overflow-wrap:anywhere]">
                {ep.body}
              </span>
            )}
          </div>
          <p className="text-xs text-ink-subtle leading-relaxed">{ep.summary}</p>
        </li>
      ))}
    </ul>
  );
}

export function HowItWorksPage({ initialTab }: HowItWorksPageProps) {
  const location = useLocation();
  const navigate = useNavigate();
  const { copiedKey, copy } = useCopyFeedback(1600);
  const [suitesOpen, setSuitesOpen] = useState(false);
  const [customParamsOpen, setCustomParamsOpen] = useState(false);
  const allTablesOpen = suitesOpen && customParamsOpen;

  const activeTab = resolveTab(location.pathname, location.search, location.hash, initialTab);

  // Scroll to deep spec/API anchor if provided in hash (e.g. /protocol#spec-6)
  useEffect(() => {
    const cleanHash = location.hash.replace(/^#/, "");
    if (!cleanHash || cleanHash === "protocol" || cleanHash === "api") return;
    const timer = window.setTimeout(() => {
      document.getElementById(cleanHash)?.scrollIntoView({ behavior: "smooth" });
    }, 60);
    return () => window.clearTimeout(timer);
  }, [location.hash, activeTab]);

  const today = todayUtcDate();
  const includeScheduled = isStagingEnvironment();
  const activeCurves = getActiveCurves(today, includeScheduled);
  const activePrimeCurves = getActivePrimeCurves(today, includeScheduled);
  const activePairingCurves = getActivePairingCurves(today, includeScheduled);

  const hasFourQ = isCurveActiveOnDate("fourq", today, includeScheduled);
  const hasCurve125 = isCurveActiveOnDate("curve125", today, includeScheduled);
  const hasEd448 = isCurveActiveOnDate("ed448", today, includeScheduled);
  const hasP521 = isCurveActiveOnDate("p521", today, includeScheduled);
  const hasBls24509 = isCurveActiveOnDate("bls24-509", today, includeScheduled);
  const hasSs512 = isCurveActiveOnDate("ss-512", today, includeScheduled);
  const sha512EcdsaList = [
    ...(hasP521 ? ["P-521"] : []),
    ...(hasBls24509 ? ["BLS24-509"] : []),
    ...(hasSs512 ? ["SS-512"] : []),
  ];

  const weierstrassCount = activeCurves.filter(
    (c) => c.id !== "ed25519" && c.id !== "ed448" && c.id !== "fourq"
  ).length;
  const todayRound = dailyAnchorForDate(today).round;

  const activeDerivationVectors = PROTOCOL_GOLDEN_VECTORS.derivationRound.curves.filter((v) =>
    isCurveActiveOnDate(v.curveId, today, includeScheduled)
  );
  const activeSigningVectors = PROTOCOL_GOLDEN_VECTORS.signing.filter((v) =>
    isCurveActiveOnDate(v.curveId, today, includeScheduled)
  );

  const wireFormatRows: ReadonlyArray<{ label: string; spec: string }> = [
    {
      label: `Weierstrass public keys (${weierstrassCount} curves)`,
      spec: `SEC 1 v2.0 compressed 02/03 || I2OSP(x, coordBytes) (length 1 + coordBytes, BE); uncompressed 04 || X || Y accepted on input. bls12-381 additionally accepts 48B IETF/Zcash compressed G1 points on input and normalizes to 49B SEC 1.${hasCurve125 ? " Curve125 also publishes Montgomery u = X - 163634/3 mod p (16B BE)." : ""}`,
    },
    {
      label: hasFourQ
        ? "Edwards & Q-curve public keys"
        : "Edwards public keys",
      spec: hasFourQ
        ? "32B Ed25519 or 57B Ed448 LE compressed y + sign bit (RFC 8032; birational X25519/X448 u also published); FourQ 32B FourQlib LE16(y0) || LE16(y1) (y0, y1 < 2^127 - 1, bit 127 = 0, bit 255 = bit 126 of x0 else x1)."
        : hasEd448
          ? "32B Ed25519 or 57B Ed448 LE compressed y + sign bit (RFC 8032; birational X25519/X448 u also published)."
          : "32B Ed25519 LE compressed y + sign bit (RFC 8032; birational X25519 u also published).",
    },
    {
      label: `ECDSA signatures (${weierstrassCount} curves)`,
      spec: "Fixed-width IEEE P1363 I2OSP(r, scalarBytes) || I2OSP(s, scalarBytes) (2 * scalarBytes, BE). Note scalarBytes != coordBytes on p160 (21 vs 20), cp3-240 (15 vs 30), bls12-184 (16 vs 23), bls12-256 (22 vs 32), bls12-381 (32 vs 48), and bls24-509 (52 vs 64). ASN.1 DER MUST be rejected. Low-s 1 <= s <= floor(n / 2). Random or RFC 6979 nonces accepted.",
    },
    {
      label: hasFourQ ? "EdDSA & SchnorrQ signatures" : "EdDSA signatures",
      spec: hasFourQ
        ? "64B Ed25519 or 114B PureEd448 strict RFC 8032 (R || S, LE); 64B FourQ SchnorrQ (32B canonical R || 32B LE S, 0 <= S < N)."
        : hasEd448
          ? "64B Ed25519 or 114B PureEd448 strict RFC 8032 (R || S, LE)."
          : "64B Ed25519 strict RFC 8032 (R || S, LE).",
    },
    {
      label: "Hex encoding",
      spec: "Even-length ASCII hex ^(?:0x)?[0-9a-fA-F\\s:]+$, max 512 chars. Strips whitespace, colons, and 0x; stored lowercase.",
    },
  ];

  const digestRows: ReadonlyArray<{ scope: string; digest: string }> = [
    {
      scope: "Daily challenge message",
      digest:
        "ecdlp.live|v1|<curve_id>|<round>|<handle> (or ecdlp.live|v1|<curve_id>|<round>|<handle>|<binding> when optional binding is supplied; UTF-8)",
    },
    {
      scope: "The Vault message",
      digest:
        "ecdlp.live|v1|special|<slug>|<handle> (or ecdlp.live|v1|special|<slug>|<handle>|<binding> when optional binding is supplied; UTF-8)",
    },
    {
      scope: "ECDSA hash",
      digest: `SHA-256 (P-384: SHA-384${sha512EcdsaList.length > 0 ? `; ${sha512EcdsaList.join(", ")}: SHA-512` : ""}). Per FIPS 186-4 bits2int, truncate leftmost bitlen(n) bits when digest_bits > bitlen(n); when digest_bits <= bitlen(n) (e.g. SHA-512 on 521-bit P-521), use the full digest integer OS2IP(H(msg)) mod n without truncation.`,
    },
    {
      scope: hasFourQ ? "EdDSA & SchnorrQ hash" : "EdDSA hash",
      digest: `Ed25519: SHA-512 (RFC 8032 §5.1.7)${hasEd448 ? "; Ed448: SHAKE256 114B + dom4(0, \"\") (§5.2.7)" : ""}${hasFourQ ? "; FourQ: LE(SHA-512(R || Q || msg)[0..32]) mod N" : ""}.`,
    },
  ];

  const bundleCliSnippet = `# Verify with the open-source Rust CLI
ecdlp-solver verify --bundle ecdlp-proof-2407.json

# Or verify independently with zero shared code (Python stdlib only)
python3 scripts/independent-verify-bundle.py https://ecdlp.live/api/proof/2407/bundle`;

  const bilateralBundleSnippet = `{
  "schema": "ecdlp.live/offline-verification-bundle/v1",
  "drand": {
    "round": 34685812,
    "randomnessHex": "<64-hex-char SHA-256(sig)>",
    "signatureHex": "<96-hex-char BLS12-381 G1 beacon signature>"
  },
  "curve": {
    "id": "bn254"
  },
  "proof": {
    "handle": "example_solver",
    "signatureHex": "<canonical low-s IEEE P1363 / RFC 8032 / SchnorrQ hex>"
  }
}`;

  const readEndpoints: readonly ApiEndpointDoc[] = [
    {
      method: "GET",
      path: "/api/overview?date=YYYY-MM-DD",
      summary: `${activeCurves.length} active curves, drand beacon, records, pending counts, and breach state.`,
    },
    {
      method: "GET",
      path: "/api/leaderboard?scope=daily|alltime&curve=all|<curve_id>&track=prime|pairing&date=YYYY-MM-DD",
      summary:
        "Tiered proof ledger (daily fastest for <=32-bit work: ECDLP-36/52/64, SS-36/52; all proofs above).",
    },
    {
      method: "GET",
      path: "/api/curve/<curve_id>?date=YYYY-MM-DD",
      summary: "Daily public key Q, domain parameters (parametersHex), rfc9380 suite, encodings, proofs, and history.",
    },
    {
      method: "GET",
      path: "/api/history?end=YYYY-MM-DD&days=N",
      summary: "Past UTC challenge days with drand quicknet beacons and derived keys.",
    },
    {
      method: "GET",
      path: "/api/hall-of-fame",
      summary: "Fastest verified breaks per curve across all tracks by elapsed time since 00:00 UTC.",
    },
    {
      method: "GET",
      path: "/api/solver/<handle>?curve=all|<curve_id>&limit=100&offset=0",
      summary: "Per-handle personal bests and chronological verified proof ledger.",
    },
    {
      method: "GET",
      path: "/api/proof/<id>/bundle",
      summary: "Standalone ecdlp.live/offline-verification-bundle/v1 JSON bundle for a daily proof.",
    },
    {
      method: "GET",
      path: "/api/beacon/daily?date=YYYY-MM-DD",
      summary: "Verified drand quicknet anchor beacon for a UTC date.",
    },
    {
      method: "GET",
      path: "/api/beacon/<round>",
      summary: "Verified drand quicknet anchor beacon by round number.",
    },
    {
      method: "GET",
      path: "/api/health",
      summary: "Version, environment, active curve count, UTC date, and current drand round.",
    },
  ];

  const writeEndpoints: readonly ApiEndpointDoc[] = [
    {
      method: "POST",
      path: "/api/verify",
      body: "{ curve_id, round, handle, signature_hex, binding?, public_key_hex? }",
      summary: `Stateless ${activeCurves.length}-curve dry-run verifier against daily or custom public keys.`,
    },
    {
      method: "POST",
      path: "/api/submissions",
      body: "{ curve_id, round, handle, signature_hex, binding?, public_key_hex?, compute_ms?, client_meta? }",
      summary: `Submit a break: publishes immediately (201) below 2^${OFFLINE_VALIDATION_MIN_SECURITY_BITS}; server-timestamps and quarantines (202) at or above 2^${OFFLINE_VALIDATION_MIN_SECURITY_BITS} or below Production Use Line.`,
    },
    {
      method: "GET",
      path: "/api/pending-status/<receipt_token>",
      summary: "Poll quarantine status (pending, approved, rejected) with the HTTP 202 receipt token.",
    },
  ];

  const vaultEndpoints: readonly ApiEndpointDoc[] = [
    {
      method: "GET",
      path: "/api/special",
      summary: `All ${SPECIAL_KEYS.length} Vault public keys with breach and pending-validation counts.`,
    },
    {
      method: "GET",
      path: "/api/special/<slug>",
      summary: "Vault target public key, provenance, encodings, and verified breaks.",
    },
    {
      method: "POST",
      path: "/api/special/<slug>/verify",
      body: "{ handle, signature_hex, binding?, public_key_hex? }",
      summary: "Stateless dry-run verifier for any Vault key or custom test key.",
    },
    {
      method: "POST",
      path: "/api/special/<slug>/submissions",
      body: "{ handle, signature_hex, binding?, public_key_hex?, client_meta? }",
      summary: "Submit a Vault break. Always server-timestamps and quarantines (202) pending offline audit.",
    },
    {
      method: "GET",
      path: "/api/special/proof/<id>/bundle",
      summary: "Standalone offline verification JSON bundle for a published Vault proof.",
    },
  ];

  const tlogEndpoints: readonly ApiEndpointDoc[] = [
    {
      method: "GET",
      path: "/api/tlog/status",
      summary: "Clause 10 (beta) log parameters (ML-DSA-65-MTL-SHAKE-192 public key, 48B SID, 98-slot tapered cadence, latest signed checkpoint).",
    },
    {
      method: "GET",
      path: "/api/tlog/landmarks?limit=30&offset=0",
      summary: "Paginated list of sealed time-bucket checkpoints (newest first) with per-bucket submission counts and snapshot heads.",
    },
    {
      method: "GET",
      path: "/api/tlog/ladder[/<index>]",
      summary: "Signed time-bucket checkpoint (ML-DSA-65 Signed Ladder, Condensed path, SEAL snapshot heads, window entries, and prev/next navigation).",
    },
    {
      method: "GET",
      path: "/api/tlog/bucket/curve/<YYYY-MM-DD>/<curve_id>[?landmark=<index>]",
      summary: "Two-read Bucketized SEAL proof for a daily curve bucket (proves #1 rank, Unbroken m_b=0, or blinded HTTP 202 commitment, with prev/next day navigation).",
    },
    {
      method: "GET",
      path: "/api/tlog/bucket/vault/<slug>[?landmark=<index>]",
      summary: "Two-read Bucketized SEAL proof for a Vault key bucket against a sealed checkpoint.",
    },
    {
      method: "POST",
      path: "/api/tlog/landmark/<index>/timestamp",
      body: "{ server_name, server_public_key_hex, request_packet_hex, response_packet_hex }",
      summary: "Optional permissionless submission of an externally signed timestamp attestation anchoring checkpoint <index>; verified before storage.",
    },
  ];

  const feedEndpoints: readonly ApiEndpointDoc[] = [
    {
      method: "GET",
      path: "/feed.xml",
      summary: "Atom feed of records, daily first solves, >=64-bit breaks, and canary alerts.",
    },
    {
      method: "GET",
      path: "/llms.txt",
      summary: "Concise Markdown index of active curves, The Vault, and API endpoints.",
    },
    {
      method: "GET",
      path: "/llms-full.txt",
      summary: "Complete self-contained Markdown specification synced to active curves.",
    },
  ];

  const statusRows: ReadonlyArray<{ code: string; meaning: string }> = [
    { code: "200 OK", meaning: "Read or stateless /api/verify completed (inspect valid: true|false)." },
    { code: "201 Created", meaning: "Verified and published immediately (<2^60 above Production Use Line)." },
    { code: "202 Accepted", meaning: "Verified and server-timestamped in private quarantine (>=2^60, Production, or Vault). Save receipt.receiptToken and quarantineLog.openingRandomizerHex." },
    { code: "400 Bad Request", meaning: "Malformed JSON, invalid handle/binding/hex/curve_id, non-anchor/future round, or pre-startDate round." },
    { code: "404 Not Found", meaning: "Unknown curve, Vault slug, proof ID, receipt token, or transparency-log Landmark index." },
    { code: "409 Conflict", meaning: "Duplicate handle, duplicate signature, or reused r/R nonce (code: reused_nonce)." },
    { code: "413 Too Large", meaning: "POST body exceeds 4,096 bytes." },
    { code: "422 Unprocessable", meaning: "Pre-beacon arrival (code: pre_beacon_arrival), invalid public_key_hex, key mismatch against Q, or failed cryptographic/low-s/canonical check." },
    { code: "425 Too Early", meaning: "Requested daily drand quicknet anchor round has not been emitted yet (inspect Retry-After)." },
    { code: "429 Rate Limited", meaning: "Exceeded 20 req / 60s on write/verify endpoints (Retry-After: 60)." },
    { code: "503 Unavailable", meaning: "Upstream drand beacon unreachable, OG font assets unavailable, or transparency log sealing unconfigured." },
  ];

  const curlExample = `# 1. Dry-run a signature against a daily challenge key (zero DB writes; replace round with today's anchor from /api/curve/ecdlp-36)
curl -sS -X POST https://ecdlp.live/api/verify \\
  -H 'content-type: application/json' \\
  -d '{
    "curve_id": "ecdlp-36",
    "round": ${todayRound},
    "handle": "example_solver",
    "signature_hex": "<20-hex-char IEEE P1363 low-s r||s>"
  }'

# 2. Submit a verified break (returns 201 Published or 202 pending_validation)
curl -sS -X POST https://ecdlp.live/api/submissions \\
  -H 'content-type: application/json' \\
  -d '{
    "curve_id": "ecdlp-36",
    "round": ${todayRound},
    "handle": "example_solver",
    "signature_hex": "<20-hex-char IEEE P1363 low-s r||s>",
    "compute_ms": 42,
    "client_meta": "my-rho-solver/1.0"
  }'`;

  const tabs: ReadonlyArray<{ id: HowItWorksTab; label: string; to: string }> = [
    { id: "explanation", label: "Explanation", to: "/how-it-works" },
    { id: "protocol", label: "Protocol", to: "/protocol" },
    { id: "api", label: "API", to: "/how-it-works?tab=api" },
  ];

  return (
    <main className="mx-auto w-full max-w-[920px] flex-1 px-5 pt-7 sm:px-8 space-y-10">
      {/* Page header & tasteful 3-tab archival switcher */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 py-1.5 text-ink-secondary hover:text-oxblood transition-colors"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Back to leaderboard</span>
          </Link>
        </div>

        <div className="space-y-1.5">
          <h1 className="font-editorial text-[28px] sm:text-[34px] font-medium tracking-[-0.02em] text-ink leading-[1.08]">
            How it works
          </h1>
          <p className="text-sm text-ink-secondary max-w-[66ch]">
            A plain-English guide to the daily encryption canary, alongside the{" "}
            <code className="font-mono text-xs text-ink">ecdlp.live-v1</code> protocol
            specification and public API.
          </p>
        </div>

        {/* Single-row underline tab bar matching HomePage & HallOfFamePage */}
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2 border-b border-ink/12 pt-1">
          <nav
            role="tablist"
            aria-label="How it works sections"
            className="flex items-center gap-6 sm:gap-7"
          >
            {tabs.map((tab) => {
              const isActive = activeTab === tab.id;
              return (
                <Link
                  key={tab.id}
                  to={tab.to}
                  role="tab"
                  aria-selected={isActive}
                  className={cn(
                    "pb-2.5 -mb-px text-sm transition-colors border-b-2 whitespace-nowrap",
                    isActive
                      ? "border-oxblood text-ink font-semibold"
                      : "border-transparent text-ink-secondary hover:text-ink"
                  )}
                >
                  {tab.label}
                </Link>
              );
            })}
          </nav>

          <div className="hidden sm:flex items-center gap-4 pb-2.5 text-xs text-ink-muted">
            {activeTab === "protocol" && (
              <>
                <CopyTextButton
                  copyKey="full-spec"
                  copiedKey={copiedKey}
                  onCopy={() => copy("full-spec", buildPlainTextProtocolSpec(today, includeScheduled))}
                  label="Copy spec (Markdown)"
                  className="px-0"
                />
                <a
                  href="/llms-full.txt"
                  target="_blank"
                  rel="noreferrer"
                  className="editorial-link inline-flex items-center gap-1 hover:text-ink"
                >
                  <span>llms-full.txt</span>
                  <ExternalLink className="h-3 w-3" />
                </a>
              </>
            )}
            {activeTab === "api" && (
              <>
                <a
                  href="/api/overview"
                  target="_blank"
                  rel="noreferrer"
                  className="editorial-link inline-flex items-center gap-1 text-oxblood"
                >
                  <span>Live /api/overview</span>
                  <ExternalLink className="h-3 w-3" />
                </a>
                <a
                  href="/llms-full.txt"
                  target="_blank"
                  rel="noreferrer"
                  className="editorial-link inline-flex items-center gap-1 hover:text-ink"
                >
                  <span>llms-full.txt</span>
                  <ExternalLink className="h-3 w-3" />
                </a>
              </>
            )}
          </div>
        </div>
      </section>

      {/* ===================================================================== */}
      {/* TAB 1: EXPLANATION                                                    */}
      {/* ===================================================================== */}
      {activeTab === "explanation" && (
        <div role="tabpanel" className="space-y-11">
          {/* Section 1: What the site is and why it exists, alongside the perched canary */}
          <section
            id="overview"
            className="grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_224px] gap-8 md:gap-10 items-start scroll-mt-20"
          >
            <div className="order-2 md:order-1 space-y-4 max-w-[62ch] text-sm leading-[1.75] text-ink-body">
              <h2 className="font-editorial text-[22px] font-medium tracking-[-0.015em] text-ink leading-tight">
                What ecdlp.live measures
              </h2>

              <p>
                Most HTTPS websites, SSH logins, and Bitcoin or Ethereum transactions rely on a
                one-way mathematical lock. Turning a secret number into a public key takes a
                fraction of a millisecond. Working backward from the public key to the secret is
                the elliptic curve discrete logarithm problem (ECDLP). Modern security bets that
                this reverse trip is impossible at real-world key sizes.
              </p>

              <p>
                Nobody can prove how close attackers or future quantum computers really are to
                breaking those locks. So{" "}
                <span className="font-medium text-ink">ecdlp.live</span> tests the assumption out
                in the open every day. Think of it as a daily canary in the coal mine for modern
                encryption.
              </p>

              <p>
                Each midnight UTC, the site publishes {activeCurves.length} fresh public keys
                arranged from easiest to hardest. Each key lives on a specific elliptic curve, a
                mathematical setup with its own key size and rules. The list starts with tiny toy
                keys your own web browser can crack in under a second and runs down to the exact
                curves guarding HTTPS and Bitcoin today (
                <code className="font-mono text-xs text-ink">P-256</code> and{" "}
                <code className="font-mono text-xs text-ink">secp256k1</code>). It also tracks
                specialized{" "}
                <Link to="/pairings" className="editorial-link text-oxblood">
                  pairing-friendly curves
                </Link>{" "}
                used in digital privacy proofs and newer blockchains, whose extra mathematical
                structure gives attackers different angles to test.
              </p>
            </div>

            <figure className="order-1 md:order-2 md:sticky md:top-24 flex flex-col items-center md:pt-4">
              <div className="relative w-[184px] h-[184px] md:w-[216px] md:h-[216px] select-none">
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-[4px] top-[80.2%] -translate-y-1/2 h-[1.65px] rounded-full"
                  style={{
                    background:
                      "linear-gradient(90deg, transparent 0%, var(--accent-prod-line) 16%, var(--accent-prod-line) 84%, transparent 100%)",
                  }}
                />
                <span className="finch-perched relative block mx-auto w-[92%] h-[92%]">
                  <img
                    src="/canary-finch.png"
                    width={196}
                    height={193}
                    alt="Watchful crimson finch perched on the tapered Production Use Line"
                    className="finch-day-img w-full h-full object-contain pointer-events-none"
                  />
                  <img
                    src="/canary-finch-night.png"
                    width={196}
                    height={193}
                    alt="Watchful crimson finch perched on the tapered Production Use Line"
                    className="finch-night-img w-full h-full object-contain pointer-events-none"
                  />
                </span>
              </div>
            </figure>
          </section>

          {/* Section 2: Three-step open-paper lifecycle + trust guarantees in one place */}
          <section id="lifecycle" className="space-y-4 scroll-mt-20">
            <h2 className="font-editorial text-[22px] font-medium tracking-[-0.015em] text-ink leading-tight">
              How a daily drop works
            </h2>

            <ol className="border-y border-ink/12 py-5 grid grid-cols-1 sm:grid-cols-3 gap-6 sm:gap-7">
              <li className="space-y-1.5">
                <div className="flex items-baseline gap-2">
                  <span className="font-mono text-xs text-oxblood tabular">01</span>
                  <h3 className="font-editorial italic text-base font-medium text-ink">
                    Unpredictable midnight keys
                  </h3>
                </div>
                <p className="text-sm leading-[1.68] text-ink-body">
                  At midnight UTC, an independent public randomness network (drand) broadcasts a
                  fresh, unpredictable number. Today&apos;s puzzle keys are built straight from it,
                  so nobody, not even the site&apos;s operators, ever starts with or knows the
                  secret number behind a key.
                </p>
              </li>

              <li className="space-y-1.5">
                <div className="flex items-baseline gap-2">
                  <span className="font-mono text-xs text-oxblood tabular">02</span>
                  <h3 className="font-editorial italic text-base font-medium text-ink">
                    Recover and sign
                  </h3>
                </div>
                <p className="text-sm leading-[1.68] text-ink-body">
                  Just as a Bitcoin owner signs a transaction, a solver who finds a key&apos;s
                  secret number uses it to digitally sign their own username. Anyone can check that
                  signature against the public key, blocking credit theft while keeping the secret
                  and the solving method private.
                </p>
              </li>

              <li className="space-y-1.5">
                <div className="flex items-baseline gap-2">
                  <span className="font-mono text-xs text-oxblood tabular">03</span>
                  <h3 className="font-editorial italic text-base font-medium text-ink">
                    Verify independently
                  </h3>
                </div>
                <p className="text-sm leading-[1.68] text-ink-body">
                  Your browser fetches the day&apos;s randomness on its own and rebuilds every
                  puzzle key on your device, confirming the site did not rig the drop. Anyone can
                  also download a published proof and check the math offline, without trusting this
                  site.
                </p>
              </li>
            </ol>
          </section>

          {/* Section 3: The Production Use Line, the canary, and The Vault */}
          <section id="canary" className="space-y-4 scroll-mt-20">
            <h2 className="font-editorial text-[22px] font-medium tracking-[-0.015em] text-ink leading-tight">
              The Production Use Line and the canary
            </h2>

            <div className="max-w-[62ch] space-y-4 text-sm leading-[1.75] text-ink-body">
              <p>
                A crimson line divides the ladder in two. Above it sit warm-up toys, research
                stepping stones, and retired curves from the 1990s that solvers actively race to
                crack. Below it sit the curves guarding live internet infrastructure.
              </p>

              <p>
                Perched on that line is a crimson canary. As long as every production curve stays
                unbroken, the bird remains upright. If anyone ever submits a verified break below
                the line, the canary flips upside down across the site.
              </p>

              <p>
                Alongside the rotating daily puzzles,{" "}
                <Link to="/vault" className="editorial-link text-oxblood">
                  The Vault
                </Link>{" "}
                watches {SPECIAL_KEYS.length} famous real-world public keys that never change. They
                include the key in Bitcoin&apos;s Genesis Block, keys behind major web root
                certificates, and a foundational key from Ethereum&apos;s public setup ceremony.
              </p>
            </div>
          </section>

          {/* Section 4: High-stakes handling + honest interpretation of results */}
          <section id="fairness" className="border-t border-ink/12 pt-8 space-y-8 scroll-mt-20">
            <div className="space-y-4 max-w-[62ch] text-sm leading-[1.75] text-ink-body">
              <h2 className="font-editorial text-[22px] font-medium tracking-[-0.015em] text-ink leading-tight">
                How high-stakes breaks are handled
              </h2>

              <p>
                Easy puzzles appear on the leaderboard right away. Claims on high-difficulty
                curves, anything below the Production Use Line, and all keys in{" "}
                <Link to="/vault" className="editorial-link text-oxblood">
                  The Vault
                </Link>{" "}
                are timestamped on arrival. They remain private during an independent check before
                the result is published or the canary flips.
              </p>

              <p>
                Solvers who prefer not to contact our server at all can generate a small,
                self-contained proof file and pass it straight to any third party for{" "}
                <Link to="/protocol#spec-9" className="editorial-link text-oxblood">
                  direct offline verification
                </Link>
                .
              </p>
            </div>

            <div className="space-y-3.5 max-w-[62ch] text-sm leading-[1.75] text-ink-body">
              <h2 className="font-editorial text-[22px] font-medium tracking-[-0.015em] text-ink leading-tight">
                What results do and do not prove
              </h2>

              <p>
                A verified solve is a concrete speed record. It proves someone cracked a fresh key
                on a curve of that size in that elapsed time, whether through faster hardware,
                reusable advance work built for that curve, or a sharper algorithm.
              </p>

              <p>
                An unbroken curve is not a proof of safety. Silence only means nobody has publicly
                submitted a break yet.
              </p>
            </div>
          </section>

          {/* Section 5: Calm 3-door signposting for different kinds of visitors */}
          <section
            aria-label="Where to go next"
            className="border-t border-ink/12 pt-7 grid grid-cols-1 sm:grid-cols-3 gap-6 text-sm"
          >
            <div className="space-y-1.5">
              <Link
                to="/curve/ecdlp-36"
                className="inline-flex items-center gap-1.5 font-editorial italic text-base font-medium text-oxblood hover:underline underline-offset-4"
              >
                <span>Try a toy curve</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
              <p className="text-xs leading-relaxed text-ink-muted">
                Watch your own browser crack today&apos;s smallest 36-bit toy key (ECDLP-36) live
                in under a second.
              </p>
            </div>

            <div className="space-y-1.5">
              <Link
                to="/algorithms"
                className="inline-flex items-center gap-1.5 font-editorial italic text-base font-medium text-oxblood hover:underline underline-offset-4"
              >
                <span>See how breaking works</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
              <p className="text-xs leading-relaxed text-ink-muted">
                Walk through elliptic curve math and key-recovery algorithms interactively on the
                Algorithms page.
              </p>
            </div>

            <div className="space-y-1.5">
              <Link
                to="/protocol"
                className="inline-flex items-center gap-1.5 font-editorial italic text-base font-medium text-oxblood hover:underline underline-offset-4"
              >
                <span>Read the full spec</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
              <p className="text-xs leading-relaxed text-ink-muted">
                Find exact curve equations, byte layouts, offline verification, and test vectors in
                the Protocol and API tabs.
              </p>
            </div>
          </section>
        </div>
      )}

      {/* ===================================================================== */}
      {/* TAB 2: FORMAL PROTOCOL SPECIFICATION (ecdlp.live-v1)                  */}
      {/* ===================================================================== */}
      {activeTab === "protocol" && (
        <article role="tabpanel" id="protocol" className="space-y-10 scroll-mt-20">
          {/* Formal specification masthead & metadata strip */}
          <header className="space-y-4">
            <div className="flex flex-wrap items-baseline justify-between gap-3">
              <h2 className="font-editorial text-[22px] font-medium tracking-[-0.015em] text-ink leading-tight">
                ecdlp.live Protocol Specification{" "}
                <span className="italic font-normal text-oxblood">v1</span>
              </h2>
              <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1 sm:hidden text-xs text-ink-muted">
                <CopyTextButton
                  copyKey="full-spec-mobile"
                  copiedKey={copiedKey}
                  onCopy={() => copy("full-spec-mobile", buildPlainTextProtocolSpec(today, includeScheduled))}
                  label="Copy Markdown"
                  className="px-0"
                />
                <CopyTextButton
                  copyKey="registry-json-mobile"
                  copiedKey={copiedKey}
                  onCopy={() => copy("registry-json-mobile", buildActiveCurveRegistryJson(today, includeScheduled))}
                  label="Copy JSON"
                  className="px-0"
                />
                <a
                  href="/llms-full.txt"
                  target="_blank"
                  rel="noreferrer"
                  className="editorial-link inline-flex items-center gap-1 hover:text-ink"
                >
                  <span>llms-full.txt</span>
                  <ExternalLink className="h-3 w-3" />
                </a>
              </div>
            </div>

            <p className="max-w-[66ch] text-sm leading-[1.68] text-ink-body">
              Self-contained normative specification for{" "}
              <span className="font-medium text-ink">ecdlp.live-v1</span>: drand quicknet
              verification, RFC 9380 key derivation across all {activeCurves.length} curves,
              complete domain parameters (including generators), canonical signing payloads, strict
              verification algorithms, quarantine, offline bundles, disclosure and privacy
              properties, ordered transparency log commitments, and golden test vectors.
            </p>

            {/* Open-paper archival spec metadata strip */}
            <dl className="border-y border-ink/12 py-3 grid grid-cols-2 sm:grid-cols-4 gap-x-5 gap-y-2.5 text-xs">
              <div className="min-w-0">
                <dt className="text-[11px] text-ink-muted">Specification ID</dt>
                <dd className="font-mono text-ink mt-0.5">ecdlp.live-v1</dd>
              </div>
              <div className="min-w-0">
                <dt className="text-[11px] text-ink-muted">Derivation version</dt>
                <dd className="font-mono text-ink mt-0.5">{H2C_DERIVATION_VERSION}</dd>
              </div>
              <div className="min-w-0">
                <dt className="text-[11px] text-ink-muted">Entropy beacon</dt>
                <dd className="font-mono text-ink mt-0.5">drand quicknet</dd>
              </div>
              <div className="min-w-0">
                <dt className="text-[11px] text-ink-muted">Active registry</dt>
                <dd className="font-mono text-ink mt-0.5 tabular">
                  {activeCurves.length} curves · {SPECIAL_KEYS.length} Vault
                </dd>
              </div>
            </dl>

            {/* Compact in-page clause directory */}
            <nav
              aria-label="Specification clauses"
              className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-ink-secondary"
            >
              <a href="#spec-1" className="editorial-link hover:text-oxblood">
                1. Conventions
              </a>
              <a href="#spec-2" className="editorial-link hover:text-oxblood">
                2. Beacon
              </a>
              <a href="#spec-3" className="editorial-link hover:text-oxblood">
                3. Key derivation &amp; parameters
              </a>
              <a href="#spec-4" className="editorial-link hover:text-oxblood">
                4. Messages
              </a>
              <a href="#spec-5" className="editorial-link hover:text-oxblood">
                5. Wire formats
              </a>
              <a href="#spec-6" className="editorial-link hover:text-oxblood">
                6. Verification
              </a>
              <a href="#spec-7" className="editorial-link hover:text-oxblood">
                7. Lifecycle
              </a>
              <a href="#spec-8" className="editorial-link hover:text-oxblood">
                8. Proof bundle
              </a>
              <a href="#spec-9" className="editorial-link hover:text-oxblood">
                9. Disclosure and privacy properties
              </a>
              <a href="#spec-10" className="editorial-link hover:text-oxblood">
                10. Transparency log (beta)
              </a>
              <a href="#spec-11" className="editorial-link hover:text-oxblood">
                11. Test vectors
              </a>
            </nav>
          </header>

          {/* Clause 1: Scope, Notation, and Identifiers */}
          <section id="spec-1" className="border-t border-ink/12 pt-6 space-y-3.5 scroll-mt-20">
            <h3 className="font-editorial text-[22px] font-medium tracking-[-0.015em] text-ink">
              1. Scope, notation, and identifiers
            </h3>
            <p className="max-w-[66ch] text-sm leading-[1.68] text-ink-body">
              The key words <span className="font-medium text-ink">MUST</span>,{" "}
              <span className="font-medium text-ink">MUST NOT</span>,{" "}
              <span className="font-medium text-ink">SHOULD</span>, and{" "}
              <span className="font-medium text-ink">MAY</span> are interpreted as described in RFC
              2119. This specification defines every primitive, domain parameter, byte layout, and
              rejection rule required to implement an independent solver, verifier, or offline
              auditor across all {activeCurves.length} curves and {SPECIAL_KEYS.length} Vault keys.
            </p>
            <div className="sm:overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs border-t border-t-ink/24 border-b border-b-ink/12">
                <tbody className="divide-y divide-ink/12">
                  <tr className="block sm:table-row align-top py-2 sm:py-0">
                    <th scope="row" className="block sm:table-cell sm:py-2 sm:pr-4 font-mono font-medium text-ink sm:w-[210px]">
                      Primitives &amp; endianness
                    </th>
                    <td className="block sm:table-cell pt-0.5 sm:py-2 text-ink-body leading-relaxed">
                      <code className="font-mono text-ink">||</code> is byte concatenation.{" "}
                      <code className="font-mono text-ink">I2OSP(x, k)</code> /{" "}
                      <code className="font-mono text-ink">OS2IP(B)</code> are big-endian unsigned
                      encodings (RFC 8017); <code className="font-mono text-ink">LE(x, k)</code> /{" "}
                      <code className="font-mono text-ink">LE_int(B)</code> are little-endian.{" "}
                      <code className="font-mono text-ink">u32_be</code> and{" "}
                      <code className="font-mono text-ink">u64_be</code> are fixed-width big-endian
                      integers. <code className="font-mono text-ink">bitlen(n)</code> is{" "}
                      <code className="font-mono text-ink">floor(log2(n)) + 1</code>. Short-Weierstrass
                      SEC 1 points and IEEE P1363 ECDSA signatures use big-endian; RFC 8032 Ed25519
                      {hasEd448 ? "/Ed448" : ""}
                      {hasFourQ ? " and FourQlib" : ""} use little-endian.
                    </td>
                  </tr>
                  <tr className="block sm:table-row align-top py-2 sm:py-0">
                    <th scope="row" className="block sm:table-cell sm:py-2 sm:pr-4 font-mono font-medium text-ink">
                      handle
                    </th>
                    <td className="block sm:table-cell pt-0.5 sm:py-2 text-ink-body leading-relaxed">
                      MUST match{" "}
                      <code className="font-mono text-ink">^[A-Za-z0-9_]{"{1,15}"}$</code> after
                      ASCII trim. Case-preserving with exact-match deduplication. Public write
                      endpoints reject severe slurs with HTTP 400.
                    </td>
                  </tr>
                  <tr className="block sm:table-row align-top py-2 sm:py-0">
                    <th scope="row" className="block sm:table-cell sm:py-2 sm:pr-4 font-mono font-medium text-ink">
                      binding (optional)
                    </th>
                    <td className="block sm:table-cell pt-0.5 sm:py-2 text-ink-body leading-relaxed">
                      When supplied and non-empty, MUST match{" "}
                      <code className="font-mono text-ink">
                        ^[A-Za-z0-9_-]{"{"}1,{BINDING_MAX_LEN}{"}"}$
                      </code>{" "}
                      after ASCII trim (case-preserving; up to 1,024 bits in hex or 1,536 bits in
                      base64url). Omitting <code className="font-mono text-ink">binding</code> keeps
                      the 5-field canonical message.
                    </td>
                  </tr>
                  <tr className="block sm:table-row align-top py-2 sm:py-0">
                    <th scope="row" className="block sm:table-cell sm:py-2 sm:pr-4 font-mono font-medium text-ink">
                      client_meta (optional)
                    </th>
                    <td className="block sm:table-cell pt-0.5 sm:py-2 text-ink-body leading-relaxed">
                      Printable ASCII allowlist{" "}
                      <code className="font-mono text-ink">[A-Za-z0-9 ._/+()\-:,;@]</code>,
                      truncated to {CLIENT_META_MAX_LEN} chars after control/BiDi stripping.
                    </td>
                  </tr>
                  <tr className="block sm:table-row align-top py-2 sm:py-0">
                    <th scope="row" className="block sm:table-cell sm:py-2 sm:pr-4 font-mono font-medium text-ink">
                      Hex &amp; startDate gate
                    </th>
                    <td className="block sm:table-cell pt-0.5 sm:py-2 text-ink-body leading-relaxed">
                      Hex inputs MUST match{" "}
                      <code className="font-mono text-ink">^(?:0x)?[0-9a-fA-F\s:]+$</code> (max 512
                      chars, even digit count after stripping whitespace, colons, and{" "}
                      <code className="font-mono text-ink">0x</code>). Curves with an inclusive UTC{" "}
                      <code className="font-mono text-ink">startDate</code> MUST reject any round
                      whose anchor date precedes <code className="font-mono text-ink">startDate</code>{" "}
                      (HTTP 400).
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>

          {/* Clause 2: Daily drand Beacon Schedule & Verification */}
          <section id="spec-2" className="border-t border-ink/12 pt-6 space-y-3.5 scroll-mt-20">
            <h3 className="font-editorial text-[22px] font-medium tracking-[-0.015em] text-ink">
              2. Daily drand beacon schedule and verification
            </h3>
            <p className="max-w-[66ch] text-sm leading-[1.68] text-ink-body">
              Each UTC calendar day <code className="font-mono text-xs text-ink">YYYY-MM-DD</code>{" "}
              (starting{" "}
              <code className="font-mono text-xs text-ink">{DRAND_QUICKNET.minContestDate}</code>;
              Challenge #1 launched{" "}
              <code className="font-mono text-xs text-ink">{DRAND_QUICKNET.announcementDate}</code>)
              anchors to the first League of Entropy{" "}
              <code className="font-mono text-xs text-ink">drand quicknet</code> (
              <code className="font-mono text-xs text-ink">bls-unchained-g1-rfc9380</code>) beacon
              published at or after <code className="font-mono text-xs text-ink">00:00:00 UTC</code>.
              Non-anchor rounds and future rounds MUST be rejected.
            </p>

            <div className="sm:overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs border-t border-t-ink/24 border-b border-b-ink/12">
                <tbody className="divide-y divide-ink/12">
                  <tr className="block sm:table-row align-top py-2 sm:py-0">
                    <th scope="row" className="block sm:table-cell sm:py-2 sm:pr-4 font-medium text-ink sm:w-[210px]">
                      Chain hash
                    </th>
                    <td className="block sm:table-cell pt-0.5 sm:py-2 font-mono text-xs text-ink-body [overflow-wrap:anywhere] select-all">
                      {DRAND_QUICKNET.chainHash}
                    </td>
                  </tr>
                  <tr className="block sm:table-row align-top py-2 sm:py-0">
                    <th scope="row" className="block sm:table-cell sm:py-2 sm:pr-4 font-medium text-ink">
                      Genesis &amp; period
                    </th>
                    <td className="block sm:table-cell pt-0.5 sm:py-2 font-mono text-xs text-ink-body tabular">
                      genesis = {DRAND_QUICKNET.genesisTimeSec} (2023-08-23T15:09:27Z), period = {DRAND_QUICKNET.periodSec}s
                    </td>
                  </tr>
                  <tr className="block sm:table-row align-top py-2 sm:py-0">
                    <th scope="row" className="block sm:table-cell sm:py-2 sm:pr-4 font-medium text-ink">
                      Group public key (G<Sub>2</Sub>, 96B)
                    </th>
                    <td className="block sm:table-cell pt-0.5 sm:py-2 font-mono text-[11px] text-ink-body [overflow-wrap:anywhere] select-all">
                      <div className="flex items-start justify-between gap-2">
                        <span>{DRAND_QUICKNET.publicKeyHex}</span>
                        <CopyTextButton
                          copyKey="drand-pk"
                          copiedKey={copiedKey}
                          onCopy={() => copy("drand-pk", DRAND_QUICKNET.publicKeyHex)}
                          className="shrink-0"
                        />
                      </div>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            <div className="space-y-2">
              <div className="flex items-baseline justify-between gap-3">
                <span className="font-editorial italic text-sm text-ink-secondary">
                  Anchor calculation and BLS12-381 verification procedure
                </span>
                <CopyTextButton
                  copyKey="beacon-formula"
                  copiedKey={copiedKey}
                  onCopy={() => copy("beacon-formula", SPEC_BEACON_ALGO)}
                />
              </div>
              <div className="overflow-x-auto border-y border-ink/12 bg-paper-lift/65">
                <pre className="px-3.5 py-3 font-mono text-xs leading-[1.65] text-ink whitespace-pre">
                  {SPEC_BEACON_ALGO}
                </pre>
              </div>
            </div>
          </section>

          {/* Clause 3: Deterministic NUMS Public Key Derivation */}
          <section id="spec-3" className="border-t border-ink/12 pt-6 space-y-5 scroll-mt-20">
            <h3 className="font-editorial text-[22px] font-medium tracking-[-0.015em] text-ink">
              3. Deterministic NUMS public key derivation ({H2C_DERIVATION_VERSION})
            </h3>
            <p className="max-w-[66ch] text-sm leading-[1.68] text-ink-body">
              Given verified raw 32-byte{" "}
              <code className="font-mono text-xs text-ink">randomness_32B</code> and anchor integer{" "}
              <code className="font-mono text-xs text-ink">round</code>, each curve derives its
              daily challenge public key <code className="font-mono text-xs text-ink">Q</code> via
              RFC 9380 random-oracle{" "}
              <code className="font-mono text-xs text-ink">hash_to_curve</code> (
              <code className="font-mono text-xs text-ink">counter = 0</code>, zero try-and-increment
              loops). Every curve follows the common pipeline in §3.1 and selects its concrete
              curve-mapping path (Path A, B, C, or D) from §3.6.
            </p>

            {/* 3.1 Common Pipeline */}
            <div className="space-y-2">
              <div className="flex items-baseline justify-between gap-3">
                <h4 className="font-editorial italic text-base font-medium text-ink">
                  3.1 Common derivation pipeline
                </h4>
                <CopyTextButton
                  copyKey="derivation-pipeline"
                  copiedKey={copiedKey}
                  onCopy={() => copy("derivation-pipeline", SPEC_H2C_PIPELINE)}
                />
              </div>
              <div className="overflow-x-auto border-y border-ink/12 bg-paper-lift/65">
                <pre className="px-3.5 py-3 font-mono text-xs leading-[1.65] text-ink whitespace-pre">
                  {SPEC_H2C_PIPELINE}
                </pre>
              </div>
            </div>

            {/* 3.2-3.5 Concrete Mapping Paths */}
            <div className="space-y-3">
              <h4 className="font-editorial italic text-base font-medium text-ink">
                3.2–3.{hasFourQ ? "5" : "4"} Curve-mapping algorithms (Paths A–{hasFourQ ? "D" : "C"})
              </h4>
              <div className="divide-y divide-ink/12 border-y border-ink/12">
                <details className="group py-3 text-xs">
                  <summary className="list-none [&::-webkit-details-marker]:hidden flex items-center justify-between gap-3 cursor-pointer font-medium text-ink hover:text-oxblood transition-colors select-none">
                    <span>Path A: Straight-line Simplified SWU (RFC 9380 §6.6.2, non-zero a and b)</span>
                    <ChevronDown aria-hidden="true" className="h-3.5 w-3.5 text-ink-muted shrink-0 transition-transform group-open:rotate-180" />
                  </summary>
                  <div className="mt-2.5 space-y-2">
                    <div className="flex justify-end">
                      <CopyTextButton
                        copyKey="algo-sswu"
                        copiedKey={copiedKey}
                        onCopy={() => copy("algo-sswu", SPEC_H2C_SSWU_ALGO)}
                      />
                    </div>
                    <div className="overflow-x-auto border-y border-ink/12 bg-paper-lift/65">
                      <pre className="px-3.5 py-3 font-mono text-xs leading-[1.65] text-ink whitespace-pre">
                        {SPEC_H2C_SSWU_ALGO}
                      </pre>
                    </div>
                  </div>
                </details>

                <details className="group py-3 text-xs">
                  <summary className="list-none [&::-webkit-details-marker]:hidden flex items-center justify-between gap-3 cursor-pointer font-medium text-ink hover:text-oxblood transition-colors select-none">
                    <span>Path B: Shallue-van de Woestijne SVDW (RFC 9380 §6.6.1, a = 0 or b = 0)</span>
                    <ChevronDown aria-hidden="true" className="h-3.5 w-3.5 text-ink-muted shrink-0 transition-transform group-open:rotate-180" />
                  </summary>
                  <div className="mt-2.5 space-y-2">
                    <div className="flex justify-end">
                      <CopyTextButton
                        copyKey="algo-svdw"
                        copiedKey={copiedKey}
                        onCopy={() => copy("algo-svdw", SPEC_H2C_SVDW_ALGO)}
                      />
                    </div>
                    <div className="overflow-x-auto border-y border-ink/12 bg-paper-lift/65">
                      <pre className="px-3.5 py-3 font-mono text-xs leading-[1.65] text-ink whitespace-pre">
                        {SPEC_H2C_SVDW_ALGO}
                      </pre>
                    </div>
                  </div>
                </details>

                <details className="group py-3 text-xs">
                  <summary className="list-none [&::-webkit-details-marker]:hidden flex items-center justify-between gap-3 cursor-pointer font-medium text-ink hover:text-oxblood transition-colors select-none">
                    <span>Path C: Standard RFC 9380 §8 suites (P-256/384{hasP521 ? "/521" : ""}, secp256k1, Ed25519{hasEd448 ? "/Ed448" : ""}, BLS12-381)</span>
                    <ChevronDown aria-hidden="true" className="h-3.5 w-3.5 text-ink-muted shrink-0 transition-transform group-open:rotate-180" />
                  </summary>
                  <div className="mt-2.5 max-w-[66ch] space-y-2 text-xs leading-[1.65] text-ink-body">
                    <p>
                      Pass the exact custom domain separation tag{" "}
                      <code className="font-mono text-ink">ECDLP.LIVE-V1-with-&lt;SUITE_ID&gt;</code>{" "}
                      into a conforming RFC 9380 §8 implementation (default RFC DSTs produce a
                      different point):
                    </p>
                    <ul className="list-disc pl-5 space-y-1">
                      <li>
                        <code className="font-mono text-ink">p256</code> (§8.2),{" "}
                        <code className="font-mono text-ink">p384</code> (§8.3)
                        {hasP521 && (
                          <>
                            , <code className="font-mono text-ink">p521</code> (§8.4)
                          </>
                        )}
                        : SSWU over F<Sub>p</Sub>, <code className="font-mono text-ink">h = 1</code>.
                      </li>
                      <li>
                        <code className="font-mono text-ink">secp256k1</code> (§8.7): SSWU on the
                        isogenous curve followed by the RFC 9380 Appendix E.1 3-isogeny map.
                      </li>
                      <li>
                        <code className="font-mono text-ink">ed25519</code> (§8.5): Elligator 2 on
                        Curve25519, birational map to Edwards25519, and{" "}
                        <code className="font-mono text-ink">[8]P</code> cofactor clearing.
                      </li>
                      {hasEd448 && (
                        <li>
                          <code className="font-mono text-ink">ed448</code> (§8.6):{" "}
                          <code className="font-mono text-ink">expand_message_xof</code> with
                          SHAKE256 (168 bytes), Elligator 2 on Curve448, 4-isogeny to Edwards448,
                          and <code className="font-mono text-ink">[4]P</code> cofactor clearing.
                        </li>
                      )}
                      <li>
                        <code className="font-mono text-ink">bls12-381</code> (§8.8.1): SSWU on the
                        11-isogenous curve, RFC 9380 Appendix E.2 11-isogeny map, and cofactor
                        clearing by{" "}
                        <code className="font-mono text-ink">0x396c8c005555e1568c00aaab0000aaab</code>.
                        Do not clear the cofactor twice if your library already clears it.
                      </li>
                    </ul>
                  </div>
                </details>

                {hasFourQ && (
                  <details className="group py-3 text-xs">
                    <summary className="list-none [&::-webkit-details-marker]:hidden flex items-center justify-between gap-3 cursor-pointer font-medium text-ink hover:text-oxblood transition-colors select-none">
                      <span>Path D: FourQ Elligator 2 over GF(p<Sup>2</Sup>) (RFC 9380 §6.7.1, Z = 2 + i, [392]P)</span>
                      <ChevronDown aria-hidden="true" className="h-3.5 w-3.5 text-ink-muted shrink-0 transition-transform group-open:rotate-180" />
                    </summary>
                    <div className="mt-2.5 space-y-2">
                      <div className="flex justify-end">
                        <CopyTextButton
                          copyKey="algo-fourq"
                          copiedKey={copiedKey}
                          onCopy={() => copy("algo-fourq", SPEC_H2C_FOURQ_ALGO)}
                        />
                      </div>
                      <div className="overflow-x-auto border-y border-ink/12 bg-paper-lift/65">
                        <pre className="px-3.5 py-3 font-mono text-xs leading-[1.65] text-ink whitespace-pre">
                          {SPEC_H2C_FOURQ_ALGO}
                        </pre>
                      </div>
                    </div>
                  </details>
                )}
              </div>
            </div>

            {/* 3.6 & 3.7 Complete Normative Curve Registries (ALL 40 Curves + Generators G) */}
            <div className="space-y-2">
              <div className="flex flex-wrap items-baseline justify-between gap-3">
                <h4 className="font-editorial italic text-base font-medium text-ink">
                  3.{hasFourQ ? "6" : "5"}–3.{hasFourQ ? "7" : "6"} Complete {activeCurves.length}-curve suite, wire-size &amp; domain-parameter registries
                </h4>
                <div className="flex items-center gap-4 text-xs">
                  <CopyTextButton
                    copyKey="registry-json"
                    copiedKey={copiedKey}
                    onCopy={() =>
                      copy("registry-json", buildActiveCurveRegistryJson(today, includeScheduled))
                    }
                    label={`Copy all ${activeCurves.length} curves (JSON)`}
                    className="px-0"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const next = !allTablesOpen;
                      setSuitesOpen(next);
                      setCustomParamsOpen(next);
                    }}
                    className="text-xs text-ink-secondary hover:text-oxblood transition-colors cursor-pointer py-1"
                  >
                    {allTablesOpen ? "Collapse tables" : "Expand all tables"}
                  </button>
                </div>
              </div>

              <div className="divide-y divide-ink/12 border-y border-ink/12">
                <details
                  open={suitesOpen}
                  onToggle={(e) => setSuitesOpen(e.currentTarget.open)}
                  className="group py-3 text-xs"
                >
                  <summary className="list-none [&::-webkit-details-marker]:hidden flex items-center justify-between gap-3 cursor-pointer font-medium text-ink hover:text-oxblood transition-colors select-none">
                    <span>Table 3.A: Wire dimensions, signature schemes, RFC 9380 suites, L &amp; Z (all {activeCurves.length} active curves)</span>
                    <ChevronDown aria-hidden="true" className="h-3.5 w-3.5 text-ink-muted shrink-0 transition-transform group-open:rotate-180" />
                  </summary>
                  <div className="mt-3 space-y-5">
                    {(
                      [
                        {
                          key: "prime",
                          heading: hasFourQ
                            ? `Prime & extension curves (${activePrimeCurves.length})`
                            : `Prime curves (${activePrimeCurves.length})`,
                          list: activePrimeCurves,
                        },
                        {
                          key: "pairing",
                          heading: `Pairing-friendly curves (${activePairingCurves.length})`,
                          list: activePairingCurves,
                        },
                      ] as const
                    ).map((group) => (
                      <div key={group.key} className="space-y-1.5">
                        <div className="font-editorial italic text-sm text-ink-secondary">
                          {group.heading}
                        </div>
                        <div className="overflow-x-auto">
                          <table className="w-full text-left font-mono text-[11px] border-separate border-spacing-y-[2px]">
                            <thead>
                              <tr className="text-ink-muted">
                                <th className="py-1 pr-3 pl-2 font-normal">Curve</th>
                                <th className="py-1 px-2 font-normal">Scheme</th>
                                <th className="py-1 px-2 font-normal text-right">PK / Scal / Sig</th>
                                <th className="py-1 px-3 font-normal">Suite ID</th>
                                <th className="py-1 px-2 font-normal text-right">L</th>
                                <th className="py-1 pl-2 pr-2 font-normal text-right">Z</th>
                              </tr>
                            </thead>
                            <tbody className="text-ink">
                              {group.list.map((c, idx) => {
                                const s = RFC9380_SPECS[c.id];
                                const dom = getFullCurveDomainSpec(c.id);
                                const pres = CURVE_PRESENTATION[c.id];
                                const isFirstProd =
                                  isBelowProductionLine(c.id) &&
                                  (idx === 0 || !isBelowProductionLine(group.list[idx - 1].id));
                                const washStyle = {
                                  "--row-wash": pres.rowWash,
                                  "--row-wash-hover": pres.rowWashHover,
                                } as CSSProperties;
                                return (
                                  <Fragment key={c.id}>
                                    {isFirstProd && (
                                      <tr>
                                        <td colSpan={6} className="py-1.5 px-1">
                                          <ProductionUseLineRule />
                                        </td>
                                      </tr>
                                    )}
                                    <tr style={washStyle} className="ledger-specimen-row">
                                      <td className="py-1.5 pr-3 pl-2 font-sans font-medium whitespace-nowrap">
                                        <Link
                                          to={`/curve/${c.id}`}
                                          className="inline-flex items-center gap-1.5 text-ink hover:text-oxblood transition-colors"
                                        >
                                          <CurveGlyph curveId={c.id} color={pres.accent} size={13} />
                                          <span>{pres.curveName}</span>
                                          <span className="font-mono text-[11px] text-ink-muted">
                                            ({c.id})
                                          </span>
                                        </Link>
                                      </td>
                                      <td className="py-1.5 px-2 whitespace-nowrap text-ink-secondary">
                                        {c.sigScheme}
                                      </td>
                                      <td className="py-1.5 px-2 text-right tabular whitespace-nowrap text-ink-secondary">
                                        {dom.pubKeyCompressedBytes}B / {dom.scalarBytes}B / {dom.sigBytes}B
                                      </td>
                                      <td className="py-1.5 px-3 whitespace-nowrap" title={`DST: ${s.dst} (${s.rfcSection})`}>
                                        {s.suiteId}
                                      </td>
                                      <td className="py-1.5 px-2 text-right tabular whitespace-nowrap">
                                        {s.L}B
                                      </td>
                                      <td className="py-1.5 pl-2 pr-2 text-right tabular whitespace-nowrap">
                                        {s.zSigned}
                                      </td>
                                    </tr>
                                  </Fragment>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    ))}
                    <p className="font-sans text-[11px] text-ink-muted leading-relaxed">
                      Full DST for every curve:{" "}
                      <code className="font-mono text-ink">
                        ECDLP.LIVE-V1-with-&lt;SUITE_ID&gt;
                      </code>
                      . Every curve&apos;s exact parameters and suite are also returned by{" "}
                      <code className="font-mono text-ink">GET /api/curve/&lt;id&gt;</code>.
                    </p>
                  </div>
                </details>

                <details
                  open={customParamsOpen}
                  onToggle={(e) => setCustomParamsOpen(e.currentTarget.open)}
                  className="group py-3 text-xs"
                >
                  <summary className="list-none [&::-webkit-details-marker]:hidden flex items-center justify-between gap-3 cursor-pointer font-medium text-ink hover:text-oxblood transition-colors select-none">
                    <span>Table 3.B: Complete domain parameters p, a/d, b, n, h, and generator G = (Gx, Gy) (all {activeCurves.length} curves)</span>
                    <ChevronDown aria-hidden="true" className="h-3.5 w-3.5 text-ink-muted shrink-0 transition-transform group-open:rotate-180" />
                  </summary>
                  <div className="mt-3 space-y-5">
                    {(
                      [
                        {
                          key: "prime",
                          heading: hasFourQ
                            ? `Prime & extension curves (${activePrimeCurves.length})`
                            : `Prime curves (${activePrimeCurves.length})`,
                          list: activePrimeCurves,
                        },
                        {
                          key: "pairing",
                          heading: `Pairing-friendly curves (${activePairingCurves.length})`,
                          list: activePairingCurves,
                        },
                      ] as const
                    ).map((group) => (
                      <div key={group.key} className="space-y-1.5">
                        <div className="font-editorial italic text-sm text-ink-secondary">
                          {group.heading}
                        </div>
                        <div className="space-y-[2px]">
                          {group.list.map((meta, idx) => {
                            const dom = getFullCurveDomainSpec(meta.id);
                            const pres = CURVE_PRESENTATION[meta.id];
                            const isFirstProd =
                              isBelowProductionLine(meta.id) &&
                              (idx === 0 || !isBelowProductionLine(group.list[idx - 1].id));
                            const washStyle = {
                              "--row-wash": pres.rowWash,
                              "--row-wash-hover": pres.rowWashHover,
                            } as CSSProperties;
                            return (
                              <Fragment key={meta.id}>
                                {isFirstProd && (
                                  <ProductionUseLineRule className="py-2 px-1" />
                                )}
                                <div
                                  style={washStyle}
                                  className="ledger-specimen-row px-3 py-2.5 space-y-1.5"
                                >
                                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                                    <Link
                                      to={`/curve/${meta.id}`}
                                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink hover:text-oxblood transition-colors"
                                    >
                                      <CurveGlyph curveId={meta.id} color={pres.accent} size={13} />
                                      <span>{pres.curveName}</span>
                                      <span className="font-mono text-[11px] font-normal text-ink-muted">
                                        ({meta.id})
                                      </span>
                                    </Link>
                                    <span className="font-mono text-[11px] text-ink-muted">
                                      {dom.equation} · h = {dom.h}
                                    </span>
                                  </div>
                                  <dl className="grid grid-cols-1 gap-y-0.5 font-mono text-[11px] leading-[1.5] text-ink-body [overflow-wrap:anywhere] select-all">
                                    <div>
                                      <span className="text-ink-muted select-none">p = </span>
                                      {dom.p}
                                    </div>
                                    {dom.d !== undefined ? (
                                      <div>
                                        {dom.a !== undefined && (
                                          <>
                                            <span className="text-ink-muted select-none">a = </span>
                                            {dom.a}
                                            <span className="text-ink-muted select-none"> · </span>
                                          </>
                                        )}
                                        <span className="text-ink-muted select-none">d = </span>
                                        {dom.d}
                                      </div>
                                    ) : (
                                      <div>
                                        <span className="text-ink-muted select-none">a = </span>
                                        {dom.a}
                                        <span className="text-ink-muted select-none"> · b = </span>
                                        {dom.b}
                                      </div>
                                    )}
                                    <div>
                                      <span className="text-ink-muted select-none">n = </span>
                                      {dom.n}
                                    </div>
                                    <div>
                                      <span className="text-ink-muted select-none">Gx = </span>
                                      {dom.gx}
                                    </div>
                                    <div>
                                      <span className="text-ink-muted select-none">Gy = </span>
                                      {dom.gy}
                                    </div>
                                  </dl>
                                  {dom.extraNotes && (
                                    <p className="font-sans text-[11px] text-ink-muted">
                                      {dom.extraNotes}
                                    </p>
                                  )}
                                </div>
                              </Fragment>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                </details>
              </div>
            </div>
          </section>

          {/* Clause 4: Canonical Signing Messages */}
          <section id="spec-4" className="border-t border-ink/12 pt-6 space-y-3.5 scroll-mt-20">
            <h3 className="font-editorial text-[22px] font-medium tracking-[-0.015em] text-ink">
              4. Canonical signing messages
            </h3>
            <p className="max-w-[66ch] text-sm leading-[1.68] text-ink-body">
              Solvers prove knowledge of <code className="font-mono text-xs text-ink">d</code> by
              signing an exact UTF-8 ASCII string with{" "}
              <code className="font-mono text-xs text-ink">|</code> delimiters and decimal round,
              binding the proof to their handle so a signature cannot be front-run in transit.
              Because neither <code className="font-mono text-xs text-ink">handle</code> nor{" "}
              <code className="font-mono text-xs text-ink">binding</code> may contain{" "}
              <code className="font-mono text-xs text-ink">|</code>, the optional sixth field{" "}
              <code className="font-mono text-xs text-ink">|&lt;binding&gt;</code> is strictly
              injective and 100% backwards-compatible with 5-field proofs.
            </p>
            <div className="sm:overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs border-t border-t-ink/24 border-b border-b-ink/12">
                <tbody className="divide-y divide-ink/12">
                  {digestRows.map((row) => (
                    <tr key={row.scope} className="block sm:table-row align-top py-2.5 sm:py-0">
                      <th
                        scope="row"
                        className="block sm:table-cell sm:py-2.5 sm:pr-4 font-medium text-ink sm:w-[230px]"
                      >
                        {row.scope}
                      </th>
                      <td className="block sm:table-cell pt-0.5 sm:py-2.5 text-ink-body text-xs leading-relaxed">
                        {row.digest}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* Clause 5: Public Key & Signature Wire Encodings */}
          <section id="spec-5" className="border-t border-ink/12 pt-6 space-y-3.5 scroll-mt-20">
            <h3 className="font-editorial text-[22px] font-medium tracking-[-0.015em] text-ink">
              5. Public key and signature wire encodings
            </h3>
            <div className="sm:overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs border-t border-t-ink/24 border-b border-b-ink/12">
                <tbody className="divide-y divide-ink/12">
                  {wireFormatRows.map((row) => (
                    <tr key={row.label} className="block sm:table-row align-top py-2.5 sm:py-0">
                      <th
                        scope="row"
                        className="block sm:table-cell sm:py-2.5 sm:pr-4 font-medium text-ink sm:w-[230px]"
                      >
                        {row.label}
                      </th>
                      <td className="block sm:table-cell pt-0.5 sm:py-2.5 text-ink-body text-xs leading-relaxed">
                        {row.spec}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* Clause 6: Verification, Anti-Malleability, and Nonce-Reuse Rules */}
          <section id="spec-6" className="border-t border-ink/12 pt-6 space-y-5 scroll-mt-20">
            <h3 className="font-editorial text-[22px] font-medium tracking-[-0.015em] text-ink">
              6. Verification, anti-malleability, and nonce-reuse rules
            </h3>
            <p className="max-w-[66ch] text-sm leading-[1.68] text-ink-body">
              Verifiers MUST execute the exact scheme-specific procedure below. Any non-canonical
              encoding, high-s scalar, torsion component, or out-of-range scalar MUST be rejected
              with HTTP 422.
            </p>

            <div className="space-y-2">
              <div className="flex items-baseline justify-between gap-3">
                <h4 className="font-editorial italic text-base font-medium text-ink">
                  6.1 ECDSA ({weierstrassCount} Short-Weierstrass curves)
                </h4>
                <CopyTextButton
                  copyKey="verify-ecdsa"
                  copiedKey={copiedKey}
                  onCopy={() => copy("verify-ecdsa", SPEC_VERIFY_ECDSA_ALGO)}
                />
              </div>
              <div className="overflow-x-auto border-y border-ink/12 bg-paper-lift/65">
                <pre className="px-3.5 py-3 font-mono text-xs leading-[1.65] text-ink whitespace-pre">
                  {SPEC_VERIFY_ECDSA_ALGO}
                </pre>
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-baseline justify-between gap-3">
                <h4 className="font-editorial italic text-base font-medium text-ink">
                  6.2 Ed25519{hasEd448 ? " and PureEd448" : ""} (strict RFC 8032 cofactorless)
                </h4>
                <CopyTextButton
                  copyKey="verify-eddsa"
                  copiedKey={copiedKey}
                  onCopy={() => copy("verify-eddsa", SPEC_VERIFY_EDDSA_ALGO)}
                />
              </div>
              <div className="overflow-x-auto border-y border-ink/12 bg-paper-lift/65">
                <pre className="px-3.5 py-3 font-mono text-xs leading-[1.65] text-ink whitespace-pre">
                  {SPEC_VERIFY_EDDSA_ALGO}
                </pre>
              </div>
            </div>

            {hasFourQ && (
              <div className="space-y-2">
                <div className="flex items-baseline justify-between gap-3">
                  <h4 className="font-editorial italic text-base font-medium text-ink">
                    6.3 FourQ SchnorrQ over GF(p<Sup>2</Sup>)
                  </h4>
                  <CopyTextButton
                    copyKey="verify-fourq"
                    copiedKey={copiedKey}
                    onCopy={() => copy("verify-fourq", SPEC_VERIFY_FOURQ_ALGO)}
                  />
                </div>
                <div className="overflow-x-auto border-y border-ink/12 bg-paper-lift/65">
                  <pre className="px-3.5 py-3 font-mono text-xs leading-[1.65] text-ink whitespace-pre">
                    {SPEC_VERIFY_FOURQ_ALGO}
                  </pre>
                </div>
              </div>
            )}

            <div className="max-w-[66ch] space-y-2 text-sm leading-[1.68] text-ink-body">
              <h4 className="font-editorial italic text-base font-medium text-ink">
                6.{hasFourQ ? "4" : "3"} Nonce-reuse rejection (HTTP 409)
              </h4>
              <p>
                <code className="font-mono text-xs text-ink">nonce_r_hex</code> (the first half of
                the normalized lowercase signature hex:{" "}
                <code className="font-mono text-xs text-ink">r</code> for ECDSA,{" "}
                <code className="font-mono text-xs text-ink">R</code> for EdDSA
                {hasFourQ ? "/SchnorrQ" : ""}) MUST be unique per{" "}
                <code className="font-mono text-xs text-ink">(curve_id, round)</code> or Vault{" "}
                <code className="font-mono text-xs text-ink">slug</code> across all published and
                pending proofs. A duplicate nonce returns HTTP 409 with{" "}
                <code className="font-mono text-xs text-ink">code: &quot;reused_nonce&quot;</code>,
                preventing a buggy signer from accidentally leaking the recovered scalar{" "}
                <code className="font-mono text-xs text-ink">d</code> across two distinct
                handles.
              </p>
            </div>
          </section>

          {/* Clause 7: Scoring, Deduplication, Quarantine & Breach Alerting */}
          <section id="spec-7" className="border-t border-ink/12 pt-6 space-y-3.5 scroll-mt-20">
            <h3 className="font-editorial text-[22px] font-medium tracking-[-0.015em] text-ink">
              7. Scoring, deduplication, quarantine, and breach alerting
            </h3>
            <div className="max-w-[66ch] space-y-2.5 text-sm leading-[1.68] text-ink-body">
              <ul className="space-y-2 list-disc pl-5">
                <li>
                  <span className="font-medium text-ink">Authoritative clock:</span>{" "}
                  <code className="font-mono text-xs text-ink">
                    solve_ms = received_at_ms - beacon_time_sec * 1000
                  </code>
                  , where{" "}
                  <code className="font-mono text-xs text-ink">received_at_ms</code> is stamped as
                  soon as the complete request body (including{" "}
                  <code className="font-mono text-xs text-ink">signature_hex</code>) arrives, prior
                  to D1 reads, parallel hedged drand beacon fetch, key derivation, and signature
                  verification. Stamping at body completion prevents open-early streaming
                  backdating; arrivals before{" "}
                  <code className="font-mono text-xs text-ink">beacon_time_sec * 1000</code> are
                  rejected with HTTP 422 (
                  <code className="font-mono text-xs text-ink">pre_beacon_arrival</code>), never
                  clamped to 0. Ranked ascending, with ties broken by earliest truthful{" "}
                  <code className="font-mono text-xs text-ink">verified_at_ms</code>. Optional{" "}
                  <code className="font-mono text-xs text-ink">compute_ms</code> (integer{" "}
                  <code className="font-mono text-xs text-ink">0 &lt;= compute_ms &lt;= 31,536,000,000</code>)
                  is self-reported and never overrides ranking.
                </li>
                <li>
                  <span className="font-medium text-ink">Deduplication:</span> At most one accepted
                  proof per <code className="font-mono text-xs text-ink">(curve_id, round, handle)</code>,{" "}
                  <code className="font-mono text-xs text-ink">(curve_id, round, signature_hex)</code>,
                  and <code className="font-mono text-xs text-ink">(curve_id, round, nonce_r_hex)</code>{" "}
                  (plus matching <code className="font-mono text-xs text-ink">slug</code> tuples in
                  The Vault).
                </li>
                <li>
                  <span className="font-medium text-ink">Ledger retention:</span> Curves at{" "}
                  <code className="font-mono text-xs text-ink">&lt;=</code> <Pow2 exp={32} /> work
                  (ECDLP-36, ECDLP-52, ECDLP-64, SS-36, SS-52) surface only the daily fastest in
                  cross-curve default views; larger curves retain all proofs.
                </li>
                <li>
                  <span className="font-medium text-ink">Quarantine (HTTP 202):</span> Mandatory for{" "}
                  <code className="font-mono text-xs text-ink">
                    effectiveSecurityBits &gt;= {OFFLINE_VALIDATION_MIN_SECURITY_BITS}
                  </code>
                  , all curves below the Production Use Line, and all {SPECIAL_KEYS.length} Vault
                  keys. Locks <code className="font-mono text-xs text-ink">verifiedAtMs</code> and{" "}
                  <code className="font-mono text-xs text-ink">solveMs</code>, issues an opaque{" "}
                  <code className="font-mono text-xs text-ink">receiptToken</code>, withholds
                  handle/signature/bundle, and keeps the global canary upright until independent
                  offline audit approves publication.
                </li>
              </ul>
            </div>
          </section>

          {/* Clause 8: Offline Proof Bundle Format */}
          <section id="spec-8" className="border-t border-ink/12 pt-6 space-y-4 scroll-mt-20">
            <h3 className="font-editorial text-[22px] font-medium tracking-[-0.015em] text-ink">
              8. Offline verification bundle
            </h3>
            <p className="max-w-[66ch] text-sm leading-[1.68] text-ink-body">
              Published proofs serve JSON schema{" "}
              <code className="font-mono text-xs text-ink">
                ecdlp.live/offline-verification-bundle/v1
              </code>{" "}
              at <code className="font-mono text-xs text-ink">GET /api/proof/&lt;id&gt;/bundle</code>{" "}
              (and{" "}
              <code className="font-mono text-xs text-ink">
                GET /api/special/proof/&lt;id&gt;/bundle
              </code>{" "}
              for Vault proofs). A standalone auditor verifies a bundle in six steps: (1) check the
              round anchor formula, (2) verify the drand BLS12-381 signature against the pinned G
              <Sub>2</Sub> group key, (3) re-derive Q under §3 and compare to{" "}
              <code className="font-mono text-xs text-ink">publicKeyCompressedHex</code>, (4)
              rebuild <code className="font-mono text-xs text-ink">canonicalMessage</code> under §4,
              (5) verify <code className="font-mono text-xs text-ink">signatureHex</code> under §6,
              and (6) optionally cross-check the round against live drand relays to confirm public
              witnessing.
            </p>

            <details className="group border-y border-ink/12 py-3 text-xs">
              <summary className="list-none [&::-webkit-details-marker]:hidden flex items-center justify-between gap-3 cursor-pointer font-medium text-ink hover:text-oxblood transition-colors select-none">
                <span>Canonical bundle JSON schema (ecdlp.live/offline-verification-bundle/v1)</span>
                <ChevronDown aria-hidden="true" className="h-3.5 w-3.5 text-ink-muted shrink-0 transition-transform group-open:rotate-180" />
              </summary>
              <div className="mt-2.5 space-y-2">
                <div className="flex justify-end">
                  <CopyTextButton
                    copyKey="bundle-schema"
                    copiedKey={copiedKey}
                    onCopy={() => copy("bundle-schema", SPEC_BUNDLE_SCHEMA)}
                  />
                </div>
                <div className="overflow-x-auto border-y border-ink/12 bg-paper-lift/65">
                  <pre className="px-3.5 py-3 font-mono text-xs leading-[1.6] text-ink whitespace-pre">
                    {SPEC_BUNDLE_SCHEMA}
                  </pre>
                </div>
              </div>
            </details>

            <div className="space-y-2">
              <div className="flex items-baseline justify-between gap-3">
                <span className="font-editorial italic text-sm text-ink-secondary">
                  Independent offline audit commands
                </span>
                <CopyTextButton
                  copyKey="bundle-cli"
                  copiedKey={copiedKey}
                  onCopy={() => copy("bundle-cli", bundleCliSnippet)}
                />
              </div>
              <div className="overflow-x-auto border-y border-ink/12 bg-paper-lift/65">
                <pre className="px-3.5 py-3 font-mono text-xs leading-[1.65] text-ink whitespace-pre">
                  {bundleCliSnippet}
                </pre>
              </div>
            </div>

            <OfflineBundleVerifier defaultOpen={location.hash === "#verify-bundle"} />
          </section>

          {/* Clause 9: Disclosure and Privacy Properties */}
          <section id="spec-9" className="border-t border-ink/12 pt-6 space-y-6 scroll-mt-20">
            <h3 className="font-editorial text-[22px] font-medium tracking-[-0.015em] text-ink">
              9. Disclosure and privacy properties
            </h3>
            <p className="max-w-[66ch] text-sm leading-[1.7] text-ink-body">
              The protocol provides four independent mechanisms controlling what a proof reveals,
              whether it publishes on receipt, and whether verification touches{" "}
              <span className="font-medium text-ink">ecdlp.live</span> at all.
            </p>

            <div className="max-w-[66ch] space-y-2.5 text-sm leading-[1.7] text-ink-body">
              <h4 className="font-editorial italic text-base font-medium text-ink">
                9.1 Proof without method disclosure
              </h4>
              <p>
                Every proof is a standard digital signature over the canonical message under a
                derived public key <code className="font-mono text-xs text-ink">Q</code>.
                Submissions never include the recovered private scalar{" "}
                <code className="font-mono text-xs text-ink">d</code>, source code, precomputation
                tables, or hardware details. Curves below{" "}
                <Pow2 exp={OFFLINE_VALIDATION_MIN_SECURITY_BITS} /> effective work publish
                immediately on receipt (HTTP 201); curves at or above{" "}
                <Pow2 exp={OFFLINE_VALIDATION_MIN_SECURITY_BITS} />, production curves, and Vault
                keys do not.
              </p>
            </div>

            <div className="max-w-[66ch] space-y-2.5 text-sm leading-[1.7] text-ink-body">
              <h4 className="font-editorial italic text-base font-medium text-ink">
                9.2 Server-side quarantine (HTTP 202)
              </h4>
              <p>
                Submitting a curve at or above{" "}
                <Pow2 exp={OFFLINE_VALIDATION_MIN_SECURITY_BITS} /> effective work, any curve below
                the Production Use Line, or any of the {SPECIAL_KEYS.length} Vault keys through{" "}
                <code className="font-mono text-xs text-ink">POST /api/submissions</code> (or{" "}
                <code className="font-mono text-xs text-ink">
                  POST /api/special/&lt;slug&gt;/submissions
                </code>
                ) places the proof in offline-validation quarantine (HTTP 202,{" "}
                <code className="font-mono text-xs text-ink">status: &quot;pending_validation&quot;</code>
                ). The server locks <code className="font-mono text-xs text-ink">verifiedAtMs</code>{" "}
                and <code className="font-mono text-xs text-ink">solveMs</code>, returns an opaque{" "}
                <code className="font-mono text-xs text-ink">receiptToken</code> for private status
                polling, and exposes only an anonymous pending count publicly. Handle, signature,
                and proof bundle remain withheld until independent offline verification completes.
              </p>
            </div>

            <div className="space-y-3">
              <div className="max-w-[66ch] space-y-2.5 text-sm leading-[1.7] text-ink-body">
                <h4 className="font-editorial italic text-base font-medium text-ink">
                  9.3 Direct offline verification (zero server contact)
                </h4>
                <p>
                  Because every daily challenge key{" "}
                  <code className="font-mono text-xs text-ink">Q</code> is determined purely by the
                  public <code className="font-mono text-xs text-ink">drand quicknet</code> beacon
                  and §3 of this specification, no request to{" "}
                  <span className="font-medium text-ink">ecdlp.live</span> is required. A signer
                  can sign{" "}
                  <code className="font-mono text-xs text-ink">
                    ecdlp.live|v1|&lt;curve_id&gt;|&lt;round&gt;|&lt;handle&gt;
                  </code>{" "}
                  (with optional{" "}
                  <code className="font-mono text-xs text-ink">|&lt;binding&gt;</code>) offline
                  against any <code className="font-mono text-xs text-ink">drand</code> round and
                  pass the minimal JSON bundle below directly to any verifier. That verifier checks
                  the drand BLS12-381 signature, re-derives Q, and verifies the curve signature
                  locally via the{" "}
                  <a href="#verify-bundle" className="editorial-link text-oxblood">
                    in-browser offline verifier
                  </a>
                  , the Rust CLI, or the standalone Python script with zero network traffic.
                </p>
              </div>

              <div className="space-y-2">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="font-editorial italic text-sm text-ink-secondary">
                    Minimal offline proof bundle (zero server metadata)
                  </span>
                  <CopyTextButton
                    copyKey="bilateral-bundle"
                    copiedKey={copiedKey}
                    onCopy={() => copy("bilateral-bundle", bilateralBundleSnippet)}
                  />
                </div>
                <div className="overflow-x-auto border-y border-ink/12 bg-paper-lift/65">
                  <pre className="px-3.5 py-3 font-mono text-xs leading-[1.65] text-ink whitespace-pre">
                    {bilateralBundleSnippet}
                  </pre>
                </div>
              </div>
            </div>

            <div className="max-w-[66ch] space-y-3 text-sm leading-[1.7] text-ink-body">
              <h4 className="font-editorial italic text-base font-medium text-ink">
                9.4 Optional{" "}
                <code className="font-mono text-xs not-italic text-ink">binding</code> field
              </h4>
              <p>
                Any submission MAY include an optional{" "}
                <code className="font-mono text-xs text-ink">binding</code> token (1 to{" "}
                {BINDING_MAX_LEN} URL-safe ASCII chars{" "}
                <code className="font-mono text-xs text-ink">[A-Za-z0-9_-]</code>), appended as a
                sixth <code className="font-mono text-xs text-ink">|</code> field inside the signed
                message. This allows a pseudonymous submission to commit to external authorship data
                that remains verifiable even if elliptic curve signatures are later forgeable.
              </p>
              <p>
                A domain-separated, length-prefixed commitment format is{" "}
                <code className="font-mono text-xs text-ink">
                  binding = SHA-512(&quot;ecdlp.live:binding:v1:&quot; || u32_be(len(x)) || x || salt)
                </code>{" "}
                (128 hex chars = 512 bits):
              </p>
              <ul className="space-y-2 list-disc pl-5">
                <li>
                  <span className="font-medium text-ink">Post-quantum public-key commitment:</span>{" "}
                  Set <code className="font-mono text-xs text-ink">x = pq_pk</code> (for example, an
                  ML-DSA or SLH-DSA public key) with a 512-bit random salt. Revealing{" "}
                  <code className="font-mono text-xs text-ink">(pq_pk, salt)</code> and signing a
                  statement or challenge nonce with{" "}
                  <code className="font-mono text-xs text-ink">pq_sk</code> ties the claim back to
                  the original signed proof.
                </li>
                <li>
                  <span className="font-medium text-ink">Salted identity commitment:</span> Set{" "}
                  <code className="font-mono text-xs text-ink">x = identity</code> with a 512-bit
                  random salt (256-bit quantum preimage bound under Grover&apos;s algorithm; a
                  256-bit salt gives <Pow2 exp={128} approx /> quantum queries), opening{" "}
                  <code className="font-mono text-xs text-ink">(identity, salt)</code> later.
                </li>
                <li>
                  <span className="font-medium text-ink">Pre-computed PQ signature hash:</span> Set{" "}
                  <code className="font-mono text-xs text-ink">x = pq_sig</code> with a random salt
                  over a fixed claim statement signed prior to submission.
                </li>
              </ul>
            </div>
          </section>

          {/* Clause 10: Ordered Transparency Log (Beta) */}
          <section id="spec-10" className="border-t border-ink/12 pt-6 space-y-5 scroll-mt-20">
            <div className="flex flex-wrap items-baseline justify-between gap-3">
              <h3 className="font-editorial text-[22px] font-medium tracking-[-0.015em] text-ink">
                10. Ordered transparency log{" "}
                <span className="italic font-normal text-oxblood">(beta)</span>
              </h3>
              <Link
                to="/log"
                className="editorial-link text-xs text-oxblood"
              >
                Browse live transparency log →
              </Link>
            </div>
            <p className="max-w-[66ch] text-sm leading-[1.68] text-ink-body">
              <span className="font-medium text-ink">Status: Beta.</span> Bucket cadence, wire
              fields, and log signing keys may evolve during beta; downloaded proof bundles remain
              self-contained and verifiable offline. Every accepted submission (
              <code className="font-mono text-xs text-ink">201</code> immediate or{" "}
              <code className="font-mono text-xs text-ink">202</code> quarantine) and quarantine
              approval appends a fixed <code className="font-mono text-xs text-ink">129</code>-byte
              leaf to its ordered contest bucket (
              <code className="font-mono text-xs text-ink">curve:&lt;date&gt;:&lt;curve_id&gt;</code>{" "}
              or <code className="font-mono text-xs text-ink">vault:&lt;slug&gt;</code>). Bucket
              heads fold into a Specialized Bucketized SEAL Public Snapshot (
              <code className="font-mono text-xs text-ink">draft-sullivan-seal-concrete-01</code>{" "}
              §5.3, §5.3.1, §6.3) and seal on an adaptive tapered cadence into an append-only{" "}
              <span className="font-medium text-ink">Merkle Tree Ladder (MTL) Mode</span> log (
              <code className="font-mono text-xs text-ink">draft-harvey-cfrg-mtl-mode-09</code>,{" "}
              <code className="font-mono text-xs text-ink">ML-DSA-65-MTL-SHAKE-192</code>).
            </p>

            {/* 10.1 Bucketized SEAL Linear Trees */}
            <div className="space-y-2.5">
              <div className="flex items-baseline justify-between gap-3">
                <h4 className="font-editorial italic text-base font-medium text-ink">
                  10.1 Bucketized linear trees and SEAL public snapshots
                </h4>
                <CopyTextButton
                  copyKey="tlog-seal"
                  copiedKey={copiedKey}
                  onCopy={() => copy("tlog-seal", SPEC_TLOG_SEAL_ALGO)}
                />
              </div>
              <p className="max-w-[66ch] text-sm leading-[1.68] text-ink-body">
                Verifying <code className="font-mono text-xs text-ink">#1</code> rank reads two
                contiguous arrays: the day&apos;s <code className="font-mono text-xs text-ink">40</code>-slot
                bucket-head vector (<code className="font-mono text-xs text-ink">1,920 B</code>)
                and the target bucket&apos;s contiguous leaf run. Verifying an{" "}
                <span className="font-editorial italic text-ink">Unbroken</span> curve reads zero
                leaves and checks the empty <code className="font-mono text-xs text-ink">m_b = 0</code>{" "}
                head directly. Buckets exceeding <Pow2 exp={8} /> leaves subdivide into{" "}
                <code className="font-mono text-xs text-ink">256</code>-leaf sub-epochs.
              </p>
              <div className="overflow-x-auto border-y border-ink/12 bg-paper-lift/65">
                <pre className="px-3.5 py-3 font-mono text-xs leading-[1.65] text-ink whitespace-pre">
                  {SPEC_TLOG_SEAL_ALGO}
                </pre>
              </div>
            </div>

            {/* 10.2 Curve-bucket salted quarantine commitments */}
            <div className="max-w-[66ch] space-y-2.5 text-sm leading-[1.7] text-ink-body">
              <h4 className="font-editorial italic text-base font-medium text-ink">
                10.2 Curve-bucket salted quarantine commitments
              </h4>
              <p>
                An unsalted digest over a withheld submission is not a hiding commitment (
                <code className="font-mono text-xs text-ink">draft-sullivan-cfrg-raae-04</code>{" "}
                §4.7.3): under deterministic RFC 6979 ECDSA and Ed25519 signatures, an observer who
                also recovers <code className="font-mono text-xs text-ink">d</code> can test
                candidate bundles offline. On <code className="font-mono text-xs text-ink">HTTP 202</code>,
                the server samples a fresh <code className="font-mono text-xs text-ink">32</code>-byte
                randomizer <code className="font-mono text-xs text-ink">rand_32B</code>, logs only
                a <code className="font-mono text-xs text-ink">0x02</code> leaf holding{" "}
                <code className="font-mono text-xs text-ink">
                  C = SHA-256(&quot;ecdlp.live:quarantine-commit:v1:&quot; || rand_32B || digest_input)
                </code>{" "}
                inside the curve&apos;s or Vault key&apos;s bucket, and returns{" "}
                <code className="font-mono text-xs text-ink">rand_32B</code> privately in{" "}
                <code className="font-mono text-xs text-ink">receipt.quarantineLog</code>.
              </p>
              <p>
                Public bucket proofs expose only{" "}
                <code className="font-mono text-xs text-ink">(0x02, idx, received_ms, solve_ms, C)</code>{" "}
                matching the per-curve pending count while keeping handle, signature, and{" "}
                <code className="font-mono text-xs text-ink">binding</code> private. The submitter
                can prove arrival priority independently by revealing{" "}
                <code className="font-mono text-xs text-ink">(rand_32B, digest_input)</code> against
                the sealed Landmark. On approval, the public{" "}
                <code className="font-mono text-xs text-ink">0x01</code> leaf appends to the same
                bucket linking back to <code className="font-mono text-xs text-ink">(q_idx, C)</code>.
              </p>
            </div>

            {/* 10.3 Adaptive Tapered Schedule & MTL Mode */}
            <div className="space-y-3">
              <div className="flex items-baseline justify-between gap-3">
                <h4 className="font-editorial italic text-base font-medium text-ink">
                  10.3 Tapered time buckets, MTL mode signed ladders, and time anchoring
                </h4>
                <CopyTextButton
                  copyKey="tlog-mtl"
                  copiedKey={copiedKey}
                  onCopy={() => copy("tlog-mtl", SPEC_TLOG_MTL_ALGO)}
                />
              </div>

              <div className="sm:overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs border-t border-t-ink/24 border-b border-b-ink/12">
                  <thead>
                    <tr className="border-b border-ink/18 text-[11px] text-ink-muted">
                      <th scope="col" className="py-2 pr-4 font-medium">UTC window</th>
                      <th scope="col" className="py-2 pr-4 font-medium">Phase</th>
                      <th scope="col" className="py-2 pr-4 font-medium">Cadence</th>
                      <th scope="col" className="py-2 font-medium text-right">Slots / day</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-ink/12">
                    {TLOG_TAPERED_PHASES.map((p) => (
                      <tr key={p.phase}>
                        <td className="py-2 pr-4 font-mono text-ink tabular">{p.windowUtc}</td>
                        <td className="py-2 pr-4 text-ink-body">{p.label}</td>
                        <td className="py-2 pr-4 font-mono text-ink-body tabular">
                          {p.cadenceSec < 60
                            ? `${p.cadenceSec}s`
                            : p.cadenceSec < 3600
                              ? `${p.cadenceSec / 60}m`
                              : `${p.cadenceSec / 3600}h`}
                        </td>
                        <td className="py-2 font-mono text-ink tabular text-right">{p.slotCount}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <p className="max-w-[66ch] text-sm leading-[1.68] text-ink-body">
                Empty windows emit no checkpoint. Each sealed time bucket signs the compact
                binary-rung Ladder (<code className="font-mono text-xs text-ink">&lt;= 16</code>{" "}
                rungs across a full year) once with FIPS 204{" "}
                <code className="font-mono text-xs text-ink">ML-DSA-65</code> (
                <code className="font-mono text-xs text-ink">3,309 B</code>). Individual proofs carry{" "}
                <code className="font-mono text-xs text-ink">0 B</code> of post-quantum signature
                via Condensed paths (<code className="font-mono text-xs text-ink">&lt;= 460 B</code>,
                backward-compatible with older cached ladders per MTL §6.8) or bundle the Signed
                Ladder for zero-network verification. Each checkpoint embeds a verified{" "}
                <code className="font-mono text-xs text-ink">drand quicknet</code> round (
                <code className="font-mono text-xs text-ink">not-before</code>) and accepts optional
                externally signed timestamp attestations (
                <code className="font-mono text-xs text-ink">not-after</code>) while{" "}
                <code className="font-mono text-xs text-ink">ML-DSA-65</code> protects the Ladder
                itself post-quantum.
              </p>

              <div className="overflow-x-auto border-y border-ink/12 bg-paper-lift/65">
                <pre className="px-3.5 py-3 font-mono text-xs leading-[1.65] text-ink whitespace-pre">
                  {SPEC_TLOG_MTL_ALGO}
                </pre>
              </div>
            </div>
          </section>

          {/* Clause 11: Golden Test Vectors */}
          <section id="spec-11" className="border-t border-ink/12 pt-6 space-y-5 scroll-mt-20">
            <h3 className="font-editorial text-[22px] font-medium tracking-[-0.015em] text-ink">
              11. Golden test vectors
            </h3>
            <p className="max-w-[66ch] text-sm leading-[1.68] text-ink-body">
              Independent implementations MUST match every output below byte for byte. Every vector
              is checked continuously against both the TypeScript verifier and the Rust{" "}
              <code className="font-mono text-xs text-ink">ecdlp-core</code> crate.
            </p>

            {/* 11.1 Beacon vector */}
            <div className="space-y-2">
              <h4 className="font-editorial italic text-base font-medium text-ink">
                11.1 drand quicknet beacon ({PROTOCOL_GOLDEN_VECTORS.beacon.utcDate}, round{" "}
                {PROTOCOL_GOLDEN_VECTORS.beacon.round})
              </h4>
              <div className="overflow-x-auto border-y border-ink/12 bg-paper-lift/65 px-3.5 py-3 font-mono text-[11px] leading-[1.65] text-ink-body space-y-1 [overflow-wrap:anywhere] select-all">
                <div>
                  <span className="text-ink-muted select-none">utcDate / round / beacon_time_sec: </span>
                  {PROTOCOL_GOLDEN_VECTORS.beacon.utcDate} / {PROTOCOL_GOLDEN_VECTORS.beacon.round} /{" "}
                  {PROTOCOL_GOLDEN_VECTORS.beacon.beaconTimeSec}
                </div>
                <div>
                  <span className="text-ink-muted select-none">randomness_32B: </span>
                  {PROTOCOL_GOLDEN_VECTORS.beacon.randomnessHex}
                </div>
                <div>
                  <span className="text-ink-muted select-none">sig_48B: </span>
                  {PROTOCOL_GOLDEN_VECTORS.beacon.signatureHex}
                </div>
              </div>
            </div>

            {/* 11.2 Derivation vectors */}
            <div className="space-y-2">
              <h4 className="font-editorial italic text-base font-medium text-ink">
                11.2 RFC 9380 key derivation ({PROTOCOL_GOLDEN_VECTORS.derivationRound.utcDate},
                round {PROTOCOL_GOLDEN_VECTORS.derivationRound.round})
              </h4>
              <div className="text-xs font-mono text-ink-secondary [overflow-wrap:anywhere] select-all">
                <span className="text-ink-muted select-none">randomness_32B = </span>
                {PROTOCOL_GOLDEN_VECTORS.derivationRound.randomnessHex}
              </div>
              <div className="sm:overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs border-t border-t-ink/24 border-b border-b-ink/12">
                  <tbody className="divide-y divide-ink/12">
                    {activeDerivationVectors.map((v) => (
                      <tr key={v.curveId} className="block sm:table-row align-top py-2 sm:py-0">
                        <th
                          scope="row"
                          className="block sm:table-cell sm:py-2 sm:pr-4 font-mono font-medium text-ink sm:w-[190px]"
                        >
                          <div>{v.curveId}</div>
                          <div className="font-sans text-[11px] font-normal text-ink-muted">
                            {v.pathLabel}
                          </div>
                        </th>
                        <td className="block sm:table-cell pt-1 sm:py-2 font-mono text-[11px] text-ink-body [overflow-wrap:anywhere] select-all space-y-0.5">
                          <div>
                            <span className="text-ink-muted select-none">Q = </span>
                            {v.compressedHex}
                          </div>
                          {v.secondaryHex && (
                            <div>
                              <span className="text-ink-muted select-none">
                                {v.secondaryLabel} ={" "}
                              </span>
                              {v.secondaryHex}
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* 11.3 Signing & binding vectors */}
            <div className="space-y-2">
              <h4 className="font-editorial italic text-base font-medium text-ink">
                11.3 Signature verification &amp; binding commitment vectors (known test scalars)
              </h4>
              <div className="divide-y divide-ink/12 border-y border-ink/12">
                {activeSigningVectors.map((v) => (
                  <div
                    key={v.curveId}
                    className="py-2.5 space-y-1 font-mono text-[11px] leading-[1.6] text-ink-body [overflow-wrap:anywhere] select-all"
                  >
                    <div className="font-sans text-xs font-medium text-ink select-none">
                      <code className="font-mono">{v.curveId}</code>{" "}
                      <span className="font-normal text-ink-muted">({v.schemeNote})</span>
                    </div>
                    <div>
                      <span className="text-ink-muted select-none">d = </span>
                      {v.scalarHex}
                    </div>
                    <div>
                      <span className="text-ink-muted select-none">Q = </span>
                      {v.publicKeyCompressedHex}
                    </div>
                    <div>
                      <span className="text-ink-muted select-none">msg = </span>
                      {v.canonicalMessage}
                    </div>
                    <div>
                      <span className="text-ink-muted select-none">sig = </span>
                      {v.signatureHex}
                    </div>
                  </div>
                ))}
                <div className="py-2.5 space-y-1 font-mono text-[11px] leading-[1.6] text-ink-body [overflow-wrap:anywhere] select-all">
                  <div className="font-sans text-xs font-medium text-ink select-none">
                    Length-prefixed <code className="font-mono">binding</code> commitment (SHA-512)
                  </div>
                  <div>
                    <span className="text-ink-muted select-none">x = </span>
                    &quot;{PROTOCOL_GOLDEN_VECTORS.binding.xAscii}&quot; (u32_be(len) ={" "}
                    {PROTOCOL_GOLDEN_VECTORS.binding.xLenU32BeHex})
                  </div>
                  <div>
                    <span className="text-ink-muted select-none">salt (64B) = </span>
                    {PROTOCOL_GOLDEN_VECTORS.binding.saltHex}
                  </div>
                  <div>
                    <span className="text-ink-muted select-none">binding = </span>
                    {PROTOCOL_GOLDEN_VECTORS.binding.bindingHex}
                  </div>
                </div>
              </div>
            </div>

            {/* 11.4 Transparency log & MTL Mode vectors */}
            <div className="space-y-2">
              <h4 className="font-editorial italic text-base font-medium text-ink">
                11.4 Ordered transparency log &amp; MTL mode vectors (Clause 10)
              </h4>
              <div className="overflow-x-auto border-y border-ink/12 bg-paper-lift/65 px-3.5 py-3 font-mono text-[11px] leading-[1.65] text-ink-body space-y-1.5 [overflow-wrap:anywhere] select-all">
                <div>
                  <span className="text-ink-muted select-none">
                    empty SEAL bucket ({PROTOCOL_GOLDEN_VECTORS.transparencyLog.emptyBucketKey}, m_b=0):{" "}
                  </span>
                  {PROTOCOL_GOLDEN_VECTORS.transparencyLog.emptyBucketHeadHex}
                </div>
                <div>
                  <span className="text-ink-muted select-none">
                    1-leaf SEAL bucket ({PROTOCOL_GOLDEN_VECTORS.transparencyLog.publicBucketKey}, ecdlp-36 vector):{" "}
                  </span>
                  {PROTOCOL_GOLDEN_VECTORS.transparencyLog.publicBucketHeadHex}
                </div>
                <div>
                  <span className="text-ink-muted select-none">
                    salted quarantine commit C (rand_32B={PROTOCOL_GOLDEN_VECTORS.transparencyLog.quarantineRandomizerHex.slice(0, 16)}…):{" "}
                  </span>
                  {PROTOCOL_GOLDEN_VECTORS.transparencyLog.quarantineCommitmentHex}
                </div>
                <div>
                  <span className="text-ink-muted select-none">MTL SID (ML-DSA-65-MTL-SHAKE-192, test seed 00..1f): </span>
                  {PROTOCOL_GOLDEN_VECTORS.transparencyLog.mtlSidHex}
                </div>
                <div>
                  <span className="text-ink-muted select-none">MTL H_leaf(0) / H_leaf(1) / H_int(0, 1): </span>
                  {PROTOCOL_GOLDEN_VECTORS.transparencyLog.mtlLeaf0HashHex} /{" "}
                  {PROTOCOL_GOLDEN_VECTORS.transparencyLog.mtlLeaf1HashHex} /{" "}
                  {PROTOCOL_GOLDEN_VECTORS.transparencyLog.mtlInt01HashHex}
                </div>
              </div>
            </div>
          </section>
        </article>
      )}

      {/* ===================================================================== */}
      {/* TAB 3: REST API REFERENCE                                             */}
      {/* ===================================================================== */}
      {activeTab === "api" && (
        <article role="tabpanel" id="api" className="space-y-10 scroll-mt-20">
          <header className="space-y-4">
            <h2 className="font-editorial text-[22px] font-medium tracking-[-0.015em] text-ink leading-tight">
              Public REST API
            </h2>
            <p className="max-w-[66ch] text-sm leading-[1.68] text-ink-body">
              Public endpoints return UTF-8 JSON with no authentication. Write and dry-run endpoints
              (<code className="font-mono text-xs text-ink">/api/verify</code>,{" "}
              <code className="font-mono text-xs text-ink">/api/submissions</code>, and Vault
              equivalents) send <code className="font-mono text-xs text-ink">Cache-Control: no-store</code>.
            </p>

            {/* Open-paper transport & rate-limit summary */}
            <dl className="border-y border-ink/12 py-3 grid grid-cols-2 sm:grid-cols-4 gap-x-5 gap-y-2.5 text-xs">
              <div className="min-w-0">
                <dt className="text-[11px] text-ink-muted">Base URL</dt>
                <dd className="font-mono text-ink mt-0.5">https://ecdlp.live</dd>
              </div>
              <div className="min-w-0">
                <dt className="text-[11px] text-ink-muted">Max POST body</dt>
                <dd className="font-mono text-ink mt-0.5 tabular">4,096 bytes (413)</dd>
              </div>
              <div className="min-w-0">
                <dt className="text-[11px] text-ink-muted">Rate limit</dt>
                <dd className="font-mono text-ink mt-0.5 tabular">20 req / 60s (429)</dd>
              </div>
              <div className="min-w-0">
                <dt className="text-[11px] text-ink-muted">JSON keys</dt>
                <dd className="font-mono text-ink mt-0.5">snake_case (camelCase ok)</dd>
              </div>
            </dl>
          </header>

          {/* Group 1: Challenge, Beacon & Leaderboard Reads */}
          <section className="space-y-2.5">
            <h3 className="font-editorial italic text-base font-medium text-ink-secondary">
              Challenge, beacon, and leaderboard reads
            </h3>
            <EndpointList endpoints={readEndpoints} />
          </section>

          {/* Group 2: Verification & Submissions */}
          <section className="space-y-2.5">
            <h3 className="font-editorial italic text-base font-medium text-ink-secondary">
              Verification and proof submissions
            </h3>
            <EndpointList endpoints={writeEndpoints} />
          </section>

          {/* Group 3: The Vault */}
          <section className="space-y-2.5">
            <h3 className="font-editorial italic text-base font-medium text-ink-secondary">
              The Vault (famous public keys)
            </h3>
            <EndpointList endpoints={vaultEndpoints} />
          </section>

          {/* Group 4: Ordered Transparency Log (Clause 10, Beta) */}
          <section className="space-y-2.5">
            <h3 className="font-editorial italic text-base font-medium text-ink-secondary">
              Ordered transparency log (Clause 10 · beta)
            </h3>
            <EndpointList endpoints={tlogEndpoints} />
          </section>

          {/* Group 5: Feeds & Machine-Readable Docs */}
          <section className="space-y-2.5">
            <h3 className="font-editorial italic text-base font-medium text-ink-secondary">
              Feeds and machine-readable indexes
            </h3>
            <EndpointList endpoints={feedEndpoints} />
          </section>

          {/* HTTP status codes */}
          <section className="space-y-2.5">
            <h3 className="font-editorial italic text-base font-medium text-ink-secondary">
              HTTP status codes
            </h3>
            <div className="sm:overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs border-t border-t-ink/24 border-b border-b-ink/12">
                <tbody className="divide-y divide-ink/12">
                  {statusRows.map((row) => (
                    <tr key={row.code} className="block sm:table-row align-top py-2 sm:py-0">
                      <th
                        scope="row"
                        className="block sm:table-cell sm:py-2 sm:pr-4 font-mono font-medium text-ink sm:w-[160px] whitespace-nowrap"
                      >
                        {row.code}
                      </th>
                      <td className="block sm:table-cell pt-0.5 sm:py-2 text-ink-body text-xs leading-relaxed">
                        {row.meaning}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* Copyable curl quickstart */}
          <section className="space-y-2.5">
            <div className="flex items-baseline justify-between gap-3">
              <h3 className="font-editorial italic text-base font-medium text-ink-secondary">
                Quickstart with curl
              </h3>
              <CopyTextButton
                copyKey="curl-example"
                copiedKey={copiedKey}
                onCopy={() => copy("curl-example", curlExample)}
              />
            </div>
            <div className="overflow-x-auto border-y border-ink/12 bg-paper-lift/65">
              <pre className="px-3.5 py-3.5 font-mono text-xs leading-[1.65] text-ink whitespace-pre">
                {curlExample}
              </pre>
            </div>
          </section>
        </article>
      )}

      {/* Next Steps */}
      <section className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-t border-ink/12 pt-5">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
          <Link
            to="/algorithms"
            className="editorial-link inline-flex items-center gap-1.5 text-oxblood font-medium"
          >
            <span>ECDLP algorithms &amp; Pollard&apos;s rho</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
          <Link to="/pairings" className="editorial-link text-ink-subtle">
            Pairing ladder
          </Link>
          <Link to="/hall-of-fame" className="editorial-link text-ink-subtle">
            Hall of Fame
          </Link>
        </div>

        <Button variant="primary" size="md" onClick={() => navigate("/curve/ecdlp-36")}>
          <span>Solve today&apos;s 36-bit challenge</span>
          <ArrowRight className="h-3.5 w-3.5" />
        </Button>
      </section>
    </main>
  );
}
