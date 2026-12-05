import {
  ArrowLeft,
  CheckCircle2,
  Cpu,
  Database,
  ExternalLink,
  KeyRound,
  Lock,
  Radio,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { EcdlpTutorial } from "@/components/EcdlpTutorial";
import { ALL_CURVES, DRAND_QUICKNET, SMALL_AND_112_PARAMS } from "@worker/curves";

const REPO_BLOB = "https://github.com/grittygrease/ecdlp.live/blob/main";

interface ComponentCard {
  id: string;
  title: string;
  icon: typeof Radio;
  primitive: string;
  files: { label: string; path: string }[];
  mechanism: string;
  guarantees: string[];
}

const COMPONENTS: ComponentCard[] = [
  {
    id: "drand",
    title: "Unpredictable Daily Entropy (drand quicknet)",
    icon: Radio,
    primitive: "BLS12-381 Threshold Signatures · bls-unchained-g1-rfc9380",
    files: [
      { label: "worker/src/curves.ts", path: "worker/src/curves.ts" },
      { label: "worker/src/crypto.ts", path: "worker/src/crypto.ts" },
      { label: "web/src/lib/crypto.ts", path: "web/src/lib/crypto.ts" },
    ],
    mechanism:
      "Every UTC midnight (00:00:00 UTC) maps deterministically to the first League of Entropy quicknet round emitted at or after midnight: round = ceil((midnight_utc - 1692803367) / 3) + 1. Both the visitor's browser and the Cloudflare Worker independently verify SHA-256(sig) == randomness and the RFC 9380 pairing e(σ, g₂) = e(H_G1(SHA-256(be_u64(round))), PK_G2) against the pinned 96-byte group public key.",
    guarantees: [
      "Pre-release unpredictability: neither competitors nor the site operator can precompute a single discrete-log step before 00:00:00 UTC.",
      "Publicly verifiable timestamps: each round has an exact immutable release time, allowing multi-day breaks on secp112r1 or 256-bit curves to be scored accurately without midnight resets invalidating work.",
      "Zero server trust on beacon authenticity: browsers fetch and verify the BLS12-381 pairing directly against League of Entropy endpoints.",
    ],
  },
  {
    id: "nums",
    title: "Nothing-Up-My-Sleeve (NUMS) Key Derivation",
    icon: KeyRound,
    primitive: "SHA-512 Try-and-Increment Hash-to-Point + Ed25519 Cofactor Clearing",
    files: [
      { label: "crates/ecdlp-core/src/keygen.rs", path: "crates/ecdlp-core/src/keygen.rs" },
      { label: "worker/src/crypto.ts", path: "worker/src/crypto.ts" },
    ],
    mechanism:
      "For counter = 0, 1, 2, …, we hash SHA-512(\"ecdlp.live:v1:keygen:\" || curve_id || \":\" || round || \":\" || randomness_32B || \":\" || be_u32(counter)). Short-Weierstrass curves (all prime-order with p ≡ 3 mod 4, h = 1) mask the leading bytes, reject x ≥ p to eliminate modular bias, test quadratic residuosity via rhs^((p+1)/4), and pick canonical even y. Ed25519 decompresses the candidate y-coordinate and multiplies by cofactor 8 (Q = [8]P) to land strictly in the prime-order subgroup, also publishing the birational X25519 Montgomery u-coordinate (1 + y)/(1 − y).",
    guarantees: [
      "No private key is ever generated, stored, or known by anyone — eliminating insider cheating and key-leak risk.",
      "Every published target Q is provably in the prime-order subgroup (never small-subgroup or identity), guaranteeing a unique discrete log d ∈ [1, n − 1].",
      "The winning try-and-increment counter is surfaced in the UI so any researcher can reproduce Q in a few lines of Python or Rust.",
    ],
  },
  {
    id: "zkproof",
    title: "Zero-Knowledge, Front-Run-Resistant Break Proofs",
    icon: Lock,
    primitive: "Handle-Bound ECDSA-SHA256 / ECDSA-SHA384 / RFC 8032 Ed25519",
    files: [
      { label: "crates/ecdlp-core/src/curves.rs", path: "crates/ecdlp-core/src/curves.rs" },
      { label: "crates/ecdlp-core/src/verify.rs", path: "crates/ecdlp-core/src/verify.rs" },
    ],
    mechanism:
      "Competitors never transmit the recovered private scalar d. Instead, they sign the canonical UTF-8 payload \"ecdlp.live|v1|<curve_id>|<round>|<handle>\" (with handle strictly constrained to Twitter/X username rules ^[A-Za-z0-9_]{1,15}$ to prevent injection across SQL, HTML, log, and shell boundaries). On Ed25519, recovering the scalar a such that Q = [a]B suffices to emit a standard RFC 8032 signature verifiable by WebCrypto without needing a 32-byte seed preimage.",
    guarantees: [
      "Front-running immunity: a network observer or malicious proxy intercepting POST /api/submissions cannot swap the handle without re-solving ECDLP.",
      "Zero answer leakage: publishing the signature in the public ledger proves knowledge of d without exposing d, letting multiple competitors race for 2nd and 3rd place on the same daily target.",
      "Domain & replay separation: curve ID, drand round, protocol version, and domain are bound inside every signed message.",
    ],
  },
  {
    id: "dualverify",
    title: "Dual-Engine Verification (WebCrypto + Rust/WASM + Edge Parity)",
    icon: Cpu,
    primitive: "SubtleCrypto (P-256, P-384, Ed25519) + Rust/WASM + Worker Re-Verification",
    files: [
      { label: "crates/ecdlp-wasm/src/lib.rs", path: "crates/ecdlp-wasm/src/lib.rs" },
      { label: "web/src/lib/crypto.ts", path: "web/src/lib/crypto.ts" },
      { label: "worker/src/crypto.test.ts", path: "worker/src/crypto.test.ts" },
    ],
    mechanism:
      "Local \"Check signature\" uses browser-native WebCrypto SubtleCrypto for P-256, P-384, and Ed25519, and compiled Rust→WASM (ecdlp-wasm) for secp256k1, NIST P-192, secp112r1, and the 36/52/64-bit ladder. When submitting, the Cloudflare Worker never trusts the client check: it independently verifies the drand beacon, re-derives Q, and re-verifies the signature server-side. Automated Vitest parity tests assert byte-for-byte key and signature agreement between Rust/WASM and TypeScript across all 9 curves.",
    guarantees: [
      "No client-side spoofing: bypassing the browser Check button cannot inject an invalid signature into Cloudflare D1.",
      "Mutual auditability: every leaderboard row exposes a \"Re-verify\" button so any visitor can re-check every historical claim right in their browser.",
    ],
  },
  {
    id: "ladder",
    title: "Non-Anomalous Prime-Order Curve Ladder & Canary Roster",
    icon: ShieldCheck,
    primitive: "Rigid NUMS Curves (36/52/64-bit) + secp112r1 + NIST P-192 + Production Canaries",
    files: [
      { label: "crates/ecdlp-core/src/small_curve.rs", path: "crates/ecdlp-core/src/small_curve.rs" },
      { label: "crates/ecdlp-core/src/secp112.rs", path: "crates/ecdlp-core/src/secp112.rs" },
      { label: "crates/ecdlp-core/src/p192.rs", path: "crates/ecdlp-core/src/p192.rs" },
      { label: "crates/ecdlp-core/src/rho.rs", path: "crates/ecdlp-core/src/rho.rs" },
    ],
    mechanism:
      "The playable ladder curves (ecdlp-36, ecdlp-52, ecdlp-64) are constructed without hidden choices: largest prime p < 2^k with p ≡ 3 (mod 4), NIST coefficient a = p − 3, smallest positive integer b yielding a k-bit prime group order n ≠ p, and smallest valid x ≥ 1 with even y as generator G. All 36/52/64-bit solver engines share exact 64-bit Montgomery-batched distinguished-point Pollard's rho.",
    guarantees: [
      "No Pohlig-Hellman shortcut: prime group order n forces generic O(√n) collision complexity.",
      "No Smart's attack: n ≠ p ensures none of the curves are anomalous.",
      "Honest difficulty calibration: 36-bit solves in <1s in browser WASM, 52-bit tests native CPU optimization, 64-bit challenges multi-core/GPU rigs, while secp256k1, P-256, Ed25519/X25519, and P-384 serve as live public break canaries.",
    ],
  },
  {
    id: "ledger",
    title: "Authoritative Edge Timekeeping & D1 Proof Ledger",
    icon: Database,
    primitive: "Cloudflare Workers + D1 SQLite Prepared Statements",
    files: [
      { label: "worker/src/index.ts", path: "worker/src/index.ts" },
      { label: "migrations/0001_init.sql", path: "migrations/0001_init.sql" },
    ],
    mechanism:
      "Upon cryptographic verification, the Cloudflare Worker records verified_at_ms = Date.now() and computes elapsed score strictly as solve_ms = verified_at_ms - beacon_time_sec * 1000. A UNIQUE (curve_id, round, handle) index prevents duplicate leaderboard stuffing, and verified beacons are cached in D1 keyed by round.",
    guarantees: [
      "Client clock manipulation cannot backdate solve times.",
      "Stored proof tuples (curve_id, round, public_key_hex, handle, signature_hex) are completely self-contained and remain verifiable offline indefinitely.",
    ],
  },
];

interface ArchitecturePageProps {
  onNavigateArena: (selectCurve36?: boolean) => void;
}

export function ArchitecturePage({ onNavigateArena }: ArchitecturePageProps) {
  return (
    <main className="mx-auto w-full max-w-[1360px] flex-1 px-4 pt-6 sm:px-6 lg:px-8 space-y-8">
      {/* Top title & quick section navigation */}
      <section className="border-b border-[#232B27] pb-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Button variant="outline" size="sm" onClick={() => onNavigateArena(false)}>
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Back to Arena</span>
          </Button>

          <nav aria-label="Architecture sections" className="flex flex-wrap items-center gap-2 font-mono text-xs">
            <a
              href="#pipeline"
              className="rounded-[2px] border border-[#232B27] bg-[#0D100F] px-2.5 py-1 text-[#9CA9A0] hover:border-[#36423C] hover:text-[#EEF2ED]"
            >
              Pipeline
            </a>
            <a
              href="#ecdlp-tutorial"
              className="rounded-[2px] border border-[#B8FF00]/40 bg-[#B8FF00]/10 px-2.5 py-1 text-[#B8FF00] hover:bg-[#B8FF00]/15"
            >
              Visual ECDLP Tutorial
            </a>
            <a
              href="#components"
              className="rounded-[2px] border border-[#232B27] bg-[#0D100F] px-2.5 py-1 text-[#9CA9A0] hover:border-[#36423C] hover:text-[#EEF2ED]"
            >
              Component Guarantees
            </a>
            <a
              href="#trust-model"
              className="rounded-[2px] border border-[#232B27] bg-[#0D100F] px-2.5 py-1 text-[#9CA9A0] hover:border-[#36423C] hover:text-[#EEF2ED]"
            >
              Threat Model
            </a>
          </nav>
        </div>

        <div className="max-w-[72ch] space-y-2">
          <h1 className="text-2xl sm:text-3xl font-bold tracking-[-0.03em] text-[#EEF2ED]">
            Cryptographic Architecture &amp; ECDLP Visual Guide
          </h1>
          <p className="text-sm leading-relaxed text-[#9CA9A0]">
            How <code className="font-mono text-xs text-[#EEF2ED]">ecdlp.live</code> generates uncheatable daily elliptic curve challenges without ever touching a private key, verifies break proofs in zero knowledge across WebCrypto and Rust/WASM, and scores real-world ECDLP solvers — followed by an interactive visual walkthrough of elliptic curve discrete logarithms.
          </p>
        </div>
      </section>

      {/* End-to-End Verification Pipeline Diagram */}
      <section
        id="pipeline"
        className="rounded-[4px] border border-[#232B27] bg-[#0D100F] p-5 space-y-4"
      >
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-base font-semibold text-[#EEF2ED]">
            End-to-End Verification Pipeline
          </h2>
          <span className="font-mono text-xs text-[#69776E]">
            Every arrow is independently reproducible by any client
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-5 gap-2.5">
          {[
            {
              step: "1 · Beacon",
              title: "drand quicknet",
              detail: "00:00 UTC round · BLS12-381 G1/G2 pairing verified in browser & Worker",
              accent: "#B8FF00",
            },
            {
              step: "2 · Keygen",
              title: "NUMS SHA-512 → Q",
              detail: "Try-and-increment Hash-to-Point · cofactor cleared · private key d never exists",
              accent: "#EEF2ED",
            },
            {
              step: "3 · Attack",
              title: "Recover d locally",
              detail: "Browser WASM Pollard's rho (36b) or native Rust/GPU solver (52b–384b)",
              accent: "#F5A623",
            },
            {
              step: "4 · Proof",
              title: "Sign handle payload",
              detail: "ecdlp.live|v1|curve|round|handle · proves d without revealing d",
              accent: "#38BDF8",
            },
            {
              step: "5 · Ledger",
              title: "Check → Submit → Audit",
              detail: "WebCrypto / WASM check, Worker re-verification, D1 record, public Re-verify",
              accent: "#B8FF00",
            },
          ].map((node) => (
            <div
              key={node.step}
              className="rounded-[4px] border border-[#232B27] bg-[#070809] p-3.5 flex flex-col justify-between gap-2"
            >
              <div className="space-y-1">
                <div
                  className="font-mono text-[11px] font-semibold"
                  style={{ color: node.accent }}
                >
                  {node.step}
                </div>
                <div className="text-sm font-semibold text-[#EEF2ED]">{node.title}</div>
              </div>
              <p className="text-xs leading-relaxed text-[#9CA9A0]">{node.detail}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Interactive Visual ECDLP Tutorial */}
      <EcdlpTutorial onJumpToArena36={() => onNavigateArena(true)} />

      {/* 6 Cryptographic Components & Guarantees */}
      <section id="components" className="space-y-4">
        <div className="max-w-[70ch] space-y-1">
          <h2 className="text-lg font-semibold tracking-[-0.02em] text-[#EEF2ED]">
            Scoreboard Components &amp; Cryptographic Guarantees
          </h2>
          <p className="text-sm text-[#9CA9A0]">
            Each component below links directly to the production implementation in{" "}
            <a
              href="https://github.com/grittygrease/ecdlp.live"
              target="_blank"
              rel="noreferrer"
              className="font-mono text-xs text-[#B8FF00] underline underline-offset-4"
            >
              grittygrease/ecdlp.live
            </a>{" "}
            and enumerates the concrete properties it enforces.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {COMPONENTS.map((comp) => {
            const Icon = comp.icon;
            return (
              <article
                key={comp.id}
                className="rounded-[4px] border border-[#232B27] bg-[#0D100F] p-5 flex flex-col justify-between gap-4"
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="inline-flex h-8 w-8 items-center justify-center rounded-[4px] border border-[#232B27] bg-[#070809] text-[#B8FF00] shrink-0">
                        <Icon className="h-4 w-4" />
                      </span>
                      <div className="min-w-0">
                        <h3 className="text-sm font-semibold text-[#EEF2ED]">
                          {comp.title}
                        </h3>
                        <div className="font-mono text-[11px] text-[#69776E] truncate">
                          {comp.primitive}
                        </div>
                      </div>
                    </div>
                  </div>

                  <p className="text-xs leading-relaxed text-[#9CA9A0]">{comp.mechanism}</p>

                  <div className="rounded-[2px] border border-[#1E2521] bg-[#070809] p-3 space-y-2">
                    <div className="font-mono text-[10px] font-semibold text-[#B8FF00]">
                      GUARANTEES
                    </div>
                    <ul className="space-y-1.5 text-xs text-[#EEF2ED]">
                      {comp.guarantees.map((g, idx) => (
                        <li key={idx} className="flex items-start gap-2 leading-relaxed">
                          <CheckCircle2 className="h-3.5 w-3.5 text-[#B8FF00] shrink-0 mt-0.5" />
                          <span>{g}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>

                {/* Source file references */}
                <div className="flex flex-wrap items-center gap-1.5 border-t border-[#1D2420] pt-3">
                  <span className="font-mono text-[10px] text-[#69776E] mr-1">SOURCE:</span>
                  {comp.files.map((f) => (
                    <a
                      key={f.path}
                      href={`${REPO_BLOB}/${f.path}`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 rounded-[2px] border border-[#232B27] bg-[#070809] px-2 py-0.5 font-mono text-[11px] text-[#9CA9A0] hover:border-[#36423C] hover:text-[#EEF2ED]"
                    >
                      <span>{f.label}</span>
                      <ExternalLink className="h-2.5 w-2.5 shrink-0" />
                    </a>
                  ))}
                </div>
              </article>
            );
          })}
        </div>
      </section>

      {/* Complete Curve Parameter & Complexity Reference Table */}
      <section className="rounded-[4px] border border-[#232B27] bg-[#0D100F] overflow-hidden">
        <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[#232B27] px-5 py-3.5">
          <h2 className="text-sm font-semibold text-[#EEF2ED]">
            Complete 9-Curve Security Ladder &amp; NUMS Constants
          </h2>
          <span className="font-mono text-[11px] text-[#69776E]">
            drand quicknet chain {DRAND_QUICKNET.chainHash.slice(0, 16)}…
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[#232B27] bg-[#0A0C0B] font-mono text-[11px] text-[#69776E]">
                <th className="py-2.5 pl-5 pr-3 font-medium">CURVE</th>
                <th className="py-2.5 px-3 font-medium">BITS</th>
                <th className="py-2.5 px-3 font-medium">EXPECTED RHO OPS</th>
                <th className="py-2.5 px-3 font-medium">SIGNATURE &amp; VERIFIER</th>
                <th className="py-2.5 pl-3 pr-5 font-medium">PARAMETERS / STANDARD</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1D2420]">
              {ALL_CURVES.map((c) => {
                const custom =
                  c.id === "ecdlp-36" ||
                  c.id === "ecdlp-52" ||
                  c.id === "ecdlp-64" ||
                  c.id === "secp112r1" ||
                  c.id === "p192"
                    ? SMALL_AND_112_PARAMS[c.id]
                    : null;
                return (
                  <tr key={c.id} className="hover:bg-[#131815]">
                    <td className="py-3 pl-5 pr-3 font-mono font-semibold text-[#EEF2ED] whitespace-nowrap">
                      {c.displayName}
                    </td>
                    <td className="py-3 px-3 font-mono text-[#9CA9A0] tabular whitespace-nowrap">
                      {c.bits}
                    </td>
                    <td className="py-3 px-3 font-mono text-[#B8FF00] tabular whitespace-nowrap">
                      {c.expectedRhoOps}
                    </td>
                    <td className="py-3 px-3 font-mono text-[#9CA9A0] whitespace-nowrap">
                      {c.sigScheme} · {c.webcryptoNative ? "WebCrypto" : "Rust/WASM"}
                    </td>
                    <td className="py-3 pl-3 pr-5 font-mono text-[11px] text-[#9CA9A0]">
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

      {/* Honest Threat Model & Trust Boundaries */}
      <section
        id="trust-model"
        className="rounded-[4px] border border-[#232B27] bg-[#0D100F] p-5 space-y-4"
      >
        <div className="max-w-[70ch] space-y-1">
          <h2 className="text-base font-semibold text-[#EEF2ED]">
            Threat Model &amp; Honest Trust Boundaries
          </h2>
          <p className="text-xs text-[#9CA9A0]">
            Good cryptographic engineering separates mathematical guarantees from operational trust assumptions.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="rounded-[4px] border border-[#232B27] bg-[#070809] p-4 space-y-2.5">
            <div className="flex items-center gap-2 text-xs font-semibold text-[#B8FF00]">
              <ShieldCheck className="h-4 w-4 shrink-0" />
              <span>Mathematically Enforced (Zero Operator Trust)</span>
            </div>
            <ul className="space-y-2 text-xs text-[#9CA9A0] leading-relaxed">
              <li>
                <strong className="text-[#EEF2ED]">No trapdoor keys:</strong> Anyone can re-verify the BLS12-381 drand beacon and re-run SHA-512 try-and-increment to confirm Q was not generated from a secret scalar.
              </li>
              <li>
                <strong className="text-[#EEF2ED]">No fake solves:</strong> Every row in the Verified Proof Ledger carries a raw signature that visitors can cryptographically re-verify in their own browser.
              </li>
              <li>
                <strong className="text-[#EEF2ED]">No submission theft:</strong> Binding the competitor handle inside the signed payload prevents MITM or operator handle-swapping.
              </li>
            </ul>
          </div>

          <div className="rounded-[4px] border border-[#232B27] bg-[#070809] p-4 space-y-2.5">
            <div className="flex items-center gap-2 text-xs font-semibold text-[#F5A623]">
              <ShieldAlert className="h-4 w-4 shrink-0" />
              <span>Operational Assumptions (Explicitly Scoped)</span>
            </div>
            <ul className="space-y-2 text-xs text-[#9CA9A0] leading-relaxed">
              <li>
                <strong className="text-[#EEF2ED]">Server wall-clock latency:</strong> Solve durations rely on Cloudflare Worker receive time (<code className="font-mono text-[#EEF2ED]">Date.now()</code>). For historic 256-bit breaks, solvers can independently timestamp their signed payload on a public transparency log or blockchain as well.
              </li>
              <li>
                <strong className="text-[#EEF2ED]">Handle Sybil resistance:</strong> Handles are self-asserted without OAuth walls by design. Uniqueness is enforced per <code className="font-mono text-[#EEF2ED]">(curve, round, handle)</code>.
              </li>
              <li>
                <strong className="text-[#EEF2ED]">drand liveness &amp; threshold honesty:</strong> Daily unpredictability assumes the League of Entropy quicknet threshold remains uncompromised prior to each 00:00 UTC emission.
              </li>
            </ul>
          </div>
        </div>
      </section>
    </main>
  );
}
