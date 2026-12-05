import { ArrowLeft, ArrowRight, CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DRAND_QUICKNET } from "@worker/curves";

interface HowItWorksPageProps {
  onNavigateArena: (open36?: boolean) => void;
  onOpenAlgorithms: () => void;
  onOpenHallOfFame: () => void;
  onOpenProtocol: () => void;
}

const STEPS = [
  {
    num: "01",
    title: "A unique challenge is published every day",
    body: "At 00:00:00 UTC each day, ecdlp.live publishes ten fresh candidate elliptic-curve points—one for every curve on the site, from a 36-bit browser warm-up through SEC 2 P-160 and NIST P-192 up to Bitcoin's secp256k1 and NIST P-384. Because every day generates brand-new targets, work done yesterday cannot be recycled for tomorrow's challenge.",
  },
  {
    num: "02",
    title: "Entropy comes from drand, not from us",
    body: "Each daily challenge is seeded by the League of Entropy's drand quicknet randomness beacon—a decentralized threshold network operated by independent organizations around the world. Every node contributes entropy and signs the round using BLS12-381, which your browser verifies live. Neither competitors nor the operator of ecdlp.live can predict or bias tomorrow's seed.",
  },
  {
    num: "03",
    title: "Hash-to-curve picks a random point with no private key",
    body: "Starting from that daily drand seed, we run deterministic SHA-512 try-and-increment hashing directly onto each elliptic curve until we land on a valid public point Q in the prime-order subgroup. No private key is ever generated, stored, or known by anyone—making trapdoors or insider leaks mathematically impossible.",
  },
  {
    num: "04",
    title: "Solving the Discrete Log Problem finds the private key",
    body: "On an elliptic curve, multiplying a fixed base point G by a secret number d to obtain Q = [d]G takes microseconds. Reversing Q back to discover d is the Elliptic Curve Discrete Logarithm Problem (ECDLP). Whoever recovers that secret scalar d for today's candidate point has literally discovered its private key.",
  },
  {
    num: "05",
    title: "First valid signature wins the day—and enters the Hall of Fame",
    body: "To prove you found d without revealing it to everyone else, you sign a canonical identifier string containing your handle (ecdlp.live|v1|<curve>|<round>|<handle>). Because the signature binds your handle, nobody can steal your submission in transit. The first competitor to submit a verified signature wins that day, and we preserve the fastest winners for every curve in the Hall of Fame.",
  },
];

export function HowItWorksPage({
  onNavigateArena,
  onOpenAlgorithms,
  onOpenHallOfFame,
  onOpenProtocol,
}: HowItWorksPageProps) {
  return (
    <main className="mx-auto w-full max-w-[860px] flex-1 px-5 pt-8 sm:px-8 space-y-12">
      {/* Intro */}
      <section className="space-y-5 border-b border-[#1B1414]/15 pb-8">
        <button
          type="button"
          onClick={() => onNavigateArena(false)}
          className="inline-flex items-center gap-1.5 text-xs text-[#5E504C] hover:text-[#6D2222] transition-colors cursor-pointer"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Back to leaderboard</span>
        </button>

        <div className="space-y-3">
          <h1 className="font-display text-3xl sm:text-5xl font-semibold uppercase tracking-[0.015em] text-[#1B1414] leading-[1.03]">
            How the daily challenge works
          </h1>
          <p className="text-[15px] leading-relaxed text-[#5E504C] max-w-[60ch]">
            Every midnight UTC, public randomness generates a fresh set of elliptic curve locks that nobody holds the keys to. Break a lock, sign your name with the recovered private key, and claim the day.
          </p>
        </div>
      </section>

      {/* Succinct 5-step daily loop */}
      <section aria-label="Challenge lifecycle" className="divide-y divide-[#1B1414]/12 border-b border-[#1B1414]/12">
        {STEPS.map((s) => (
          <article
            key={s.num}
            className="grid grid-cols-1 sm:grid-cols-[56px_minmax(0,1fr)] gap-2 sm:gap-6 py-6"
          >
            <div className="font-mono text-xs text-[#6D2222] pt-1 tabular">{s.num}</div>
            <div className="space-y-2">
              <h2 className="text-base sm:text-lg font-medium text-[#1B1414]">
                {s.title}
              </h2>
              <p className="text-sm leading-relaxed text-[#5E504C]">{s.body}</p>
            </div>
          </article>
        ))}
      </section>

      {/* Exact signed format + quick guarantees */}
      <section className="grid grid-cols-1 md:grid-cols-2 gap-10 border-b border-[#1B1414]/12 pb-10">
        <div className="space-y-3">
          <h2 className="text-xs font-medium uppercase tracking-[0.04em] text-[#5E504C]">
            What the design guarantees
          </h2>
          <ul className="space-y-2.5 text-xs leading-relaxed text-[#5E504C]">
            <li className="flex items-start gap-2">
              <CheckCircle2 className="h-3.5 w-3.5 text-[#27543E] shrink-0 mt-0.5" />
              <span>
                <strong className="text-[#1B1414]">No insider keys:</strong> Candidate points come strictly from hashing public <code className="font-mono text-[#1B1414]">drand</code> outputs onto the curve.
              </span>
            </li>
            <li className="flex items-start gap-2">
              <CheckCircle2 className="h-3.5 w-3.5 text-[#27543E] shrink-0 mt-0.5" />
              <span>
                <strong className="text-[#1B1414]">Zero answer leakage:</strong> Only your handle-bound signature is published—never the recovered scalar <code className="font-mono text-[#1B1414]">d</code>.
              </span>
            </li>
            <li className="flex items-start gap-2">
              <CheckCircle2 className="h-3.5 w-3.5 text-[#27543E] shrink-0 mt-0.5" />
              <span>
                <strong className="text-[#1B1414]">Non-malleable deterministic proofs:</strong> Solvers sign via IETF <strong className="text-[#1B1414]">RFC 6979</strong> (ECDSA) and <strong className="text-[#1B1414]">RFC 8032</strong> (Ed25519), while verifiers enforce strict low-<em>s</em>, fixed-width <code className="font-mono text-[#1B1414]">r||s</code>, and canonical Ed25519 <code className="font-mono text-[#1B1414]">S &lt; L</code>.
              </span>
            </li>
            <li className="flex items-start gap-2">
              <CheckCircle2 className="h-3.5 w-3.5 text-[#27543E] shrink-0 mt-0.5" />
              <span>
                <strong className="text-[#1B1414]">Offline verifiable forever:</strong> Every recorded break includes a self-contained JSON verification bundle and browser re-check.
              </span>
            </li>
          </ul>
        </div>

        <div className="space-y-3">
          <h2 className="text-xs font-medium uppercase tracking-[0.04em] text-[#5E504C]">
            Daily anchor &amp; proof format
          </h2>
          <pre className="rounded-[3px] border border-[#1B1414]/12 bg-[#FAF7F1] p-3.5 font-mono text-[11px] leading-relaxed text-[#1B1414] overflow-x-auto">
{`drand chain : ${DRAND_QUICKNET.chainHash.slice(0, 20)}…
hash-to-pt  : SHA-512("ecdlp.live:v1:keygen:"
                || curve || ":" || round || ":"
                || randomness || ":" || counter)
signed text : ecdlp.live|v1|<curve>|<round>|<handle>`}
          </pre>
          <button
            type="button"
            onClick={onOpenProtocol}
            className="editorial-link text-xs text-[#6D2222] cursor-pointer"
          >
            Inspect full protocol specification &amp; REST API
          </button>
        </div>
      </section>

      {/* Clear Next Steps: Separate Algorithms Deep Dive, Hall of Fame, or Play */}
      <section className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
          <button
            type="button"
            onClick={onOpenAlgorithms}
            className="editorial-link inline-flex items-center gap-1.5 text-[#6D2222] font-medium cursor-pointer"
          >
            <span>Deep dive: ECDLP algorithms &amp; Pollard&apos;s rho</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onOpenHallOfFame}
            className="editorial-link text-[#5E504C] cursor-pointer"
          >
            View the Hall of Fame
          </button>
        </div>

        <Button variant="primary" size="md" onClick={() => onNavigateArena(true)}>
          <span>Crack today&apos;s 36-bit lock</span>
          <ArrowRight className="h-3.5 w-3.5" />
        </Button>
      </section>
    </main>
  );
}
