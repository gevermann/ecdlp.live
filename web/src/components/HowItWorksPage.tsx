import { Fragment, useEffect, useState, type CSSProperties } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import { ArrowLeft, ArrowRight, Check, Copy, ExternalLink } from "lucide-react";
import { CurveGlyph } from "@/components/CurveGlyph";
import { OfflineBundleVerifier } from "@/components/OfflineBundleVerifier";
import { isStagingEnvironment } from "@/components/StagingBanner";
import { Pow2, Sub } from "@/components/MathText";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/format";
import { CURVE_PRESENTATION } from "@/lib/humanCopy";
import { buildPlainTextProtocolSpec } from "@/lib/protocolSpec";
import { useCopyFeedback } from "@/lib/useCopyFeedback";
import {
  CLIENT_META_MAX_LEN,
  DRAND_QUICKNET,
  getActiveAuxiliaryCurves,
  getActiveCurves,
  getActivePairingCurves,
  getActivePairingLadderCurves,
  getActivePrimeCurves,
  getActivePrimeLadderCurves,
  getCurveMeta,
  H2C_DERIVATION_VERSION,
  isBelowProductionLine,
  isCurveActiveOnDate,
  OFFLINE_VALIDATION_MIN_SECURITY_BITS,
  RFC9380_SPECS,
  SMALL_AND_112_PARAMS,
  todayUtcDate,
  type BigIntWeierstrassCurveId,
} from "@worker/curves";
import { FOURQ_COFACTOR, FOURQ_D, FOURQ_G, FOURQ_N, FOURQ_P } from "@worker/fourq";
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
  const isCopied = copiedKey === copyKey;
  return (
    <button
      type="button"
      onClick={onCopy}
      className={cn(
        "inline-flex items-center gap-1 py-1 px-2 -my-1 text-xs text-ink-secondary hover:text-oxblood transition-colors cursor-pointer",
        className
      )}
    >
      {isCopied ? (
        <>
          <Check className="h-3 w-3 text-moss shrink-0" />
          <span className="text-moss">Copied</span>
        </>
      ) : (
        <>
          <Copy className="h-3 w-3 shrink-0" />
          <span>{label}</span>
        </>
      )}
    </button>
  );
}

function EndpointList({ endpoints }: { endpoints: readonly ApiEndpointDoc[] }) {
  return (
    <ul className="divide-y divide-ink/8 border-t-[1.5px] border-t-ink/26 border-b border-b-ink/20 bg-paper-lift/65">
      {endpoints.map((ep) => (
        <li key={`${ep.method}:${ep.path}`} className="px-3.5 sm:px-4 py-3 space-y-1">
          <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5 font-mono text-[12px]">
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
              <span className="text-ink-subtle text-[11.5px] [overflow-wrap:anywhere]">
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
  const activePrimeLadder = getActivePrimeLadderCurves(today, includeScheduled);
  const activePairingLadder = getActivePairingLadderCurves(today, includeScheduled);
  const activeAuxiliary = getActiveAuxiliaryCurves(today, includeScheduled);

  const hasFourQ = isCurveActiveOnDate("fourq", today, includeScheduled);
  const hasCurve125 = isCurveActiveOnDate("curve125", today, includeScheduled);
  const hasEd448 = isCurveActiveOnDate("ed448", today, includeScheduled);
  const hasP521 = isCurveActiveOnDate("p521", today, includeScheduled);
  const hasBp256 = isCurveActiveOnDate("brainpoolp256r1", today, includeScheduled);
  const hasCp3 = isCurveActiveOnDate("cp3-240", today, includeScheduled);
  const hasMnt6 = isCurveActiveOnDate("mnt6-159", today, includeScheduled);
  const hasMnt4298 = isCurveActiveOnDate("mnt4-298", today, includeScheduled);
  const hasSecp144k1 = isCurveActiveOnDate("secp144k1", today, includeScheduled);

  const hardestPrimeName =
    activePrimeLadder[activePrimeLadder.length - 1]?.displayName ?? "P-384";
  const weierstrassCount = activeCurves.filter(
    (c) => c.id !== "ed25519" && c.id !== "ed448" && c.id !== "fourq"
  ).length;
  const activeCustomParamIds = (
    Object.keys(SMALL_AND_112_PARAMS) as BigIntWeierstrassCurveId[]
  ).filter((id) => isCurveActiveOnDate(id, today, includeScheduled));
  const activeCustomPrimeIds = activeCustomParamIds.filter(
    (id) => getCurveMeta(id).track === "prime"
  );
  const activeCustomPairingIds = activeCustomParamIds.filter(
    (id) => getCurveMeta(id).track === "pairing"
  );

  const auxListText = activeAuxiliary
    .map((c) => (c.id === "fourq" ? "FourQ over GF((2¹²⁷ − 1)²)" : c.displayName))
    .join(", ");

  const sswuExtras = [
    hasBp256 ? "BrainpoolP256r1" : null,
    "MNT4-126",
    hasCp3 ? "CP3-240" : null,
    hasMnt6 ? "MNT6-159" : null,
    hasMnt4298 ? "MNT4-298" : null,
  ].filter((x): x is string => Boolean(x));
  const sswuListText =
    sswuExtras.length <= 1
      ? `other prime curves and ${sswuExtras[0]}`
      : `other prime curves, ${sswuExtras.slice(0, -1).join(", ")}, and ${sswuExtras[sswuExtras.length - 1]}`;

  const beaconAnchorFormula = `midnight_utc_sec = floor(Date.UTC(YYYY, MM - 1, DD) / 1000)
round            = ceil((midnight_utc_sec - ${DRAND_QUICKNET.genesisTimeSec}) / ${DRAND_QUICKNET.periodSec}) + 1
beacon_time_sec  = ${DRAND_QUICKNET.genesisTimeSec} + (round - 1) * ${DRAND_QUICKNET.periodSec}

randomness_32B   == SHA-256(sig_48B)
msg_32B          =  SHA-256(u64_be(round))
e(sig_G1, G2)    == e(H_G1(msg_32B), group_public_key_G2)
drand_dst        =  "BLS_SIG_BLS12381G1_XMD:SHA-256_SSWU_RO_NUL_"`;

  const derivationFormula = `map_ver  = ${H2C_DERIVATION_VERSION}
h2c_msg  = ASCII("ecdlp.live:v1:round:") || ASCII(decimal(round)) || ASCII(":") || randomness_32B
DST      = ASCII("ECDLP.LIVE-V1-with-") || SUITE_ID
u0, u1   = hash_to_field(h2c_msg, DST, count = 2, L = suite.L)
P        = map_to_curve(u0) + map_to_curve(u1)
Q        = clear_cofactor(P)            # [h]P where h > 1; identity when h = 1
assert     Q != O and Q != G            # counter is always 0
pubkey   = SEC1_v2_compressed(Q) | RFC8032_compressed(Q)${hasFourQ ? " | FourQ_32B_compressed(Q)" : ""}`;

  const wireFormatRows: ReadonlyArray<{ label: string; spec: string }> = [
    {
      label: `Weierstrass public keys (${weierstrassCount} curves)`,
      spec: `Canonical SEC 1 v2.0 compressed 02/03 || X (1 + coordBytes, big-endian); uncompressed 04 || X || Y (1 + 2 * coordBytes) also accepted on input.${hasCurve125 ? " Curve125 also exposes its birational Montgomery u-coordinate." : ""}`,
    },
    {
      label: hasFourQ
        ? "Edwards & Q-curve public keys (Ed25519, Ed448, FourQ)"
        : hasEd448
          ? "Edwards public keys (Ed25519, Ed448)"
          : "Edwards public keys (Ed25519)",
      spec: hasFourQ
        ? "32-byte (Ed25519) or 57-byte (Ed448) little-endian compressed y with x sign bit per RFC 8032 (RFC 7748 X25519 / X448 u-coordinates also shown); 32-byte canonical FourQlib compressed y0 || y1 (y0, y1 < 2^127 - 1, bit 127 clear, bit 255 = sign bit) for FourQ."
        : hasEd448
          ? "32-byte (Ed25519) or 57-byte (Ed448) little-endian compressed y with x sign bit per RFC 8032 (RFC 7748 X25519 / X448 u-coordinates also shown)."
          : "32-byte little-endian compressed y with x sign bit per RFC 8032 (RFC 7748 X25519 u-coordinate also shown).",
    },
    {
      label: `ECDSA signatures (${weierstrassCount} curves)`,
      spec: "Fixed-width IEEE P1363 r || s (2 * scalarBytes, big-endian). ASN.1 DER MUST be rejected. Strict low-s canonical bound 1 <= s <= floor(n / 2). Random or RFC 6979 nonces accepted.",
    },
    {
      label: hasFourQ ? "EdDSA & SchnorrQ signatures" : "EdDSA signatures",
      spec: hasFourQ
        ? "64-byte Ed25519 or 114-byte Ed448 strict RFC 8032 (R || S, little-endian); 64-byte strict FourQ SchnorrQ R || S (32-byte canonical R || 32-byte little-endian S)."
        : hasEd448
          ? "64-byte Ed25519 or 114-byte Ed448 strict RFC 8032 (R || S, little-endian)."
          : "64-byte Ed25519 strict RFC 8032 (R || S, little-endian).",
    },
    {
      label: "Hex encoding grammar",
      spec: "Even-length ASCII hex matching ^(?:0x)?[0-9a-fA-F\\s:]+$, max 512 chars. Whitespace, colons, and optional 0x prefix are stripped before decoding; stored and returned as lowercase hex without prefix.",
    },
  ];

  const digestRows: ReadonlyArray<{ scope: string; digest: string }> = [
    {
      scope: "Daily curve challenge message",
      digest: "UTF-8 ASCII string: ecdlp.live|v1|<curve_id>|<round>|<handle>",
    },
    {
      scope: "The Vault (famous public keys)",
      digest: "UTF-8 ASCII string: ecdlp.live|v1|special|<slug>|<handle>",
    },
    {
      scope: "ECDSA hash assignment",
      digest: `SHA-256 on all ECDSA curves except P-384 (SHA-384)${hasP521 ? " and P-521 (SHA-512)" : ""}. When digest_bits > bitlen(n), truncate to leftmost bitlen(n) bits (FIPS 186-4 bits2int) then reduce mod n.`,
    },
    {
      scope: hasFourQ ? "EdDSA & SchnorrQ hash assignment" : "EdDSA hash assignment",
      digest: `Ed25519: SHA-512 (RFC 8032 §5.1.7)${hasEd448 ? "; Ed448: SHAKE256 with 114-byte output and dom4(0, \"\") (RFC 8032 §5.2.7)" : ""}${hasFourQ ? "; FourQ SchnorrQ: low 32 bytes of SHA-512(R || Q || msg) as little-endian integer mod N" : ""}.`,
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
    "handle": "your_handle",
    "signatureHex": "<canonical low-s IEEE P1363 / RFC 8032 / SchnorrQ hex>"
  }
}`;

  const readEndpoints: readonly ApiEndpointDoc[] = [
    {
      method: "GET",
      path: "/api/overview?date=YYYY-MM-DD",
      summary: `All ${activeCurves.length} active curves, verified drand beacon, all-time records, pending counts, and global breach state.`,
    },
    {
      method: "GET",
      path: "/api/leaderboard?scope=daily|alltime&curve=all|<curve_id>&track=prime|pairing&date=YYYY-MM-DD",
      summary:
        "Tiered proof ledger (daily fastest only for <=32-bit effective work: ECDLP-36/52/64, SS-36/52; all proofs for larger curves).",
    },
    {
      method: "GET",
      path: "/api/curve/<curve_id>?date=YYYY-MM-DD",
      summary: "Single-curve public key Q, encodings, daily and all-time proofs, and 30-day history.",
    },
    {
      method: "GET",
      path: "/api/history?end=YYYY-MM-DD&days=N",
      summary: "Past UTC challenge days with drand quicknet beacons and derived daily public keys.",
    },
    {
      method: "GET",
      path: "/api/hall-of-fame",
      summary: "Fastest verified breaks per curve across all tracks, ranked by elapsed time since 00:00 UTC.",
    },
    {
      method: "GET",
      path: "/api/solver/<handle>?curve=all|<curve_id>&limit=100&offset=0",
      summary: "Per-handle personal bests across curves and chronological verified proof ledger.",
    },
    {
      method: "GET",
      path: "/api/proof/<id>/bundle",
      summary: "Standalone ecdlp.live/offline-verification-bundle/v1 JSON bundle for any published daily proof.",
    },
    {
      method: "GET",
      path: "/api/beacon/daily?date=YYYY-MM-DD",
      summary: "Verified drand quicknet anchor beacon for a UTC calendar date.",
    },
    {
      method: "GET",
      path: "/api/beacon/<round>",
      summary: "Verified drand quicknet anchor beacon by round number.",
    },
    {
      method: "GET",
      path: "/api/health",
      summary: "Service version, environment, active curve count, current UTC date, and current drand round.",
    },
  ];

  const writeEndpoints: readonly ApiEndpointDoc[] = [
    {
      method: "POST",
      path: "/api/verify",
      body: "{ curve_id, round, handle, signature_hex, public_key_hex? }",
      summary: `Stateless ${activeCurves.length}-curve verifier for dry-running signatures against daily or custom public keys without recording anything.`,
    },
    {
      method: "POST",
      path: "/api/submissions",
      body: "{ curve_id, round, handle, signature_hex, public_key_hex?, compute_ms?, client_meta? }",
      summary: `Submit a verified break. Publishes immediately (HTTP 201) below 2^${OFFLINE_VALIDATION_MIN_SECURITY_BITS} effective work; locks timestamp and enters private offline validation (HTTP 202) at or above 2^${OFFLINE_VALIDATION_MIN_SECURITY_BITS} or below the Production Use Line.`,
    },
    {
      method: "GET",
      path: "/api/pending-status/<receipt_token>",
      summary: "Poll private offline-validation status (pending, approved, or rejected) using the opaque receipt token returned in HTTP 202.",
    },
  ];

  const vaultEndpoints: readonly ApiEndpointDoc[] = [
    {
      method: "GET",
      path: "/api/special",
      summary: `All ${SPECIAL_KEYS.length} famous real-world public keys in The Vault with breach and pending-validation counts.`,
    },
    {
      method: "GET",
      path: "/api/special/<slug>",
      summary: "Single Vault target public key, cryptographic provenance, wire encodings, and verified breaks.",
    },
    {
      method: "POST",
      path: "/api/special/<slug>/verify",
      body: "{ handle, signature_hex, public_key_hex? }",
      summary: "Stateless dry-run verifier for any Vault target key (or a custom test key).",
    },
    {
      method: "POST",
      path: "/api/special/<slug>/submissions",
      body: "{ handle, signature_hex, public_key_hex?, client_meta? }",
      summary: "Submit a Vault signature. Always locks timestamp and enters private offline validation (HTTP 202) before publishing or flipping the global canary.",
    },
    {
      method: "GET",
      path: "/api/special/proof/<id>/bundle",
      summary: "Standalone offline verification JSON bundle for a published Vault proof.",
    },
  ];

  const feedEndpoints: readonly ApiEndpointDoc[] = [
    {
      method: "GET",
      path: "/feed.xml",
      summary: "Atom feed of all-time records, daily first solves, >=64-bit breaks, and production canary alerts.",
    },
    {
      method: "GET",
      path: "/llms.txt",
      summary: "Concise Markdown index of all active curves, The Vault, and API endpoints.",
    },
    {
      method: "GET",
      path: "/llms-full.txt",
      summary: "Complete self-contained Markdown technical specification synced to active curves.",
    },
  ];

  const statusRows: ReadonlyArray<{ code: string; meaning: string }> = [
    { code: "200 OK", meaning: "Read or stateless /api/verify completed (check valid: true|false in JSON)." },
    { code: "201 Created", meaning: "Submission verified and published immediately (<2^60 effective work above Production Use Line)." },
    { code: "202 Accepted", meaning: "Signature verified and timestamp locked in private offline validation (>=2^60, Production, or Vault). Save receipt.receiptToken." },
    { code: "400 Bad Request", meaning: "Malformed JSON, invalid handle/hex/curve_id, non-anchor/future round, or pre-startDate round." },
    { code: "409 Conflict", meaning: "Duplicate handle, duplicate signature, or reused r/R nonce commitment (code: reused_nonce)." },
    { code: "413 Too Large", meaning: "POST body exceeds 4,096 bytes." },
    { code: "422 Unprocessable", meaning: "Invalid public_key_hex, public key mismatch against today's derived Q, or failed cryptographic/low-s/canonical signature verification." },
    { code: "429 Rate Limited", meaning: "Exceeded 20 requests per 60 seconds on write/verify endpoints (see Retry-After: 60)." },
  ];

  const curlExample = `# 1. Dry-run a signature against today's daily challenge key (zero DB writes)
curl -sS -X POST https://ecdlp.live/api/verify \\
  -H 'content-type: application/json' \\
  -d '{
    "curve_id": "ecdlp-36",
    "round": 34628212,
    "handle": "your_handle",
    "signature_hex": "<20-hex-char IEEE P1363 low-s r||s>"
  }'

# 2. Submit a verified break (returns 201 Published or 202 pending_validation)
curl -sS -X POST https://ecdlp.live/api/submissions \\
  -H 'content-type: application/json' \\
  -d '{
    "curve_id": "ecdlp-36",
    "round": 34628212,
    "handle": "your_handle",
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
    <main className="mx-auto w-full max-w-[920px] flex-1 px-5 pt-8 sm:px-8 space-y-10">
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
          <h1 className="font-editorial text-[28px] sm:text-[36px] font-medium tracking-[-0.02em] text-ink leading-[1.12]">
            How it works
          </h1>
          <p className="text-[13.5px] sm:text-[14px] text-ink-secondary max-w-[66ch]">
            Daily drand challenges, the formal{" "}
            <code className="font-mono text-[12.5px] text-ink">ecdlp.live-v1</code> protocol
            specification, and the public REST API.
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
                    "pb-2.5 -mb-px text-[14px] transition-colors border-b-2 whitespace-nowrap",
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
            {activeTab === "explanation" && (
              <Link to="/protocol" className="editorial-link text-oxblood">
                Read formal spec →
              </Link>
            )}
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
        <div role="tabpanel" className="space-y-14">
          {/* Overview & purpose, with the watchful canary filling the right column */}
          <section
            id="overview"
            className="grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_224px] gap-8 md:gap-10 items-start scroll-mt-20"
          >
            <div className="order-2 md:order-1 space-y-4 max-w-[66ch] text-[14.5px] leading-[1.7] text-ink-body">
              <h2 className="font-editorial text-[24px] sm:text-[27px] font-medium tracking-[-0.015em] text-ink leading-tight">
                The daily challenge
              </h2>

              <p>
                Every day at 00:00 UTC, <span className="font-medium text-ink">ecdlp.live</span>{" "}
                publishes {activeCurves.length} fresh elliptic-curve public keys Q across two
                curated main ladders ({activePrimeLadder.length} prime-field curves from ECDLP-36
                through {hardestPrimeName} and {activePairingLadder.length}{" "}
                <Link to="/pairings" className="editorial-link text-oxblood">
                  pairing-friendly curves
                </Link>{" "}
                from SS-36 through BLS12-381)
                {activeAuxiliary.length > 0 && (
                  <>
                    {" "}
                    plus {activeAuxiliary.length} auxiliary{" "}
                    {activeAuxiliary.length === 1 ? "challenge" : "challenges"} ({auxListText})
                    tucked beneath The Vault bar on the home page
                  </>
                )}
                . Across both tracks, {activePrimeCurves.length} curves target{" "}
                {hasFourQ ? "prime/extension" : "prime-field"} generic ECDLP and{" "}
                {activePairingCurves.length} target pairing-friendly two-front security.
              </p>

              <p>
                Given a curve generator G and target point Q = [d]G, finding d is the Elliptic Curve
                Discrete Logarithm Problem (ECDLP). To claim a solve without revealing d, use it to
                sign{" "}
                <code className="bg-paper-lift/80 px-1.5 py-0.5 font-mono text-[12.5px] text-oxblood [overflow-wrap:anywhere]">
                  ecdlp.live|v1|&lt;curve_id&gt;|&lt;round&gt;|&lt;handle&gt;
                </code>{" "}
                and submit the signature. Including your handle inside the message stops anyone from
                hijacking your submission in transit. If a valid signature ever lands on a curve
                below the Production Use Line, it is timestamp-locked and held for independent
                offline validation before publishing and switching the site into breach alert mode.
              </p>

              <p>
                The leaderboard establishes verifiable empirical upper bounds on how long it takes
                to break elliptic-curve cryptography across security levels. It does not establish
                lower bounds or asymptotic complexity, and an unsolved curve only means no solution
                has been submitted, not that no fast attack exists.
              </p>

              <p>
                Alongside the daily drand ladder,{" "}
                <Link to="/vault" className="editorial-link text-oxblood">
                  The Vault
                </Link>{" "}
                tracks {SPECIAL_KEYS.length} famous real-world public keys (including Satoshi&apos;s
                Genesis Block #0, the 31,000 BTC dormant whale, Robinhood&apos;s cold wallet,
                Dual_EC_DRBG point Q, the .com DNSSEC KSK, Cloudflare Nimbus2027, DigiCert Global
                Root G3, ISRG Root X2, GitHub&apos;s SSH host key, and the BN254 / Ethereum KZG /
                drand ceremony keys).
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

          {/* Fairness & independent verification */}
          <section id="fairness" className="space-y-4 scroll-mt-20">
            <div aria-hidden="true" className="h-[1.5px] w-12 bg-ink/32" />
            <h2 className="font-editorial text-[24px] sm:text-[27px] font-medium tracking-[-0.015em] text-ink leading-tight">
              Fairness and independent verification
            </h2>

            <div className="max-w-[66ch] space-y-4 text-[14.5px] leading-[1.7] text-ink-body">
              <p>
                Every day&apos;s targets come from the League of Entropy&apos;s public drand
                quicknet randomness beacon at 00:00 UTC, mapped directly onto each curve&apos;s
                prime-order subgroup with IETF RFC 9380{" "}
                <code className="font-mono text-[13px] text-ink">hash_to_curve</code>. Because the
                beacon output is unpredictable before midnight and Q is hashed straight onto the
                curve instead of multiplied from a chosen scalar, nobody (including the site
                operator) can precompute solutions or start early.
              </p>

              <p>
                Your browser checks the drand{" "}
                <Link to="/pairings" className="editorial-link text-oxblood">
                  BLS12-381
                </Link>{" "}
                signature and re-derives every daily public key locally. Each recorded break also
                publishes a standalone JSON bundle containing the beacon, curve suite, public key Q,
                and signature, so anyone can verify a proof offline with the open-source Rust CLI or
                zero-dependency Python verifier.
              </p>

              <p>
                Curves below <Pow2 exp={OFFLINE_VALIDATION_MIN_SECURITY_BITS} /> effective work
                publish immediately on server verification. Any submission at or above{" "}
                <Pow2 exp={OFFLINE_VALIDATION_MIN_SECURITY_BITS} /> effective work, below the
                Production Use Line, or targeting{" "}
                <Link to="/vault" className="editorial-link text-oxblood">
                  The Vault
                </Link>{" "}
                is verified on receipt, timestamp-locked (HTTP 202), and held privately as pending
                validation until confirmed with an independent offline verifier before publishing or
                flipping the global canary. For sensitive asymptotic breakthroughs, researchers can
                also bypass the server completely and deliver a{" "}
                <Link to="/protocol#spec-9" className="editorial-link text-oxblood">
                  private bilateral proof
                </Link>{" "}
                under NDA, verified with zero network requests.
              </p>

              <p>
                For the companion scholarly monograph, cryptanalytic frontier reconciliation tables,
                and open-source solver archive, visit{" "}
                <a
                  href="https://ecdlp.dev"
                  target="_blank"
                  rel="noreferrer"
                  className="editorial-link inline-flex items-center gap-1 text-ink hover:text-oxblood"
                >
                  <span>ecdlp.dev</span>
                  <ExternalLink className="h-3 w-3 shrink-0" />
                </a>
                .
              </p>
            </div>
          </section>

          {/* Calm bridge into formal Protocol & API tabs */}
          <section className="border-t border-ink/12 pt-5 flex flex-wrap items-center justify-between gap-x-6 gap-y-2.5 text-xs">
            <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
              <Link
                to="/protocol"
                className="editorial-link inline-flex items-center gap-1.5 text-oxblood font-medium"
              >
                <span>Read the formal ecdlp.live-v1 Protocol Specification</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
              <Link
                to="/protocol#verify-bundle"
                className="editorial-link inline-flex items-center gap-1.5 text-ink-secondary hover:text-oxblood"
              >
                <span>Verify an offline bundle locally</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
              <Link
                to="/how-it-works?tab=api"
                className="editorial-link inline-flex items-center gap-1.5 text-ink-secondary hover:text-oxblood"
              >
                <span>Inspect the REST API Reference</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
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
              <h2 className="font-editorial text-[24px] sm:text-[28px] font-medium tracking-[-0.015em] text-ink leading-tight">
                ecdlp.live Protocol Specification{" "}
                <span className="italic font-normal text-oxblood">v1</span>
              </h2>
              <div className="sm:hidden">
                <CopyTextButton
                  copyKey="full-spec-mobile"
                  copiedKey={copiedKey}
                  onCopy={() => copy("full-spec-mobile", buildPlainTextProtocolSpec(today, includeScheduled))}
                  label="Copy Markdown"
                  className="px-0"
                />
              </div>
            </div>

            <p className="max-w-[68ch] text-[14px] leading-[1.68] text-ink-body">
              Normative definition of daily randomness anchoring, Nothing-Up-My-Sleeve (NUMS) public
              key derivation, canonical signing payloads, strict signature verification, nonce-reuse
              rejection, submission lifecycle, and offline proof bundles for{" "}
              <span className="font-medium text-ink">ecdlp.live</span>. An independent verifier or
              solver can be implemented solely from this specification.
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
                3. Key derivation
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
                9. Private bilateral proofs
              </a>
            </nav>
          </header>

          {/* Clause 1: Scope, Notation, and Identifiers */}
          <section id="spec-1" className="space-y-3 scroll-mt-20">
            <h3 className="font-editorial text-[20px] sm:text-[22px] font-medium tracking-[-0.015em] text-ink">
              1. Scope, notation, and identifiers
            </h3>
            <div className="max-w-[68ch] space-y-2.5 text-[13.5px] leading-[1.68] text-ink-body">
              <p>
                The key words <span className="font-medium text-ink">MUST</span>,{" "}
                <span className="font-medium text-ink">MUST NOT</span>,{" "}
                <span className="font-medium text-ink">SHOULD</span>, and{" "}
                <span className="font-medium text-ink">MAY</span> in this specification are to be
                interpreted as described in RFC 2119. Concatenation of byte strings is written{" "}
                <code className="font-mono text-[12px] text-ink">||</code>.
              </p>
              <ul className="space-y-1.5 list-disc pl-5">
                <li>
                  <span className="font-medium text-ink">Byte order:</span> Big-endian (I2OSP) is
                  used for SEC 1 Weierstrass coordinates, IEEE P1363 ECDSA scalars{" "}
                  <code className="font-mono text-[12px] text-ink">r || s</code>, and drand round
                  integers <code className="font-mono text-[12px] text-ink">u64_be(round)</code>.
                  Little-endian is used for RFC 8032 Ed25519
                  {hasEd448 ? "/Ed448" : ""}
                  {hasFourQ ? " and FourQlib" : ""} encodings and scalars.
                </li>
                <li>
                  <span className="font-medium text-ink">Solver handles:</span> MUST match{" "}
                  <code className="font-mono text-[12px] text-ink">^[A-Za-z0-9_]{"{1,15}"}$</code>{" "}
                  after trimming surrounding ASCII whitespace. Handles are preserved as submitted
                  and compared exactly for deduplication.
                </li>
                <li>
                  <span className="font-medium text-ink">Optional solver metadata:</span>{" "}
                  <code className="font-mono text-[12px] text-ink">client_meta</code> MAY be
                  attached up to {CLIENT_META_MAX_LEN} printable ASCII characters; control
                  characters, Unicode BiDi overrides, and HTML/shell metacharacters MUST be
                  stripped.
                </li>
                <li>
                  <span className="font-medium text-ink">Activation gate:</span> Each curve MAY
                  define an inclusive UTC <code className="font-mono text-[12px] text-ink">startDate</code>.
                  Verifiers and APIs MUST treat a curve as inactive for any round whose UTC anchor
                  date precedes its <code className="font-mono text-[12px] text-ink">startDate</code>.
                </li>
              </ul>
            </div>
          </section>

          {/* Clause 2: Daily drand Beacon Schedule & Verification */}
          <section id="spec-2" className="space-y-3.5 scroll-mt-20">
            <h3 className="font-editorial text-[20px] sm:text-[22px] font-medium tracking-[-0.015em] text-ink">
              2. Daily drand beacon schedule and verification
            </h3>
            <p className="max-w-[68ch] text-[13.5px] leading-[1.68] text-ink-body">
              Each UTC calendar day <code className="font-mono text-[12px] text-ink">YYYY-MM-DD</code>{" "}
              (from <code className="font-mono text-[12px] text-ink">{DRAND_QUICKNET.minContestDate}</code>{" "}
              onward; Challenge #1 launched{" "}
              <code className="font-mono text-[12px] text-ink">{DRAND_QUICKNET.announcementDate}</code>)
              is anchored to the first League of Entropy{" "}
              <code className="font-mono text-[12px] text-ink">drand quicknet</code>{" "}
              (<code className="font-mono text-[12px] text-ink">bls-unchained-g1-rfc9380</code>)
              beacon emitted at or after <code className="font-mono text-[12px] text-ink">00:00:00 UTC</code>.
              Submissions for non-anchor rounds or rounds whose{" "}
              <code className="font-mono text-[12px] text-ink">beacon_time_sec</code> lies in the
              future MUST be rejected.
            </p>

            <div className="sm:overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs border-t-[1.5px] border-t-ink/26 border-b border-b-ink/20">
                <tbody className="divide-y divide-ink/8">
                  <tr className="block sm:table-row align-top py-2 sm:py-0">
                    <th scope="row" className="block sm:table-cell sm:py-2 sm:pr-4 font-medium text-ink sm:w-[210px]">
                      Chain hash
                    </th>
                    <td className="block sm:table-cell pt-0.5 sm:py-2 font-mono text-[11.5px] text-ink-body [overflow-wrap:anywhere] select-all">
                      {DRAND_QUICKNET.chainHash}
                    </td>
                  </tr>
                  <tr className="block sm:table-row align-top py-2 sm:py-0">
                    <th scope="row" className="block sm:table-cell sm:py-2 sm:pr-4 font-medium text-ink">
                      Genesis &amp; period
                    </th>
                    <td className="block sm:table-cell pt-0.5 sm:py-2 font-mono text-[11.5px] text-ink-body tabular">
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
                <span className="font-editorial italic text-[14px] text-ink-secondary">
                  Round schedule and BLS12-381 verification equations
                </span>
                <CopyTextButton
                  copyKey="beacon-formula"
                  copiedKey={copiedKey}
                  onCopy={() => copy("beacon-formula", beaconAnchorFormula)}
                />
              </div>
              <div className="overflow-x-auto border-y border-ink/12 bg-paper-lift/65">
                <pre className="px-3.5 py-3 font-mono text-[12px] leading-[1.65] text-ink whitespace-pre">
                  {beaconAnchorFormula}
                </pre>
              </div>
            </div>
          </section>

          {/* Clause 3: Deterministic NUMS Public Key Derivation */}
          <section id="spec-3" className="space-y-4 scroll-mt-20">
            <h3 className="font-editorial text-[20px] sm:text-[22px] font-medium tracking-[-0.015em] text-ink">
              3. Deterministic NUMS public key derivation ({H2C_DERIVATION_VERSION})
            </h3>
            <p className="max-w-[68ch] text-[13.5px] leading-[1.68] text-ink-body">
              Given a verified 32-byte beacon{" "}
              <code className="font-mono text-[12px] text-ink">randomness_32B</code> for anchor{" "}
              <code className="font-mono text-[12px] text-ink">round</code>, each curve&apos;s daily
              target public key <code className="font-mono text-[12px] text-ink">Q</code> MUST be
              derived via IETF RFC 9380 random-oracle{" "}
              <code className="font-mono text-[12px] text-ink">hash_to_curve</code> with zero
              try-and-increment loops (<code className="font-mono text-[12px] text-ink">counter = 0</code>).
              Implementations MUST reject if the resulting point equals the identity{" "}
              <code className="font-mono text-[12px] text-ink">O</code> or basepoint{" "}
              <code className="font-mono text-[12px] text-ink">G</code>.
            </p>

            <div className="space-y-2">
              <div className="flex items-baseline justify-between gap-3">
                <span className="font-editorial italic text-[14px] text-ink-secondary">
                  RFC 9380 derivation procedure
                </span>
                <CopyTextButton
                  copyKey="derivation"
                  copiedKey={copiedKey}
                  onCopy={() => copy("derivation", derivationFormula)}
                />
              </div>
              <div className="overflow-x-auto border-y border-ink/12 bg-paper-lift/65">
                <pre className="px-3.5 py-3 font-mono text-[12px] leading-[1.65] text-ink whitespace-pre">
                  {derivationFormula}
                </pre>
              </div>
            </div>

            {/* Expandable normative curve registries */}
            <div className="space-y-2">
              <div className="flex items-baseline justify-between gap-3">
                <span className="font-editorial italic text-[14px] text-ink-secondary">
                  Normative curve suite &amp; domain parameter tables
                </span>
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

              <div className="divide-y divide-ink/12 border-y border-ink/12">
                <details
                  open={suitesOpen}
                  onToggle={(e) => setSuitesOpen(e.currentTarget.open)}
                  className="py-3 text-xs"
                >
                  <summary className="cursor-pointer font-medium text-ink select-none">
                    RFC 9380 hash-to-curve suites, DSTs &amp; Z constants (all {activeCurves.length} active curves)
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
                        <div className="font-editorial italic text-[13.5px] text-ink-secondary">
                          {group.heading}
                        </div>
                        <div className="overflow-x-auto">
                          <table className="w-full text-left font-mono text-[11px] border-separate border-spacing-y-[2px]">
                            <thead>
                              <tr className="text-ink-muted">
                                <th className="py-1 pr-3 pl-2 font-normal">Curve</th>
                                <th className="py-1 px-3 font-normal">Suite ID</th>
                                <th className="py-1 px-3 font-normal">Spec</th>
                                <th className="py-1 px-2 font-normal text-right">L</th>
                                <th className="py-1 pl-2 pr-2 font-normal text-right">Z</th>
                              </tr>
                            </thead>
                            <tbody className="text-ink">
                              {group.list.map((c, idx) => {
                                const s = RFC9380_SPECS[c.id];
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
                                        <td colSpan={5} className="py-1.5 px-1">
                                          <div className="flex items-center gap-2.5">
                                            <span className="font-editorial italic text-[11.5px] font-medium text-prod-line shrink-0">
                                              Production use line
                                            </span>
                                            <span
                                              aria-hidden="true"
                                              className="flex-1 h-[1.25px]"
                                              style={{
                                                background:
                                                  "linear-gradient(90deg, var(--accent-prod-line) 0%, var(--accent-prod-line) 74%, transparent 100%)",
                                              }}
                                            />
                                          </div>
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
                                          <span className="font-mono text-[10px] text-ink-muted">
                                            ({c.id})
                                          </span>
                                        </Link>
                                      </td>
                                      <td className="py-1.5 px-3 whitespace-nowrap" title={`DST: ${s.dst}`}>
                                        {s.suiteId}
                                      </td>
                                      <td className="py-1.5 px-3 text-ink-subtle whitespace-nowrap">
                                        {s.rfcSection}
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
                      Domain Separation Tag per RFC 9380 §3.1:{" "}
                      <code className="font-mono text-ink">
                        ECDLP.LIVE-V1-with-&lt;SUITE_ID&gt;
                      </code>
                      . Standard production curves (Ed25519, secp256k1, P-256, P-384
                      {hasEd448 ? ", Ed448" : ""}
                      {hasP521 ? ", P-521" : ""}, and BLS12-381 G<Sub>1</Sub>) use official §8 suites;{" "}
                      {sswuListText} use §6.6.2 SSWU (with cofactor clearing{" "}
                      <code className="font-mono">[h]P</code> where <code className="font-mono">h &gt; 1</code>),
                      {hasFourQ && (
                        <>
                          {" "}
                          <code className="font-mono">FourQ</code> uses §6.7.1 Elligator 2 over{" "}
                          <code className="font-mono">GF(p²)</code> with{" "}
                          <code className="font-mono">Z = 2+i</code> and{" "}
                          <code className="font-mono">[392]P</code> cofactor clearing,
                        </>
                      )}{" "}
                      and{" "}
                      {hasSecp144k1 ? (
                        <>
                          <code className="font-mono">secp144k1</code> (
                          <code className="font-mono">a = 0, b = 7</code>) plus the supersingular
                          and BN curves
                        </>
                      ) : (
                        <>the supersingular and BN curves</>
                      )}{" "}
                      use §6.6.1 SVDW with cofactor clearing <code className="font-mono">[h]P</code>.
                    </p>
                  </div>
                </details>

                <details
                  open={customParamsOpen}
                  onToggle={(e) => setCustomParamsOpen(e.currentTarget.open)}
                  className="py-3 text-xs"
                >
                  <summary className="cursor-pointer font-medium text-ink select-none">
                    Custom &amp; non-NIST curve domain parameters (prime, pairing
                    {hasFourQ ? " & extension" : ""})
                  </summary>
                  <div className="mt-3 space-y-5">
                    {(
                      [
                        {
                          key: "prime",
                          heading: `Prime curves (${activeCustomPrimeIds.length})`,
                          ids: activeCustomPrimeIds,
                        },
                        {
                          key: "pairing",
                          heading: `Pairing-friendly curves (${activeCustomPairingIds.length})`,
                          ids: activeCustomPairingIds,
                        },
                      ] as const
                    )
                      .filter((g) => g.ids.length > 0)
                      .map((group) => (
                        <div key={group.key} className="space-y-1.5">
                          <div className="font-editorial italic text-[13.5px] text-ink-secondary">
                            {group.heading}
                          </div>
                          <div className="overflow-x-auto">
                            <table className="w-full text-left font-mono text-[11px] border-separate border-spacing-y-[2px]">
                              <thead>
                                <tr className="text-ink-muted">
                                  <th className="py-1 pr-3 pl-2 font-normal">Curve</th>
                                  <th className="py-1 px-3 font-normal">Prime p</th>
                                  <th className="py-1 px-3 font-normal">a, b</th>
                                  <th className="py-1 pl-3 pr-2 font-normal">Order n (h)</th>
                                </tr>
                              </thead>
                              <tbody className="text-ink">
                                {group.ids.map((id, idx) => {
                                  const c = SMALL_AND_112_PARAMS[id];
                                  const pres = CURVE_PRESENTATION[id];
                                  const aLabel =
                                    c.a === c.p - 3n ? "p−3" : `0x${c.a.toString(16)}`;
                                  const isFirstProd =
                                    isBelowProductionLine(id) &&
                                    (idx === 0 || !isBelowProductionLine(group.ids[idx - 1]));
                                  const washStyle = {
                                    "--row-wash": pres.rowWash,
                                    "--row-wash-hover": pres.rowWashHover,
                                  } as CSSProperties;
                                  return (
                                    <Fragment key={id}>
                                      {isFirstProd && (
                                        <tr>
                                          <td colSpan={4} className="py-1.5 px-1">
                                            <div className="flex items-center gap-2.5">
                                              <span className="font-editorial italic text-[11.5px] font-medium text-prod-line shrink-0">
                                                Production use line
                                              </span>
                                              <span
                                                aria-hidden="true"
                                                className="flex-1 h-[1.25px]"
                                                style={{
                                                  background:
                                                    "linear-gradient(90deg, var(--accent-prod-line) 0%, var(--accent-prod-line) 74%, transparent 100%)",
                                                }}
                                              />
                                            </div>
                                          </td>
                                        </tr>
                                      )}
                                      <tr style={washStyle} className="ledger-specimen-row">
                                        <td className="py-1.5 pr-3 pl-2 font-sans font-medium whitespace-nowrap">
                                          <Link
                                            to={`/curve/${id}`}
                                            className="inline-flex items-center gap-1.5 text-ink hover:text-oxblood transition-colors"
                                          >
                                            <CurveGlyph curveId={id} color={pres.accent} size={13} />
                                            <span>{pres.curveName}</span>
                                          </Link>
                                        </td>
                                        <td className="py-1.5 px-3 whitespace-nowrap">
                                          0x{c.p.toString(16)}
                                        </td>
                                        <td className="py-1.5 px-3 whitespace-nowrap">
                                          a={aLabel}, b=0x{c.b.toString(16)}
                                        </td>
                                        <td className="py-1.5 pl-3 pr-2 whitespace-nowrap">
                                          0x{c.n.toString(16)}
                                          {c.h > 1n ? ` (h=0x${c.h.toString(16)})` : ""}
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

                    {hasFourQ && (
                      <div className="space-y-1.5">
                        <div className="font-editorial italic text-[13.5px] text-ink-secondary">
                          Extension-field twisted Edwards curve (FourQ over GF(p²))
                        </div>
                        <div className="overflow-x-auto border-y border-ink/12 bg-paper-lift/65 px-3 py-2.5 font-mono text-[11px] leading-[1.65] text-ink-body space-y-0.5">
                          <div>
                            equation: -x² + y² = 1 + d·x²·y² over GF(p²), i² = -1, p = 0x{FOURQ_P.toString(16)} (2¹²⁷ - 1)
                          </div>
                          <div>
                            d = (0x{FOURQ_D[0].toString(16)}, 0x{FOURQ_D[1].toString(16)}) · N = 0x{FOURQ_N.toString(16)} (h = {FOURQ_COFACTOR.toString(10)})
                          </div>
                          <div>
                            G = ((0x{FOURQ_G.x[0].toString(16)}, 0x{FOURQ_G.x[1].toString(16)}), (0x{FOURQ_G.y[0].toString(16)}, 0x{FOURQ_G.y[1].toString(16)}))
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                </details>
              </div>
            </div>
          </section>

          {/* Clause 4: Canonical Signing Messages */}
          <section id="spec-4" className="space-y-3 scroll-mt-20">
            <h3 className="font-editorial text-[20px] sm:text-[22px] font-medium tracking-[-0.015em] text-ink">
              4. Canonical signing messages
            </h3>
            <p className="max-w-[68ch] text-[13.5px] leading-[1.68] text-ink-body">
              Solvers prove knowledge of private scalar{" "}
              <code className="font-mono text-[12px] text-ink">d</code> without revealing it by
              signing a handle-bound ASCII string with literal{" "}
              <code className="font-mono text-[12px] text-ink">|</code> delimiters and decimal round
              number. Binding <code className="font-mono text-[12px] text-ink">handle</code> inside
              the signed message prevents front-running by passive network observers.
            </p>
            <div className="sm:overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs border-t-[1.5px] border-t-ink/26 border-b border-b-ink/20">
                <tbody className="divide-y divide-ink/8">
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
          <section id="spec-5" className="space-y-3 scroll-mt-20">
            <h3 className="font-editorial text-[20px] sm:text-[22px] font-medium tracking-[-0.015em] text-ink">
              5. Public key and signature wire encodings
            </h3>
            <div className="sm:overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs border-t-[1.5px] border-t-ink/26 border-b border-b-ink/20">
                <tbody className="divide-y divide-ink/8">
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
          <section id="spec-6" className="space-y-3 scroll-mt-20">
            <h3 className="font-editorial text-[20px] sm:text-[22px] font-medium tracking-[-0.015em] text-ink">
              6. Verification, anti-malleability, and nonce-reuse rules
            </h3>
            <div className="max-w-[68ch] space-y-2.5 text-[13.5px] leading-[1.68] text-ink-body">
              <ul className="space-y-2 list-disc pl-5">
                <li>
                  <span className="font-medium text-ink">ECDSA (Weierstrass curves):</span>{" "}
                  Verifiers MUST confirm <code className="font-mono text-[12px] text-ink">Q</code>{" "}
                  lies on the curve and in the prime-order subgroup (
                  <code className="font-mono text-[12px] text-ink">[n]Q == O</code> when{" "}
                  <code className="font-mono text-[12px] text-ink">h &gt; 1</code>), enforce{" "}
                  <code className="font-mono text-[12px] text-ink">1 &lt;= r &lt; n</code> and
                  strict low-s{" "}
                  <code className="font-mono text-[12px] text-ink">1 &lt;= s &lt;= floor(n / 2)</code>{" "}
                  (high-s malleable twins{" "}
                  <code className="font-mono text-[12px] text-ink">n - s</code> MUST be rejected),
                  compute{" "}
                  <code className="font-mono text-[12px] text-ink">z = bits2int(H(msg), bitlen(n)) mod n</code>,{" "}
                  <code className="font-mono text-[12px] text-ink">u1 = z·s⁻¹ mod n</code>,{" "}
                  <code className="font-mono text-[12px] text-ink">u2 = r·s⁻¹ mod n</code>,{" "}
                  <code className="font-mono text-[12px] text-ink">R = [u1]G + [u2]Q != O</code>,
                  and check <code className="font-mono text-[12px] text-ink">R.x mod n == r</code>.
                </li>
                <li>
                  <span className="font-medium text-ink">
                    Ed25519{hasEd448 ? " and Ed448" : ""} (strict RFC 8032 §5.1.7):
                  </span>{" "}
                  Verifiers MUST reject <code className="font-mono text-[12px] text-ink">S &gt;= L</code>,
                  reject non-canonical encodings of{" "}
                  <code className="font-mono text-[12px] text-ink">R</code> or{" "}
                  <code className="font-mono text-[12px] text-ink">A</code>, reject any small-order
                  or mixed-order point (requiring{" "}
                  <code className="font-mono text-[12px] text-ink">isTorsionFree &amp;&amp; !isSmallOrder</code>),
                  and verify the cofactorless equation{" "}
                  <code className="font-mono text-[12px] text-ink">[S]B == R + [k]A</code>.
                </li>
                {hasFourQ && (
                  <li>
                    <span className="font-medium text-ink">FourQ (strict SchnorrQ):</span> Verifiers
                    MUST reject <code className="font-mono text-[12px] text-ink">S &gt;= N</code>,
                    enforce canonical 32-byte FourQlib encodings and prime-order subgroup membership
                    for both <code className="font-mono text-[12px] text-ink">R</code> and{" "}
                    <code className="font-mono text-[12px] text-ink">Q</code>, compute{" "}
                    <code className="font-mono text-[12px] text-ink">
                      h = LE(SHA-512(R || Q || msg)[0..32]) mod N
                    </code>
                    , and verify cofactorless{" "}
                    <code className="font-mono text-[12px] text-ink">[S]G + [h]Q == R</code>.
                  </li>
                )}
                <li>
                  <span className="font-medium text-ink">Nonce-reuse guard (HTTP 409):</span> The
                  server extracts{" "}
                  <code className="font-mono text-[12px] text-ink">nonce_r_hex</code> as the first
                  half of the normalized signature hex (
                  <code className="font-mono text-[12px] text-ink">r</code> for ECDSA; compressed{" "}
                  <code className="font-mono text-[12px] text-ink">R</code> for EdDSA
                  {hasFourQ ? "/SchnorrQ" : ""}). Any second submission reusing an existing{" "}
                  <code className="font-mono text-[12px] text-ink">nonce_r_hex</code> on the same{" "}
                  <code className="font-mono text-[12px] text-ink">(curve_id, round)</code> or Vault{" "}
                  <code className="font-mono text-[12px] text-ink">slug</code> (across both
                  published and pending proofs) MUST be rejected with{" "}
                  <code className="font-mono text-[12px] text-ink">code: &quot;reused_nonce&quot;</code>{" "}
                  so publishing two signatures can never expose the solver&apos;s private key{" "}
                  <code className="font-mono text-[12px] text-ink">d</code>.
                </li>
              </ul>
            </div>
          </section>

          {/* Clause 7: Scoring, Deduplication, Quarantine & Breach Alerting */}
          <section id="spec-7" className="space-y-3 scroll-mt-20">
            <h3 className="font-editorial text-[20px] sm:text-[22px] font-medium tracking-[-0.015em] text-ink">
              7. Scoring, deduplication, quarantine, and breach alerting
            </h3>
            <div className="max-w-[68ch] space-y-2.5 text-[13.5px] leading-[1.68] text-ink-body">
              <ul className="space-y-2 list-disc pl-5">
                <li>
                  <span className="font-medium text-ink">Authoritative elapsed clock:</span>{" "}
                  <code className="font-mono text-[12px] text-ink">
                    solve_ms = max(0, server_received_ms - beacon_time_sec * 1000)
                  </code>
                  . Rankings and records always order by{" "}
                  <code className="font-mono text-[12px] text-ink">solve_ms</code> ascending (ties
                  broken by earliest <code className="font-mono text-[12px] text-ink">verified_at_ms</code>).
                  Optional <code className="font-mono text-[12px] text-ink">compute_ms</code> (
                  <code className="font-mono text-[12px] text-ink">0 &lt;= compute_ms &lt;= 31,536,000,000</code>)
                  is self-reported and never overrides leaderboard rank.
                </li>
                <li>
                  <span className="font-medium text-ink">Deduplication invariants:</span> At most
                  one accepted proof per{" "}
                  <code className="font-mono text-[12px] text-ink">(curve_id, round, handle)</code>,
                  per{" "}
                  <code className="font-mono text-[12px] text-ink">(curve_id, round, signature_hex)</code>,
                  and per{" "}
                  <code className="font-mono text-[12px] text-ink">(curve_id, round, nonce_r_hex)</code>{" "}
                  (and the matching <code className="font-mono text-[12px] text-ink">slug</code>{" "}
                  tuples in The Vault).
                </li>
                <li>
                  <span className="font-medium text-ink">Default ledger retention tiers:</span>{" "}
                  Curves at or below <Pow2 exp={32} /> effective work (ECDLP-36, ECDLP-52, ECDLP-64,
                  SS-36, SS-52) surface only the fastest verified break per UTC day in the default
                  leaderboard view; all curves above <Pow2 exp={32} /> retain every verified proof.
                </li>
                <li>
                  <span className="font-medium text-ink">
                    Offline validation quarantine (HTTP 202):
                  </span>{" "}
                  Mandatory for every curve with{" "}
                  <code className="font-mono text-[12px] text-ink">
                    effectiveSecurityBits &gt;= {OFFLINE_VALIDATION_MIN_SECURITY_BITS}
                  </code>
                  , every curve below the Production Use Line, and all {SPECIAL_KEYS.length} Vault
                  keys. Upon valid receipt, the server locks{" "}
                  <code className="font-mono text-[12px] text-ink">verifiedAtMs</code> and{" "}
                  <code className="font-mono text-[12px] text-ink">solveMs</code>, returns an
                  opaque <code className="font-mono text-[12px] text-ink">receiptToken</code>,
                  withholds handle/signature/bundle from public endpoints, and keeps the global
                  canary upright until independently audited offline and approved.
                </li>
              </ul>
            </div>
          </section>

          {/* Clause 8: Offline Proof Bundle Format */}
          <section id="spec-8" className="space-y-3 scroll-mt-20">
            <h3 className="font-editorial text-[20px] sm:text-[22px] font-medium tracking-[-0.015em] text-ink">
              8. Offline verification bundle
            </h3>
            <p className="max-w-[68ch] text-[13.5px] leading-[1.68] text-ink-body">
              Every published proof serves a self-contained JSON document with schema identifier{" "}
              <code className="font-mono text-[12px] text-ink">
                ecdlp.live/offline-verification-bundle/v1
              </code>{" "}
              containing top-level objects{" "}
              <code className="font-mono text-[12px] text-ink">derivation</code>,{" "}
              <code className="font-mono text-[12px] text-ink">publicKeyEncoding</code>,{" "}
              <code className="font-mono text-[12px] text-ink">drand</code>,{" "}
              <code className="font-mono text-[12px] text-ink">curve</code> (including full hex
              domain parameters for custom curves), and{" "}
              <code className="font-mono text-[12px] text-ink">proof</code>. Any third party can
              audit a bundle completely offline without trusting ecdlp.live:
            </p>
            <div className="space-y-2">
              <div className="flex items-baseline justify-between gap-3">
                <span className="font-editorial italic text-[14px] text-ink-secondary">
                  Independent offline audit commands
                </span>
                <CopyTextButton
                  copyKey="bundle-cli"
                  copiedKey={copiedKey}
                  onCopy={() => copy("bundle-cli", bundleCliSnippet)}
                />
              </div>
              <div className="overflow-x-auto border-y border-ink/12 bg-paper-lift/65">
                <pre className="px-3.5 py-3 font-mono text-[12px] leading-[1.65] text-ink whitespace-pre">
                  {bundleCliSnippet}
                </pre>
              </div>
            </div>

            <OfflineBundleVerifier defaultOpen={location.hash === "#verify-bundle"} />
          </section>

          {/* Clause 9: Private Bilateral Proofs & Coordinated Disclosure */}
          <section id="spec-9" className="space-y-3.5 scroll-mt-20">
            <h3 className="font-editorial text-[20px] sm:text-[22px] font-medium tracking-[-0.015em] text-ink">
              9. Private bilateral proofs and coordinated disclosure
            </h3>
            <p className="max-w-[68ch] text-[13.5px] leading-[1.68] text-ink-body">
              Because every daily public key{" "}
              <code className="font-mono text-[12px] text-ink">Q</code> is derived solely from the
              public <code className="font-mono text-[12px] text-ink">drand quicknet</code> beacon
              and RFC 9380, <code className="font-mono text-[12px] text-ink">ecdlp.live-v1</code>{" "}
              supports three distinct disclosure postures that prove discrete-log capability and
              freshness without exposing the recovered scalar{" "}
              <code className="font-mono text-[12px] text-ink">d</code>, attack algorithm, or
              hardware:
            </p>

            <div className="max-w-[68ch] space-y-2.5 text-[13.5px] leading-[1.68] text-ink-body">
              <ul className="space-y-2 list-disc pl-5">
                <li>
                  <span className="font-medium text-ink">Method-private scaling ladders:</span>{" "}
                  Submitting verified signatures across stepping-stone curves (such as ECDLP-96
                  through P-160 on the prime track, or MNT4-126 through MNT4-298, BLS12-256, and
                  BN254 on the pairing track) publicly establishes empirical wall-clock scaling and
                  asymptotic crossover behavior while keeping the solver&apos;s implementation and
                  mathematical technique completely private.
                </li>
                <li>
                  <span className="font-medium text-ink">
                    Publicly timestamped quarantine (HTTP 202 receipt):
                  </span>{" "}
                  Submitting any proof at or above{" "}
                  <Pow2 exp={OFFLINE_VALIDATION_MIN_SECURITY_BITS} /> effective work, below the
                  Production Use Line, or targeting The Vault locks{" "}
                  <code className="font-mono text-[12px] text-ink">verifiedAtMs</code> and{" "}
                  <code className="font-mono text-[12px] text-ink">solveMs</code> on receipt and
                  returns an opaque{" "}
                  <code className="font-mono text-[12px] text-ink">receiptToken</code>. Handle,
                  signature, and bundle remain withheld from all public endpoints until confirmed
                  offline and approved for coordinated publication.
                </li>
                <li>
                  <span className="font-medium text-ink">
                    Zero-server Private Bilateral Proof (under NDA):
                  </span>{" "}
                  A researcher who discovers a sub-square-root or breakthrough attack on a
                  stepping-stone or production curve (such as P-160, MNT4-298, BN254, P-256, or
                  BLS12-381) does not need to contact{" "}
                  <span className="font-medium text-ink">ecdlp.live</span> at all. Signing{" "}
                  <code className="font-mono text-[12px] text-ink">
                    ecdlp.live|v1|&lt;curve_id&gt;|&lt;round&gt;|&lt;handle&gt;
                  </code>{" "}
                  offline against a fresh daily{" "}
                  <code className="font-mono text-[12px] text-ink">drand</code> round yields a
                  self-contained JSON bundle that can be handed privately under NDA to a standards
                  body (NIST, IETF CFRG, Ethereum Foundation) or journal referee. The recipient
                  verifies the complete chain locally with zero network access using the{" "}
                  <a href="#verify-bundle" className="editorial-link text-oxblood">
                    in-browser offline verifier
                  </a>
                  , the Rust CLI, or the zero-dependency Python script, establishing capability and
                  post-beacon freshness with 100% public math and zero premature public panic.
                </li>
              </ul>
            </div>

            <div className="space-y-2">
              <div className="flex items-baseline justify-between gap-3">
                <span className="font-editorial italic text-[14px] text-ink-secondary">
                  Minimal bilateral offline proof bundle (accepted with zero server metadata)
                </span>
                <CopyTextButton
                  copyKey="bilateral-bundle"
                  copiedKey={copiedKey}
                  onCopy={() => copy("bilateral-bundle", bilateralBundleSnippet)}
                />
              </div>
              <div className="overflow-x-auto border-y border-ink/12 bg-paper-lift/65">
                <pre className="px-3.5 py-3 font-mono text-[12px] leading-[1.65] text-ink whitespace-pre">
                  {bilateralBundleSnippet}
                </pre>
              </div>
            </div>
          </section>
        </article>
      )}

      {/* ===================================================================== */}
      {/* TAB 3: REST API REFERENCE                                             */}
      {/* ===================================================================== */}
      {activeTab === "api" && (
        <article role="tabpanel" id="api" className="space-y-9 scroll-mt-20">
          <header className="space-y-4">
            <h2 className="font-editorial text-[24px] sm:text-[28px] font-medium tracking-[-0.015em] text-ink leading-tight">
              Public REST API
            </h2>
            <p className="max-w-[68ch] text-[14px] leading-[1.68] text-ink-body">
              All public endpoints return UTF-8 JSON with no authentication required. Write and
              dry-run endpoints (<code className="font-mono text-[12px] text-ink">/api/verify</code>,{" "}
              <code className="font-mono text-[12px] text-ink">/api/submissions</code>, and Vault
              equivalents) send <code className="font-mono text-[12px] text-ink">Cache-Control: no-store</code>.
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
            <h3 className="font-editorial italic text-[16px] font-medium text-ink-secondary">
              Challenge, beacon, and leaderboard reads
            </h3>
            <EndpointList endpoints={readEndpoints} />
          </section>

          {/* Group 2: Verification & Submissions */}
          <section className="space-y-2.5">
            <h3 className="font-editorial italic text-[16px] font-medium text-ink-secondary">
              Verification and proof submissions
            </h3>
            <EndpointList endpoints={writeEndpoints} />
          </section>

          {/* Group 3: The Vault */}
          <section className="space-y-2.5">
            <h3 className="font-editorial italic text-[16px] font-medium text-ink-secondary">
              The Vault (famous public keys)
            </h3>
            <EndpointList endpoints={vaultEndpoints} />
          </section>

          {/* Group 4: Feeds & Machine-Readable Docs */}
          <section className="space-y-2.5">
            <h3 className="font-editorial italic text-[16px] font-medium text-ink-secondary">
              Feeds and machine-readable indexes
            </h3>
            <EndpointList endpoints={feedEndpoints} />
          </section>

          {/* HTTP status codes */}
          <section className="space-y-2.5">
            <h3 className="font-editorial italic text-[16px] font-medium text-ink-secondary">
              HTTP status codes
            </h3>
            <div className="sm:overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs border-t-[1.5px] border-t-ink/26 border-b border-b-ink/20">
                <tbody className="divide-y divide-ink/8">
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
              <h3 className="font-editorial italic text-[16px] font-medium text-ink-secondary">
                Quickstart with curl
              </h3>
              <CopyTextButton
                copyKey="curl-example"
                copiedKey={copiedKey}
                onCopy={() => copy("curl-example", curlExample)}
              />
            </div>
            <div className="overflow-x-auto border-y border-ink/12 bg-paper-lift/65">
              <pre className="px-3.5 py-3.5 font-mono text-[12px] leading-[1.65] text-ink whitespace-pre">
                {curlExample}
              </pre>
            </div>
          </section>
        </article>
      )}

      {/* Next Steps */}
      <section className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pt-2">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
          <Link
            to="/algorithms"
            className="editorial-link inline-flex items-center gap-1.5 text-oxblood font-medium"
          >
            <span>Explore ECDLP algorithms &amp; Pollard&apos;s rho</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
          <Link to="/pairings" className="editorial-link text-ink-subtle">
            Pairing-friendly curves &amp; BLS12-381
          </Link>
          <Link to="/hall-of-fame" className="editorial-link text-ink-subtle">
            View the Hall of Fame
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
