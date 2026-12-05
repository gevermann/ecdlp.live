import { ArrowLeft, ExternalLink } from "lucide-react";
import { EcdlpTutorial } from "@/components/EcdlpTutorial";
import { ALL_CURVES, DRAND_QUICKNET, SMALL_AND_112_PARAMS } from "@worker/curves";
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
    model: "Classical",
    notes: "Checks G, 2G, 3G, … one step at a time. Practical only on toy curves below ~30 bits.",
  },
  {
    name: "Baby-Step Giant-Step (BSGS)",
    time: "O(√n)",
    memory: "O(√n)",
    model: "Classical",
    notes: "Deterministic meet-in-the-middle table lookup. Reaches the square-root bound, but RAM requirements explode past ~44 bits.",
  },
  {
    name: "Pollard's rho + Distinguished Points",
    time: "O(√(πn / 2))",
    memory: "O(1)",
    model: "Classical",
    notes: "Gold standard for generic ECDLP and the engine inside ecdlp.live's browser WASM and multi-core Rust CLI. Storing only points with k trailing zero bits enables linear speedup across CPUs and GPUs; negation maps cut work by another √2.",
  },
  {
    name: "Pollard's Kangaroo (Lambda)",
    time: "O(√w)",
    memory: "O(1)",
    model: "Classical (bounded)",
    notes: "Faster when the secret scalar d is known to sit inside a narrow interval of width w. Does not apply here because NUMS hash-to-curve scatters d uniformly across [1, n − 1].",
  },
  {
    name: "Pohlig-Hellman",
    time: "O(Σ √pᵢ)",
    memory: "O(1)",
    model: "Smooth-order shortcut",
    notes: "Breaks curves whose group order factors into small primes. Blocked completely here because every curve operates strictly inside a large prime-order subgroup.",
  },
  {
    name: "Smart's / SSSA attack",
    time: "O(log n)",
    memory: "O(1)",
    model: "Anomalous shortcut",
    notes: "Solves ECDLP almost instantly when the number of points equals the field prime (n = p). Blocked because n ≠ p across all 10 curves.",
  },
  {
    name: "Shor's algorithm",
    time: "O((log n)³)",
    memory: "~2,330+ logical qubits (256b)",
    model: "Fault-tolerant quantum",
    notes: "Breaks 256-bit and 384-bit curves in polynomial time once large error-corrected quantum computers exist—the primary reason the four internet canaries remain under daily watch.",
  },
];

interface AlgorithmsPageProps {
  onNavigateArena: (open36?: boolean) => void;
  onOpenHowItWorks: () => void;
}

export function AlgorithmsPage({
  onNavigateArena,
  onOpenHowItWorks,
}: AlgorithmsPageProps) {
  return (
    <main className="mx-auto w-full max-w-[1060px] flex-1 px-5 pt-8 sm:px-8 space-y-14">
      {/* Header */}
      <section className="space-y-5 border-b border-[#1B1414]/15 pb-8">
        <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
          <button
            type="button"
            onClick={() => onNavigateArena(false)}
            className="inline-flex items-center gap-1.5 text-[#5E504C] hover:text-[#6D2222] transition-colors cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Back to leaderboard</span>
          </button>

          <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-[#5E504C]">
            <a href="#ecdlp-tutorial" className="editorial-link text-[#6D2222]">
              Visual walkthrough
            </a>
            <a href="#algorithms" className="hover:text-[#1B1414]">
              Algorithm landscape
            </a>
            <a href="#parameters" className="hover:text-[#1B1414]">
              10-curve parameters
            </a>
            <button
              type="button"
              onClick={onOpenHowItWorks}
              className="hover:text-[#1B1414] cursor-pointer"
            >
              How the challenge works
            </button>
          </div>
        </div>

        <div className="max-w-[68ch] space-y-3">
          <h1 className="font-display text-3xl sm:text-5xl font-semibold uppercase tracking-[0.015em] text-[#1B1414] leading-[1.04]">
            ECDLP algorithms &amp; visual deep dive
          </h1>
          <p className="text-[15px] leading-relaxed text-[#5E504C]">
            Why multiplying a point on an elliptic curve is effortless while reversing it hits an exponential wall—plus a survey of classical and quantum discrete-log algorithms, from Pollard&apos;s rho to Shor&apos;s algorithm.
          </p>
        </div>
      </section>

      {/* Interactive 3-Stage Visual Tutorial */}
      <EcdlpTutorial onJumpToArena36={() => onNavigateArena(true)} />

      {/* Existing ECDLP Algorithms Survey */}
      <section id="algorithms" className="space-y-5 border-t border-[#1B1414]/15 pt-10">
        <div className="max-w-[66ch] space-y-1.5">
          <h2 className="font-display text-2xl font-semibold uppercase tracking-[0.02em] text-[#1B1414]">
            Existing algorithms for solving ECDLP
          </h2>
          <p className="text-sm text-[#5E504C]">
            On well-chosen prime-order curves, no classical sub-exponential algorithm (like number field sieve for RSA) is known—forcing attackers into generic square-root collision search.
          </p>
        </div>

        <div className="overflow-x-auto border-t border-[#1B1414]/15">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[#1B1414]/15 text-[11px] text-[#84736D]">
                <th className="py-2.5 pr-4 font-normal">Algorithm</th>
                <th className="py-2.5 px-3 font-normal">Time</th>
                <th className="py-2.5 px-3 font-normal">Memory</th>
                <th className="py-2.5 px-3 font-normal">Model</th>
                <th className="py-2.5 pl-3 font-normal">Relevance to ecdlp.live</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1B1414]/10">
              {ALGORITHMS.map((a) => (
                <tr key={a.name} className="align-top hover:bg-[#EBE3D5]/35">
                  <td className="py-3.5 pr-4 font-medium text-[#1B1414] whitespace-nowrap">
                    {a.name}
                  </td>
                  <td className="py-3.5 px-3 font-mono text-[#6D2222] whitespace-nowrap">
                    {a.time}
                  </td>
                  <td className="py-3.5 px-3 font-mono text-[#5E504C] whitespace-nowrap">
                    {a.memory}
                  </td>
                  <td className="py-3.5 px-3 text-[#84736D] whitespace-nowrap">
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
          <span>Inspect our Montgomery-batched Pollard&apos;s rho solver:</span>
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

      {/* Complete 10-Curve Ladder & Parameters */}
      <section id="parameters" className="space-y-4 border-t border-[#1B1414]/15 pt-10">
        <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[#1B1414]/20 pb-2.5">
          <h2 className="text-xs font-medium uppercase tracking-[0.04em] text-[#5E504C]">
            Complete 10-curve security ladder &amp; NUMS constants
          </h2>
          <span className="font-mono text-[11px] text-[#84736D]">
            drand quicknet chain {DRAND_QUICKNET.chainHash.slice(0, 14)}…
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[#1B1414]/15 text-[11px] text-[#84736D]">
                <th className="py-2 pr-3 font-normal">Curve</th>
                <th className="py-2 px-3 font-normal">Bits</th>
                <th className="py-2 px-3 font-normal">Expected strength</th>
                <th className="py-2 px-3 font-normal">Verifier</th>
                <th className="py-2 pl-3 font-normal">Parameters / Standard</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1B1414]/10">
              {ALL_CURVES.map((c) => {
                const custom =
                  c.id === "ecdlp-36" ||
                  c.id === "ecdlp-52" ||
                  c.id === "ecdlp-64" ||
                  c.id === "secp112r1" ||
                  c.id === "p160" ||
                  c.id === "p192"
                    ? SMALL_AND_112_PARAMS[c.id]
                    : null;
                return (
                  <tr
                    key={c.id}
                    style={{ borderLeftColor: CURVE_PRESENTATION[c.id].accent }}
                    className="border-l-[3px] hover:bg-[#EBE3D5]/40"
                  >
                    <td className="py-3 pl-2.5 pr-3 whitespace-nowrap">
                      <div className="font-mono font-semibold text-[#1B1414]">
                        {CURVE_PRESENTATION[c.id].curveName}
                      </div>
                      <div className="text-[11px] text-[#84736D]">
                        {CURVE_PRESENTATION[c.id].useCase}
                      </div>
                    </td>
                    <td className="py-3 px-3 font-mono text-[#5E504C] tabular whitespace-nowrap">
                      {c.bits}
                    </td>
                    <td className="py-3 px-3 font-mono text-[#6D2222] tabular whitespace-nowrap">
                      {c.expectedRhoOps}
                    </td>
                    <td className="py-3 px-3 font-mono text-[#5E504C] whitespace-nowrap">
                      {c.sigScheme} · {c.webcryptoNative ? "WebCrypto" : "Rust/WASM"}
                    </td>
                    <td className="py-3 pl-3 font-mono text-[11px] text-[#5E504C]">
                      {custom ? (
                        <span>
                          p=0x{custom.p.toString(16)}, a=p−3, b=0x{custom.b.toString(16)}, n=0x
                          {custom.n.toString(16)}
                        </span>
                      ) : (
                        <span>{c.alias} — {c.usageNote}</span>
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
