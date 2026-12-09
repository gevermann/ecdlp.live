import { Fragment, type CSSProperties, type ReactNode } from "react";
import { Link } from "react-router";
import { ArrowLeft, ExternalLink } from "lucide-react";
import { CurveGlyph } from "@/components/CurveGlyph";
import { isStagingEnvironment } from "@/components/StagingBanner";
import { EcdlpTutorial } from "@/components/EcdlpTutorial";
import { Pow2, Sub, Sup } from "@/components/MathText";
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

function buildAlgorithms(today: string, includeScheduled: boolean): AlgoEntry[] {
  const hasSecp144k1 = isCurveActiveOnDate("secp144k1", today, includeScheduled);
  const hasBn96 = isCurveActiveOnDate("bn-96", today, includeScheduled);
  const hasBls12256 = isCurveActiveOnDate("bls12-256", today, includeScheduled);
  const hasFourQ = isCurveActiveOnDate("fourq", today, includeScheduled);
  const hasSs384 = isCurveActiveOnDate("ss-384", today, includeScheduled);
  const hasMnt6 = isCurveActiveOnDate("mnt6-159", today, includeScheduled);

  return [
    {
      name: "Exhaustive scan",
      time: "O(n)",
      memory: "O(1)",
      model: "Any curve",
      notes: (
        <>
          Checks G, [2]G, [3]G, … one by one until a point matches Q, taking n/2 additions on
          average. Works on any curve, but scales linearly with group size and is only practical on
          tiny toy parameters.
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
          When the group size n factors into smaller primes, breaks the search into independent
          discrete logs for each prime-power factor and stitches the results back together with the
          Chinese Remainder Theorem. That leaves a curve only as strong as its largest prime factor p
          <Sub>max</Sub>, which is why every challenge on ecdlp.live uses a prime-order subgroup.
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
          Precomputes a lookup table of √n consecutive multiples of G (baby steps), then walks
          backward from Q in strides of √n (giant steps) until a jump lands in the table. It cuts
          work from O(n) to O(√n), but runs out of RAM long before compute time becomes the
          bottleneck.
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
          Runs a pseudorandom walk over combinations of G and Q until two paths collide on the same
          point, using the birthday paradox to match BSGS’s O(√n) time in almost no memory. Clusters
          parallelize it by storing only rare “distinguished” points (such as x-coordinates ending in
          k zero bits) to catch collisions, and pairing each point P with its negative −P halves the
          search space for a √2 speedup.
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
          Certain curves of the form y<Sup>2</Sup> = x<Sup>3</Sup> + b (including{" "}
          {hasSecp144k1 ? "secp144k1, " : ""}secp256k1, {hasBn96 ? "BN-96, " : ""}
          {hasBls12256 ? "BLS12-256, " : ""}BN254, and BLS12-381) have a cheap algebraic
          symmetry that maps each point to two related multiples. Combined with point negation,
          every 6 equivalent points collapse into one search state (a √6 ≈ 2.45× speedup).
          {hasFourQ && (
            <>
              {" "}
              FourQ over 𝔽<Sub>p²</Sub> adds two fast endomorphisms (ψ and φ, 4D GLV-GLS) that
              accelerate scalar multiplication; because N ≡ 3 (mod 4) and Aut(E) = {"{"}±1{"}"},
              generic Pollard’s rho still collapses only 2-point negation orbits (~2
              <Sup>122.5</Sup> ops in its 246-bit prime subgroup).
            </>
          )}
        </>
      ),
    },
    {
      name: "Pollard’s Kangaroo (Lambda)",
      time: "O(√w)",
      memory: "O(1) · tunable",
      model: "Key in a known range",
      notes: (
        <>
          A collision walk for cases where the private key d is already known to sit inside a narrow
          range of width w ≪ n, cutting work from O(√n) down to O(√w). It does not apply on
          ecdlp.live because every daily target is drawn uniformly across the entire group.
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
          Uses a bilinear pairing to translate the curve problem into a finite-field discrete log in{" "}
          <FieldStar exp="k" />, where sub-exponential sieving algorithms (like the Number Field
          Sieve) apply. On our supersingular k = 2 curves (SS-128 through{" "}
          {hasSs384 ? "SS-384" : "SS-256"}), this shortcut breaks keys vastly faster than running
          Pollard’s rho on the curve.
        </>
      ),
    },
    {
      name: "exTNFS / Special exTNFS",
      time: "L[1/3, c]",
      memory: "Sub-exponential",
      model: hasMnt6 ? "Composite k (MNT6, BN, BLS12)" : "Composite k (BN, BLS12)",
      notes: (
        <>
          Stronger variants of the Number Field Sieve (Kim &amp; Barbulescu, 2016) that exploit
          pairing-friendly curves whose extension degree k factors into coprime parts (such as{" "}
          {hasMnt6 ? "k = 6 or " : ""}k = 12) and whose primes come from structured polynomials.
          These attacks cut BN254 from its original ~128-bit target down to ~100 bits and prompted
          newer curves like BLS12-381 to widen their base prime to 381 bits.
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
          Uses quantum period-finding to recover d in time polynomial in the key’s bit length,
          eliminating the exponential scaling that classical attacks face. Logical qubit counts grow
          linearly with key size (~2,300 logical qubits for a 256-bit curve in standard estimates, or
          ~1,200 with slower space-saving circuits), before accounting for the much larger physical
          qubit overhead of quantum error correction.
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
  const hasMnt4298 = isCurveActiveOnDate("mnt4-298", today, includeScheduled);
  const hasBls12256 = isCurveActiveOnDate("bls12-256", today, includeScheduled);
  const hasSs384 = isCurveActiveOnDate("ss-384", today, includeScheduled);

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
            <div className="font-mono text-[10.5px] text-ink-secondary">
              Montgomery: v² = u³ + 163634u² + u over 2¹²⁵ − 9 (X = u + A/3)
            </div>
          )}
          <div className="font-mono text-[10.5px] text-ink-muted [overflow-wrap:anywhere]">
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
            −x² + y² = 1 + d·x²y² over GF((2¹²⁷ − 1)²), d = 0x{FOURQ_D[0].toString(16)} + 0x
            {FOURQ_D[1].toString(16)}·i, N = 0x{FOURQ_N.toString(16)}, h ={" "}
            {FOURQ_COFACTOR.toString()}
          </div>
          <div className="font-mono text-[10.5px] text-ink-muted [overflow-wrap:anywhere]">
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
        <div className="font-mono text-[10.5px] text-ink-muted [overflow-wrap:anywhere]">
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
            <li role="separator" aria-label="Production use line" className="py-2.5 px-1">
              <div className="flex items-center gap-3">
                <span className="font-editorial italic text-[13px] font-medium text-prod-line shrink-0">
                  Production use line
                </span>
                <div className="flex-1 border-t-[1.5px] border-dashed border-prod-line/70" />
              </div>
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
                  <span className="text-[10px] font-normal text-ink-muted shrink-0">aux</span>
                )}
              </Link>
              <span className="font-medium text-oxblood tabular whitespace-nowrap shrink-0">
                <Pow2
                  exp={pres.log2Work}
                  approx={pres.rhoApprox}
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
                {c.auxiliary && (
                  <span className="text-[10px] font-normal text-ink-muted">aux</span>
                )}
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
              {renderCurveParamsDetail(c)}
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
              {activeCurves.length}-curve ledger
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
            pairing-reduction, and quantum attacks and the complete {activeCurves.length}-curve domain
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
            On an ordinary prime-order elliptic curve, no classical shortcut comparable to the
            Number Field Sieve for RSA is known. Classical attackers are limited to generic
            square-root collision search, plus modest constant-factor speedups from curve symmetries
            like point negation and (on curves of the form{" "}
            <code className="font-mono text-[12px] text-ink">
              y<Sup>2</Sup> = x<Sup>3</Sup> + b
            </code>
            ) the GLV endomorphism.
          </p>
          <p className="text-xs text-ink-muted">
            When a curve has a small embedding degree{" "}
            <code className="font-mono text-ink">k</code>, bilinear pairings open a second,
            sub-exponential finite-field front in{" "}
            <code className="font-mono text-ink">
              <FieldStar exp="k" />
            </code>
            :{" "}
            <Link to="/pairings" className="editorial-link text-oxblood">
              inspect the pairing-friendly challenge ladder →
            </Link>
          </p>
        </div>

        {/* Mobile (< md): stacked monograph algorithm entries */}
        <ul className="md:hidden divide-y divide-ink/10 border-t-[1.5px] border-t-ink/28 border-b border-b-ink/20 text-xs">
          {algorithms.map((a) => (
            <li key={a.name} className="py-3.5 space-y-1.5">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                <span className="font-semibold text-ink leading-snug">{a.name}</span>
                <span className="font-mono text-[11.5px] font-medium text-oxblood whitespace-nowrap">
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
              {algorithms.map((a) => (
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

        {/* Classical vs. quantum crossover */}
        <p className="max-w-[74ch] pt-1 text-[13px] leading-relaxed text-ink-body">
          <span className="font-editorial italic text-[14px] text-ink">
            Classical vs. quantum crossover:
          </span>{" "}
          Because quantum error correction carries heavy clock-speed overhead, classical GPUs break
          small curves (up through ~80 bits) in milliseconds to minutes where an early
          fault-tolerant quantum computer would still be slower. The practical crossover sits around
          112–160 bits (
          <Link to="/curve/secp112r1" className="editorial-link text-ink">
            secp112r1
          </Link>{" "}
          and{" "}
          <Link to="/curve/p160" className="editorial-link text-ink">
            P-160
          </Link>
          ), just above the Production Use Line.
        </p>

        {/* Practical next steps & references */}
        <div className="space-y-2 border-t border-ink/10 pt-3.5 text-xs text-ink-muted">
          <p className="leading-relaxed">
            <span className="font-editorial italic text-[13px] text-ink">
              Try it or read the code:
            </span>{" "}
            Run Pollard’s rho in your browser on{" "}
            <Link to="/curve/ecdlp-36" className="editorial-link text-oxblood">
              ECDLP-36
            </Link>
            , or inspect this site’s open-source Rust solver (
            {[
              { label: "rho core", path: "crates/ecdlp-core/src/rho.rs" },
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
            <span className="font-editorial italic text-[13px] text-ink">Further reading:</span>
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
            {hasCp3 && (
              <>
                <code className="font-mono text-[12px] text-ink">k = 3</code> on Cocks-Pinch,{" "}
              </>
            )}
            <code className="font-mono text-[12px] text-ink">
              {hasMnt6 ? "k = 4, 6" : "k = 4"}
            </code>{" "}
            on {hasMnt6 ? "MNT4/MNT6" : "MNT4"},{" "}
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
                SS-128 → {hasSs384 ? "SS-384" : "SS-256"}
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
                BN254 (<Pow2 exp={100} approx />)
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
              rho front, putting Ethereum’s EIP-196/197 curve close to retired NIST P-192.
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
              Widening the base prime to 381 bits pushes{" "}
              <code className="font-mono text-[11px]">
                <FieldStar exp="12" />
              </code>{" "}
              to 4,569 bits against Special exTNFS while keeping the subgroup order{" "}
              <code className="font-mono text-[11px]">r</code> at 255 bits; secures drand quicknet,
              Ethereum consensus, and Zcash.
            </p>
          </div>
        </div>

        {(hasMnt4298 || hasBls12256) && (
          <p className="max-w-[74ch] text-[12.5px] leading-relaxed text-ink-body border-t border-ink/10 pt-3.5">
            <span className="font-editorial italic text-[13.5px] text-ink">
              Upper pairing stepping stones:
            </span>{" "}
            {hasMnt4298 && (
              <>
                <Link to="/curve/mnt4-298" className="editorial-link text-ink">
                  MNT4-298
                </Link>{" "}
                (retired libsnark BCTV14,{" "}
                <code className="font-mono text-[11px]">k = 4</code>) drops from a 149-bit{" "}
                <code className="font-mono text-[11px]">
                  G<Sub>1</Sub>
                </code>{" "}
                front to ~75–77 bits under 4D Tower-NFS/STNFS in 1,192-bit{" "}
                <code className="font-mono text-[11px]">
                  <FieldStar exp="4" />
                </code>{" "}
                (Guillevic–Singh,{" "}
                <a
                  href="https://eprint.iacr.org/2020/1159"
                  target="_blank"
                  rel="noreferrer"
                  className="text-ink-secondary hover:text-oxblood hover:underline"
                >
                  ePrint 2020/1159
                </a>
                ).
              </>
            )}
            {hasMnt4298 && hasBls12256 ? " " : ""}
            {hasBls12256 && (
              <>
                <Link to="/curve/bls12-256" className="editorial-link text-ink">
                  BLS12-256
                </Link>{" "}
                (<code className="font-mono text-[11px]">k = 12</code>, 3,070-bit{" "}
                <code className="font-mono text-[11px]">
                  <FieldStar exp="12" />
                </code>
                ) flips the bottleneck back to the curve: ~85-bit GLV-6 Pollard’s rho in its 172-bit{" "}
                <code className="font-mono text-[11px]">
                  G<Sub>1</Sub>
                </code>{" "}
                subgroup versus ~100-bit Special exTNFS (Guillevic,{" "}
                <a
                  href="https://eprint.iacr.org/2019/1371"
                  target="_blank"
                  rel="noreferrer"
                  className="text-ink-secondary hover:text-oxblood hover:underline"
                >
                  ePrint 2019/1371
                </a>
                ).
              </>
            )}
          </p>
        )}
      </section>

      {/* Complete Domain Parameter Ledger */}
      <section id="parameters" className="space-y-6 scroll-mt-20">
        <div className="max-w-[70ch] space-y-2">
          <div aria-hidden="true" className="h-[1.5px] w-12 bg-ink/32 mb-3.5" />
          <h2 className="font-editorial text-[24px] sm:text-[27px] font-medium tracking-[-0.015em] text-ink leading-tight">
            {activeCurves.length}-curve domain parameters &amp; RFC 9380 suites
          </h2>
          <p className="text-xs text-ink-muted">
            Every daily challenge key is derived deterministically from the 00:00 UTC drand quicknet
            beacon using the RFC 9380 hash-to-curve suite listed below.
          </p>
        </div>

        <div className="space-y-9">
          <div className="space-y-2">
            <h3 className="font-editorial italic text-[15px] font-medium text-ink-secondary">
              {hasFourQ
                ? `Prime & extension curves (${activePrimeCurves.length})`
                : `Prime curves (${activePrimeCurves.length})`}
            </h3>
            <ul className="md:hidden space-y-[2px]">
              {renderMobileParameterCards(activePrimeCurves)}
            </ul>
            <div className="hidden md:block overflow-x-auto">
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
                <tbody>{renderParameterRows(activePrimeCurves)}</tbody>
              </table>
            </div>
          </div>

          <div className="space-y-2">
            <h3 className="font-editorial italic text-[15px] font-medium text-ink-secondary">
              Pairing-friendly curves ({activePairingCurves.length})
            </h3>
            <ul className="md:hidden space-y-[2px]">
              {renderMobileParameterCards(activePairingCurves)}
            </ul>
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full md:table-fixed text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b-[1.5px] border-ink/28 text-[11px] text-ink-muted">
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
