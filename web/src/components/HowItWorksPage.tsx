import { useEffect, type ReactNode } from "react";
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

const STEPS: Array<{ id: string; title: string; body: ReactNode }> = [
  {
    id: "why-it-exists",
    title: "Why this site exists",
    body: "ecdlp.live establishes verifiable empirical upper bounds on how long it takes to break elliptic-curve cryptography across security levels. It does not establish lower bounds or asymptotic complexity, and the absence of a submitted solution does not mean no solution exists.",
  },
  {
    id: "daily-publish",
    title: "A fresh challenge every midnight UTC",
    body: "At 00:00:00 UTC each day, ecdlp.live publishes ten elliptic-curve points, one per curve from a 36-bit browser warm-up through P-160 and P-192 up to secp256k1 and P-384. Work done yesterday cannot be recycled for tomorrow's targets.",
  },
  {
    id: "drand-entropy",
    title: "Entropy comes from drand, not from us",
    body: (
      <>
        Each daily challenge is seeded by the League of Entropy&apos;s drand quicknet randomness
        beacon. Every round is signed over BLS12-381 using RFC 9380 hash-to-curve (
        <code className="font-mono text-[12.5px] text-[#1B1414]">bls-unchained-g1-rfc9380</code>) by
        a decentralized threshold network and verified independently by your browser and the Worker.
      </>
    ),
  },
  {
    id: "nums-derivation",
    title: "RFC 9380 hash-to-curve derives a point with no private key",
    body: (
      <>
        From that daily drand seed, IETF RFC 9380{" "}
        <code className="font-mono text-[12.5px] text-[#1B1414]">hash_to_curve</code> maps the
        beacon output directly into each curve&apos;s prime-order subgroup — using the official §8
        random-oracle suites on P-256, P-384, secp256k1, and Ed25519, and §6.6.2 SSWU (
        <code className="font-mono text-[12.5px] text-[#1B1414]">XMD:SHA-256</code>) with published
        Appendix H.2 <code className="font-mono text-[12.5px] text-[#1B1414]">Z</code> constants on
        the six smaller and legacy curves. No private key is ever generated, stored, or known by
        anyone.
      </>
    ),
  },
  {
    id: "solve-ecdlp",
    title: "Solving ECDLP recovers the private key",
    body: (
      <>
        Multiplying base point <code className="font-mono text-[12.5px] text-[#1B1414]">G</code> by
        a secret scalar <code className="font-mono text-[12.5px] text-[#1B1414]">d</code> to
        compute <code className="font-mono text-[12.5px] text-[#1B1414]">Q = [d]G</code> takes
        microseconds; reversing <code className="font-mono text-[12.5px] text-[#1B1414]">Q</code>{" "}
        back to find <code className="font-mono text-[12.5px] text-[#1B1414]">d</code> is the
        Elliptic Curve Discrete Logarithm Problem.
      </>
    ),
  },
  {
    id: "sign-proof",
    title: "First valid signature wins the day",
    body: (
      <>
        Sign the canonical string{" "}
        <code className="rounded-[2px] border border-[#1B1414]/14 bg-[#FAF7F1] px-1.5 py-0.5 font-mono text-[12.5px] text-[#6D2222] break-all">
          ecdlp.live|v1|&lt;curve&gt;|&lt;round&gt;|&lt;handle&gt;
        </code>{" "}
        to prove knowledge of <code className="font-mono text-[12.5px] text-[#1B1414]">d</code>{" "}
        without revealing it. Binding your handle prevents front-running, and any validated break
        below the Production Use Line triggers the site-wide breach banner.
      </>
    ),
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
      {/* Intro */}
      <section className="space-y-3 border-b border-[#1B1414]/15 pb-6">
        <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 text-[#5E504C] hover:text-[#6D2222] transition-colors"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Back to leaderboard</span>
          </Link>
          <a
            href="#protocol"
            className="editorial-link text-[#524541] hover:text-[#6D2222]"
          >
            Protocol &amp; wire formats ↓
          </a>
        </div>

        <h1 className="text-2xl sm:text-[32px] font-semibold tracking-[-0.025em] text-[#1B1414] leading-[1.15]">
          How the daily challenge works
        </h1>
      </section>

      {/* Daily challenge lifecycle + detailed watchful canary animation */}
      <section
        aria-label="Challenge lifecycle"
        className="grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_224px] gap-8 md:gap-10 items-start border-b border-[#1B1414]/12 pb-6"
      >
        <div className="order-2 md:order-1 divide-y divide-[#1B1414]/12">
          {STEPS.map((s) => (
            <article key={s.id} className="py-5 first:pt-0 space-y-1.5 max-w-[68ch]">
              <h2 className="text-base sm:text-[17px] font-semibold text-[#1B1414]">{s.title}</h2>
              <p className="text-sm leading-relaxed text-[#5E504C]">{s.body}</p>
            </article>
          ))}
        </div>

        <figure className="order-1 md:order-2 md:sticky md:top-24 flex flex-col items-center">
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

      {/* Protocol Specification & REST API */}
      <section id="protocol" className="space-y-6 border-b border-[#1B1414]/12 pb-10 scroll-mt-8">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
          <div className="space-y-3.5">
            <h2 className="text-sm font-semibold text-[#1B1414]">
              Protocol guarantees &amp; anti-malleability
            </h2>
            <dl className="space-y-3 text-xs leading-relaxed text-[#5E504C]">
              <div>
                <dt className="font-medium text-[#1B1414]">
                  No insider keys (IETF RFC 9380 across all 10 curves)
                </dt>
                <dd className="mt-0.5">
                  Challenge points <code className="font-mono text-[#1B1414]">Q</code> derive directly from verified{" "}
                  <code className="font-mono text-[#1B1414]">drand</code> outputs via constant-time{" "}
                  <code className="font-mono text-[#1B1414]">RFC 9380 hash_to_curve</code> (random-oracle two-point sum, zero try-and-increment loops): official §8 suites on Ed25519 (§8.5 Elligator 2 + <code className="font-mono text-[#1B1414]">[8]P</code> cofactor clearing, birational X25519 <code className="font-mono text-[#1B1414]">u</code> per RFC 7748 §4.1), secp256k1 (§8.7 SSWU + 3-isogeny), P-256 (§8.2), and P-384 (§8.3); and §6.6.2 SSWU (<code className="font-mono text-[#1B1414]">XMD:SHA-256</code>) on the six smaller and legacy curves. Beacon verification also uses RFC 9380 (<code className="font-mono text-[#1B1414]">BLS_SIG_BLS12381G1_XMD:SHA-256_SSWU_RO_NUL_</code>).
                </dd>
              </div>
              <div>
                <dt className="font-medium text-[#1B1414]">
                  Public key wire formats (SEC 1 v2.0 §2.3.3 &amp; RFC 8032 §5.1.2)
                </dt>
                <dd className="mt-0.5">
                  The nine short-Weierstrass curves display compressed{" "}
                  <strong className="font-medium text-[#1B1414]">SEC 1 v2.0 §2.3.3</strong> points (
                  <code className="font-mono text-[#1B1414]">02 || X</code> for even{" "}
                  <code className="font-mono text-[#1B1414]">y</code>,{" "}
                  <code className="font-mono text-[#1B1414]">03 || X</code> for odd{" "}
                  <code className="font-mono text-[#1B1414]">y</code>, big-endian), which uniquely determine both coordinates in half the bytes; full uncompressed{" "}
                  <code className="font-mono text-[#1B1414]">04 || X || Y</code> and separate{" "}
                  <code className="font-mono text-[#1B1414]">(X, Y)</code> coordinates are available on every curve page and accepted by the verifier. Ed25519 uses{" "}
                  <strong className="font-medium text-[#1B1414]">IETF RFC 8032 §5.1.2</strong> compressed 32-byte little-endian{" "}
                  <code className="font-mono text-[#1B1414]">y</code> with{" "}
                  <code className="font-mono text-[#1B1414]">sign(x)</code> in bit 255, plus the birational{" "}
                  <strong className="font-medium text-[#1B1414]">RFC 7748 §4.1</strong> X25519{" "}
                  <code className="font-mono text-[#1B1414]">u</code>-coordinate.
                </dd>
              </div>
              <div>
                <dt className="font-medium text-[#1B1414]">
                  Seed-to-public-key map version (<code className="font-mono">{H2C_DERIVATION_VERSION}</code>)
                </dt>
                <dd className="mt-0.5">
                  Every stored challenge key and offline proof bundle records{" "}
                  <code className="font-mono text-[#1B1414]">derivationVersion: &quot;{H2C_DERIVATION_VERSION}&quot;</code>. If the hash-to-curve map ever changes in a future version, cached keys with a prior version regenerate automatically without affecting historical beacons.
                </dd>
              </div>
              <div>
                <dt className="font-medium text-[#1B1414]">
                  ECDSA verifier rules: FIPS 186-5, IEEE P1363 &amp; low-s
                </dt>
                <dd className="mt-0.5">
                  The verifier enforces fixed-width IEEE P1363{" "}
                  <code className="font-mono text-[#1B1414]">r||s</code> encoding (ASN.1 DER rejected), low-s canonicalization (<code className="font-mono text-[#1B1414]">1 ≤ s ≤ ⌊n/2⌋</code>, BIP 62), and SEC 1 v2.0 public keys to block third-party malleability. Any valid nonce (random or deterministic) verifies — a verifier cannot check RFC 6979 without knowing <code className="font-mono text-[#1B1414]">d</code>; our browser and Rust CLI signers use RFC 6979 purely as a signer safety practice.
                </dd>
              </div>
              <div>
                <dt className="font-medium text-[#1B1414]">
                  Re-randomization &amp; nonce-reuse protection
                </dt>
                <dd className="mt-0.5">
                  Same-handle re-randomization is blocked by{" "}
                  <code className="font-mono text-[#1B1414]">UNIQUE(curve_id, round, handle)</code> (one recorded proof per handle per curve per day, regardless of nonce). To protect solvers from accidentally leaking <code className="font-mono text-[#1B1414]">d</code> across handles, the server also enforces{" "}
                  <code className="font-mono text-[#1B1414]">UNIQUE(curve_id, round, r/R)</code> and rejects any submission reusing an already-published ECDSA <code className="font-mono text-[#1B1414]">r</code>-coordinate or Ed25519 <code className="font-mono text-[#1B1414]">R</code>-point (<code className="font-mono text-[#1B1414]">409 reused_nonce</code>).
                </dd>
              </div>
              <div>
                <dt className="font-medium text-[#1B1414]">Ed25519: strict RFC 8032</dt>
                <dd className="mt-0.5">
                  Enforces canonical <code className="font-mono text-[#1B1414]">R</code>,{" "}
                  <code className="font-mono text-[#1B1414]">S &lt; L</code>, torsion-free{" "}
                  <code className="font-mono text-[#1B1414]">R</code>, and cofactorless verification per RFC 8032.
                </dd>
              </div>
              <div>
                <dt className="font-medium text-[#1B1414]">Offline verifiable forever</dt>
                <dd className="mt-0.5">
                  Every recorded break exports a self-contained JSON verification bundle with the drand BLS12-381 beacon (RFC 9380), derived <code className="font-mono text-[#1B1414]">Q</code>, and canonical signature.
                </dd>
              </div>
            </dl>
          </div>

          <div className="space-y-3.5">
            <h2 className="text-sm font-semibold text-[#1B1414]">
              Anchor formula &amp; REST API
            </h2>
            <pre className="rounded-[3px] border border-[#1B1414]/12 bg-[#FAF7F1] p-3.5 font-mono text-[11.5px] leading-relaxed text-[#1B1414] whitespace-pre-wrap break-all">
{`round     = ceil((midnight_utc_sec - ${DRAND_QUICKNET.genesisTimeSec}) / 3) + 1
drand     = ${DRAND_QUICKNET.chainHash.slice(0, 20)}… (bls-unchained-g1-rfc9380)
map_ver   = ${H2C_DERIVATION_VERSION}
h2c_msg   = "ecdlp.live:v1:round:" || round || ":" || randomness_32B
Q         = RFC9380_hash_to_curve(h2c_msg, "ECDLP.LIVE-V1-with-<SUITE_ID>")
pubkey    = SEC1_v2_compressed(Q) | RFC8032_compressed(Q)
payload   = ecdlp.live|v1|<curve_id>|<round>|<handle>

GET  /api/overview?date=YYYY-MM-DD
GET  /api/curve/<curve_id>?date=YYYY-MM-DD
GET  /api/history?end=YYYY-MM-DD&days=N
GET  /api/hall-of-fame
GET  /api/proof/<id>/bundle
POST /api/verify       { curve_id, round, handle, signature_hex, public_key_hex? }
POST /api/submissions  { curve_id, round, handle, signature_hex, public_key_hex?, compute_ms? }`}
            </pre>
          </div>
        </div>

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
                        <td className="py-1.5 pr-3 text-[#6D2222] font-medium whitespace-nowrap">{c.id}</td>
                        <td className="py-1.5 px-3 whitespace-nowrap" title={`DST: ${s.dst}`}>{s.suiteId}</td>
                        <td className="py-1.5 px-3 text-[#5E504C] whitespace-nowrap">{s.rfcSection}</td>
                        <td className="py-1.5 px-2 text-right tabular whitespace-nowrap">{s.L}B</td>
                        <td className="py-1.5 pl-2 text-right tabular whitespace-nowrap">{s.zSigned}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              <p className="mt-2.5 font-sans text-[11px] text-[#6D5D57]">
                Domain Separation Tag per RFC 9380 §3.1:{" "}
                <code className="font-mono text-[#1B1414]">ECDLP.LIVE-V1-with-&lt;SUITE_ID&gt;</code>.
                For the six §6.6.2 curves (<code className="font-mono">a = p − 3</code>,{" "}
                <code className="font-mono">p ≡ 3 mod 4</code>, <code className="font-mono">h = 1</code>),{" "}
                <code className="font-mono">Z</code> is selected via RFC 9380 Appendix H.2{" "}
                <code className="font-mono">find_z_sswu</code> with <code className="font-mono">k = 128</code>.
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
                  {(["ecdlp-36", "ecdlp-52", "ecdlp-64", "secp112r1", "p160", "p192"] as const).map(
                    (id) => {
                      const c = SMALL_AND_112_PARAMS[id];
                      return (
                        <tr key={id}>
                          <td className="py-1.5 pr-3 text-[#6D2222] font-medium">{id}</td>
                          <td className="py-1.5 px-3">0x{c.p.toString(16)}</td>
                          <td className="py-1.5 px-3">0x{c.b.toString(16)}</td>
                          <td className="py-1.5 pl-3">0x{c.n.toString(16)}</td>
                        </tr>
                      );
                    }
                  )}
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
            <span>Deep dive: ECDLP algorithms &amp; Pollard&apos;s rho</span>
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
