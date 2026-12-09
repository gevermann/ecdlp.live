# ecdlp.live

**Daily Elliptic Curve Discrete Logarithm Arena & Cryptographic Canary**  
Live site: **[https://ecdlp.live](https://ecdlp.live)** · X tracker: **[@ecdlplive](https://x.com/ecdlplive)** · Built by **[cryptography.consulting](https://cryptography.consulting)**

`ecdlp.live` establishes verifiable empirical upper bounds on how long it takes to break elliptic-curve cryptography across 34 daily challenges on two parallel tracks: 20 prime/extension-field curves (`ecdlp-36`, `ecdlp-52`, `ecdlp-64`, `ecdlp-80`, `ecdlp-96`, `ECCp-109`, `secp112r1`, `Curve125`, `ECCp-131`, `secp144k1`, `P-160`, `P-192`, `FourQ`, `Ed25519 / X25519`, `secp256k1`, `P-256`, `BrainpoolP256r1`, `P-384`, `Ed448 / X448`, `P-521`) and 14 pairing-friendly curves (`/pairings`: `SS-36`, `SS-52`, `SS-128`, `SS-192`, `BN-96`, `SS-256`, `MNT4-126`, `SS-320`, `CP3-240`, `MNT6-159`, `SS-384`, `BN-128`, `BN254`, `BLS12-381`), plus **The Vault** (`/vault`) tracking 12 famous real-world public keys. It does not establish lower bounds or asymptotic complexity, and the absence of a submitted solution does not mean no solution exists.

## How It Works

1. **Verifiable Daily `drand quicknet` Anchor:** Every UTC midnight (`00:00:00 UTC`), a deterministic League of Entropy `drand quicknet` round (`bls-unchained-g1-rfc9380`) seeds that day's challenge. The browser, Cloudflare Worker, and native Rust CLI (`ecdlp-solver`) all independently verify the BLS12-381 pairing signature.
2. **Full IETF RFC 9380 Hash-to-Curve (All 34 Curves):** Challenge public keys $Q$ are derived directly from verified `drand` randomness via **IETF RFC 9380** `hash_to_curve` (random-oracle two-point sum, zero try-and-increment loops): official §8 suites on `P-256` (§8.2), `P-384` (§8.3), `P-521` (§8.4), `Ed25519` (§8.5 + birational RFC 7748 X25519 `u`), `Ed448` (§8.6 + RFC 7748 §4.2 X448 `u`), `secp256k1` (§8.7), and `BLS12-381` G₁ (§8.8.1); §6.7.1 Elligator 2 over $\mathrm{GF}((2^{127}-1)^2)$ with `[392]P` cofactor clearing on `FourQ`; §6.6.2 SSWU on the eleven smaller prime curves (including `Curve125` with `[4]P` cofactor clearing and `ECCp-131`), `BrainpoolP256r1`, `MNT4-126`, `CP3-240` (`[h]P`), and `MNT6-159` (`[3]P`); and §6.6.1 SVDW (with cofactor clearing where $h > 1$) on `secp144k1`, `SS-36`, `SS-52`, `SS-128`, `SS-192`, `BN-96`, `SS-256`, `SS-320`, `SS-384`, `BN-128`, and `BN254`, verified byte-for-byte between Rust and TypeScript. **No private key is ever generated or known.**
3. **Signature Proofs Without Revealing $d$:** Competitors prove knowledge of $d$ such that $Q = [d]G$ by submitting a valid signature over:
   ```
   ecdlp.live|v1|<curve_id>|<round>|<handle>
   ```
   Handles are cryptographically bound inside the signature (`^[A-Za-z0-9_]{1,15}$`), preventing MITM front-running and allowing multi-place daily leaderboards without leaking $d$. The verifier enforces non-malleable fixed-width P1363 low-$s$ ECDSA (SHA-256 / SHA-384 / SHA-512, plus strict prime-order subgroup checks on cofactor curves), strict RFC 8032 Ed25519 / PureEd448, and strict cofactorless SchnorrQ on `FourQ`, while D1 enforces `UNIQUE(curve_id, round, handle)` against same-handle re-randomization and `UNIQUE(curve_id, round, r/R)` to reject accidental nonce reuse across handles before it can leak $d$. Valid submissions at or above $2^{60}$ effective work, below the Production Use Line, or targeting `/vault` lock their arrival timestamp and enter offline validation (`202 pending_validation`) before publishing.
4. **In-Browser Pollard's Rho + Tate Pairing MOV Solver + Native Rust CLI:** Click once in the browser to break `ecdlp-36` via Pollard's rho or `ss-36` via a live Tate pairing MOV transfer into $F_{p^2}^*$ in slim Rust/WebAssembly (~136 KB raw), or install `ecdlp-solver` to attack `ecdlp-52`, `ecdlp-64`, `ss-36`, and `ss-52` across all CPU cores.

## Daily scoring

Each curve ranks submissions by **solve time**: the elapsed wall-clock from the beacon’s `00:00:00 UTC`
round time to the moment a signed submission arrives at the server (`solveMs = receivedAtMs − beaconTimeMs`).
Arrival is timestamped once the full request body (the signature) has been received, and a submission
is scored only after its handle-bound signature verifies against that day’s derived target public key
`Q`. The lowest `solveMs` per curve each UTC day is the day’s record.

## Architecture

- **`crates/ecdlp-core`**: Pure-Rust 34-curve crypto engine, full IETF RFC 9380 hash-to-curve keygen (`h2c.rs`, `ed448.rs`, `fourq.rs`), canonical non-malleable verifier + RFC 6979/8032/SchnorrQ signers, Crandall-batched negation-map Pollard's rho (`rho.rs`), and supersingular $k=2$ Tate pairing + conjugation-map $G_T$ MOV solver (`mov.rs`).
- **`crates/ecdlp-wasm`**: Slim WebAssembly browser module (`default-features = false`, 36/52/64-bit prime & supersingular curves only) for verification, Pollard's rho, and live Tate pairing MOV telemetry.
- **`crates/ecdlp-solver`**: Multi-threaded native CLI solver & offline 34-curve BLS12-381 proof verifier (`ecdlp-solver solve --curve ecdlp-52 --handle <you> --submit https://ecdlp.live` and `ecdlp-solver verify --bundle proof.json`).
- **`worker/`**: Cloudflare Worker (Hono + Static Assets + D1 SQLite + Workers Cache + Rate Limiting + Daily Cron) with authoritative server-side BLS12-381, 34-curve anti-malleable verification, offline quarantine (`pending_validations`), and `/api/history` daily `drand` + `h2c` archive.
- **`web/`**: Vite + React 19 + TypeScript + Tailwind CSS v4 archival-minimalist interface (`/`, `/curve/:id`, `/solver/:handle`, `/history`, `/how-it-works`, `/algorithms`, `/pairings`, `/hall-of-fame`, `/vault`).

## Quickstart

### Download a prebuilt `ecdlp-solver` executable (no Rust toolchain required)

Prebuilt stripped release binaries (with `SHA256SUMS.txt` and GitHub SLSA build provenance attestations) are published on **[GitHub Releases](https://github.com/grittygrease/ecdlp.live/releases/latest)** for macOS (`arm64` / `x64`), static Linux (`x64` / `arm64`), and Windows (`x64`):

```bash
# macOS (Apple Silicon) - swap darwin-arm64 for darwin-x64, linux-x64, or linux-arm64
curl -fsSL https://github.com/grittygrease/ecdlp.live/releases/latest/download/ecdlp-solver-darwin-arm64.tar.gz | tar -xz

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

# Build WASM + frontend + test Worker crypto parity
npm install
npm run test:worker
npm run build:web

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
