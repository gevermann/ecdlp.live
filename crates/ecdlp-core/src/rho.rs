use crate::curves::CurveId;
use crate::small_curve::{
    add_mod, crandall_mul, inv_mod, mul_mod, neg_mod, sub_mod, SmallCurve, SmallPoint,
};
use serde::Serialize;
use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};

const R_BRANCHES: usize = 64;

#[derive(Clone, Copy)]
struct StepEntry {
    x: u64,
    y: u64,
    alpha: u64,
    beta: u64,
}

#[derive(Clone, Copy)]
struct Walk {
    x: u64,
    y: u64,
    a: u64,
    b: u64,
    /// Recent x-coordinates [t-1, t-2, t-3, t-4, t-5] to detect & escape 2/4/6-cycles under negation map
    x_lag: [u64; 5],
    steps_since_dp: u64,
    prev_idx: u8,
    prev_negated: bool,
    escape_next: bool,
}

impl Walk {
    const ZERO: Self = Self {
        x: 0,
        y: 0,
        a: 0,
        b: 0,
        x_lag: [0; 5],
        steps_since_dp: 0,
        prev_idx: 0,
        prev_negated: false,
        escape_next: false,
    };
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

/// Fast Fibonacci-hash branch selector into `0..R_BRANCHES`, independent of low DP mask bits.
#[inline(always)]
fn branch_idx(x: u64) -> usize {
    (x.wrapping_mul(0x9e37_79b9_7f4a_7c15) >> 58) as usize
}

/// Canonicalize point under the elliptic-curve negation map `{P, -P}` (unique even-y representative).
#[inline(always)]
fn canonicalize_negation(y: u64, a: u64, b: u64, p: u64, n: u64) -> (u64, u64, u64, bool) {
    if (y & 1) != 0 && y != 0 {
        (p - y, neg_mod(a, n), neg_mod(b, n), true)
    } else {
        (y, a, b, false)
    }
}

fn build_step_table(curve: &SmallCurve, q: SmallPoint, seed: u64) -> [StepEntry; R_BRANCHES] {
    let mut rng = SplitMix64::new(seed ^ 0xecdb_2026_cafe_babe);
    let g = curve.generator();
    let mut entries = [StepEntry {
        x: 0,
        y: 0,
        alpha: 0,
        beta: 0,
    }; R_BRANCHES];

    for i in 0..R_BRANCHES {
        loop {
            let alpha = (rng.next_u64() % (curve.n - 1)) + 1;
            let beta = (rng.next_u64() % (curve.n - 1)) + 1;
            let pt = curve.add(curve.scalar_mul(g, alpha), curve.scalar_mul(q, beta));
            if let SmallPoint::Affine(x, y) = pt {
                // Guarantee distinct x-coordinates so S_i != ±S_j
                if entries[..i].iter().any(|e| e.x == x) {
                    continue;
                }
                entries[i] = StepEntry { x, y, alpha, beta };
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
            let (cy, ca, cb, _) = canonicalize_negation(y, a, b, curve.p, curve.n);
            return Walk {
                x,
                y: cy,
                a: ca,
                b: cb,
                x_lag: [0; 5],
                steps_since_dp: 0,
                prev_idx: 0,
                prev_negated: false,
                escape_next: false,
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
        (neg_mod(a_sum, curve.n), add_mod(b1, b2, curve.n))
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

/// Monomorphized simultaneous batched affine addition across `B` walks on Crandall prime `p = 2^K - C`:
/// - Uses Montgomery's batch inversion trick (1 division-free binary GCD per `B` additions)
/// - Applies negation-map equivalence `{P, -P}` for ~sqrt(2)x fewer expected ops
/// - Proactively breaks 2-cycles and escapes 4/6-cycles at zero extra inversion cost
#[inline(always)]
fn batch_step_crandall<const B: usize, const K: u32, const C: u64>(
    curve: &SmallCurve,
    q: SmallPoint,
    table: &[StepEntry; R_BRANCHES],
    walks: &mut [Walk; B],
    rng: &mut SplitMix64,
) {
    let p = curve.p;
    let n = curve.n;
    let mut idxs = [0usize; B];
    let mut dx = [0u64; B];
    let mut pref = [0u64; B];
    let mut degenerate = [false; B];

    let mut acc = 1u64;
    for i in 0..B {
        let w = &mut walks[i];
        let mut idx = branch_idx(w.x);
        if w.escape_next {
            idx = (idx + 1) & (R_BRANCHES - 1);
            w.escape_next = false;
        }
        if w.prev_negated && idx == w.prev_idx as usize {
            idx = (idx + 1) & (R_BRANCHES - 1);
        }
        idxs[i] = idx;
        let diff = sub_mod(table[idx].x, w.x, p);
        if diff == 0 {
            degenerate[i] = true;
            dx[i] = 1;
        } else {
            dx[i] = diff;
            acc = crandall_mul::<K, C>(acc, diff, p);
        }
        pref[i] = acc;
    }

    let mut inv_acc = inv_mod(acc, p).expect("product of nonzero mod-p elements is invertible");

    for i in (0..B).rev() {
        let prev = if i == 0 { 1 } else { pref[i - 1] };
        let w = &mut walks[i];
        let idx = idxs[i];
        let step = &table[idx];

        if degenerate[i] {
            let cur_pt = SmallPoint::Affine(w.x, w.y);
            let step_pt = SmallPoint::Affine(step.x, step.y);
            match curve.add(cur_pt, step_pt) {
                SmallPoint::Inf => {
                    *w = seed_walk(curve, q, rng);
                }
                SmallPoint::Affine(nx, ny) => {
                    let na = add_mod(w.a, step.alpha, n);
                    let nb = add_mod(w.b, step.beta, n);
                    let (cy, ca, cb, negated) = canonicalize_negation(ny, na, nb, p, n);
                    if nx == w.x_lag[0] || nx == w.x_lag[2] || nx == w.x_lag[4] {
                        w.escape_next = true;
                    }
                    w.x_lag[4] = w.x_lag[3];
                    w.x_lag[3] = w.x_lag[2];
                    w.x_lag[2] = w.x_lag[1];
                    w.x_lag[1] = w.x_lag[0];
                    w.x_lag[0] = w.x;
                    w.x = nx;
                    w.y = cy;
                    w.a = ca;
                    w.b = cb;
                    w.prev_idx = idx as u8;
                    w.prev_negated = negated;
                    w.steps_since_dp += 1;
                }
            }
            continue;
        }

        let inv_dx = crandall_mul::<K, C>(inv_acc, prev, p);
        inv_acc = crandall_mul::<K, C>(inv_acc, dx[i], p);

        let dy = sub_mod(step.y, w.y, p);
        let lam = crandall_mul::<K, C>(dy, inv_dx, p);
        let lam2 = crandall_mul::<K, C>(lam, lam, p);
        let x3 = sub_mod(sub_mod(lam2, w.x, p), step.x, p);
        let y3_raw = sub_mod(crandall_mul::<K, C>(lam, sub_mod(w.x, x3, p), p), w.y, p);
        let na_raw = add_mod(w.a, step.alpha, n);
        let nb_raw = add_mod(w.b, step.beta, n);
        let (y3, na, nb, negated) = canonicalize_negation(y3_raw, na_raw, nb_raw, p, n);

        if x3 == w.x_lag[0] || x3 == w.x_lag[2] || x3 == w.x_lag[4] {
            w.escape_next = true;
        }
        w.x_lag[4] = w.x_lag[3];
        w.x_lag[3] = w.x_lag[2];
        w.x_lag[2] = w.x_lag[1];
        w.x_lag[1] = w.x_lag[0];
        w.x_lag[0] = w.x;
        w.x = x3;
        w.y = y3;
        w.a = na;
        w.b = nb;
        w.prev_idx = idx as u8;
        w.prev_negated = negated;
        w.steps_since_dp += 1;
    }
}

#[inline]
fn batch_step<const B: usize>(
    curve: &SmallCurve,
    q: SmallPoint,
    table: &[StepEntry; R_BRANCHES],
    walks: &mut [Walk; B],
    rng: &mut SplitMix64,
) {
    match curve.id {
        CurveId::Ecdlp36 => batch_step_crandall::<B, 36, 5>(curve, q, table, walks, rng),
        CurveId::Ecdlp52 => batch_step_crandall::<B, 52, 173>(curve, q, table, walks, rng),
        CurveId::Ecdlp64 => batch_step_crandall::<B, 64, 189>(curve, q, table, walks, rng),
        CurveId::Ss36 => batch_step_crandall::<B, 38, 3213>(curve, q, table, walks, rng),
        CurveId::Ss52 => batch_step_crandall::<B, 54, 1341>(curve, q, table, walks, rng),
        _ => unreachable!("unsupported small curve id"),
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

const WASM_BATCH: usize = 128;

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
        let mut walks = [Walk::ZERO; WASM_BATCH];
        for w in &mut walks {
            *w = seed_walk(curve, q, &mut rng);
        }
        // DP bits: ~6 for 36-bit (~3.5k DPs expected with negation map), ~13 for 52-bit, ~18 for 64-bit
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

    /// Run `rounds` batched steps (= rounds * 128 EC ops) and return telemetry for the UI.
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
                let is_dp = (w.x & self.dp_mask) == 0;
                if is_dp {
                    let xn = (w.x as f64 / p_f) as f32;
                    let yn = (w.y as f64 / p_f) as f32;
                    if samples.len() < 96 {
                        samples.push([xn, yn, 1.0]);
                    }
                    if let Some(&(prev_y, prev_a, prev_b)) = self.dps.get(&w.x) {
                        if let Some(d) = resolve_collision(
                            self.curve, self.q, w.y, w.a, w.b, prev_y, prev_a, prev_b,
                        ) {
                            self.found_scalar = Some(d);
                            self.collision_point = Some([xn, yn]);
                            return self.make_tick(samples);
                        } else {
                            // Fruitless collision: re-seed walk
                            self.walks[i] = seed_walk(self.curve, self.q, &mut self.rng);
                        }
                    } else {
                        self.dps.insert(w.x, (w.y, w.a, w.b));
                        self.walks[i].steps_since_dp = 0;
                    }
                } else if r % sample_stride == 0 && i == (r as usize % WASM_BATCH) && samples.len() < 96 {
                    samples.push([(w.x as f64 / p_f) as f32, (w.y as f64 / p_f) as f32, 0.0]);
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
    let dp_bits = dp_bits
        .unwrap_or(match curve.bits {
            0..=40 => 6,
            41..=54 => 14,
            55..=60 => 17,
            _ => 20,
        })
        .clamp(1, 30);
    let dp_mask = (1u64 << dp_bits) - 1;
    let max_steps = 24u64.saturating_mul(1u64 << dp_bits);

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
                let mut walks = [Walk::ZERO; NATIVE_BATCH];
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
                            if (w.x & dp_mask) == 0 {
                                local_dps.push((i, w.x, w.y, w.a, w.b));
                                walks[i].steps_since_dp = 0;
                            } else if w.steps_since_dp > max_steps {
                                walks[i] = seed_walk(curve, q, &mut rng);
                            }
                        }
                    }

                    // Flush accumulated ops & DPs (single atomic update per batch outside shard locks)
                    let ops_now = total_ops.fetch_add(local_ops, Ordering::Relaxed) + local_ops;
                    local_ops = 0;
                    let mut inserted_dps = 0u64;

                    for &(widx, x, y, a, b) in &local_dps {
                        let shard_idx = ((x >> dp_bits) as usize) & (NUM_SHARDS - 1);
                        let mut guard = shards[shard_idx].lock().unwrap();
                        if let Some(&(py, pa, pb)) = guard.get(&x) {
                            drop(guard);
                            if let Some(d) = resolve_collision(curve, q, y, a, b, py, pa, pb) {
                                *solution.lock().unwrap() = Some(d);
                                done.store(true, Ordering::Release);
                                if inserted_dps > 0 {
                                    total_dps.fetch_add(inserted_dps, Ordering::Relaxed);
                                }
                                return;
                            } else {
                                walks[widx] = seed_walk(curve, q, &mut rng);
                            }
                        } else {
                            guard.insert(x, (y, a, b));
                            inserted_dps += 1;
                        }
                    }
                    local_dps.clear();
                    if inserted_dps > 0 {
                        total_dps.fetch_add(inserted_dps, Ordering::Relaxed);
                    }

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
            let tick = sess.step(32);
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
