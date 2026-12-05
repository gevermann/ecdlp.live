# ecdlp.live

**Daily Elliptic Curve Discrete Logarithm Arena & Cryptographic Canary**  
Live site: **[https://ecdlp.live](https://ecdlp.live)** · Built with **[cryptography.consulting](https://cryptography.consulting)**

`ecdlp.live` tracks the fastest confirmed discrete-logarithm breaks across production elliptic curves (`secp256k1`, `P-256`, `Ed25519 / X25519`, `P-384`), standardized stepping stones (`secp112r1`, `P-160`, `P-192`), and a daily playable ladder (`ecdlp-36`, `ecdlp-52`, `ecdlp-64`).

## How It Works

1. **Verifiable Daily `drand quicknet` Anchor:** Every UTC midnight (`00:00:00 UTC`), a deterministic League of Entropy `drand quicknet` round (`bls-unchained-g1-rfc9380`) seeds that day's challenge. Both the browser and Cloudflare Worker independently verify the BLS12-381 pairing signature.
2. **Nothing-Up-My-Sleeve (NUMS) Public Keys:** Challenge public keys $Q$ are derived directly via domain-separated SHA-512 try-and-increment Hash-to-Point (with cofactor clearing for Ed25519/X25519). **No private key is ever generated or stored.**
3. **Zero-Knowledge / Front-Run-Resistant Proofs:** Competitors prove knowledge of $d$ such that $Q = dG$ by submitting a valid signature over:
   ```
   ecdlp.live|v1|<curve_id>|<round>|<handle>
   ```
   Handles are cryptographically bound inside the signature (`^[A-Za-z0-9_]{1,15}$`, matching Twitter/X username rules to prevent injection), preventing MITM front-running and allowing multi-place daily leaderboards without leaking $d$.
4. **In-Browser 36-Bit Pollard's Rho + Rust CLI Solver:** Click once in the browser to break `ecdlp-36` live via Rust/WebAssembly, or compile `ecdlp-solver` to attack `ecdlp-52` and `ecdlp-64` across all CPU cores using Montgomery-batched distinguished-point Pollard's rho (~175M EC ops/s on 8-core Apple Silicon).

## Architecture

- **`crates/ecdlp-core`**: Pure-Rust 10-curve crypto engine, NUMS hash-to-curve keygen, IETF RFC 6979 / RFC 8032 deterministic non-malleable sign & verify, and Montgomery-batched Pollard's rho.
- **`crates/ecdlp-wasm`**: WebAssembly browser module for verification and interactive 36-bit / 52-bit Pollard's rho telemetry.
- **`crates/ecdlp-solver`**: Multi-threaded native CLI solver (`ecdlp-solver solve --curve ecdlp-52 --handle <you> --submit https://ecdlp.live`).
- **`worker/`**: Cloudflare Worker (Hono + Static Assets + D1 SQLite) with authoritative server-side BLS12-381, 10-curve anti-malleable verification, and `/api/history` daily `drand` + `h2c` archive.
- **`web/`**: Vite + React 19 + TypeScript + Tailwind CSS v4 archival-minimalist interface (`/`, `/curve/:id`, `/history`, `/how-it-works`, `/algorithms`, `/hall-of-fame`).
- **`.agents/skills/` & `DESIGN.md`**: Customized `impeccable`, `emil-craft`, and `taste-skill` design skills aligned with the `encryptyourthoughts` aesthetic.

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
```
