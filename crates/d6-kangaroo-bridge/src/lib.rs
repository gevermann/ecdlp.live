//! Safe Rust FFI bridge to the C11 `d6-kangaroo` solver suite (`libd6_kangaroo_ffi.a`).
//!
//! Exposes three primary solver entrypoints matching `ecdlp-core` hex-encoding conventions:
//! - [`solve_d6_2d_secp256k1`]: specialized 256-bit Solinas hexagonal `D_6` (`w_K = 6`) 2D GLV-ball solver.
//! - [`solve_gr_1d_secp256k1`]: specialized 256-bit Solinas 1D Galbraith-Ruprai (`w = 2`, `+LA`) solver.
//! - [`solve_generic_curve`]: generalized 2x64..6x64 CIOS Montgomery solver for all 10 verified named curves
//!   (`secp256k1`, `bn254`, `pallas`, `vesta`, `grumpkin`, `bls12-381`, `secp112r1`, `secp128r1`, `secp160r1`, `p256`)
//!   plus arbitrary prime-field short Weierstrass curves up to 384 bits.

use std::ffi::{CStr, CString};
use std::os::raw::{c_char, c_double, c_int};
use std::ptr;

#[repr(C)]
struct D6FfiResult {
    ok: c_int,
    scalar_hex: [c_char; 97],
    total_ops: u64,
    walk_ops: u64,
    la_ops: u64,
    rst_ops: u64,
    dps: u64,
    wall_secs: c_double,
    err_msg: [c_char; 256],
}

impl Default for D6FfiResult {
    fn default() -> Self {
        Self {
            ok: 0,
            scalar_hex: [0; 97],
            total_ops: 0,
            walk_ops: 0,
            la_ops: 0,
            rst_ops: 0,
            dps: 0,
            wall_secs: 0.0,
            err_msg: [0; 256],
        }
    }
}

#[repr(C)]
struct D6FfiCustomCurve {
    name: *const c_char,
    p_hex: *const c_char,
    a_hex: *const c_char,
    b_hex: *const c_char,
    r_hex: *const c_char,
    gx_hex: *const c_char,
    gy_hex: *const c_char,
    beta_hex: *const c_char,
    lambda_hex: *const c_char,
}

extern "C" {
    fn d6_ffi_solve_d6_2d_secp256k1(
        qx_hex: *const c_char,
        qy_hex: *const c_char,
        bits: c_int,
        radius_opt: i64,
        n_threads: c_int,
        batch_size: c_int,
        dp_bits_opt: c_int,
        l_opt: c_int,
        wild_frac_opt: c_double,
        seed: u64,
        quiet: c_int,
        out: *mut D6FfiResult,
    ) -> c_int;

    fn d6_ffi_solve_gr_1d_secp256k1(
        qx_hex: *const c_char,
        qy_hex: *const c_char,
        bits: c_int,
        n_threads: c_int,
        batch_size: c_int,
        dp_bits_opt: c_int,
        l_opt: c_int,
        wild_frac_opt: c_double,
        seed: u64,
        quiet: c_int,
        out: *mut D6FfiResult,
    ) -> c_int;

    fn d6_ffi_solve_generic_curve(
        curve_name: *const c_char,
        custom_spec: *const D6FfiCustomCurve,
        mode_name: *const c_char,
        qx_hex: *const c_char,
        qy_hex: *const c_char,
        bits: c_int,
        radius_opt: i64,
        n_threads: c_int,
        batch_size: c_int,
        dp_bits_opt: c_int,
        l_opt: c_int,
        wild_frac_opt: c_double,
        seed: u64,
        quiet: c_int,
        out: *mut D6FfiResult,
    ) -> c_int;

    fn d6_ffi_derive_target_generic(
        curve_name: *const c_char,
        custom_spec: *const D6FfiCustomCurve,
        is_2d: c_int,
        k1: i64,
        k2: i64,
        qx_hex_out: *mut c_char,
        qx_cap: usize,
        qy_hex_out: *mut c_char,
        qy_cap: usize,
        x_hex_out: *mut c_char,
        x_cap: usize,
        err_out: *mut c_char,
        err_cap: usize,
    ) -> c_int;

    fn d6_ffi_verify_scalar_generic(
        curve_name: *const c_char,
        custom_spec: *const D6FfiCustomCurve,
        qx_hex: *const c_char,
        qy_hex: *const c_char,
        scalar_hex: *const c_char,
    ) -> c_int;
}

/// Supported Kangaroo solver modes.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SolverMode {
    /// Hexagonal `D_6` (`w_K = 6`) 2D GLV-ball Kangaroo (`j = 0` curves only).
    D6_2d,
    /// Pure Wild-Only 2D `D_6` (`p_T = 0`, `rho = 0.80`, `j = 0` curves only).
    D6Wild,
    /// Optimized 1D Galbraith-Ruprai (`w = 2`, `b = 0.08`, `L = 256`, `+LA`).
    Gr1d,
    /// Classic 1D Galbraith-Ruprai (`w = 2`, `b = 0.25`, `L = 64`, `+LA`).
    Gr1dClassic,
    /// Matched 1D 2-herd van Oorschot-Wiener baseline (`w = 1`).
    Vow1d,
    /// Matched 2D GLV-ball isotropic baseline (`w = 1`, `j = 0` curves only).
    Gs2dW1,
    /// Matched 2D GLV-ball inversion-only baseline (`w = 2`, `+LA`, `j = 0` curves only).
    Gs2dW2,
}

impl SolverMode {
    pub fn as_str(&self) -> &'static str {
        match self {
            SolverMode::D6_2d => "d6-2d",
            SolverMode::D6Wild => "d6-wild",
            SolverMode::Gr1d => "gr-1d",
            SolverMode::Gr1dClassic => "gr-1d-classic",
            SolverMode::Vow1d => "vow-1d",
            SolverMode::Gs2dW1 => "gs2d-w1",
            SolverMode::Gs2dW2 => "gs2d-w2",
        }
    }
}

/// Runtime tuning parameters shared across FFI solver entrypoints.
#[derive(Debug, Clone)]
pub struct SolveConfig {
    /// Worker thread count (default: 4).
    pub threads: usize,
    /// Simultaneous Montgomery-batched walks per thread (default: 64).
    pub batch_size: usize,
    /// Optional explicit distinguished-point trailing-zero bit mask (`None` = auto).
    pub dp_bits: Option<u32>,
    /// Optional explicit step table size (`64`, `128`, or `256`; `None` = mode-optimal).
    pub step_table_len: Option<usize>,
    /// Optional explicit wild radius/box fraction `rho` or `b` (`None` = mode-optimal).
    pub wild_frac: Option<f64>,
    /// Optional explicit 2D GLV-ball radius `R` (overrides `bits` for 2D modes).
    pub radius: Option<i64>,
    /// Deterministic PRNG / hash salt seed.
    pub seed: u64,
    /// Suppress C stdout progress lines (default: `true`).
    pub quiet: bool,
}

impl Default for SolveConfig {
    fn default() -> Self {
        Self {
            threads: 4,
            batch_size: 64,
            dp_bits: None,
            step_table_len: None,
            wild_frac: None,
            radius: None,
            seed: 0x2026_1211,
            quiet: true,
        }
    }
}

/// Verified discrete logarithm recovery output returned by the C11 solver.
#[derive(Debug, Clone)]
pub struct SolveResult {
    /// Lowercase hex encoding of recovered `x mod r` (independently verified `[x]G == Q`).
    pub scalar_hex: String,
    /// Total group operations (`walk_ops + la_ops + rst_ops`).
    pub total_ops: u64,
    pub walk_ops: u64,
    pub la_ops: u64,
    pub rst_ops: u64,
    pub dps: u64,
    pub wall_secs: f64,
}

/// Custom prime-field short Weierstrass elliptic curve parameters (`y^2 = x^3 + a x + b` over `F_p`, <= 384 bits).
#[derive(Debug, Clone)]
pub struct CustomCurveSpec<'a> {
    pub name: &'a str,
    pub p_hex: &'a str,
    pub a_hex: &'a str,
    pub b_hex: &'a str,
    pub r_hex: &'a str,
    pub gx_hex: &'a str,
    pub gy_hex: &'a str,
    /// Optional cube root of unity `beta mod p` for `j = 0` (`a = 0`) GLV curves.
    pub beta_hex: Option<&'a str>,
    /// Optional endomorphism eigenvalue `lambda mod r` satisfying `phi(G) = [lambda]G`.
    pub lambda_hex: Option<&'a str>,
}

/// Selector for either a built-in named curve or a custom curve specification.
#[derive(Debug, Clone, Copy)]
pub enum CurveTarget<'a> {
    Named(&'a str),
    Custom(&'a CustomCurveSpec<'a>),
}

impl<'a> From<&'a str> for CurveTarget<'a> {
    fn from(name: &'a str) -> Self {
        CurveTarget::Named(name)
    }
}

/// Derived target public key and ground-truth scalar for testing and verification.
#[derive(Debug, Clone)]
pub struct DerivedTarget {
    pub qx_hex: String,
    pub qy_hex: String,
    pub scalar_hex: String,
}

struct OwnedCustomCurve {
    _name: CString,
    _p: CString,
    _a: CString,
    _b: CString,
    _r: CString,
    _gx: CString,
    _gy: CString,
    _beta: Option<CString>,
    _lambda: Option<CString>,
    raw: D6FfiCustomCurve,
}

impl OwnedCustomCurve {
    fn new(spec: &CustomCurveSpec<'_>) -> Result<Self, String> {
        let name = to_cstring("curve name", spec.name)?;
        let p = to_cstring("p_hex", spec.p_hex)?;
        let a = to_cstring("a_hex", spec.a_hex)?;
        let b = to_cstring("b_hex", spec.b_hex)?;
        let r = to_cstring("r_hex", spec.r_hex)?;
        let gx = to_cstring("gx_hex", spec.gx_hex)?;
        let gy = to_cstring("gy_hex", spec.gy_hex)?;
        let beta = match spec.beta_hex {
            Some(s) if !s.is_empty() => Some(to_cstring("beta_hex", s)?),
            _ => None,
        };
        let lambda = match spec.lambda_hex {
            Some(s) if !s.is_empty() => Some(to_cstring("lambda_hex", s)?),
            _ => None,
        };
        let raw = D6FfiCustomCurve {
            name: name.as_ptr(),
            p_hex: p.as_ptr(),
            a_hex: a.as_ptr(),
            b_hex: b.as_ptr(),
            r_hex: r.as_ptr(),
            gx_hex: gx.as_ptr(),
            gy_hex: gy.as_ptr(),
            beta_hex: beta.as_ref().map_or(ptr::null(), |c| c.as_ptr()),
            lambda_hex: lambda.as_ref().map_or(ptr::null(), |c| c.as_ptr()),
        };
        Ok(Self {
            _name: name,
            _p: p,
            _a: a,
            _b: b,
            _r: r,
            _gx: gx,
            _gy: gy,
            _beta: beta,
            _lambda: lambda,
            raw,
        })
    }
}

fn to_cstring(label: &str, s: &str) -> Result<CString, String> {
    CString::new(s).map_err(|_| format!("{} contains interior NUL byte", label))
}

fn cbuf_to_string(buf: &[c_char]) -> String {
    // SAFETY: The C FFI always writes NUL-terminated UTF-8/ASCII strings into fixed buffers.
    unsafe { CStr::from_ptr(buf.as_ptr()) }
        .to_string_lossy()
        .into_owned()
}

fn convert_ffi_result(ret: c_int, raw: &D6FfiResult) -> Result<SolveResult, String> {
    if ret != 1 || raw.ok != 1 {
        let msg = cbuf_to_string(&raw.err_msg);
        return Err(if msg.is_empty() {
            "d6_kangaroo FFI solver returned failure".to_string()
        } else {
            msg
        });
    }
    Ok(SolveResult {
        scalar_hex: cbuf_to_string(&raw.scalar_hex),
        total_ops: raw.total_ops,
        walk_ops: raw.walk_ops,
        la_ops: raw.la_ops,
        rst_ops: raw.rst_ops,
        dps: raw.dps,
        wall_secs: raw.wall_secs,
    })
}

/// Solve a 2D GLV-ball discrete logarithm on real 256-bit `secp256k1` using the specialized
/// Solinas hexagonal `D_6` (`w_K = 6`, `+LA`) engine.
///
/// The target point `Q = [k_1 + k_2 * lambda]G` must lie inside the Eisenstein ball `B_R`
/// with `|B_R| ~= 2^bits` (or explicit `cfg.radius`).
pub fn solve_d6_2d_secp256k1(
    qx_hex: &str,
    qy_hex: &str,
    bits: u32,
    cfg: &SolveConfig,
) -> Result<SolveResult, String> {
    let qx = to_cstring("qx_hex", qx_hex)?;
    let qy = to_cstring("qy_hex", qy_hex)?;
    let mut raw = D6FfiResult::default();
    let ret = unsafe {
        d6_ffi_solve_d6_2d_secp256k1(
            qx.as_ptr(),
            qy.as_ptr(),
            bits as c_int,
            cfg.radius.unwrap_or(0),
            cfg.threads.max(1) as c_int,
            cfg.batch_size.max(1) as c_int,
            cfg.dp_bits.unwrap_or(0) as c_int,
            cfg.step_table_len.unwrap_or(0) as c_int,
            cfg.wild_frac.unwrap_or(0.0),
            cfg.seed,
            if cfg.quiet { 1 } else { 0 },
            &mut raw,
        )
    };
    convert_ffi_result(ret, &raw)
}

/// Solve a bounded 1D interval discrete logarithm `Q = [x]G` with `x in [-2^(bits-1), 2^(bits-1))`
/// on real 256-bit `secp256k1` using the specialized Solinas Galbraith-Ruprai (`w = 2`, `+LA`) engine.
pub fn solve_gr_1d_secp256k1(
    qx_hex: &str,
    qy_hex: &str,
    bits: u32,
    cfg: &SolveConfig,
) -> Result<SolveResult, String> {
    let qx = to_cstring("qx_hex", qx_hex)?;
    let qy = to_cstring("qy_hex", qy_hex)?;
    let mut raw = D6FfiResult::default();
    let ret = unsafe {
        d6_ffi_solve_gr_1d_secp256k1(
            qx.as_ptr(),
            qy.as_ptr(),
            bits as c_int,
            cfg.threads.max(1) as c_int,
            cfg.batch_size.max(1) as c_int,
            cfg.dp_bits.unwrap_or(0) as c_int,
            cfg.step_table_len.unwrap_or(0) as c_int,
            cfg.wild_frac.unwrap_or(0.0),
            cfg.seed,
            if cfg.quiet { 1 } else { 0 },
            &mut raw,
        )
    };
    convert_ffi_result(ret, &raw)
}

/// Solve a bounded discrete logarithm on any built-in named curve (`secp256k1`, `bn254`,
/// `pallas`, `vesta`, `grumpkin`, `bls12-381`, `secp112r1`, `secp128r1`, `secp160r1`, `p256`)
/// or arbitrary custom prime-field curve up to 384 bits via the CIOS Montgomery C11 engine.
pub fn solve_generic_curve(
    curve: CurveTarget<'_>,
    mode: SolverMode,
    qx_hex: &str,
    qy_hex: &str,
    bits: u32,
    cfg: &SolveConfig,
) -> Result<SolveResult, String> {
    let mode_c = to_cstring("mode", mode.as_str())?;
    let qx = to_cstring("qx_hex", qx_hex)?;
    let qy = to_cstring("qy_hex", qy_hex)?;

    let (curve_c, custom_owned) = match curve {
        CurveTarget::Named(name) => (Some(to_cstring("curve_name", name)?), None),
        CurveTarget::Custom(spec) => (None, Some(OwnedCustomCurve::new(spec)?)),
    };

    let mut raw = D6FfiResult::default();
    let ret = unsafe {
        d6_ffi_solve_generic_curve(
            curve_c.as_ref().map_or(ptr::null(), |c| c.as_ptr()),
            custom_owned
                .as_ref()
                .map_or(ptr::null(), |c| &c.raw as *const D6FfiCustomCurve),
            mode_c.as_ptr(),
            qx.as_ptr(),
            qy.as_ptr(),
            bits as c_int,
            cfg.radius.unwrap_or(0),
            cfg.threads.max(1) as c_int,
            cfg.batch_size.max(1) as c_int,
            cfg.dp_bits.unwrap_or(0) as c_int,
            cfg.step_table_len.unwrap_or(0) as c_int,
            cfg.wild_frac.unwrap_or(0.0),
            cfg.seed,
            if cfg.quiet { 1 } else { 0 },
            &mut raw,
        )
    };
    convert_ffi_result(ret, &raw)
}

/// Derive a verified target point `Q = [k1]G` (when `is_2d == false`) or
/// `Q = [k1 + k2 * lambda]G` (when `is_2d == true`) on any named or custom curve.
pub fn derive_target_generic(
    curve: CurveTarget<'_>,
    is_2d: bool,
    k1: i64,
    k2: i64,
) -> Result<DerivedTarget, String> {
    let (curve_c, custom_owned) = match curve {
        CurveTarget::Named(name) => (Some(to_cstring("curve_name", name)?), None),
        CurveTarget::Custom(spec) => (None, Some(OwnedCustomCurve::new(spec)?)),
    };

    let mut qx_buf = [0 as c_char; 97];
    let mut qy_buf = [0 as c_char; 97];
    let mut x_buf = [0 as c_char; 97];
    let mut err_buf = [0 as c_char; 256];

    let ret = unsafe {
        d6_ffi_derive_target_generic(
            curve_c.as_ref().map_or(ptr::null(), |c| c.as_ptr()),
            custom_owned
                .as_ref()
                .map_or(ptr::null(), |c| &c.raw as *const D6FfiCustomCurve),
            if is_2d { 1 } else { 0 },
            k1,
            k2,
            qx_buf.as_mut_ptr(),
            qx_buf.len(),
            qy_buf.as_mut_ptr(),
            qy_buf.len(),
            x_buf.as_mut_ptr(),
            x_buf.len(),
            err_buf.as_mut_ptr(),
            err_buf.len(),
        )
    };
    if ret != 1 {
        return Err(cbuf_to_string(&err_buf));
    }
    Ok(DerivedTarget {
        qx_hex: cbuf_to_string(&qx_buf),
        qy_hex: cbuf_to_string(&qy_buf),
        scalar_hex: cbuf_to_string(&x_buf),
    })
}

/// Independently verify `[scalar_hex]G == (qx_hex, qy_hex)` on the given curve.
pub fn verify_scalar_generic(
    curve: CurveTarget<'_>,
    qx_hex: &str,
    qy_hex: &str,
    scalar_hex: &str,
) -> Result<bool, String> {
    let qx = to_cstring("qx_hex", qx_hex)?;
    let qy = to_cstring("qy_hex", qy_hex)?;
    let sc = to_cstring("scalar_hex", scalar_hex)?;
    let (curve_c, custom_owned) = match curve {
        CurveTarget::Named(name) => (Some(to_cstring("curve_name", name)?), None),
        CurveTarget::Custom(spec) => (None, Some(OwnedCustomCurve::new(spec)?)),
    };
    let ret = unsafe {
        d6_ffi_verify_scalar_generic(
            curve_c.as_ref().map_or(ptr::null(), |c| c.as_ptr()),
            custom_owned
                .as_ref()
                .map_or(ptr::null(), |c| &c.raw as *const D6FfiCustomCurve),
            qx.as_ptr(),
            qy.as_ptr(),
            sc.as_ptr(),
        )
    };
    Ok(ret == 1)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn fast_test_cfg(seed: u64) -> SolveConfig {
        SolveConfig {
            threads: 4,
            batch_size: 32,
            dp_bits: Some(4),
            step_table_len: None,
            wild_frac: None,
            radius: None,
            seed,
            quiet: true,
        }
    }

    #[test]
    fn test_solve_d6_2d_secp256k1_real_recovery() {
        // 24-bit GLV ball has R ~= 2151; choose (k1, k2) = (1317, -941), norm = 3,859,179 <= 2151^2
        let target = derive_target_generic("secp256k1".into(), true, 1317, -941)
            .expect("derive secp256k1 2D target");
        let res = solve_d6_2d_secp256k1(
            &target.qx_hex,
            &target.qy_hex,
            24,
            &fast_test_cfg(0xA101),
        )
        .expect("solve_d6_2d_secp256k1");
        assert_eq!(res.scalar_hex, target.scalar_hex);
        assert!(res.total_ops > 0 && res.walk_ops > 0);
        assert!(verify_scalar_generic(
            "secp256k1".into(),
            &target.qx_hex,
            &target.qy_hex,
            &res.scalar_hex
        )
        .unwrap());
    }

    #[test]
    fn test_solve_gr_1d_secp256k1_positive_and_negative() {
        for (idx, secret) in [3_141_592_i64, -5_242_881_i64].into_iter().enumerate() {
            let target = derive_target_generic("secp256k1".into(), false, secret, 0)
                .expect("derive secp256k1 1D target");
            let res = solve_gr_1d_secp256k1(
                &target.qx_hex,
                &target.qy_hex,
                24,
                &fast_test_cfg(0xB201 + idx as u64),
            )
            .expect("solve_gr_1d_secp256k1");
            assert_eq!(res.scalar_hex, target.scalar_hex);
            assert!(verify_scalar_generic(
                "secp256k1".into(),
                &target.qx_hex,
                &target.qy_hex,
                &res.scalar_hex
            )
            .unwrap());
        }
    }

    #[test]
    fn test_solve_generic_j0_curves_bn254_pallas_bls12_381() {
        let cases = [
            ("bn254", SolverMode::D6_2d, 1103_i64, 729_i64, 0xC301_u64),
            ("bn254", SolverMode::D6Wild, -812_i64, 517_i64, 0xC302_u64),
            ("pallas", SolverMode::D6_2d, -1201_i64, -445_i64, 0xC303_u64),
            ("bls12-381", SolverMode::D6_2d, 977_i64, -803_i64, 0xC304_u64),
        ];
        for (curve, mode, k1, k2, seed) in cases {
            let target = derive_target_generic(curve.into(), true, k1, k2)
                .unwrap_or_else(|e| panic!("derive {} failed: {}", curve, e));
            let res = solve_generic_curve(
                curve.into(),
                mode,
                &target.qx_hex,
                &target.qy_hex,
                24,
                &fast_test_cfg(seed),
            )
            .unwrap_or_else(|e| panic!("solve {} {:?} failed: {}", curve, mode, e));
            assert_eq!(res.scalar_hex, target.scalar_hex);
            assert!(verify_scalar_generic(
                curve.into(),
                &target.qx_hex,
                &target.qy_hex,
                &res.scalar_hex
            )
            .unwrap());
        }
    }

    #[test]
    fn test_solve_generic_non_j0_curves_secp112r1_secp160r1_p256() {
        let cases = [
            ("secp112r1", SolverMode::Gr1d, -4_102_913_i64, 0xD401_u64),
            ("secp112r1", SolverMode::Vow1d, 2_718_281_i64, 0xD402_u64),
            ("secp160r1", SolverMode::Gr1d, 6_022_140_i64, 0xD403_u64),
            ("p256", SolverMode::Gr1d, -1_618_033_i64, 0xD404_u64),
        ];
        for (curve, mode, k1, seed) in cases {
            let target = derive_target_generic(curve.into(), false, k1, 0)
                .unwrap_or_else(|e| panic!("derive {} failed: {}", curve, e));
            let res = solve_generic_curve(
                curve.into(),
                mode,
                &target.qx_hex,
                &target.qy_hex,
                24,
                &fast_test_cfg(seed),
            )
            .unwrap_or_else(|e| panic!("solve {} {:?} failed: {}", curve, mode, e));
            assert_eq!(res.scalar_hex, target.scalar_hex);
            assert!(verify_scalar_generic(
                curve.into(),
                &target.qx_hex,
                &target.qy_hex,
                &res.scalar_hex
            )
            .unwrap());
        }
    }

    #[test]
    fn test_solve_custom_curve_vesta() {
        let vesta = CustomCurveSpec {
            name: "custom-vesta",
            p_hex: "40000000000000000000000000000000224698fc0994a8dd8c46eb2100000001",
            a_hex: "0",
            b_hex: "5",
            r_hex: "40000000000000000000000000000000224698fc094cf91b992d30ed00000001",
            gx_hex: "40000000000000000000000000000000224698fc0994a8dd8c46eb2100000000",
            gy_hex: "2",
            beta_hex: Some("06819a58283e528e511db4d81cf70f5a0fed467d47c033af2aa9d2e050aa0e4f"),
            lambda_hex: Some("12ccca834acdba712caad5dc57aab1b01d1f8bd237ad31491dad5ebdfdfe4ab9"),
        };
        let target = derive_target_generic(CurveTarget::Custom(&vesta), true, 877, 613)
            .expect("derive custom vesta target");
        let res = solve_generic_curve(
            CurveTarget::Custom(&vesta),
            SolverMode::D6_2d,
            &target.qx_hex,
            &target.qy_hex,
            24,
            &fast_test_cfg(0xE501),
        )
        .expect("solve custom vesta");
        assert_eq!(res.scalar_hex, target.scalar_hex);
        assert!(verify_scalar_generic(
            CurveTarget::Custom(&vesta),
            &target.qx_hex,
            &target.qy_hex,
            &res.scalar_hex
        )
        .unwrap());
    }

    #[test]
    fn test_rejects_invalid_inputs_cleanly() {
        let target = derive_target_generic("p256".into(), false, 12345, 0).unwrap();
        // Non-j=0 curve cannot use d6-2d
        let err = solve_generic_curve(
            "p256".into(),
            SolverMode::D6_2d,
            &target.qx_hex,
            &target.qy_hex,
            24,
            &fast_test_cfg(1),
        )
        .unwrap_err();
        assert!(err.contains("GLV"), "unexpected error: {}", err);

        // Off-curve point rejected on secp256k1
        let err_off = solve_d6_2d_secp256k1("1", "1", 24, &fast_test_cfg(1)).unwrap_err();
        assert!(err_off.contains("not on secp256k1"), "unexpected error: {}", err_off);

        // Malformed hex rejected
        assert!(solve_gr_1d_secp256k1("zzzz", "1", 24, &fast_test_cfg(1)).is_err());
    }
}
