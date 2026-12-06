import { useEffect } from "react";
import { Link, useNavigate } from "react-router";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  ALL_CURVES,
  DRAND_QUICKNET,
  H2C_DERIVATION_VERSION,
  RFC9380_SPECS,
  SMALL_AND_112_PARAMS,
  type BigIntWeierstrassCurveId,
} from "@worker/curves";

interface HowItWorksPageProps {
  scrollProtocol?: boolean;
}

const FORMAT_ROWS: ReadonlyArray<{ label: string; spec: string }> = [
  {
    label: `Public keys (Weierstrass, ${ALL_CURVES.length - 1} curves)`,
    spec: "Compressed 02/03 || X (SEC 1 v2.0); uncompressed 04 || X || Y also accepted.",
  },
  {
    label: "Public key (ed25519)",
    spec: "32-byte compressed y with x sign bit (RFC 8032); X25519 u-coordinate also shown (RFC 7748).",
  },
  {
    label: `ECDSA signatures (${ALL_CURVES.length - 1} curves)`,
    spec: "Fixed-width IEEE P1363 r || s with low-s (1 ≤ s ≤ ⌊n/2⌋). ASN.1 DER rejected. Random or RFC 6979 nonces accepted.",
  },
  {
    label: "Ed25519 signatures",
    spec: "64-byte strict RFC 8032 (S < L, canonical torsion-free R, cofactorless verification).",
  },
  {
    label: "Signed message",
    spec: "ecdlp.live|v1|<curve_id>|<round>|<handle> (UTF-8; SHA-256 on 36–256b, SHA-384 on P-384).",
  },
  {
    label: "Handle & deduplication",
    spec: "^[A-Za-z0-9_]{1,15}$. One accepted proof per (curve_id, round, handle); reused r or R across handles rejected (409).",
  },
];

const API_ENDPOINTS: ReadonlyArray<{
  method: "GET" | "POST";
  path: string;
  body?: string;
  summary: string;
}> = [
  {
    method: "GET",
    path: "/api/overview?date=YYYY-MM-DD",
    summary: `All ${ALL_CURVES.length} curves, verified drand beacon, all-time bests, and breach status.`,
  },
  {
    method: "GET",
    path: "/api/leaderboard?scope=daily|alltime&curve=all|<curve_id>&date=YYYY-MM-DD",
    summary: "Tiered proof ledger (fastest only for ≤64-bit curves; all proofs for >64-bit).",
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
    path: "/api/proof/<id>/bundle",
    summary: "Standalone offline verification JSON bundle for any recorded proof.",
  },
  {
    method: "POST",
    path: "/api/verify",
    body: "{ curve_id, round, handle, signature_hex, public_key_hex? }",
    summary: `Stateless ${ALL_CURVES.length}-curve verifier for dry-running signatures against daily or custom keys.`,
  },
  {
    method: "POST",
    path: "/api/submissions",
    body: "{ curve_id, round, handle, signature_hex, public_key_hex?, compute_ms? }",
    summary: "Submit a verified break to the public ledger.",
  },
];

export function HowItWorksPage({ scrollProtocol = false }: HowItWorksPageProps) {
  const navigate = useNavigate();

  useEffect(() => {
    if (scrollProtocol) {
      document.getElementById("protocol")?.scrollIntoView({ behavior: "smooth" });
    }
  }, [scrollProtocol]);

  return (
    <main className="mx-auto w-full max-w-[920px] flex-1 px-5 pt-8 sm:px-8 space-y-11">
      {/* Page header & section jump links */}
      <section className="space-y-4 border-b border-[#1B1414]/14 pb-6">
        <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 text-[#5E504C] hover:text-[#6D2222] transition-colors"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Back to leaderboard</span>
          </Link>

          <nav aria-label="Page sections" className="flex flex-wrap items-center gap-x-5 gap-y-1 text-[#5E504C]">
            <a href="#overview" className="hover:text-[#1B1414]">
              Overview
            </a>
            <a href="#fairness" className="hover:text-[#1B1414]">
              Fairness &amp; verification
            </a>
            <a href="#protocol" className="editorial-link text-[#6D2222]">
              Protocol &amp; API
            </a>
          </nav>
        </div>

        <h1 className="text-2xl sm:text-[32px] font-semibold tracking-[-0.025em] text-[#1B1414] leading-[1.15]">
          How it works
        </h1>
      </section>

      {/* Section 1: Overview & purpose, with the watchful canary filling the right column */}
      <section
        id="overview"
        className="grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_224px] gap-8 md:gap-10 items-start border-b border-[#1B1414]/14 pb-10 scroll-mt-20"
      >
        <div className="order-2 md:order-1 space-y-4 max-w-[66ch] text-[14.5px] leading-[1.7] text-[#4C3F3B]">
          <h2 className="text-xl font-semibold tracking-[-0.02em] text-[#1B1414]">
            The daily challenge
          </h2>

          <p>
            Every day at 00:00 UTC, <span className="font-medium text-[#1B1414]">ecdlp.live</span>{" "}
            publishes {ALL_CURVES.length} fresh elliptic-curve public keys{" "}
            <code className="font-mono text-[13px] text-[#1B1414]">Q</code> across two parallel
            tracks: 12 plain prime-field curves (from{" "}
            <code className="font-mono text-[13px] text-[#1B1414]">ECDLP-36</code> through GPU
            marathons <code className="font-mono text-[13px] text-[#1B1414]">ECDLP-80</code> and{" "}
            <code className="font-mono text-[13px] text-[#1B1414]">ECDLP-96</code> and legacy
            stepping stones to{" "}
            <code className="font-mono text-[13px] text-[#1B1414]">Ed25519</code>,{" "}
            <code className="font-mono text-[13px] text-[#1B1414]">secp256k1</code>,{" "}
            <code className="font-mono text-[13px] text-[#1B1414]">P-256</code>, and{" "}
            <code className="font-mono text-[13px] text-[#1B1414]">P-384</code>) and 6{" "}
            <Link to="/pairings" className="editorial-link text-[#6D2222]">
              pairing-friendly curves
            </Link>{" "}
            (from <code className="font-mono text-[13px] text-[#1B1414]">SS-36</code> through{" "}
            <code className="font-mono text-[13px] text-[#1B1414]">SS-128</code> and{" "}
            <code className="font-mono text-[13px] text-[#1B1414]">BN-128</code> to production
            canaries <code className="font-mono text-[13px] text-[#1B1414]">BN254</code> and{" "}
            <code className="font-mono text-[13px] text-[#1B1414]">BLS12-381</code>).
          </p>

          <p>
            Given a curve generator <code className="font-mono text-[13px] text-[#1B1414]">G</code>{" "}
            and target point{" "}
            <code className="font-mono text-[13px] text-[#1B1414]">Q = [d]G</code>, finding{" "}
            <code className="font-mono text-[13px] text-[#1B1414]">d</code> is the Elliptic Curve
            Discrete Logarithm Problem (ECDLP). To claim a solve without revealing{" "}
            <code className="font-mono text-[13px] text-[#1B1414]">d</code>, use it to sign{" "}
            <code className="rounded-[2px] border border-[#1B1414]/14 bg-[#FAF7F1] px-1.5 py-0.5 font-mono text-[12.5px] text-[#6D2222] break-all">
              ecdlp.live|v1|&lt;curve&gt;|&lt;round&gt;|&lt;handle&gt;
            </code>{" "}
            and submit the signature. Including your handle inside the message stops anyone from
            hijacking your submission in transit. If a valid signature ever lands on a curve below
            the Production Use Line, the site switches into breach alert mode.
          </p>

          <p>
            The leaderboard establishes verifiable empirical upper bounds on how long it takes to
            break elliptic-curve cryptography across security levels. It does not establish lower
            bounds or asymptotic complexity, and an unsolved curve only means no solution has been
            submitted, not that no fast attack exists.
          </p>
        </div>

        <figure className="order-1 md:order-2 md:sticky md:top-24 flex justify-center md:pt-2">
          <picture>
            <source
              srcSet="/watchful-canary-static.png"
              media="(prefers-reduced-motion: reduce)"
            />
            <img
              src="/watchful-canary.gif"
              width={358}
              height={358}
              alt="Watchful oxblood canary perched on the dashed Production Use Line"
              className="w-[172px] h-[172px] md:w-[216px] md:h-[216px] object-contain mix-blend-multiply select-none [mask-image:linear-gradient(to_right,transparent_0%,#000_9%,#000_91%,transparent_100%)]"
            />
          </picture>
        </figure>
      </section>

      {/* Section 2: Fairness & independent verification */}
      <section id="fairness" className="space-y-4 border-b border-[#1B1414]/14 pb-10 scroll-mt-20">
        <h2 className="text-xl font-semibold tracking-[-0.02em] text-[#1B1414]">
          Fairness and independent verification
        </h2>

        <div className="max-w-[66ch] space-y-4 text-[14.5px] leading-[1.7] text-[#4C3F3B]">
          <p>
            Every day&apos;s targets come from the League of Entropy&apos;s public{" "}
            <code className="font-mono text-[13px] text-[#1B1414]">drand quicknet</code> randomness
            beacon at 00:00 UTC, mapped directly onto each curve&apos;s prime-order subgroup with
            IETF RFC 9380{" "}
            <code className="font-mono text-[13px] text-[#1B1414]">hash_to_curve</code>. Because the
            beacon output is unpredictable before midnight and{" "}
            <code className="font-mono text-[13px] text-[#1B1414]">Q</code> is hashed straight onto
            the curve instead of multiplied from a chosen scalar, nobody (including the site
            operator) can precompute solutions or start early.
          </p>

          <p>
            Your browser checks the <code className="font-mono text-[13px] text-[#1B1414]">drand</code>{" "}
            <Link to="/pairings" className="editorial-link text-[#6D2222]">
              BLS12-381
            </Link>{" "}
            signature and re-derives every daily public key locally. Each recorded break
            also publishes a standalone JSON bundle containing the beacon, curve suite, public key{" "}
            <code className="font-mono text-[13px] text-[#1B1414]">Q</code>, and signature, so
            anyone can verify a proof offline with the open-source Rust CLI.
          </p>
        </div>
      </section>

      {/* Section 3: Protocol & REST API (full single column, clean scannable tables) */}
      <section id="protocol" className="space-y-8 border-b border-[#1B1414]/14 pb-10 scroll-mt-20">
        <h2 className="text-xl font-semibold tracking-[-0.02em] text-[#1B1414]">
          Protocol and REST API
        </h2>

        {/* Daily key derivation formula */}
        <div className="space-y-2.5">
          <h3 className="text-sm font-semibold text-[#1B1414]">Daily key derivation</h3>
          <div className="overflow-x-auto rounded-[3px] border border-[#1B1414]/12 bg-[#FAF7F1]">
            <pre className="p-4 font-mono text-[12px] leading-[1.65] text-[#1B1414] whitespace-pre">
{`round    = ceil((midnight_utc_sec - ${DRAND_QUICKNET.genesisTimeSec}) / 3) + 1
drand    = quicknet (bls-unchained-g1-rfc9380)
chain    = ${DRAND_QUICKNET.chainHash}
map_ver  = ${H2C_DERIVATION_VERSION}
h2c_msg  = "ecdlp.live:v1:round:" || round || ":" || randomness_32B_hex
Q        = RFC9380_hash_to_curve(h2c_msg, "ECDLP.LIVE-V1-with-<SUITE_ID>")
pubkey   = SEC1_v2_compressed(Q) | RFC8032_compressed(Q)
payload  = ecdlp.live|v1|<curve_id>|<round>|<handle>`}
            </pre>
          </div>
        </div>

        {/* Key & signature formats table */}
        <div className="space-y-2.5">
          <h3 className="text-sm font-semibold text-[#1B1414]">Key and signature formats</h3>
          <div className="overflow-x-auto border-y border-[#1B1414]/12">
            <table className="w-full text-left border-collapse text-xs">
              <tbody className="divide-y divide-[#1B1414]/10">
                {FORMAT_ROWS.map((row) => (
                  <tr key={row.label} className="align-top">
                    <th
                      scope="row"
                      className="py-2.5 pr-4 font-medium text-[#1B1414] whitespace-nowrap w-[230px]"
                    >
                      {row.label}
                    </th>
                    <td className="py-2.5 text-[#4C3F3B] font-mono text-[11.5px] leading-relaxed">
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
          <h3 className="text-sm font-semibold text-[#1B1414]">REST API</h3>
          <ul className="divide-y divide-[#1B1414]/10 border-y border-[#1B1414]/12 bg-[#FAF7F1]/70">
            {API_ENDPOINTS.map((ep) => (
              <li key={ep.path} className="px-4 py-3 space-y-1">
                <div className="overflow-x-auto">
                  <div className="inline-flex items-baseline gap-2.5 font-mono text-[12px] whitespace-nowrap">
                    <span
                      className={
                        ep.method === "POST"
                          ? "font-semibold text-[#6D2222]"
                          : "font-semibold text-[#27543E]"
                      }
                    >
                      {ep.method}
                    </span>
                    <span className="text-[#1B1414]">{ep.path}</span>
                    {ep.body && <span className="text-[#5E504C]">{ep.body}</span>}
                  </div>
                </div>
                <p className="text-xs text-[#5E504C]">{ep.summary}</p>
              </li>
            ))}
          </ul>
        </div>

        {/* Expandable parameter reference tables */}
        <div className="space-y-2.5">
          <details className="rounded-[3px] border border-[#1B1414]/12 bg-[#FAF7F1] px-4 py-3 text-xs">
            <summary className="cursor-pointer font-medium text-[#1B1414] select-none">
              RFC 9380 hash-to-curve suites, DSTs &amp; Z constants (all {ALL_CURVES.length} curves)
            </summary>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-left font-mono text-[11px]">
                <thead>
                  <tr className="border-b border-[#1B1414]/12 text-[#6D5D57]">
                    <th className="py-1.5 pr-3 font-normal">Curve</th>
                    <th className="py-1.5 px-3 font-normal">Suite ID</th>
                    <th className="py-1.5 px-3 font-normal">Spec</th>
                    <th className="py-1.5 px-2 font-normal text-right">L</th>
                    <th className="py-1.5 pl-2 font-normal text-right">Z</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1B1414]/8 text-[#1B1414]">
                  {ALL_CURVES.map((c) => {
                    const s = RFC9380_SPECS[c.id];
                    return (
                      <tr key={c.id}>
                        <td className="py-1.5 pr-3 text-[#6D2222] font-medium whitespace-nowrap">
                          {c.id}
                        </td>
                        <td className="py-1.5 px-3 whitespace-nowrap" title={`DST: ${s.dst}`}>
                          {s.suiteId}
                        </td>
                        <td className="py-1.5 px-3 text-[#5E504C] whitespace-nowrap">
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
              <p className="mt-2.5 font-sans text-[11px] text-[#6D5D57]">
                Domain Separation Tag per RFC 9380 §3.1:{" "}
                <code className="font-mono text-[#1B1414]">
                  ECDLP.LIVE-V1-with-&lt;SUITE_ID&gt;
                </code>
                . Non-standard prime curves use §6.6.2 SSWU ({" "}
                <code className="font-mono">a = p − 3</code>); supersingular and BN curves use §6.6.1
                SVDW with cofactor clearing <code className="font-mono">[h]P</code>; BLS12-381 G₁
                uses the official §8.8.1 suite.
              </p>
            </div>
          </details>

          <details className="rounded-[3px] border border-[#1B1414]/12 bg-[#FAF7F1] px-4 py-3 text-xs">
            <summary className="cursor-pointer font-medium text-[#1B1414] select-none">
              Weierstrass curve parameters (prime &amp; pairing-friendly)
            </summary>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-left font-mono text-[11px]">
                <thead>
                  <tr className="border-b border-[#1B1414]/12 text-[#6D5D57]">
                    <th className="py-1.5 pr-3 font-normal">Curve</th>
                    <th className="py-1.5 px-3 font-normal">Prime p</th>
                    <th className="py-1.5 px-3 font-normal">a, b</th>
                    <th className="py-1.5 pl-3 font-normal">Order n (h)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1B1414]/8 text-[#1B1414]">
                  {(Object.keys(SMALL_AND_112_PARAMS) as BigIntWeierstrassCurveId[]).map((id) => {
                    const c = SMALL_AND_112_PARAMS[id];
                    const aLabel = c.a === c.p - 3n ? "p−3" : `0x${c.a.toString(16)}`;
                    return (
                      <tr key={id}>
                        <td className="py-1.5 pr-3 text-[#6D2222] font-medium whitespace-nowrap">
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
            className="editorial-link inline-flex items-center gap-1.5 text-[#6D2222] font-medium"
          >
            <span>Explore ECDLP algorithms &amp; Pollard&apos;s rho</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
          <Link to="/pairings" className="editorial-link text-[#5E504C]">
            Pairing-friendly curves &amp; BLS12-381
          </Link>
          <Link to="/hall-of-fame" className="editorial-link text-[#5E504C]">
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
