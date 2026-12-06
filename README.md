# ecdlp.live

**Daily Elliptic Curve Discrete Logarithm Arena & Cryptographic Canary**  
Live site: **[https://ecdlp.live](https://ecdlp.live)** · Built by **[cryptography.consulting](https://cryptography.consulting)**

`ecdlp.live` establishes verifiable empirical upper bounds on how long it takes to break elliptic-curve cryptography across 12 security levels — from a daily playable ladder (`ecdlp-36`, `ecdlp-52`, `ecdlp-64`), GPU/cluster stepping stones (`ecdlp-80`, `ecdlp-96`), and standardized legacy milestones (`secp112r1`, `P-160`, `P-192`) to production curves (`Ed25519 / X25519`, `secp256k1`, `P-256`, `P-384`), alongside an interactive guide to pairing-friendly curves (`/pairings`). It does not establish lower bounds or asymptotic complexity, and the absence of a submitted solution does not mean no solution exists.

## How It Works

1. **Verifiable Daily `drand quicknet` Anchor:** Every UTC midnight (`00:00:00 UTC`), a deterministic League of Entropy `drand quicknet` round (`bls-unchained-g1-rfc9380`) seeds that day's challenge. The browser, Cloudflare Worker, and native Rust CLI (`ecdlp-solver`) all independently verify the BLS12-381 pairing signature.
2. **Full IETF RFC 9380 Hash-to-Curve (All 12 Curves):** Challenge public keys $Q$ are derived directly from verified `drand` randomness via **IETF RFC 9380** `hash_to_curve` (random-oracle two-point sum, zero try-and-increment loops): official §8 suites on `P-256` (§8.2), `P-384` (§8.3), `secp256k1` (§8.7 SSWU + 3-isogeny), and `Ed25519` (§8.5 Elligator 2 + `[8]P` cofactor clearing, with birational RFC 7748 §4.1 X25519 `u`), and §6.6.2 SSWU (`XMD:SHA-256`) with canonical Appendix H.2 `Z` constants on `ecdlp-36` (`Z=-5`), `ecdlp-52` (`Z=-3`), `ecdlp-64` (`Z=7`), `ecdlp-80` (`Z=-4`), `ecdlp-96` (`Z=-4`), `secp112r1` (`Z=14`), `p160` (`Z=3`), and `p192` (`Z=-5`), verified byte-for-byte between Rust and TypeScript. **No private key is ever generated or known.**
3. **Signature Proofs Without Revealing $d$:** Competitors prove knowledge of $d$ such that $Q = [d]G$ by submitting a valid signature over:
   ```
   ecdlp.live|v1|<curve_id>|<round>|<handle>
   ```
   Handles are cryptographically bound inside the signature (`^[A-Za-z0-9_]{1,15}$`), preventing MITM front-running and allowing multi-place daily leaderboards without leaking $d$. The verifier enforces non-malleable fixed-width P1363 low-$s$ ECDSA and strict RFC 8032 Ed25519 (any valid nonce works; our reference signers use RFC 6979 as a signer best practice), while D1 enforces `UNIQUE(curve_id, round, handle)` against same-handle re-randomization and `UNIQUE(curve_id, round, r/R)` to reject accidental nonce reuse across handles before it can leak $d$.
4. **In-Browser Pollard's Rho + Native Rust CLI Solver:** Click once in the browser to break `ecdlp-36` live via slim Rust/WebAssembly (~111 KB raw / ~42 KB gzipped), or install `ecdlp-solver` to attack `ecdlp-52` and `ecdlp-64` across all CPU cores using Crandall-batched negation-map Pollard's rho.

## Architecture

- **`crates/ecdlp-core`**: Pure-Rust 12-curve crypto engine, full IETF RFC 9380 hash-to-curve keygen (`h2c.rs`), canonical non-malleable verifier (fixed-width P1363 low-s only, no ASN.1 DER; strict RFC 8032 Ed25519) + RFC 6979/8032 signers, and Crandall-batched negation-map Pollard's rho.
- **`crates/ecdlp-wasm`**: Slim WebAssembly browser module (`default-features = false`, 36/52/64-bit curves only) for verification and interactive Pollard's rho telemetry.
- **`crates/ecdlp-solver`**: Multi-threaded native CLI solver & offline BLS12-381 proof verifier (`ecdlp-solver solve --curve ecdlp-52 --handle <you> --submit https://ecdlp.live` and `ecdlp-solver verify --bundle proof.json`).
- **`worker/`**: Cloudflare Worker (Hono + Static Assets + D1 SQLite + Workers Cache + Rate Limiting + Daily Cron) with authoritative server-side BLS12-381, 12-curve anti-malleable verification, and `/api/history` daily `drand` + `h2c` archive.
- **`web/`**: Vite + React 19 + TypeScript + Tailwind CSS v4 archival-minimalist interface (`/`, `/curve/:id`, `/history`, `/how-it-works`, `/algorithms`, `/pairings`, `/hall-of-fame`).

## Quickstart

### Install & run the native Rust solver CLI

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

See [docs/DATABASE_OPERATIONS.md](docs/DATABASE_OPERATIONS.md) for staging/production isolation, D1 schema evolution, migration rehearsal, backup, and two-tier rollback / Time Travel recovery procedures.
