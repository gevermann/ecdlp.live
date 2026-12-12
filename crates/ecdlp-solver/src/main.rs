use bls12_381::hash_to_curve::{ExpandMsgXmd, HashToCurve};
use bls12_381::{G1Affine, G1Projective, G2Affine};
use chrono::{NaiveDate, Utc};
use clap::{Parser, Subcommand};
use d6_kangaroo_bridge::{
    derive_target_generic, solve_d6_2d_secp256k1, solve_generic_curve, solve_gr_1d_secp256k1,
    verify_scalar_generic, CurveTarget, CustomCurveSpec, SolveConfig, SolveResult, SolverMode,
};
use ecdlp_core::curves::{
    canonical_message_with_binding, validate_binding, validate_handle, CurveId,
};
use ecdlp_core::keygen::derive_public_key;
use ecdlp_core::rho::solve_parallel;
use ecdlp_core::small_curve::get_small_curve;
use ecdlp_core::verify::{sign_with_scalar_and_binding, verify_signature_with_binding};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

const DRAND_CHAIN_HASH: &str = "52db9ba70e0cc0f6eaf7803dd07447a1f5477735fd3f661792ba94600c84e971";
const DRAND_QUICKNET_PUBKEY_HEX: &str = "83cf0f2896adee7eb8b5f01fcad3912212c437e0073e911fb90022d3e760183c8c4b450b6a0a6c3ac6a5776a2d1064510d1fec758c921cc22b0e17e63aaf4bcb5ed66304de9cf809bd274ca73bab4af5a6e9c76a4bc09e76eae8991ef5ece45a";
const DRAND_QUICKNET_DST: &[u8] = b"BLS_SIG_BLS12381G1_XMD:SHA-256_SSWU_RO_NUL_";
const DRAND_GENESIS_TIME: i64 = 1692803367;
const DRAND_PERIOD: i64 = 3;

#[derive(Parser)]
#[command(
    name = "ecdlp-solver",
    version,
    about = "Multi-threaded Crandall-batched Pollard's rho ECDLP solver & offline BLS12-381 verifier for ecdlp.live"
)]
struct Cli {
    #[command(subcommand)]
    command: Commands,
}

#[derive(Subcommand)]
enum Commands {
    /// Fetch today's (or specified date/round) drand beacon, verify BLS12-381, solve ECDLP, sign handle, and optionally submit
    Solve {
        /// Curve to attack: ecdlp-36, ecdlp-52, ecdlp-64, ss-36, or ss-52
        #[arg(long, default_value = "ecdlp-52")]
        curve: String,

        /// Competitor handle (^[A-Za-z0-9_]{1,15}$; leading @ is stripped)
        #[arg(long)]
        handle: String,

        /// Optional case-preserving identity commitment (^[A-Za-z0-9_-]{1,256}$; >512b entropy)
        #[arg(long)]
        binding: Option<String>,

        /// UTC date (YYYY-MM-DD) for daily anchor round (defaults to today UTC)
        #[arg(long)]
        date: Option<String>,

        /// Explicit drand quicknet round number (overrides --date)
        #[arg(long)]
        round: Option<u64>,

        /// Explicit 64-char hex drand randomness (requires --round; skips network fetch)
        #[arg(long)]
        randomness: Option<String>,

        /// Number of worker threads (defaults to available parallelism)
        #[arg(long)]
        threads: Option<usize>,

        /// Override distinguished-point trailing zero bits (1..=30)
        #[arg(long)]
        dp_bits: Option<u32>,

        /// Optional ecdlp.live base URL to POST the verified proof (e.g. https://ecdlp.live)
        #[arg(long)]
        submit: Option<String>,
    },

    /// Verify a proof signature (and drand quicknet BLS12-381 beacon when --beacon-signature or --bundle is supplied) offline
    Verify {
        /// Optional path to a downloaded ecdlp.live proof bundle JSON (overrides individual flags)
        #[arg(long)]
        bundle: Option<String>,

        #[arg(long)]
        curve: Option<String>,

        #[arg(long)]
        round: Option<u64>,

        #[arg(long)]
        randomness: Option<String>,

        /// Optional 96-char hex drand quicknet BLS12-381 G1 beacon signature to verify against the pinned League of Entropy G2 public key
        #[arg(long)]
        beacon_signature: Option<String>,

        #[arg(long)]
        handle: Option<String>,

        /// Optional identity commitment (^[A-Za-z0-9_-]{1,256}$; read automatically from --bundle when present)
        #[arg(long)]
        binding: Option<String>,

        #[arg(long)]
        signature: Option<String>,
    },

    /// Solve bounded 2D GLV-ball (Hexagonal D_6) or 1D interval (Galbraith-Ruprai) ECDLP targets on real curves up to 384 bits
    Kangaroo {
        /// Built-in curve (secp256k1, bn254, pallas, vesta, grumpkin, bls12-381, secp112r1, secp128r1, secp160r1, p256) or "custom"
        #[arg(long, default_value = "secp256k1")]
        curve: String,

        /// Solver mode: d6-2d, d6-wild, gr-1d, gr-1d-classic, vow-1d, gs2d-w1, or gs2d-w2
        #[arg(long, default_value = "d6-2d")]
        mode: String,

        /// Search-space bit width log2(N)
        #[arg(long, default_value_t = 32)]
        bits: u32,

        /// Optional explicit 2D GLV-ball radius R (overrides --bits for 2D modes)
        #[arg(long)]
        radius: Option<i64>,

        /// Target point X coordinate (hex; omit when using --demo-k1)
        #[arg(long)]
        qx: Option<String>,

        /// Target point Y coordinate (hex; omit when using --demo-k1)
        #[arg(long)]
        qy: Option<String>,

        /// Derive and solve a self-verified target Q = [demo_k1]G (1D) or [demo_k1 + demo_k2*lambda]G (2D)
        #[arg(long, allow_hyphen_values = true)]
        demo_k1: Option<i64>,

        /// Optional second GLV coordinate k2 when using --demo-k1 in 2D modes
        #[arg(long, default_value_t = 0, allow_hyphen_values = true)]
        demo_k2: i64,

        /// Worker thread count (defaults to available parallelism)
        #[arg(long)]
        threads: Option<usize>,

        /// Montgomery-batched walks per worker thread
        #[arg(long, default_value_t = 64)]
        batch: usize,

        /// Optional distinguished-point trailing-zero bits (default: auto)
        #[arg(long)]
        dp_bits: Option<u32>,

        /// Optional step table size (64, 128, or 256)
        #[arg(long)]
        step_table: Option<usize>,

        /// Optional wild radius/box fraction rho or b
        #[arg(long)]
        wild_frac: Option<f64>,

        /// Deterministic PRNG / hash salt seed
        #[arg(long, default_value_t = 0x2026_1211)]
        seed: u64,

        /// Custom curve prime modulus p (hex; required when --curve custom)
        #[arg(long)]
        p: Option<String>,

        /// Custom curve coefficient a (hex; required when --curve custom)
        #[arg(long)]
        a: Option<String>,

        /// Custom curve coefficient b (hex; required when --curve custom)
        #[arg(long)]
        b: Option<String>,

        /// Custom curve prime subgroup order r (hex; required when --curve custom)
        #[arg(long)]
        r: Option<String>,

        /// Custom curve generator Gx (hex; required when --curve custom)
        #[arg(long)]
        gx: Option<String>,

        /// Custom curve generator Gy (hex; required when --curve custom)
        #[arg(long)]
        gy: Option<String>,

        /// Optional custom j=0 cube root of unity beta mod p (hex)
        #[arg(long)]
        beta: Option<String>,

        /// Optional custom j=0 GLV eigenvalue lambda mod r (hex)
        #[arg(long)]
        lambda: Option<String>,

        /// Emit machine-readable JSON output
        #[arg(long, default_value_t = false)]
        json: bool,
    },
}

fn parse_kangaroo_mode(s: &str) -> Result<SolverMode, String> {
    match s.trim().to_lowercase().as_str() {
        "d6-2d" => Ok(SolverMode::D6_2d),
        "d6-wild" => Ok(SolverMode::D6Wild),
        "gr-1d" => Ok(SolverMode::Gr1d),
        "gr-1d-classic" => Ok(SolverMode::Gr1dClassic),
        "vow-1d" => Ok(SolverMode::Vow1d),
        "gs2d-w1" => Ok(SolverMode::Gs2dW1),
        "gs2d-w2" => Ok(SolverMode::Gs2dW2),
        other => Err(format!(
            "unknown kangaroo mode '{}' (expected d6-2d, d6-wild, gr-1d, gr-1d-classic, vow-1d, gs2d-w1, or gs2d-w2)",
            other
        )),
    }
}

fn is_2d_kangaroo_mode(mode: SolverMode) -> bool {
    matches!(
        mode,
        SolverMode::D6_2d | SolverMode::D6Wild | SolverMode::Gs2dW1 | SolverMode::Gs2dW2
    )
}

fn dispatch_kangaroo_solve(
    curve_name: &str,
    custom: Option<&CustomCurveSpec<'_>>,
    mode: SolverMode,
    qx: &str,
    qy: &str,
    bits: u32,
    cfg: &SolveConfig,
) -> Result<SolveResult, String> {
    if custom.is_none() && curve_name.eq_ignore_ascii_case("secp256k1") {
        match mode {
            SolverMode::D6_2d => return solve_d6_2d_secp256k1(qx, qy, bits, cfg),
            SolverMode::Gr1d => return solve_gr_1d_secp256k1(qx, qy, bits, cfg),
            _ => {}
        }
    }
    let target = match custom {
        Some(spec) => CurveTarget::Custom(spec),
        None => CurveTarget::Named(curve_name),
    };
    solve_generic_curve(target, mode, qx, qy, bits, cfg)
}

#[derive(Debug, Deserialize)]
struct DrandBeacon {
    round: u64,
    randomness: String,
    signature: String,
}

#[derive(Debug, Serialize)]
struct SubmitPayload {
    curve_id: String,
    round: u64,
    handle: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    binding: Option<String>,
    signature_hex: String,
    client_meta: String,
    compute_ms: u64,
}

#[derive(Debug, Deserialize)]
struct ProofBundleFile {
    drand: ProofBundleDrand,
    #[serde(default)]
    curve: Option<ProofBundleCurve>,
    proof: ProofBundleProof,
}

#[derive(Debug, Deserialize)]
struct ProofBundleCurve {
    id: String,
}

#[derive(Debug, Deserialize)]
struct ProofBundleDrand {
    round: u64,
    #[serde(rename = "randomnessHex")]
    randomness_hex: String,
    #[serde(rename = "signatureHex")]
    signature_hex: String,
}

#[derive(Debug, Deserialize)]
struct ProofBundleProof {
    #[serde(default, rename = "curveId")]
    curve_id: Option<String>,
    handle: String,
    #[serde(default)]
    binding: Option<String>,
    #[serde(rename = "signatureHex")]
    signature_hex: String,
}

fn die(msg: &str) -> ! {
    eprintln!("Error: {}", msg);
    std::process::exit(1);
}

fn strip_hex_prefix(s: &str) -> String {
    s.trim()
        .trim_start_matches("0x")
        .trim_start_matches("0X")
        .chars()
        .filter(|c| !c.is_whitespace())
        .collect::<String>()
        .to_lowercase()
}

fn parse_32_bytes(label: &str, hex_str: &str) -> Result<[u8; 32], String> {
    let cleaned = strip_hex_prefix(hex_str);
    let raw = hex::decode(&cleaned).map_err(|e| format!("invalid {} hex: {}", label, e))?;
    raw.try_into()
        .map_err(|_| format!("{} must be exactly 32 bytes (64 hex chars)", label))
}

/// Cryptographically verify a League of Entropy `drand quicknet` (`bls-unchained-g1-rfc9380`) beacon
/// using pure-Rust BLS12-381 pairing + RFC 9380 SHA-256 hash-to-G1 against the pinned G2 public key.
pub fn verify_drand_quicknet_beacon(
    round: u64,
    randomness_hex: &str,
    signature_hex: &str,
) -> Result<(), String> {
    let rand_bytes = parse_32_bytes("beacon randomness", randomness_hex)?;
    let sig_clean = strip_hex_prefix(signature_hex);
    let sig_raw =
        hex::decode(&sig_clean).map_err(|e| format!("invalid beacon signature hex: {}", e))?;
    let sig_arr: [u8; 48] = sig_raw
        .try_into()
        .map_err(|_| "beacon BLS12-381 G1 signature must be exactly 48 bytes (96 hex chars)".to_string())?;

    // 1. randomness == SHA-256(signature)
    let computed_rand: [u8; 32] = Sha256::digest(sig_arr).into();
    if computed_rand != rand_bytes {
        return Err("drand randomness does not match SHA-256(beacon signature)".to_string());
    }

    // 2. Decompress G1 signature (enforces curve equation + prime-order subgroup check)
    let sig_opt = G1Affine::from_compressed(&sig_arr);
    if !bool::from(sig_opt.is_some()) {
        return Err("beacon signature is not a valid compressed BLS12-381 G1 point".to_string());
    }
    let sig_g1 = sig_opt.unwrap();
    if bool::from(sig_g1.is_identity()) {
        return Err("beacon signature must not be the G1 identity point".to_string());
    }

    // 3. Decompress pinned quicknet G2 group public key
    let pk_raw = hex::decode(DRAND_QUICKNET_PUBKEY_HEX)
        .map_err(|e| format!("internal pinned G2 pubkey decode error: {}", e))?;
    let pk_arr: [u8; 96] = pk_raw
        .try_into()
        .map_err(|_| "internal pinned G2 pubkey length error".to_string())?;
    let pk_g2 = G2Affine::from_compressed(&pk_arr).unwrap();

    // 4. Hash message = SHA-256(be_u64(round)) to G1 via RFC 9380 SSWU_RO_NUL
    let msg_digest: [u8; 32] = Sha256::digest(round.to_be_bytes()).into();
    let hm_proj = <G1Projective as HashToCurve<ExpandMsgXmd<Sha256>>>::hash_to_curve(
        [msg_digest.as_slice()],
        DRAND_QUICKNET_DST,
    );
    let hm_g1 = G1Affine::from(hm_proj);

    // 5. Verify e(sig, G2) == e(H(m), PK)
    let lhs = bls12_381::pairing(&sig_g1, &G2Affine::generator());
    let rhs = bls12_381::pairing(&hm_g1, &pk_g2);
    if lhs != rhs {
        return Err(format!(
            "BLS12-381 pairing verification FAILED for drand quicknet round {}",
            round
        ));
    }
    Ok(())
}

fn http_agent() -> ureq::Agent {
    ureq::AgentBuilder::new()
        .timeout_connect(Duration::from_secs(10))
        .timeout_read(Duration::from_secs(15))
        .timeout_write(Duration::from_secs(15))
        .user_agent(&format!("ecdlp-solver/{}", env!("CARGO_PKG_VERSION")))
        .build()
}

fn daily_round_for_date(date_str: Option<&str>) -> Result<(String, u64), String> {
    let date = match date_str {
        Some(s) => NaiveDate::parse_from_str(s.trim(), "%Y-%m-%d")
            .map_err(|e| format!("invalid date '{}': {}", s, e))?,
        None => Utc::now().date_naive(),
    };
    let midnight = date
        .and_hms_opt(0, 0, 0)
        .ok_or_else(|| "invalid midnight timestamp".to_string())?
        .and_utc()
        .timestamp();
    let diff = midnight - DRAND_GENESIS_TIME;
    if diff < 0 {
        return Err("date predates drand quicknet genesis (2023-08-23)".to_string());
    }
    let round = ((diff + DRAND_PERIOD - 1) / DRAND_PERIOD + 1) as u64;
    Ok((date.format("%Y-%m-%d").to_string(), round))
}

fn fetch_drand_beacon(agent: &ureq::Agent, round: u64) -> Result<DrandBeacon, String> {
    let urls = [
        format!("https://api.drand.sh/{}/public/{}", DRAND_CHAIN_HASH, round),
        format!(
            "https://drand.cloudflare.com/{}/public/{}",
            DRAND_CHAIN_HASH, round
        ),
    ];
    let mut last_err = String::new();
    for url in &urls {
        let resp = match agent.get(url).call() {
            Ok(r) => r,
            Err(e) => {
                last_err = format!("{}: {}", url, e);
                continue;
            }
        };
        let b: DrandBeacon = match resp.into_json() {
            Ok(parsed) => parsed,
            Err(e) => {
                last_err = format!("{} JSON decode error: {}", url, e);
                continue;
            }
        };
        if b.round != round {
            last_err = format!("{} returned round {} (expected {})", url, b.round, round);
            continue;
        }
        if let Err(e) = verify_drand_quicknet_beacon(round, &b.randomness, &b.signature) {
            last_err = format!("{} failed BLS12-381 verification: {}", url, e);
            continue;
        }
        return Ok(b);
    }
    Err(format!("failed to fetch & verify drand round {}: {}", round, last_err))
}

fn submit_proof_with_retries(
    agent: &ureq::Agent,
    endpoint: &str,
    body: &SubmitPayload,
) -> Result<String, (Option<u16>, String)> {
    let payload_val = serde_json::to_value(body).map_err(|e| (None, e.to_string()))?;
    let mut last_err = (None, "unknown error".to_string());

    for attempt in 0..3u32 {
        if attempt > 0 {
            let delay = Duration::from_millis(500 * (1u64 << (attempt - 1)));
            eprintln!(
                "[submit] Transient error, retrying in {}ms (attempt {}/3)...",
                delay.as_millis(),
                attempt + 1
            );
            std::thread::sleep(delay);
        }

        match agent.post(endpoint).send_json(payload_val.clone()) {
            Ok(resp) => return Ok(resp.into_string().unwrap_or_default()),
            Err(ureq::Error::Status(code, resp)) => {
                let text = resp.into_string().unwrap_or_default();
                // Do not retry permanent 4xx rejections (400/409/422); retry 429 & 5xx
                if (400..500).contains(&code) && code != 429 {
                    return Err((Some(code), text));
                }
                last_err = (Some(code), text);
            }
            Err(e) => {
                last_err = (None, e.to_string());
            }
        }
    }
    Err(last_err)
}

fn main() {
    let cli = Cli::parse();
    match cli.command {
        Commands::Solve {
            curve,
            handle,
            binding,
            date,
            round,
            randomness,
            threads,
            dp_bits,
            submit,
        } => {
            let cid = CurveId::from_str(curve.trim())
                .unwrap_or_else(|| die(&format!("Unknown curve: {}", curve)));
            let sc = get_small_curve(cid).unwrap_or_else(|| {
                die(&format!(
                    "ecdlp-solver targets <=64-bit curves (ecdlp-36, ecdlp-52, ecdlp-64, ss-36, ss-52; got {})",
                    curve
                ))
            });
            let clean_handle = handle.trim().trim_start_matches('@').to_string();
            if !validate_handle(&clean_handle) {
                die(&format!(
                    "Invalid handle '{}': must match ^[A-Za-z0-9_]{{1,15}}$",
                    clean_handle
                ));
            }
            let clean_binding: Option<String> = binding
                .as_deref()
                .map(str::trim)
                .filter(|b| !b.is_empty())
                .map(|b| {
                    if !validate_binding(b) {
                        die(&format!(
                            "Invalid --binding '{}': must match ^[A-Za-z0-9_-]{{1,256}}$",
                            b
                        ));
                    }
                    b.to_string()
                });
            if let Some(bits) = dp_bits {
                if !(1..=30).contains(&bits) {
                    die(&format!(
                        "Invalid --dp-bits {}: must be between 1 and 30",
                        bits
                    ));
                }
            }
            if randomness.is_some() && round.is_none() {
                die("--randomness requires an explicit --round so beacon inputs stay bound");
            }

            let agent = http_agent();
            let (utc_label, target_round) = match round {
                Some(r) => (format!("round-{}", r), r),
                None => daily_round_for_date(date.as_deref()).unwrap_or_else(|e| die(&e)),
            };

            let (rand_hex, beacon_sig_hex) = match randomness {
                Some(r) => (strip_hex_prefix(&r), None),
                None => {
                    eprintln!(
                        "[drand] Fetching quicknet round {} ({})...",
                        target_round, utc_label
                    );
                    let beacon =
                        fetch_drand_beacon(&agent, target_round).unwrap_or_else(|e| die(&e));
                    eprintln!(
                        "[drand] Verified BLS12-381 signature & randomness: {}",
                        beacon.randomness
                    );
                    (beacon.randomness.to_lowercase(), Some(beacon.signature.to_lowercase()))
                }
            };

            let rand_bytes = parse_32_bytes("randomness", &rand_hex).unwrap_or_else(|e| die(&e));

            let pk =
                derive_public_key(cid, target_round, &rand_bytes).unwrap_or_else(|e| die(&e));
            let qx_raw = hex::decode(&pk.x_hex).unwrap_or_else(|e| die(&e.to_string()));
            let qy_raw = hex::decode(pk.y_hex.as_deref().unwrap_or(""))
                .unwrap_or_else(|e| die(&e.to_string()));
            let qx = sc.decode_coord(&qx_raw).unwrap_or_else(|e| die(&e));
            let qy = sc.decode_coord(&qy_raw).unwrap_or_else(|e| die(&e));

            let nthreads = threads
                .map(|t| t.max(1))
                .unwrap_or_else(|| {
                    std::thread::available_parallelism()
                        .map(|n| n.get())
                        .unwrap_or(4)
                });

            eprintln!(
                "[target] curve={} round={} counter={} Q=0x{}",
                cid.as_str(),
                target_round,
                pk.counter,
                pk.compressed_hex
            );
            eprintln!(
                "[solver] Launching {} worker threads (128 Crandall-batched negation-map walks/thread)...",
                nthreads
            );

            let start = Instant::now();
            let last_print_ms = Arc::new(AtomicU64::new(0));
            let progress_cb = {
                let last_print_ms = Arc::clone(&last_print_ms);
                Arc::new(move |ops: u64, dps: u64| {
                    let ms = start.elapsed().as_millis() as u64;
                    let prev = last_print_ms.load(Ordering::Relaxed);
                    if ms.saturating_sub(prev) >= 500
                        && last_print_ms
                            .compare_exchange(prev, ms, Ordering::Relaxed, Ordering::Relaxed)
                            .is_ok()
                    {
                        let secs = ms as f64 / 1000.0;
                        let rate = ops as f64 / secs.max(0.001) / 1e6;
                        eprintln!(
                            "[progress] {:6.2}s | {:>12} ops ({:.2} M ops/s) | {:>8} DPs",
                            secs, ops, rate, dps
                        );
                    }
                })
            };

            let seed = Utc::now().timestamp_nanos_opt().unwrap_or(1) as u64 ^ target_round;
            let stats = solve_parallel(sc, qx, qy, nthreads, dp_bits, seed, Some(progress_cb));
            let elapsed = start.elapsed();
            let rate = stats.total_ops as f64 / elapsed.as_secs_f64().max(1e-6) / 1e6;

            let scalar_hex = hex::encode(sc.encode_coord(stats.scalar));
            eprintln!(
                "[SOLVED] d = 0x{} in {:.3}s ({} ops @ {:.2} M ops/s, {} DPs)",
                scalar_hex,
                elapsed.as_secs_f64(),
                stats.total_ops,
                rate,
                stats.total_dps
            );

            let sig_hex = sign_with_scalar_and_binding(
                cid,
                target_round,
                &clean_handle,
                &scalar_hex,
                clean_binding.as_deref(),
            )
            .unwrap_or_else(|e| die(&e));
            let check = verify_signature_with_binding(
                cid,
                target_round,
                &rand_bytes,
                &clean_handle,
                &sig_hex,
                clean_binding.as_deref(),
            )
            .unwrap_or_else(|e| die(&e));
            if !check.valid {
                die("self-verification of signature failed!");
            }

            let payload_msg = canonical_message_with_binding(
                cid,
                target_round,
                &clean_handle,
                clean_binding.as_deref(),
            );
            let mut out = serde_json::json!({
                "curve_id": cid.as_str(),
                "round": target_round,
                "randomness_hex": rand_hex,
                "beacon_signature_hex": beacon_sig_hex,
                "public_key_compressed": pk.compressed_hex,
                "handle": clean_handle,
                "message": payload_msg,
                "signature_hex": sig_hex,
                "solve_compute_ms": elapsed.as_millis() as u64,
                "total_ops": stats.total_ops,
                "ops_per_sec": (rate * 1e6) as u64,
                "threads": nthreads,
                "self_verified": check.valid
            });
            if let Some(ref b) = clean_binding {
                out["binding"] = serde_json::json!(b);
            }
            println!("{}", serde_json::to_string_pretty(&out).unwrap_or_default());

            if let Some(base_url) = submit {
                let endpoint = format!("{}/api/submissions", base_url.trim().trim_end_matches('/'));
                eprintln!("[submit] POST {} ...", endpoint);
                let body = SubmitPayload {
                    curve_id: cid.as_str().to_string(),
                    round: target_round,
                    handle: clean_handle,
                    binding: clean_binding,
                    signature_hex: sig_hex,
                    client_meta: format!(
                        "ecdlp-solver-rust/{} ({} threads, {:.2}s compute, {:.1}M ops/s)",
                        env!("CARGO_PKG_VERSION"),
                        nthreads,
                        elapsed.as_secs_f64(),
                        rate
                    ),
                    compute_ms: elapsed.as_millis() as u64,
                };
                match submit_proof_with_retries(&agent, &endpoint, &body) {
                    Ok(text) => eprintln!("[submit] ACCEPTED: {}", text),
                    Err((Some(code), text)) => {
                        eprintln!("[submit] HTTP {}: {}", code, text);
                        std::process::exit(2);
                    }
                    Err((None, msg)) => {
                        eprintln!("[submit] Network error: {}", msg);
                        std::process::exit(2);
                    }
                }
            }
        }
        Commands::Verify {
            bundle,
            curve,
            round,
            randomness,
            beacon_signature,
            handle,
            binding,
            signature,
        } => {
            let (curve_s, target_round, rand_s, bsig_opt, handle_s, binding_opt, sig_s) =
                if let Some(bundle_path) = bundle {
                    let text = std::fs::read_to_string(&bundle_path)
                        .unwrap_or_else(|e| die(&format!("failed to read {}: {}", bundle_path, e)));
                    let parsed: ProofBundleFile = serde_json::from_str(&text)
                        .unwrap_or_else(|e| die(&format!("invalid proof bundle JSON: {}", e)));
                    let bundle_curve_id = parsed
                        .proof
                        .curve_id
                        .or_else(|| parsed.curve.map(|c| c.id))
                        .unwrap_or_else(|| {
                            die("invalid proof bundle JSON: missing `curve.id` or `proof.curveId`")
                        });
                    let bundle_binding = parsed
                        .proof
                        .binding
                        .as_deref()
                        .map(str::trim)
                        .filter(|b| !b.is_empty())
                        .map(str::to_string);
                    let cli_binding = binding
                        .as_deref()
                        .map(str::trim)
                        .filter(|b| !b.is_empty())
                        .map(str::to_string);
                    if let (Some(ref cli_b), Some(ref bun_b)) = (&cli_binding, &bundle_binding) {
                        if cli_b != bun_b {
                            die("--binding flag does not match proof.binding inside --bundle");
                        }
                    }
                    (
                        bundle_curve_id,
                        parsed.drand.round,
                        parsed.drand.randomness_hex,
                        Some(parsed.drand.signature_hex),
                        parsed.proof.handle,
                        bundle_binding.or(cli_binding),
                        parsed.proof.signature_hex,
                    )
                } else {
                    (
                        curve.unwrap_or_else(|| die("--curve is required unless --bundle is given")),
                        round.unwrap_or_else(|| die("--round is required unless --bundle is given")),
                        randomness
                            .unwrap_or_else(|| die("--randomness is required unless --bundle is given")),
                        beacon_signature,
                        handle.unwrap_or_else(|| die("--handle is required unless --bundle is given")),
                        binding
                            .as_deref()
                            .map(str::trim)
                            .filter(|b| !b.is_empty())
                            .map(str::to_string),
                        signature
                            .unwrap_or_else(|| die("--signature is required unless --bundle is given")),
                    )
                };

            let cid = CurveId::from_str(curve_s.trim())
                .unwrap_or_else(|| die(&format!("Unknown curve: {}", curve_s)));
            let clean_handle = handle_s.trim().trim_start_matches('@');
            if let Some(ref b) = binding_opt {
                if !validate_binding(b) {
                    die(&format!(
                        "Invalid binding '{}': must match ^[A-Za-z0-9_-]{{1,256}}$",
                        b
                    ));
                }
            }
            let rand_bytes = parse_32_bytes("randomness", &rand_s).unwrap_or_else(|e| die(&e));

            let bls_verified = if let Some(ref bsig) = bsig_opt {
                verify_drand_quicknet_beacon(target_round, &rand_s, bsig)
                    .unwrap_or_else(|e| die(&e));
                true
            } else {
                eprintln!("[warn] --beacon-signature omitted; skipping BLS12-381 drand pairing check");
                false
            };

            let res = verify_signature_with_binding(
                cid,
                target_round,
                &rand_bytes,
                clean_handle,
                &sig_s,
                binding_opt.as_deref(),
            )
            .unwrap_or_else(|e| die(&e));
            let mut report = serde_json::json!({
                "valid": res.valid,
                "bls12_381_beacon_verified": bls_verified,
                "curve_id": res.curve_id,
                "round": res.round,
                "handle": res.handle,
                "message": res.message,
                "normalized_signature_hex": res.normalized_signature_hex,
                "public_key": res.public_key,
                "error": res.error,
            });
            if let Some(ref b) = res.binding {
                report["binding"] = serde_json::json!(b);
            }
            println!("{}", serde_json::to_string_pretty(&report).unwrap_or_default());
            if !res.valid {
                std::process::exit(1);
            }
        }
        Commands::Kangaroo {
            curve,
            mode,
            bits,
            radius,
            qx,
            qy,
            demo_k1,
            demo_k2,
            threads,
            batch,
            dp_bits,
            step_table,
            wild_frac,
            seed,
            p,
            a,
            b,
            r,
            gx,
            gy,
            beta,
            lambda,
            json,
        } => {
            let parsed_mode = parse_kangaroo_mode(&mode).unwrap_or_else(|e| die(&e));
            let is_custom = curve.eq_ignore_ascii_case("custom");
            let custom_spec = if is_custom {
                Some(CustomCurveSpec {
                    name: "custom",
                    p_hex: p.as_deref().unwrap_or_else(|| die("--p is required when --curve custom")),
                    a_hex: a.as_deref().unwrap_or_else(|| die("--a is required when --curve custom")),
                    b_hex: b.as_deref().unwrap_or_else(|| die("--b is required when --curve custom")),
                    r_hex: r.as_deref().unwrap_or_else(|| die("--r is required when --curve custom")),
                    gx_hex: gx.as_deref().unwrap_or_else(|| die("--gx is required when --curve custom")),
                    gy_hex: gy.as_deref().unwrap_or_else(|| die("--gy is required when --curve custom")),
                    beta_hex: beta.as_deref(),
                    lambda_hex: lambda.as_deref(),
                })
            } else {
                None
            };
            let curve_target = match custom_spec.as_ref() {
                Some(spec) => CurveTarget::Custom(spec),
                None => CurveTarget::Named(curve.as_str()),
            };

            let (target_qx, target_qy, expected_scalar) = if let Some(k1) = demo_k1 {
                let derived = derive_target_generic(
                    curve_target,
                    is_2d_kangaroo_mode(parsed_mode),
                    k1,
                    demo_k2,
                )
                .unwrap_or_else(|e| die(&format!("failed to derive demo target: {}", e)));
                (derived.qx_hex, derived.qy_hex, Some(derived.scalar_hex))
            } else {
                let qx_s = qx
                    .map(|s| strip_hex_prefix(&s))
                    .unwrap_or_else(|| die("--qx and --qy are required unless --demo-k1 is provided"));
                let qy_s = qy
                    .map(|s| strip_hex_prefix(&s))
                    .unwrap_or_else(|| die("--qx and --qy are required unless --demo-k1 is provided"));
                (qx_s, qy_s, None)
            };

            let n_threads = threads.unwrap_or_else(|| {
                std::thread::available_parallelism()
                    .map(|n| n.get())
                    .unwrap_or(4)
            });
            let cfg = SolveConfig {
                threads: n_threads,
                batch_size: batch,
                dp_bits,
                step_table_len: step_table,
                wild_frac,
                radius,
                seed,
                quiet: json,
            };

            let res = dispatch_kangaroo_solve(
                &curve,
                custom_spec.as_ref(),
                parsed_mode,
                &target_qx,
                &target_qy,
                bits,
                &cfg,
            )
            .unwrap_or_else(|e| die(&format!("kangaroo solve failed: {}", e)));

            let verified = verify_scalar_generic(
                curve_target,
                &target_qx,
                &target_qy,
                &res.scalar_hex,
            )
            .unwrap_or_else(|e| die(&format!("scalar verification error: {}", e)));
            if !verified {
                die("internal error: recovered scalar failed [x]G == Q verification");
            }
            if let Some(ref exp) = expected_scalar {
                if &res.scalar_hex != exp {
                    die(&format!(
                        "internal error: recovered scalar {} does not match demo secret {}",
                        res.scalar_hex, exp
                    ));
                }
            }

            let mops = if res.wall_secs > 0.0 {
                (res.total_ops as f64) / (res.wall_secs * 1e6)
            } else {
                0.0
            };
            if json {
                let report = serde_json::json!({
                    "curve": curve,
                    "mode": parsed_mode.as_str(),
                    "bits": bits,
                    "verified": verified,
                    "scalar_hex": res.scalar_hex,
                    "qx_hex": target_qx,
                    "qy_hex": target_qy,
                    "total_ops": res.total_ops,
                    "walk_ops": res.walk_ops,
                    "la_ops": res.la_ops,
                    "rst_ops": res.rst_ops,
                    "dps": res.dps,
                    "wall_secs": res.wall_secs,
                    "mops_per_sec": mops,
                });
                println!("{}", serde_json::to_string_pretty(&report).unwrap_or_default());
            } else {
                println!(
                    "[verified {} {}] bits={} threads={} ops={} (walk={} la={} rst={} dps={}) time={:.3}s ({:.2} Mops/s)\n  scalar = 0x{}",
                    curve,
                    parsed_mode.as_str(),
                    bits,
                    n_threads,
                    res.total_ops,
                    res.walk_ops,
                    res.la_ops,
                    res.rst_ops,
                    res.dps,
                    res.wall_secs,
                    mops,
                    res.scalar_hex
                );
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const LIVE_ROUND: u64 = 34541812;
    const LIVE_RANDOMNESS: &str =
        "19eea97251b48b310fa7895c4940c17507d52c0b3a5a03f99a0627fe9a10de1e";
    const LIVE_SIGNATURE: &str =
        "b46ce4d926e628e81aba6772c633bf011ba6046e4bec609302141b8cd3906764b44ab0e212fa56e900baf021256b2e14";

    #[test]
    fn test_bls12_381_verifies_live_drand_quicknet_beacon() {
        assert!(verify_drand_quicknet_beacon(LIVE_ROUND, LIVE_RANDOMNESS, LIVE_SIGNATURE).is_ok());
    }

    #[test]
    fn test_bls12_381_rejects_wrong_round_or_tampered_signature() {
        // Wrong round fails pairing
        assert!(
            verify_drand_quicknet_beacon(LIVE_ROUND + 1, LIVE_RANDOMNESS, LIVE_SIGNATURE).is_err()
        );
        // Tampered randomness fails SHA-256 check
        let bad_rand = format!("00{}", &LIVE_RANDOMNESS[2..]);
        assert!(verify_drand_quicknet_beacon(LIVE_ROUND, &bad_rand, LIVE_SIGNATURE).is_err());
        // Tampered signature fails point decompression or pairing
        let bad_sig = format!("00{}", &LIVE_SIGNATURE[2..]);
        let forged_rand = hex::encode(Sha256::digest(hex::decode(&bad_sig).unwrap()));
        assert!(verify_drand_quicknet_beacon(LIVE_ROUND, &forged_rand, &bad_sig).is_err());
    }

    #[test]
    fn test_parses_live_api_proof_bundle_schema() {
        let json = r#"{
            "schema": "ecdlp.live/offline-verification-bundle/v1",
            "drand": {
                "round": 34570612,
                "randomnessHex": "d4d4d8ddd26e605073576945d3d7601fe0fd1030a640502b3d7f777345f6bfe1",
                "signatureHex": "908edda06c0ee0a639fd786e5d21e633c3aa2d3455e3b88dd3b502441f26084da742574032a7c468cd4f2cc4ab3b58c1"
            },
            "curve": {
                "id": "ecdlp-36"
            },
            "proof": {
                "id": 6,
                "handle": "grittygrease",
                "signatureHex": "0077cdcfdb075d224f2d"
            }
        }"#;
        let parsed: ProofBundleFile = serde_json::from_str(json).expect("bundle parses");
        let cid_str = parsed
            .proof
            .curve_id
            .or_else(|| parsed.curve.map(|c| c.id))
            .expect("curve id present");
        let cid = CurveId::from_str(&cid_str).expect("valid curve id");
        let rand = parse_32_bytes("randomness", &parsed.drand.randomness_hex).unwrap();
        verify_drand_quicknet_beacon(
            parsed.drand.round,
            &parsed.drand.randomness_hex,
            &parsed.drand.signature_hex,
        )
        .expect("live drand beacon verifies");
        let res = verify_signature_with_binding(
            cid,
            parsed.drand.round,
            &rand,
            &parsed.proof.handle,
            &parsed.proof.signature_hex,
            parsed.proof.binding.as_deref(),
        )
        .expect("sig verifies");
        assert!(res.valid);
        assert!(res.binding.is_none());
    }

    #[test]
    fn test_parses_bound_proof_bundle_and_verifies_ecdlp36() {
        let rand = parse_32_bytes("randomness", LIVE_RANDOMNESS).unwrap();
        let sc = get_small_curve(CurveId::Ecdlp36).unwrap();
        let pk = derive_public_key(CurveId::Ecdlp36, LIVE_ROUND, &rand).unwrap();
        let qx = sc.decode_coord(&hex::decode(&pk.x_hex).unwrap()).unwrap();
        let qy = sc.decode_coord(&hex::decode(pk.y_hex.as_ref().unwrap()).unwrap()).unwrap();
        let stats = solve_parallel(sc, qx, qy, 2, None, 42, None);
        let scalar_hex = hex::encode(sc.encode_coord(stats.scalar));

        let binding = "Commit_512b_AbCdEf0123456789_-0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123";
        let sig_hex = sign_with_scalar_and_binding(
            CurveId::Ecdlp36,
            LIVE_ROUND,
            "anon_1",
            &scalar_hex,
            Some(binding),
        )
        .unwrap();

        let json = serde_json::json!({
            "schema": "ecdlp.live/offline-verification-bundle/v1",
            "drand": {
                "round": LIVE_ROUND,
                "randomnessHex": LIVE_RANDOMNESS,
                "signatureHex": LIVE_SIGNATURE,
            },
            "curve": { "id": "ecdlp-36" },
            "proof": {
                "id": 999,
                "handle": "anon_1",
                "binding": binding,
                "signatureHex": sig_hex,
            }
        })
        .to_string();

        let parsed: ProofBundleFile = serde_json::from_str(&json).expect("bound bundle parses");
        assert_eq!(parsed.proof.binding.as_deref(), Some(binding));

        let res = verify_signature_with_binding(
            CurveId::Ecdlp36,
            parsed.drand.round,
            &rand,
            &parsed.proof.handle,
            &parsed.proof.signature_hex,
            parsed.proof.binding.as_deref(),
        )
        .unwrap();
        assert!(res.valid);
        assert_eq!(res.binding.as_deref(), Some(binding));
        assert!(res.message.ends_with(&format!("|{}", binding)));

        // Stripping binding must fail verification
        let unbound = verify_signature_with_binding(
            CurveId::Ecdlp36,
            parsed.drand.round,
            &rand,
            &parsed.proof.handle,
            &parsed.proof.signature_hex,
            None,
        )
        .unwrap();
        assert!(!unbound.valid);
    }

    #[test]
    fn test_kangaroo_mode_parser_and_solves() {
        assert_eq!(parse_kangaroo_mode("d6-2d").unwrap(), SolverMode::D6_2d);
        assert_eq!(parse_kangaroo_mode("gr-1d").unwrap(), SolverMode::Gr1d);
        assert!(parse_kangaroo_mode("invalid-mode").is_err());

        let cfg = SolveConfig {
            threads: 4,
            batch_size: 32,
            dp_bits: Some(4),
            step_table_len: None,
            wild_frac: None,
            radius: None,
            seed: 0x5151_2026,
            quiet: true,
        };

        // Dedicated Solinas secp256k1 D_6 2D GLV-ball path
        let t_k1 = derive_target_generic("secp256k1".into(), true, 1201, -733).unwrap();
        let r_k1 = dispatch_kangaroo_solve(
            "secp256k1",
            None,
            SolverMode::D6_2d,
            &t_k1.qx_hex,
            &t_k1.qy_hex,
            24,
            &cfg,
        )
        .unwrap();
        assert_eq!(r_k1.scalar_hex, t_k1.scalar_hex);
        assert!(
            verify_scalar_generic("secp256k1".into(), &t_k1.qx_hex, &t_k1.qy_hex, &r_k1.scalar_hex)
                .unwrap()
        );

        // Generic CIOS path: 381-bit BLS12-381 G1 (d6-2d) & secp112r1 (gr-1d)
        let t_bls = derive_target_generic("bls12-381".into(), true, -911, 523).unwrap();
        let r_bls = dispatch_kangaroo_solve(
            "bls12-381",
            None,
            SolverMode::D6_2d,
            &t_bls.qx_hex,
            &t_bls.qy_hex,
            24,
            &cfg,
        )
        .unwrap();
        assert_eq!(r_bls.scalar_hex, t_bls.scalar_hex);

        let t_112 = derive_target_generic("secp112r1".into(), false, -2_345_678, 0).unwrap();
        let r_112 = dispatch_kangaroo_solve(
            "secp112r1",
            None,
            SolverMode::Gr1d,
            &t_112.qx_hex,
            &t_112.qy_hex,
            24,
            &cfg,
        )
        .unwrap();
        assert_eq!(r_112.scalar_hex, t_112.scalar_hex);
    }
}
