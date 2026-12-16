import { Fragment, type CSSProperties, type ReactNode } from "react";
import { Link } from "react-router";
import { ArrowLeft, ExternalLink } from "@/components/icons";
import { CurveGlyph } from "@/components/CurveGlyph";
import { ProductionUseLineRule } from "@/components/ProductionUseLineRule";
import { isStagingEnvironment } from "@/components/StagingBanner";
import { EcdlpTutorial } from "@/components/EcdlpTutorial";
import { UnbrokenFrontierSection } from "@/components/UnbrokenFrontierSection";
import { FieldStar, Pow2, Sub, Sup } from "@/components/MathText";
import { cn } from "@/lib/format";
import {
  getActiveCurves,
  getActivePairingCurves,
  getActivePrimeCurves,
  getWeierstrassBigIntParams,
  isCurveActiveOnDate,
  RFC9380_SPECS,
  todayUtcDate,
  type CurveMetadata,
} from "@worker/curves";
import { FOURQ_COFACTOR, FOURQ_D, FOURQ_N } from "@worker/fourq";
import { CURVE_PRESENTATION } from "@/lib/humanCopy";

const REPO_BLOB = "https://github.com/grittygrease/ecdlp.live/blob/main";

interface AlgoEntry {
  name: string;
  time: ReactNode;
  memory: ReactNode;
  model: ReactNode;
  notes: ReactNode;
}

function buildAlgorithms(today: string, includeScheduled: boolean): AlgoEntry[] {
  const hasSecp144k1 = isCurveActiveOnDate("secp144k1", today, includeScheduled);
  const hasBn96 = isCurveActiveOnDate("bn-96", today, includeScheduled);
  const hasBls12184 = isCurveActiveOnDate("bls12-184", today, includeScheduled);
  const hasBls12256 = isCurveActiveOnDate("bls12-256", today, includeScheduled);
  const hasBls24509 = isCurveActiveOnDate("bls24-509", today, includeScheduled);
  const hasFourQ = isCurveActiveOnDate("fourq", today, includeScheduled);
  const hasSs384 = isCurveActiveOnDate("ss-384", today, includeScheduled);
  const hasSs512 = isCurveActiveOnDate("ss-512", today, includeScheduled);
  const hasMnt6 = isCurveActiveOnDate("mnt6-159", today, includeScheduled);
  const hasMnt6124 = isCurveActiveOnDate("mnt6-124", today, includeScheduled);

  return [
    {
      name: "Exhaustive scan",
      time: "O(n)",
      memory: "O(1)",
      model: "Any curve",
      notes: (
        <>
          Tests G, [2]G, [3]G, … sequentially (n/2 additions on average); practical only on tiny
          toy parameters.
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
      model: "Composite group order",
      notes: (
        <>
          Factors composite order n into prime powers, solves each smaller discrete log, and
          recombines via CRT. Security collapses to the largest prime factor p<Sub>max</Sub>, so
          ecdlp.live uses prime-order subgroups.
        </>
      ),
    },
    {
      name: "Baby-Step Giant-Step (BSGS)",
      time: "O(√n)",
      memory: "O(√n)",
      model: "Any curve",
      notes: (
        <>
          Tabulates √n multiples of G (baby steps), then steps from Q in strides of √n (giant
          steps). Cuts work to O(√n), but exhausts RAM well before compute.
        </>
      ),
    },
    {
      name: "Pollard’s rho",
      time: "O(√n)",
      memory: "O(1) · tunable",
      model: "Any curve",
      notes: (
        <>
          Pseudorandom walk over combinations of G and Q until a birthday collision matches BSGS’s
          O(√n) time in O(1) memory. Clusters store rare distinguished points (e.g., k trailing zero
          bits); ±P negation equivalence yields a √2 speedup.
        </>
      ),
    },
    {
      name: "Pollard’s rho + GLV endomorphism",
      time: "O(√n)",
      memory: "O(1) · tunable",
      model: (
        <>
          Symmetric y<Sup>2</Sup> = x<Sup>3</Sup> + b curves
        </>
      ),
      notes: (
        <>
          Curves y<Sup>2</Sup> = x<Sup>3</Sup> + b ({hasSecp144k1 ? "secp144k1, " : ""}secp256k1,{" "}
          {hasBn96 ? "BN-96, " : ""}
          {hasBls12184 ? "BLS12-184, " : ""}
          {hasBls12256 ? "BLS12-256, " : ""}BN254, BLS12-381{hasBls24509 ? ", BLS24-509" : ""}) admit a fast endomorphism collapsing 6
          symmetry/negation points per state (√6 ≈ 2.45× speedup).
          {hasFourQ && (
            <>
              {" "}
              FourQ over 𝔽
              <Sub>
                p
                <sup className="text-[0.82em] leading-none relative -top-[0.32em] align-baseline ml-[0.5px]">
                  2
                </sup>
              </Sub>{" "}
              adds 4D GLV-GLS (ψ, φ) for fast scalar multiplication, but
              since N ≡ 3 (mod 4) and Aut(E) = {"{"}±1{"}"}, generic rho collapses only ±P orbits
              (~2<Sup>122.5</Sup> ops in its 246-bit subgroup).
            </>
          )}
        </>
      ),
    },
    {
      name: "Pollard’s Kangaroo & Gaudry–Schost",
      time: "O(√w)",
      memory: "O(1) · tunable",
      model: "Key in a known range",
      notes: (
        <>
          Bounded-interval walk when d lies in a known range of width w ≪ n: classic Pollard’s
          Kangaroo runs in ~2√w ops (without equivalence classes), while Gaudry–Schost with ±P
          equivalence classes improves this to ~1.36√w (with later refinements down to ~1.253√w and
          ~1.10√w), and hexagonal D<Sub>6</Sub> GLV-ball walks reach ~0.74√N on symmetric{" "}
          y<Sup>2</Sup> = x<Sup>3</Sup> + b curves (available via{" "}
          <code className="font-mono text-[11px] text-ink">ecdlp-solver kangaroo</code>).
          Inapplicable on ecdlp.live because daily targets are uniform over the full group.
        </>
      ),
    },
    {
      name: "Tate-degeneration counting (Zhang, Dec 2026)",
      time: (
        <>
          L<Sub>q</Sub>[1/2, √12]
        </>
      ),
      memory: (
        <>
          2<Sup>O(√b)</Sup> working bits
        </>
      ),
      model: "Any curve (deterministic)",
      notes: (
        <>
          Preprint under independent review (
          <a
            href="https://github.com/kzoacn/math"
            target="_blank"
            rel="noreferrer"
            className="text-oxblood hover:underline"
          >
            ec-dlog
          </a>
          ): deforms E over k[[S]] to a split nodal cubic, converts interval counting to an
          elliptic-net zero test, and evaluates the quadratic phase sum via single-child Gram
          halving (where b = ⌈log<Sub>2</Sub> n⌉; √6 on restricted endomorphism/subfield families).
          Concrete lower-order overhead leaves 64–521-bit curves far below crossover (
          <Link to="/subexponential" className="editorial-link text-oxblood">
            interactive visual demo →
          </Link>
          ).
        </>
      ),
    },
    {
      name: "MOV / Frey–Rück pairing transfer",
      time: "L[1/3, c]",
      memory: "Sub-exponential",
      model: "Small embedding degree\u00A0k",
      notes: (
        <>
          Translates ECDLP via a bilinear pairing into <FieldStar exp="k" />, where sub-exponential
          NFS applies. Breaks supersingular k = 2 curves (SS-128 through{" "}
          {hasSs512 ? "SS-512" : hasSs384 ? "SS-384" : "SS-256"}) far faster than Pollard’s rho.
        </>
      ),
    },
    {
      name: "exTNFS / Special exTNFS",
      time: "L[1/3, c]",
      memory: "Sub-exponential",
      model: hasBls24509
        ? "Composite k (MNT6, BN, BLS12, BLS24)"
        : hasMnt6
          ? "Composite k (MNT6, BN, BLS12)"
          : "Composite k (BN, BLS12)",
      notes: (
        <>
          Number Field Sieve variants (Kim &amp; Barbulescu, 2016) exploiting composite k (
          {hasMnt6 || hasMnt6124 ? "k = 6, " : ""}k = 12{hasBls24509 ? ", or k = 24" : ""}) and
          polynomial primes. Cut BN254 from ~128 to ~100 bits and drove BLS12-381 and{" "}
          {hasBls24509 ? "BLS24-509 to larger base primes" : "newer SNARK curves to wider base primes"}
          .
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
          Quantum period-finding recovers d in polynomial time. Logical qubits scale linearly
          (~2,300 for 256-bit curves, or ~1,200 with slower space-saving circuits), before QEC
          physical overhead.
        </>
      ),
    },
  ];
}

export function AlgorithmsPage() {
  const today = todayUtcDate();
  const includeScheduled = isStagingEnvironment();
  const activeCurves = getActiveCurves(today, includeScheduled);
  const activePrimeCurves = getActivePrimeCurves(today, includeScheduled);
  const activePairingCurves = getActivePairingCurves(today, includeScheduled);
  const algorithms = buildAlgorithms(today, includeScheduled);
  const hasFourQ = isCurveActiveOnDate("fourq", today, includeScheduled);
  const hasCp3 = isCurveActiveOnDate("cp3-240", today, includeScheduled);
  const hasMnt6 = isCurveActiveOnDate("mnt6-159", today, includeScheduled);
  const hasMnt6124 = isCurveActiveOnDate("mnt6-124", today, includeScheduled);
  const hasMnt4298 = isCurveActiveOnDate("mnt4-298", today, includeScheduled);
  const hasBls12184 = isCurveActiveOnDate("bls12-184", today, includeScheduled);
  const hasBls12256 = isCurveActiveOnDate("bls12-256", today, includeScheduled);
  const hasBls24509 = isCurveActiveOnDate("bls24-509", today, includeScheduled);
  const hasSs384 = isCurveActiveOnDate("ss-384", today, includeScheduled);
  const hasSs512 = isCurveActiveOnDate("ss-512", today, includeScheduled);

  const renderCurveParamsDetail = (c: CurveMetadata) => {
    const custom = getWeierstrassBigIntParams(c.id);
    if (custom) {
      return (
        <div className="space-y-0.5">
          <div className="font-mono text-[11px] text-ink break-words [overflow-wrap:anywhere]">
            p=0x{custom.p.toString(16)}, a=
            {custom.a === custom.p - 3n ? "p−3" : `0x${custom.a.toString(16)}`}, b=0x
            {custom.b.toString(16)}, n=0x{custom.n.toString(16)}
            {custom.h > 1n ? `, h=0x${custom.h.toString(16)}` : ""}
          </div>
          {c.id === "curve125" && (
            <div className="font-mono text-[11px] text-ink-secondary">
              Montgomery: v<Sup>2</Sup> = u<Sup>3</Sup> + 163634u<Sup>2</Sup> + u over 2
              <Sup>125</Sup> − 9 (X = u + A/3)
            </div>
          )}
          <div className="font-mono text-[11px] text-ink-muted [overflow-wrap:anywhere]">
            {RFC9380_SPECS[c.id].suiteId} · L={RFC9380_SPECS[c.id].L}B · Z=
            {RFC9380_SPECS[c.id].zSigned}
          </div>
        </div>
      );
    }
    if (c.id === "fourq") {
      return (
        <div className="space-y-0.5">
          <div className="font-mono text-[11px] text-ink break-words [overflow-wrap:anywhere]">
            −x<Sup>2</Sup> + y<Sup>2</Sup> = 1 + d·x<Sup>2</Sup>y<Sup>2</Sup> over GF((2
            <Sup>127</Sup> − 1)<Sup>2</Sup>), d = 0x{FOURQ_D[0].toString(16)} + 0x
            {FOURQ_D[1].toString(16)}·i, N = 0x{FOURQ_N.toString(16)}, h ={" "}
            {FOURQ_COFACTOR.toString()}
          </div>
          <div className="font-mono text-[11px] text-ink-muted [overflow-wrap:anywhere]">
            {RFC9380_SPECS[c.id].rfcSection}: {RFC9380_SPECS[c.id].suiteId} · L=
            {RFC9380_SPECS[c.id].L}B · Z={RFC9380_SPECS[c.id].zSigned}
          </div>
        </div>
      );
    }
    return (
      <div className="space-y-0.5">
        <div>
          <span className="text-ink">{c.alias}</span>
          <span className="text-ink-muted"> · {c.usageNote}</span>
        </div>
        <div className="font-mono text-[11px] text-ink-muted [overflow-wrap:anywhere]">
          {RFC9380_SPECS[c.id].rfcSection}: {RFC9380_SPECS[c.id].suiteId} (Z=
          {RFC9380_SPECS[c.id].zSigned})
        </div>
      </div>
    );
  };

  const renderMobileParameterCards = (curves: readonly CurveMetadata[]) =>
    curves.map((c, idx) => {
      const pres = CURVE_PRESENTATION[c.id];
      const isFirstProduction =
        c.belowProductionLine && (idx === 0 || !curves[idx - 1].belowProductionLine);
      const washStyle = {
        "--row-wash": pres.rowWash,
        "--row-wash-hover": pres.rowWashHover,
      } as CSSProperties;

      return (
        <Fragment key={c.id}>
          {isFirstProduction && (
            <li className="py-2.5 px-1">
              <ProductionUseLineRule />
            </li>
          )}
          <li style={washStyle} className="ledger-specimen-row px-3 py-2.5 space-y-1.5 text-xs">
            <div className="flex items-baseline justify-between gap-2">
              <Link
                to={`/curve/${c.id}`}
                className="group inline-flex items-center gap-2 text-ink hover:text-oxblood transition-colors min-w-0"
              >
                <CurveGlyph curveId={c.id} color={pres.accent} size={14} />
                <span className="font-semibold truncate">{pres.curveName}</span>
                {c.auxiliary && (
                  <span className="text-[11px] font-normal text-ink-muted shrink-0">aux</span>
                )}
              </Link>
              <span className="font-medium text-oxblood tabular whitespace-nowrap shrink-0">
                <Pow2
                  exp={pres.log2Work}
                  suffix={c.expectedRhoOps.split(" ").slice(1).join(" ") || "ops"}
                />
              </span>
            </div>
            <div className="text-[11px] text-ink-muted tabular">
              {c.bits}-bit · {c.sigScheme}
            </div>
            <div className="text-ink-body">{renderCurveParamsDetail(c)}</div>
          </li>
        </Fragment>
      );
    });

  const renderParameterRows = (curves: readonly CurveMetadata[]) =>
    curves.map((c, idx) => {
      const pres = CURVE_PRESENTATION[c.id];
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
                <ProductionUseLineRule />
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
                {c.auxiliary && (
                  <span className="text-[11px] font-normal text-ink-muted">aux</span>
                )}
              </Link>
            </td>
            <td className="py-3 px-3 text-ink-body tabular whitespace-nowrap align-top">
              {c.bits}
            </td>
            <td className="py-3 px-3 font-medium text-oxblood tabular whitespace-nowrap align-top">
              <Pow2
                exp={pres.log2Work}
                suffix={c.expectedRhoOps.split(" ").slice(1).join(" ") || "ops"}
              />
            </td>
            <td className="py-3 px-3 text-ink-body whitespace-nowrap align-top">
              {c.sigScheme}
            </td>
            <td className="py-3 pl-3 pr-3 text-xs text-ink-body align-top">
              {renderCurveParamsDetail(c)}
            </td>
          </tr>
        </Fragment>
      );
    });

  return (
    <main className="w-full flex-1 pt-7 space-y-12">
      {/* Editorial Header aligned to 920px masthead/footer rail */}
      <section className="mx-auto w-full max-w-[920px] px-5 sm:px-8 grid grid-cols-1 sm:grid-cols-[auto_1fr] items-center gap-y-3 sm:gap-x-6">
        <div className="order-1 text-xs">
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 py-1.5 text-ink-secondary hover:text-oxblood transition-colors"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Back to leaderboard</span>
          </Link>
        </div>

        <div className="order-2 sm:order-3 sm:col-span-2 space-y-1.5 pt-0.5 sm:pt-1">
          <h1 className="font-editorial text-[28px] sm:text-[34px] font-medium tracking-[-0.02em] text-ink leading-[1.08]">
            ECDLP algorithms &amp; mathematical notes
          </h1>
          <p className="max-w-[66ch] text-sm leading-relaxed text-ink-body">
            Interactive 4-plate group-law walkthrough, classical, pairing, and quantum attack
            survey, unbroken frontier audit, and the {activeCurves.length}-curve domain parameter
            ledger.
          </p>
        </div>

        <nav
          aria-label="Page sections"
          className="order-3 sm:order-2 sm:justify-self-end flex flex-nowrap sm:flex-wrap items-center gap-x-4 sm:gap-x-5 gap-y-1 overflow-x-auto max-w-full pt-0.5 sm:pt-0 text-xs text-ink-secondary [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          <a href="#ecdlp-tutorial" className="hover:text-oxblood transition-colors whitespace-nowrap shrink-0">
            Visual plates
          </a>
          <a href="#algorithms" className="hover:text-oxblood transition-colors whitespace-nowrap shrink-0">
            Algorithms
          </a>
          <Link to="/subexponential" className="text-oxblood hover:underline transition-colors whitespace-nowrap shrink-0">
            Subexponential demo →
          </Link>
          <a href="#pairings" className="hover:text-oxblood transition-colors whitespace-nowrap shrink-0">
            Pairing attacks
          </a>
          <a href="#frontier" className="hover:text-oxblood transition-colors whitespace-nowrap shrink-0">
            Frontier audit
          </a>
          <a href="#parameters" className="hover:text-oxblood transition-colors whitespace-nowrap shrink-0">
            {activeCurves.length}-curve ledger
          </a>
          <Link to="/pairings" className="text-oxblood hover:underline transition-colors whitespace-nowrap shrink-0">
            Pairing ladder →
          </Link>
        </nav>
      </section>

      {/* Interactive 4-Plate Mathematical Tutorial aligned to 920px editorial rail */}
      <div className="mx-auto w-full max-w-[920px] px-5 sm:px-8">
        <EcdlpTutorial />
      </div>

      {/* ECDLP Algorithms Survey (editorial prose 920px, comparison table breaks out to 1060px) */}
      <section id="algorithms" className="space-y-6 scroll-mt-20">
        <div className="mx-auto w-full max-w-[920px] px-5 sm:px-8">
          <div className="max-w-[66ch] space-y-2.5">
            <h2 className="font-editorial text-[22px] font-medium tracking-[-0.015em] text-ink leading-tight">
              Classical, pairing &amp; quantum algorithms
            </h2>
            <p className="text-sm leading-relaxed text-ink-body">
              For deployed 64–521-bit prime-order curves, practical classical attacks still rely on
              square-root collision search plus constant-factor symmetries (negation and, on{" "}
              <code className="font-mono text-xs text-ink">
                y<Sup>2</Sup> = x<Sup>3</Sup> + b
              </code>
              , the GLV endomorphism). Zhang’s December 2026 preprint proposes a deterministic{" "}
              <code className="font-mono text-xs text-oxblood">
                L<Sub>q</Sub>[1/2, √12]
              </code>{" "}
              subexponential bound asymptotically across all curves (under review), while small
              embedding degree <code className="font-mono text-xs text-ink">k</code> opens a
              concrete{" "}
              <code className="font-mono text-xs text-ink">L[1/3]</code> finite-field front in{" "}
              <code className="font-mono text-xs text-ink">
                <FieldStar exp="k" />
              </code>{" "}
              (
              <Link to="/pairings" className="editorial-link text-oxblood">
                pairing ladder →
              </Link>
              ).
            </p>
          </div>
        </div>

        {/* Wide Breakout Algorithm Comparison Table (1060px) */}
        <div className="mx-auto w-full max-w-[1060px] px-5 sm:px-8">
          {/* Mobile (< md): stacked monograph algorithm entries */}
          <ul className="md:hidden divide-y divide-ink/12 border-t border-t-ink/24 border-b border-b-ink/12 text-xs">
            {algorithms.map((a) => (
              <li key={a.name} className="py-3.5 space-y-1.5">
                <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                  <span className="font-semibold text-ink leading-snug">{a.name}</span>
                  <span className="font-mono text-xs font-medium text-oxblood whitespace-nowrap">
                    {a.time}
                  </span>
                </div>
                <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-[11px] text-ink-muted">
                  <span className="font-mono text-ink-body">{a.memory}</span>
                  <span>·</span>
                  <span>{a.model}</span>
                </div>
                <p className="text-ink-body leading-[1.6]">{a.notes}</p>
              </li>
            ))}
          </ul>

          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs border-t border-t-ink/24 border-b border-b-ink/12">
              <thead>
                <tr className="border-b border-ink/12 text-[11px] text-ink-muted">
                  <th className="py-2.5 pr-4 font-medium w-[170px]">Algorithm</th>
                  <th className="py-2.5 px-3 font-medium w-[150px]">Time</th>
                  <th className="py-2.5 px-3 font-medium w-[135px]">Memory</th>
                  <th className="py-2.5 px-3 font-medium w-[160px]">Setting</th>
                  <th className="py-2.5 pl-3 font-medium">Notes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ink/12">
                {algorithms.map((a) => (
                  <tr key={a.name} className="align-top hover:bg-linen/30 transition-colors">
                    <td className="py-3.5 pr-4 font-semibold text-ink leading-snug">
                      {a.name}
                    </td>
                    <td className="py-3.5 px-3 font-mono text-xs font-medium text-oxblood whitespace-nowrap">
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
        </div>

        {/* Crossover note & references aligned to 920px rail */}
        <div className="mx-auto w-full max-w-[920px] px-5 sm:px-8 space-y-4">
          <p className="max-w-[66ch] text-sm leading-relaxed text-ink-body">
            <span className="font-editorial italic text-sm text-ink">
              Classical vs. quantum crossover:
            </span>{" "}
            Because QEC carries heavy clock overhead, classical GPUs outpace early fault-tolerant
            quantum computers through ~80 bits; practical crossover sits around 112–160 bits (
            <Link to="/curve/secp112r1" className="editorial-link text-ink">
              secp112r1
            </Link>
            ,{" "}
            <Link to="/curve/p160" className="editorial-link text-ink">
              P-160
            </Link>
            ), just above the Production Use Line.
          </p>

          <div className="space-y-2 border-t border-ink/12 pt-3.5 text-xs text-ink-muted">
            <p className="leading-relaxed">
              <span className="font-editorial italic text-xs text-ink">
                Try it or read the code:
              </span>{" "}
              Run Pollard’s rho in your browser on{" "}
              <Link to="/curve/ecdlp-36" className="editorial-link text-oxblood">
                ECDLP-36
              </Link>
              , or inspect the open-source Rust solver (
              {[
                { label: "rho core", path: "crates/ecdlp-core/src/rho.rs" },
                { label: "D6 kangaroo bridge", path: "crates/d6-kangaroo-bridge/src/lib.rs" },
                { label: "native CLI", path: "crates/ecdlp-solver/src/main.rs" },
                { label: "browser WASM", path: "crates/ecdlp-wasm/src/lib.rs" },
              ].map((f, idx) => (
                <Fragment key={f.path}>
                  {idx > 0 && ", "}
                  <a
                    href={`${REPO_BLOB}/${f.path}`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-0.5 text-ink-secondary hover:text-oxblood hover:underline"
                  >
                    <span>{f.label}</span>
                    <ExternalLink className="h-2.5 w-2.5 shrink-0" />
                  </a>
                </Fragment>
              ))}
              ).
            </p>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
              <span className="font-editorial italic text-xs text-ink">Further reading:</span>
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
                <span>Bos et al., 112-bit PS3 record (2009)</span>
                <ExternalLink className="h-2.5 w-2.5 shrink-0" />
              </a>
              <a
                href="https://arxiv.org/abs/2508.14011"
                target="_blank"
                rel="noreferrer"
                className="text-ink-secondary hover:text-oxblood hover:underline"
              >
                <span>Dallaire-Demers, Doyle &amp; Foo, Quantum ECDLP ladder (arXiv:2508.14011)</span>
                <ExternalLink className="inline-block align-baseline ml-1 h-2.5 w-2.5 shrink-0" />
              </a>
              <a
                href="https://github.com/kzoacn/math"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-ink-secondary hover:text-oxblood hover:underline"
              >
                <span>Zhang, Deterministic subexponential ECDLP preprint (Dec 2026)</span>
                <ExternalLink className="h-2.5 w-2.5 shrink-0" />
              </a>
            </div>
          </div>
        </div>
      </section>

      {/* Compact Dec 2026 Subexponential Teaser linking to dedicated /subexponential visual plates */}
      <section
        id="subexponential"
        className="mx-auto w-full max-w-[920px] px-5 sm:px-8 scroll-mt-20"
      >
        <div className="border-t border-t-ink/24 border-b border-b-ink/12 py-5 space-y-2.5">
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <h2 className="font-editorial text-[22px] font-medium tracking-[-0.015em] text-ink leading-tight">
              Dec 2026 subexponential preprint (L<Sub>q</Sub>[1/2])
            </h2>
            <Link
              to="/subexponential"
              className="editorial-link text-xs text-oxblood whitespace-nowrap"
            >
              Open the 4-plate visual walkthrough →
            </Link>
          </div>
          <p className="max-w-[68ch] text-sm leading-relaxed text-ink-body">
            Kaiyi Zhang’s December 2026 preprint (currently under independent mathematical review)
            replaces Pollard’s random walk with binary search over elliptic-net zero tests, claiming
            leading asymptotic time{" "}
            <code className="font-mono text-xs text-oxblood">
              L<Sub>q</Sub>[1/2, √12]
            </code>{" "}
            on arbitrary curves (and <code className="font-mono text-xs text-ink">√6</code> on
            restricted families). Omitted lower-order overhead keeps Pollard’s rho faster on every
            deployed 64–521-bit curve.
          </p>
        </div>
      </section>

      {/* Two-Front Pairing Security Summary aligned to 920px rail */}
      <section id="pairings" className="mx-auto w-full max-w-[920px] px-5 sm:px-8 space-y-6 scroll-mt-20">
        <div className="max-w-[66ch] space-y-2.5">
          <h2 className="font-editorial text-[22px] font-medium tracking-[-0.015em] text-ink leading-tight">
            Why pairing-friendly curves face two attack fronts
          </h2>
          <p className="text-sm leading-relaxed text-ink-body">
            Ordinary curves have embedding degree{" "}
            <code className="font-mono text-xs text-ink">k ≈ r</code>, keeping pairings infeasible.
            Pairing-friendly curves choose small{" "}
            <code className="font-mono text-xs text-ink">k</code> (
            <code className="font-mono text-xs text-ink">k = 2</code> supersingular,{" "}
            {hasCp3 && (
              <>
                <code className="font-mono text-xs text-ink">k = 3</code> Cocks-Pinch,{" "}
              </>
            )}
            <code className="font-mono text-xs text-ink">
              {hasMnt6 ? "k = 4, 6" : "k = 4"}
            </code>{" "}
            {hasMnt6 ? "MNT4/MNT6" : "MNT4"},{" "}
            <code className="font-mono text-xs text-ink">
              {hasBls24509 ? "k = 12, 24" : "k = 12"}
            </code>{" "}
            {hasBls24509 ? "BN/BLS12/BLS24" : "BN/BLS12"}) to enable{" "}
            <code className="font-mono text-xs text-ink">
              e: G<Sub>1</Sub> × G<Sub>2</Sub> → G<Sub>T</Sub> ⊂ <FieldStar exp="k" />
            </code>
            . Classical security is{" "}
            <code className="font-mono text-xs text-oxblood">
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
                SS-128 → {hasSs512 ? "SS-512" : hasSs384 ? "SS-384" : "SS-256"}
              </Link>
              <span className="font-mono text-[11px] font-normal text-ink-muted">(k = 2)</span>
            </div>
            <p className="text-ink-body leading-[1.6]">
              On <Link to="/curve/ss-256" className="editorial-link text-ink">SS-256</Link>,{" "}
              <code className="font-mono text-[11px]">
                G<Sub>1</Sub>
              </code>{" "}
              rho costs <Pow2 exp={127} /> ops, but the Tate pairing collapses ECDLP into 512-bit{" "}
              <code className="font-mono text-[11px]">
                <FieldStar exp="2" />
              </code>{" "}
              (<Pow2 exp={49} approx suffix="NFS" /> precomputation, then minutes per key).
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
                BN254 (<Pow2 exp={100} approx />)
              </Link>
              <span className="text-ink-muted font-normal">vs.</span>
              <Link to="/curve/p192" className="hover:text-oxblood transition-colors">
                P-192 (<Pow2 exp={96} />)
              </Link>
            </div>
            <p className="text-ink-body leading-[1.6]">
              Kim–Barbulescu exTNFS in 3,044-bit{" "}
              <code className="font-mono text-[11px]">
                <FieldStar exp="12" />
              </code>{" "}
              drops BN254 ~27 bits below its 127-bit{" "}
              <code className="font-mono text-[11px]">
                G<Sub>1</Sub>
              </code>{" "}
              front, placing Ethereum’s EIP-196/197 curve near retired P-192.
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
                BLS12-381 (<Pow2 exp={124} approx />)
              </Link>
            </div>
            <p className="text-ink-body leading-[1.6]">
              A 381-bit prime widens{" "}
              <code className="font-mono text-[11px]">
                <FieldStar exp="12" />
              </code>{" "}
              to 4,569 bits against Special exTNFS while keeping{" "}
              <code className="font-mono text-[11px]">r</code> at 255 bits; secures drand quicknet,
              Ethereum consensus, and Zcash.
            </p>
          </div>
        </div>

        {(hasMnt6124 || hasMnt4298 || hasBls12184 || hasBls12256 || hasBls24509) && (
          <div className="space-y-3 border-t border-ink/12 pt-4">
            <h3 className="font-editorial italic text-sm font-medium text-ink">
              Extended pairing stepping stones &amp; high-margin canaries
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-x-8 gap-y-6 text-xs">
              {hasMnt6124 && (
                <div className="space-y-1">
                  <div className="inline-flex items-center gap-1.5 font-semibold text-ink">
                    <CurveGlyph
                      curveId="mnt6-124"
                      color={CURVE_PRESENTATION["mnt6-124"].accent}
                      size={14}
                    />
                    <Link to="/curve/mnt6-124" className="hover:text-oxblood transition-colors">
                      MNT6-124 (<Pow2 exp={54} />)
                    </Link>
                  </div>
                  <p className="text-ink-body leading-[1.6]">
                    Prime-order <code className="font-mono text-[11px]">k = 6</code> curve (744-bit{" "}
                    <code className="font-mono text-[11px]">
                      <FieldStar exp="6" />
                    </code>
                    ) matching the{" "}
                    <code className="font-mono text-[11px]">
                      K<Sub>3,7</Sub> + Φ<Sub>8</Sub>
                    </code>{" "}
                    Special exTNFS tower (54-bit cold target field, 36-bit online descent vs. 62-bit{" "}
                    <code className="font-mono text-[11px]">
                      G<Sub>1</Sub>
                    </code>{" "}
                    rho).
                  </p>
                </div>
              )}

              {hasBls12184 && (
                <div className="space-y-1">
                  <div className="inline-flex items-center gap-1.5 font-semibold text-ink">
                    <CurveGlyph
                      curveId="bls12-184"
                      color={CURVE_PRESENTATION["bls12-184"].accent}
                      size={14}
                    />
                    <Link to="/curve/bls12-184" className="hover:text-oxblood transition-colors">
                      BLS12-184 (<Pow2 exp={61} />)
                    </Link>
                  </div>
                  <p className="text-ink-body leading-[1.6]">
                    Mini-BLS12 <code className="font-mono text-[11px]">k = 12</code> bridge (2,208-bit{" "}
                    <code className="font-mono text-[11px]">
                      <FieldStar exp="12" />
                    </code>
                    ) limited by 61-bit cold GLV rho (41-bit precomputed) in its 124-bit{" "}
                    <code className="font-mono text-[11px]">
                      G<Sub>1</Sub>
                    </code>{" "}
                    subgroup.
                  </p>
                </div>
              )}

              {hasMnt4298 && (
                <div className="space-y-1">
                  <div className="inline-flex items-center gap-1.5 font-semibold text-ink">
                    <CurveGlyph
                      curveId="mnt4-298"
                      color={CURVE_PRESENTATION["mnt4-298"].accent}
                      size={14}
                    />
                    <Link to="/curve/mnt4-298" className="hover:text-oxblood transition-colors">
                      MNT4-298 (<Pow2 exp={75} />)
                    </Link>
                  </div>
                  <p className="text-ink-body leading-[1.6]">
                    Retired libsnark BCTV14 (<code className="font-mono text-[11px]">k = 4</code>):
                    4D Tower-NFS in 1,192-bit{" "}
                    <code className="font-mono text-[11px]">
                      <FieldStar exp="4" />
                    </code>{" "}
                    cuts 149-bit{" "}
                    <code className="font-mono text-[11px]">
                      G<Sub>1</Sub>
                    </code>{" "}
                    to 75 bits cold / 51 bits online (
                    <a
                      href="https://eprint.iacr.org/2020/1159"
                      target="_blank"
                      rel="noreferrer"
                      className="editorial-link inline-flex items-center gap-0.5 text-ink-secondary hover:text-oxblood"
                    >
                      <span>ePrint 2020/1159</span>
                      <ExternalLink className="h-2.5 w-2.5 shrink-0" />
                    </a>
                    ).
                  </p>
                </div>
              )}

              {hasBls12256 && (
                <div className="space-y-1">
                  <div className="inline-flex items-center gap-1.5 font-semibold text-ink">
                    <CurveGlyph
                      curveId="bls12-256"
                      color={CURVE_PRESENTATION["bls12-256"].accent}
                      size={14}
                    />
                    <Link to="/curve/bls12-256" className="hover:text-oxblood transition-colors">
                      BLS12-256 (<Pow2 exp={85} />)
                    </Link>
                  </div>
                  <p className="text-ink-body leading-[1.6]">
                    Compact <code className="font-mono text-[11px]">k = 12</code> curve (3,070-bit{" "}
                    <code className="font-mono text-[11px]">
                      <FieldStar exp="12" />
                    </code>
                    ) limited cold by 85-bit GLV-6 rho in its 172-bit{" "}
                    <code className="font-mono text-[11px]">
                      G<Sub>1</Sub>
                    </code>{" "}
                    subgroup, 73-bit online descent after STNFS precomp (
                    <a
                      href="https://eprint.iacr.org/2019/1371"
                      target="_blank"
                      rel="noreferrer"
                      className="editorial-link inline-flex items-center gap-0.5 text-ink-secondary hover:text-oxblood"
                    >
                      <span>ePrint 2019/1371</span>
                      <ExternalLink className="h-2.5 w-2.5 shrink-0" />
                    </a>
                    ).
                  </p>
                </div>
              )}

              {hasBls24509 && (
                <div className="space-y-1">
                  <div className="inline-flex items-center gap-1.5 font-semibold text-ink">
                    <CurveGlyph
                      curveId="bls24-509"
                      color={CURVE_PRESENTATION["bls24-509"].accent}
                      size={14}
                    />
                    <Link to="/curve/bls24-509" className="hover:text-oxblood transition-colors">
                      BLS24-509 (<Pow2 exp={185} />)
                    </Link>
                  </div>
                  <p className="text-ink-body leading-[1.6]">
                    High-margin <code className="font-mono text-[11px]">k = 24</code> canary
                    (12,205-bit{" "}
                    <code className="font-mono text-[11px]">
                      <FieldStar exp="24" />
                    </code>
                    ) reaching 185-bit cold / 137-bit online Special exTNFS (
                    <a
                      href="https://eprint.iacr.org/2022/586"
                      target="_blank"
                      rel="noreferrer"
                      className="editorial-link inline-flex items-center gap-0.5 text-ink-secondary hover:text-oxblood"
                    >
                      <span>ePrint 2022/586</span>
                      <ExternalLink className="h-2.5 w-2.5 shrink-0" />
                    </a>
                    ).
                  </p>
                </div>
              )}
            </div>
          </div>
        )}
      </section>

      {/* Permanent Unbroken Frontier & Open-Problem Matrix (920px rail + 1060px booktabs breakout) */}
      <UnbrokenFrontierSection today={today} includeScheduled={includeScheduled} />

      {/* Complete Domain Parameter Ledger (editorial header 920px, wide tables break out to 1060px) */}
      <section id="parameters" className="space-y-6 scroll-mt-20">
        <div className="mx-auto w-full max-w-[920px] px-5 sm:px-8">
          <div className="max-w-[66ch] space-y-2">
            <h2 className="font-editorial text-[22px] font-medium tracking-[-0.015em] text-ink leading-tight">
              {activeCurves.length}-curve domain parameters &amp; RFC 9380 suites
            </h2>
            <p className="text-xs text-ink-muted">
              Daily target keys derive deterministically from the 00:00 UTC drand quicknet beacon
              using the suites below.
            </p>
          </div>
        </div>

        <div className="mx-auto w-full max-w-[1060px] px-5 sm:px-8 space-y-10">
          <div className="space-y-2">
            <h3 className="font-editorial italic text-sm font-medium text-ink-secondary">
              {hasFourQ
                ? `Prime & extension curves (${activePrimeCurves.length})`
                : `Prime curves (${activePrimeCurves.length})`}
            </h3>
            <ul className="md:hidden space-y-[2px]">
              {renderMobileParameterCards(activePrimeCurves)}
            </ul>
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full md:table-fixed text-left border-collapse text-xs border-t border-ink/24">
                <thead>
                  <tr className="border-b border-ink/12 text-[11px] text-ink-muted">
                    <th className="py-2 pl-3 pr-3 font-medium md:w-[178px]">Curve</th>
                    <th className="py-2 px-3 font-medium md:w-[56px]">Bits</th>
                    <th className="py-2 px-3 font-medium md:w-[128px]">Expected ops</th>
                    <th className="py-2 px-3 font-medium md:w-[124px]">Signature</th>
                    <th className="py-2 pl-3 pr-3 font-medium">Parameters / RFC 9380 suite</th>
                  </tr>
                </thead>
                <tbody>{renderParameterRows(activePrimeCurves)}</tbody>
              </table>
            </div>
          </div>

          <div className="space-y-2">
            <h3 className="font-editorial italic text-sm font-medium text-ink-secondary">
              Pairing-friendly curves ({activePairingCurves.length})
            </h3>
            <ul className="md:hidden space-y-[2px]">
              {renderMobileParameterCards(activePairingCurves)}
            </ul>
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full md:table-fixed text-left border-collapse text-xs border-t border-ink/24">
                <thead>
                  <tr className="border-b border-ink/12 text-[11px] text-ink-muted">
                    <th className="py-2 pl-3 pr-3 font-medium md:w-[178px]">Curve</th>
                    <th className="py-2 px-3 font-medium md:w-[56px]">Bits</th>
                    <th className="py-2 px-3 font-medium md:w-[128px]">Expected work</th>
                    <th className="py-2 px-3 font-medium md:w-[124px]">Signature</th>
                    <th className="py-2 pl-3 pr-3 font-medium">Parameters / RFC 9380 suite</th>
                  </tr>
                </thead>
                <tbody>{renderParameterRows(activePairingCurves)}</tbody>
              </table>
            </div>
          </div>
        </div>
      </section>
    </main>
  );
}
