# ecdlp.live

**Daily Elliptic Curve Discrete Logarithm Arena & Cryptographic Canary**  
Live site: **[https://ecdlp.live](https://ecdlp.live)** · X tracker: **[@ecdlplive](https://x.com/ecdlplive)** · Built by **[cryptography.consulting](https://cryptography.consulting)**

`ecdlp.live` establishes verifiable empirical upper bounds on how long it takes to break elliptic curve cryptography across 42 daily challenges on two parallel tracks: 20 prime/extension-field curves (`ecdlp-36`, `ecdlp-52`, `ecdlp-64`, `ecdlp-80`, `ecdlp-96`, `ECCp-109`, `secp112r1`, `Curve125`, `ECCp-131`, `secp144k1`, `P-160`, `P-192`, `FourQ`, `Ed25519 / X25519`, `secp256k1`, `P-256`, `BrainpoolP256r1`, `P-384`, `Ed448 / X448`, `P-521`) and 22 pairing-friendly curves (`/pairings`: `SS-36`, `SS-52`, `SS-68`, `SS-128`, `SS-192`, `SS-224`, `BN-96`, `SS-256`, `MNT4-126`, `MNT6-124`, `SS-320`, `CP3-240`, `MNT6-159`, `SS-384`, `BLS12-184`, `BN-128`, `SS-512`, `MNT4-298`, `BLS12-256`, `BN254`, `BLS12-381`, `BLS24-509`), plus **The Vault** (`/vault`) tracking 12 famous real-world public keys. It does not establish lower bounds or asymptotic complexity, and the absence of a submitted solution does not mean no solution exists.

## How It Works

1. **Verifiable Daily `drand quicknet` Anchor:** Every UTC midnight (`00:00:00 UTC`), a deterministic League of Entropy `drand quicknet` round (`bls-unchained-g1-rfc9380`) seeds that day's challenge. The browser, Cloudflare Worker, and native Rust CLI (`ecdlp-solver`) all independently verify the BLS12-381 pairing signature.
2. **Full RFC 9380 Hash-to-Curve (All 42 Curves):** Challenge public keys $Q$ are derived directly from verified `drand` randomness via **RFC 9380** `hash_to_curve` (random-oracle two-point sum, zero try-and-increment loops): official §8 suites on `P-256` (§8.2), `P-384` (§8.3), `P-521` (§8.4), `Ed25519` (§8.5 + birational RFC 7748 X25519 `u`), `Ed448` (§8.6 + RFC 7748 §4.2 X448 `u`), `secp256k1` (§8.7), and `BLS12-381` G₁ (§8.8.1); §6.7.1 Elligator 2 over $\mathrm{GF}((2^{127}-1)^2)$ with `[392]P` cofactor clearing on `FourQ`; §6.6.2 SSWU on the eleven smaller prime curves (including `Curve125` with `[4]P` cofactor clearing and `ECCp-131`), `BrainpoolP256r1`, `MNT4-126`, `MNT6-124`, `CP3-240` (`[h]P`), `MNT6-159` (`[3]P`), and `MNT4-298`; and §6.6.1 SVDW (with cofactor clearing where $h > 1$) on `secp144k1`, `SS-36`, `SS-52`, `SS-68`, `SS-128`, `SS-192`, `SS-224`, `BN-96`, `SS-256`, `SS-320`, `SS-384`, `BLS12-184`, `BN-128`, `SS-512`, `BLS12-256`, `BN254`, and `BLS24-509`, verified byte-for-byte between Rust and TypeScript. **No private key is ever generated or known.**
3. **Signature Proofs Without Revealing $d$:** Competitors prove knowledge of $d$ such that $Q = [d]G$ by submitting a valid signature over:
   ```
   ecdlp.live|v1|<curve_id>|<round>|<handle>[|<binding>]
   ```
   Handles are cryptographically bound inside the signature (`^[A-Za-z0-9_]{1,15}$`), with optional post-quantum or salted identity `binding` (`^[A-Za-z0-9_-]{1,256}$`), preventing MITM front-running and allowing multi-place daily leaderboards without leaking $d$. The verifier enforces non-malleable fixed-width P1363 low-$s$ ECDSA (SHA-256 / SHA-384 / SHA-512, plus strict prime-order subgroup checks on cofactor curves), strict RFC 8032 Ed25519 / PureEd448, and strict cofactorless SchnorrQ on `FourQ`, while D1 enforces `UNIQUE(curve_id, round, handle)` against same-handle re-randomization and `UNIQUE(curve_id, round, r/R)` to reject accidental nonce reuse across handles before it can leak $d$. Valid submissions at or above $2^{60}$ effective work, below the Production Use Line, or targeting `/vault` lock their arrival timestamp and enter offline validation (`202 pending_validation`) before publishing.
4. **Ordered Transparency Log (Beta, `ecdlp.live-v1` Clause 10):** Accepted submissions append fixed 129-byte records into per-contest **Bucketized SEAL Public Snapshots** (`SHA-384` / `HKDF-SHA384`), including salted blinded commitments (`0x02`) for `HTTP 202` quarantine receipts inside each target curve's or Vault key's bucket. Periodic time-bucket checkpoints seal on a tapered 98-slot/day UTC schedule into an append-only **Merkle Tree Ladder (MTL) Mode** log (`ML-DSA-65-MTL-SHAKE-192`, `draft-harvey-cfrg-mtl-mode-09`), anchored with `drand quicknet` (`not-before`) and optional external timestamp attestations (`not-after`), browseable at `/log` and verified offline at `/protocol#verify-bundle`.
5. **In-Browser Pollard's Rho + Tate Pairing MOV Solver + Native Rust CLI:** Click once in the browser to break `ecdlp-36` via Pollard's rho or `ss-36` via a live Tate pairing MOV transfer into $F_{p^2}^*$ in slim Rust/WebAssembly (~140 KB raw), or install `ecdlp-solver` to attack `ecdlp-52`, `ecdlp-64`, `ss-36`, and `ss-52` across all CPU cores.

## Daily Scoring

Each curve ranks submissions by elapsed wall-clock time from the `00:00:00 UTC` drand round timestamp to submission arrival (`solveMs = receivedAtMs - beaconTimeSec * 1000`). `receivedAtMs` is stamped immediately once the complete `POST /api/submissions` JSON body (including `signature_hex`) has been read, prior to D1 reads, parallel hedged drand beacon fetching, key derivation, and signature verification. Stamping at body completion prevents open-early streaming backdating, arrivals predating the beacon round time are rejected with HTTP `422` (`pre_beacon_arrival`) rather than clamped to `0`, and `verifiedAtMs` remains the truthful post-verification timestamp. Optional `compute_ms` is self-reported and never overrides ranking.

## Solver Profile Links

A `/solver/:handle` page can show a maintainer-reviewed X contact for the handle, listed in [`worker/src/solverLinks.json`](worker/src/solverLinks.json). Automated `@ecdlplive` X posts use the same map, tagging only reviewed X accounts and leaving unmapped handles as plain text. Handles carry no account or key, so anyone can submit proofs under a listed handle. The contact identifies who answers for the handle; it does not attribute every proof filed under it.

To add an entry, open a pull request with one line keyed by your exact, case-sensitive handle, for example `"gunnar": { "x": "dadstrengthday" }`. Keep one entry per line, sorted case-insensitively in ASCII order. The pull request should link a public post from the X account that names the handle and the pull request. Nothing in the protocol ties a GitHub account or a new proof to past submissions, so the maintainer relies on that post and, where possible, on knowing the solver. A maintainer merges the entry once that evidence checks out.

If you rename or delete your X account, open a pull request that updates or removes your entry. Otherwise someone else could register the old username and inherit the link.

## Architecture

- **`crates/ecdlp-core`**: Pure-Rust 41-curve crypto engine, full RFC 9380 hash-to-curve keygen (`h2c.rs`, `ed448.rs`, `fourq.rs`), canonical non-malleable verifier + RFC 6979/8032/SchnorrQ signers, Crandall-batched negation-map Pollard's rho (`rho.rs`), and supersingular $k=2$ Tate pairing + conjugation-map $G_T$ MOV solver (`mov.rs`).
- **`crates/ecdlp-wasm`**: Slim WebAssembly browser module (`default-features = false`, 36/52/64-bit prime & supersingular curves only) for verification, Pollard's rho, and live Tate pairing MOV telemetry.
- **`crates/d6-kangaroo-bridge`**: Safe Rust FFI bridge wrapping portable C11 hexagonal $D_6$ GLV-ball, 1D Galbraith-Ruprai, and 1D van Oorschot-Wiener Kangaroo solvers across 10 built-in curves up to 381-bit `BLS12-381` plus custom curve parameters.
- **`crates/ecdlp-solver`**: Multi-threaded native CLI solver, bounded-range Kangaroo bench (`ecdlp-solver kangaroo --curve secp256k1 --mode d6-2d --bits 32 --json`), & offline 41-curve BLS12-381 proof verifier (`ecdlp-solver solve --curve ecdlp-52 --handle <you> --submit https://ecdlp.live` and `ecdlp-solver verify --bundle proof.json`).
- **`worker/`**: Cloudflare Worker (Hono + Static Assets + D1 SQLite + Workers Cache + Rate Limiting + Cron) with authoritative server-side BLS12-381, 41-curve anti-malleable verification, offline quarantine (`pending_validations`), Clause 10 Ordered Transparency Log (beta, `/api/tlog/*`), and `/api/history` daily `drand` + `h2c` archive.
- **`web/`**: Vite + React 19 + TypeScript + Tailwind CSS v4 archival-minimalist interface (`/`, `/curve/:id`, `/solver/:handle`, `/history`, `/log`, `/how-it-works`, `/protocol`, `/algorithms`, `/pairings`, `/hall-of-fame`, `/vault`).

## Quickstart

### Download a prebuilt `ecdlp-solver` executable (no Rust toolchain required)

Prebuilt stripped release binaries (with `SHA256SUMS.txt` and GitHub SLSA build provenance attestations) are published on **[GitHub Releases (v5.0.0)](https://github.com/grittygrease/ecdlp.live/releases/tag/v5.0.0)** for macOS (`arm64` / `x64`), static Linux (`x64` / `arm64`), and Windows (`x64`):

```bash
# macOS (Apple Silicon) - swap darwin-arm64 for darwin-x64, linux-x64, or linux-arm64
curl -fsSL https://github.com/grittygrease/ecdlp.live/releases/download/v5.0.0/ecdlp-solver-darwin-arm64.tar.gz | tar -xz

# Solve today's 52-bit (or 36-bit / 64-bit / ss-36 / ss-52) challenge and submit
./ecdlp-solver solve --curve ecdlp-52 --handle your_handle --submit https://ecdlp.live

# Verify any proof bundle completely offline
./ecdlp-solver verify --bundle ecdlp-proof-1-ecdlp-36-your_handle.json
```

### Or install from source with Rust (`cargo`)

```bash
# 1. Install Rust (if you don't have cargo yet): https://rustup.rs
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh

# 2. Install ecdlp-solver once from GitHub
cargo install --git https://github.com/grittygrease/ecdlp.live.git --locked ecdlp-solver

# 3. Solve today's 52-bit (or 36-bit / 64-bit) challenge and submit
ecdlp-solver solve --curve ecdlp-52 --handle your_handle --submit https://ecdlp.live
```

### Build from source & local development

```bash
git clone https://github.com/grittygrease/ecdlp.live.git && cd ecdlp.live

# Run Rust cryptographic tests
cargo test --release

# Solve today's 52-bit curve directly from the repo
cargo run --release -p ecdlp-solver -- solve --curve ecdlp-52 --handle your_handle --submit https://ecdlp.live

# Run the bounded-range hexagonal D6 GLV-ball Kangaroo solver across 10 curves (secp256k1 .. bls12-381)
cargo run --release -p ecdlp-solver -- kangaroo --curve secp256k1 --mode d6-2d --bits 32 --json

# Build WASM + frontend + run 4-tier cached verification (typecheck, fast, crypto-core, e2e-quarantine)
npm install
npm run test:status          # inspect local/CI cache status across all 4 tiers
npm run test:fast            # fast Worker & API suite
npm run test:crypto-core     # RFC 9380 & curve crypto parity suite
npm run test:e2e-quarantine  # quarantine, banner, & Clause 10 transparency log suite
npm run test:cache           # run any uncached tiers (or npm run test:worker for full uncached Vitest)
npm run build:web            # typecheck + Vite build (or npm run build:web:fast for Vite only)

# Local Cloudflare Workers + D1 dev
npm run db:migrate:local
npm run dev:worker

# Safe staging deploy & PII-stripped prod-to-staging migration rehearsal
npm run deploy:staging:dry-run
npm run deploy:staging
npm run db:clone-prod-to-staging

# Safe zero-data-loss production deploy (tests -> D1 bookmark/backup -> migrate -> build -> deploy -> verify)
npm run deploy:dry-run
npm run deploy

# One-command Tier 1 (Worker-only) or Tier 2 (Worker + D1 Time Travel) rollback
npm run rollback:staging -- --tier 1 --reason "Staging rollback drill"
npm run rollback:prod -- --tier 1 --reason "Production Worker revert"

# Check D1 migration status / take an on-demand logical backup (.backups/, gitignored)
npm run db:status
npm run db:status:staging
npm run db:backup
```

See [docs/RELEASING.md](docs/RELEASING.md) for the unified SemVer release workflow and [docs/DATABASE_OPERATIONS.md](docs/DATABASE_OPERATIONS.md) for staging/production isolation, D1 schema evolution, migration rehearsal, backup, and two-tier rollback / Time Travel recovery procedures.
