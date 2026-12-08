import { Fragment, type CSSProperties, type ReactNode } from "react";
import { Link } from "react-router";
import { ArrowLeft, ExternalLink } from "lucide-react";
import { CurveGlyph } from "@/components/CurveGlyph";
import { EcdlpTutorial } from "@/components/EcdlpTutorial";
import { Pow2, Sub, Sup } from "@/components/MathText";
import { cn } from "@/lib/format";
import {
  ALL_CURVES,
  PAIRING_CURVES,
  PRIME_CURVES,
  getWeierstrassBigIntParams,
  RFC9380_SPECS,
  type CurveMetadata,
} from "@worker/curves";
import { CURVE_PRESENTATION } from "@/lib/humanCopy";

const REPO_BLOB = "https://github.com/grittygrease/ecdlp.live/blob/main";

function FieldStar({ exp }: { exp: string }) {
  return (
    <span className="whitespace-nowrap">
      𝔽
      <Sub>
        p
        <sup className="text-[0.82em] leading-none relative -top-[0.32em] align-baseline ml-[0.5px]">
          {exp}
        </sup>
      </Sub>
      <Sup>*</Sup>
    </span>
  );
}

interface AlgoEntry {
  name: string;
  time: ReactNode;
  memory: ReactNode;
  model: ReactNode;
  notes: ReactNode;
}

const ALGORITHMS: AlgoEntry[] = [
  {
    name: "Exhaustive scan",
    time: "O(n)",
    memory: "O(1)",
    model: "Generic (classical)",
    notes: (
      <>
        Evaluates G, [2]G, [3]G, … sequentially against Q; expected n/2 group additions with no
        algebraic leverage.
      </>
    ),
  },
  {
    name: "Pohlig–Hellman",
    time: (
      <>
        O(∑ e<Sub>i</Sub>(log n + √p<Sub>i</Sub>))
      </>
    ),
    memory: (
      <>
        O(1) to O(√p<Sub>max</Sub>)
      </>
    ),
    model: (
      <>
        Composite n = ∏ p<Sub>i</Sub>
        <Sup>e</Sup>
      </>
    ),
    notes: (
      <>
        Projects ECDLP into each prime-power subgroup and recombines residues via CRT, reducing
        hardness to the largest prime factor p<Sub>max</Sub> of n. Every curve on ecdlp.live clears
        cofactors and operates strictly in a large prime-order subgroup r.
      </>
    ),
  },
  {
    name: "Baby-Step Giant-Step (BSGS)",
    time: "O(√n)",
    memory: "O(√n)",
    model: "Generic (classical)",
    notes: (
      <>
        Deterministic meet-in-the-middle search storing m = ⌈√n⌉ precomputed baby steps [j]G and
        stepping Q − [im]G. Achieves square-root time, but O(√n) memory becomes the hard ceiling
        long before compute time does.
      </>
    ),
  },
  {
    name: "Pollard’s rho",
    time: "O(√n)",
    memory: "O(1) serial · tunable (DP)",
    model: "Generic (classical)",
    notes: (
      <>
        Randomized r-adding collision walk with expected √(πn / 2) group operations. Storing
        distinguished points (k trailing zero bits, van Oorschot–Wiener) trades O(√n / 2
        <Sup>k</Sup>) memory for linear parallel speedup; exploiting point negation (−P) halves the
        search space to √(πn / 4) ops.
      </>
    ),
  },
  {
    name: "Pollard’s rho + GLV endomorphism",
    time: "O(√n)",
    memory: "O(1) serial · tunable (DP)",
    model: "j = 0 curves (secp256k1, BN, BLS12)",
    notes: (
      <>
        Curves with j-invariant 0 (y<Sup>2</Sup> = x<Sup>3</Sup> + b) over primes p ≡ 1 (mod 3)
        admit an efficiently computable order-3 automorphism φ(x, y) = (βx, y) = [λ](x, y). Combined
        with negation, orbits partition into 6-element equivalence classes, reducing expected work
        to √(πn / 12) ops (√6 ≈ 2.45× over plain rho; √3 ≈ 1.73× over negation-only rho).
      </>
    ),
  },
  {
    name: "Pollard’s Kangaroo (Lambda)",
    time: "O(√w)",
    memory: "O(1) serial · tunable (DP)",
    model: "Bounded interval d ∈ [a, b]",
    notes: (
      <>
        Tame-and-wild collision search when d is known to lie in a sub-interval of width w ≪ n
        (~2√w expected ops in classic form; ~1.36√w with equivalence-class variants). Not applicable
        to uniform RFC 9380 daily targets.
      </>
    ),
  },
  {
    name: "MOV / Frey–Rück pairing transfer",
    time: "L[1/3, c]",
    memory: "Sub-exponential",
    model: "Small embedding degree k",
    notes: (
      <>
        Maps ECDLP from G<Sub>1</Sub> into the order-r multiplicative subgroup μ<Sub>r</Sub> ⊂{" "}
        <FieldStar exp="k" /> via Weil or Tate pairings e(Q, T) = e(G, T)<Sup>d</Sup>. On
        supersingular k = 2 curves (SS-36 through SS-256), finite-field index calculus / NFS solves
        the target field dramatically faster than O(√r) rho on G<Sub>1</Sub>.
      </>
    ),
  },
  {
    name: "exTNFS / SexTNFS",
    time: "L[1/3, c]",
    memory: "Sub-exponential",
    model: "Composite k (MNT4, BN, BLS12)",
    notes: (
      <>
        Kim &amp; Barbulescu (2016) extended Tower NFS exploits composite extension degrees such as
        k = 4 (MNT4-126, 503-bit target field) and k = 12; Special exTNFS further leverages
        polynomial-parameterized primes p(u). This reduced BN254 (3,044-bit target field) from ~128
        bits to ~100 bits and motivated BLS12-381’s 381-bit prime (4,569-bit target field, ~120–126
        bits effective security).
      </>
    ),
  },
  {
    name: "Shor’s algorithm",
    time: (
      <>
        O((log n)<Sup>3</Sup>) gates
      </>
    ),
    memory: "O(log n) logical qubits",
    model: "Fault-tolerant quantum",
    notes: (
      <>
        Recovers d in polynomial circuit size via quantum Fourier sampling over ℤ/nℤ × ℤ/nℤ. Unlike
        exponential classical work (2<Sup>18</Sup> → 2<Sup>128</Sup>), logical width scales linearly
        in bit length: ~680 logical qubits at 64-bit, ~1,170 at 112-bit, ~1,650 at 160-bit, and
        ~2,330–2,620 (~2.5B T-gates) at 256-bit in Roetteler / Häner et al. schedules, or down to
        1,193 logical qubits on P-256 via Chevignard–Fouque–Schrottenloher (2024) at ~22 runs and
        ~2<Sup>40</Sup> Toffolis/run, before physical QEC overhead.
      </>
    ),
  },
];

export function AlgorithmsPage() {
  const renderParameterRows = (curves: readonly CurveMetadata[]) =>
    curves.map((c, idx) => {
      const pres = CURVE_PRESENTATION[c.id];
      const custom = getWeierstrassBigIntParams(c.id);
      const isFirstProduction =
        c.belowProductionLine && (idx === 0 || !curves[idx - 1].belowProductionLine);
      const washStyle = {
        "--row-wash": pres.rowWash,
        "--row-wash-hover": pres.rowWashHover,
      } as CSSProperties;

      return (
        <Fragment key={c.id}>
          {isFirstProduction && (
            <tr className="bg-transparent">
              <td colSpan={5} className="pt-3 pb-2.5 px-3">
                <div className="flex items-center gap-3">
                  <span className="font-editorial italic text-[13px] font-medium text-prod-line shrink-0">
                    Production use line
                  </span>
                  <div className="flex-1 border-t-[1.5px] border-dashed border-prod-line/70" />
                </div>
              </td>
            </tr>
          )}
          <tr
            style={washStyle}
            className={cn(
              "ledger-specimen-row",
              idx > 0 && !isFirstProduction && "border-t-[2px] border-paper"
            )}
          >
            <td className="py-3 pl-3 pr-3 whitespace-nowrap align-top">
              <Link
                to={`/curve/${c.id}`}
                className="group inline-flex items-center gap-2 text-ink hover:text-oxblood transition-colors"
              >
                <CurveGlyph curveId={c.id} color={pres.accent} size={14} />
                <span className="font-semibold">{pres.curveName}</span>
              </Link>
            </td>
          <td className="py-3 px-3 text-ink-body tabular whitespace-nowrap align-top">
            {c.bits}
          </td>
          <td className="py-3 px-3 font-medium text-oxblood tabular whitespace-nowrap align-top">
            <Pow2
              exp={pres.log2Work}
              approx={pres.rhoApprox}
              suffix={c.expectedRhoOps.split(" ").slice(1).join(" ") || "ops"}
            />
          </td>
          <td className="py-3 px-3 text-ink-body whitespace-nowrap align-top">
            {c.sigScheme}
          </td>
          <td className="py-3 pl-3 pr-3 text-xs text-ink-body align-top">
            {custom ? (
              <div className="space-y-0.5">
                <div className="font-mono text-[11px] text-ink break-words [overflow-wrap:anywhere]">
                  p=0x{custom.p.toString(16)}, a=
                  {custom.a === custom.p - 3n ? "p−3" : `0x${custom.a.toString(16)}`}, b=0x
                  {custom.b.toString(16)}, n=0x{custom.n.toString(16)}
                  {custom.h > 1n ? `, h=0x${custom.h.toString(16)}` : ""}
                </div>
                <div className="font-mono text-[10.5px] text-ink-muted">
                  {RFC9380_SPECS[c.id].suiteId} · L={RFC9380_SPECS[c.id].L}B · Z=
                  {RFC9380_SPECS[c.id].zSigned}
                </div>
              </div>
            ) : (
              <div className="space-y-0.5">
                <div>
                  <span className="text-ink">{c.alias}</span>
                  <span className="text-ink-muted"> · {c.usageNote}</span>
                </div>
                <div className="font-mono text-[10.5px] text-ink-muted">
                  {RFC9380_SPECS[c.id].rfcSection}: {RFC9380_SPECS[c.id].suiteId} (Z=
                  {RFC9380_SPECS[c.id].zSigned})
                </div>
              </div>
            )}
          </td>
        </tr>
        </Fragment>
      );
    });

  return (
    <main className="mx-auto w-full max-w-[1060px] flex-1 px-5 pt-7 sm:px-8 space-y-16">
      {/* Header */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 text-ink-subtle hover:text-oxblood transition-colors"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Back to leaderboard</span>
          </Link>

          <nav aria-label="Page sections" className="flex flex-wrap items-center gap-x-5 gap-y-1 text-ink-secondary">
            <a href="#ecdlp-tutorial" className="hover:text-oxblood transition-colors">
              Group law &amp; rho
            </a>
            <a href="#algorithms" className="hover:text-oxblood transition-colors">
              Algorithms
            </a>
            <a href="#pairings" className="hover:text-oxblood transition-colors">
              Pairing attacks
            </a>
            <a href="#parameters" className="hover:text-oxblood transition-colors">
              {ALL_CURVES.length}-curve ledger
            </a>
            <Link to="/pairings" className="text-oxblood hover:underline transition-colors">
              Pairing ladder →
            </Link>
          </nav>
        </div>

        <div className="space-y-2 pt-1">
          <h1 className="font-editorial text-[30px] sm:text-[38px] font-medium tracking-[-0.02em] text-ink leading-[1.08]">
            ECDLP algorithms &amp; mathematical notes
          </h1>
          <p className="max-w-[70ch] text-[14px] leading-relaxed text-ink-body">
            Interactive plates for the chord-and-tangent group law, prime-field reduction,
            Pollard’s rho, and Tate pairing MOV transfers, followed by a survey of classical,
            pairing-reduction, and quantum attacks and the complete {ALL_CURVES.length}-curve domain
            parameter ledger.
          </p>
        </div>
      </section>

      {/* Interactive 3-Plate Mathematical Tutorial */}
      <EcdlpTutorial />

      {/* Existing ECDLP Algorithms Survey */}
      <section id="algorithms" className="space-y-5 scroll-mt-20">
        <div className="max-w-[70ch] space-y-2.5">
          <div aria-hidden="true" className="h-[1.5px] w-12 bg-ink/32 mb-3.5" />
          <h2 className="font-editorial text-[24px] sm:text-[27px] font-medium tracking-[-0.015em] text-ink leading-tight">
            Classical, pairing &amp; quantum algorithms
          </h2>
          <p className="text-[13.5px] leading-relaxed text-ink-body">
            In an ordinary prime-order elliptic-curve subgroup (where embedding degree{" "}
            <code className="font-mono text-[12px] text-ink">k ≈ r</code>), no classical
            sub-exponential index-calculus algorithm comparable to the number field sieve for RSA is
            known. Classical solvers therefore rely on generic square-root collision search plus
            constant-factor speedups from curve automorphisms—point negation across all curves and
            the GLV endomorphism on{" "}
            <code className="font-mono text-[12px] text-ink">j = 0</code> curves.
          </p>
          <p className="text-xs text-ink-muted">
            When the embedding degree <code className="font-mono text-ink">k</code> is small,
            bilinear pairings open a second sub-exponential front in{" "}
            <code className="font-mono text-ink">
              <FieldStar exp="k" />
            </code>
            :{" "}
            <Link to="/pairings" className="editorial-link text-oxblood">
              inspect the pairing-friendly challenge ladder →
            </Link>
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs border-b border-ink/20">
            <thead>
              <tr className="border-b-[1.5px] border-ink/28 text-[11px] text-ink-muted">
                <th className="py-2.5 pr-4 font-medium w-[170px]">Algorithm</th>
                <th className="py-2.5 px-3 font-medium w-[150px]">Time</th>
                <th className="py-2.5 px-3 font-medium w-[135px]">Memory</th>
                <th className="py-2.5 px-3 font-medium w-[160px]">Setting</th>
                <th className="py-2.5 pl-3 font-medium">Notes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-ink/8">
              {ALGORITHMS.map((a) => (
                <tr key={a.name} className="align-top hover:bg-linen/30 transition-colors">
                  <td className="py-3.5 pr-4 font-semibold text-ink leading-snug">
                    {a.name}
                  </td>
                  <td className="py-3.5 px-3 font-mono text-[11.5px] font-medium text-oxblood whitespace-nowrap">
                    {a.time}
                  </td>
                  <td className="py-3.5 px-3 font-mono text-[11px] text-ink-body leading-snug">
                    {a.memory}
                  </td>
                  <td className="py-3.5 px-3 text-ink-muted leading-snug">
                    {a.model}
                  </td>
                  <td className="py-3.5 pl-3 text-ink-body leading-[1.6] min-w-[260px]">
                    {a.notes}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Classical vs. quantum crossover + references */}
        <div className="space-y-2.5 pt-1 text-xs">
          <p className="max-w-[74ch] text-[13px] leading-relaxed text-ink-body">
            <span className="font-editorial italic text-[14px] text-ink">
              Classical–quantum crossover:
            </span>{" "}
            Because fault-tolerant QEC cycles incur steep constant-factor overhead, classical GPUs
            break 36–96-bit curves in milliseconds to seconds where an early fault-tolerant quantum
            circuit would spend minutes. The empirical crossover sits around 112–160 bits (
            <Link to="/curve/secp112r1" className="text-ink hover:text-oxblood underline decoration-ink/20 underline-offset-2">
              secp112r1
            </Link>{" "}
            and{" "}
            <Link to="/curve/p160" className="text-ink hover:text-oxblood underline decoration-ink/20 underline-offset-2">
              P-160
            </Link>
            ), just above the Production Use Line.
          </p>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-ink-muted">
            <span className="font-editorial italic text-[13px]">
              Reference implementation (Crandall-batched ρ):
            </span>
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
                className="inline-flex items-center gap-1 font-mono text-[11px] text-oxblood hover:underline"
              >
                <span>{f.label}</span>
                <ExternalLink className="h-2.5 w-2.5 shrink-0" />
              </a>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-ink-muted">
            <span className="font-editorial italic text-[13px]">Related benchmarks:</span>
            <a
              href="https://www.certicom.com/content/certicom/en/challenges.html"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-ink-secondary hover:text-oxblood hover:underline"
            >
              <span>Certicom ECC Challenges (1997)</span>
              <ExternalLink className="h-2.5 w-2.5 shrink-0" />
            </a>
            <a
              href="https://eprint.iacr.org/2009/398"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-ink-secondary hover:text-oxblood hover:underline"
            >
              <span>Bos et al. — 112-bit PS3 record (2009)</span>
              <ExternalLink className="h-2.5 w-2.5 shrink-0" />
            </a>
            <a
              href="https://arxiv.org/abs/2508.14011"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-ink-secondary hover:text-oxblood hover:underline"
            >
              <span>Dallaire-Demers, Doyle &amp; Foo — Quantum ECDLP ladder (arXiv:2508.14011)</span>
              <ExternalLink className="h-2.5 w-2.5 shrink-0" />
            </a>
          </div>
        </div>
      </section>

      {/* Two-Front Pairing Security Summary */}
      <section id="pairings" className="space-y-6 scroll-mt-20">
        <div className="max-w-[70ch] space-y-2.5">
          <div aria-hidden="true" className="h-[1.5px] w-12 bg-ink/32 mb-3.5" />
          <h2 className="font-editorial text-[24px] sm:text-[27px] font-medium tracking-[-0.015em] text-ink leading-tight">
            Why pairing-friendly curves face two attack fronts
          </h2>
          <p className="text-[13.5px] leading-relaxed text-ink-body">
            Ordinary prime-order curves have embedding degree{" "}
            <code className="font-mono text-[12px] text-ink">k ≈ r</code>, making bilinear maps
            infeasible to evaluate. Pairing-friendly families deliberately select a small embedding
            degree <code className="font-mono text-[12px] text-ink">k</code> (
            <code className="font-mono text-[12px] text-ink">k = 2</code> on supersingular curves,{" "}
            <code className="font-mono text-[12px] text-ink">k = 4</code> on MNT4,{" "}
            <code className="font-mono text-[12px] text-ink">k = 12</code> on BN and BLS12) so an
            efficient bilinear pairing{" "}
            <code className="font-mono text-[12px] text-ink">
              e: G<Sub>1</Sub> × G<Sub>2</Sub> → G<Sub>T</Sub> ⊂ <FieldStar exp="k" />
            </code>{" "}
            exists. Effective classical security is therefore{" "}
            <code className="font-mono text-[12px] text-oxblood">
              min(G<Sub>1</Sub> Pollard’s ρ, target-field NFS / exTNFS)
            </code>
            .
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-7 md:gap-8 pt-1 text-xs">
          <div className="space-y-2">
            <div
              aria-hidden="true"
              className="h-[2px] w-7 opacity-80"
              style={{ backgroundColor: CURVE_PRESENTATION["ss-256"].accent }}
            />
            <div className="flex items-center gap-2 font-semibold text-ink">
              <CurveGlyph
                curveId="ss-256"
                color={CURVE_PRESENTATION["ss-256"].accent}
                size={14}
              />
              <Link to="/curve/ss-128" className="hover:text-oxblood transition-colors">
                SS-128 → SS-384
              </Link>
              <span className="font-mono text-[11px] font-normal text-ink-muted">(k = 2)</span>
            </div>
            <p className="text-ink-body leading-[1.6]">
              On <Link to="/curve/ss-256" className="editorial-link text-ink">SS-256</Link>,
              direct Pollard’s rho on{" "}
              <code className="font-mono text-[11px]">
                G<Sub>1</Sub>
              </code>{" "}
              would cost <Pow2 exp={127} /> ops, yet the Tate pairing collapses ECDLP into a
              512-bit{" "}
              <code className="font-mono text-[11px]">
                <FieldStar exp="2" />
              </code>{" "}
              discrete log (<Pow2 exp={49} approx suffix="NFS" /> one-time precomputation, then
              minutes of per-key descent).
            </p>
          </div>

          <div className="space-y-2">
            <div
              aria-hidden="true"
              className="h-[2px] w-7 opacity-80"
              style={{ backgroundColor: CURVE_PRESENTATION.bn254.accent }}
            />
            <div className="flex items-center gap-2 font-semibold text-ink tabular">
              <CurveGlyph
                curveId="bn254"
                color={CURVE_PRESENTATION.bn254.accent}
                size={14}
              />
              <Link to="/curve/bn254" className="hover:text-oxblood transition-colors">
                BN254 (<Pow2 exp={100} />)
              </Link>
              <span className="text-ink-muted font-normal">vs.</span>
              <Link to="/curve/p192" className="hover:text-oxblood transition-colors">
                P-192 (<Pow2 exp={96} />)
              </Link>
            </div>
            <p className="text-ink-body leading-[1.6]">
              Kim–Barbulescu exTNFS in the 3,044-bit target field{" "}
              <code className="font-mono text-[11px]">
                <FieldStar exp="12" />
              </code>{" "}
              drops BN254 roughly 27 bits below its 127-bit{" "}
              <code className="font-mono text-[11px]">
                G<Sub>1</Sub>
              </code>{" "}
              rho front—putting Ethereum’s EIP-196/197 curve close to retired NIST P-192.
            </p>
          </div>

          <div className="space-y-2">
            <div
              aria-hidden="true"
              className="h-[2px] w-7 opacity-80"
              style={{ backgroundColor: CURVE_PRESENTATION["bls12-381"].accent }}
            />
            <div className="flex items-center gap-2 font-semibold text-ink tabular">
              <CurveGlyph
                curveId="bls12-381"
                color={CURVE_PRESENTATION["bls12-381"].accent}
                size={14}
              />
              <Link to="/curve/bls12-381" className="hover:text-oxblood transition-colors">
                BLS12-381 (<Pow2 exp={124} />)
              </Link>
            </div>
            <p className="text-ink-body leading-[1.6]">
              Widening the base prime to 381 bits pushes{" "}
              <code className="font-mono text-[11px]">
                <FieldStar exp="12" />
              </code>{" "}
              to 4,569 bits against SexTNFS while keeping the subgroup order{" "}
              <code className="font-mono text-[11px]">r</code> at 255 bits; secures drand quicknet,
              Ethereum consensus, and Zcash.
            </p>
          </div>
        </div>
      </section>

      {/* Complete 24-Curve Domain Parameter Ledger */}
      <section id="parameters" className="space-y-6 scroll-mt-20">
        <div className="max-w-[70ch] space-y-2">
          <div aria-hidden="true" className="h-[1.5px] w-12 bg-ink/32 mb-3.5" />
          <h2 className="font-editorial text-[24px] sm:text-[27px] font-medium tracking-[-0.015em] text-ink leading-tight">
            {ALL_CURVES.length}-curve domain parameters &amp; RFC 9380 suites
          </h2>
          <p className="text-xs text-ink-muted">
            Every daily challenge key is derived deterministically from the 00:00 UTC drand quicknet
            beacon using the RFC 9380 hash-to-curve suite listed below.
          </p>
        </div>

        <div className="space-y-9">
          <div className="space-y-2">
            <h3 className="font-editorial italic text-[15px] font-medium text-ink-secondary">
              Prime-field curves ({PRIME_CURVES.length})
            </h3>
            <div className="overflow-x-auto">
              <table className="w-full md:table-fixed text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b-[1.5px] border-ink/28 text-[11px] text-ink-muted">
                    <th className="py-2 pl-3 pr-3 font-medium md:w-[178px]">Curve</th>
                    <th className="py-2 px-3 font-medium md:w-[56px]">Bits</th>
                    <th className="py-2 px-3 font-medium md:w-[128px]">Expected ops</th>
                    <th className="py-2 px-3 font-medium md:w-[124px]">Signature</th>
                    <th className="py-2 pl-3 pr-3 font-medium">Parameters / RFC 9380 suite</th>
                  </tr>
                </thead>
                <tbody>{renderParameterRows(PRIME_CURVES)}</tbody>
              </table>
            </div>
          </div>

          <div className="space-y-2">
            <h3 className="font-editorial italic text-[15px] font-medium text-ink-secondary">
              Pairing-friendly curves ({PAIRING_CURVES.length})
            </h3>
            <div className="overflow-x-auto">
              <table className="w-full md:table-fixed text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b-[1.5px] border-ink/28 text-[11px] text-ink-muted">
                    <th className="py-2 pl-3 pr-3 font-medium md:w-[178px]">Curve</th>
                    <th className="py-2 px-3 font-medium md:w-[56px]">Bits</th>
                    <th className="py-2 px-3 font-medium md:w-[128px]">Effective work</th>
                    <th className="py-2 px-3 font-medium md:w-[124px]">Signature</th>
                    <th className="py-2 pl-3 pr-3 font-medium">Parameters / RFC 9380 suite</th>
                  </tr>
                </thead>
                <tbody>{renderParameterRows(PAIRING_CURVES)}</tbody>
              </table>
            </div>
          </div>
        </div>
      </section>
    </main>
  );
}
