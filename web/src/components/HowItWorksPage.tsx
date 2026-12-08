import { useEffect } from "react";
import { Link, useNavigate } from "react-router";
import { ArrowLeft, ArrowRight, Check, Copy } from "lucide-react";
import { Pow2, Sub } from "@/components/MathText";
import { Button } from "@/components/ui/button";
import { useCopyFeedback } from "@/lib/useCopyFeedback";
import {
  DRAND_QUICKNET,
  getActiveAuxiliaryCurves,
  getActiveCurves,
  getActivePairingCurves,
  getActivePairingLadderCurves,
  getActivePrimeCurves,
  getActivePrimeLadderCurves,
  H2C_DERIVATION_VERSION,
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
        ? "32-byte (Ed25519) or 57-byte (Ed448) compressed y with x sign bit (RFC 8032; X25519 / X448 u-coordinate also shown per RFC 7748); 32-byte canonical FourQlib compressed y0 || y1 with bit-126 sign bit (bit 127 clear, y0, y1 < 2^127 - 1) for FourQ."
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
      spec: `ecdlp.live|v1|<curve_id>|<round>|<handle> (UTF-8; SHA-256 on 36–256b ECDSA, SHA-384 on P-384, SHA-512 on ${[hasP521 ? "P-521" : null, "Ed25519", hasFourQ ? "FourQ" : null].filter(Boolean).join("/")}${hasEd448 ? ", SHAKE256 on Ed448" : ""}).`,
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
      path: "/api/leaderboard?scope=daily|alltime&curve=all|<curve_id>&date=YYYY-MM-DD",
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
      body: "{ curve_id, round, handle, signature_hex, public_key_hex?, compute_ms? }",
      summary: "Submit a verified break (publishes immediately below 2⁶⁰ work; returns HTTP 202 pending validation at or above 2⁶⁰ work or below the production line).",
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
      path: "/api/special/<slug>/submissions",
      body: "{ handle, signature_hex, public_key_hex? }",
      summary: "Submit a signature for a Vault key (always enters offline validation, HTTP 202, before publishing or flipping the global canary).",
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
h2c_msg  = "ecdlp.live:v1:round:" || round || ":" || randomness_32B_hex
Q        = RFC9380_hash_to_curve(h2c_msg, "ECDLP.LIVE-V1-with-<SUITE_ID>")
pubkey   = SEC1_v2_compressed(Q) | RFC8032_compressed(Q)${hasFourQ ? " | FourQ_32B_compressed(Q)" : ""}
payload  = ecdlp.live|v1|<curve_id>|<round>|<handle>`;

  const auxListText = activeAuxiliary
    .map((c) => (c.id === "fourq" ? "FourQ over GF((2¹²⁷ − 1)²)" : c.displayName))
    .join(", ");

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
            className="inline-flex items-center gap-1.5 text-ink-subtle hover:text-oxblood transition-colors"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Back to leaderboard</span>
          </Link>

          <nav aria-label="Page sections" className="flex flex-wrap items-center gap-x-5 gap-y-1 text-ink-subtle">
            <a href="#overview" className="hover:text-ink">
              Overview
            </a>
            <a href="#fairness" className="hover:text-ink">
              Fairness &amp; verification
            </a>
            <a href="#protocol" className="editorial-link text-oxblood">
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
                beneath The Vault
              </>
            )}
            . Across both tracks, {activePrimeCurves.length} curves target{" "}
            {hasFourQ ? "prime/extension" : "prime-field"} generic ECDLP and{" "}
            {activePairingCurves.length} target pairing-friendly two-front security.
          </p>

          <p>
            Given a curve generator G and target point Q = [d]G, finding d is the Elliptic Curve
            Discrete Logarithm Problem (ECDLP). To claim a solve without revealing d, use it to sign{" "}
            <code className="bg-paper-lift/80 px-1.5 py-0.5 font-mono text-[12.5px] text-oxblood break-all">
              ecdlp.live|v1|&lt;curve&gt;|&lt;round&gt;|&lt;handle&gt;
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
                alt="Watchful crimson finch perched on the dashed Production Use Line"
                className="finch-day-img w-full h-full object-contain pointer-events-none"
              />
              <img
                src="/canary-finch-night.png"
                width={196}
                height={193}
                alt="Watchful crimson finch perched on the dashed Production Use Line"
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
              className="inline-flex items-center gap-1 text-xs text-ink-secondary hover:text-oxblood transition-colors cursor-pointer"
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
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs border-t-[1.5px] border-t-ink/26 border-b border-b-ink/20">
              <tbody className="divide-y divide-ink/8">
                {formatRows.map((row) => (
                  <tr key={row.label} className="align-top">
                    <th
                      scope="row"
                      className="py-2.5 pr-4 font-medium text-ink whitespace-nowrap w-[230px]"
                    >
                      {row.label}
                    </th>
                    <td className="py-2.5 text-ink-body text-xs leading-relaxed">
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
              <li key={ep.path} className="px-4 py-3 space-y-1">
                <div className="overflow-x-auto">
                  <div className="inline-flex items-baseline gap-2.5 font-mono text-[12px] whitespace-nowrap">
                    <span
                      className={
                        ep.method === "POST"
                          ? "font-semibold text-oxblood"
                          : "font-semibold text-moss"
                      }
                    >
                      {ep.method}
                    </span>
                    <span className="text-ink">{ep.path}</span>
                    {ep.body && <span className="text-ink-subtle">{ep.body}</span>}
                  </div>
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
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-left font-mono text-[11px]">
                <thead>
                  <tr className="border-b-[1.5px] border-ink/24 text-ink-faint">
                    <th className="py-1.5 pr-3 font-normal">Curve</th>
                    <th className="py-1.5 px-3 font-normal">Suite ID</th>
                    <th className="py-1.5 px-3 font-normal">Spec</th>
                    <th className="py-1.5 px-2 font-normal text-right">L</th>
                    <th className="py-1.5 pl-2 font-normal text-right">Z</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-ink/8 text-ink">
                  {activeCurves.map((c) => {
                    const s = RFC9380_SPECS[c.id];
                    return (
                      <tr key={c.id}>
                        <td className="py-1.5 pr-3 text-oxblood font-medium whitespace-nowrap">
                          {c.id}
                        </td>
                        <td className="py-1.5 px-3 whitespace-nowrap" title={`DST: ${s.dst}`}>
                          {s.suiteId}
                        </td>
                        <td className="py-1.5 px-3 text-ink-subtle whitespace-nowrap">
                          {s.rfcSection}
                        </td>
                        <td className="py-1.5 px-2 text-right tabular whitespace-nowrap">{s.L}B</td>
                        <td className="py-1.5 pl-2 text-right tabular whitespace-nowrap">
                          {s.zSigned}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              <p className="mt-2.5 font-sans text-[11px] text-ink-faint">
                Domain Separation Tag per RFC 9380 §3.1:{" "}
                <code className="font-mono text-ink">
                  ECDLP.LIVE-V1-with-&lt;SUITE_ID&gt;
                </code>
                . Standard production curves (Ed25519, secp256k1, P-256, P-384
                {hasEd448 ? ", Ed448" : ""}
                {hasP521 ? ", P-521" : ""}, and BLS12-381 G<Sub>1</Sub>) use official §8 suites;
                other prime curves
                {hasBp256 ? ", BrainpoolP256r1" : ""}, MNT4-126
                {hasCp3 ? ", CP3-240" : ""}
                {hasMnt6 ? ", and MNT6-159" : ""} use §6.6.2 SSWU (with cofactor clearing{" "}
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
                    <code className="font-mono">a = 0</code>) plus the supersingular and BN curves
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
              Weierstrass curve parameters (prime &amp; pairing-friendly)
            </summary>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-left font-mono text-[11px]">
                <thead>
                  <tr className="border-b-[1.5px] border-ink/24 text-ink-faint">
                    <th className="py-1.5 pr-3 font-normal">Curve</th>
                    <th className="py-1.5 px-3 font-normal">Prime p</th>
                    <th className="py-1.5 px-3 font-normal">a, b</th>
                    <th className="py-1.5 pl-3 font-normal">Order n (h)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-ink/8 text-ink">
                  {activeCustomParamIds.map((id) => {
                    const c = SMALL_AND_112_PARAMS[id];
                    const aLabel = c.a === c.p - 3n ? "p−3" : `0x${c.a.toString(16)}`;
                    return (
                      <tr key={id}>
                        <td className="py-1.5 pr-3 text-oxblood font-medium whitespace-nowrap">
                          {id}
                        </td>
                        <td className="py-1.5 px-3 whitespace-nowrap">0x{c.p.toString(16)}</td>
                        <td className="py-1.5 px-3 whitespace-nowrap">
                          a={aLabel}, b=0x{c.b.toString(16)}
                        </td>
                        <td className="py-1.5 pl-3 whitespace-nowrap">
                          0x{c.n.toString(16)}
                          {c.h > 1n ? ` (h=0x${c.h.toString(16)})` : ""}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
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
