import type { CurveId } from "@worker/curves";

export interface CurveDossier {
  /** Mathematical family and structural properties. */
  category: string;
  /** Real-world protocols, standards, or published historical challenges (omitted for constructed benchmarks). */
  whereUsed?: string;
  /** Factual origin for constructed benchmark/stepping-stone curves not deployed in production. */
  origin?: string;
  /** Limiting classical attack, structural caveats, and precomputation notes. */
  weaknesses: string;
}

/**
 * Concise cryptographic reference notes displayed on each `/curve/:id` page.
 * Only curves with actual real-world or published historical usage carry `whereUsed`;
 * constructed stepping stones carry a plain `origin` note instead of fake deployment filler.
 */
export const CURVE_DOSSIER: Record<CurveId, CurveDossier> = {
  "ecdlp-36": {
    category: "Prime-field · Short Weierstrass (h = 1)",
    origin: "Constructed benchmark; not used in production. Sized for instant in-browser WASM verification and solver testing.",
    weaknesses: "Trivial 36-bit prime order falls in milliseconds to Pollard's rho (2^18 cold, 2^11 with precomputed distinguished points).",
  },
  "ecdlp-52": {
    category: "Prime-field · Short Weierstrass (h = 1)",
    origin: "Constructed benchmark; not used in production. Bridges in-browser WASM solvers and compiled native clients.",
    weaknesses: "52-bit order breaks in seconds via multi-core Pollard's rho (2^26 cold, 2^17 with precomputed Bernstein-Lange tables).",
  },
  "ecdlp-64": {
    category: "Prime-field · Short Weierstrass (h = 1)",
    origin: "Constructed benchmark; not used in production. Sized for desktop multi-core CPU and single-GPU rigs.",
    weaknesses: "64-bit order (2^32 cold, 2^21 with precomputed tables) yields in seconds on a modern GPU or workstation.",
  },
  "ecdlp-80": {
    category: "Prime-field · Short Weierstrass (p = 2^80 − 65, h = 1)",
    origin: "Constructed benchmark; not used in production. Sized for single-GPU, Apple Silicon Metal, and FPGA Pollard's rho rigs.",
    weaknesses: "80-bit order (2^40 cold) is breakable in minutes on commodity GPUs; reusable Bernstein-Lange precomputation drops online work to 2^26.",
  },
  "ecdlp-96": {
    category: "Prime-field · Short Weierstrass (p = 2^96 − 17, h = 1)",
    origin: "Constructed benchmark; not used in production. Calibrated for multi-GPU rigs and small research clusters.",
    weaknesses: "96-bit order (2^48 cold, 2^31 with precomputation) lies inside modern multi-GPU cluster reach.",
  },
  "eccp-109": {
    category: "Prime-field · Short Weierstrass (h = 1) · Historical record",
    whereUsed: "Certicom 1997 Level I ECC Challenge (ECCp-109), a landmark public hardness benchmark from early ECC standardization.",
    weaknesses: "Broken in 2002 by Chris Monico et al. (~10,000 volunteer PCs over 549 days, 2^54 cold / 2^36 precomputed); modern GPU clusters solve it in hours.",
  },
  secp112r1: {
    category: "Prime-field · Short Weierstrass (SEC 2, h = 1) · Historical record",
    whereUsed: "Legacy SEC 2 / WTLS 112-bit standardized curve once specified for constrained wireless handsets.",
    weaknesses: "Broken in 2009 by Bos, Kaihara, Kleinjung, Lenstra, and Montgomery on ~200 PlayStation 3 consoles (2^56 cold / 2^37 precomputed); insecure for any deployed cryptography.",
  },
  curve125: {
    category: "Prime-field · Montgomery / Twisted Edwards (p = 2^125 − 9, h = 4)",
    origin: "Constructed CFRG-style NUMS stepping stone; not used in production. Bridges 112-bit historical records toward Curve25519.",
    weaknesses: "123-bit prime subgroup gives 2^61 cold rho work (2^42 with precomputation, within large GPU/FPGA reach); cofactor h = 4 requires strict prime-order subgroup validation.",
  },
  "eccp-131": {
    category: "Prime-field · Short Weierstrass (h = 1) · Unsolved Certicom challenge",
    whereUsed: "Certicom 1997 Level I ECC Challenge (ECCp-131), the smallest prime-field Certicom challenge still unbroken in public literature.",
    weaknesses: "131-bit prime order (2^65 cold / 2^49 precomputed) offers no real-world safety margin against well-funded GPU/ASIC clusters.",
  },
  secp144k1: {
    category: "Prime-field · Koblitz (a = 0, p = 2^144 − 1869, h = 1)",
    origin: "Constructed Koblitz stepping stone; not used in production. Mirrors secp256k1's j-invariant 0 structure (y^2 = x^3 + b) at 144-bit scale.",
    weaknesses: "Order-3 GLV endomorphism yields a 6-element equivalence class, cutting Pollard's rho cost by sqrt(6) (2^71 cold / 2^61 precomputed); far below production margins.",
  },
  p160: {
    category: "Prime-field · Short Weierstrass (SEC 2 secp160r1, h = 1)",
    whereUsed: "Legacy SEC 2 / ANSI X9.62 160-bit curve formerly deployed in older TLS stacks, embedded tokens, and RFID.",
    weaknesses: "161-bit order (2^80 rho ops) falls below NIST's 112-bit minimum and was deprecated from TLS; vulnerable to well-resourced hardware clusters and Shor's algorithm.",
  },
  p192: {
    category: "Prime-field · NIST P-curve (secp192r1 / prime192v1, h = 1)",
    whereUsed: "Retired FIPS 186-4 / X.509 / TLS 1.2 curve still occasionally seen in older smartcards and government PKI.",
    weaknesses: "96-bit Pollard's rho bound (2^96 ops) is below modern 128-bit requirements and deprecated in TLS 1.3; like other NIST P-curves, its SHA-1 seed origin is unexplained.",
  },
  ed25519: {
    category: "Prime-field · Twisted Edwards (p = 2^255 − 19, h = 8)",
    whereUsed: "OpenSSH host and user keys, Signal, WireGuard, TLS 1.3 (X25519), Solana, and modern software-signing infrastructure.",
    weaknesses: "No known classical attack beats 2^126 Pollard's rho on its 252-bit prime subgroup. Cofactor h = 8 causes signature malleability and small-subgroup bugs if verifiers omit cofactorless or torsion checks; broken by Shor's algorithm.",
  },
  secp256k1: {
    category: "Prime-field · Koblitz (a = 0, b = 7, h = 1)",
    whereUsed: "Bitcoin, Ethereum transaction signing, Nostr, and most cryptocurrency wallets and hardware signers.",
    weaknesses: "Order-3 GLV endomorphism gives a ~1.3-bit rho speedup (2^127 ops vs. 2^128 generic); Zhang's Dec 2026 deterministic L_q[1/2] preprint (under review) breaks the exponential barrier asymptotically, but its lower-order overhead leaves 256-bit curves far below crossover. Real-world failures stem from biased or reused ECDSA nonces and future fault-tolerant quantum computers (Shor).",
  },
  p256: {
    category: "Prime-field · NIST P-curve (secp256r1 / prime256v1, h = 1)",
    whereUsed: "HTTPS/TLS certificates, WebAuthn and Passkeys, Apple Secure Enclave, DNSSEC (.com KSK), and government PKI.",
    weaknesses: "No known classical attack beats generic 2^128 Pollard's rho. Its SHA-1 generation seed has no published provenance (raising trust questions, not known mathematical flaws); vulnerable to ECDSA nonce misuse and Shor's algorithm.",
  },
  p384: {
    category: "Prime-field · NIST P-curve (secp384r1, h = 1)",
    whereUsed: "CNSA 1.0/2.0 transition suites, high-assurance TLS root CAs, and government/enterprise PKI.",
    weaknesses: "No known classical attack improves on 2^192 Pollard's rho. Shares NIST P-curve unexplained seed provenance and standard ECDSA nonce-reuse sensitivity; broken by sufficiently large fault-tolerant quantum computers.",
  },
  ed448: {
    category: "Prime-field · Edwards (p = 2^448 − 2^224 − 1, h = 4)",
    whereUsed: "TLS 1.3 (RFC 8446), OpenPGP, and high-margin EdDSA/X448 deployments targeting 224-bit classical security.",
    weaknesses: "No known classical attack beats 2^223 Pollard's rho on its 446-bit subgroup. Cofactor h = 4 requires strict prime-order subgroup validation in protocols; broken by Shor's algorithm.",
  },
  p521: {
    category: "Prime-field · NIST Mersenne P-curve (p = 2^521 − 1, h = 1)",
    whereUsed: "Maximum-margin NIST PKI, SSH (ecdsa-sha2-nistp521), and long-lived root signing keys.",
    weaknesses: "No known classical attack beats 2^261 Pollard's rho. Irregular 521-bit width (66-byte SEC 1 coordinates) leads to occasional padding or truncation bugs in implementations; broken by Shor's algorithm.",
  },
  fourq: {
    category: "Extension-field · GF(p^2) Twisted Edwards Q-curve (p = 2^127 − 1, h = 392)",
    whereUsed: "Microsoft Research high-speed signature and key-exchange curve (FourQlib / SchnorrQ), used in latency-sensitive protocols and academic benchmarks.",
    weaknesses: "4D GLV+GLS endomorphisms speed Pollard's rho by ~4 bits (2^122 ops on its 246-bit prime subgroup). Large cofactor h = 392 = 2^3 * 7^2 demands strict torsion rejection, and stock FourQlib had a signature malleability window (N <= S < 2^246).",
  },
  brainpoolp256r1: {
    category: "Prime-field · Verifiably random Short Weierstrass (RFC 5639, h = 1)",
    whereUsed: "European eID cards, German BSI telemetry and smart-meter PKI, and TLS 1.3 (RFC 8734).",
    weaknesses: "No known classical attack beats generic 2^128 Pollard's rho. Avoids NIST seed concerns via pi/e-derived parameters at the cost of slower arithmetic and rarer constant-time library support; vulnerable to Shor's algorithm.",
  },
  "ss-36": {
    category: "Pairing-friendly · Supersingular (y^2 = x^3 + x, k = 2, h = 4)",
    origin: "Constructed benchmark; not used in production. Built to demonstrate an in-browser Tate-pairing MOV transfer.",
    weaknesses: "Embedding degree k = 2 transfers ECDLP directly into the 72-bit target field GF(p^2)*, where index calculus and small-group rho break it in milliseconds.",
  },
  "ss-52": {
    category: "Pairing-friendly · Supersingular (y^2 = x^3 + x, k = 2, h = 4)",
    origin: "Constructed benchmark; not used in production. Compares G_1 Pollard's rho against MOV transfer in browser or native CPU.",
    weaknesses: "MOV Tate-pairing transfer maps the 50-bit subgroup into 104-bit GF(p^2)*, falling in seconds to browser WASM or native CPU solvers.",
  },
  "ss-68": {
    category: "Pairing-friendly · Supersingular (y^2 = x^3 + x, k = 2, h = 216)",
    origin: "Constructed auxiliary benchmark; not used in production. Bridges SS-52 and SS-128 at a 68-bit prime base field (136-bit GF(p^2)* target field) with a 60-bit prime subgroup.",
    weaknesses: "Balanced around 2^30 cold work (2^20 online with per-curve precomputation) between Pollard's rho on its 60-bit prime subgroup and index calculus in 136-bit GF(p^2)*; cofactor h = 216 requires strict subgroup checks.",
  },
  "ss-128": {
    category: "Pairing-friendly · Supersingular (y^2 = x^3 + x, k = 2, h = 4)",
    origin: "Constructed benchmark; not used in production. Smallest supersingular stepping stone for academic F_{p^2} NFS experiments.",
    weaknesses: "Despite a 126-bit subgroup (2^63 G_1 rho), MOV maps it into 256-bit GF(p^2)* where NFS breaks discrete logs in 2^34 cold work and 2^22 online descent after fixed-p precomputation.",
  },
  "ss-192": {
    category: "Pairing-friendly · Supersingular (y^2 = x^3 + x, k = 2, h = 4)",
    origin: "Constructed benchmark; not used in production. Intermediate supersingular stepping stone at 384-bit target-field scale.",
    weaknesses: "MOV transfer collapses 95-bit G_1 rho down to 2^42 cold NFS work in 384-bit GF(p^2)*; after one-time fixed-p precomputation, online descent drops to 2^28.",
  },
  "ss-224": {
    category: "Pairing-friendly · Supersingular (y^2 = x^3 + x, k = 2, h = 4)",
    origin: "Constructed auxiliary benchmark; not used in production. Bridges SS-192 and SS-256 at 448-bit GF(p^2) target-field scale.",
    weaknesses: "MOV transfer collapses 111-bit G_1 rho down to 2^46 cold NFS work in 448-bit GF(p^2)*; after one-time fixed-p precomputation, online descent drops to 2^30.",
  },
  "bn-96": {
    category: "Pairing-friendly · Barreto-Naehrig (k = 12, h = 1)",
    origin: "Constructed benchmark; not used in production. Scaled-down BN stepping stone sharing BN254's algebraic structure at 96-bit field size.",
    weaknesses: "At 96-bit field size, G_1 GLV rho (2^47 cold, 2^31 precomputed) is cheaper than Special exTNFS on its 1,141-bit GF(p^12)* target field (2^62), making it curve-limited.",
  },
  "ss-256": {
    category: "Pairing-friendly · Supersingular (y^2 = x^3 + x, k = 2, h = 4)",
    origin: "Constructed auxiliary benchmark; not used in production. Matches the 512-bit GF(p^2) scale studied in early pairing literature.",
    weaknesses: "MOV transfer drops 127-bit G_1 rho to 2^49 cold NFS work in 512-bit GF(p^2)*; once fixed-p relation collection completes, online descent drops to 2^32.",
  },
  "mnt4-126": {
    category: "Pairing-friendly · Ordinary MNT4 (k = 4, h = 1)",
    origin: "Constructed benchmark; not used in production. Smallest ordinary k = 4 stepping stone ahead of retired libsnark's MNT4-298.",
    weaknesses: "4D Tower-NFS/exTNFS in 503-bit GF(p^4)* cuts 63-bit G_1 rho down to 2^52 cold work and 2^34 online descent after one-time fixed-p precomputation.",
  },
  "mnt6-124": {
    category: "Pairing-friendly · Ordinary MNT6 (k = 6, h = 1)",
    origin: "Constructed benchmark; not used in production. Built to match the K_{3,7} + Phi_8 Special exTNFS tower conditions at small k = 6 scale.",
    weaknesses: "Composite embedding degree k = 6 enables Special exTNFS in 744-bit GF(p^6)* (2^54 cold / 2^36 online descent vs. 62-bit G_1 rho).",
  },
  "ss-320": {
    category: "Pairing-friendly · Supersingular (y^2 = x^3 + x, k = 2, h = 4)",
    origin: "Constructed auxiliary benchmark; not used in production. Bridges 512-bit and 768-bit GF(p^2) NFS stepping stones.",
    weaknesses: "MOV transfer reduces 159-bit G_1 rho to 2^55 cold NFS work in 640-bit GF(p^2)*, with online descent at 2^37 after fixed-p precomputation.",
  },
  "cp3-240": {
    category: "Pairing-friendly · Cocks-Pinch (k = 3, random prime)",
    origin: "Constructed benchmark; not used in production. Random-prime control curve contrasting general NFS against parameterized families.",
    weaknesses: "Unstructured 240-bit prime prevents Special NFS polynomial selection, leaving 2^57 cold general NFS (2^42 online descent) in 720-bit GF(p^3)*.",
  },
  "mnt6-159": {
    category: "Pairing-friendly · Ordinary MNT6 (k = 6, h = 3)",
    whereUsed: "Classic Miyaji-Nakabayashi-Takano k = 6 curve from early pairing-based cryptography papers.",
    weaknesses: "Composite k = 6 exposes its 954-bit GF(p^6)* target field to Special exTNFS (2^58 cold / 2^41 online descent vs. 79-bit G_1 rho), plus cofactor h = 3 subgroup checks.",
  },
  "ss-384": {
    category: "Pairing-friendly · Supersingular (y^2 = x^3 + x, k = 2, h = 4)",
    origin: "Constructed auxiliary benchmark; not used in production. Calibrated to the 768-bit GF(p^2) scale of the 2016/2019 NFS-768 milestones.",
    weaknesses: "MOV transfer reduces 191-bit G_1 rho to 2^60 cold NFS work (2^41 online descent) in 768-bit GF(p^2)*.",
  },
  "bls12-184": {
    category: "Pairing-friendly · Mini-BLS12 (k = 12, u = 0x73310b6c)",
    origin: "Constructed benchmark; not used in production. Scaled-down BLS12 stepping stone mirroring BLS12-381's polynomial family.",
    weaknesses: "124-bit G_1 subgroup is curve-limited at 2^61 cold GLV rho (2^41 with precomputation; its 2,208-bit GF(p^12)* target field sits higher at 2^74 Special exTNFS); large cofactor requires strict subgroup checks.",
  },
  "bn-128": {
    category: "Pairing-friendly · Barreto-Naehrig (k = 12, h = 1)",
    origin: "Constructed benchmark; not used in production. Half-size Barreto-Naehrig stepping stone on the path to BN254.",
    weaknesses: "G_1 GLV rho (2^63 cold / 2^44 precomputed) sits below Special exTNFS on its 1,536-bit target field (2^74), making G_1 the limiting classical front.",
  },
  "ss-512": {
    category: "Pairing-friendly · Supersingular (y^2 = x^3 + x, k = 2, h = 4)",
    whereUsed: "Boneh-Franklin IBE and PBC Type-A benchmark scale (512-bit p, 1,024-bit GF(p^2)*) historically deployed in early pairing libraries.",
    weaknesses: "MOV transfer collapses 255-bit G_1 rho down to 2^70 cold NFS work (2^47 online descent) in 1,024-bit GF(p^2)*, rendering classic 512-bit Type-A parameters obsolete.",
  },
  "mnt4-298": {
    category: "Pairing-friendly · Ordinary MNT4 (k = 4, h = 1)",
    whereUsed: "Retired libsnark / BCTV14 recursive zk-SNARK cycle curve (paired with MNT6-298 in early Zcash and Coda prototypes).",
    weaknesses: "4D Tower-NFS/STNFS in 1,192-bit GF(p^4)* drops 149-bit G_1 rho down to 2^75 cold work and 2^51 online descent (Guillevic-Singh, ePrint 2020/1159), forcing migration to larger cycles.",
  },
  "bls12-256": {
    category: "Pairing-friendly · Barreto-Lynn-Scott (k = 12)",
    origin: "Constructed stepping stone; not used in production. Matches BN254's 3,070-bit target-field width with a smaller 172-bit G_1 subgroup.",
    weaknesses: "Cold-start is curve-limited at 2^85 GLV-6 rho in its 172-bit G_1 subgroup, while one-time 3,070-bit GF(p^12)* STNFS precomputation lowers online descent to 2^73 (Guillevic, ePrint 2019/1371).",
  },
  bn254: {
    category: "Pairing-friendly · Barreto-Naehrig (alt_bn128, k = 12, h = 1)",
    whereUsed: "Ethereum ecPairing precompiles (EIP-196/197), Groth16 and PLONK zk-SNARK verifiers, Tornado, Aztec, and zkSync rollups.",
    weaknesses: "Originally aimed at 128-bit security (2^127 G_1 rho), Kim-Barbulescu (2016) Special exTNFS on its 3,044-bit GF(p^12)* target field reduced cold security to 2^100 (2^73 online descent after precomputation); broken by Shor's algorithm.",
  },
  "bls12-381": {
    category: "Pairing-friendly · Barreto-Lynn-Scott (k = 12)",
    whereUsed: "drand quicknet beacons, Ethereum consensus attestations, Zcash Sapling/Orchard, Filecoin, and Chia.",
    weaknesses: "381-bit prime widens GF(p^12)* to 4,569 bits (2^124 cold Special exTNFS, 2^88 online descent, matching 2^127 G_1 GLV rho). Large G_1/G_2 cofactors require mandatory subgroup membership checks; broken by Shor's algorithm.",
  },
  "bls24-509": {
    category: "Pairing-friendly · Barreto-Lynn-Scott (k = 24)",
    whereUsed: "High-margin zk-SNARK pairing curve (El Housni-Guillevic, ePrint 2022/586) designed for 192-bit-class classical security.",
    weaknesses: "12,205-bit GF(p^24)* target field pushes Special exTNFS to 2^185 cold work (2^137 online descent, below 204-bit G_1 rho). High pairing cost and large cofactor require strict subgroup checks; still vulnerable to Shor's algorithm.",
  },
};
