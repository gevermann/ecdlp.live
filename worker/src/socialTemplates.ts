import { ALL_CURVES, formatWorkAscii, getCurveMeta, type CurveId } from "./curves";
import { formatExactDurationMs } from "./durationFormat";
import { formatNotifyDurationMs } from "./notify";
import { SOLVER_LINKS, lookupSolverLinks, type SolverLinkRegistry } from "./solverLinks";

export interface HistoricalBenchmarkContext {
  /** Concise historical comparison sentence for first-ever or major record breaks */
  benchmarkNote: string;
  /** Compact comparison clause for tighter 280-char templates */
  shortBenchmark: string;
  /** Real-world systems affected (for production canary curves) */
  productionScope?: string;
}

/**
 * Cryptographic context & historical literature benchmarks for significant curves.
 * Used to ground tweets on big breaks against real historical records and expected work.
 */
export const CURVE_HISTORICAL_BENCHMARKS: Partial<Record<CurveId, HistoricalBenchmarkContext>> = {
  "ecdlp-96": {
    benchmarkNote: "At 2^48 expected rho ops, a 96-bit prime curve sits firmly in multi-GPU cluster territory.",
    shortBenchmark: "2^48 ops, multi-GPU territory",
  },
  "eccp-109": {
    benchmarkNote: "Certicom's 1997 ECCp-109 challenge took 549 days across ~10,000 volunteers' PCs in 2002.",
    shortBenchmark: "2002 record: 549 days on ~10,000 PCs",
  },
  secp112r1: {
    benchmarkNote: "EPFL and Microsoft Research's 2009 secp112r1 record took ~6 months (3.5 months continuous) on 200 PS3s.",
    shortBenchmark: "2009 EPFL/MSR record: ~6 months on 200 PS3s",
  },
  curve125: {
    benchmarkNote: "Curve125 (~2^61 ops, p = 2^125 - 9, A = 163634) is ~45x harder than secp112r1 and marks the first Montgomery/Edwards stepping stone past the 2009 record.",
    shortBenchmark: "2^61 ops (~45x secp112r1, Montgomery/Edwards NUMS)",
  },
  "eccp-131": {
    benchmarkNote: "Certicom's 1997 ECCp-131 Level I challenge (~2^65 ops, ~545x harder than secp112r1) has never been broken in public literature.",
    shortBenchmark: "Certicom 1997 ECCp-131 (2^65 ops, never broken publicly)",
  },
  secp144k1: {
    benchmarkNote: "secp144k1 (~2^71 ops with GLV endomorphism, y^2 = x^3 + 7 over p = 2^144 - 1869) sits ~38,000x past secp112r1 and has never been broken publicly.",
    shortBenchmark: "2^71 GLV ops (y^2 = x^3 + 7 Koblitz, never broken)",
  },
  p160: {
    benchmarkNote: "At 2^80 ops (~16.8M x harder than secp112r1), P-160 sits far beyond public classical hardware and has never been broken publicly.",
    shortBenchmark: "2^80 ops (~16.8M x secp112r1, never broken publicly)",
  },
  p192: {
    benchmarkNote: "Retired NIST P-192 (2^96 ops) has never been broken publicly and sits near BN254's exTNFS estimate.",
    shortBenchmark: "retired NIST P-192 (2^96 ops, never broken)",
  },
  "ss-68": {
    benchmarkNote: "Auxiliary supersingular k=2 curve (68-bit p, 60-bit prime subgroup, 136-bit F_{p^2}* target field, h=216) sitting at 2^30 ops between SS-52 and SS-128.",
    shortBenchmark: "68-bit p, 136-bit F_{p^2}* supersingular k=2 (2^30 ops)",
  },
  "ss-192": {
    benchmarkNote: "Direct rho on SS-192 would cost 2^95 ops, yet the Tate pairing drops it to ~2^42 NFS precomp in 384-bit F_{p^2}* plus fast daily descent.",
    shortBenchmark: "384-bit F_{p^2}* NFS (~2^42 precomp + daily descent)",
  },
  "ss-224": {
    benchmarkNote: "Direct rho on SS-224 would cost 2^111 ops, yet the Tate pairing drops it to ~2^46 NFS precomp in 448-bit F_{p^2}* plus fast daily descent.",
    shortBenchmark: "448-bit F_{p^2}* NFS (~2^46 precomp + daily descent)",
  },
  "bn-96": {
    benchmarkNote: "First solvable Barreto-Naehrig k=12 curve on the ladder (96-bit p/r, 1,141-bit F_{p^12}*): k=12 keeps ~2^47 GLV+neg G1 rho below ~2^62 target-field NFS.",
    shortBenchmark: "96-bit BN k=12 (~2^47 GLV+neg G1 rho vs ~2^62 GT NFS)",
  },
  "ss-256": {
    benchmarkNote: "Direct rho on SS-256 would cost 2^127 ops like secp256k1, yet the Tate pairing drops it to ~2^49 NFS precomp in 512-bit F_{p^2}* plus daily descent.",
    shortBenchmark: "512-bit F_{p^2}* NFS (~2^49 precomp + daily descent)",
  },
  "mnt4-126": {
    benchmarkNote: "First ordinary pairing curve on the ladder (MNT4 k=4, recursive SNARK family): 2^63 curve rho vs ~2^52 degree-4 NFS precomp in 503-bit F_{p^4}*.",
    shortBenchmark: "first ordinary k=4 curve, 503-bit F_{p^4}* NFS",
  },
  "mnt6-124": {
    benchmarkNote: "Prime-order MNT6 k=6 curve (h=1, CM D=19587, 124-bit p/r, 744-bit F_{p^6}*): 2^62 curve rho collapses to ~2^54 Special exTNFS via K_{3,7} + Phi_8 tower.",
    shortBenchmark: "prime-order k=6 MNT6, 744-bit F_{p^6}* exTNFS (~2^54)",
  },
  "ss-320": {
    benchmarkNote: "318-bit subgroup bigger than secp256k1, yet k=2 collapses it into 640-bit F_{p^2}* NFS (~2^55 precomp), past 2015's 595-bit F_{p^2} record.",
    shortBenchmark: "640-bit F_{p^2}* (~2^55 NFS), past 2015's 595-bit record",
  },
  "cp3-240": {
    benchmarkNote: "First ordinary k=3 Cocks-Pinch curve on the ladder (SHA-256 NUMS, D=7, non-special 240-bit prime): 2^59 curve rho vs ~2^57 general NFS in 720-bit F_{p^3}*.",
    shortBenchmark: "first k=3 Cocks-Pinch curve, 720-bit F_{p^3}* NFS",
  },
  "mnt6-159": {
    benchmarkNote: "First composite-degree k=6 MNT6 curve on the ladder (CM D=62003, h=3): 2^79 curve rho collapses to ~2^58 Special exTNFS in 954-bit F_{p^6}*.",
    shortBenchmark: "first composite k=6 MNT6 curve, 954-bit F_{p^6}* exTNFS",
  },
  "ss-384": {
    benchmarkNote: "Same 384-bit curve size as NIST P-384, yet k=2 collapses it into 768-bit F_{p^2}* NFS (~2^60 precomp) instead of 2^191 rho.",
    shortBenchmark: "384-bit size, 768-bit F_{p^2}* NFS (~2^60 precomp)",
  },
  "bls12-184": {
    benchmarkNote: "Mini-BLS12 k=12 curve (184-bit p, 124-bit r, 2,208-bit F_{p^12}*): G1 GLV Pollard's rho (~2^61 ops) bridges MNT6-159 (~2^58) and BN-128 (2^64).",
    shortBenchmark: "mini-BLS12 k=12, 124-bit G1 subgroup (~2^61 ops)",
  },
  "bn-128": {
    benchmarkNote: "With k=12 pushing the target field to 1,536 bits, 2^64 curve rho is the bottleneck again, 14 bits past 2017's 114-bit BN prime-field world record.",
    shortBenchmark: "2^64 curve rho, 14 bits past 2017's 114-bit BN record",
  },
  "ss-512": {
    benchmarkNote: "Supersingular k=2 at classic Boneh-Franklin / PBC Type-A scale (512-bit p, 510-bit subgroup, 1,024-bit F_{p^2}*): ~2^70 NFS baseline (~2^65 under Multi-Plane Shared-FB K_0).",
    shortBenchmark: "1,024-bit F_{p^2}* Boneh-Franklin / PBC Type-A scale (~2^70 NFS)",
  },
  "mnt4-298": {
    benchmarkNote: "MNT4-298 (retired libsnark recursive-SNARK curve, k=4, 1,192-bit F_{p^4}*) sits at ~2^75 target-field NFS work and has never been broken publicly.",
    shortBenchmark: "retired libsnark MNT4-298 (~2^75 F_{p^4}* NFS, never broken)",
  },
  "bls12-256": {
    benchmarkNote: "BLS12-256 (k=12, 256-bit p, 172-bit prime subgroup r, 3,070-bit F_{p^12}*) sits at ~2^85 G1 rho work (below ~2^100 GT exTNFS) as the final pairing stepping stone before BN254.",
    shortBenchmark: "BLS12-256 (~2^85 G1 rho, 3,070-bit F_{p^12}*, never broken)",
  },
  fourq: {
    benchmarkNote: "FourQ (~2^122.5 ops, Microsoft Research GF(p^2) twisted Edwards Q-curve over p = 2^127 - 1 with 4D GLV-GLS endomorphisms) targets the 128-bit security tier.",
    shortBenchmark: "FourQ GF(p^2) Q-curve (~2^122.5 ops, 4D GLV-GLS)",
    productionScope: "FourQ / SchnorrQ high-speed ECC implementations",
  },
  ed25519: {
    benchmarkNote: "Curve25519 / Ed25519 (~2^126 ops) secures SSH, Signal, WireGuard, and TLS key exchange.",
    shortBenchmark: "SSH, Signal, WireGuard, and TLS",
    productionScope: "SSH, Signal, WireGuard, and TLS",
  },
  secp256k1: {
    benchmarkNote: "secp256k1 (~2^128 ops) secures Bitcoin and Ethereum transaction signatures.",
    shortBenchmark: "Bitcoin and Ethereum",
    productionScope: "Bitcoin and Ethereum",
  },
  p256: {
    benchmarkNote: "NIST P-256 (~2^128 ops) secures HTTPS/TLS certificates, WebAuthn, and Passkeys.",
    shortBenchmark: "HTTPS/TLS, WebAuthn, and Passkeys",
    productionScope: "HTTPS/TLS, WebAuthn, and Passkeys",
  },
  brainpoolp256r1: {
    benchmarkNote: "BrainpoolP256r1 (~2^128 ops, RFC 5639 verifiable random prime) secures European eID, German BSI, and TLS 1.3.",
    shortBenchmark: "European eID, German BSI, and RFC 8734 TLS",
    productionScope: "European eID, German BSI, and RFC 8734 TLS",
  },
  p384: {
    benchmarkNote: "NIST P-384 (~2^192 ops) secures CNSA 1.0 and high-assurance TLS.",
    shortBenchmark: "high-assurance TLS and CNSA 1.0",
    productionScope: "high-assurance TLS and CNSA 1.0",
  },
  ed448: {
    benchmarkNote: "Ed448 / X448 (Curve448 Goldilocks, ~2^223 ops) secures TLS 1.3 and high-margin EdDSA/ECDH systems.",
    shortBenchmark: "TLS 1.3 and high-margin Ed448/X448",
    productionScope: "TLS 1.3 and high-margin Ed448/X448",
  },
  p521: {
    benchmarkNote: "NIST P-521 (secp521r1, Mersenne prime p = 2^521 - 1, ~2^261 ops) is the highest-margin curve on the ladder.",
    shortBenchmark: "high-assurance NIST P-521 PKI",
    productionScope: "high-assurance NIST P-521 PKI",
  },
  bn254: {
    benchmarkNote: "BN254 (~2^100 exTNFS in 3,044-bit F_{p^12}*) powers Ethereum EIP-196/197 and Groth16 zk-SNARKs (pairing-specific; distinct from secp256k1/TLS).",
    shortBenchmark: "Ethereum EIP-196/197 and Groth16 (pairing-specific)",
    productionScope: "Ethereum EIP-196/197 and Groth16 (pairing-specific, not secp256k1/TLS)",
  },
  "bls12-381": {
    benchmarkNote: "BLS12-381 (~2^124 Special exTNFS in 4,569-bit F_{p^12}*) secures Ethereum consensus, Zcash, and the very drand beacons powering ecdlp.live.",
    shortBenchmark: "drand quicknet, Ethereum consensus, and Zcash",
    productionScope: "drand quicknet, Ethereum consensus, and Zcash",
  },
  "bls24-509": {
    benchmarkNote: "BLS24-509 (k=24, 509-bit p, 409-bit r, 12,205-bit F_{p^24}*, ~2^185 Special exTNFS) targets the 192-bit high-assurance zk-SNARK security level.",
    shortBenchmark: "192-bit k=24 zk-SNARK pairing curve (12,205-bit F_{p^24}*)",
    productionScope: "192-bit k=24 zk-SNARK pairing protocols",
  },
};

export interface SubmissionTemplateVars {
  curveId: CurveId;
  curveName: string;
  bits: number;
  work: string;
  handle: string;
  solveStr: string;
  solveMs: number;
  computeNote: string;
  prevStr: string | null;
  prevMs: number | null;
  speedupLabel: string | null;
  savedStr: string | null;
  challengeLabel: string;
  prevPhrase: string;
  isPrevious: boolean;
  round: number;
  proofUrl: string;
  benchmark: HistoricalBenchmarkContext | null;
}

export interface DailyDropTemplateVars {
  label: string;
  challengeNum: number | null;
  round: number;
  curveCount: number;
  primeCount: number;
  pairingCount: number;
  hardestPrimeName: string;
  u6: string;
  u4: string;
  uShort: string;
  origin: string;
}

export interface UpcomingTemplateVars {
  label: string;
  countdown: string;
  round: number;
  curveCount: number;
  debutNote: string;
  u5: string;
  u3: string;
  origin: string;
}

export type TweetCandidateBuilder<T> = (v: T) => string[];

/**
 * Formats a solver's handle for X posts. Only handles with a reviewed entry in
 * `solverLinks.json` receive an `@mention` (using their mapped X username); unmapped
 * handles stay plain text so unrelated X accounts are never tagged.
 */
export function formatXHandleMention(
  handle: string,
  registry: SolverLinkRegistry = SOLVER_LINKS
): string {
  const clean = handle.trim().replace(/^@+/, "");
  if (clean.length === 0) return "";
  const links = lookupSolverLinks(registry, clean);
  return links?.x ? `@${links.x}` : clean;
}

/** Formats a clean speedup multiplier (e.g. "12x", "2.4x") when previous > current. */
export function formatSpeedupMultiple(prevMs: number, solveMs: number): string | null {
  if (!Number.isFinite(prevMs) || !Number.isFinite(solveMs) || solveMs <= 0 || prevMs <= solveMs) {
    return null;
  }
  const ratio = prevMs / solveMs;
  if (ratio >= 10) return `${Math.round(ratio)}x`;
  if (ratio >= 1.5) return `${ratio.toFixed(1).replace(/\.0$/, "")}x`;
  return null;
}

export function isMilestoneChallengeNumber(num: number | null): boolean {
  if (num === null || num < 10) return false;
  return num === 10 || num === 25 || num === 50 || num === 365 || num % 100 === 0;
}

/**
 * 24 standard daily drop templates rotated sequentially by Challenge #N.
 * Zero em-dashes, understated canary-keeper & number-theory voice.
 */
export const DAILY_DROP_STANDARD_TEMPLATES: readonly TweetCandidateBuilder<DailyDropTemplateVars>[] = [
  (v) => [
    `${v.label} is live (drand #${v.round}). ${v.curveCount} fresh elliptic curve public keys, zero private keys generated or known.\n\n${v.u6}\n\n${v.origin}`,
    `${v.label} is live (drand #${v.round}).\n\n${v.u4}\n\n${v.origin}`,
    `${v.label} is live (drand #${v.round}). ${v.uShort}\n\n${v.origin}`,
  ],
  (v) => [
    `Midnight UTC, fresh targets. ${v.label} just hatched from drand #${v.round} with ${v.curveCount} new curves to pick apart.\n\n${v.u6}\n\n${v.origin}`,
    `Midnight UTC, fresh targets. ${v.label} is live (drand #${v.round}).\n\n${v.u4}\n\n${v.origin}`,
    `${v.label} hatched from drand #${v.round}. ${v.uShort}\n\n${v.origin}`,
  ],
  (v) => [
    `${v.curveCount} discrete logs are hiding somewhere in Z/nZ for ${v.label} (drand #${v.round}). Warm up the GPUs.\n\n${v.u6}\n\n${v.origin}`,
    `${v.label} is open (drand #${v.round}). Warm up the GPUs.\n\n${v.u4}\n\n${v.origin}`,
    `${v.label} (drand #${v.round}): ${v.uShort}\n\n${v.origin}`,
  ],
  (v) => [
    `The finch is perched and the primes are ready. ${v.label} just dropped via drand #${v.round}.\n\n${v.u6}\n\n${v.origin}`,
    `The finch is perched. ${v.label} is live (drand #${v.round}).\n\n${v.u4}\n\n${v.origin}`,
    `${v.label} (drand #${v.round}) is live. ${v.uShort}\n\n${v.origin}`,
  ],
  (v) => [
    `Good morning UTC. ${v.label} is open off drand #${v.round}, with ${v.curveCount} curves waiting for Pollard rho and NFS rigs.\n\n${v.u6}\n\n${v.origin}`,
    `Good morning UTC. ${v.label} is live (drand #${v.round}).\n\n${v.u4}\n\n${v.origin}`,
    `${v.label} is open (drand #${v.round}). ${v.uShort}\n\n${v.origin}`,
  ],
  (v) => [
    `${v.label} just landed (drand #${v.round}). No private keys were harmed, generated, or stored in the making of these ${v.curveCount} curves.\n\n${v.u6}\n\n${v.origin}`,
    `${v.label} just landed (drand #${v.round}).\n\n${v.u4}\n\n${v.origin}`,
    `${v.label} landed (drand #${v.round}). ${v.uShort}\n\n${v.origin}`,
  ],
  (v) => [
    `Fresh beacon, fresh curves. drand #${v.round} just minted ${v.curveCount} public keys for ${v.label}.\n\n${v.u6}\n\n${v.origin}`,
    `Fresh beacon, fresh curves. ${v.label} (drand #${v.round}) is live.\n\n${v.u4}\n\n${v.origin}`,
    `${v.label} minted from drand #${v.round}. ${v.uShort}\n\n${v.origin}`,
  ],
  (v) => [
    `New day, ${v.curveCount} new scalars nobody knows. ${v.label} is live via drand #${v.round}.\n\n${v.u6}\n\n${v.origin}`,
    `New scalars nobody knows: ${v.label} is live (drand #${v.round}).\n\n${v.u4}\n\n${v.origin}`,
    `${v.label} is live (drand #${v.round}). ${v.uShort}\n\n${v.origin}`,
  ],
  (v) => [
    `00:00 UTC has spoken via drand #${v.round}. ${v.label} is open across all ${v.curveCount} prime and pairing curves.\n\n${v.u6}\n\n${v.origin}`,
    `00:00 UTC via drand #${v.round}: ${v.label} is open.\n\n${v.u4}\n\n${v.origin}`,
    `${v.label} is open (drand #${v.round}). ${v.uShort}\n\n${v.origin}`,
  ],
  (v) => [
    `Canary check: still singing. ${v.label} is live from drand #${v.round} with ${v.curveCount} freshly hashed public keys.\n\n${v.u6}\n\n${v.origin}`,
    `Canary still singing. ${v.label} is live (drand #${v.round}).\n\n${v.u4}\n\n${v.origin}`,
    `Canary still singing for ${v.label} (drand #${v.round}). ${v.uShort}\n\n${v.origin}`,
  ],
  (v) => [
    `RFC 9380 hash_to_curve just dealt a new hand from drand #${v.round}. Welcome to ${v.label}.\n\n${v.u6}\n\n${v.origin}`,
    `RFC 9380 dealt a new hand for ${v.label} (drand #${v.round}).\n\n${v.u4}\n\n${v.origin}`,
    `${v.label} dealt from drand #${v.round}. ${v.uShort}\n\n${v.origin}`,
  ],
  (v) => [
    `Another orbit around the UTC clock, another ${v.curveCount} elliptic curve puzzles. ${v.label} is open (drand #${v.round}).\n\n${v.u6}\n\n${v.origin}`,
    `${v.label} is open with ${v.curveCount} fresh curves (drand #${v.round}).\n\n${v.u4}\n\n${v.origin}`,
    `${v.label} (drand #${v.round}) is open. ${v.uShort}\n\n${v.origin}`,
  ],
  (v) => [
    `The League of Entropy just signed drand #${v.round}, and ${v.label} is live. Pick a curve and start walking.\n\n${v.u6}\n\n${v.origin}`,
    `${v.label} is live off drand #${v.round}. Pick a curve and start walking.\n\n${v.u4}\n\n${v.origin}`,
    `${v.label} is live (drand #${v.round}). ${v.uShort}\n\n${v.origin}`,
  ],
  (v) => [
    `${v.label} is ready (drand #${v.round}). ${v.primeCount} prime-field curves, ${v.pairingCount} pairing-friendly curves, 0 precomputed trapdoors.\n\n${v.u6}\n\n${v.origin}`,
    `${v.label} is ready (drand #${v.round}).\n\n${v.u4}\n\n${v.origin}`,
    `${v.label} ready (drand #${v.round}). ${v.uShort}\n\n${v.origin}`,
  ],
  (v) => [
    `If you ever wanted a fresh excuse to heat your office with Pollard rho, ${v.label} just opened off drand #${v.round}.\n\n${v.u6}\n\n${v.origin}`,
    `Time to warm up the room: ${v.label} just opened (drand #${v.round}).\n\n${v.u4}\n\n${v.origin}`,
    `${v.label} opened (drand #${v.round}). ${v.uShort}\n\n${v.origin}`,
  ],
  (v) => [
    `Fresh keys on the wire. ${v.label} is now accepting verified proofs off drand #${v.round}.\n\n${v.u6}\n\n${v.origin}`,
    `Fresh keys on the wire for ${v.label} (drand #${v.round}).\n\n${v.u4}\n\n${v.origin}`,
    `${v.label} accepting proofs (drand #${v.round}). ${v.uShort}\n\n${v.origin}`,
  ],
  (v) => [
    `Chord, tangent, mod p, repeat. ${v.label} is live with ${v.curveCount} new points derived from drand #${v.round}.\n\n${v.u6}\n\n${v.origin}`,
    `Chord, tangent, mod p: ${v.label} is live (drand #${v.round}).\n\n${v.u4}\n\n${v.origin}`,
    `${v.label} is live (drand #${v.round}). ${v.uShort}\n\n${v.origin}`,
  ],
  (v) => [
    `${v.label} just opened (drand #${v.round}). Somewhere out there, a collision in Pollard's rho is waiting to happen.\n\n${v.u6}\n\n${v.origin}`,
    `${v.label} just opened (drand #${v.round}).\n\n${v.u4}\n\n${v.origin}`,
    `${v.label} open (drand #${v.round}). ${v.uShort}\n\n${v.origin}`,
  ],
  (v) => [
    `${v.curveCount} fresh public keys, one quiet songbird on the production use line. ${v.label} is live via drand #${v.round}.\n\n${v.u6}\n\n${v.origin}`,
    `One quiet songbird on the line: ${v.label} is live (drand #${v.round}).\n\n${v.u4}\n\n${v.origin}`,
    `${v.label} is live (drand #${v.round}). ${v.uShort}\n\n${v.origin}`,
  ],
  (v) => [
    `Clean slate at 00:00 UTC. ${v.label} is live from drand #${v.round}, from 36-bit browser warm-ups to ${v.hardestPrimeName} and BLS12-381.\n\n${v.u6}\n\n${v.origin}`,
    `Clean slate at 00:00 UTC. ${v.label} is live (drand #${v.round}).\n\n${v.u4}\n\n${v.origin}`,
    `Clean slate: ${v.label} (drand #${v.round}). ${v.uShort}\n\n${v.origin}`,
  ],
  (v) => [
    `drand #${v.round} just landed, which means ${v.label} is open. Bring your fastest Crandall batching or CADO-NFS pipeline.\n\n${v.u6}\n\n${v.origin}`,
    `drand #${v.round} landed and ${v.label} is open.\n\n${v.u4}\n\n${v.origin}`,
    `${v.label} open off drand #${v.round}. ${v.uShort}\n\n${v.origin}`,
  ],
  (v) => [
    `The daily ledger turns a fresh page. ${v.label} is live off drand #${v.round} across all ${v.curveCount} curves.\n\n${v.u6}\n\n${v.origin}`,
    `Fresh page in the ledger: ${v.label} is live (drand #${v.round}).\n\n${v.u4}\n\n${v.origin}`,
    `${v.label} is live (drand #${v.round}). ${v.uShort}\n\n${v.origin}`,
  ],
  (v) => [
    `Your daily dose of elliptic curve discrete logarithms has arrived. ${v.label} is live from drand #${v.round}.\n\n${v.u6}\n\n${v.origin}`,
    `${v.label} has arrived (drand #${v.round}).\n\n${v.u4}\n\n${v.origin}`,
    `${v.label} (drand #${v.round}): ${v.uShort}\n\n${v.origin}`,
  ],
  (v) => [
    `No trapdoors, no hints, just ${v.curveCount} fresh points hashed from drand #${v.round}. ${v.label} is open.\n\n${v.u6}\n\n${v.origin}`,
    `No trapdoors, just fresh points: ${v.label} is open (drand #${v.round}).\n\n${v.u4}\n\n${v.origin}`,
    `${v.label} is open (drand #${v.round}). ${v.uShort}\n\n${v.origin}`,
  ],
];

/**
 * 8 milestone daily drop templates (Challenge #10, #25, #50, #100, #200, #365...).
 */
export const DAILY_DROP_MILESTONE_TEMPLATES: readonly TweetCandidateBuilder<DailyDropTemplateVars>[] = [
  (v) => [
    `Milestone drop: ${v.label} is live (drand #${v.round}). ${v.curveCount} fresh curves, canary still singing on the production use line.\n\n${v.u6}\n\n${v.origin}`,
    `Milestone drop: ${v.label} is live (drand #${v.round}).\n\n${v.u4}\n\n${v.origin}`,
    `${v.label} milestone live (drand #${v.round}). ${v.uShort}\n\n${v.origin}`,
  ],
  (v) => [
    `${v.label} on the clock (drand #${v.round}). ${v.challengeNum} daily beacons verified, ${v.curveCount} fresh public keys waiting.\n\n${v.u6}\n\n${v.origin}`,
    `${v.label} on the clock (drand #${v.round}).\n\n${v.u4}\n\n${v.origin}`,
    `${v.label} live (drand #${v.round}). ${v.uShort}\n\n${v.origin}`,
  ],
  (v) => [
    `Round number on the ledger: ${v.label} just hatched from drand #${v.round}.\n\n${v.u6}\n\n${v.origin}`,
    `Round number on the ledger: ${v.label} is live (drand #${v.round}).\n\n${v.u4}\n\n${v.origin}`,
    `${v.label} is live (drand #${v.round}). ${v.uShort}\n\n${v.origin}`,
  ],
  (v) => [
    `We made it to ${v.label} (drand #${v.round}), and the finch still hasn't flinched. ${v.curveCount} fresh curves are live.\n\n${v.u6}\n\n${v.origin}`,
    `${v.label} is live (drand #${v.round}), and the finch hasn't flinched.\n\n${v.u4}\n\n${v.origin}`,
    `${v.label} live (drand #${v.round}). ${v.uShort}\n\n${v.origin}`,
  ],
  (v) => [
    `A neat round milestone: ${v.label} is open off drand #${v.round}. Pick a rung and see how far the hardware goes.\n\n${v.u6}\n\n${v.origin}`,
    `${v.label} milestone is open (drand #${v.round}).\n\n${v.u4}\n\n${v.origin}`,
    `${v.label} open (drand #${v.round}). ${v.uShort}\n\n${v.origin}`,
  ],
  (v) => [
    `${v.label} is here (drand #${v.round}). Another ${v.curveCount} curves with zero known private keys.\n\n${v.u6}\n\n${v.origin}`,
    `${v.label} is here (drand #${v.round}).\n\n${v.u4}\n\n${v.origin}`,
    `${v.label} (drand #${v.round}): ${v.uShort}\n\n${v.origin}`,
  ],
  (v) => [
    `Ledger mark: ${v.label} just opened from drand #${v.round}. All ${v.curveCount} prime and pairing targets are fresh.\n\n${v.u6}\n\n${v.origin}`,
    `Ledger mark: ${v.label} is live (drand #${v.round}).\n\n${v.u4}\n\n${v.origin}`,
    `${v.label} live (drand #${v.round}). ${v.uShort}\n\n${v.origin}`,
  ],
  (v) => [
    `Welcome to ${v.label} (drand #${v.round}). Still verifiable, still zero trapdoors, still ${v.curveCount} curves a day.\n\n${v.u6}\n\n${v.origin}`,
    `Welcome to ${v.label} (drand #${v.round}).\n\n${v.u4}\n\n${v.origin}`,
    `${v.label} live (drand #${v.round}). ${v.uShort}\n\n${v.origin}`,
  ],
];

/**
 * 12 first-ever break templates for curves WITH real historical benchmarks
 * (ECCp-109, secp112r1, P-160, P-192, SS-192, SS-256, MNT4-126, BN-128, ECDLP-96).
 */
export const FIRST_EVER_BENCHMARK_TEMPLATES: readonly TweetCandidateBuilder<SubmissionTemplateVars>[] = [
  (v) => [
    `First verified break: ${v.handle} cracked ${v.curveName} (${v.work})${v.prevPhrase} in ${v.solveStr}${v.computeNote}. ${v.benchmark!.benchmarkNote}\n\nProof: ${v.proofUrl}`,
    `First break: ${v.handle} cracked ${v.curveName} (${v.work})${v.prevPhrase} in ${v.solveStr}${v.computeNote} (${v.benchmark!.shortBenchmark}).\n\nProof: ${v.proofUrl}`,
    `First verified break on ${v.curveName} (${v.work})${v.prevPhrase}: ${v.handle} in ${v.solveStr}.\n\nProof: ${v.proofUrl}`,
  ],
  (v) => [
    `${v.benchmark!.benchmarkNote} Today, ${v.handle} broke ${v.curveName}${v.prevPhrase} in ${v.solveStr}${v.computeNote}.\n\nProof: ${v.proofUrl}`,
    `${v.curveName} (${v.benchmark!.shortBenchmark}) just fell to ${v.handle}${v.prevPhrase} in ${v.solveStr}${v.computeNote}.\n\nProof: ${v.proofUrl}`,
    `${v.curveName} fell to ${v.handle}${v.prevPhrase} in ${v.solveStr}.\n\nProof: ${v.proofUrl}`,
  ],
  (v) => [
    `Scratch ${v.curveName} (${v.work}) off the unbroken list. ${v.handle} cracked it${v.prevPhrase} in ${v.solveStr}${v.computeNote}. For perspective: ${v.benchmark!.shortBenchmark}.\n\nProof: ${v.proofUrl}`,
    `Scratch ${v.curveName} (${v.work}) off the list. ${v.handle} solved it${v.prevPhrase} in ${v.solveStr}${v.computeNote} (${v.benchmark!.shortBenchmark}).\n\nProof: ${v.proofUrl}`,
    `Scratch ${v.curveName} off the unbroken list${v.prevPhrase}: ${v.handle} in ${v.solveStr}.\n\nProof: ${v.proofUrl}`,
  ],
  (v) => [
    `A real frontier rung just fell. ${v.handle} posted the first verified break on ${v.curveName} (${v.work})${v.prevPhrase} in ${v.solveStr}${v.computeNote}. ${v.benchmark!.benchmarkNote}\n\nProof: ${v.proofUrl}`,
    `Frontier rung down: ${v.handle} broke ${v.curveName}${v.prevPhrase} in ${v.solveStr}${v.computeNote} (${v.benchmark!.shortBenchmark}).\n\nProof: ${v.proofUrl}`,
    `${v.curveName} (${v.work}) broken for the first time${v.prevPhrase} by ${v.handle} in ${v.solveStr}.\n\nProof: ${v.proofUrl}`,
  ],
  (v) => [
    `Times change fast in cryptanalysis. ${v.benchmark!.benchmarkNote} ${v.handle} just solved ${v.curveName}${v.prevPhrase} in ${v.solveStr}${v.computeNote}.\n\nProof: ${v.proofUrl}`,
    `${v.curveName} (${v.benchmark!.shortBenchmark}) solved by ${v.handle}${v.prevPhrase} in ${v.solveStr}${v.computeNote}.\n\nProof: ${v.proofUrl}`,
    `First break on ${v.curveName} (${v.work})${v.prevPhrase}: ${v.handle} in ${v.solveStr}.\n\nProof: ${v.proofUrl}`,
  ],
  (v) => [
    `Inaugural break on ${v.curveName} (${v.work}): ${v.handle} solved it${v.prevPhrase} in ${v.solveStr}${v.computeNote}. Context: ${v.benchmark!.shortBenchmark}.\n\nProof: ${v.proofUrl}`,
    `Inaugural break on ${v.curveName}${v.prevPhrase}: ${v.handle} in ${v.solveStr}${v.computeNote} (${v.benchmark!.shortBenchmark}).\n\nProof: ${v.proofUrl}`,
    `Inaugural break on ${v.curveName}${v.prevPhrase}: ${v.handle} in ${v.solveStr}.\n\nProof: ${v.proofUrl}`,
  ],
  (v) => [
    `${v.curveName} is no longer unbroken. ${v.handle} cracked it${v.prevPhrase} in ${v.solveStr}${v.computeNote} (${v.work}; ${v.benchmark!.shortBenchmark}).\n\nProof: ${v.proofUrl}`,
    `${v.curveName} is no longer unbroken${v.prevPhrase}: ${v.handle} in ${v.solveStr}${v.computeNote} (${v.benchmark!.shortBenchmark}).\n\nProof: ${v.proofUrl}`,
    `${v.curveName} fell to ${v.handle}${v.prevPhrase} in ${v.solveStr}.\n\nProof: ${v.proofUrl}`,
  ],
  (v) => [
    `New empirical upper bound on ${v.curveName} (${v.work}). ${v.handle} finished in ${v.solveStr}${v.prevPhrase}${v.computeNote}. ${v.benchmark!.benchmarkNote}\n\nProof: ${v.proofUrl}`,
    `New empirical bound on ${v.curveName}${v.prevPhrase}: ${v.solveStr} by ${v.handle}${v.computeNote} (${v.benchmark!.shortBenchmark}).\n\nProof: ${v.proofUrl}`,
    `New empirical bound on ${v.curveName}${v.prevPhrase}: ${v.solveStr} by ${v.handle}.\n\nProof: ${v.proofUrl}`,
  ],
  (v) => [
    `What used to be a literature headline is now on the daily board: ${v.handle} broke ${v.curveName}${v.prevPhrase} in ${v.solveStr}${v.computeNote} (${v.benchmark!.shortBenchmark}).\n\nProof: ${v.proofUrl}`,
    `First break on ${v.curveName}${v.prevPhrase}: ${v.handle} in ${v.solveStr}${v.computeNote} (${v.benchmark!.shortBenchmark}).\n\nProof: ${v.proofUrl}`,
    `First break on ${v.curveName} (${v.work})${v.prevPhrase} by ${v.handle} in ${v.solveStr}.\n\nProof: ${v.proofUrl}`,
  ],
  (v) => [
    `Another big stone on the ladder just yielded. ${v.handle} solved ${v.curveName} (${v.work})${v.prevPhrase} in ${v.solveStr}${v.computeNote} (${v.benchmark!.shortBenchmark}).\n\nProof: ${v.proofUrl}`,
    `First solve on ${v.curveName} (${v.work})${v.prevPhrase}: ${v.handle} in ${v.solveStr}${v.computeNote} (${v.benchmark!.shortBenchmark}).\n\nProof: ${v.proofUrl}`,
    `First break on ${v.curveName}${v.prevPhrase} claimed by ${v.handle} in ${v.solveStr}.\n\nProof: ${v.proofUrl}`,
  ],
  (v) => [
    `First verified discrete log on ${v.curveName} (${v.work}). ${v.handle} got there${v.prevPhrase} in ${v.solveStr}${v.computeNote}. ${v.benchmark!.benchmarkNote}\n\nProof: ${v.proofUrl}`,
    `First verified break on ${v.curveName}${v.prevPhrase}: ${v.handle} in ${v.solveStr}${v.computeNote} (${v.benchmark!.shortBenchmark}).\n\nProof: ${v.proofUrl}`,
    `First verified break on ${v.curveName}${v.prevPhrase}: ${v.handle} in ${v.solveStr}.\n\nProof: ${v.proofUrl}`,
  ],
  (v) => [
    `Hardware marches on. ${v.benchmark!.benchmarkNote} ${v.handle} just broke ${v.curveName}${v.prevPhrase} in ${v.solveStr}${v.computeNote}.\n\nProof: ${v.proofUrl}`,
    `Hardware marches on: ${v.handle} broke ${v.curveName}${v.prevPhrase} in ${v.solveStr}${v.computeNote} (${v.benchmark!.shortBenchmark}).\n\nProof: ${v.proofUrl}`,
    `${v.curveName} broken for the first time${v.prevPhrase} by ${v.handle} in ${v.solveStr}.\n\nProof: ${v.proofUrl}`,
  ],
];

/**
 * 10 general first-ever break templates for curves without dedicated historical lore.
 */
export const FIRST_EVER_GENERAL_TEMPLATES: readonly TweetCandidateBuilder<SubmissionTemplateVars>[] = [
  (v) => [
    `Scratch ${v.curveName} (${v.work}) off the unbroken list. ${v.handle} just posted the first verified break${v.prevPhrase} in ${v.solveStr} elapsed${v.computeNote}.\n\nProof: ${v.proofUrl}`,
    `Scratch ${v.curveName} (${v.work}) off the unbroken list. ${v.handle} cracked it in ${v.solveStr}.\n\nProof: ${v.proofUrl}`,
  ],
  (v) => [
    `Another rung down. ${v.curveName} (${v.work}) fell for the very first time${v.prevPhrase}, solved by ${v.handle} in ${v.solveStr} elapsed${v.computeNote}.\n\nProof: ${v.proofUrl}`,
    `${v.curveName} (${v.work}) fell for the first time, solved by ${v.handle} in ${v.solveStr}.\n\nProof: ${v.proofUrl}`,
  ],
  (v) => [
    `First verified break on ${v.curveName} (${v.work}). ${v.handle} cracked it${v.prevPhrase} in ${v.solveStr} elapsed${v.computeNote}.\n\nProof: ${v.proofUrl}`,
    `First verified break on ${v.curveName} (${v.work}): ${v.handle} in ${v.solveStr}.\n\nProof: ${v.proofUrl}`,
  ],
  (v) => [
    `${v.curveName} (${v.work}) is no longer unbroken. ${v.handle} found the discrete log${v.prevPhrase} in ${v.solveStr} elapsed${v.computeNote}.\n\nProof: ${v.proofUrl}`,
    `${v.curveName} (${v.work}) is no longer unbroken. Solved by ${v.handle} in ${v.solveStr}.\n\nProof: ${v.proofUrl}`,
  ],
  (v) => [
    `Inaugural break on ${v.curveName} (${v.work}). ${v.handle} put it on the board${v.prevPhrase} in ${v.solveStr} elapsed${v.computeNote}.\n\nProof: ${v.proofUrl}`,
    `Inaugural break on ${v.curveName} (${v.work}): ${v.handle} in ${v.solveStr}.\n\nProof: ${v.proofUrl}`,
  ],
  (v) => [
    `One fewer unbroken curve on the ladder. ${v.handle} just broke ${v.curveName} (${v.work})${v.prevPhrase} in ${v.solveStr} elapsed${v.computeNote}.\n\nProof: ${v.proofUrl}`,
    `First break on ${v.curveName} (${v.work}) claimed by ${v.handle} in ${v.solveStr}.\n\nProof: ${v.proofUrl}`,
  ],
  (v) => [
    `${v.curveName} (${v.work}) held out until now. ${v.handle} solved it${v.prevPhrase} in ${v.solveStr} elapsed${v.computeNote}.\n\nProof: ${v.proofUrl}`,
    `${v.curveName} (${v.work}) finally fell to ${v.handle} in ${v.solveStr}.\n\nProof: ${v.proofUrl}`,
  ],
  (v) => [
    `New milestone on the ladder: ${v.handle} broke ${v.curveName} (${v.work}) for the first time${v.prevPhrase} in ${v.solveStr} elapsed${v.computeNote}.\n\nProof: ${v.proofUrl}`,
    `First break on ${v.curveName} (${v.work}) by ${v.handle} in ${v.solveStr}.\n\nProof: ${v.proofUrl}`,
  ],
  (v) => [
    `The unbroken tally just shrank by one. ${v.handle} solved ${v.curveName} (${v.work})${v.prevPhrase} in ${v.solveStr} elapsed${v.computeNote}.\n\nProof: ${v.proofUrl}`,
    `${v.curveName} (${v.work}) broken by ${v.handle} in ${v.solveStr}.\n\nProof: ${v.proofUrl}`,
  ],
  (v) => [
    `First signature on the books for ${v.curveName} (${v.work}). ${v.handle} got there${v.prevPhrase} in ${v.solveStr} elapsed${v.computeNote}.\n\nProof: ${v.proofUrl}`,
    `First signature for ${v.curveName}: ${v.handle} in ${v.solveStr}.\n\nProof: ${v.proofUrl}`,
  ],
];

/**
 * 12 all-time record templates for HUGE speed leaps (>= 5x faster than previous record).
 */
export const RECORD_BIG_LEAP_TEMPLATES: readonly TweetCandidateBuilder<SubmissionTemplateVars>[] = [
  (v) => [
    `${v.speedupLabel} faster on ${v.curveName}${v.prevPhrase}. ${v.handle} dropped the record from ${v.prevStr} all the way down to ${v.solveStr}${v.computeNote}.\n\nProof: ${v.proofUrl}`,
    `${v.speedupLabel} faster on ${v.curveName}: ${v.handle} cut ${v.prevStr} down to ${v.solveStr}.\n\nProof: ${v.proofUrl}`,
  ],
  (v) => [
    `That escalated quickly on ${v.curveName}${v.prevPhrase}. ${v.handle} just turned a ${v.prevStr} record into ${v.solveStr} (${v.speedupLabel} faster)${v.computeNote}.\n\nProof: ${v.proofUrl}`,
    `New ${v.curveName} record: ${v.handle} cut ${v.prevStr} to ${v.solveStr} (${v.speedupLabel} faster).\n\nProof: ${v.proofUrl}`,
  ],
  (v) => [
    `Huge leap on ${v.curveName}${v.prevPhrase}: ${v.solveStr} by ${v.handle}, smashing the old ${v.prevStr} mark by ${v.speedupLabel}${v.computeNote}.\n\nProof: ${v.proofUrl}`,
    `${v.curveName} record smashed by ${v.speedupLabel}: ${v.solveStr} by ${v.handle} (was ${v.prevStr}).\n\nProof: ${v.proofUrl}`,
  ],
  (v) => [
    `Previous ${v.curveName} record: ${v.prevStr}. New record: ${v.solveStr} (${v.speedupLabel} faster), courtesy of ${v.handle}${v.prevPhrase}${v.computeNote}.\n\nProof: ${v.proofUrl}`,
    `${v.curveName}: ${v.prevStr} down to ${v.solveStr} (${v.speedupLabel} faster) by ${v.handle}.\n\nProof: ${v.proofUrl}`,
  ],
  (v) => [
    `Someone brought a bigger rig to ${v.curveName}${v.prevPhrase}. ${v.handle} cut the record ${v.speedupLabel} from ${v.prevStr} to ${v.solveStr}${v.computeNote}.\n\nProof: ${v.proofUrl}`,
    `New ${v.curveName} record: ${v.handle} cut it ${v.speedupLabel} to ${v.solveStr} (was ${v.prevStr}).\n\nProof: ${v.proofUrl}`,
  ],
  (v) => [
    `Empirical security bounds move fast. ${v.handle} just took ${v.curveName}${v.prevPhrase} from ${v.prevStr} down to ${v.solveStr}, a ${v.speedupLabel} jump${v.computeNote}.\n\nProof: ${v.proofUrl}`,
    `Record drop on ${v.curveName}: ${v.handle} cut ${v.prevStr} to ${v.solveStr} (${v.speedupLabel} faster).\n\nProof: ${v.proofUrl}`,
  ],
  (v) => [
    `An order-of-magnitude vibe on ${v.curveName}${v.prevPhrase}: ${v.handle} shaved ${v.savedStr} off the record to hit ${v.solveStr} (${v.speedupLabel} faster)${v.computeNote}.\n\nProof: ${v.proofUrl}`,
    `${v.curveName} record: ${v.handle} shaved ${v.savedStr} to hit ${v.solveStr} (${v.speedupLabel} faster).\n\nProof: ${v.proofUrl}`,
  ],
  (v) => [
    `${v.curveName} just got ${v.speedupLabel} quicker${v.prevPhrase}. ${v.handle} posted ${v.solveStr}, obliterating the previous ${v.prevStr} record${v.computeNote}.\n\nProof: ${v.proofUrl}`,
    `${v.curveName} is ${v.speedupLabel} faster: ${v.solveStr} by ${v.handle} (was ${v.prevStr}).\n\nProof: ${v.proofUrl}`,
  ],
  (v) => [
    `From ${v.prevStr} to ${v.solveStr}. ${v.handle} just rewrote the ${v.curveName} record by ${v.speedupLabel}${v.prevPhrase}${v.computeNote}.\n\nProof: ${v.proofUrl}`,
    `From ${v.prevStr} to ${v.solveStr} on ${v.curveName} (${v.speedupLabel} faster) by ${v.handle}.\n\nProof: ${v.proofUrl}`,
  ],
  (v) => [
    `Remember when ${v.curveName} took ${v.prevStr}? ${v.handle} just cracked it${v.prevPhrase} in ${v.solveStr} (${v.speedupLabel} faster)${v.computeNote}.\n\nProof: ${v.proofUrl}`,
    `Remember when ${v.curveName} took ${v.prevStr}? ${v.handle} just did it in ${v.solveStr}.\n\nProof: ${v.proofUrl}`,
  ],
  (v) => [
    `Not just a nudge on ${v.curveName}${v.prevPhrase}: ${v.handle} cut the record ${v.speedupLabel} to ${v.solveStr} vs the old ${v.prevStr}${v.computeNote}.\n\nProof: ${v.proofUrl}`,
    `${v.curveName} record cut ${v.speedupLabel} by ${v.handle}: ${v.solveStr} (was ${v.prevStr}).\n\nProof: ${v.proofUrl}`,
  ],
  (v) => [
    `Major speedup on ${v.curveName}${v.prevPhrase}. ${v.handle} solved it in ${v.solveStr}, ${v.speedupLabel} ahead of ${v.prevStr}${v.computeNote}.\n\nProof: ${v.proofUrl}`,
    `${v.curveName} record: ${v.solveStr} by ${v.handle} (${v.speedupLabel} ahead of ${v.prevStr}).\n\nProof: ${v.proofUrl}`,
  ],
];

/**
 * 10 all-time record templates for big benchmark curves (ECCp-109, secp112r1, P-160, P-192, SS-256, MNT4-126, BN-128)
 * pairing the new record directly against historical literature context.
 */
export const RECORD_BENCHMARK_CURVE_TEMPLATES: readonly TweetCandidateBuilder<SubmissionTemplateVars>[] = [
  (v) => [
    `New ${v.curveName} record${v.prevPhrase}: ${v.solveStr} by ${v.handle} (was ${v.prevStr})${v.computeNote}. Context: ${v.benchmark!.shortBenchmark}.\n\nProof: ${v.proofUrl}`,
    `New ${v.curveName} record${v.prevPhrase}: ${v.solveStr} by ${v.handle}${v.computeNote} (${v.benchmark!.shortBenchmark}).\n\nProof: ${v.proofUrl}`,
    `New ${v.curveName} record${v.prevPhrase}: ${v.solveStr} by ${v.handle}.\n\nProof: ${v.proofUrl}`,
  ],
  (v) => [
    `${v.benchmark!.benchmarkNote} Now ${v.handle} has pushed ${v.curveName}${v.prevPhrase} down to ${v.solveStr} (beating ${v.prevStr})${v.computeNote}.\n\nProof: ${v.proofUrl}`,
    `New ${v.curveName} record${v.prevPhrase}: ${v.handle} pushed it to ${v.solveStr}${v.computeNote} (${v.benchmark!.shortBenchmark}).\n\nProof: ${v.proofUrl}`,
    `${v.curveName} pushed down to ${v.solveStr}${v.prevPhrase} by ${v.handle}.\n\nProof: ${v.proofUrl}`,
  ],
  (v) => [
    `Lowered again: ${v.handle} pushed the ${v.curveName} record${v.prevPhrase} down to ${v.solveStr}, beating ${v.prevStr}${v.computeNote} (${v.benchmark!.shortBenchmark}).\n\nProof: ${v.proofUrl}`,
    `${v.curveName} record lowered${v.prevPhrase} to ${v.solveStr} by ${v.handle}${v.computeNote} (${v.benchmark!.shortBenchmark}).\n\nProof: ${v.proofUrl}`,
    `${v.curveName} record${v.prevPhrase}: ${v.solveStr} by ${v.handle}.\n\nProof: ${v.proofUrl}`,
  ],
  (v) => [
    `Frontier pace keeps quickening on ${v.curveName}${v.prevPhrase}: ${v.solveStr} by ${v.handle}, beating ${v.prevStr}${v.computeNote} (${v.benchmark!.shortBenchmark}).\n\nProof: ${v.proofUrl}`,
    `${v.curveName} record${v.prevPhrase}: ${v.solveStr} by ${v.handle}, beating ${v.prevStr}${v.computeNote} (${v.benchmark!.shortBenchmark}).\n\nProof: ${v.proofUrl}`,
    `${v.curveName} record${v.prevPhrase}: ${v.solveStr} by ${v.handle}.\n\nProof: ${v.proofUrl}`,
  ],
  (v) => [
    `Every day makes old benchmarks look wilder. ${v.handle} cracked ${v.curveName}${v.prevPhrase} in ${v.solveStr}, beating ${v.prevStr}${v.computeNote} (${v.benchmark!.shortBenchmark}).\n\nProof: ${v.proofUrl}`,
    `${v.curveName}${v.prevPhrase} cracked by ${v.handle} in ${v.solveStr}${v.computeNote} (${v.benchmark!.shortBenchmark}).\n\nProof: ${v.proofUrl}`,
    `${v.curveName}${v.prevPhrase} cracked by ${v.handle} in ${v.solveStr}.\n\nProof: ${v.proofUrl}`,
  ],
  (v) => [
    `Another chunk off ${v.curveName}${v.prevPhrase}: ${v.handle} clocked ${v.solveStr} (previous best ${v.prevStr})${v.computeNote}. For reference: ${v.benchmark!.shortBenchmark}.\n\nProof: ${v.proofUrl}`,
    `New ${v.curveName} mark${v.prevPhrase}: ${v.handle} clocked ${v.solveStr}${v.computeNote} (was ${v.prevStr}; ${v.benchmark!.shortBenchmark}).\n\nProof: ${v.proofUrl}`,
    `New ${v.curveName} mark${v.prevPhrase}: ${v.handle} clocked ${v.solveStr}.\n\nProof: ${v.proofUrl}`,
  ],
  (v) => [
    `${v.curveName} (${v.work}) just got faster again${v.prevPhrase}. ${v.handle} hit ${v.solveStr}, down from ${v.prevStr}${v.computeNote} (${v.benchmark!.shortBenchmark}).\n\nProof: ${v.proofUrl}`,
    `${v.curveName} (${v.work}) record${v.prevPhrase}: ${v.solveStr} by ${v.handle}${v.computeNote} (was ${v.prevStr}).\n\nProof: ${v.proofUrl}`,
    `${v.curveName} record${v.prevPhrase}: ${v.solveStr} by ${v.handle}.\n\nProof: ${v.proofUrl}`,
  ],
  (v) => [
    `Empirical reality check on ${v.curveName}${v.prevPhrase}: ${v.solveStr} by ${v.handle} (previous best ${v.prevStr})${v.computeNote}. ${v.benchmark!.shortBenchmark}.\n\nProof: ${v.proofUrl}`,
    `${v.curveName} down to ${v.solveStr}${v.prevPhrase} by ${v.handle}${v.computeNote} (${v.benchmark!.shortBenchmark}).\n\nProof: ${v.proofUrl}`,
    `${v.curveName} down to ${v.solveStr}${v.prevPhrase} by ${v.handle}.\n\nProof: ${v.proofUrl}`,
  ],
  (v) => [
    `New crown on ${v.curveName}${v.prevPhrase}: ${v.handle} hit ${v.solveStr}, trimming ${v.savedStr} off ${v.prevStr}${v.computeNote} (${v.benchmark!.shortBenchmark}).\n\nProof: ${v.proofUrl}`,
    `New ${v.curveName} crown${v.prevPhrase}: ${v.handle} at ${v.solveStr}${v.computeNote} (${v.benchmark!.shortBenchmark}).\n\nProof: ${v.proofUrl}`,
    `New ${v.curveName} crown${v.prevPhrase}: ${v.handle} at ${v.solveStr}.\n\nProof: ${v.proofUrl}`,
  ],
  (v) => [
    `Still shrinking ${v.curveName} (${v.work})${v.prevPhrase}: ${v.handle} solved it in ${v.solveStr} vs ${v.prevStr}${v.computeNote}. ${v.benchmark!.shortBenchmark}.\n\nProof: ${v.proofUrl}`,
    `New ${v.curveName} best${v.prevPhrase}: ${v.solveStr} by ${v.handle}${v.computeNote} (was ${v.prevStr}).\n\nProof: ${v.proofUrl}`,
    `New ${v.curveName} best${v.prevPhrase}: ${v.solveStr} by ${v.handle}.\n\nProof: ${v.proofUrl}`,
  ],
];

/**
 * 10 all-time record templates for solid improvements (1.5x to <5x faster).
 */
export const RECORD_SOLID_TEMPLATES: readonly TweetCandidateBuilder<SubmissionTemplateVars>[] = [
  (v) => [
    `New record on ${v.curveName}${v.prevPhrase}. ${v.handle} solved it in ${v.solveStr} elapsed, ${v.speedupLabel} faster than ${v.prevStr}${v.computeNote}.\n\nProof: ${v.proofUrl}`,
    `New record on ${v.curveName}: ${v.handle} in ${v.solveStr} (${v.speedupLabel} faster than ${v.prevStr}).\n\nProof: ${v.proofUrl}`,
  ],
  (v) => [
    `Faster still on ${v.curveName}${v.prevPhrase}. ${v.handle} just posted ${v.solveStr}, down from ${v.prevStr}${v.computeNote}.\n\nProof: ${v.proofUrl}`,
    `Faster still on ${v.curveName}: ${v.handle} in ${v.solveStr} (was ${v.prevStr}).\n\nProof: ${v.proofUrl}`,
  ],
  (v) => [
    `The bar on ${v.curveName} just dropped again${v.prevPhrase}. ${v.handle} cracked it in ${v.solveStr} (previous best: ${v.prevStr})${v.computeNote}.\n\nProof: ${v.proofUrl}`,
    `${v.curveName} bar dropped to ${v.solveStr} by ${v.handle} (was ${v.prevStr}).\n\nProof: ${v.proofUrl}`,
  ],
  (v) => [
    `New pace on ${v.curveName}${v.prevPhrase}: ${v.handle} hit ${v.solveStr}, shaving ${v.savedStr} off ${v.prevStr}${v.computeNote}.\n\nProof: ${v.proofUrl}`,
    `New pace on ${v.curveName}: ${v.solveStr} by ${v.handle} (was ${v.prevStr}).\n\nProof: ${v.proofUrl}`,
  ],
  (v) => [
    `Clean optimization on ${v.curveName}${v.prevPhrase}. ${v.handle} hit ${v.solveStr}, ${v.speedupLabel} quicker than the old ${v.prevStr} record${v.computeNote}.\n\nProof: ${v.proofUrl}`,
    `New ${v.curveName} record: ${v.handle} hit ${v.solveStr} (${v.speedupLabel} quicker than ${v.prevStr}).\n\nProof: ${v.proofUrl}`,
  ],
  (v) => [
    `New ${v.curveName} crown${v.prevPhrase}: ${v.handle} solved it in ${v.solveStr}, beating ${v.prevStr}${v.computeNote}.\n\nProof: ${v.proofUrl}`,
    `New ${v.curveName} crown: ${v.handle} in ${v.solveStr} (was ${v.prevStr}).\n\nProof: ${v.proofUrl}`,
  ],
  (v) => [
    `Time shaved off ${v.curveName}${v.prevPhrase}: ${v.handle} finished in ${v.solveStr}, down from ${v.prevStr}${v.computeNote}.\n\nProof: ${v.proofUrl}`,
    `${v.curveName} record: ${v.solveStr} by ${v.handle}, down from ${v.prevStr}.\n\nProof: ${v.proofUrl}`,
  ],
  (v) => [
    `A quicker discrete log on ${v.curveName}${v.prevPhrase}. ${v.handle} landed a verified proof in ${v.solveStr} (previous mark: ${v.prevStr})${v.computeNote}.\n\nProof: ${v.proofUrl}`,
    `New ${v.curveName} best: ${v.handle} in ${v.solveStr} (was ${v.prevStr}).\n\nProof: ${v.proofUrl}`,
  ],
  (v) => [
    `${v.curveName} speedrun update${v.prevPhrase}: ${v.handle} just pulled the record down to ${v.solveStr} from ${v.prevStr}${v.computeNote}.\n\nProof: ${v.proofUrl}`,
    `${v.curveName} update: ${v.solveStr} by ${v.handle} (was ${v.prevStr}).\n\nProof: ${v.proofUrl}`,
  ],
  (v) => [
    `New fastest break on ${v.curveName}${v.prevPhrase}: ${v.solveStr} by ${v.handle}, ${v.speedupLabel} ahead of ${v.prevStr}${v.computeNote}.\n\nProof: ${v.proofUrl}`,
    `Fastest break on ${v.curveName}: ${v.solveStr} by ${v.handle} (was ${v.prevStr}).\n\nProof: ${v.proofUrl}`,
  ],
];

/**
 * 10 all-time record templates for tight margins / photo finishes (< 1.5x speedup).
 */
export const RECORD_PHOTO_FINISH_TEMPLATES: readonly TweetCandidateBuilder<SubmissionTemplateVars>[] = [
  (v) => [
    `Photo finish on ${v.curveName}${v.prevPhrase}. ${v.handle} edged out ${v.prevStr} by ${v.savedStr} to set a new record at ${v.solveStr}${v.computeNote}.\n\nProof: ${v.proofUrl}`,
    `Photo finish on ${v.curveName}: ${v.handle} in ${v.solveStr} (edged ${v.prevStr} by ${v.savedStr}).\n\nProof: ${v.proofUrl}`,
  ],
  (v) => [
    `By a whisker on ${v.curveName}${v.prevPhrase}: ${v.handle} trimmed ${v.savedStr} off the record to post ${v.solveStr}${v.computeNote}.\n\nProof: ${v.proofUrl}`,
    `By a whisker on ${v.curveName}: ${v.handle} trimmed ${v.savedStr} for a ${v.solveStr} record.\n\nProof: ${v.proofUrl}`,
  ],
  (v) => [
    `Every millisecond counts on ${v.curveName}${v.prevPhrase}. ${v.handle} clocked ${v.solveStr}, sneaking past ${v.prevStr} by ${v.savedStr}${v.computeNote}.\n\nProof: ${v.proofUrl}`,
    `New ${v.curveName} record: ${v.handle} clocked ${v.solveStr}, beating ${v.prevStr} by ${v.savedStr}.\n\nProof: ${v.proofUrl}`,
  ],
  (v) => [
    `Tight margins on ${v.curveName}${v.prevPhrase}. ${v.handle} shaved ${v.savedStr} off ${v.prevStr} to claim ${v.solveStr}${v.computeNote}.\n\nProof: ${v.proofUrl}`,
    `Tight margins on ${v.curveName}: ${v.solveStr} by ${v.handle} (was ${v.prevStr}).\n\nProof: ${v.proofUrl}`,
  ],
  (v) => [
    `Squeezed a little more speed out of ${v.curveName}${v.prevPhrase}: ${v.handle} just hit ${v.solveStr} (old record ${v.prevStr})${v.computeNote}.\n\nProof: ${v.proofUrl}`,
    `Faster ${v.curveName}: ${v.handle} squeezed it to ${v.solveStr} (was ${v.prevStr}).\n\nProof: ${v.proofUrl}`,
  ],
  (v) => [
    `That's a thin slice off ${v.curveName}${v.prevPhrase}. ${v.handle} beat ${v.prevStr} by ${v.savedStr} for a new record of ${v.solveStr}${v.computeNote}.\n\nProof: ${v.proofUrl}`,
    `${v.curveName} record edged out by ${v.handle}: ${v.solveStr} (${v.savedStr} ahead of ${v.prevStr}).\n\nProof: ${v.proofUrl}`,
  ],
  (v) => [
    `Splitting hairs on ${v.curveName}${v.prevPhrase}: ${v.solveStr} by ${v.handle}, ${v.savedStr} quicker than ${v.prevStr}${v.computeNote}.\n\nProof: ${v.proofUrl}`,
    `New ${v.curveName} record: ${v.solveStr} by ${v.handle} (${v.savedStr} quicker than ${v.prevStr}).\n\nProof: ${v.proofUrl}`,
  ],
  (v) => [
    `A slim new record on ${v.curveName}${v.prevPhrase}. ${v.handle} crossed the line in ${v.solveStr} vs ${v.prevStr}${v.computeNote}.\n\nProof: ${v.proofUrl}`,
    `New record on ${v.curveName}: ${v.solveStr} by ${v.handle} (was ${v.prevStr}).\n\nProof: ${v.proofUrl}`,
  ],
  (v) => [
    `Right near the hardware floor on ${v.curveName}${v.prevPhrase}. ${v.handle} still found ${v.savedStr} to reach ${v.solveStr}${v.computeNote}.\n\nProof: ${v.proofUrl}`,
    `Near the floor on ${v.curveName}: ${v.handle} found ${v.savedStr} to reach ${v.solveStr}.\n\nProof: ${v.proofUrl}`,
  ],
  (v) => [
    `Nudged the needle on ${v.curveName}${v.prevPhrase}: ${v.handle} posted ${v.solveStr}, ${v.savedStr} ahead of ${v.prevStr}${v.computeNote}.\n\nProof: ${v.proofUrl}`,
    `${v.curveName} nudged to ${v.solveStr} by ${v.handle} (was ${v.prevStr}).\n\nProof: ${v.proofUrl}`,
  ],
];

/**
 * 8 all-time record templates for sub-10-second sprints (when not a big leap or photo finish fallback).
 */
export const RECORD_SPRINT_TEMPLATES: readonly TweetCandidateBuilder<SubmissionTemplateVars>[] = [
  (v) => [
    `Blink and you missed it. ${v.handle} just broke ${v.curveName}${v.prevPhrase} in ${v.solveStr}${v.prevStr ? ` (was ${v.prevStr})` : ""}${v.computeNote}.\n\nProof: ${v.proofUrl}`,
    `Blink and you missed it: ${v.handle} broke ${v.curveName} in ${v.solveStr}.\n\nProof: ${v.proofUrl}`,
  ],
  (v) => [
    `Single-digit seconds on ${v.curveName}${v.prevPhrase}. ${v.handle} landed a new record at ${v.solveStr}${v.prevStr ? `, beating ${v.prevStr}` : ""}${v.computeNote}.\n\nProof: ${v.proofUrl}`,
    `New ${v.curveName} record: ${v.handle} hit ${v.solveStr}${v.prevStr ? ` (was ${v.prevStr})` : ""}.\n\nProof: ${v.proofUrl}`,
  ],
  (v) => [
    `Barely time to sip coffee. ${v.handle} set a new ${v.curveName} record${v.prevPhrase} in ${v.solveStr}${v.prevStr ? ` (previous best ${v.prevStr})` : ""}${v.computeNote}.\n\nProof: ${v.proofUrl}`,
    `New ${v.curveName} sprint record: ${v.solveStr} by ${v.handle}.\n\nProof: ${v.proofUrl}`,
  ],
  (v) => [
    `Lightning pace on ${v.curveName}${v.prevPhrase}: ${v.solveStr} by ${v.handle}${v.prevStr ? `, down from ${v.prevStr}` : ""}${v.computeNote}.\n\nProof: ${v.proofUrl}`,
    `${v.curveName} record: ${v.solveStr} by ${v.handle}.\n\nProof: ${v.proofUrl}`,
  ],
  (v) => [
    `An elliptic curve discrete log in ${v.solveStr}. ${v.handle} just took the ${v.curveName} record${v.prevPhrase}${v.prevStr ? ` from ${v.prevStr}` : ""}${v.computeNote}.\n\nProof: ${v.proofUrl}`,
    `${v.curveName} discrete log in ${v.solveStr} by ${v.handle}.\n\nProof: ${v.proofUrl}`,
  ],
  (v) => [
    `Sub-10s territory on ${v.curveName}${v.prevPhrase}: ${v.handle} posted ${v.solveStr}${v.prevStr ? ` (old record ${v.prevStr})` : ""}${v.computeNote}.\n\nProof: ${v.proofUrl}`,
    `Sub-10s on ${v.curveName}: ${v.handle} posted ${v.solveStr}.\n\nProof: ${v.proofUrl}`,
  ],
  (v) => [
    `Faster than most page loads. ${v.handle} cracked ${v.curveName}${v.prevPhrase} in ${v.solveStr}${v.prevStr ? `, beating ${v.prevStr}` : ""}${v.computeNote}.\n\nProof: ${v.proofUrl}`,
    `Quick break on ${v.curveName}: ${v.handle} in ${v.solveStr}.\n\nProof: ${v.proofUrl}`,
  ],
  (v) => [
    `New sprint mark on ${v.curveName}${v.prevPhrase}: ${v.handle} in ${v.solveStr}${v.prevStr ? ` (down from ${v.prevStr})` : ""}${v.computeNote}.\n\nProof: ${v.proofUrl}`,
    `New sprint mark on ${v.curveName}: ${v.handle} in ${v.solveStr}.\n\nProof: ${v.proofUrl}`,
  ],
];

/**
 * 12 daily first-solve templates (strictly for hard curves with >= 10m all-time record).
 * First 6 for 10m–2h solves; last 6 for >=2h marathon grinds.
 */
export const DAILY_FIRST_MODERATE_TEMPLATES: readonly TweetCandidateBuilder<SubmissionTemplateVars>[] = [
  (v) => [
    `First solve on ${v.curveName} for ${v.challengeLabel}: ${v.handle} in ${v.solveStr} elapsed${v.computeNote}.\n\nProof: ${v.proofUrl}`,
    `First solve on ${v.curveName} (${v.challengeLabel}): ${v.handle} in ${v.solveStr}.\n\nProof: ${v.proofUrl}`,
  ],
  (v) => [
    `Opening break on ${v.curveName}: ${v.handle} solved ${v.challengeLabel} in ${v.solveStr} elapsed${v.computeNote}.\n\nProof: ${v.proofUrl}`,
    `Opening break on ${v.curveName} (${v.challengeLabel}): ${v.handle} in ${v.solveStr}.\n\nProof: ${v.proofUrl}`,
  ],
  (v) => [
    `${v.curveName} is on the board for ${v.challengeLabel}. ${v.handle} cracked it first in ${v.solveStr} elapsed${v.computeNote}.\n\nProof: ${v.proofUrl}`,
    `${v.curveName} (${v.challengeLabel}) solved first by ${v.handle} in ${v.solveStr}.\n\nProof: ${v.proofUrl}`,
  ],
  (v) => [
    `${v.challengeLabel}'s first verified break on ${v.curveName} goes to ${v.handle} in ${v.solveStr} elapsed${v.computeNote}.\n\nProof: ${v.proofUrl}`,
    `First break on ${v.curveName} (${v.challengeLabel}): ${v.handle} in ${v.solveStr}.\n\nProof: ${v.proofUrl}`,
  ],
  (v) => [
    `Opening solve on ${v.curveName} for ${v.challengeLabel}: ${v.handle} finished in ${v.solveStr} elapsed${v.computeNote}.\n\nProof: ${v.proofUrl}`,
    `Opening solve on ${v.curveName} (${v.challengeLabel}): ${v.handle} in ${v.solveStr}.\n\nProof: ${v.proofUrl}`,
  ],
  (v) => [
    `First verified discrete log on ${v.curveName} for ${v.challengeLabel}: ${v.handle} at ${v.solveStr} elapsed${v.computeNote}.\n\nProof: ${v.proofUrl}`,
    `${v.curveName} (${v.challengeLabel}) first solve: ${v.handle} in ${v.solveStr}.\n\nProof: ${v.proofUrl}`,
  ],
];

export const DAILY_FIRST_MARATHON_TEMPLATES: readonly TweetCandidateBuilder<SubmissionTemplateVars>[] = [
  (v) => [
    `Hours of compute paid off on ${v.curveName}. ${v.handle} posted ${v.challengeLabel}'s first verified break in ${v.solveStr}${v.computeNote}.\n\nProof: ${v.proofUrl}`,
    `First ${v.curveName} break for ${v.challengeLabel}: ${v.handle} in ${v.solveStr}.\n\nProof: ${v.proofUrl}`,
  ],
  (v) => [
    `A serious grind on ${v.curveName} (${v.work}): ${v.handle} brought home ${v.challengeLabel}'s opening break in ${v.solveStr}${v.computeNote}.\n\nProof: ${v.proofUrl}`,
    `${v.curveName} opening break for ${v.challengeLabel}: ${v.handle} in ${v.solveStr}.\n\nProof: ${v.proofUrl}`,
  ],
  (v) => [
    `Patience wins on ${v.curveName}. ${v.handle} landed the first verified proof for ${v.challengeLabel} after ${v.solveStr}${v.computeNote}.\n\nProof: ${v.proofUrl}`,
    `First ${v.curveName} proof for ${v.challengeLabel}: ${v.handle} after ${v.solveStr}.\n\nProof: ${v.proofUrl}`,
  ],
  (v) => [
    `The fans finally spin down on ${v.curveName}. ${v.handle} claimed ${v.challengeLabel}'s first solve in ${v.solveStr}${v.computeNote}.\n\nProof: ${v.proofUrl}`,
    `First ${v.curveName} solve for ${v.challengeLabel} claimed by ${v.handle} in ${v.solveStr}.\n\nProof: ${v.proofUrl}`,
  ],
  (v) => [
    `Long-haul break on ${v.curveName} (${v.work}) for ${v.challengeLabel}: ${v.handle} finished in ${v.solveStr}${v.computeNote}.\n\nProof: ${v.proofUrl}`,
    `Long-haul break on ${v.curveName} (${v.challengeLabel}): ${v.handle} in ${v.solveStr}.\n\nProof: ${v.proofUrl}`,
  ],
  (v) => [
    `Marathon effort on ${v.curveName}: ${v.handle} delivered ${v.challengeLabel}'s first verified break at ${v.solveStr}${v.computeNote}.\n\nProof: ${v.proofUrl}`,
    `First ${v.curveName} break for ${v.challengeLabel} delivered by ${v.handle} at ${v.solveStr}.\n\nProof: ${v.proofUrl}`,
  ],
];

/**
 * 8 upcoming-drop reminder templates (1h reminder & `/admin` teaser).
 */
export const UPCOMING_DROP_TEMPLATES: readonly TweetCandidateBuilder<UpcomingTemplateVars>[] = [
  (v) => [
    `${v.label} drops in ${v.countdown} at 00:00 UTC (drand #${v.round}). ${v.curveCount} fresh curves${v.debutNote}, zero known keys.\n\n${v.u5}\n\n${v.origin}`,
    `${v.label} drops in ${v.countdown} at 00:00 UTC (drand #${v.round})${v.debutNote}.\n\n${v.u3}\n\n${v.origin}`,
    `${v.label} drops in ${v.countdown} at 00:00 UTC (drand #${v.round}).\n\n${v.origin}`,
  ],
  (v) => [
    `${v.countdown} until ${v.label} hatches at 00:00 UTC (drand #${v.round}, ${v.curveCount} curves${v.debutNote}).\n\n${v.u5}\n\n${v.origin}`,
    `${v.countdown} until ${v.label} (00:00 UTC, drand #${v.round}${v.debutNote}).\n\n${v.u3}\n\n${v.origin}`,
    `${v.countdown} until ${v.label} (00:00 UTC, drand #${v.round}).\n\n${v.origin}`,
  ],
  (v) => [
    `Fresh keys incoming in ${v.countdown} for ${v.label} (00:00 UTC, drand #${v.round}, ${v.curveCount} curves${v.debutNote}).\n\n${v.u5}\n\n${v.origin}`,
    `${v.label} goes live in ${v.countdown} (00:00 UTC, drand #${v.round}${v.debutNote}).\n\n${v.u3}\n\n${v.origin}`,
    `${v.label} goes live in ${v.countdown} (00:00 UTC, drand #${v.round}).\n\n${v.origin}`,
  ],
  (v) => [
    `Warm up your solvers: ${v.label} opens in ${v.countdown} at 00:00 UTC off drand #${v.round} (${v.curveCount} curves${v.debutNote}).\n\n${v.u5}\n\n${v.origin}`,
    `${v.label} opens in ${v.countdown} (00:00 UTC, drand #${v.round}${v.debutNote}).\n\n${v.u3}\n\n${v.origin}`,
    `${v.label} opens in ${v.countdown} (00:00 UTC, drand #${v.round}).\n\n${v.origin}`,
  ],
  (v) => [
    `Next drand anchor (#${v.round}) lands in ${v.countdown}, minting ${v.curveCount} fresh targets${v.debutNote} for ${v.label}.\n\n${v.u5}\n\n${v.origin}`,
    `drand #${v.round} mints ${v.label} in ${v.countdown}${v.debutNote}.\n\n${v.u3}\n\n${v.origin}`,
    `drand #${v.round} mints ${v.label} in ${v.countdown}.\n\n${v.origin}`,
  ],
  (v) => [
    `Countdown to ${v.label}: ${v.countdown} until 00:00 UTC (drand #${v.round}, ${v.curveCount} curves${v.debutNote}).\n\n${v.u5}\n\n${v.origin}`,
    `${v.countdown} to ${v.label} (00:00 UTC, drand #${v.round}${v.debutNote}).\n\n${v.u3}\n\n${v.origin}`,
    `${v.countdown} to ${v.label} (00:00 UTC, drand #${v.round}).\n\n${v.origin}`,
  ],
  (v) => [
    `In ${v.countdown}, ${v.curveCount} new discrete logs${v.debutNote} go live for ${v.label} (drand #${v.round}).\n\n${v.u5}\n\n${v.origin}`,
    `${v.curveCount} new discrete logs in ${v.countdown} for ${v.label} (drand #${v.round}${v.debutNote}).\n\n${v.u3}\n\n${v.origin}`,
    `${v.curveCount} new discrete logs in ${v.countdown} for ${v.label} (drand #${v.round}).\n\n${v.origin}`,
  ],
  (v) => [
    `Almost midnight UTC. ${v.label} arrives in ${v.countdown} via drand #${v.round} (${v.curveCount} curves${v.debutNote}).\n\n${v.u5}\n\n${v.origin}`,
    `${v.label} arrives in ${v.countdown} (00:00 UTC, drand #${v.round}${v.debutNote}).\n\n${v.u3}\n\n${v.origin}`,
    `${v.label} arrives in ${v.countdown} (00:00 UTC, drand #${v.round}).\n\n${v.origin}`,
  ],
];

/**
 * 8 concise 10-minute final-call reminder templates (distinct from the 1h templates).
 */
export const UPCOMING_10M_TEMPLATES: readonly TweetCandidateBuilder<UpcomingTemplateVars>[] = [
  (v) => [
    `10-minute warning: ${v.label} opens at 00:00 UTC off drand #${v.round} (${v.curveCount} curves${v.debutNote}).\n\n${v.u3}\n\n${v.origin}`,
    `10-minute warning: ${v.label} opens at 00:00 UTC off drand #${v.round} (${v.curveCount} curves${v.debutNote}).\n\n${v.origin}`,
  ],
  (v) => [
    `Ten minutes to midnight UTC. Solvers ready for ${v.label}? drand #${v.round} mints ${v.curveCount} fresh keys${v.debutNote}.\n\n${v.u3}\n\n${v.origin}`,
    `Ten minutes to midnight UTC. ${v.label} drops off drand #${v.round} (${v.curveCount} curves${v.debutNote}).\n\n${v.origin}`,
  ],
  (v) => [
    `Final call before 00:00 UTC: ${v.label} drops in ${v.countdown} via drand #${v.round} (${v.curveCount} curves${v.debutNote}).\n\n${v.u3}\n\n${v.origin}`,
    `Final call: ${v.label} drops in ${v.countdown} at 00:00 UTC (drand #${v.round}${v.debutNote}).\n\n${v.origin}`,
  ],
  (v) => [
    `T-minus ${v.countdown} to ${v.label} (00:00 UTC, drand #${v.round}, ${v.curveCount} curves${v.debutNote}).\n\n${v.u3}\n\n${v.origin}`,
    `T-minus ${v.countdown} to ${v.label} at 00:00 UTC (drand #${v.round}${v.debutNote}).\n\n${v.origin}`,
  ],
  (v) => [
    `Spin up your rigs: ${v.label} starts in ${v.countdown} at 00:00 UTC off drand #${v.round} (${v.curveCount} curves${v.debutNote}).\n\n${v.u3}\n\n${v.origin}`,
    `Spin up your rigs: ${v.label} starts in ${v.countdown} at 00:00 UTC (drand #${v.round}${v.debutNote}).\n\n${v.origin}`,
  ],
  (v) => [
    `Ten minutes out from ${v.label} at 00:00 UTC (drand #${v.round}, ${v.curveCount} fresh targets${v.debutNote}).\n\n${v.u3}\n\n${v.origin}`,
    `Ten minutes out from ${v.label} at 00:00 UTC (drand #${v.round}${v.debutNote}).\n\n${v.origin}`,
  ],
  (v) => [
    `Last 10 minutes before ${v.label} unlocks at 00:00 UTC (drand #${v.round}, ${v.curveCount} curves${v.debutNote}).\n\n${v.u3}\n\n${v.origin}`,
    `Last 10 minutes before ${v.label} unlocks at 00:00 UTC (drand #${v.round}${v.debutNote}).\n\n${v.origin}`,
  ],
  (v) => [
    `Midnight UTC is ${v.countdown} away. ${v.label} drops off drand #${v.round} with ${v.curveCount} curves${v.debutNote}.\n\n${v.u3}\n\n${v.origin}`,
    `Midnight UTC is ${v.countdown} away. ${v.label} drops off drand #${v.round}${v.debutNote}.\n\n${v.origin}`,
  ],
];

/**
 * Sober, high-signal production canary breach templates (never humorous).
 */
export const CANARY_BREACH_TEMPLATES: readonly TweetCandidateBuilder<SubmissionTemplateVars>[] = [
  (v) => [
    `CANARY BREACH: ${v.curveName} (${v.bits}-bit, ${v.work}) has been broken.${v.benchmark?.productionScope ? ` Scope: ${v.benchmark.productionScope}.` : ""}\n\n${v.handle} submitted an independently audited proof for ${v.challengeLabel} (drand #${v.round}) in ${v.solveStr} elapsed${v.computeNote}.\n\nProof: ${v.proofUrl}`,
    `CANARY BREACH: ${v.curveName} (${v.work}) broken by ${v.handle} in ${v.solveStr} (${v.challengeLabel}, drand #${v.round}).${v.benchmark?.shortBenchmark ? ` ${v.benchmark.shortBenchmark}.` : ""}\n\nProof: ${v.proofUrl}`,
    `CANARY BREACH: ${v.curveName} broken by ${v.handle} in ${v.solveStr} (${v.challengeLabel}, drand #${v.round}).\n\nProof: ${v.proofUrl}`,
  ],
];

/**
 * Selects the exact situational template pool for a submission event.
 * Keeps big breaks grounded in historical benchmarks and compares speed records
 * against previous expectations and speedup multiples.
 */
export function selectSubmissionTemplatePool(
  kind: "canary_breach" | "first_ever" | "all_time_record" | "daily_first_blood",
  v: SubmissionTemplateVars
): readonly TweetCandidateBuilder<SubmissionTemplateVars>[] {
  if (kind === "canary_breach") {
    return CANARY_BREACH_TEMPLATES;
  }

  if (kind === "first_ever") {
    return v.benchmark ? FIRST_EVER_BENCHMARK_TEMPLATES : FIRST_EVER_GENERAL_TEMPLATES;
  }

  if (kind === "all_time_record") {
    const ratio = v.prevMs && v.solveMs > 0 ? v.prevMs / v.solveMs : 1;
    const isMajorBenchmarkCurve =
      v.benchmark !== null &&
      v.curveId !== "ecdlp-96" &&
      v.curveId !== "ss-192";

    if (ratio >= 5 && v.prevStr && v.speedupLabel) {
      return RECORD_BIG_LEAP_TEMPLATES;
    }
    if (isMajorBenchmarkCurve && v.prevStr) {
      return RECORD_BENCHMARK_CURVE_TEMPLATES;
    }
    if (v.prevMs !== null && ratio < 1.5 && v.savedStr) {
      return RECORD_PHOTO_FINISH_TEMPLATES;
    }
    if (v.solveMs < 10_000) {
      return RECORD_SPRINT_TEMPLATES;
    }
    if (v.prevStr && v.speedupLabel) {
      return RECORD_SOLID_TEMPLATES;
    }
    return RECORD_SPRINT_TEMPLATES;
  }

  // daily_first_blood (hard >=10m curves)
  return v.solveMs >= 2 * 60 * 60 * 1000
    ? DAILY_FIRST_MARATHON_TEMPLATES
    : DAILY_FIRST_MODERATE_TEMPLATES;
}

/**
 * Returns total number of distinct templates across all situational pools (for telemetry/testing).
 */
export function countSocialTemplates(): number {
  return (
    DAILY_DROP_STANDARD_TEMPLATES.length +
    DAILY_DROP_MILESTONE_TEMPLATES.length +
    FIRST_EVER_BENCHMARK_TEMPLATES.length +
    FIRST_EVER_GENERAL_TEMPLATES.length +
    RECORD_BIG_LEAP_TEMPLATES.length +
    RECORD_BENCHMARK_CURVE_TEMPLATES.length +
    RECORD_SOLID_TEMPLATES.length +
    RECORD_PHOTO_FINISH_TEMPLATES.length +
    RECORD_SPRINT_TEMPLATES.length +
    DAILY_FIRST_MODERATE_TEMPLATES.length +
    DAILY_FIRST_MARATHON_TEMPLATES.length +
    UPCOMING_DROP_TEMPLATES.length +
    UPCOMING_10M_TEMPLATES.length +
    CANARY_BREACH_TEMPLATES.length
  );
}

/** Convenience helper used by social.ts to format curve work concisely. */
export function formatWorkAsciiForCurve(curveId: CurveId): string {
  return formatWorkAscii(getCurveMeta(curveId));
}

export function buildSubmissionTemplateVars(opts: {
  curveId: CurveId;
  handle: string;
  solveMs: number;
  computeMs: number | null;
  previousRecordSolveMs: number | null;
  utcDate: string;
  currentUtcDate: string;
  challengeLabel: string;
  round: number;
  proofUrl: string;
  solverLinks?: SolverLinkRegistry;
}): SubmissionTemplateVars {
  const meta = getCurveMeta(opts.curveId);
  const isPrevious = opts.utcDate !== opts.currentUtcDate;
  const prevMs = opts.previousRecordSolveMs;
  const prevStr = prevMs !== null ? formatNotifyDurationMs(prevMs) : null;
  const speedupLabel = prevMs !== null ? formatSpeedupMultiple(prevMs, opts.solveMs) : null;
  const savedMs = prevMs !== null && prevMs > opts.solveMs ? prevMs - opts.solveMs : null;
  const savedStr = savedMs !== null ? formatNotifyDurationMs(savedMs) : null;

  return {
    curveId: opts.curveId,
    curveName: meta.displayName,
    bits: meta.bits,
    work: formatWorkAsciiForCurve(opts.curveId),
    handle: formatXHandleMention(opts.handle, opts.solverLinks),
    solveStr: formatNotifyDurationMs(opts.solveMs),
    solveMs: opts.solveMs,
    computeNote:
      opts.computeMs !== null
        ? ` (self-reported compute: ${formatExactDurationMs(opts.computeMs)})`
        : "",
    prevStr,
    prevMs,
    speedupLabel,
    savedStr,
    challengeLabel: opts.challengeLabel,
    prevPhrase: isPrevious ? ` on ${opts.challengeLabel}` : "",
    isPrevious,
    round: opts.round,
    proofUrl: opts.proofUrl,
    benchmark: CURVE_HISTORICAL_BENCHMARKS[opts.curveId] ?? null,
  };
}

export function getTotalCurveCount(): number {
  return ALL_CURVES.length;
}
