//! Supersingular k = 2 Tate pairing & MOV transfer attack in G_T = mu_r subset F_{p^2}*
//! for E/F_p: y^2 = x^3 + x over Crandall primes p ≡ 3 (mod 4) with #E(F_p) = p + 1 = 4 * r.
//!
//! Used by both `ecdlp-wasm` (live in-browser MOV solver on `/curve/ss-36`) and native tests.
//! Because every element z = re + im*i in mu_r satisfies z^{-1} = z^p = re - im*i, Pollard's rho
//! in G_T requires ZERO modular inversions per step and gets a free sqrt(2) negation-map speedup.

use crate::rho::SplitMix64;
use crate::small_curve::{
    add_mod, inv_mod, mul_mod, neg_mod, sub_mod, SmallCurve, SmallPoint,
};
use serde::Serialize;
use std::collections::HashMap;

const MOV_BRANCHES: usize = 64;
const MOV_BATCH: usize = 64;

/// Element `re + im * i` of `F_{p^2} = F_p[i] / (i^2 + 1)` for `p ≡ 3 (mod 4)`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Fp2 {
    pub re: u64,
    pub im: u64,
}

impl Fp2 {
    pub const ONE: Self = Self { re: 1, im: 0 };

    #[inline(always)]
    pub fn conj(self, p: u64) -> Self {
        Self {
            re: self.re,
            im: neg_mod(self.im, p),
        }
    }

    #[inline(always)]
    pub fn mul(self, rhs: Self, p: u64) -> Self {
        let ac = mul_mod(self.re, rhs.re, p);
        let bd = mul_mod(self.im, rhs.im, p);
        let ad = mul_mod(self.re, rhs.im, p);
        let bc = mul_mod(self.im, rhs.re, p);
        Self {
            re: sub_mod(ac, bd, p),
            im: add_mod(ad, bc, p),
        }
    }

    #[inline(always)]
    pub fn square(self, p: u64) -> Self {
        let sum = add_mod(self.re, self.im, p);
        let diff = sub_mod(self.re, self.im, p);
        let re = mul_mod(sum, diff, p);
        let ab = mul_mod(self.re, self.im, p);
        let im = add_mod(ab, ab, p);
        Self { re, im }
    }

    pub fn inv(self, p: u64) -> Option<Self> {
        let norm = add_mod(mul_mod(self.re, self.re, p), mul_mod(self.im, self.im, p), p);
        let inv_norm = inv_mod(norm, p)?;
        Some(Self {
            re: mul_mod(self.re, inv_norm, p),
            im: mul_mod(neg_mod(self.im, p), inv_norm, p),
        })
    }

    pub fn pow(mut self, mut exp: u64, p: u64) -> Self {
        let mut acc = Self::ONE;
        while exp > 0 {
            if (exp & 1) == 1 {
                acc = acc.mul(self, p);
            }
            self = self.square(p);
            exp >>= 1;
        }
        acc
    }
}

/// Evaluates the line through T1 and T2 (or tangent at T1 if T1 == T2) at psi(Q) = (-qx, i*qy).
/// Pure F_p vertical denominators are omitted because (xQ - rx) in F_p^* vanishes under f^{p-1}.
#[inline]
fn line_at_distorted(sc: &SmallCurve, t: SmallPoint, u: SmallPoint, qx: u64, qy: u64) -> (SmallPoint, Fp2) {
    let p = sc.p;
    let x_q = neg_mod(qx, p);
    match (t, u) {
        (SmallPoint::Inf, q) => (q, Fp2::ONE),
        (q, SmallPoint::Inf) => (q, Fp2::ONE),
        (SmallPoint::Affine(x1, y1), SmallPoint::Affine(x2, y2)) => {
            if x1 == x2 && add_mod(y1, y2, p) == 0 {
                // Vertical line x - x1 = 0 evaluated at x_q is in F_p^* -> contributes 1 after final exp
                return (SmallPoint::Inf, Fp2::ONE);
            }
            let lam = if x1 == x2 {
                let num = add_mod(mul_mod(3, mul_mod(x1, x1, p), p), sc.a, p);
                let den = add_mod(y1, y1, p);
                mul_mod(num, inv_mod(den, p).expect("nonzero 2*y1"), p)
            } else {
                let num = sub_mod(y2, y1, p);
                let den = sub_mod(x2, x1, p);
                mul_mod(num, inv_mod(den, p).expect("nonzero x2-x1"), p)
            };
            let x3 = sub_mod(sub_mod(mul_mod(lam, lam, p), x1, p), x2, p);
            let y3 = sub_mod(mul_mod(lam, sub_mod(x1, x3, p), p), y1, p);
            // l(x_q, i*qy) = (-y1 - lam*(x_q - x1)) + qy * i
            let dx = sub_mod(x_q, x1, p);
            let re = neg_mod(add_mod(y1, mul_mod(lam, dx, p), p), p);
            (SmallPoint::Affine(x3, y3), Fp2 { re, im: qy })
        }
    }
}

/// Computes the reduced modified Tate pairing e(P, Q) = f_{r, P}(psi(Q))^{(p^2 - 1)/r} in mu_r subset F_{p^2}*
/// for supersingular E/F_p: y^2 = x^3 + x (p ≡ 3 mod 4, p + 1 = 4 * r).
pub fn tate_pairing(sc: &SmallCurve, p_pt: SmallPoint, q_pt: SmallPoint) -> Result<Fp2, String> {
    if sc.cofactor != 4 || sc.a != 1 || sc.b != 0 {
        return Err(format!("{} is not a k=2 supersingular y^2 = x^3 + x curve", sc.id.as_str()));
    }
    let (SmallPoint::Affine(px, py), SmallPoint::Affine(qx, qy)) = (p_pt, q_pt) else {
        return Ok(Fp2::ONE);
    };
    if !sc.is_in_subgroup(px, py) || !sc.is_in_subgroup(qx, qy) {
        return Err("pairing input must lie in prime-order subgroup G1".to_string());
    }

    let p = sc.p;
    let r = sc.n;
    let bit_len = 64 - r.leading_zeros();
    let mut t = p_pt;
    let mut f = Fp2::ONE;

    for bit in (0..(bit_len - 1)).rev() {
        f = f.square(p);
        let (t2, l_dbl) = line_at_distorted(sc, t, t, qx, qy);
        f = f.mul(l_dbl, p);
        t = t2;
        if ((r >> bit) & 1) == 1 {
            let (t_add, l_add) = line_at_distorted(sc, t, p_pt, qx, qy);
            f = f.mul(l_add, p);
            t = t_add;
        }
    }

    // Final exponentiation: (p^2 - 1)/r = 4*(p - 1).
    // Since i^p = -i for p ≡ 3 mod 4, f^{p - 1} = conj(f) * inv(f), then square twice!
    let f_inv = f.inv(p).ok_or_else(|| "degenerate Miller loop value 0".to_string())?;
    let f_p_minus_1 = f.conj(p).mul(f_inv, p);
    let out = f_p_minus_1.square(p).square(p);
    Ok(out)
}

#[derive(Clone, Copy)]
struct GtStep {
    val: Fp2,
    alpha: u64,
    beta: u64,
}

#[derive(Clone, Copy)]
struct GtWalk {
    val: Fp2,
    a: u64,
    b: u64,
    re_lag: [u64; 4],
    steps_since_dp: u64,
    prev_idx: u8,
    prev_conj: bool,
    escape_next: bool,
}

impl GtWalk {
    const ZERO: Self = Self {
        val: Fp2::ONE,
        a: 0,
        b: 0,
        re_lag: [0; 4],
        steps_since_dp: 0,
        prev_idx: 0,
        prev_conj: false,
        escape_next: false,
    };
}

#[inline(always)]
fn gt_branch_idx(re: u64) -> usize {
    (re.wrapping_mul(0x9e37_79b9_7f4a_7c15) >> 58) as usize
}

/// Canonicalize under conjugation inverse {z, z^{-1}} = {(re, im), (re, p - im)}.
#[inline(always)]
fn canonicalize_conj(val: Fp2, a: u64, b: u64, p: u64, r: u64) -> (Fp2, u64, u64, bool) {
    if (val.im & 1) != 0 && val.im != 0 {
        (val.conj(p), neg_mod(a, r), neg_mod(b, r), true)
    } else {
        (val, a, b, false)
    }
}

fn seed_gt_walk(g: Fp2, h: Fp2, p: u64, r: u64, rng: &mut SplitMix64) -> GtWalk {
    let a = (rng.next_u64() % (r - 1)) + 1;
    let b = (rng.next_u64() % (r - 1)) + 1;
    let raw = g.pow(a, p).mul(h.pow(b, p), p);
    let (val, ca, cb, _) = canonicalize_conj(raw, a, b, p, r);
    GtWalk {
        val,
        a: ca,
        b: cb,
        re_lag: [0; 4],
        steps_since_dp: 0,
        prev_idx: 0,
        prev_conj: false,
        escape_next: false,
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct MovTransferInfo {
    pub g_re_hex: String,
    pub g_im_hex: String,
    pub h_re_hex: String,
    pub h_im_hex: String,
    pub bilinearity_ok: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct MovTick {
    pub ops: u64,
    pub dp_count: usize,
    pub found: bool,
    pub scalar_hex: Option<String>,
    /// Sampled walk coordinates [re_norm, im_norm, is_dp] for live canvas rendering in G_T
    pub samples: Vec<[f32; 3]>,
    pub collision_point: Option<[f32; 2]>,
}

/// Live stepped MOV solver session: transfers Q = [d]G1 into G_T = mu_r subset F_{p^2}* via
/// the Tate pairing (g = e(G1, G1), h = e(Q, G1) = g^d), then solves h = g^d via conjugation-map
/// Pollard's rho in F_{p^2}* with zero per-step inversions.
pub struct SteppedMovSession {
    curve: &'static SmallCurve,
    q: SmallPoint,
    g: Fp2,
    h: Fp2,
    table: [GtStep; MOV_BRANCHES],
    walks: [GtWalk; MOV_BATCH],
    rng: SplitMix64,
    dp_mask: u64,
    max_steps: u64,
    dps: HashMap<u64, (u64, u64, u64)>,
    total_ops: u64,
    found_scalar: Option<u64>,
    collision_point: Option<[f32; 2]>,
}

impl SteppedMovSession {
    pub fn new(curve: &'static SmallCurve, qx: u64, qy: u64, seed: u64) -> Result<Self, String> {
        let p_pt = curve.generator();
        let q_pt = SmallPoint::Affine(qx, qy);
        let g = tate_pairing(curve, p_pt, p_pt)?;
        let h = tate_pairing(curve, q_pt, p_pt)?;
        if g == Fp2::ONE {
            return Err("degenerate pairing g = 1".to_string());
        }

        let mut rng = SplitMix64::new(seed ^ qx ^ qy.rotate_left(13) ^ 0x4d4f_565f_7461_7465);
        let mut table = [GtStep {
            val: Fp2::ONE,
            alpha: 0,
            beta: 0,
        }; MOV_BRANCHES];
        for entry in &mut table {
            let alpha = (rng.next_u64() % (curve.n - 1)) + 1;
            let beta = (rng.next_u64() % (curve.n - 1)) + 1;
            let val = g.pow(alpha, curve.p).mul(h.pow(beta, curve.p), curve.p);
            *entry = GtStep { val, alpha, beta };
        }

        let mut walks = [GtWalk::ZERO; MOV_BATCH];
        for w in &mut walks {
            *w = seed_gt_walk(g, h, curve.p, curve.n, &mut rng);
        }

        let dp_bits: u32 = match curve.bits {
            0..=40 => 6,
            41..=56 => 13,
            _ => 18,
        };
        let dp_mask = (1u64 << dp_bits) - 1;
        Ok(Self {
            curve,
            q: q_pt,
            g,
            h,
            table,
            walks,
            rng,
            dp_mask,
            max_steps: 24 * (1u64 << dp_bits),
            dps: HashMap::with_capacity(8192),
            total_ops: 0,
            found_scalar: None,
            collision_point: None,
        })
    }

    pub fn transfer_info(&self) -> MovTransferInfo {
        // Quick bilinearity check: g^r == 1 and h^r == 1 in mu_r
        let g_ord_ok = self.g.pow(self.curve.n, self.curve.p) == Fp2::ONE;
        let h_ord_ok = self.h.pow(self.curve.n, self.curve.p) == Fp2::ONE;
        MovTransferInfo {
            g_re_hex: hex::encode(self.curve.encode_coord(self.g.re)),
            g_im_hex: hex::encode(self.curve.encode_coord(self.g.im)),
            h_re_hex: hex::encode(self.curve.encode_coord(self.h.re)),
            h_im_hex: hex::encode(self.curve.encode_coord(self.h.im)),
            bilinearity_ok: g_ord_ok && h_ord_ok && self.g != Fp2::ONE,
        }
    }

    fn resolve_gt_collision(
        &self,
        im1: u64,
        a1: u64,
        b1: u64,
        im2: u64,
        a2: u64,
        b2: u64,
    ) -> Option<u64> {
        let r = self.curve.n;
        let (a_num, b_den) = if im1 == im2 {
            (sub_mod(a2, a1, r), sub_mod(b1, b2, r))
        } else {
            let a_sum = add_mod(a1, a2, r);
            (neg_mod(a_sum, r), add_mod(b1, b2, r))
        };
        if b_den == 0 {
            return None;
        }
        let inv = inv_mod(b_den, r)?;
        let d = mul_mod(a_num, inv, r);
        if d == 0 {
            return None;
        }
        // Final authoritative verification back in G1: [d]G1 == Q
        if self.curve.scalar_mul(self.curve.generator(), d) == self.q {
            Some(d)
        } else {
            None
        }
    }

    pub fn step(&mut self, rounds: u32) -> MovTick {
        let mut samples = Vec::with_capacity(96);
        let p = self.curve.p;
        let r = self.curve.n;
        let p_f = p as f64;

        if self.found_scalar.is_some() {
            return self.make_tick(samples);
        }

        let sample_stride = (rounds / 48).max(1);
        for round_i in 0..rounds {
            for i in 0..MOV_BATCH {
                let w = &mut self.walks[i];
                let mut idx = gt_branch_idx(w.val.re);
                if w.escape_next {
                    idx = (idx + 1) & (MOV_BRANCHES - 1);
                    w.escape_next = false;
                }
                if w.prev_conj && idx == w.prev_idx as usize {
                    idx = (idx + 1) & (MOV_BRANCHES - 1);
                }
                let st = &self.table[idx];
                let raw = w.val.mul(st.val, p);
                let na = add_mod(w.a, st.alpha, r);
                let nb = add_mod(w.b, st.beta, r);
                let (next_val, ca, cb, conj_used) = canonicalize_conj(raw, na, nb, p, r);

                if next_val.re == w.re_lag[0] || next_val.re == w.re_lag[2] {
                    w.escape_next = true;
                }
                w.re_lag[3] = w.re_lag[2];
                w.re_lag[2] = w.re_lag[1];
                w.re_lag[1] = w.re_lag[0];
                w.re_lag[0] = w.val.re;
                w.val = next_val;
                w.a = ca;
                w.b = cb;
                w.prev_idx = idx as u8;
                w.prev_conj = conj_used;
                w.steps_since_dp += 1;
            }
            self.total_ops += MOV_BATCH as u64;

            for i in 0..MOV_BATCH {
                let w = self.walks[i];
                if (w.val.re & self.dp_mask) == 0 {
                    let xn = (w.val.re as f64 / p_f) as f32;
                    let yn = (w.val.im as f64 / p_f) as f32;
                    if samples.len() < 96 {
                        samples.push([xn, yn, 1.0]);
                    }
                    if let Some(&(prev_im, prev_a, prev_b)) = self.dps.get(&w.val.re) {
                        if let Some(d) =
                            self.resolve_gt_collision(w.val.im, w.a, w.b, prev_im, prev_a, prev_b)
                        {
                            self.found_scalar = Some(d);
                            self.collision_point = Some([xn, yn]);
                            return self.make_tick(samples);
                        } else {
                            self.walks[i] = seed_gt_walk(self.g, self.h, p, r, &mut self.rng);
                        }
                    } else {
                        self.dps.insert(w.val.re, (w.val.im, w.a, w.b));
                        self.walks[i].steps_since_dp = 0;
                    }
                } else if round_i % sample_stride == 0
                    && i == (round_i as usize % MOV_BATCH)
                    && samples.len() < 96
                {
                    samples.push([
                        (w.val.re as f64 / p_f) as f32,
                        (w.val.im as f64 / p_f) as f32,
                        0.0,
                    ]);
                } else if w.steps_since_dp > self.max_steps {
                    self.walks[i] = seed_gt_walk(self.g, self.h, p, r, &mut self.rng);
                }
            }
        }
        self.make_tick(samples)
    }

    fn make_tick(&self, samples: Vec<[f32; 3]>) -> MovTick {
        MovTick {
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

#[cfg(test)]
mod tests {
    use super::*;
    use crate::small_curve::{CURVE_SS36, CURVE_SS52};

    #[test]
    fn test_tate_pairing_bilinearity_ss36_and_ss52() {
        for sc in [&CURVE_SS36, &CURVE_SS52] {
            let g1 = sc.generator();
            let base = tate_pairing(sc, g1, g1).unwrap();
            assert_ne!(base, Fp2::ONE, "{} pairing must be non-degenerate", sc.id.as_str());
            assert_eq!(base.pow(sc.n, sc.p), Fp2::ONE, "{} pairing order must divide r", sc.id.as_str());

            let a = 123_456_789u64 % sc.n;
            let b = 987_654_321u64 % sc.n;
            let a_p = sc.scalar_mul(g1, a);
            let b_p = sc.scalar_mul(g1, b);
            let lhs = tate_pairing(sc, a_p, b_p).unwrap();
            let ab = mul_mod(a, b, sc.n);
            let rhs = base.pow(ab, sc.p);
            assert_eq!(lhs, rhs, "{} bilinearity failed", sc.id.as_str());
        }
    }

    #[test]
    fn test_mov_solves_ss36_target() {
        let secret = 0x0a1b_2c3d4u64 % CURVE_SS36.n;
        let SmallPoint::Affine(qx, qy) = CURVE_SS36.scalar_mul(CURVE_SS36.generator(), secret) else {
            panic!("inf");
        };
        let mut sess = SteppedMovSession::new(&CURVE_SS36, qx, qy, 1337).unwrap();
        assert!(sess.transfer_info().bilinearity_ok);
        let mut found = None;
        for _ in 0..4000 {
            let tick = sess.step(64);
            if tick.found {
                found = tick.scalar_hex;
                break;
            }
        }
        assert_eq!(found, Some(hex::encode(CURVE_SS36.encode_coord(secret))));
    }
}
