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
} from "@worker/curves";

interface HowItWorksPageProps {
  scrollProtocol?: boolean;
}

const API_ENDPOINTS: ReadonlyArray<{
  method: "GET" | "POST";
  path: string;
  body?: string;
  summary: string;
}> = [
  {
    method: "GET",
    path: "/api/overview?date=YYYY-MM-DD",
    summary: "All 10 curves, verified drand beacon, all-time bests, and canary status.",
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
    summary: "Historical UTC days with verifiable drand beacons and derived challenge keys.",
  },
  {
    method: "GET",
    path: "/api/hall-of-fame",
    summary: "Fastest verified breaks per curve, ranked by elapsed time since challenge published.",
  },
  {
    method: "GET",
    path: "/api/proof/<id>/bundle",
    summary: "Self-contained offline verification JSON bundle for any confirmed proof.",
  },
  {
    method: "POST",
    path: "/api/verify",
    body: "{ curve_id, round, handle, signature_hex, public_key_hex? }",
    summary: "Stateless 10-curve verifier for dry-running signatures against daily or custom keys.",
  },
  {
    method: "POST",
    path: "/api/submissions",
    body: "{ curve_id, round, handle, signature_hex, public_key_hex?, compute_ms? }",
    summary: "Submit a verified break to the permanent public ledger.",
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
    <main className="mx-auto w-full max-w-[920px] flex-1 px-5 pt-8 sm:px-8 space-y-12">
      {/* Page header & section jump links */}
      <section className="space-y-4 border-b border-[#1B1414]/14 pb-7">
        <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 text-[#5E504C] hover:text-[#6D2222] transition-colors"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Back to leaderboard</span>
          </Link>

          <nav aria-label="Page sections" className="flex flex-wrap items-center gap-x-5 gap-y-1 text-[#5E504C]">
            <a href="#the-game" className="hover:text-[#1B1414]">
              The game
            </a>
            <a href="#trust-model" className="hover:text-[#1B1414]">
              Why you don&apos;t have to trust us
            </a>
            <a href="#protocol" className="editorial-link text-[#6D2222]">
              Protocol &amp; API
            </a>
          </nav>
        </div>

        <h1 className="text-2xl sm:text-[32px] font-semibold tracking-[-0.025em] text-[#1B1414] leading-[1.15]">
          How the daily challenge works
        </h1>
      </section>

      {/* Section 1: The game & why it exists (warm, accessible, zero jargon prerequisite) */}
      <section id="the-game" className="space-y-6 border-b border-[#1B1414]/14 pb-10 scroll-mt-20">
        <h2 className="text-xl font-semibold tracking-[-0.02em] text-[#1B1414]">
          The daily game — and why we run it
        </h2>

        <figure className="py-1 flex justify-center sm:justify-start">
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
              className="w-[156px] h-[156px] sm:w-[176px] sm:h-[176px] object-contain mix-blend-multiply select-none [mask-image:linear-gradient(to_right,transparent_0%,#000_9%,#000_91%,transparent_100%)]"
            />
          </picture>
        </figure>

        <div className="max-w-[66ch] space-y-4 text-[14.5px] leading-[1.7] text-[#4C3F3B]">
          <p>
            Every midnight UTC, <span className="font-medium text-[#1B1414]">ecdlp.live</span> puts
            ten fresh elliptic-curve public keys on the board. The ladder starts with a 36-bit
            warm-up your browser can crack before your coffee cools, climbs through retired
            standards like <code className="font-mono text-[13px] text-[#1B1414]">secp112r1</code>{" "}
            and <code className="font-mono text-[13px] text-[#1B1414]">P-192</code>, and crosses
            the dashed <span className="font-medium text-[#6D2222]">Production Use Line</span> into
            the four curves currently protecting HTTPS, SSH, Signal, Bitcoin, and passkeys:{" "}
            <code className="font-mono text-[13px] text-[#1B1414]">Ed25519</code>,{" "}
            <code className="font-mono text-[13px] text-[#1B1414]">secp256k1</code>,{" "}
            <code className="font-mono text-[13px] text-[#1B1414]">P-256</code>, and{" "}
            <code className="font-mono text-[13px] text-[#1B1414]">P-384</code>.
          </p>

          <p>
            <strong className="font-semibold text-[#1B1414]">The puzzle itself is simple to state.</strong>{" "}
            Taking a secret number{" "}
            <code className="font-mono text-[13px] text-[#1B1414]">d</code> and multiplying a known
            starting point <code className="font-mono text-[13px] text-[#1B1414]">G</code> to get a
            public key <code className="font-mono text-[13px] text-[#1B1414]">Q = [d]G</code> takes
            microseconds. Going backward — recovering{" "}
            <code className="font-mono text-[13px] text-[#1B1414]">d</code> from{" "}
            <code className="font-mono text-[13px] text-[#1B1414]">Q</code> — is the Elliptic Curve
            Discrete Logarithm Problem (ECDLP), the one-way trapdoor holding up most of the
            internet&apos;s public-key cryptography.
          </p>

          <p>
            <strong className="font-semibold text-[#1B1414]">You prove a break without sharing the secret.</strong>{" "}
            If you recover <code className="font-mono text-[13px] text-[#1B1414]">d</code>, you
            never send it to us. Instead, you use it to sign the canonical string{" "}
            <code className="rounded-[2px] border border-[#1B1414]/14 bg-[#FAF7F1] px-1.5 py-0.5 font-mono text-[12.5px] text-[#6D2222] break-all">
              ecdlp.live|v1|&lt;curve&gt;|&lt;round&gt;|&lt;handle&gt;
            </code>
            . Binding your handle inside the signature stops anyone from copying your proof on the
            wire, and if a valid signature ever lands on a curve below the Production Use Line, the
            site switches straight into canary breach mode.
          </p>

          <p>
            <strong className="font-semibold text-[#1B1414]">Why keep a live scoreboard?</strong>{" "}
            Security estimates on paper age quietly; real chips, clever solvers, and future quantum
            hardware do not. Publishing fresh targets every day lets us observe{" "}
            <span className="font-medium text-[#1B1414]">verifiable upper bounds</span> on how fast
            elliptic curves can actually be broken in practice across security levels. One important
            caveat to keep the math honest: a recorded break proves a curve{" "}
            <em>can</em> be solved that quickly, never that it <em>cannot</em> be solved faster. The
            leaderboard does not establish lower bounds or asymptotic complexity — and an empty row
            only means nobody has submitted a proof yet, not that no shortcut exists.
          </p>
        </div>
      </section>

      {/* Section 2: Trust model & fairness (clear narrative, zero columns) */}
      <section id="trust-model" className="space-y-5 border-b border-[#1B1414]/14 pb-10 scroll-mt-20">
        <h2 className="text-xl font-semibold tracking-[-0.02em] text-[#1B1414]">
          Why you don&apos;t have to trust us
        </h2>

        <div className="max-w-[66ch] space-y-5 text-[14.5px] leading-[1.7] text-[#4C3F3B]">
          <div className="space-y-1">
            <h3 className="text-[15px] font-semibold text-[#1B1414]">
              Nobody knows the private key — not even the operator
            </h3>
            <p>
              Each day&apos;s targets are seeded by the League of Entropy&apos;s public{" "}
              <code className="font-mono text-[13px] text-[#1B1414]">drand quicknet</code>{" "}
              randomness beacon, signed over BLS12-381 by a decentralized threshold network. We map
              that randomness straight onto each curve&apos;s prime-order subgroup using constant-time
              IETF RFC 9380{" "}
              <code className="font-mono text-[13px] text-[#1B1414]">hash_to_curve</code>. Because
              the point is hashed directly onto the curve instead of multiplied from a secret scalar,
              no private key is ever generated, stored, or known by anyone — and yesterday&apos;s
              computation can&apos;t be recycled for today&apos;s points.
            </p>
          </div>

          <div className="space-y-1">
            <h3 className="text-[15px] font-semibold text-[#1B1414]">
              Deterministic or random nonces — both are accepted
            </h3>
            <p>
              A verifier cannot tell whether a signature used an RFC 6979 deterministic nonce or a
              fresh random one without knowing{" "}
              <code className="font-mono text-[13px] text-[#1B1414]">d</code>, so{" "}
              <span className="font-medium text-[#1B1414]">
                any valid canonical signature verifies
              </span>
              , deterministic or not. Our browser and Rust CLI signers use RFC 6979 / RFC 8032 purely
              as a signer safety practice. To prevent malleability, leaderboard spam, and accidental
              key leaks, the server requires fixed-width low-
              <code className="font-mono text-[13px] text-[#1B1414]">s</code> ECDSA (no ASN.1 DER)
              and strict RFC 8032 Ed25519, allows one recorded break per handle per curve per day,
              and rejects any signature reusing an already-published{" "}
              <code className="font-mono text-[13px] text-[#1B1414]">r</code> /{" "}
              <code className="font-mono text-[13px] text-[#1B1414]">R</code> nonce commitment across
              handles (<code className="font-mono text-[13px] text-[#1B1414]">409 reused_nonce</code>).
            </p>
          </div>

          <div className="space-y-1">
            <h3 className="text-[15px] font-semibold text-[#1B1414]">
              Independently verifiable offline, forever
            </h3>
            <p>
              Your browser checks the drand BLS12-381 pairing signature and re-derives every public
              key locally. Every recorded break also has a permanent certificate page and a
              self-contained JSON verification bundle containing the drand beacon, RFC 9380 suite
              metadata, public key <code className="font-mono text-[13px] text-[#1B1414]">Q</code>,
              and signature — verifiable offline with the open-source Rust CLI even if this site
              disappears.
            </p>
          </div>
        </div>
      </section>

      {/* Section 3: Protocol specification & REST API (full single column, zero wrapping) */}
      <section id="protocol" className="space-y-7 border-b border-[#1B1414]/14 pb-10 scroll-mt-20">
        <div className="space-y-1.5 max-w-[66ch]">
          <h2 className="text-xl font-semibold tracking-[-0.02em] text-[#1B1414]">
            Protocol specification &amp; REST API
          </h2>
          <p className="text-sm text-[#5E504C]">
            Everything you need to derive today&apos;s points independently, wire up a custom
            solver, or audit recorded proofs offline.
          </p>
        </div>

        {/* Daily anchor & derivation formula — full-width single column, horizontal scroll instead of jagged wrapping */}
        <div className="space-y-2.5">
          <h3 className="text-sm font-semibold text-[#1B1414]">
            Daily anchor &amp; key derivation
          </h3>
          <div className="overflow-x-auto rounded-[3px] border border-[#1B1414]/12 bg-[#FAF7F1]">
            <pre className="p-4 font-mono text-[12px] leading-[1.65] text-[#1B1414] whitespace-pre">
{`round    = ceil((midnight_utc_sec - ${DRAND_QUICKNET.genesisTimeSec}) / 3) + 1
chain    = ${DRAND_QUICKNET.chainHash}  (drand quicknet, bls-unchained-g1-rfc9380)
map_ver  = ${H2C_DERIVATION_VERSION}
h2c_msg  = "ecdlp.live:v1:round:" || round || ":" || randomness_32B_hex
Q        = RFC9380_hash_to_curve(h2c_msg, "ECDLP.LIVE-V1-with-<SUITE_ID>")
pubkey   = SEC1_v2_compressed(Q) | RFC8032_compressed(Q)
payload  = ecdlp.live|v1|<curve_id>|<round>|<handle>`}
            </pre>
          </div>
        </div>

        {/* Wire format & verifier summary — concise single-column list */}
        <div className="space-y-2.5 max-w-[68ch]">
          <h3 className="text-sm font-semibold text-[#1B1414]">
            Wire formats &amp; verifier contract
          </h3>
          <ul className="space-y-2 text-[13.5px] leading-relaxed text-[#4C3F3B]">
            <li>
              <strong className="font-medium text-[#1B1414]">Public keys:</strong>{" "}
              Short-Weierstrass curves publish compressed{" "}
              <span className="text-[#1B1414]">SEC 1 v2.0 §2.3.3</span> (
              <code className="font-mono text-[12.5px] text-[#1B1414]">02/03 || X</code>,
              big-endian; uncompressed <code className="font-mono text-[12.5px] text-[#1B1414]">04 || X || Y</code>{" "}
              also accepted). Ed25519 publishes{" "}
              <span className="text-[#1B1414]">RFC 8032 §5.1.2</span> compressed 32-byte
              little-endian <code className="font-mono text-[12.5px] text-[#1B1414]">y</code> plus
              the birational <span className="text-[#1B1414]">RFC 7748 §4.1</span> X25519{" "}
              <code className="font-mono text-[12.5px] text-[#1B1414]">u</code>-coordinate.
            </li>
            <li>
              <strong className="font-medium text-[#1B1414]">ECDSA signatures (9 curves):</strong>{" "}
              Fixed-width IEEE P1363 <code className="font-mono text-[12.5px] text-[#1B1414]">r || s</code>{" "}
              with low-<code className="font-mono text-[12.5px] text-[#1B1414]">s</code>{" "}
              (<code className="font-mono text-[12.5px] text-[#1B1414]">1 ≤ s ≤ ⌊n/2⌋</code>,
              SHA-256 on 36–256b, SHA-384 on P-384). ASN.1 DER is rejected. Both random and RFC 6979
              nonces verify.
            </li>
            <li>
              <strong className="font-medium text-[#1B1414]">Ed25519 signatures:</strong>{" "}
              Strict <span className="text-[#1B1414]">RFC 8032 §5.1.7</span> (canonical
              torsion-free <code className="font-mono text-[12.5px] text-[#1B1414]">R</code>,{" "}
              <code className="font-mono text-[12.5px] text-[#1B1414]">S &lt; L</code>,
              cofactorless verification).
            </li>
            <li>
              <strong className="font-medium text-[#1B1414]">Handles &amp; uniqueness:</strong>{" "}
              <code className="font-mono text-[12.5px] text-[#1B1414]">^[A-Za-z0-9_]&#123;1,15&#125;$</code>.
              Unique per <code className="font-mono text-[12.5px] text-[#1B1414]">(curve_id, round, handle)</code>{" "}
              and per <code className="font-mono text-[12.5px] text-[#1B1414]">(curve_id, round, r/R)</code>.
            </li>
          </ul>
        </div>

        {/* REST API — clean full-width list with scrollable endpoint lines (no mid-token wrapping) */}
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
              RFC 9380 hash-to-curve suites, DSTs &amp; Z constants (all 10 curves)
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
                . For the six §6.6.2 curves (<code className="font-mono">a = p − 3</code>,{" "}
                <code className="font-mono">p ≡ 3 mod 4</code>, <code className="font-mono">h = 1</code>
                ), <code className="font-mono">Z</code> is selected via RFC 9380 Appendix H.2{" "}
                <code className="font-mono">find_z_sswu</code> with{" "}
                <code className="font-mono">k = 128</code>.
              </p>
            </div>
          </details>

          <details className="rounded-[3px] border border-[#1B1414]/12 bg-[#FAF7F1] px-4 py-3 text-xs">
            <summary className="cursor-pointer font-medium text-[#1B1414] select-none">
              Non-standard &amp; stepping-stone curve parameters (a = p − 3)
            </summary>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-left font-mono text-[11px]">
                <thead>
                  <tr className="border-b border-[#1B1414]/12 text-[#6D5D57]">
                    <th className="py-1.5 pr-3 font-normal">Curve</th>
                    <th className="py-1.5 px-3 font-normal">Prime p</th>
                    <th className="py-1.5 px-3 font-normal">b</th>
                    <th className="py-1.5 pl-3 font-normal">Order n</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1B1414]/8 text-[#1B1414]">
                  {(
                    ["ecdlp-36", "ecdlp-52", "ecdlp-64", "secp112r1", "p160", "p192"] as const
                  ).map((id) => {
                    const c = SMALL_AND_112_PARAMS[id];
                    return (
                      <tr key={id}>
                        <td className="py-1.5 pr-3 text-[#6D2222] font-medium whitespace-nowrap">
                          {id}
                        </td>
                        <td className="py-1.5 px-3 whitespace-nowrap">0x{c.p.toString(16)}</td>
                        <td className="py-1.5 px-3 whitespace-nowrap">0x{c.b.toString(16)}</td>
                        <td className="py-1.5 pl-3 whitespace-nowrap">0x{c.n.toString(16)}</td>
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
