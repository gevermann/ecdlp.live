import { Link } from "react-router";
import { ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/format";
import { DRAND_QUICKNET, PAIRING_CURVES as LIVE_PAIRING_CURVES, PRIME_CURVES } from "@worker/curves";
import type { VerifiedBeacon } from "@worker/crypto";

interface PairingCurveSpec {
  name: string;
  curveId?: "bn254" | "bls12-381";
  alias?: string;
  pBits: string;
  rBits: string;
  k: string;
  targetBits: string;
  rhoSecurity: string;
  nfsSecurity: string;
  limitingFront: "G1/G2" | "GT" | "Balanced";
  effectiveSecurity: string;
  deployments: string;
  isEcdlpAnchor?: boolean;
}

const REFERENCE_CURVES: readonly PairingCurveSpec[] = [
  {
    name: "BN254",
    curveId: "bn254",
    alias: "alt_bn128",
    pBits: "254",
    rBits: "254",
    k: "12",
    targetBits: "3,044",
    rhoSecurity: "~127b",
    nfsSecurity: "~100b",
    limitingFront: "GT",
    effectiveSecurity: "~100 bits",
    deployments:
      "Ethereum EIP-196/197 precompiles (Groth16, legacy zk-SNARKs); retired from Zcash Sprout",
  },
  {
    name: "BLS12-381",
    curveId: "bls12-381",
    pBits: "381",
    rBits: "255",
    k: "12",
    targetBits: "4,569",
    rhoSecurity: "~127b",
    nfsSecurity: "~120 to 126b",
    limitingFront: "Balanced",
    effectiveSecurity: "~120 to 126 bits",
    deployments:
      "drand quicknet (ecdlp.live beacon), Ethereum Beacon Chain + EIP-4844/2537, Zcash Sapling, Filecoin",
    isEcdlpAnchor: true,
  },
  {
    name: "BLS12-377",
    pBits: "377",
    rBits: "253",
    k: "12",
    targetBits: "4,521",
    rhoSecurity: "~126b",
    nfsSecurity: "~120 to 125b",
    limitingFront: "Balanced",
    effectiveSecurity: "~120 to 125 bits",
    deployments:
      "Aleo, Zexe, Celo Plumo (inner curve of 2-chain with BW6-761; high 2-adicity for FFTs)",
  },
  {
    name: "BW6-761",
    pBits: "761",
    rBits: "377",
    k: "6",
    targetBits: "~4,562",
    rhoSecurity: "~188b",
    nfsSecurity: "~126b",
    limitingFront: "GT",
    effectiveSecurity: "~126 bits",
    deployments:
      "Outer curve for 1-layer recursive SNARK verification over BLS12-377 (r_BW6 = p_BLS12-377)",
  },
  {
    name: "MNT4 / MNT6-753",
    pBits: "753",
    rBits: "753",
    k: "4 / 6",
    targetBits: "3,012 / 4,518",
    rhoSecurity: "~376b",
    nfsSecurity: "~112b (MNT4)",
    limitingFront: "GT",
    effectiveSecurity: "~112 bits",
    deployments:
      "Historic Coda (early Mina) pairing-friendly 2-cycle; retired due to 753-bit arithmetic cost",
  },
  {
    name: "BLS24-315 / 317",
    pBits: "315 / 317",
    rBits: "253 / 255",
    k: "24",
    targetBits: "~7,550+",
    rhoSecurity: "~127b",
    nfsSecurity: ">150b",
    limitingFront: "G1/G2",
    effectiveSecurity: "~127 bits",
    deployments:
      "Next-generation KZG & recursive proof research (gnark); pushes k=24 so curve rho dominates again",
  },
];

const REFERENCES: readonly { label: string; detail: string }[] = [
  {
    label: "MOV / Frey-Ruck (1993, 1994)",
    detail:
      "Menezes, Okamoto, Vanstone (IEEE Trans. IT 1993) and Frey, Ruck (Math. Comp. 1994): pairing reduction from E(Fp)[r] to F_(p^k)*.",
  },
  {
    label: "Balasubramanian & Koblitz (1998)",
    detail:
      "J. Cryptology 11: proves random prime-order elliptic curves have astronomical embedding degree k ~ r.",
  },
  {
    label: "Kim & Barbulescu (CRYPTO 2016)",
    detail:
      "Extended Tower Number Field Sieve (exTNFS): lowered medium-prime composite-k extension field DLP complexity, cutting BN254 from ~128 bits to ~100 bits.",
  },
  {
    label: "Barbulescu & Duquesne (J. Cryptology 2019)",
    detail:
      "Updating Key Size Estimations for Pairings (ePrint 2017/334): concrete post-exTNFS security estimates across BN, BLS12, and KSS families.",
  },
  {
    label: "Guillevic (PKC 2020) & El Housni-Guillevic (CANS 2020)",
    detail:
      "Short-list of STNFS-resistant pairing-friendly curves (ePrint 2019/1371) and BW6-761 construction (ePrint 2020/351).",
  },
  {
    label: "De Micheli, Gaudry & Pierrot (ASIACRYPT 2021)",
    detail:
      "Lattice Enumeration for Tower NFS: first full TNFS discrete log record in a 521-bit medium-characteristic F_(p^6) field.",
  },
  {
    label: "Aranha, El Housni & Guillevic (2022)",
    detail:
      "A survey of elliptic curves for proof systems (ePrint 2022/586) and IETF draft-irtf-cfrg-pairing-friendly-curves.",
  },
  {
    label: "Roetteler et al. (ASIACRYPT 2017) & Haner et al. (PQCrypto 2020)",
    detail:
      "Fault-tolerant quantum resource estimates for Shor's algorithm on prime-field elliptic curves.",
  },
];

function TwoFrontSecurityDiagram() {
  return (
    <div className="rounded-[3px] border border-[#1B1414]/14 bg-[#FAF7F1] p-4 sm:p-5">
      {/* Desktop archival SVG diagram */}
      <div className="hidden sm:block">
        <svg
          viewBox="0 0 888 276"
          className="w-full h-auto block"
          role="img"
          aria-label="Two-front classical security diagram for pairing-friendly curves: curve groups G1 and G2 attacked by Pollard's rho versus target field F_(p^k)* attacked by exTNFS, converging on min(rho, exTNFS)."
        >
          <defs>
            <marker
              id="arrow-moss"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 1 L 8 5 L 0 9 z" fill="#27543E" />
            </marker>
            <marker
              id="arrow-oxblood"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 1 L 8 5 L 0 9 z" fill="#6D2222" />
            </marker>
            <marker
              id="arrow-crimson"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 1 L 8 5 L 0 9 z" fill="#7F1226" />
            </marker>
          </defs>

          {/* Left source box */}
          <rect
            x="16"
            y="88"
            width="196"
            height="100"
            rx="3"
            fill="#F4EFE6"
            stroke="rgba(27,20,20,0.24)"
            strokeWidth="1.25"
          />
          <text x="30" y="114" fontSize="12.5" fontWeight="600" fill="#1B1414">
            Pairing-friendly E(Fp)
          </text>
          <text
            x="30"
            y="135"
            fontSize="11"
            fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
            fill="#4C3F3B"
          >
            prime subgroup order r
          </text>
          <text
            x="30"
            y="153"
            fontSize="11"
            fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
            fill="#4C3F3B"
          >
            small embedding deg k
          </text>
          <text
            x="30"
            y="171"
            fontSize="10.5"
            fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
            fill="#6D5D57"
          >
            r divides (p^k - 1)
          </text>

          {/* Branching arrows */}
          <path
            d="M 212 122 C 236 122, 236 70, 260 70"
            fill="none"
            stroke="#27543E"
            strokeWidth="1.5"
            markerEnd="url(#arrow-moss)"
          />
          <path
            d="M 212 154 C 236 154, 236 206, 260 206"
            fill="none"
            stroke="#6D2222"
            strokeWidth="1.5"
            markerEnd="url(#arrow-oxblood)"
          />
          <text
            x="215"
            y="224"
            fontSize="10"
            fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
            fill="#6D2222"
          >
            e(P, Q)
          </text>

          {/* Upper branch: Front 1 (G1 / G2) */}
          <rect
            x="264"
            y="22"
            width="308"
            height="98"
            rx="3"
            fill="rgba(39, 84, 62, 0.08)"
            stroke="rgba(39, 84, 62, 0.34)"
            strokeWidth="1.25"
          />
          <text x="278" y="46" fontSize="12.5" fontWeight="600" fill="#27543E">
            Front 1: Curve groups G1, G2
          </text>
          <text x="278" y="66" fontSize="11.5" fill="#1B1414">
            Generic Pollard&apos;s rho (+ GLV on j = 0)
          </text>
          <text
            x="278"
            y="86"
            fontSize="11.5"
            fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
            fill="#27543E"
          >
            Work: O(sqrt(r)) ~ 2^(log2(r)/2)
          </text>
          <text
            x="278"
            y="105"
            fontSize="10"
            fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
            fill="#574A45"
          >
            BN254: ~127b · BLS12-381: ~127b
          </text>

          {/* Lower branch: Front 2 (GT subset F_{p^k}*) */}
          <rect
            x="264"
            y="156"
            width="308"
            height="98"
            rx="3"
            fill="rgba(109, 34, 34, 0.08)"
            stroke="rgba(109, 34, 34, 0.36)"
            strokeWidth="1.25"
          />
          <text x="278" y="180" fontSize="12.5" fontWeight="600" fill="#6D2222">
            Front 2: Target field GT in F_(p^k)*
          </text>
          <text x="278" y="200" fontSize="11.5" fill="#1B1414">
            Sub-exponential exTNFS / SexTNFS
          </text>
          <text
            x="278"
            y="220"
            fontSize="11.5"
            fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
            fill="#6D2222"
          >
            Work: L_(p^k)[1/3, c]
          </text>
          <text
            x="278"
            y="239"
            fontSize="10"
            fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
            fill="#574A45"
          >
            BN254: ~100b (limit) · BLS12-381: ~120-126b
          </text>

          {/* Converging dashed crimson rules */}
          <path
            d="M 572 70 C 602 70, 602 122, 632 122"
            fill="none"
            stroke="#7F1226"
            strokeWidth="1.5"
            strokeDasharray="6 4"
            markerEnd="url(#arrow-crimson)"
          />
          <path
            d="M 572 206 C 602 206, 602 154, 632 154"
            fill="none"
            stroke="#7F1226"
            strokeWidth="1.5"
            strokeDasharray="6 4"
            markerEnd="url(#arrow-crimson)"
          />

          {/* Right convergence gate */}
          <rect
            x="636"
            y="78"
            width="236"
            height="120"
            rx="3"
            fill="#F4EFE6"
            stroke="#7F1226"
            strokeWidth="1.5"
            strokeDasharray="6 4"
          />
          <text x="650" y="106" fontSize="12.5" fontWeight="600" fill="#1B1414">
            Effective classical security
          </text>
          <text
            x="650"
            y="132"
            fontSize="11.5"
            fontWeight="600"
            fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
            fill="#6D2222"
          >
            min(rho in G1/G2,
          </text>
          <text
            x="650"
            y="150"
            fontSize="11.5"
            fontWeight="600"
            fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
            fill="#6D2222"
          >
            exTNFS in F_(p^k)*)
          </text>
          <text x="650" y="178" fontSize="10.5" fill="#524541">
            An attacker only breaks the weaker side.
          </text>
        </svg>
      </div>

      {/* Mobile stacked flow */}
      <div className="sm:hidden space-y-3 text-xs">
        <div className="rounded-[3px] border border-[#1B1414]/20 bg-[#F4EFE6] p-3">
          <div className="font-semibold text-[#1B1414]">Pairing-friendly curve E(Fp)</div>
          <div className="font-mono text-[11px] text-[#574A45] mt-1">
            prime subgroup order r · small embedding degree k (r | p^k - 1)
          </div>
        </div>
        <div className="grid grid-cols-1 gap-2.5">
          <div className="rounded-[3px] border border-[#27543E]/35 bg-[#27543E]/[0.08] p-3 space-y-1">
            <div className="font-semibold text-[#27543E]">Front 1: Curve groups G1, G2</div>
            <div className="text-[#1B1414]">Generic Pollard&apos;s rho (+ GLV on j = 0)</div>
            <div className="font-mono text-[11px] text-[#27543E]">Work: O(√r) ≈ 2^(log2(r)/2)</div>
            <div className="font-mono text-[11px] text-[#574A45]">BN254: ~127b · BLS12-381: ~127b</div>
          </div>
          <div className="rounded-[3px] border border-[#6D2222]/35 bg-[#6D2222]/[0.08] p-3 space-y-1">
            <div className="font-semibold text-[#6D2222]">Front 2: Target field GT ⊂ F_(p^k)*</div>
            <div className="text-[#1B1414]">Sub-exponential exTNFS / SexTNFS via e(P, Q)</div>
            <div className="font-mono text-[11px] text-[#6D2222]">Work: L_(p^k)[1/3, c]</div>
            <div className="font-mono text-[11px] text-[#574A45]">
              BN254: ~100b (bottleneck) · BLS12: ~120-126b
            </div>
          </div>
        </div>
        <div className="rounded-[3px] border border-dashed border-[#7F1226] bg-[#F4EFE6] p-3 space-y-1">
          <div className="font-semibold text-[#1B1414]">Effective classical security</div>
          <div className="font-mono text-[11.5px] font-semibold text-[#6D2222]">
            min(rho in G1/G2, exTNFS in F_(p^k)*)
          </div>
          <div className="text-[#524541]">An attacker only needs to break the weaker front.</div>
        </div>
      </div>
    </div>
  );
}

interface PairingReferenceSectionProps {
  beacon: VerifiedBeacon | null;
}

export function PairingReferenceSection({ beacon }: PairingReferenceSectionProps) {
  return (
    <div
      data-testid="pairing-reference-section"
      className="mt-10 pt-8 border-t border-[#1B1414]/14 space-y-9"
    >
      {/* Section 1: Two-front security model */}
      <section id="two-front" className="space-y-4 scroll-mt-20">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <h2 className="text-lg sm:text-xl font-semibold tracking-[-0.015em] text-[#1B1414]">
            Why pairing-friendly curves fight on two fronts
          </h2>
          <Link
            to="/curve/ss-36"
            className="editorial-link inline-flex items-center gap-1 text-xs font-medium text-[#6D2222]"
          >
            <span>Try live Tate pairing MOV attack on SS-36</span>
            <ArrowRight className="h-3 w-3" />
          </Link>
        </div>

        <TwoFrontSecurityDiagram />

        <div className="max-w-[68ch] space-y-3 text-[14px] leading-[1.7] text-[#4C3F3B]">
          <p>
            Unlike the {PRIME_CURVES.length} plain prime-field curves (where random curves have
            astronomical embedding degree <code className="font-mono text-[12.5px]">k ≈ r</code>{" "}
            and admit only <code className="font-mono text-[12.5px]">O(√n)</code> generic
            collision search), a pairing-friendly curve engineers a small{" "}
            <code className="font-mono text-[12.5px]">k</code> so a bilinear map{" "}
            <code className="font-mono text-[12.5px]">e: G₁ × G₂ → G_T ⊂ F_(p^k)*</code> can be
            evaluated in milliseconds. Given any challenge{" "}
            <code className="font-mono text-[12.5px]">Q = [d]G₁</code>, an attacker can transfer
            the discrete logarithm straight into{" "}
            <code className="font-mono text-[12.5px]">F_(p^k)*</code> via{" "}
            <code className="font-mono text-[12.5px]">g = e(G₁, R)</code> and{" "}
            <code className="font-mono text-[12.5px]">h = e(Q, R) = g^d</code> (MOV / Frey-Ruck).
          </p>
          <p>
            On the curve side, solvers only have Pollard&apos;s rho ({" "}
            <code className="font-mono text-[12.5px]">O(√r)</code>). Inside{" "}
            <code className="font-mono text-[12.5px]">F_(p^k)*</code>, however, sub-exponential
            Number Field Sieve variants apply. In 2016,{" "}
            <strong className="font-semibold text-[#1B1414]">Kim and Barbulescu</strong> introduced
            the Extended Tower Number Field Sieve (exTNFS), cutting{" "}
            <Link to="/curve/bn254" className="editorial-link font-semibold text-[#6D2222]">
              BN254
            </Link>{" "}
            from its 128-bit design target to ~100 bits and prompting Ethereum consensus, Zcash,
            Filecoin, and drand to migrate to{" "}
            <Link to="/curve/bls12-381" className="editorial-link font-semibold text-[#1B1414]">
              BLS12-381
            </Link>
            . Compare <Link to="/curve/ss-128" className="editorial-link text-[#1B1414]">SS-128</Link>{" "}
            and <Link to="/curve/bn-128" className="editorial-link text-[#1B1414]">BN-128</Link> on
            the ladder above: both use a 128-bit base prime, yet raising{" "}
            <code className="font-mono text-[12.5px]">k</code> from 2 to 12 lifts the target field
            from 256 bits to 1,536 bits and restores curve rho as the bottleneck.
          </p>
        </div>
      </section>

      {/* Section 2: Extended ecosystem comparison table */}
      <section id="comparison" className="space-y-3.5 scroll-mt-20">
        <div className="space-y-1">
          <h2 className="text-lg sm:text-xl font-semibold tracking-[-0.015em] text-[#1B1414]">
            Production pairing-friendly families compared
          </h2>
          <p className="text-xs sm:text-sm text-[#524541]">
            Classical security estimates after Kim-Barbulescu exTNFS / SexTNFS (Barbulescu-Duquesne
            2019; Guillevic PKC 2020). Limiting front highlighted in oxblood.
          </p>
        </div>

        <div className="overflow-x-auto border-t border-[#1B1414]/15">
          <table className="w-full min-w-[740px] text-left text-xs">
            <thead>
              <tr className="border-b border-[#1B1414]/15 text-[11px] text-[#574A45]">
                <th className="py-2.5 pr-3 font-medium">Curve</th>
                <th className="py-2.5 px-2 font-medium tabular">Base p</th>
                <th className="py-2.5 px-2 font-medium tabular">Order r</th>
                <th className="py-2.5 px-2 font-medium tabular">k</th>
                <th className="py-2.5 px-2 font-medium tabular">F_(p^k)</th>
                <th className="py-2.5 px-2 font-medium tabular">G1/G2 rho</th>
                <th className="py-2.5 px-2 font-medium tabular">GT exTNFS</th>
                <th className="py-2.5 px-2 font-medium tabular">Effective</th>
                <th className="py-2.5 pl-2.5 font-medium">Production deployments</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1B1414]/10">
              {REFERENCE_CURVES.map((c) => (
                <tr
                  key={c.name}
                  className={cn("align-top", c.isEcdlpAnchor && "bg-[#27543E]/[0.06]")}
                >
                  <td className="py-2.5 pr-3 whitespace-nowrap">
                    {c.curveId ? (
                      <Link
                        to={`/curve/${c.curveId}`}
                        className="font-mono font-semibold text-[#6D2222] hover:underline"
                      >
                        {c.name}
                      </Link>
                    ) : (
                      <div className="font-mono font-semibold text-[#1B1414]">{c.name}</div>
                    )}
                    {c.alias && (
                      <div className="font-mono text-[10.5px] text-[#574A45]">{c.alias}</div>
                    )}
                    {c.isEcdlpAnchor && (
                      <div className="font-mono text-[10.5px] font-medium text-[#27543E]">
                        anchors ecdlp.live
                      </div>
                    )}
                  </td>
                  <td className="py-2.5 px-2 font-mono text-[#4C3F3B] tabular whitespace-nowrap">
                    {c.pBits}b
                  </td>
                  <td className="py-2.5 px-2 font-mono text-[#4C3F3B] tabular whitespace-nowrap">
                    {c.rBits}b
                  </td>
                  <td className="py-2.5 px-2 font-mono text-[#4C3F3B] tabular whitespace-nowrap">
                    {c.k}
                  </td>
                  <td className="py-2.5 px-2 font-mono text-[#4C3F3B] tabular whitespace-nowrap">
                    {c.targetBits}b
                  </td>
                  <td
                    className={cn(
                      "py-2.5 px-2 font-mono tabular whitespace-nowrap",
                      c.limitingFront === "G1/G2"
                        ? "font-semibold text-[#6D2222]"
                        : "text-[#4C3F3B]"
                    )}
                  >
                    {c.rhoSecurity}
                  </td>
                  <td
                    className={cn(
                      "py-2.5 px-2 font-mono tabular whitespace-nowrap",
                      c.limitingFront === "GT"
                        ? "font-semibold text-[#6D2222]"
                        : "text-[#4C3F3B]"
                    )}
                  >
                    {c.nfsSecurity}
                  </td>
                  <td className="py-2.5 px-2 font-mono font-semibold text-[#1B1414] tabular whitespace-nowrap">
                    {c.effectiveSecurity}
                  </td>
                  <td className="py-2.5 pl-2.5 text-[#4C3F3B] leading-relaxed">
                    {c.deployments}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Pasta / non-pairing clarification */}
        <div className="rounded-[3px] border border-[#1B1414]/14 bg-[#FAF7F1] p-4 space-y-1.5 text-xs leading-relaxed text-[#4C3F3B]">
          <div className="font-semibold text-[#1B1414]">
            Why Pasta (Pallas / Vesta) and Jubjub are not pairing curves
          </div>
          <p>
            Modern recursive ZK systems (Mina&apos;s Kimchi/Pickles, Zcash Halo 2) replaced
            MNT4/6-753 with the <strong className="text-[#1B1414]">Pasta 2-cycle</strong> (Pallas
            and Vesta, <code className="font-mono">y² = x³ + 5</code> over 255-bit primes). Pallas
            and Vesta have astronomical embedding degrees, just like secp256k1 and P-256; they avoid
            pairings via IPA commitments and carry zero TNFS exposure. Embedded curves such as
            Jubjub and Bandersnatch are likewise ordinary twisted Edwards curves.
          </p>
          <p className="text-[#574A45]">
            Conservative 128-bit margin note: per Guillevic (PKC 2020), a strict ≥128-bit SexTNFS
            bound at <code className="font-mono">k = 12</code> requires ~446 to 461-bit primes
            (such as BLS12-446), which is why BLS12-381 is cited as ~120 to 126 bits depending on
            cost model while remaining well beyond practical attack.
          </p>
        </div>
      </section>

      {/* Section 3: Live drand BLS12-381 anchor panel */}
      <section id="drand-pipeline" className="scroll-mt-20">
        <div className="rounded-[3px] border border-[#1B1414]/14 border-t-[3px] border-t-[#27543E] bg-[#FAF7F1] p-5 space-y-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-base sm:text-lg font-semibold tracking-[-0.015em] text-[#1B1414]">
              How BLS12-381 anchors every daily challenge on ecdlp.live
            </h2>
            <span className="font-mono text-[11.5px] text-[#27543E] tabular">
              {beacon
                ? `Today's anchor: round #${beacon.round} (${beacon.utcDate} UTC)`
                : "drand quicknet · 3s unchained"}
            </span>
          </div>

          <p className="max-w-[68ch] text-xs sm:text-[13.5px] leading-relaxed text-[#4C3F3B]">
            Every daily challenge key across all{" "}
            {PRIME_CURVES.length + LIVE_PAIRING_CURVES.length} curves (both tracks) is derived from
            the League of Entropy <code className="font-mono text-xs">drand quicknet</code> 00:00
            UTC beacon. Threshold BLS signatures over BLS12-381 are deterministic and unique per
            round, preventing any operator from grinding or biasing the daily seed.
          </p>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1 border-t border-[#1B1414]/12 text-xs leading-relaxed text-[#4C3F3B]">
            <div className="space-y-1 pt-1">
              <div className="font-mono text-[11.5px] font-semibold text-[#1B1414]">
                1. Compact signature σ ∈ G₁ (48 bytes)
              </div>
              <p>
                Quicknet uses min-sig (<code className="font-mono">bls-unchained-g1-rfc9380</code>
                ): each 3-second beacon broadcasts a 48-byte compressed point on{" "}
                <code className="font-mono">E/Fp: y² = x³ + 4</code> over{" "}
                <code className="font-mono">m = SHA-256(u64_be(round))</code>.
              </p>
            </div>
            <div className="space-y-1 pt-1">
              <div className="font-mono text-[11.5px] font-semibold text-[#1B1414]">
                2. Pinned group key PK ∈ G₂ (96 bytes)
              </div>
              <p>
                Chain <code className="font-mono">{DRAND_QUICKNET.chainHash.slice(0, 14)}…</code>{" "}
                and group key{" "}
                <code className="font-mono">{DRAND_QUICKNET.publicKeyHex.slice(0, 14)}…</code> are
                hardcoded across the Cloudflare Worker, browser verifier, and Rust CLI.
              </p>
            </div>
            <div className="space-y-1 pt-2 border-t border-[#1B1414]/10">
              <div className="font-mono text-[11.5px] font-semibold text-[#1B1414]">
                3. Single bilinear pairing check in G_T
              </div>
              <p>
                Every verifier independently checks subgroup membership and{" "}
                <code className="font-mono text-[#27543E] font-semibold">
                  e(σ, G₂) == e(H(m), PK)
                </code>{" "}
                over BLS12-381 before accepting{" "}
                <code className="font-mono">randomness = SHA-256(σ)</code>.
              </p>
            </div>
            <div className="space-y-1 pt-2 border-t border-[#1B1414]/10">
              <div className="font-mono text-[11.5px] font-semibold text-[#1B1414]">
                4. Why BLS12-381 runs on its own parallel track
              </div>
              <p>
                Listing BLS12-381 at 255 bits hides its SexTNFS exposure, while listing it at 381
                bits falsely equates it with P-384 (2¹⁹² rho ops). Giving pairing curves a parallel
                ladder on the same log₂ axis lets both fronts stay honest side by side.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-5 pt-2 border-t border-[#1B1414]/12 text-xs">
            <Link to="/history" className="editorial-link text-[#6D2222] font-medium">
              Inspect &amp; verify daily beacons →
            </Link>
            <Link to="/curve/bls12-381" className="editorial-link text-[#27543E] font-medium">
              Open today&apos;s BLS12-381 canary →
            </Link>
            <Link to="/how-it-works#protocol" className="editorial-link text-[#524541]">
              Derivation specification →
            </Link>
          </div>
        </div>
      </section>

      {/* Section 4: Quantum note & collapsible literature */}
      <section className="space-y-4">
        <div className="space-y-2 max-w-[68ch]">
          <h2 className="text-base sm:text-lg font-semibold tracking-[-0.015em] text-[#1B1414]">
            Quantum &amp; post-quantum outlook
          </h2>
          <p className="text-xs sm:text-[13.5px] leading-[1.7] text-[#4C3F3B]">
            Shor&apos;s algorithm solves the discrete logarithm in polynomial time in both{" "}
            <code className="font-mono text-[12px]">G₁ / G₂</code> and{" "}
            <code className="font-mono text-[12px]">G_T ⊂ F_(p^k)*</code> on a fault-tolerant
            quantum computer. Because a quantum attacker targets{" "}
            <code className="font-mono text-[12px]">G₁</code> directly over{" "}
            <code className="font-mono text-[12px]">Fp</code>, BLS12-381&apos;s 381-bit base prime
            raises logical qubit counts by ~1.5× over plain 256-bit curves (~3,100 to 3,500 logical
            qubits vs. ~2,100 to 2,330 for P-256 / secp256k1). That is a constant-factor bump, not
            post-quantum security: pairing systems require post-quantum migration alongside plain
            elliptic curves.
          </p>
        </div>

        <details className="rounded-[3px] border border-[#1B1414]/12 bg-[#FAF7F1] px-4 py-3 text-xs">
          <summary className="cursor-pointer font-medium text-[#1B1414] select-none">
            Primary literature &amp; references ({REFERENCES.length})
          </summary>
          <ul className="mt-3 space-y-1.5 text-xs text-[#4C3F3B] leading-relaxed">
            {REFERENCES.map((ref) => (
              <li key={ref.label}>
                <strong className="font-medium text-[#1B1414]">{ref.label}:</strong> {ref.detail}
              </li>
            ))}
          </ul>
        </details>

        <div className="flex flex-wrap items-center justify-between gap-4 border-t border-[#1B1414]/12 pt-5">
          <div className="flex flex-wrap items-center gap-5 text-xs">
            <Link to="/" className="editorial-link text-[#524541]">
              Switch to prime curves ladder →
            </Link>
            <Link to="/algorithms" className="editorial-link text-[#524541]">
              ECDLP algorithms deep dive →
            </Link>
          </div>
          <Link to="/curve/ss-36">
            <Button variant="primary" size="sm" className="text-xs">
              <span>Run live MOV attack on SS-36</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          </Link>
        </div>
      </section>
    </div>
  );
}
