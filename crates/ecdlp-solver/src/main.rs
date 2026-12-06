use bls12_381::hash_to_curve::{ExpandMsgXmd, HashToCurve};
use bls12_381::{G1Affine, G1Projective, G2Affine};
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

        #[arg(long)]
        signature: Option<String>,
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

            let sig_hex = sign_with_scalar(cid, target_round, &clean_handle, &scalar_hex)
                .unwrap_or_else(|e| die(&e));
            let check = verify_signature(cid, target_round, &rand_bytes, &clean_handle, &sig_hex)
                .unwrap_or_else(|e| die(&e));
            if !check.valid {
                die("self-verification of signature failed!");
            }

            let payload_msg = canonical_message(cid, target_round, &clean_handle);
            let out = serde_json::json!({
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
            println!("{}", serde_json::to_string_pretty(&out).unwrap_or_default());

            if let Some(base_url) = submit {
                let endpoint = format!("{}/api/submissions", base_url.trim().trim_end_matches('/'));
                eprintln!("[submit] POST {} ...", endpoint);
                let body = SubmitPayload {
                    curve_id: cid.as_str().to_string(),
                    round: target_round,
                    handle: clean_handle,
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
            signature,
        } => {
            let (curve_s, target_round, rand_s, bsig_opt, handle_s, sig_s) =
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
                    (
                        bundle_curve_id,
                        parsed.drand.round,
                        parsed.drand.randomness_hex,
                        Some(parsed.drand.signature_hex),
                        parsed.proof.handle,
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
                        signature
                            .unwrap_or_else(|| die("--signature is required unless --bundle is given")),
                    )
                };

            let cid = CurveId::from_str(curve_s.trim())
                .unwrap_or_else(|| die(&format!("Unknown curve: {}", curve_s)));
            let clean_handle = handle_s.trim().trim_start_matches('@');
            let rand_bytes = parse_32_bytes("randomness", &rand_s).unwrap_or_else(|e| die(&e));

            let bls_verified = if let Some(ref bsig) = bsig_opt {
                verify_drand_quicknet_beacon(target_round, &rand_s, bsig)
                    .unwrap_or_else(|e| die(&e));
                true
            } else {
                eprintln!("[warn] --beacon-signature omitted; skipping BLS12-381 drand pairing check");
                false
            };

            let res = verify_signature(cid, target_round, &rand_bytes, clean_handle, &sig_s)
                .unwrap_or_else(|e| die(&e));
            let report = serde_json::json!({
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
            println!("{}", serde_json::to_string_pretty(&report).unwrap_or_default());
            if !res.valid {
                std::process::exit(1);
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
        let res = verify_signature(
            cid,
            parsed.drand.round,
            &rand,
            &parsed.proof.handle,
            &parsed.proof.signature_hex,
        )
        .expect("sig verifies");
        assert!(res.valid);
    }
}
