import { useEffect, useState } from "react";
import { Link } from "react-router";
import { ArrowLeft, ArrowRight, Play, RefreshCw, CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { fetchOverview } from "@/lib/api";
import type { VerifiedBeacon } from "@worker/crypto";
import { cn } from "@/lib/format";
import {
  TOY_PAIRING_CURVES,
  formatFp2,
  runMovTransferBenchmark,
  verifyBilinearity,
  type BilinearityResult,
  type MovBenchmarkResult,
  type ToyPairingCurve,
} from "@/lib/toyPairing";
import { ALL_CURVES, DRAND_QUICKNET } from "@worker/curves";

interface PairingCurveSpec {
  name: string;
  alias?: string;
  pBits: string;
  rBits: string;
  k: string;
  rho: string;
  targetBits: string;
  rhoSecurity: string;
  nfsSecurity: string;
  limitingFront: "G1/G2" | "GT" | "Balanced";
  effectiveSecurity: string;
  deployments: string;
  isEcdlpAnchor?: boolean;
}

const PAIRING_CURVES: readonly PairingCurveSpec[] = [
  {
    name: "BN254",
    alias: "alt_bn128",
    pBits: "254",
    rBits: "254",
    k: "12",
    rho: "1.00",
    targetBits: "3,044",
    rhoSecurity: "~127b",
    nfsSecurity: "~100b",
    limitingFront: "GT",
    effectiveSecurity: "~100 bits",
    deployments: "Ethereum EIP-196/197 precompiles (Groth16, legacy zk-SNARKs); retired from Zcash Sprout",
  },
  {
    name: "BLS12-381",
    pBits: "381",
    rBits: "255",
    k: "12",
    rho: "1.49",
    targetBits: "4,569",
    rhoSecurity: "~127b",
    nfsSecurity: "~120 to 126b",
    limitingFront: "Balanced",
    effectiveSecurity: "~120 to 126 bits",
    deployments: "drand quicknet (ecdlp.live beacon), Ethereum Beacon Chain + EIP-4844/2537, Zcash Sapling, Filecoin",
    isEcdlpAnchor: true,
  },
  {
    name: "BLS12-377",
    pBits: "377",
    rBits: "253",
    k: "12",
    rho: "1.49",
    targetBits: "4,521",
    rhoSecurity: "~126b",
    nfsSecurity: "~120 to 125b",
    limitingFront: "Balanced",
    effectiveSecurity: "~120 to 125 bits",
    deployments: "Aleo, Zexe, Celo Plumo (inner curve of 2-chain with BW6-761; high 2-adicity for FFTs)",
  },
  {
    name: "BW6-761",
    pBits: "761",
    rBits: "377",
    k: "6",
    rho: "2.02",
    targetBits: "~4,562",
    rhoSecurity: "~188b",
    nfsSecurity: "~126b",
    limitingFront: "GT",
    effectiveSecurity: "~126 bits",
    deployments: "Outer curve for 1-layer recursive SNARK verification over BLS12-377 (r_BW6 = p_BLS12-377)",
  },
  {
    name: "MNT4 / MNT6-753",
    pBits: "753",
    rBits: "753",
    k: "4 / 6",
    rho: "1.00",
    targetBits: "3,012 / 4,518",
    rhoSecurity: "~376b",
    nfsSecurity: "~112b (MNT4)",
    limitingFront: "GT",
    effectiveSecurity: "~112 bits",
    deployments: "Historic Coda (early Mina) pairing-friendly 2-cycle; retired due to 753-bit arithmetic cost",
  },
  {
    name: "BLS24-315 / 317",
    pBits: "315 / 317",
    rBits: "253 / 255",
    k: "24",
    rho: "1.25",
    targetBits: "~7,550+",
    rhoSecurity: "~127b",
    nfsSecurity: ">150b",
    limitingFront: "G1/G2",
    effectiveSecurity: "~127 bits",
    deployments: "Next-generation KZG & recursive proof research (gnark); pushes k=24 so curve rho dominates again",
  },
];

const REFERENCES: readonly { label: string; detail: string }[] = [
  {
    label: "MOV / Frey-Ruck (1993, 1994)",
    detail: "Menezes, Okamoto, Vanstone (IEEE Trans. IT 1993) and Frey, Ruck (Math. Comp. 1994): pairing reduction from E(Fp)[r] to F_{p^k}*.",
  },
  {
    label: "Balasubramanian & Koblitz (1998)",
    detail: "J. Cryptology 11: proves random prime-order elliptic curves have astronomical embedding degree k ~ r.",
  },
  {
    label: "Kim & Barbulescu (CRYPTO 2016)",
    detail: "Extended Tower Number Field Sieve (exTNFS): lowered medium-prime composite-k extension field DLP complexity, cutting BN254 from ~128 bits to ~100 bits.",
  },
  {
    label: "Barbulescu & Duquesne (J. Cryptology 2019)",
    detail: "Updating Key Size Estimations for Pairings (ePrint 2017/334): concrete post-exTNFS security estimates across BN, BLS12, and KSS families.",
  },
  {
    label: "Guillevic (PKC 2020) & El Housni-Guillevic (CANS 2020)",
    detail: "Short-list of STNFS-resistant pairing-friendly curves (ePrint 2019/1371) and BW6-761 construction (ePrint 2020/351).",
  },
  {
    label: "De Micheli, Gaudry & Pierrot (ASIACRYPT 2021)",
    detail: "Lattice Enumeration for Tower NFS: first full TNFS discrete log record in a 521-bit medium-characteristic F_{p^6} field.",
  },
  {
    label: "Aranha, El Housni & Guillevic (2022)",
    detail: "A survey of elliptic curves for proof systems (ePrint 2022/586) and IETF draft-irtf-cfrg-pairing-friendly-curves.",
  },
  {
    label: "Roetteler et al. (ASIACRYPT 2017) & Haner et al. (PQCrypto 2020)",
    detail: "Fault-tolerant quantum resource estimates for Shor's algorithm on prime-field elliptic curves.",
  },
];

function TwoFrontSecurityDiagram() {
  return (
    <div className="rounded-[3px] border border-[#1B1414]/14 bg-[#FAF7F1] p-4 sm:p-5">
      {/* Desktop archival SVG diagram */}
      <div className="hidden sm:block">
        <svg
          viewBox="0 0 880 276"
          className="w-full h-auto block"
          role="img"
          aria-label="Two-front classical security diagram for pairing-friendly curves: curve groups G1 and G2 attacked by Pollard's rho versus target field F_{p^k}* attacked by exTNFS, converging on min(rho, exTNFS)."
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
            d="M 212 122 C 244 122, 244 70, 276 70"
            fill="none"
            stroke="#27543E"
            strokeWidth="1.5"
            markerEnd="url(#arrow-moss)"
          />
          <path
            d="M 212 154 C 244 154, 244 206, 276 206"
            fill="none"
            stroke="#6D2222"
            strokeWidth="1.5"
            markerEnd="url(#arrow-oxblood)"
          />
          <text
            x="220"
            y="224"
            fontSize="10.5"
            fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
            fill="#6D2222"
          >
            e(P, Q)
          </text>

          {/* Upper branch: Front 1 (G1 / G2) */}
          <rect
            x="280"
            y="22"
            width="274"
            height="98"
            rx="3"
            fill="rgba(39, 84, 62, 0.08)"
            stroke="rgba(39, 84, 62, 0.34)"
            strokeWidth="1.25"
          />
          <text x="296" y="46" fontSize="12.5" fontWeight="600" fill="#27543E">
            Front 1: Curve groups G1, G2
          </text>
          <text x="296" y="66" fontSize="11.5" fill="#1B1414">
            Generic Pollard&apos;s rho (+ GLV on j = 0)
          </text>
          <text
            x="296"
            y="86"
            fontSize="11.5"
            fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
            fill="#27543E"
          >
            Work: O(sqrt(r)) ~ 2^(log2(r)/2)
          </text>
          <text
            x="296"
            y="105"
            fontSize="10.5"
            fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
            fill="#574A45"
          >
            BN254: ~127b · BLS12-381: ~127b
          </text>

          {/* Lower branch: Front 2 (GT subset F_{p^k}*) */}
          <rect
            x="280"
            y="156"
            width="274"
            height="98"
            rx="3"
            fill="rgba(109, 34, 34, 0.08)"
            stroke="rgba(109, 34, 34, 0.36)"
            strokeWidth="1.25"
          />
          <text x="296" y="180" fontSize="12.5" fontWeight="600" fill="#6D2222">
            Front 2: Target field GT in F_(p^k)*
          </text>
          <text x="296" y="200" fontSize="11.5" fill="#1B1414">
            Sub-exponential exTNFS / SexTNFS
          </text>
          <text
            x="296"
            y="220"
            fontSize="11.5"
            fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
            fill="#6D2222"
          >
            Work: L_(p^k)[1/3, c]
          </text>
          <text
            x="296"
            y="239"
            fontSize="10.5"
            fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
            fill="#574A45"
          >
            BN254: ~100b (bottleneck) · BLS12: ~120-126b
          </text>

          {/* Converging dashed crimson rules */}
          <path
            d="M 554 70 C 588 70, 588 122, 622 122"
            fill="none"
            stroke="#7F1226"
            strokeWidth="1.5"
            strokeDasharray="6 4"
            markerEnd="url(#arrow-crimson)"
          />
          <path
            d="M 554 206 C 588 206, 588 154, 622 154"
            fill="none"
            stroke="#7F1226"
            strokeWidth="1.5"
            strokeDasharray="6 4"
            markerEnd="url(#arrow-crimson)"
          />

          {/* Right convergence gate */}
          <rect
            x="626"
            y="78"
            width="238"
            height="120"
            rx="3"
            fill="#F4EFE6"
            stroke="#7F1226"
            strokeWidth="1.5"
            strokeDasharray="6 4"
          />
          <text x="642" y="106" fontSize="12.5" fontWeight="600" fill="#1B1414">
            Effective classical security
          </text>
          <text
            x="642"
            y="132"
            fontSize="12"
            fontWeight="600"
            fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
            fill="#6D2222"
          >
            min(rho in G1/G2,
          </text>
          <text
            x="642"
            y="150"
            fontSize="12"
            fontWeight="600"
            fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
            fill="#6D2222"
          >
            exTNFS in F_(p^k)*)
          </text>
          <text x="642" y="178" fontSize="11" fill="#524541">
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
            <div className="font-mono text-[11px] text-[#574A45]">BN254: ~100b (bottleneck) · BLS12: ~120-126b</div>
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

function ToyPairingInteractiveDemo() {
  const [selectedId, setSelectedId] = useState<ToyPairingCurve["id"]>("ss-20");
  const curve =
    TOY_PAIRING_CURVES.find((c) => c.id === selectedId) ?? TOY_PAIRING_CURVES[1];

  const [scalarA, setScalarA] = useState<string>("137");
  const [scalarB, setScalarB] = useState<string>("251");
  const [secretInput, setSecretInput] = useState<string>("314159");

  const [bilinearRes, setBilinearRes] = useState<BilinearityResult | null>(null);
  const [benchRes, setBenchRes] = useState<MovBenchmarkResult | null>(null);

  useEffect(() => {
    const a = BigInt(Math.max(1, Number.parseInt(scalarA, 10) || 137));
    const b = BigInt(Math.max(1, Number.parseInt(scalarB, 10) || 251));
    setBilinearRes(verifyBilinearity(curve, a, b));
    setBenchRes(null);
  }, [curve]);

  function handleCheckBilinearity() {
    const a = BigInt(Math.max(1, Number.parseInt(scalarA, 10) || 1));
    const b = BigInt(Math.max(1, Number.parseInt(scalarB, 10) || 1));
    setBilinearRes(verifyBilinearity(curve, a, b));
  }

  function handleRandomizeScalars() {
    const maxVal = Number(curve.r - 2n);
    const a = Math.floor(Math.random() * maxVal) + 1;
    const b = Math.floor(Math.random() * maxVal) + 1;
    setScalarA(String(a));
    setScalarB(String(b));
    setBilinearRes(verifyBilinearity(curve, BigInt(a), BigInt(b)));
  }

  function handleRunBenchmark(overrideSecret?: bigint) {
    const parsed = overrideSecret ?? BigInt(Math.max(1, Number.parseInt(secretInput, 10) || 42));
    const res = runMovTransferBenchmark(curve, parsed);
    setSecretInput(res.secretD.toString());
    setBenchRes(res);
  }

  function handleRandomChallengeAndSolve() {
    const maxVal = Number(curve.r - 2n);
    const d = BigInt(Math.floor(Math.random() * maxVal) + 1);
    setSecretInput(d.toString());
    handleRunBenchmark(d);
  }

  return (
    <div
      data-testid="toy-pairing-demo"
      className="rounded-[3px] border border-[#1B1414]/14 bg-[#FAF7F1] p-5 sm:p-6 space-y-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h3 className="text-base font-semibold text-[#1B1414]">
            Live browser demo: Tate pairing &amp; MOV transfer into F_(p^2)*
          </h3>
          <p className="text-xs text-[#524541] max-w-[68ch] leading-relaxed">
            Runs real BigInt Miller&apos;s algorithm + final exponentiation on supersingular{" "}
            <code className="font-mono text-[#1B1414]">y² = x³ + x (mod p)</code> (embedding degree{" "}
            <code className="font-mono text-[#1B1414]">k = 2</code>, distortion map{" "}
            <code className="font-mono text-[#1B1414]">ψ(x, y) = (-x, i·y)</code>).
          </p>
        </div>

        {/* Curve size selector */}
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Toy pairing curve size">
          {TOY_PAIRING_CURVES.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => setSelectedId(c.id)}
              className={cn(
                "px-2.5 py-1 rounded-[3px] border font-mono text-[11.5px] transition-colors cursor-pointer",
                c.id === curve.id
                  ? "bg-[#6D2222] text-[#FAF7F1] border-[#6D2222] font-medium"
                  : "bg-[#F4EFE6] text-[#4C3F3B] border-[#1B1414]/18 hover:border-[#6D2222]/50"
              )}
            >
              {c.subgroupBits}b subgroup
            </button>
          ))}
        </div>
      </div>

      {/* Active curve parameters strip */}
      <div className="rounded-[2px] border border-[#1B1414]/10 bg-[#F4EFE6] px-3.5 py-2.5 font-mono text-[11.5px] text-[#4C3F3B] flex flex-wrap gap-x-5 gap-y-1 tabular">
        <span>
          p = <strong className="text-[#1B1414]">{curve.p.toString()}</strong> ({curve.fieldBits}b)
        </span>
        <span>
          r = <strong className="text-[#1B1414]">{curve.r.toString()}</strong> ({curve.subgroupBits}b prime)
        </span>
        <span>
          k = <strong className="text-[#1B1414]">2</strong> (F_(p^2) = {curve.fieldBits * 2}b)
        </span>
        <span>
          P = ({curve.generator.x.toString()}, {curve.generator.y.toString()})
        </span>
      </div>

      {/* Two interactive sub-panels side-by-side on lg */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 pt-1">
        {/* Panel A: Bilinearity check */}
        <div className="space-y-3 border-t lg:border-t-0 lg:border-r border-[#1B1414]/12 pt-4 lg:pt-0 lg:pr-5">
          <div className="text-xs font-semibold uppercase tracking-[0.06em] text-[#574A45]">
            1. Verify bilinearity e([a]P, [b]P) = e(P, P)^(ab)
          </div>

          <div className="flex flex-wrap items-end gap-2.5">
            <label className="space-y-1 text-[11.5px] text-[#574A45]">
              <span>Scalar a</span>
              <input
                type="number"
                min={1}
                value={scalarA}
                onChange={(e) => setScalarA(e.target.value)}
                className="block w-24 h-8 rounded-[3px] border border-[#1B1414]/20 bg-[#F4EFE6] px-2 font-mono text-xs text-[#1B1414]"
              />
            </label>
            <label className="space-y-1 text-[11.5px] text-[#574A45]">
              <span>Scalar b</span>
              <input
                type="number"
                min={1}
                value={scalarB}
                onChange={(e) => setScalarB(e.target.value)}
                className="block w-24 h-8 rounded-[3px] border border-[#1B1414]/20 bg-[#F4EFE6] px-2 font-mono text-xs text-[#1B1414]"
              />
            </label>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={handleCheckBilinearity}
              className="h-8 text-xs"
            >
              Evaluate
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={handleRandomizeScalars}
              className="h-8 text-xs text-[#524541]"
            >
              <RefreshCw className="h-3.5 w-3.5 mr-1" />
              Random
            </Button>
          </div>

          {bilinearRes && (
            <div className="space-y-1.5 font-mono text-[11.5px] text-[#4C3F3B] bg-[#F4EFE6] border border-[#1B1414]/10 rounded-[2px] p-3 tabular">
              <div className="truncate">
                <span className="text-[#574A45]">e(P, P)      = </span>
                <span className="text-[#1B1414]">{formatFp2(bilinearRes.ePQ)}</span>
              </div>
              <div className="truncate">
                <span className="text-[#574A45]">e([a]P,[b]P) = </span>
                <span className="text-[#1B1414]">{formatFp2(bilinearRes.eAPbQ)}</span>
              </div>
              <div className="truncate">
                <span className="text-[#574A45]">e(P, P)^(ab) = </span>
                <span className="text-[#1B1414]">{formatFp2(bilinearRes.ePQab)}</span>
              </div>
              <div className="pt-1.5 flex items-center justify-between border-t border-[#1B1414]/10">
                <span className="inline-flex items-center gap-1.5 font-sans text-xs font-medium text-[#27543E]">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  {bilinearRes.matches && bilinearRes.nonDegenerate
                    ? "Exact match in F_(p^2)* (non-degenerate)"
                    : "Mismatch"}
                </span>
                <span className="text-[11px] text-[#574A45]">
                  {bilinearRes.evalMs.toFixed(2)} ms
                </span>
              </div>
            </div>
          )}
        </div>

        {/* Panel B: Live MOV transfer & side-by-side DLP benchmark */}
        <div className="space-y-3 border-t lg:border-t-0 border-[#1B1414]/12 pt-4 lg:pt-0">
          <div className="text-xs font-semibold uppercase tracking-[0.06em] text-[#574A45]">
            2. Live MOV transfer attack &amp; G1 vs GT benchmark
          </div>

          <div className="flex flex-wrap items-end gap-2.5">
            <label className="space-y-1 text-[11.5px] text-[#574A45]">
              <span>Secret scalar d (mod r)</span>
              <input
                type="number"
                min={1}
                value={secretInput}
                onChange={(e) => setSecretInput(e.target.value)}
                className="block w-32 h-8 rounded-[3px] border border-[#1B1414]/20 bg-[#F4EFE6] px-2 font-mono text-xs text-[#1B1414]"
              />
            </label>
            <Button
              type="button"
              size="sm"
              onClick={() => handleRunBenchmark()}
              data-testid="run-mov-benchmark"
              className="h-8 text-xs bg-[#6D2222] hover:bg-[#561919] text-[#FAF7F1]"
            >
              <Play className="h-3 w-3 mr-1" />
              Transfer &amp; solve
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={handleRandomChallengeAndSolve}
              className="h-8 text-xs text-[#524541]"
            >
              Random d
            </Button>
          </div>

          {benchRes ? (
            <div className="space-y-2 font-mono text-[11.5px] bg-[#F4EFE6] border border-[#1B1414]/10 rounded-[2px] p-3 tabular">
              <div className="text-[#4C3F3B] truncate">
                <span className="text-[#574A45]">Challenge Q = [d]P = </span>
                <span className="text-[#1B1414]">
                  ({benchRes.challengeQ.x.toString()}, {benchRes.challengeQ.y.toString()})
                </span>
              </div>
              <div className="text-[#4C3F3B] truncate">
                <span className="text-[#574A45]">Transferred h = e(Q,P) = </span>
                <span className="text-[#6D2222]">{formatFp2(benchRes.h)}</span>
              </div>

              <div className="grid grid-cols-2 gap-2 pt-1.5 border-t border-[#1B1414]/10">
                <div className="space-y-0.5">
                  <div className="font-sans text-[11px] font-semibold text-[#27543E]">
                    Front 1: G1 curve BSGS
                  </div>
                  <div className="text-[#1B1414]">
                    d = {benchRes.g1Solve.recoveredD.toString()}
                  </div>
                  <div className="text-[11px] text-[#574A45]">
                    {benchRes.g1Solve.groupOps.toLocaleString()} EC ops ·{" "}
                    {benchRes.g1Solve.elapsedMs.toFixed(1)} ms
                  </div>
                </div>

                <div className="space-y-0.5 border-l border-[#1B1414]/10 pl-2.5">
                  <div className="font-sans text-[11px] font-semibold text-[#6D2222]">
                    Front 2: GT in F_(p^2)*
                  </div>
                  <div className="text-[#1B1414]">
                    d = {benchRes.gtSolve.recoveredD.toString()}
                  </div>
                  <div className="text-[11px] text-[#574A45]">
                    {benchRes.gtSolve.fieldOps.toLocaleString()} F_(p^2) muls ·{" "}
                    {benchRes.gtSolve.elapsedMs.toFixed(1)} ms
                  </div>
                  <div className="text-[10.5px] text-[#6D5D57]">
                    (+{benchRes.pairingTransferMs.toFixed(2)} ms pairing transfer)
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <p className="text-xs text-[#574A45] leading-relaxed bg-[#F4EFE6] border border-[#1B1414]/10 rounded-[2px] p-3">
              Click <strong className="text-[#1B1414]">Transfer &amp; solve</strong> to compute{" "}
              <code className="font-mono">g = e(P, P)</code> and{" "}
              <code className="font-mono">h = e(Q, P) = g^d</code>, then recover the exact same
              secret <code className="font-mono">d</code> directly on the curve and inside{" "}
              <code className="font-mono">F_(p^2)*</code>.
            </p>
          )}
        </div>
      </div>

      <p className="text-[11.5px] text-[#574A45] leading-relaxed border-t border-[#1B1414]/10 pt-3">
        <strong className="text-[#4C3F3B]">Scaling note:</strong> At 16 to 24 bits, generic
        Baby-Step Giant-Step in <code className="font-mono">G1</code> and{" "}
        <code className="font-mono">GT</code> both take{" "}
        <code className="font-mono">O(√r)</code> steps (though{" "}
        <code className="font-mono">F_(p^2)</code> multiplications avoid curve inversions and run
        several times faster per step). At production sizes like BN254 (3,044-bit{" "}
        <code className="font-mono">F_(p^12)</code>), sub-exponential{" "}
        <code className="font-mono">exTNFS</code> replaces <code className="font-mono">O(√r)</code>{" "}
        on the target-field side and opens a ~27-bit security gap below curve Pollard&apos;s rho.
      </p>
    </div>
  );
}

export function PairingsPage() {
  const [beacon, setBeacon] = useState<VerifiedBeacon | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetchOverview(undefined, controller.signal)
      .then((res) => setBeacon(res.beacon))
      .catch(() => {
        // Graceful fallback to static DRAND_QUICKNET constants
      });
    return () => controller.abort();
  }, []);

  return (
    <main className="mx-auto w-full max-w-[1060px] flex-1 px-5 pt-7 pb-14 sm:px-8 sm:pt-9 space-y-10">
      {/* Header & jump links */}
      <div className="space-y-3 border-b border-[#1B1414]/15 pb-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 text-xs text-[#524541] hover:text-[#6D2222] transition-colors"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Back to leaderboard</span>
          </Link>
          <div className="flex flex-wrap items-center gap-4 text-xs text-[#524541]">
            <a href="#two-front" className="editorial-link hover:text-[#6D2222]">
              Two-front security
            </a>
            <a href="#demo" className="editorial-link hover:text-[#6D2222]">
              Live MOV demo
            </a>
            <a href="#comparison" className="editorial-link hover:text-[#6D2222]">
              Curve comparison
            </a>
            <a href="#drand-pipeline" className="editorial-link hover:text-[#6D2222]">
              BLS12-381 in drand
            </a>
          </div>
        </div>

        <h1 className="text-2xl sm:text-[32px] font-semibold tracking-[-0.025em] leading-[1.15] text-[#1B1414]">
          Pairing-friendly elliptic curves
        </h1>
        <p className="max-w-[68ch] text-[14.5px] leading-[1.65] text-[#4C3F3B]">
          Why curves built for bilinear pairings follow a different security model than the{" "}
          {ALL_CURVES.length} plain prime-field curves on the ecdlp.live ladder, and how BLS12-381
          anchors our daily randomness.
        </p>
      </div>

      {/* Section 1: What makes a curve pairing-friendly */}
      <section className="space-y-4">
        <h2 className="text-xl font-semibold tracking-[-0.015em] text-[#1B1414]">
          1. What makes a curve pairing-friendly?
        </h2>
        <div className="max-w-[68ch] space-y-3 text-[14.5px] leading-[1.7] text-[#4C3F3B]">
          <p>
            A cryptographic pairing is a non-degenerate, efficiently computable bilinear map{" "}
            <code className="font-mono text-[13px] text-[#1B1414]">
              e: G₁ × G₂ → G_T
            </code>{" "}
            where <code className="font-mono text-[13px] text-[#1B1414]">G₁ ⊂ E(Fp)[r]</code> and{" "}
            <code className="font-mono text-[13px] text-[#1B1414]">G₂ ⊂ E(Fp^k)[r]</code> are
            prime-order <code className="font-mono text-[13px] text-[#1B1414]">r</code> subgroups
            (with <code className="font-mono text-[13px] text-[#1B1414]">G₂</code> compressed onto a
            twist for Type 3 asymmetric pairings) and{" "}
            <code className="font-mono text-[13px] text-[#1B1414]">G_T = μ_r ⊂ F_(p^k)*</code> is
            the group of <code className="font-mono text-[13px] text-[#1B1414]">r</code>-th roots of
            unity in an extension field. Bilinearity means{" "}
            <code className="font-mono text-[13px] text-[#1B1414]">
              e([a]P, [b]Q) = e(P, Q)^(ab)
            </code>
            , enabling aggregate BLS signatures, KZG polynomial commitments, and succinct zk-SNARK
            verification.
          </p>
          <p>
            Two structural numbers determine whether a curve supports efficient pairings: its{" "}
            <strong className="font-semibold text-[#1B1414]">embedding degree k</strong> (the
            smallest integer with <code className="font-mono text-[13px]">r | p^k - 1</code>) and
            its coordinate overhead{" "}
            <strong className="font-semibold text-[#1B1414]">ρ = log(p) / log(r)</strong>.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-1">
          <div className="rounded-[3px] border border-[#1B1414]/14 bg-[#FAF7F1] p-4 space-y-1.5">
            <div className="font-mono text-[11px] font-semibold text-[#27543E]">
              k ≈ r (astronomical)
            </div>
            <div className="text-sm font-semibold text-[#1B1414]">
              Plain prime-field curves
            </div>
            <p className="text-xs leading-relaxed text-[#4C3F3B]">
              All {ALL_CURVES.length} curves on the ecdlp.live ladder. By Balasubramanian and
              Koblitz (1998), random curves have <code className="font-mono">k ≈ r</code> (~2²⁵⁵ for
              P-256). Pairings cannot be written down, blocking finite-field transfer attacks
              completely.
            </p>
          </div>
          <div className="rounded-[3px] border border-[#1B1414]/14 bg-[#FAF7F1] p-4 space-y-1.5">
            <div className="font-mono text-[11px] font-semibold text-[#8A5A19]">
              k = 2 (prime p &gt; 3)
            </div>
            <div className="text-sm font-semibold text-[#1B1414]">
              Supersingular curves
            </div>
            <p className="text-xs leading-relaxed text-[#4C3F3B]">
              Fast distortion-map pairings, but the MOV (1993) and Frey-Ruck (1994) reductions map
              ECDLP straight into <code className="font-mono">F_(p^2)*</code>, forcing huge
              1,536-bit+ primes for 128-bit security. Useful as compact teaching examples below.
            </p>
          </div>
          <div className="rounded-[3px] border border-[#1B1414]/14 bg-[#FAF7F1] p-4 space-y-1.5">
            <div className="font-mono text-[11px] font-semibold text-[#6D2222]">
              k ∈ {"{4, 6, 12, 24}"}
            </div>
            <div className="text-sm font-semibold text-[#1B1414]">
              Engineered CM families
            </div>
            <p className="text-xs leading-relaxed text-[#4C3F3B]">
              Barreto-Naehrig (BN), Barreto-Lynn-Scott (BLS12/BLS24), Brezing-Weng (BW6), and
              MNT4/6. Small enough <code className="font-mono">k</code> to compute pairings in
              milliseconds, large enough <code className="font-mono">F_(p^k)</code> to resist
              finite-field sieves.
            </p>
          </div>
        </div>
      </section>

      {/* Section 2: Two-sided ECDLP security */}
      <section id="two-front" className="space-y-4 scroll-mt-20">
        <h2 className="text-xl font-semibold tracking-[-0.015em] text-[#1B1414]">
          2. Two-front security: why pairings change the rules
        </h2>

        <TwoFrontSecurityDiagram />

        <div className="max-w-[68ch] space-y-3 text-[14.5px] leading-[1.7] text-[#4C3F3B]">
          <p>
            Given an ECDLP target <code className="font-mono text-[13px]">Q = [d]P</code> in{" "}
            <code className="font-mono text-[13px]">G₁</code>, an attacker picks any non-trivial{" "}
            <code className="font-mono text-[13px]">R ∈ G₂</code> and computes{" "}
            <code className="font-mono text-[13px]">g = e(P, R)</code> and{" "}
            <code className="font-mono text-[13px]">h = e(Q, R) = g^d</code> in{" "}
            <code className="font-mono text-[13px]">F_(p^k)*</code>. Solving the finite-field
            discrete logarithm <code className="font-mono text-[13px]">log_g(h)</code> recovers the
            exact elliptic-curve secret key <code className="font-mono text-[13px]">d</code>.
          </p>
          <p>
            While the curve side only admits exponential square-root collision search{" "}
            <code className="font-mono text-[13px]">O(√r)</code> (with a ~√6 speedup on{" "}
            <code className="font-mono text-[13px]">j = 0</code> curves like BN and BLS12), the
            extension field <code className="font-mono text-[13px]">F_(p^k)*</code> is vulnerable to
            sub-exponential Number Field Sieve variants. In 2016,{" "}
            <strong className="font-semibold text-[#1B1414]">Kim and Barbulescu</strong> introduced
            the Extended Tower Number Field Sieve (exTNFS), exploiting composite extension degrees
            like <code className="font-mono text-[13px]">k = 12 = 3 × 4</code> and sparse polynomial
            seeds (SexTNFS).
          </p>
          <p>
            That single algorithmic advance dropped{" "}
            <strong className="font-semibold text-[#6D2222]">BN254</strong> from its 128-bit design
            target down to roughly <strong className="font-semibold text-[#6D2222]">100 bits</strong>{" "}
            of classical security, prompting Zcash, Ethereum consensus, Filecoin, and drand to
            migrate to <strong className="font-semibold text-[#1B1414]">BLS12-381</strong>. For
            empirical scale, De Micheli, Gaudry, and Pierrot (ASIACRYPT 2021) computed a full Tower
            NFS discrete logarithm in a 521-bit medium-characteristic{" "}
            <code className="font-mono text-[13px]">F_(p^6)</code> field, compared to the 795-bit
            prime-field <code className="font-mono text-[13px]">Fp</code> DLP record (2020) and the
            112-bit prime-field ECDLP record on <code className="font-mono text-[13px]">secp112r1</code>{" "}
            (2009).
          </p>
        </div>
      </section>

      {/* Interactive Demo */}
      <section id="demo" className="space-y-4 scroll-mt-20">
        <h2 className="text-xl font-semibold tracking-[-0.015em] text-[#1B1414]">
          3. Interactive MOV pairing transfer &amp; benchmark
        </h2>
        <ToyPairingInteractiveDemo />
      </section>

      {/* Section 4: Curve comparison table */}
      <section id="comparison" className="space-y-4 scroll-mt-20">
        <div className="space-y-1">
          <h2 className="text-xl font-semibold tracking-[-0.015em] text-[#1B1414]">
            4. Production pairing-friendly curves compared
          </h2>
          <p className="text-sm text-[#524541]">
            Classical security estimates after Kim-Barbulescu exTNFS / SexTNFS (Barbulescu-Duquesne
            2019; Guillevic PKC 2020; El Housni-Guillevic 2020). Limiting front highlighted in
            oxblood.
          </p>
        </div>

        <div className="overflow-x-auto border-t border-[#1B1414]/15">
          <table className="w-full min-w-[780px] text-left text-xs">
            <thead>
              <tr className="border-b border-[#1B1414]/15 text-[11px] text-[#574A45]">
                <th className="py-2.5 pr-3 font-medium">Curve</th>
                <th className="py-2.5 px-2.5 font-medium tabular">Base p</th>
                <th className="py-2.5 px-2.5 font-medium tabular">Order r</th>
                <th className="py-2.5 px-2 font-medium tabular">k</th>
                <th className="py-2.5 px-2.5 font-medium tabular">F_(p^k)</th>
                <th className="py-2.5 px-2.5 font-medium tabular">G1/G2 rho</th>
                <th className="py-2.5 px-2.5 font-medium tabular">GT exTNFS</th>
                <th className="py-2.5 px-2.5 font-medium tabular">Effective</th>
                <th className="py-2.5 pl-2.5 font-medium">Production deployments</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1B1414]/10">
              {PAIRING_CURVES.map((c) => (
                <tr
                  key={c.name}
                  className={cn(
                    "align-top",
                    c.isEcdlpAnchor && "bg-[#27543E]/[0.06]"
                  )}
                >
                  <td className="py-3 pr-3 whitespace-nowrap">
                    <div className="font-mono font-semibold text-[#1B1414]">{c.name}</div>
                    {c.alias && (
                      <div className="font-mono text-[10.5px] text-[#574A45]">{c.alias}</div>
                    )}
                    {c.isEcdlpAnchor && (
                      <div className="font-mono text-[10.5px] font-medium text-[#27543E]">
                        powers ecdlp.live
                      </div>
                    )}
                  </td>
                  <td className="py-3 px-2.5 font-mono text-[#4C3F3B] tabular whitespace-nowrap">
                    {c.pBits}b
                  </td>
                  <td className="py-3 px-2.5 font-mono text-[#4C3F3B] tabular whitespace-nowrap">
                    {c.rBits}b
                  </td>
                  <td className="py-3 px-2 font-mono text-[#4C3F3B] tabular whitespace-nowrap">
                    {c.k}
                  </td>
                  <td className="py-3 px-2.5 font-mono text-[#4C3F3B] tabular whitespace-nowrap">
                    {c.targetBits}b
                  </td>
                  <td
                    className={cn(
                      "py-3 px-2.5 font-mono tabular whitespace-nowrap",
                      c.limitingFront === "G1/G2"
                        ? "font-semibold text-[#6D2222]"
                        : "text-[#4C3F3B]"
                    )}
                  >
                    {c.rhoSecurity}
                  </td>
                  <td
                    className={cn(
                      "py-3 px-2.5 font-mono tabular whitespace-nowrap",
                      c.limitingFront === "GT"
                        ? "font-semibold text-[#6D2222]"
                        : "text-[#4C3F3B]"
                    )}
                  >
                    {c.nfsSecurity}
                  </td>
                  <td className="py-3 px-2.5 font-mono font-semibold text-[#1B1414] tabular whitespace-nowrap">
                    {c.effectiveSecurity}
                  </td>
                  <td className="py-3 pl-2.5 text-[#4C3F3B] leading-relaxed">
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
            Why Pasta (Pallas / Vesta) and Jubjub are not in this table
          </div>
          <p>
            Modern recursive ZK systems (Mina&apos;s Kimchi/Pickles, Zcash Halo 2) replaced
            MNT4/6-753 with the <strong className="text-[#1B1414]">Pasta 2-cycle</strong> (Pallas
            and Vesta, <code className="font-mono">y² = x³ + 5</code> over 255-bit primes). Pallas
            and Vesta are <strong className="text-[#1B1414]">not pairing-friendly</strong>: their
            embedding degrees are astronomical, just like secp256k1 and P-256. They avoid pairings by
            using inner-product-argument (IPA) commitments, keeping ~126-bit generic Pollard&apos;s
            rho security with zero TNFS exposure. Embedded SNARK-friendly curves such as Jubjub and
            Bandersnatch are likewise ordinary twisted Edwards curves, not pairing curves.
          </p>
          <p className="text-[#574A45]">
            Conservative 128-bit margin note: per Guillevic (PKC 2020), a strict ≥128-bit SexTNFS
            bound at <code className="font-mono">k = 12</code> requires ~446 to 461-bit primes (such
            as BLS12-446), which is why BLS12-381 is cited as ~120 to 126 bits depending on cost
            model while remaining well beyond practical attack.
          </p>
        </div>
      </section>

      {/* Section 5: Live drand BLS12-381 panel */}
      <section id="drand-pipeline" className="space-y-4 scroll-mt-20">
        <div className="rounded-[3px] border border-[#1B1414]/14 border-t-[3px] border-t-[#27543E] bg-[#FAF7F1] p-5 sm:p-6 space-y-5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-lg sm:text-xl font-semibold tracking-[-0.015em] text-[#1B1414]">
              5. How BLS12-381 anchors every daily challenge on ecdlp.live
            </h2>
            <span className="font-mono text-[11.5px] text-[#27543E] tabular">
              {beacon
                ? `Today's anchor: round #${beacon.round} (${beacon.utcDate} UTC)`
                : "drand quicknet · 3s unchained"}
            </span>
          </div>

          <p className="max-w-[68ch] text-sm leading-relaxed text-[#4C3F3B]">
            Every daily challenge key across all {ALL_CURVES.length} curves is derived from the
            League of Entropy <code className="font-mono text-xs">drand quicknet</code> 00:00 UTC
            beacon. Threshold BLS signatures over BLS12-381 are deterministic and unique per round,
            preventing any operator from grinding or biasing the daily seed.
          </p>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1 border-t border-[#1B1414]/12 text-xs leading-relaxed text-[#4C3F3B]">
            <div className="space-y-1 pt-1">
              <div className="font-mono text-[11.5px] font-semibold text-[#1B1414]">
                1. Compact signature σ ∈ G₁ (48 bytes)
              </div>
              <p>
                Quicknet uses the min-sig layout (<code className="font-mono">bls-unchained-g1-rfc9380</code>):
                each 3-second beacon broadcasts a 48-byte compressed point on{" "}
                <code className="font-mono">E/Fp: y² = x³ + 4</code> signed over{" "}
                <code className="font-mono">m = SHA-256(u64_be(round))</code> with RFC 9380 DST{" "}
                <code className="font-mono break-all">
                  BLS_SIG_BLS12381G1_XMD:SHA-256_SSWU_RO_NUL_
                </code>
                .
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
                over BLS12-381 before accepting <code className="font-mono">randomness = SHA-256(σ)</code>.
              </p>
            </div>
            <div className="space-y-1 pt-2 border-t border-[#1B1414]/10">
              <div className="font-mono text-[11.5px] font-semibold text-[#1B1414]">
                4. Why BLS12-381 stays off the main rho ladder
              </div>
              <p>
                Listing BLS12-381 at 255 bits hides its SexTNFS exposure, while listing it at 381
                bits falsely equates it with P-384 (2¹⁹² rho ops). Benchmarking pairing cryptanalysis
                empirically requires a dedicated two-axis ladder comparing curve rho against target
                field TNFS directly.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-5 pt-2 border-t border-[#1B1414]/12 text-xs">
            <Link to="/history" className="editorial-link text-[#6D2222] font-medium">
              Inspect &amp; verify daily beacons →
            </Link>
            <Link to="/how-it-works#protocol" className="editorial-link text-[#524541]">
              Read full derivation specification →
            </Link>
          </div>
        </div>
      </section>

      {/* Section 6: Quantum & references */}
      <section className="space-y-5">
        <div className="space-y-2.5 max-w-[68ch]">
          <h2 className="text-xl font-semibold tracking-[-0.015em] text-[#1B1414]">
            6. Quantum &amp; post-quantum outlook
          </h2>
          <p className="text-[14.5px] leading-[1.7] text-[#4C3F3B]">
            Shor&apos;s algorithm solves the discrete logarithm problem in polynomial time in both{" "}
            <code className="font-mono text-[13px]">G₁ / G₂</code> and{" "}
            <code className="font-mono text-[13px]">G_T ⊂ F_(p^k)*</code> on a fault-tolerant
            quantum computer. Because a quantum attacker targets{" "}
            <code className="font-mono text-[13px]">G₁</code> directly over{" "}
            <code className="font-mono text-[13px]">Fp</code>, BLS12-381&apos;s wider 381-bit base
            prime raises logical qubit requirements by roughly 1.5× over plain 256-bit curves (~3,100
            to 3,500 logical qubits vs. ~2,100 to 2,330 for P-256 / secp256k1, with scalar loop
            length still bounded by 255-bit <code className="font-mono text-[13px]">r</code>). That
            is a modest constant-factor bump, not post-quantum security: pairing-based signatures
            and SNARKs require post-quantum migration alongside plain elliptic curves.
          </p>
        </div>

        <div className="space-y-2 border-t border-[#1B1414]/15 pt-5">
          <h3 className="text-sm font-semibold text-[#1B1414]">Primary literature</h3>
          <ul className="space-y-1.5 text-xs text-[#4C3F3B] leading-relaxed">
            {REFERENCES.map((ref) => (
              <li key={ref.label}>
                <strong className="font-medium text-[#1B1414]">{ref.label}:</strong> {ref.detail}
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* Bottom cross-navigation */}
      <section className="flex flex-wrap items-center justify-between gap-4 border-t border-[#1B1414]/15 pt-6">
        <div className="flex flex-wrap items-center gap-5 text-xs">
          <Link to="/algorithms" className="editorial-link text-[#524541]">
            Plain-curve ECDLP algorithms →
          </Link>
          <Link to="/history" className="editorial-link text-[#524541]">
            Verify drand BLS12-381 beacons →
          </Link>
        </div>
        <Link to="/curve/ecdlp-36">
          <Button size="sm" className="bg-[#6D2222] hover:bg-[#561919] text-[#FAF7F1] text-xs">
            <span>Solve today&apos;s 36-bit challenge</span>
            <ArrowRight className="h-3.5 w-3.5 ml-1.5" />
          </Button>
        </Link>
      </section>
    </main>
  );
}
