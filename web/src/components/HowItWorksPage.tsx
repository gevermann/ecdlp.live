import { Fragment, useEffect, type CSSProperties } from "react";
import { Link, useNavigate } from "react-router";
import { ArrowLeft, ArrowRight, Check, Copy } from "lucide-react";
import { CurveGlyph } from "@/components/CurveGlyph";
import { Pow2, Sub } from "@/components/MathText";
import { Button } from "@/components/ui/button";
import { CURVE_PRESENTATION } from "@/lib/humanCopy";
import { useCopyFeedback } from "@/lib/useCopyFeedback";
import {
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
  RFC9380_SPECS,
  SMALL_AND_112_PARAMS,
  todayUtcDate,
  type BigIntWeierstrassCurveId,
} from "@worker/curves";
import { SPECIAL_KEYS } from "@worker/specialKeys";

interface HowItWorksPageProps {
  scrollProtocol?: boolean;
}

export function HowItWorksPage({ scrollProtocol = false }: HowItWorksPageProps) {
  const navigate = useNavigate();
  const { copiedKey, copy } = useCopyFeedback(1500);

  const today = todayUtcDate();
  const activeCurves = getActiveCurves(today);
  const activePrimeCurves = getActivePrimeCurves(today);
  const activePairingCurves = getActivePairingCurves(today);
  const activePrimeLadder = getActivePrimeLadderCurves(today);
  const activePairingLadder = getActivePairingLadderCurves(today);
  const activeAuxiliary = getActiveAuxiliaryCurves(today);

  const hasFourQ = isCurveActiveOnDate("fourq", today);
  const hasEd448 = isCurveActiveOnDate("ed448", today);
  const hasP521 = isCurveActiveOnDate("p521", today);
  const hasBp256 = isCurveActiveOnDate("brainpoolp256r1", today);
  const hasCp3 = isCurveActiveOnDate("cp3-240", today);
  const hasMnt6 = isCurveActiveOnDate("mnt6-159", today);
  const hasSecp144k1 = isCurveActiveOnDate("secp144k1", today);

  const hardestPrimeName =
    activePrimeLadder[activePrimeLadder.length - 1]?.displayName ?? "P-384";
  const weierstrassCount = activeCurves.filter(
    (c) => c.id !== "ed25519" && c.id !== "ed448" && c.id !== "fourq"
  ).length;
  const activeCustomParamIds = (
    Object.keys(SMALL_AND_112_PARAMS) as BigIntWeierstrassCurveId[]
  ).filter((id) => isCurveActiveOnDate(id, today));

  const formatRows: ReadonlyArray<{ label: string; spec: string }> = [
    {
      label: `Public keys (Weierstrass, ${weierstrassCount} curves)`,
      spec: "Compressed 02/03 || X (SEC 1 v2.0); uncompressed 04 || X || Y also accepted.",
    },
    {
      label: hasFourQ
        ? "Public keys (Ed25519, Ed448 & FourQ)"
        : hasEd448
          ? "Public keys (Ed25519 & Ed448)"
          : "Public keys (Ed25519)",
      spec: hasFourQ
        ? "32-byte (Ed25519) or 57-byte (Ed448) compressed y with x sign bit (RFC 8032; X25519 / X448 u-coordinate also shown per RFC 7748); 32-byte canonical FourQlib compressed y0 || y1 (y0, y1 < 2^127 - 1, bit 127 clear, bit 255 = bit 126 of x0 or x1) for FourQ."
        : hasEd448
          ? "32-byte (Ed25519) or 57-byte (Ed448) compressed y with x sign bit (RFC 8032; X25519 / X448 u-coordinate also shown per RFC 7748)."
          : "32-byte compressed y with x sign bit (RFC 8032; X25519 u-coordinate also shown per RFC 7748).",
    },
    {
      label: `ECDSA signatures (${weierstrassCount} curves)`,
      spec: "Fixed-width IEEE P1363 r || s with low-s (1 ≤ s ≤ ⌊n/2⌋). ASN.1 DER rejected. Random or RFC 6979 nonces accepted.",
    },
    {
      label: hasFourQ ? "EdDSA & SchnorrQ signatures" : "EdDSA signatures",
      spec: hasFourQ
        ? "64-byte (Ed25519) or 114-byte (Ed448) strict RFC 8032 (S < L, canonical torsion-free R, cofactorless verification); 64-byte strict SchnorrQ R || S on FourQ (0 ≤ S < N, low-32B LE SHA-512 challenge, cofactorless [S]G + [h]Q = R with prime-order R and Q)."
        : hasEd448
          ? "64-byte (Ed25519) or 114-byte (Ed448) strict RFC 8032 (S < L, canonical torsion-free R, cofactorless verification)."
          : "64-byte strict RFC 8032 Ed25519 (S < L, canonical torsion-free R, cofactorless verification).",
    },
    {
      label: "Signed message",
      spec: `Daily: ecdlp.live|v1|<curve_id>|<round>|<handle>; Vault: ecdlp.live|v1|special|<slug>|<handle> (UTF-8; SHA-256 on all other ECDSA curves, SHA-384 on P-384, SHA-512 on ${[hasP521 ? "P-521" : null, "Ed25519", hasFourQ ? "FourQ" : null].filter(Boolean).join("/")}${hasEd448 ? ", SHAKE256 on Ed448" : ""}).`,
    },
    {
      label: "Handle & deduplication",
      spec: "^[A-Za-z0-9_]{1,15}$. One accepted proof per (curve_id, round, handle); reused r or R across handles rejected (409).",
    },
  ];

  const apiEndpoints: ReadonlyArray<{
    method: "GET" | "POST";
    path: string;
    body?: string;
    summary: string;
  }> = [
    {
      method: "GET",
      path: "/api/overview?date=YYYY-MM-DD",
      summary: `All ${activeCurves.length} curves, verified drand beacon, all-time bests, and breach status.`,
    },
    {
      method: "GET",
      path: "/api/leaderboard?scope=daily|alltime&curve=all|<curve_id>&track=prime|pairing&date=YYYY-MM-DD",
      summary: "Tiered proof ledger (fastest only for ≤32-bit effective work: ECDLP-36/52/64, SS-36/52; all proofs for larger curves).",
    },
    {
      method: "GET",
      path: "/api/curve/<curve_id>?date=YYYY-MM-DD",
      summary: "Single-curve public key Q, encodings, daily/all-time proofs, and 30-day history.",
    },
    {
      method: "GET",
      path: "/api/history?end=YYYY-MM-DD&days=N",
      summary: "Past UTC days with drand beacons and derived challenge keys.",
    },
    {
      method: "GET",
      path: "/api/hall-of-fame",
      summary: "Fastest verified breaks per curve, ranked by elapsed time since challenge published.",
    },
    {
      method: "GET",
      path: "/api/solver/<handle>?curve=all|<curve_id>&limit=100&offset=0",
      summary: "Per-handle personal bests across curves and chronological verified proof history.",
    },
    {
      method: "GET",
      path: "/api/proof/<id>/bundle",
      summary: "Standalone offline verification JSON bundle for any recorded proof.",
    },
    {
      method: "POST",
      path: "/api/verify",
      body: "{ curve_id, round, handle, signature_hex, public_key_hex? }",
      summary: `Stateless ${activeCurves.length}-curve verifier for dry-running signatures against daily or custom keys.`,
    },
    {
      method: "POST",
      path: "/api/submissions",
      body: "{ curve_id, round, handle, signature_hex, public_key_hex?, compute_ms?, client_meta? }",
      summary: "Submit a verified break (publishes immediately below 2⁶⁰ work; returns HTTP 202 pending validation at or above 2⁶⁰ work or below the Production Use Line).",
    },
    {
      method: "GET",
      path: "/api/special",
      summary: `All ${SPECIAL_KEYS.length} tracked famous real-world public keys in The Vault, with breach and pending-validation status.`,
    },
    {
      method: "GET",
      path: "/api/special/<slug>",
      summary: "Single Vault public key, source provenance, encodings, and verified breaks.",
    },
    {
      method: "POST",
      path: "/api/special/<slug>/verify",
      body: "{ handle, signature_hex, public_key_hex? }",
      summary: "Stateless dry-run verifier for any Vault public key (or custom test public key).",
    },
    {
      method: "POST",
      path: "/api/special/<slug>/submissions",
      body: "{ handle, signature_hex, public_key_hex?, client_meta? }",
      summary: "Submit a signature for a Vault key (always enters offline validation, HTTP 202, before publishing or flipping the global canary).",
    },
    {
      method: "GET",
      path: "/api/special/proof/<id>/bundle",
      summary: "Standalone offline verification JSON bundle for a published Vault proof.",
    },
    {
      method: "GET",
      path: "/api/pending-status/<receipt_token>",
      summary: "Poll private offline-validation status for a quarantined submission using its opaque receipt token.",
    },
  ];

  const derivationFormula = `round    = ceil((midnight_utc_sec - ${DRAND_QUICKNET.genesisTimeSec}) / 3) + 1
drand    = quicknet (bls-unchained-g1-rfc9380)
chain    = ${DRAND_QUICKNET.chainHash}
map_ver  = ${H2C_DERIVATION_VERSION}
h2c_msg  = "ecdlp.live:v1:round:" || round || ":" || randomness_32B
Q        = RFC9380_hash_to_curve(h2c_msg, "ECDLP.LIVE-V1-with-<SUITE_ID>")
pubkey   = SEC1_v2_compressed(Q) | RFC8032_compressed(Q)${hasFourQ ? " | FourQ_32B_compressed(Q)" : ""}
payload  = ecdlp.live|v1|<curve_id>|<round>|<handle>`;

  const auxListText = activeAuxiliary
    .map((c) => (c.id === "fourq" ? "FourQ over GF((2¹²⁷ − 1)²)" : c.displayName))
    .join(", ");

  const sswuExtras = [
    hasBp256 ? "BrainpoolP256r1" : null,
    "MNT4-126",
    hasCp3 ? "CP3-240" : null,
    hasMnt6 ? "MNT6-159" : null,
  ].filter((x): x is string => Boolean(x));
  const sswuListText =
    sswuExtras.length <= 1
      ? `other prime curves and ${sswuExtras[0]}`
      : `other prime curves, ${sswuExtras.slice(0, -1).join(", ")}, and ${sswuExtras[sswuExtras.length - 1]}`;

  const activeCustomPrimeIds = activeCustomParamIds.filter(
    (id) => getCurveMeta(id).track === "prime"
  );
  const activeCustomPairingIds = activeCustomParamIds.filter(
    (id) => getCurveMeta(id).track === "pairing"
  );

  useEffect(() => {
    if (scrollProtocol) {
      document.getElementById("protocol")?.scrollIntoView({ behavior: "smooth" });
    }
  }, [scrollProtocol]);

  return (
    <main className="mx-auto w-full max-w-[920px] flex-1 px-5 pt-8 sm:px-8 space-y-14">
      {/* Page header & section jump links */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 py-1.5 text-ink-secondary hover:text-oxblood transition-colors"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Back to leaderboard</span>
          </Link>

          <nav aria-label="Page sections" className="flex flex-wrap items-center gap-x-5 gap-y-1 text-ink-secondary">
            <a href="#overview" className="py-1 editorial-link hover:text-oxblood">
              Overview
            </a>
            <a href="#fairness" className="py-1 editorial-link hover:text-oxblood">
              Fairness &amp; verification
            </a>
            <a href="#protocol" className="py-1 editorial-link hover:text-oxblood">
              Protocol &amp; API
            </a>
          </nav>
        </div>

        <h1 className="font-editorial text-[28px] sm:text-[36px] font-medium tracking-[-0.02em] text-ink leading-[1.12]">
          How it works
        </h1>
      </section>

      {/* Section 1: Overview & purpose, with the watchful canary filling the right column */}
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
            publishes {activeCurves.length} fresh elliptic-curve public keys Q across two curated main
            ladders ({activePrimeLadder.length} prime-field curves from ECDLP-36 through{" "}
            {hardestPrimeName} and {activePairingLadder.length}{" "}
            <Link to="/pairings" className="editorial-link text-oxblood">
              pairing-friendly curves
            </Link>{" "}
            from SS-36 through BLS12-381)
            {activeAuxiliary.length > 0 && (
              <>
                {" "}
                plus {activeAuxiliary.length} auxiliary{" "}
                {activeAuxiliary.length === 1 ? "challenge" : "challenges"} ({auxListText}) tucked
                beneath The Vault bar on the home page
              </>
            )}
            . Across both tracks, {activePrimeCurves.length} curves target{" "}
            {hasFourQ ? "prime/extension" : "prime-field"} generic ECDLP and{" "}
            {activePairingCurves.length} target pairing-friendly two-front security.
          </p>

          <p>
            Given a curve generator G and target point Q = [d]G, finding d is the Elliptic Curve
            Discrete Logarithm Problem (ECDLP). To claim a solve without revealing d, use it to sign{" "}
            <code className="bg-paper-lift/80 px-1.5 py-0.5 font-mono text-[12.5px] text-oxblood [overflow-wrap:anywhere]">
              ecdlp.live|v1|&lt;curve_id&gt;|&lt;round&gt;|&lt;handle&gt;
            </code>{" "}
            and submit the signature. Including your handle inside the message stops anyone from
            hijacking your submission in transit. If a valid signature ever lands on a curve below
            the Production Use Line, it is timestamp-locked and held for independent offline
            validation before publishing and switching the site into breach alert mode.
          </p>

          <p>
            The leaderboard establishes verifiable empirical upper bounds on how long it takes to
            break elliptic-curve cryptography across security levels. It does not establish lower
            bounds or asymptotic complexity, and an unsolved curve only means no solution has been
            submitted, not that no fast attack exists.
          </p>

          <p>
            Alongside the daily drand ladder,{" "}
            <Link to="/vault" className="editorial-link text-oxblood">
              The Vault
            </Link>{" "}
            tracks {SPECIAL_KEYS.length} famous real-world public keys (including Satoshi&apos;s Genesis Block #0, the
            31,000 BTC dormant whale, Robinhood&apos;s cold wallet, Dual_EC_DRBG point Q, the .com DNSSEC KSK, Cloudflare
            Nimbus2027, DigiCert Global Root G3, ISRG Root X2, GitHub&apos;s SSH host key, and the
            BN254 / Ethereum KZG / drand ceremony keys).
          </p>
        </div>

        <figure className="order-1 md:order-2 md:sticky md:top-24 flex flex-col items-center md:pt-4">
          <div className="relative w-[184px] h-[184px] md:w-[216px] md:h-[216px] select-none">
            <svg
              viewBox="0 0 200 200"
              aria-hidden="true"
              className="absolute inset-0 w-full h-full overflow-visible pointer-events-none"
            >
              <defs>
                <linearGradient id="how-finch-wire" x1="0%" y1="0%" x2="100%" y2="0%">
                  <stop offset="0%" stopColor="var(--accent-prod-line)" stopOpacity="0" />
                  <stop offset="16%" stopColor="var(--accent-prod-line)" stopOpacity="0.9" />
                  <stop offset="84%" stopColor="var(--accent-prod-line)" stopOpacity="0.9" />
                  <stop offset="100%" stopColor="var(--accent-prod-line)" stopOpacity="0" />
                </linearGradient>
              </defs>
              <line
                x1="4"
                y1="160.5"
                x2="196"
                y2="160.5"
                stroke="url(#how-finch-wire)"
                strokeWidth="1.65"
                strokeLinecap="round"
              />
            </svg>
            <span className="finch-perched block mx-auto w-[92%] h-[92%]">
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

      {/* Section 2: Fairness & independent verification */}
      <section id="fairness" className="space-y-4 scroll-mt-20">
        <div aria-hidden="true" className="h-[1.5px] w-12 bg-ink/32" />
        <h2 className="font-editorial text-[24px] sm:text-[27px] font-medium tracking-[-0.015em] text-ink leading-tight">
          Fairness and independent verification
        </h2>

        <div className="max-w-[66ch] space-y-4 text-[14.5px] leading-[1.7] text-ink-body">
          <p>
            Every day&apos;s targets come from the League of Entropy&apos;s public drand quicknet
            randomness beacon at 00:00 UTC, mapped directly onto each curve&apos;s prime-order
            subgroup with IETF RFC 9380{" "}
            <code className="font-mono text-[13px] text-ink">hash_to_curve</code>. Because the
            beacon output is unpredictable before midnight and Q is hashed straight onto the curve
            instead of multiplied from a chosen scalar, nobody (including the site operator) can
            precompute solutions or start early.
          </p>

          <p>
            Your browser checks the drand{" "}
            <Link to="/pairings" className="editorial-link text-oxblood">
              BLS12-381
            </Link>{" "}
            signature and re-derives every daily public key locally. Each recorded break also
            publishes a standalone JSON bundle containing the beacon, curve suite, public key Q, and
            signature, so anyone can verify a proof offline with the open-source Rust CLI.
          </p>

          <p>
            Curves below <Pow2 exp={60} /> effective work publish immediately on server
            verification. Any submission at or above <Pow2 exp={60} /> effective work, below the
            Production Use Line, or targeting{" "}
            <Link to="/vault" className="editorial-link text-oxblood">
              The Vault
            </Link>{" "}
            is verified on receipt, timestamp-locked (HTTP 202), and held privately as pending
            validation until confirmed with an independent offline verifier before publishing or
            flipping the global canary.
          </p>
        </div>
      </section>

      {/* Section 3: Protocol & REST API (full single column, clean scannable tables) */}
      <section id="protocol" className="space-y-8 scroll-mt-20">
        <div className="space-y-4">
          <div aria-hidden="true" className="h-[1.5px] w-12 bg-ink/32" />
          <h2 className="font-editorial text-[24px] sm:text-[27px] font-medium tracking-[-0.015em] text-ink leading-tight">
            Protocol and REST API
          </h2>
        </div>

        {/* Daily key derivation formula */}
        <div className="space-y-2.5">
          <div className="flex items-baseline justify-between gap-3">
            <h3 className="font-editorial italic text-[15.5px] font-medium text-ink-secondary">
              Daily key derivation
            </h3>
            <button
              type="button"
              onClick={() => copy("derivation", derivationFormula)}
              className="inline-flex items-center gap-1 py-1.5 px-2 -my-1 -mr-2 text-xs text-ink-secondary hover:text-oxblood transition-colors cursor-pointer"
            >
              {copiedKey === "derivation" ? (
                <>
                  <Check className="h-3 w-3 text-moss" />
                  <span className="text-moss">Copied</span>
                </>
              ) : (
                <>
                  <Copy className="h-3 w-3" />
                  <span>Copy</span>
                </>
              )}
            </button>
          </div>
          <div className="overflow-x-auto border-y border-ink/12 bg-paper-lift/65">
            <pre className="px-3.5 py-3.5 font-mono text-[12px] leading-[1.65] text-ink whitespace-pre">
              {derivationFormula}
            </pre>
          </div>
        </div>

        {/* Key & signature formats table */}
        <div className="space-y-2.5">
          <h3 className="font-editorial italic text-[15.5px] font-medium text-ink-secondary">
            Key and signature formats
          </h3>
          <div className="sm:overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs border-t-[1.5px] border-t-ink/26 border-b border-b-ink/20">
              <tbody className="divide-y divide-ink/8">
                {formatRows.map((row) => (
                  <tr key={row.label} className="block sm:table-row align-top py-2.5 sm:py-0">
                    <th
                      scope="row"
                      className="block sm:table-cell sm:py-2.5 sm:pr-4 font-medium text-ink sm:whitespace-nowrap sm:w-[230px]"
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
        </div>

        {/* REST API */}
        <div className="space-y-2.5">
          <h3 className="font-editorial italic text-[15.5px] font-medium text-ink-secondary">
            REST API
          </h3>
          <ul className="divide-y divide-ink/8 border-t-[1.5px] border-t-ink/26 border-b border-b-ink/20 bg-paper-lift/65">
            {apiEndpoints.map((ep) => (
              <li key={ep.path} className="px-3.5 sm:px-4 py-3 space-y-1">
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
                <p className="text-xs text-ink-subtle">{ep.summary}</p>
              </li>
            ))}
          </ul>
        </div>

        {/* Expandable parameter reference tables */}
        <div className="divide-y divide-ink/12 border-y border-ink/12">
          <details className="py-3 text-xs">
            <summary className="cursor-pointer font-medium text-ink select-none">
              RFC 9380 hash-to-curve suites, DSTs &amp; Z constants (all {activeCurves.length} curves)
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
              <p className="font-sans text-[11px] text-ink-muted">
                Domain Separation Tag per RFC 9380 §3.1:{" "}
                <code className="font-mono text-ink">
                  ECDLP.LIVE-V1-with-&lt;SUITE_ID&gt;
                </code>
                . Standard production curves (Ed25519, secp256k1, P-256, P-384
                {hasEd448 ? ", Ed448" : ""}
                {hasP521 ? ", P-521" : ""}, and BLS12-381 G<Sub>1</Sub>) use official §8 suites;{" "}
                {sswuListText} use §6.6.2 SSWU (with cofactor clearing{" "}
                <code className="font-mono">[h]P</code> where <code className="font-mono">h &gt; 1</code>
                ),
                {hasFourQ && (
                  <>
                    {" "}
                    while <code className="font-mono">FourQ</code> uses §6.7.1 Elligator 2 over{" "}
                    <code className="font-mono">GF(p²)</code> with <code className="font-mono">Z = 2+i</code>{" "}
                    and <code className="font-mono">[392]P</code> cofactor clearing,
                  </>
                )}{" "}
                and{" "}
                {hasSecp144k1 ? (
                  <>
                    <code className="font-mono">secp144k1</code> (
                    <code className="font-mono">a = 0, b = 7</code>) plus the supersingular and BN
                    curves
                  </>
                ) : (
                  <>the supersingular and BN curves</>
                )}{" "}
                use §6.6.1 SVDW with cofactor clearing <code className="font-mono">[h]P</code>.
              </p>
            </div>
          </details>

          <details className="py-3 text-xs">
            <summary className="cursor-pointer font-medium text-ink select-none">
              Custom / non-NIST Weierstrass curve parameters (prime &amp; pairing-friendly)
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
                            const aLabel = c.a === c.p - 3n ? "p−3" : `0x${c.a.toString(16)}`;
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
            </div>
          </details>
        </div>
      </section>

      {/* Next Steps */}
      <section className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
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
