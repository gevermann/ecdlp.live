/*
 * d6_kangaroo_ffi.h: C11 FFI ABI for Hexagonal D_6 GLV-Ball Kangaroo and Generalized
 * Multi-Curve CIOS Montgomery Solvers (consumed by rust-bridge/ via libd6_kangaroo_ffi.a).
 */
#ifndef D6_KANGAROO_FFI_H
#define D6_KANGAROO_FFI_H

#include <stddef.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

typedef struct {
    int      ok;              /* 1 on verified recovery ([x]G == Q), 0 on error */
    char     scalar_hex[97];  /* lowercase hex of recovered x mod r (zero-padded to scalar_bytes) */
    uint64_t total_ops;       /* walk_ops + la_ops + rst_ops */
    uint64_t walk_ops;
    uint64_t la_ops;
    uint64_t rst_ops;
    uint64_t dps;
    double   wall_secs;
    char     err_msg[256];
} d6_ffi_result_t;

typedef struct {
    const char *name;         /* optional label for custom curve */
    const char *p_hex;
    const char *a_hex;
    const char *b_hex;
    const char *r_hex;
    const char *gx_hex;
    const char *gy_hex;
    const char *beta_hex;     /* NULL or "" for non-j=0 curves */
    const char *lambda_hex;   /* NULL or "" for non-j=0 curves */
} d6_ffi_custom_curve_t;

/* Fast specialized 256-bit Solinas secp256k1 entrypoints (d6_kangaroo_cpu.c) */
int d6_ffi_solve_d6_2d_secp256k1(
    const char *qx_hex,
    const char *qy_hex,
    int bits,
    int64_t radius_opt,
    int n_threads,
    int batch_size,
    int dp_bits_opt,
    int L_opt,
    double wild_frac_opt,
    uint64_t seed,
    int quiet,
    d6_ffi_result_t *out);

int d6_ffi_solve_gr_1d_secp256k1(
    const char *qx_hex,
    const char *qy_hex,
    int bits,
    int n_threads,
    int batch_size,
    int dp_bits_opt,
    int L_opt,
    double wild_frac_opt,
    uint64_t seed,
    int quiet,
    d6_ffi_result_t *out);

/* Generalized CIOS Montgomery entrypoint for all 10 named curves + arbitrary custom curves (<= 384b) */
int d6_ffi_solve_generic_curve(
    const char *curve_name,
    const d6_ffi_custom_curve_t *custom_spec,
    const char *mode_name,
    const char *qx_hex,
    const char *qy_hex,
    int bits,
    int64_t radius_opt,
    int n_threads,
    int batch_size,
    int dp_bits_opt,
    int L_opt,
    double wild_frac_opt,
    uint64_t seed,
    int quiet,
    d6_ffi_result_t *out);

/* Derive verified public key Q = [k1]G (is_2d == 0) or [k1 + k2*lambda]G (is_2d == 1) */
int d6_ffi_derive_target_generic(
    const char *curve_name,
    const d6_ffi_custom_curve_t *custom_spec,
    int is_2d,
    int64_t k1,
    int64_t k2,
    char *qx_hex_out,
    size_t qx_cap,
    char *qy_hex_out,
    size_t qy_cap,
    char *x_hex_out,
    size_t x_cap,
    char *err_out,
    size_t err_cap);

/* Independently verify [scalar_hex]G == (qx_hex, qy_hex) on the specified curve */
int d6_ffi_verify_scalar_generic(
    const char *curve_name,
    const d6_ffi_custom_curve_t *custom_spec,
    const char *qx_hex,
    const char *qy_hex,
    const char *scalar_hex);

#ifdef __cplusplus
}
#endif

#endif /* D6_KANGAROO_FFI_H */
