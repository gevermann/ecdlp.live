use chrono::{NaiveDate, Utc};
use clap::{Parser, Subcommand};
use ecdlp_core::curves::{canonical_message, validate_handle, CurveId};
use ecdlp_core::keygen::derive_public_key;
use ecdlp_core::rho::solve_parallel;
use ecdlp_core::small_curve::get_small_curve;
use ecdlp_core::verify::{sign_with_scalar, verify_signature};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use std::time::Instant;

const DRAND_CHAIN_HASH: &str = "52db9ba70e0cc0f6eaf7803dd07447a1f5477735fd3f661792ba94600c84e971";
const DRAND_GENESIS_TIME: i64 = 1692803367;
const DRAND_PERIOD: i64 = 3;

#[derive(Parser)]
#[command(
    name = "ecdlp-solver",
    version,
    about = "Multi-threaded Montgomery-batched Pollard's rho ECDLP solver for ecdlp.live"
)]
struct Cli {
    #[command(subcommand)]
    command: Commands,
}

#[derive(Subcommand)]
enum Commands {
    /// Fetch today's (or specified date/round) drand beacon, solve ECDLP, sign handle, and optionally submit
    Solve {
        /// Curve to attack: ecdlp-36, ecdlp-52, or ecdlp-64
        #[arg(long, default_value = "ecdlp-52")]
        curve: String,

        /// Competitor handle (^[A-Za-z0-9_]{1,15}$, Twitter/X handle rules)
        #[arg(long)]
        handle: String,

        /// UTC date (YYYY-MM-DD) for daily anchor round (defaults to today UTC)
        #[arg(long)]
        date: Option<String>,

        /// Explicit drand quicknet round number (overrides --date)
        #[arg(long)]
        round: Option<u64>,

        /// Explicit 64-char hex drand randomness (skips network fetch if provided with --round)
        #[arg(long)]
        randomness: Option<String>,

        /// Number of worker threads (defaults to available parallelism)
        #[arg(long)]
        threads: Option<usize>,

        /// Override distinguished-point trailing zero bits
        #[arg(long)]
        dp_bits: Option<u32>,

        /// Optional ecdlp.live base URL to POST the verified proof (e.g. https://ecdlp.live)
        #[arg(long)]
        submit: Option<String>,
    },

    /// Verify a signature against a drand beacon locally
    Verify {
        #[arg(long)]
        curve: String,
        #[arg(long)]
        round: u64,
        #[arg(long)]
        randomness: String,
        #[arg(long)]
        handle: String,
        #[arg(long)]
        signature: String,
    },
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
    signature_hex: String,
    client_meta: String,
    compute_ms: u64,
}

fn daily_round_for_date(date_str: Option<&str>) -> Result<(String, u64), String> {
    let date = match date_str {
        Some(s) => NaiveDate::parse_from_str(s, "%Y-%m-%d")
            .map_err(|e| format!("invalid date '{}': {}", s, e))?,
        None => Utc::now().date_naive(),
    };
    let midnight = date
        .and_hms_opt(0, 0, 0)
        .unwrap()
        .and_utc()
        .timestamp();
    let diff = midnight - DRAND_GENESIS_TIME;
    if diff < 0 {
        return Err("date predates drand quicknet genesis".to_string());
    }
    let round = ((diff + DRAND_PERIOD - 1) / DRAND_PERIOD + 1) as u64;
    Ok((date.format("%Y-%m-%d").to_string(), round))
}

fn fetch_drand_beacon(round: u64) -> Result<DrandBeacon, String> {
    let urls = [
        format!("https://api.drand.sh/{}/public/{}", DRAND_CHAIN_HASH, round),
        format!("https://drand.cloudflare.com/{}/public/{}", DRAND_CHAIN_HASH, round),
    ];
    let mut last_err = String::new();
    for url in &urls {
        match ureq::get(url).call() {
            Ok(resp) => {
                let b: DrandBeacon = resp
                    .into_json()
                    .map_err(|e| format!("JSON decode error from {}: {}", url, e))?;
                if b.round != round {
                    return Err(format!("drand returned round {} (expected {})", b.round, round));
                }
                // Check randomness == SHA256(signature)
                let sig_bytes = hex::decode(&b.signature)
                    .map_err(|e| format!("bad beacon signature hex: {}", e))?;
                let computed = hex::encode(Sha256::digest(&sig_bytes));
                if computed != b.randomness.to_lowercase() {
                    return Err("drand randomness != SHA256(signature)!".to_string());
                }
                return Ok(b);
            }
            Err(e) => {
                last_err = format!("{}: {}", url, e);
            }
        }
    }
    Err(format!("failed to fetch drand round {}: {}", round, last_err))
}

fn main() {
    let cli = Cli::parse();
    match cli.command {
        Commands::Solve {
            curve,
            handle,
            date,
            round,
            randomness,
            threads,
            dp_bits,
            submit,
        } => {
            let cid = CurveId::from_str(&curve).unwrap_or_else(|| {
                eprintln!("Unknown curve: {}", curve);
                std::process::exit(1);
            });
            let sc = get_small_curve(cid).unwrap_or_else(|| {
                eprintln!("ecdlp-solver targets 36/52/64-bit curves (got {})", curve);
                std::process::exit(1);
            });
            if !validate_handle(&handle) {
                eprintln!("Invalid handle '{}': must match ^[A-Za-z0-9_]{{1,15}}$ (Twitter/X handle rules)", handle);
                std::process::exit(1);
            }

            let (utc_label, target_round) = match round {
                Some(r) => (format!("round-{}", r), r),
                None => daily_round_for_date(date.as_deref()).unwrap_or_else(|e| {
                    eprintln!("Error: {}", e);
                    std::process::exit(1);
                }),
            };

            let rand_hex = match randomness {
                Some(r) => r.trim().to_lowercase(),
                None => {
                    eprintln!("[drand] Fetching quicknet round {} ({})...", target_round, utc_label);
                    let beacon = fetch_drand_beacon(target_round).unwrap_or_else(|e| {
                        eprintln!("Error: {}", e);
                        std::process::exit(1);
                    });
                    eprintln!("[drand] Verified SHA256(sig) == randomness: {}", beacon.randomness);
                    beacon.randomness
                }
            };

            let rand_bytes: [u8; 32] = hex::decode(&rand_hex)
                .expect("valid 64-char hex randomness")
                .try_into()
                .expect("32 bytes");

            let pk = derive_public_key(cid, target_round, &rand_bytes).unwrap();
            let qx = sc.decode_coord(&hex::decode(&pk.x_hex).unwrap()).unwrap();
            let qy = sc
                .decode_coord(&hex::decode(pk.y_hex.as_ref().unwrap()).unwrap())
                .unwrap();

            let nthreads = threads.unwrap_or_else(|| {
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
                "[solver] Launching {} worker threads (128 batched Montgomery walks/thread)...",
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

            let sig_hex = sign_with_scalar(cid, target_round, &handle, &scalar_hex).unwrap();
            let check = verify_signature(cid, target_round, &rand_bytes, &handle, &sig_hex).unwrap();
            assert!(check.valid, "self-verification of signature failed!");

            let payload_msg = canonical_message(cid, target_round, &handle);
            let out = serde_json::json!({
                "curve_id": cid.as_str(),
                "round": target_round,
                "randomness_hex": rand_hex,
                "public_key_compressed": pk.compressed_hex,
                "handle": handle,
                "message": payload_msg,
                "signature_hex": sig_hex,
                "solve_compute_ms": elapsed.as_millis() as u64,
                "total_ops": stats.total_ops,
                "ops_per_sec": (rate * 1e6) as u64,
                "threads": nthreads,
                "self_verified": check.valid
            });
            println!("{}", serde_json::to_string_pretty(&out).unwrap());

            if let Some(base_url) = submit {
                let endpoint = format!("{}/api/submissions", base_url.trim_end_matches('/'));
                eprintln!("[submit] POST {} ...", endpoint);
                let body = SubmitPayload {
                    curve_id: cid.as_str().to_string(),
                    round: target_round,
                    handle: handle.clone(),
                    signature_hex: sig_hex,
                    client_meta: format!(
                        "ecdlp-solver-rust/1.3.0 ({} threads, {:.2}s compute, {:.1}M ops/s)",
                        nthreads,
                        elapsed.as_secs_f64(),
                        rate
                    ),
                    compute_ms: elapsed.as_millis() as u64,
                };
                match ureq::post(&endpoint).send_json(serde_json::to_value(&body).unwrap()) {
                    Ok(resp) => {
                        let text = resp.into_string().unwrap_or_default();
                        eprintln!("[submit] ACCEPTED: {}", text);
                    }
                    Err(ureq::Error::Status(code, resp)) => {
                        let text = resp.into_string().unwrap_or_default();
                        eprintln!("[submit] HTTP {}: {}", code, text);
                        std::process::exit(2);
                    }
                    Err(e) => {
                        eprintln!("[submit] Network error: {}", e);
                        std::process::exit(2);
                    }
                }
            }
        }
        Commands::Verify {
            curve,
            round,
            randomness,
            handle,
            signature,
        } => {
            let cid = CurveId::from_str(&curve).expect("valid curve");
            let rand_bytes: [u8; 32] = hex::decode(randomness.trim())
                .expect("valid hex")
                .try_into()
                .expect("32 bytes");
            let res = verify_signature(cid, round, &rand_bytes, &handle, &signature).unwrap();
            println!("{}", serde_json::to_string_pretty(&res).unwrap());
            if !res.valid {
                std::process::exit(1);
            }
        }
    }
}
