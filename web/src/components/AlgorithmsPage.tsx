import { Link } from "react-router";
import { ArrowLeft, ExternalLink } from "lucide-react";
import { EcdlpTutorial } from "@/components/EcdlpTutorial";
import { Pow2, Sub, Sup } from "@/components/MathText";
import { ALL_CURVES, getWeierstrassBigIntParams, RFC9380_SPECS } from "@worker/curves";
import { CURVE_PRESENTATION } from "@/lib/humanCopy";

const REPO_BLOB = "https://github.com/grittygrease/ecdlp.live/blob/main";

interface AlgoEntry {
  name: string;
  time: string;
  memory: string;
  model: string;
  notes: string;
}

const ALGORITHMS: AlgoEntry[] = [
  {
    name: "Brute force (linear scan)",
    time: "O(n)",
    memory: "O(1)",
    model: "Generic (classical)",
    notes: "Tests G, 2G, 3G, … sequentially; expected n/2 group operations.",
  },
  {
    name: "Baby-Step Giant-Step (BSGS)",
    time: "O(√n)",
    memory: "O(√n)",
    model: "Generic (classical)",
    notes: "Deterministic meet-in-the-middle lookup storing ⌈√n⌉ points. Achieves square-root time, but O(√n) memory becomes the bottleneck long before time does.",
  },
  {
    name: "Pollard's rho",
    time: "O(√n)",
    memory: "O(1) serial · tunable (DP)",
    model: "Generic (classical)",
    notes: "Randomized collision search with expected ~√(πn / 2) group operations. Storing distinguished points (k trailing zero bits) trades tunable memory O(√n / 2^k) for linear parallel speedup across workers; point negation (−P) halves the search space to ~√(πn / 4) ops.",
  },
  {
    name: "Pollard's rho + GLV automorphism",
    time: "O(√n)",
    memory: "O(1) serial · tunable (DP)",
    model: "secp256k1-specific",
    notes: "secp256k1 (y² = x³ + 7, j = 0) admits an efficiently computable order-3 automorphism φ(x, y) = (βx, y) = [λ](x, y). Combining φ with negation partitions the group into 6-element equivalence classes, reducing expected Pollard's rho work to ~√(πn / 12) ops (√6 ≈ 2.45× over plain rho; √3 ≈ 1.73× over negation-only rho).",
  },
  {
    name: "Pollard's Kangaroo (Lambda)",
    time: "O(√w)",
    memory: "O(1) serial · tunable (DP)",
    model: "Generic (bounded interval)",
    notes: "Collision search for when the secret scalar d is known to lie in a bounded interval [a, b] of width w ≪ n (expected ~2√w ops in the basic form; ~1.36√w with equivalence-class variants).",
  },
  {
    name: "MOV / Frey-Rück pairing reduction",
    time: "L[1/3, c]",
    memory: "Sub-exponential",
    model: "Pairing-friendly (small k)",
    notes: "Maps G₁ ECDLP into the multiplicative target field of degree k via Weil/Tate pairings e(Q, T) = e(G, T)^d. On supersingular k=2 curves (SS-36 through SS-256), finite-field index calculus / NFS solves the target field dramatically faster than O(√r) rho on G₁.",
  },
  {
    name: "exTNFS / SexTNFS",
    time: "L[1/3, c]",
    memory: "Sub-exponential",
    model: "Composite k (MNT4, BN, BLS12)",
    notes: "Kim & Barbulescu (2016) extended Tower NFS exploits composite embedding degrees such as k=4 (MNT4-126, 503-bit target field) and k=12. It cut BN254 (3,044-bit target field) from ~128 bits to ~100 bits, motivating BLS12-381's 381-bit prime (4,569-bit target field, ~120–126 bits effective security).",
  },
  {
    name: "Shor's algorithm",
    time: "O((log n)³) gates",
    memory: "O(log n) qubits",
    model: "Generic (quantum)",
    notes: "Solves ECDLP in polynomial quantum circuit size on a large fault-tolerant quantum computer (~2,100–2,330 logical qubits for a 256-bit curve in Roetteler et al. / Häner et al. resource estimates).",
  },
];

export function AlgorithmsPage() {
  return (
    <main className="mx-auto w-full max-w-[1060px] flex-1 px-5 pt-8 sm:px-8 space-y-12">
      {/* Header */}
      <section className="space-y-3 border-b border-[#1B1414]/15 pb-6">
        <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 text-[#5E504C] hover:text-[#6D2222] transition-colors"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Back to leaderboard</span>
          </Link>

          <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-[#5E504C]">
            <a href="#ecdlp-tutorial" className="editorial-link text-[#6D2222]">
              Visual walkthrough
            </a>
            <a href="#algorithms" className="hover:text-[#1B1414]">
              Algorithms
            </a>
            <a href="#pairings" className="hover:text-[#1B1414]">
              Pairing attacks
            </a>
            <a href="#parameters" className="hover:text-[#1B1414]">
              {ALL_CURVES.length}-curve parameters
            </a>
            <Link to="/pairings" className="hover:text-[#6D2222]">
              Pairing-friendly curves →
            </Link>
          </div>
        </div>

        <h1 className="text-2xl sm:text-[32px] font-semibold tracking-[-0.025em] text-[#1B1414] leading-[1.15]">
          ECDLP algorithms &amp; visual deep dive
        </h1>
      </section>

      {/* Interactive 3-Stage Visual Tutorial */}
      <EcdlpTutorial />

      {/* Existing ECDLP Algorithms Survey */}
      <section id="algorithms" className="space-y-5 border-t border-[#1B1414]/15 pt-10">
        <div className="max-w-[66ch] space-y-1.5">
          <h2 className="text-xl font-semibold tracking-[-0.02em] text-[#1B1414]">
            Existing algorithms for solving ECDLP
          </h2>
          <p className="text-sm text-[#5E504C]">
            In plain prime-order elliptic-curve subgroups (where embedding degree k ≈ r), no classical sub-exponential algorithm like the number field sieve for RSA is known. Classical solvers rely on generic square-root collision search, plus constant-factor speedups from curve automorphisms (point negation across all curves, and the GLV automorphism on j = 0 curves like secp256k1, BN254, and BLS12-381).
          </p>
          <p className="text-xs text-[#574A45]">
            On pairing-friendly curves (small embedding degree k), bilinear maps open a second sub-exponential attack front in GF(p<Sup>k</Sup>)*:{" "}
            <Link to="/pairings" className="editorial-link text-[#6D2222]">
              open the parallel pairing-friendly challenge ladder →
            </Link>
          </p>
        </div>

        <div className="overflow-x-auto border-t border-[#1B1414]/15">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[#1B1414]/15 text-[11px] text-[#6D5D57]">
                <th className="py-2.5 pr-4 font-normal">Algorithm</th>
                <th className="py-2.5 px-3 font-normal">Time</th>
                <th className="py-2.5 px-3 font-normal">Memory</th>
                <th className="py-2.5 px-3 font-normal">Model</th>
                <th className="py-2.5 pl-3 font-normal">Notes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1B1414]/10">
              {ALGORITHMS.map((a) => (
                <tr key={a.name} className="align-top hover:bg-[#EBE3D5]/35">
                  <td className="py-3.5 pr-4 font-medium text-[#1B1414] whitespace-nowrap">
                    {a.name}
                  </td>
                  <td className="py-3.5 px-3 font-medium text-[#6D2222] whitespace-nowrap">
                    {a.time}
                  </td>
                  <td className="py-3.5 px-3 text-[#5E504C] whitespace-nowrap">
                    {a.memory}
                  </td>
                  <td className="py-3.5 px-3 text-[#6D5D57] whitespace-nowrap">
                    {a.model}
                  </td>
                  <td className="py-3.5 pl-3 text-[#5E504C] leading-relaxed min-w-[260px]">
                    {a.notes}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Open-source solver implementation references */}
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 pt-2 text-xs text-[#5E504C]">
          <span>Inspect our Crandall-batched Pollard&apos;s rho solver:</span>
          {[
            { label: "crates/ecdlp-core/src/rho.rs", path: "crates/ecdlp-core/src/rho.rs" },
            { label: "crates/ecdlp-solver/src/main.rs", path: "crates/ecdlp-solver/src/main.rs" },
            { label: "crates/ecdlp-wasm/src/lib.rs", path: "crates/ecdlp-wasm/src/lib.rs" },
          ].map((f) => (
            <a
              key={f.path}
              href={`${REPO_BLOB}/${f.path}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 font-mono text-[11px] text-[#6D2222] hover:underline"
            >
              <span>{f.label}</span>
              <ExternalLink className="h-2.5 w-2.5 shrink-0" />
            </a>
          ))}
        </div>
      </section>

      {/* Concise Two-Front Pairing Security Summary */}
      <section id="pairings" className="space-y-4 border-t border-[#1B1414]/15 pt-10">
        <div className="max-w-[66ch] space-y-1.5">
          <h2 className="text-xl font-semibold tracking-[-0.02em] text-[#1B1414]">
            Why pairing-friendly curves have two attack fronts
          </h2>
          <p className="text-sm text-[#5E504C]">
            Ordinary prime-order curves have embedding degree k ≈ r, making bilinear pairings infeasible. Pairing-friendly curves choose a small embedding degree k (such as k=2 on supersingular curves, k=4 on MNT4, or k=12 on BN/BLS12) so an efficiently computable map e: G<Sub>1</Sub> × G<Sub>2</Sub> → G<Sub>T</Sub> ⊂ GF(p<Sup>k</Sup>)* exists. Effective classical security is therefore min(G<Sub>1</Sub> Pollard&apos;s rho, target-field NFS/exTNFS).
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 border-y border-[#1B1414]/12 divide-y sm:divide-y-0 sm:divide-x divide-[#1B1414]/12 text-xs">
          <div className="py-3 sm:pr-4 space-y-0.5">
            <div className="text-xs font-semibold text-[#1B1414]">
              <Link to="/curve/ss-128" className="hover:text-[#6D2222]">
                SS-128 (k=2)
              </Link>
            </div>
            <p className="text-[#524541] leading-snug">
              63-bit G<Sub>1</Sub> rho front, yet Tate pairing drops it into a 256-bit GF(p<Sup>2</Sup>)* target field solvable in under a minute with CADO-NFS.
            </p>
          </div>

          <div className="py-3 sm:px-4 space-y-0.5">
            <div className="text-xs font-semibold text-[#1B1414] tabular">
              <Link to="/curve/bn254" className="hover:text-[#6D2222]">
                BN254 (<Pow2 exp={100} approx />)
              </Link>{" "}
              <span className="text-[#574A45]">↔</span>{" "}
              <Link to="/curve/p192" className="hover:text-[#6D2222]">
                P-192 (<Pow2 exp={96} />)
              </Link>
            </div>
            <p className="text-[#524541] leading-snug">
              3,044-bit GF(p<Sup>12</Sup>) exTNFS drops BN254 ~27 bits below its 127-bit G<Sub>1</Sub> rho front.
            </p>
          </div>

          <div className="py-3 sm:pl-4 space-y-0.5">
            <div className="text-xs font-semibold text-[#1B1414] tabular">
              <Link to="/curve/bls12-381" className="hover:text-[#6D2222]">
                BLS12-381 (<Pow2 exp={124} approx />)
              </Link>{" "}
              <span className="text-[#574A45]">↔</span>{" "}
              <Link to="/curve/ed25519" className="hover:text-[#6D2222]">
                Ed25519 / P-256
              </Link>
            </div>
            <p className="text-[#524541] leading-snug">
              381-bit prime widens GF(p<Sup>12</Sup>) to 4,569 bits against SexTNFS while subgroup order r remains 255-bit; anchors drand quicknet.
            </p>
          </div>
        </div>
      </section>

      {/* Complete Curve Ladder & Parameters */}
      <section id="parameters" className="space-y-4 border-t border-[#1B1414]/15 pt-10">
        <div className="border-b border-[#1B1414]/20 pb-2.5">
          <h2 className="text-sm font-semibold text-[#1B1414]">
            {ALL_CURVES.length}-curve parameters &amp; standards
          </h2>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[#1B1414]/15 text-[11px] text-[#6D5D57]">
                <th className="py-2 pr-3 font-normal">Curve</th>
                <th className="py-2 px-3 font-normal">Bits</th>
                <th className="py-2 px-3 font-normal">Expected ops</th>
                <th className="py-2 px-3 font-normal">Signature</th>
                <th className="py-2 pl-3 font-normal">Parameters / Standard</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1B1414]/10">
              {ALL_CURVES.map((c) => {
                const custom = getWeierstrassBigIntParams(c.id);
                return (
                  <tr
                    key={c.id}
                    className="hover:bg-[#EBE3D5]/40 transition-colors"
                  >
                    <td className="py-3 pr-3 whitespace-nowrap">
                      <div className="flex items-center gap-2">
                        <span
                          aria-hidden="true"
                          style={{ backgroundColor: CURVE_PRESENTATION[c.id].accent }}
                          className="h-2 w-2 rounded-full shrink-0"
                        />
                        <span className="font-semibold text-[#1B1414]">
                          {CURVE_PRESENTATION[c.id].curveName}
                        </span>
                      </div>
                    </td>
                    <td className="py-3 px-3 text-[#5E504C] tabular whitespace-nowrap">
                      {c.bits}
                    </td>
                    <td className="py-3 px-3 font-medium text-[#6D2222] tabular whitespace-nowrap">
                      <Pow2
                        exp={CURVE_PRESENTATION[c.id].log2Work}
                        approx={CURVE_PRESENTATION[c.id].rhoApprox}
                        suffix={c.expectedRhoOps.split(" ").slice(1).join(" ") || "ops"}
                      />
                    </td>
                    <td className="py-3 px-3 text-[#5E504C] whitespace-nowrap">
                      {c.sigScheme}
                    </td>
                    <td className="py-3 pl-3 text-xs text-[#5E504C]">
                      {custom ? (
                        <div>
                          <div className="font-mono text-[11px]">
                            p=0x{custom.p.toString(16)}, a=
                            {custom.a === custom.p - 3n ? "p−3" : `0x${custom.a.toString(16)}`}, b=0x
                            {custom.b.toString(16)}, n=0x{custom.n.toString(16)}
                            {custom.h > 1n ? `, h=0x${custom.h.toString(16)}` : ""}
                          </div>
                          <div className="font-mono text-[10.5px] text-[#6D5D57]">
                            {RFC9380_SPECS[c.id].suiteId} · L={RFC9380_SPECS[c.id].L}B · Z={RFC9380_SPECS[c.id].zSigned}
                          </div>
                        </div>
                      ) : (
                        <div>
                          <div>{c.alias} · {c.usageNote}</div>
                          <div className="font-mono text-[10.5px] text-[#6D5D57]">
                            {RFC9380_SPECS[c.id].rfcSection}: {RFC9380_SPECS[c.id].suiteId} (Z={RFC9380_SPECS[c.id].zSigned})
                          </div>
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </main>
  );
}
