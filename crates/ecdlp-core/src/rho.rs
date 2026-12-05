use crate::small_curve::{add_mod, inv_mod, mul_mod, sub_mod, SmallCurve, SmallPoint};
use serde::Serialize;
use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};

const R_BRANCHES: usize = 32;

#[derive(Clone, Copy)]
struct StepEntry {
    x_mont: u64,
    y_mont: u64,
    x_aff: u64,
    y_aff: u64,
    alpha: u64,
    beta: u64,
}

#[derive(Clone, Copy)]
struct Walk {
    x_mont: u64,
    y_mont: u64,
    a: u64,
    b: u64,
    steps_since_dp: u64,
}

/// SplitMix64 deterministic PRNG for reproducible & fast walk seeding
#[derive(Clone)]
pub struct SplitMix64(u64);

impl SplitMix64 {
    pub fn new(seed: u64) -> Self {
        Self(seed)
    }
    #[inline]
    pub fn next_u64(&mut self) -> u64 {
        self.0 = self.0.wrapping_add(0x9e3779b97f4a7c15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xbf58476d1ce4e5b9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94d049bb133111eb);
        z ^ (z >> 31)
    }
}

fn build_step_table(curve: &SmallCurve, q: SmallPoint, seed: u64) -> [StepEntry; R_BRANCHES] {
    let mut rng = SplitMix64::new(seed ^ 0xecdb_2026_cafe_babe);
    let g = curve.generator();
    let mut entries = [StepEntry {
        x_mont: 0,
        y_mont: 0,
        x_aff: 0,
        y_aff: 0,
        alpha: 0,
        beta: 0,
    }; R_BRANCHES];

    for slot in &mut entries {
        loop {
            let alpha = (rng.next_u64() % (curve.n - 1)) + 1;
            let beta = (rng.next_u64() % (curve.n - 1)) + 1;
            let pt = curve.add(curve.scalar_mul(g, alpha), curve.scalar_mul(q, beta));
            if let SmallPoint::Affine(x, y) = pt {
                *slot = StepEntry {
                    x_mont: curve.to_mont(x),
                    y_mont: curve.to_mont(y),
                    x_aff: x,
                    y_aff: y,
                    alpha,
                    beta,
                };
                break;
            }
        }
    }
    entries
}

fn seed_walk(curve: &SmallCurve, q: SmallPoint, rng: &mut SplitMix64) -> Walk {
    let g = curve.generator();
    loop {
        let a = (rng.next_u64() % (curve.n - 1)) + 1;
        let b = (rng.next_u64() % (curve.n - 1)) + 1;
        if let SmallPoint::Affine(x, y) = curve.add(curve.scalar_mul(g, a), curve.scalar_mul(q, b))
        {
            return Walk {
                x_mont: curve.to_mont(x),
                y_mont: curve.to_mont(y),
                a,
                b,
                steps_since_dp: 0,
            };
        }
    }
}

#[inline]
fn resolve_collision(
    curve: &SmallCurve,
    q: SmallPoint,
    y1: u64,
    a1: u64,
    b1: u64,
    y2: u64,
    a2: u64,
    b2: u64,
) -> Option<u64> {
    let (a_num, b_den) = if y1 == y2 {
        // a1*G + b1*Q = a2*G + b2*Q => (b1 - b2)*d = (a2 - a1) mod n
        (sub_mod(a2, a1, curve.n), sub_mod(b1, b2, curve.n))
    } else {
        // P1 = -P2 => (a1 + a2)*G + (b1 + b2)*Q = O => (b1 + b2)*d = -(a1 + a2) mod n
        let a_sum = add_mod(a1, a2, curve.n);
        let neg_a = if a_sum == 0 { 0 } else { curve.n - a_sum };
        (neg_a, add_mod(b1, b2, curve.n))
    };
    if b_den == 0 {
        return None;
    }
    let inv = inv_mod(b_den, curve.n)?;
    let d = mul_mod(a_num, inv, curve.n);
    if d == 0 {
        return None;
    }
    if curve.scalar_mul(curve.generator(), d) == q {
        Some(d)
    } else {
        None
    }
}

/// Perform one simultaneous batched affine addition across B walks using Montgomery's trick:
/// only ONE modular inversion for the entire batch!
#[inline]
fn batch_step<const B: usize>(
    curve: &SmallCurve,
    q: SmallPoint,
    table: &[StepEntry; R_BRANCHES],
    walks: &mut [Walk; B],
    rng: &mut SplitMix64,
) {
    let mut idxs = [0usize; B];
    let mut dx = [0u64; B];
    let mut pref = [0u64; B];
    let mut degenerate = [false; B];

    let mut acc = curve.one_mont;
    for i in 0..B {
        let w = &walks[i];
        let idx = (w.x_mont as usize) & (R_BRANCHES - 1);
        idxs[i] = idx;
        let diff = sub_mod(table[idx].x_mont, w.x_mont, curve.p);
        if diff == 0 {
            degenerate[i] = true;
            dx[i] = curve.one_mont;
        } else {
            dx[i] = diff;
            acc = curve.mont_mul(acc, diff);
        }
        pref[i] = acc;
    }

    let mut inv_acc = curve
        .mont_inv(acc)
        .expect("product of nonzero mod-p elements is invertible");

    for i in (0..B).rev() {
        let prev = if i == 0 { curve.one_mont } else { pref[i - 1] };
        let w = &mut walks[i];
        let step = &table[idxs[i]];

        if degenerate[i] {
            // Exact fallback via affine addition
            let cur_pt = SmallPoint::Affine(curve.from_mont(w.x_mont), curve.from_mont(w.y_mont));
            let step_pt = SmallPoint::Affine(step.x_aff, step.y_aff);
            match curve.add(cur_pt, step_pt) {
                SmallPoint::Inf => {
                    *w = seed_walk(curve, q, rng);
                }
                SmallPoint::Affine(nx, ny) => {
                    w.x_mont = curve.to_mont(nx);
                    w.y_mont = curve.to_mont(ny);
                    w.a = add_mod(w.a, step.alpha, curve.n);
                    w.b = add_mod(w.b, step.beta, curve.n);
                    w.steps_since_dp += 1;
                }
            }
            continue;
        }

        let inv_dx = curve.mont_mul(inv_acc, prev);
        inv_acc = curve.mont_mul(inv_acc, dx[i]);

        let dy = sub_mod(step.y_mont, w.y_mont, curve.p);
        let lam = curve.mont_mul(dy, inv_dx);
        let lam2 = curve.mont_mul(lam, lam);
        let x3 = sub_mod(sub_mod(lam2, w.x_mont, curve.p), step.x_mont, curve.p);
        let y3 = sub_mod(curve.mont_mul(lam, sub_mod(w.x_mont, x3, curve.p)), w.y_mont, curve.p);

        w.x_mont = x3;
        w.y_mont = y3;
        w.a = add_mod(w.a, step.alpha, curve.n);
        w.b = add_mod(w.b, step.beta, curve.n);
        w.steps_since_dp += 1;
    }
}

/// Interactive stepped Pollard's rho session (for browser WASM with live Canvas telemetry!)
#[derive(Debug, Clone, Serialize)]
pub struct SteppedTick {
    pub ops: u64,
    pub dp_count: usize,
    pub found: bool,
    pub scalar_hex: Option<String>,
    /// Sampled walk coordinates [x_norm, y_norm, is_dp (0 or 1)] for real-time canvas rendering
    pub samples: Vec<[f32; 3]>,
    pub collision_point: Option<[f32; 2]>,
}

const WASM_BATCH: usize = 32;

pub struct SteppedRhoSession {
    curve: &'static SmallCurve,
    q: SmallPoint,
    table: [StepEntry; R_BRANCHES],
    walks: [Walk; WASM_BATCH],
    rng: SplitMix64,
    dp_mask: u64,
    max_steps_before_reseed: u64,
    dps: HashMap<u64, (u64, u64, u64)>,
    total_ops: u64,
    found_scalar: Option<u64>,
    collision_point: Option<[f32; 2]>,
}

impl SteppedRhoSession {
    pub fn new(curve: &'static SmallCurve, qx: u64, qy: u64, seed: u64) -> Self {
        let q = SmallPoint::Affine(qx, qy);
        let table = build_step_table(curve, q, seed);
        let mut rng = SplitMix64::new(seed ^ qx ^ qy.rotate_left(17));
        let mut walks = [Walk {
            x_mont: 0,
            y_mont: 0,
            a: 0,
            b: 0,
            steps_since_dp: 0,
        }; WASM_BATCH];
        for w in &mut walks {
            *w = seed_walk(curve, q, &mut rng);
        }
        // DP bits: ~6 for 36-bit (~5k DPs expected), ~13 for 52-bit, ~18 for 64-bit
        let dp_bits: u32 = match curve.bits {
            0..=40 => 6,
            41..=56 => 13,
            _ => 18,
        };
        let dp_mask = (1u64 << dp_bits) - 1;
        Self {
            curve,
            q,
            table,
            walks,
            rng,
            dp_mask,
            max_steps_before_reseed: 24 * (1u64 << dp_bits),
            dps: HashMap::with_capacity(8192),
            total_ops: 0,
            found_scalar: None,
            collision_point: None,
        }
    }

    /// Run `rounds` batched steps (= rounds * 32 EC ops) and return telemetry for the UI.
    pub fn step(&mut self, rounds: u32) -> SteppedTick {
        let mut samples = Vec::with_capacity(96);
        let p_f = self.curve.p as f64;

        if self.found_scalar.is_some() {
            return self.make_tick(samples);
        }

        let sample_stride = (rounds / 48).max(1);
        for r in 0..rounds {
            batch_step(self.curve, self.q, &self.table, &mut self.walks, &mut self.rng);
            self.total_ops += WASM_BATCH as u64;

            for i in 0..WASM_BATCH {
                let w = self.walks[i];
                let is_dp = (w.x_mont & self.dp_mask) == 0;
                if is_dp {
                    let x_aff = self.curve.from_mont(w.x_mont);
                    let y_aff = self.curve.from_mont(w.y_mont);
                    let xn = (x_aff as f64 / p_f) as f32;
                    let yn = (y_aff as f64 / p_f) as f32;
                    if samples.len() < 96 {
                        samples.push([xn, yn, 1.0]);
                    }
                    if let Some(&(prev_y, prev_a, prev_b)) = self.dps.get(&w.x_mont) {
                        if let Some(d) = resolve_collision(
                            self.curve, self.q, w.y_mont, w.a, w.b, prev_y, prev_a, prev_b,
                        ) {
                            self.found_scalar = Some(d);
                            self.collision_point = Some([xn, yn]);
                            return self.make_tick(samples);
                        } else {
                            // Fruitless collision: re-seed walk
                            self.walks[i] = seed_walk(self.curve, self.q, &mut self.rng);
                        }
                    } else {
                        self.dps.insert(w.x_mont, (w.y_mont, w.a, w.b));
                        self.walks[i].steps_since_dp = 0;
                    }
                } else if r % sample_stride == 0 && i == (r as usize % WASM_BATCH) && samples.len() < 96 {
                    let x_aff = self.curve.from_mont(w.x_mont);
                    let y_aff = self.curve.from_mont(w.y_mont);
                    samples.push([(x_aff as f64 / p_f) as f32, (y_aff as f64 / p_f) as f32, 0.0]);
                } else if w.steps_since_dp > self.max_steps_before_reseed {
                    self.walks[i] = seed_walk(self.curve, self.q, &mut self.rng);
                }
            }
        }
        self.make_tick(samples)
    }

    fn make_tick(&self, samples: Vec<[f32; 3]>) -> SteppedTick {
        SteppedTick {
            ops: self.total_ops,
            dp_count: self.dps.len(),
            found: self.found_scalar.is_some(),
            scalar_hex: self
                .found_scalar
                .map(|d| hex::encode(self.curve.encode_coord(d))),
            samples,
            collision_point: self.collision_point,
        }
    }
}

/// High-performance multi-threaded Pollard's rho solver for native Rust CLI (`ecdlp-solver`).
#[derive(Debug, Clone)]
pub struct ParallelSolveStats {
    pub scalar: u64,
    pub total_ops: u64,
    pub total_dps: u64,
}

const NATIVE_BATCH: usize = 128;
const NUM_SHARDS: usize = 64;

pub fn solve_parallel(
    curve: &'static SmallCurve,
    qx: u64,
    qy: u64,
    threads: usize,
    dp_bits: Option<u32>,
    seed: u64,
    on_progress: Option<Arc<dyn Fn(u64, u64) + Send + Sync>>,
) -> ParallelSolveStats {
    let q = SmallPoint::Affine(qx, qy);
    let table = Arc::new(build_step_table(curve, q, seed));
    let dp_bits = dp_bits.unwrap_or(match curve.bits {
        0..=40 => 6,
        41..=54 => 14,
        55..=60 => 17,
        _ => 20,
    });
    let dp_mask = (1u64 << dp_bits) - 1;
    let max_steps = 24 * (1u64 << dp_bits);

    let shards: Arc<Vec<Mutex<HashMap<u64, (u64, u64, u64)>>>> = Arc::new(
        (0..NUM_SHARDS)
            .map(|_| Mutex::new(HashMap::with_capacity(4096)))
            .collect(),
    );
    let done = Arc::new(AtomicBool::new(false));
    let total_ops = Arc::new(AtomicU64::new(0));
    let total_dps = Arc::new(AtomicU64::new(0));
    let solution = Arc::new(Mutex::new(None::<u64>));

    let num_threads = threads.max(1);
    std::thread::scope(|s| {
        for tid in 0..num_threads {
            let table = Arc::clone(&table);
            let shards = Arc::clone(&shards);
            let done = Arc::clone(&done);
            let total_ops = Arc::clone(&total_ops);
            let total_dps = Arc::clone(&total_dps);
            let solution = Arc::clone(&solution);
            let on_progress = on_progress.clone();

            s.spawn(move || {
                let mut rng = SplitMix64::new(
                    seed ^ qx ^ ((tid as u64 + 1).wrapping_mul(0x9e3779b97f4a7c15)),
                );
                let mut walks = [Walk {
                    x_mont: 0,
                    y_mont: 0,
                    a: 0,
                    b: 0,
                    steps_since_dp: 0,
                }; NATIVE_BATCH];
                for w in &mut walks {
                    *w = seed_walk(curve, q, &mut rng);
                }
                let mut local_ops = 0u64;
                let mut local_dps = Vec::with_capacity(64);

                while !done.load(Ordering::Relaxed) {
                    for _ in 0..64 {
                        batch_step(curve, q, &table, &mut walks, &mut rng);
                        local_ops += NATIVE_BATCH as u64;

                        for i in 0..NATIVE_BATCH {
                            let w = walks[i];
                            if (w.x_mont & dp_mask) == 0 {
                                local_dps.push((i, w.x_mont, w.y_mont, w.a, w.b));
                                walks[i].steps_since_dp = 0;
                            } else if w.steps_since_dp > max_steps {
                                walks[i] = seed_walk(curve, q, &mut rng);
                            }
                        }
                    }

                    // Flush accumulated ops & DPs
                    let ops_now = total_ops.fetch_add(local_ops, Ordering::Relaxed) + local_ops;
                    local_ops = 0;

                    for &(widx, xm, ym, a, b) in &local_dps {
                        let shard_idx = ((xm >> dp_bits) as usize) & (NUM_SHARDS - 1);
                        let mut guard = shards[shard_idx].lock().unwrap();
                        if let Some(&(py, pa, pb)) = guard.get(&xm) {
                            drop(guard);
                            if let Some(d) = resolve_collision(curve, q, ym, a, b, py, pa, pb) {
                                *solution.lock().unwrap() = Some(d);
                                done.store(true, Ordering::Release);
                                return;
                            } else {
                                walks[widx] = seed_walk(curve, q, &mut rng);
                            }
                        } else {
                            guard.insert(xm, (ym, a, b));
                            total_dps.fetch_add(1, Ordering::Relaxed);
                        }
                    }
                    local_dps.clear();

                    if tid == 0 {
                        if let Some(ref cb) = on_progress {
                            cb(ops_now, total_dps.load(Ordering::Relaxed));
                        }
                    }
                }
            });
        }
    });

    let scalar = solution.lock().unwrap().expect("solver must find d");
    ParallelSolveStats {
        scalar,
        total_ops: total_ops.load(Ordering::Relaxed),
        total_dps: total_dps.load(Ordering::Relaxed),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::small_curve::CURVE_36;

    #[test]
    fn test_stepped_rho_solves_36bit() {
        let d_secret = 0x1234_56789u64 % CURVE_36.n;
        let SmallPoint::Affine(qx, qy) = CURVE_36.scalar_mul(CURVE_36.generator(), d_secret) else {
            panic!("inf");
        };
        let mut sess = SteppedRhoSession::new(&CURVE_36, qx, qy, 42);
        let mut found = None;
        for _ in 0..2000 {
            let tick = sess.step(128);
            if tick.found {
                found = tick.scalar_hex;
                break;
            }
        }
        assert_eq!(found, Some(hex::encode(CURVE_36.encode_coord(d_secret))));
    }

    #[test]
    fn test_parallel_rho_solves_36bit() {
        let d_secret = 0x9_8765_4321u64 % CURVE_36.n;
        let SmallPoint::Affine(qx, qy) = CURVE_36.scalar_mul(CURVE_36.generator(), d_secret) else {
            panic!("inf");
        };
        let stats = solve_parallel(&CURVE_36, qx, qy, 4, None, 99, None);
        assert_eq!(stats.scalar, d_secret);
    }
}
