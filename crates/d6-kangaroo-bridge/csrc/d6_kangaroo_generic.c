/*
 * d6_kangaroo_generic.c: Generalized Multi-Threaded C11 Hexagonal D_6 (w_K = 6) GLV-Ball
 * Kangaroo and Optimized 1D Galbraith-Ruprai (w = 2) Solver for Arbitrary Prime-Field
 * Short Weierstrass Elliptic Curves up to 384 Bits (2x64 through 6x64 CIOS Montgomery).
 *
 * Built-in verified named curves (10):
 *   j = 0 GLV (w_K = 6): secp256k1, bn254 (G1), pallas, vesta, grumpkin, bls12-381 (G1)
 *   Non-j = 0 (w = 2)  : secp112r1, secp128r1, secp160r1 (p160), p256 (secp256r1)
 *   Custom curves      : --custom-curve --p --a --b --r --gx --gy [--beta --lambda]
 *
 * Modes:
 *   d6-2d        : Hexagonal D_6 (w_K = 6) 2D GLV-ball Kangaroo (j = 0 curves only)
 *   d6-wild      : Pure Wild-Only 2D D_6 (p_T = 0, rho = 0.80, j = 0 curves only)
 *   gr-1d        : Optimized 1D Galbraith-Ruprai (w = 2, b = 0.08, L = 256, +LA)
 *   gr-1d-classic: Classic 1D Galbraith-Ruprai (w = 2, b = 0.25, L = 64, +LA)
 *   vow-1d       : Matched 1D 2-herd van Oorschot-Wiener baseline (w = 1, drifting)
 *   gs2d-w1      : Matched 2D GLV-ball baseline (w = 1, zero-mean isotropic, j = 0 only)
 *   gs2d-w2      : Matched 2D GLV-ball inversion-only baseline (w = 2, +LA, j = 0 only)
 *
 * Build:
 *   clang -O3 -march=native -pthread -Wall -Wextra -Werror d6_kangaroo_generic.c -lm -o d6_kangaroo_generic
 */
#include "mont_multi.h"
#ifdef D6_KANGAROO_FFI
#include "d6_kangaroo_ffi.h"
#endif
#include <pthread.h>
#ifdef __APPLE__
#include <pthread/qos.h>
#endif
#include <stdatomic.h>
#include <time.h>
#include <unistd.h>

/* ======================== Timing Utilities ======================== */

static inline uint64_t g_wall_ns(void) {
    struct timespec ts;
    clock_gettime(CLOCK_MONOTONIC, &ts);
    return (uint64_t)ts.tv_sec * 1000000000ULL + (uint64_t)ts.tv_nsec;
}

#ifndef D6_KANGAROO_NO_MAIN
static inline uint64_t g_thread_cpu_ns(void) {
    struct timespec ts;
    clock_gettime(CLOCK_THREAD_CPUTIME_ID, &ts);
    return (uint64_t)ts.tv_sec * 1000000000ULL + (uint64_t)ts.tv_nsec;
}

/* Naive 2-M_p D_6 canonicalization for head-to-head microbench comparison with 1-M_p */
static inline int ec_g_canon_w6_naive2m(const ec_curve_t *C, ec_gpt_t *P, int *neg_out) {
    if (P->inf) { *neg_out = 0; return 0; }
    const mont_ctx_t *fp = &C->fp;
    const int N = fp->nlimbs;
    u384_t x0 = P->x, x1, x2;
    mont_mul(fp, &x1, &x0, &C->beta_m);
    mont_mul(fp, &x2, &x0, &C->beta2_m);

    int j = 0;
    u384_t xmin = x0;
    if (u384_cmp_n(&x1, &xmin, N) < 0) { xmin = x1; j = 1; }
    if (u384_cmp_n(&x2, &xmin, N) < 0) { xmin = x2; j = 2; }
    P->x = xmin;

    int neg = (int)(P->y.v[0] & 1ULL);
    if (neg) mont_neg(fp, &P->y, &P->y);
    *neg_out = neg;
    return j;
}
#endif

/* ======================== Solver Modes & Configuration ======================== */

typedef enum {
    GMODE_D6_2D = 0,
    GMODE_D6_WILD,
    GMODE_GR_1D,
    GMODE_GR_1D_CLASSIC,
    GMODE_VOW_1D,
    GMODE_GS2D_W1,
    GMODE_GS2D_W2
} gmode_t;

static const char *gmode_name(gmode_t m) {
    switch (m) {
        case GMODE_D6_2D:         return "d6-2d";
        case GMODE_D6_WILD:       return "d6-wild";
        case GMODE_GR_1D:         return "gr-1d";
        case GMODE_GR_1D_CLASSIC: return "gr-1d-classic";
        case GMODE_VOW_1D:        return "vow-1d";
        case GMODE_GS2D_W1:       return "gs2d-w1";
        case GMODE_GS2D_W2:       return "gs2d-w2";
    }
    return "unknown";
}

static int parse_gmode(const char *s, gmode_t *out) {
    if (!s) return 0;
    if (strcmp(s, "d6-2d") == 0)         { *out = GMODE_D6_2D; return 1; }
    if (strcmp(s, "d6-wild") == 0)       { *out = GMODE_D6_WILD; return 1; }
    if (strcmp(s, "gr-1d") == 0)         { *out = GMODE_GR_1D; return 1; }
    if (strcmp(s, "gr-1d-classic") == 0) { *out = GMODE_GR_1D_CLASSIC; return 1; }
    if (strcmp(s, "vow-1d") == 0)        { *out = GMODE_VOW_1D; return 1; }
    if (strcmp(s, "gs2d-w1") == 0)       { *out = GMODE_GS2D_W1; return 1; }
    if (strcmp(s, "gs2d-w2") == 0)       { *out = GMODE_GS2D_W2; return 1; }
    return 0;
}

static inline int gmode_is_2d(gmode_t m) {
    return (m == GMODE_D6_2D || m == GMODE_D6_WILD || m == GMODE_GS2D_W1 || m == GMODE_GS2D_W2);
}

static inline int gmode_sym_w(gmode_t m) {
    if (m == GMODE_D6_2D || m == GMODE_D6_WILD) return 6;
    if (m == GMODE_GR_1D || m == GMODE_GR_1D_CLASSIC || m == GMODE_GS2D_W2) return 2;
    return 1;
}

/* ======================== Open-Addressing DP Table ======================== */

typedef struct {
    uint64_t key0;
    uint64_t key1;
    int64_t  a1;
    int64_t  a2;
    uint8_t  u_code;   /* 0 = Tame, 1..6 = Wild mu_6 unit (+1,+w,+w^2,-1,-w,-w^2) */
    uint8_t  used;
    uint8_t  pad[6];
} gdp_slot_t;

typedef struct {
    gdp_slot_t *slots;
    size_t cap;
    size_t count;
} gdp_table_t;

static void gdp_table_init(gdp_table_t *t, size_t cap_pow2) {
    if (cap_pow2 < 1024) cap_pow2 = 1024;
    size_t p2 = 1;
    while (p2 < cap_pow2) p2 <<= 1;
    t->cap = p2;
    t->count = 0;
    t->slots = (gdp_slot_t *)calloc(p2, sizeof(gdp_slot_t));
    assert(t->slots != NULL);
}

static void gdp_table_free(gdp_table_t *t) {
    free(t->slots);
    t->slots = NULL;
    t->cap = 0;
    t->count = 0;
}

static inline size_t gdp_hash(uint64_t k0, uint64_t k1, size_t mask) {
    uint64_t h = k0 ^ (k1 * 0x9E3779B97F4A7C15ULL);
    h ^= h >> 33;
    h *= 0xFF51AFD7ED558CCDULL;
    h ^= h >> 33;
    return (size_t)h & mask;
}

static void gdp_table_grow(gdp_table_t *t) {
    size_t ncap = t->cap * 2;
    gdp_slot_t *ns = (gdp_slot_t *)calloc(ncap, sizeof(gdp_slot_t));
    assert(ns != NULL);
    size_t mask = ncap - 1;
    for (size_t i = 0; i < t->cap; i++) {
        if (t->slots[i].used) {
            size_t p = gdp_hash(t->slots[i].key0, t->slots[i].key1, mask);
            while (ns[p].used) p = (p + 1) & mask;
            ns[p] = t->slots[i];
        }
    }
    free(t->slots);
    t->slots = ns;
    t->cap = ncap;
}

static int gdp_table_put(gdp_table_t *t, uint64_t k0, uint64_t k1,
                         uint8_t u_code, int64_t a1, int64_t a2, gdp_slot_t *out) {
    if (t->count * 2 >= t->cap) gdp_table_grow(t);
    size_t mask = t->cap - 1;
    size_t p = gdp_hash(k0, k1, mask);
    while (t->slots[p].used) {
        if (t->slots[p].key0 == k0 && t->slots[p].key1 == k1) {
            if (out) *out = t->slots[p];
            return 1;
        }
        p = (p + 1) & mask;
    }
    t->slots[p].key0 = k0;
    t->slots[p].key1 = k1;
    t->slots[p].a1 = a1;
    t->slots[p].a2 = a2;
    t->slots[p].u_code = u_code;
    t->slots[p].used = 1;
    t->count++;
    return 0;
}

/* Crash-safe binary checkpoint save/load */
#define GCKPT_MAGIC 0x443647454E303031ULL /* "D6GEN001" */

typedef struct {
    uint64_t magic;
    char     curve_name[32];
    u384_t   mod_p;
    u384_t   mod_r;
    uint32_t mode;
    uint32_t dp_bits;
    uint64_t salt;
    int64_t  radius_or_halfN;
    u384_t   qx_m;
    u384_t   qy_m;
    uint64_t total_ops;
    uint64_t count;
} gckpt_hdr_t;

static int gdp_save_checkpoint(const char *path, const ec_curve_t *C, gmode_t mode,
                               uint32_t dp_bits, uint64_t salt, int64_t radius_or_halfN,
                               ec_gpt_t Q_m, uint64_t total_ops, const gdp_table_t *t) {
    if (!path || !path[0]) return 0;
    char tmp[1024];
    snprintf(tmp, sizeof(tmp), "%s.tmp", path);
    FILE *f = fopen(tmp, "wb");
    if (!f) return 0;
    gckpt_hdr_t hdr;
    memset(&hdr, 0, sizeof(hdr));
    hdr.magic = GCKPT_MAGIC;
    memcpy(hdr.curve_name, C->name, sizeof(hdr.curve_name));
    hdr.mod_p = C->fp.mod;
    hdr.mod_r = C->fr.mod;
    hdr.mode = (uint32_t)mode;
    hdr.dp_bits = dp_bits;
    hdr.salt = salt;
    hdr.radius_or_halfN = radius_or_halfN;
    hdr.qx_m = Q_m.x;
    hdr.qy_m = Q_m.y;
    hdr.total_ops = total_ops;
    hdr.count = (uint64_t)t->count;
    fwrite(&hdr, sizeof(hdr), 1, f);
    for (size_t i = 0; i < t->cap; i++) {
        if (t->slots[i].used) fwrite(&t->slots[i], sizeof(gdp_slot_t), 1, f);
    }
    fclose(f);
    return (rename(tmp, path) == 0);
}

static size_t gdp_load_checkpoint(const char *path, const ec_curve_t *C, gmode_t mode,
                                  uint32_t dp_bits, uint64_t salt, int64_t radius_or_halfN,
                                  ec_gpt_t Q_m, uint64_t *prev_ops_out, gdp_table_t *t) {
    if (!path || !path[0]) return 0;
    FILE *f = fopen(path, "rb");
    if (!f) return 0;
    gckpt_hdr_t hdr;
    if (fread(&hdr, sizeof(hdr), 1, f) != 1 || hdr.magic != GCKPT_MAGIC ||
        !u384_eq(&hdr.mod_p, &C->fp.mod) || !u384_eq(&hdr.mod_r, &C->fr.mod) ||
        hdr.mode != (uint32_t)mode || hdr.dp_bits != dp_bits || hdr.salt != salt ||
        hdr.radius_or_halfN != radius_or_halfN ||
        !u384_eq(&hdr.qx_m, &Q_m.x) || !u384_eq(&hdr.qy_m, &Q_m.y)) {
        fclose(f);
        return 0;
    }
    if (prev_ops_out) *prev_ops_out = hdr.total_ops;
    size_t loaded = 0;
    gdp_slot_t s, ex;
    while (fread(&s, sizeof(gdp_slot_t), 1, f) == 1) {
        if (s.used) {
            gdp_table_put(t, s.key0, s.key1, s.u_code, s.a1, s.a2, &ex);
            loaded++;
        }
    }
    fclose(f);
    return loaded;
}

/* ======================== Step-Set Construction ======================== */

#define GMAX_STEPS 256

typedef struct {
    int L;
    int64_t  s1[GMAX_STEPS];
    int64_t  s2[GMAX_STEPS];
    ec_gpt_t pts[GMAX_STEPS];
} gstep_table_t;

static void build_g_step_table(gstep_table_t *st, const ec_gtables_t *gtbl,
                               gmode_t mode, int L, int64_t R_or_halfN,
                               uint32_t dp_bits, int n_walks_total, uint64_t seed) {
    assert(L == 64 || L == 128 || L == 256);
    st->L = L;
    grng_t rng;
    grng_init(&rng, seed ^ 0x57E97AB1E0000001ULL ^ ((uint64_t)mode << 16) ^ (uint64_t)L);

    double sqrtT = ldexp(1.0, (int)dp_bits / 2) * ((dp_bits & 1) ? 1.4142135623730951 : 1.0);

    if (gmode_is_2d(mode)) {
        assert(gtbl->C.has_glv);
        int64_t R = R_or_halfN;
        int sym_w = gmode_sym_w(mode);
        double target_max = (0.12 * (double)R) / sqrtT;
        if (target_max > 0.04 * (double)R) target_max = 0.04 * (double)R;
        if (target_max < 120.0) target_max = (R > 60) ? (double)R * 0.15 : 30.0;
        if (R >= 10000 && target_max < 500.0) target_max = 500.0;
        int64_t smax = (int64_t)llround(target_max);
        int64_t smin = (int64_t)llround(0.30 * (double)smax);
        if (smin < 10) smin = 10;
        if (smax <= smin + 32) smax = smin + 64;

        i128_t norms[GMAX_STEPS];
        for (int i = 0; i < L; i++) {
            int tries = 0;
            while (1) {
                int64_t a, b;
                if (sym_w == 1) {
                    gsample_glv_ball(&rng, smax, &a, &b);
                    i128_t nm = (i128_t)a * a - (i128_t)a * b + (i128_t)b * b;
                    if (nm < (i128_t)smin * smin) continue;
                    int dup = 0;
                    for (int j = 0; j < i; j++) if (norms[j] == nm) { dup = 1; break; }
                    if (dup && ++tries < 20000) continue;
                    st->s1[i] = a; st->s2[i] = b; norms[i] = nm;
                    st->pts[i] = ec_g_fast_mul_2d(gtbl, a, b, NULL);
                    break;
                } else {
                    a = smin + (int64_t)(grng_next(&rng) % (uint64_t)(smax - smin + 1));
                    b = (int64_t)(grng_next(&rng) % (uint64_t)a);
                    i128_t nm = (i128_t)a * a - (i128_t)a * b + (i128_t)b * b;
                    int dup = 0;
                    for (int j = 0; j < i; j++) if (norms[j] == nm) { dup = 1; break; }
                    if (dup) {
                        if (++tries > 50000) { smax += smax / 4 + 16; tries = 0; }
                        continue;
                    }
                    st->s1[i] = a; st->s2[i] = b; norms[i] = nm;
                    st->pts[i] = ec_g_fast_mul_2d(gtbl, a, b, NULL);
                    break;
                }
            }
        }
    } else if (mode == GMODE_VOW_1D) {
        double N = 2.0 * (double)R_or_halfN;
        double m_herds = fmax(1.0, 0.5 * (double)n_walks_total);
        double mu_opt = 0.50 * sqrt(m_herds * N);
        double raw[GMAX_STEPS], rsum = 0.0;
        for (int i = 0; i < L; i++) {
            raw[i] = 1.0 + (double)(grng_next(&rng) % 1000000ULL) / 500000.0;
            rsum += raw[i];
        }
        double sc = (mu_opt * (double)L) / rsum;
        for (int i = 0; i < L; i++) {
            int64_t s = (int64_t)llround(raw[i] * sc);
            if (s < 1) s = 1;
            st->s1[i] = s;
            st->s2[i] = 0;
            st->pts[i] = ec_g_fast_mul_1d(gtbl, s, NULL);
        }
    } else {
        double N = 2.0 * (double)R_or_halfN;
        double target_max = (0.008 * N) / sqrtT;
        if (target_max > 0.002 * N) target_max = 0.002 * N;
        if (target_max < 2000.0) target_max = (N > 4000.0) ? 0.01 * N : 100.0;
        int64_t smax = (int64_t)llround(target_max);
        int64_t smin = (int64_t)llround(0.15 * (double)smax);
        if (smin < 10) smin = 10;
        if (smax <= smin + L * 4) smax = smin + L * 8;
        for (int i = 0; i < L; i++) {
            while (1) {
                int64_t s = smin + (int64_t)(grng_next(&rng) % (uint64_t)(smax - smin + 1));
                int dup = 0;
                for (int j = 0; j < i; j++) if (st->s1[j] == s) { dup = 1; break; }
                if (!dup) {
                    st->s1[i] = s;
                    st->s2[i] = 0;
                    st->pts[i] = ec_g_fast_mul_1d(gtbl, s, NULL);
                    break;
                }
            }
        }
    }
}

/* ======================== Walk State & Batched Seeding ======================== */

typedef struct {
    ec_gpt_t pt;
    int64_t  a1, a2;
    uint8_t  u_code;   /* 0 = Tame, 1..6 = Wild mu_6 unit */
    uint8_t  is_wild_slot;
    uint32_t len;
    uint64_t ring[8];
} gwalk_t;

#ifndef D6_KANGAROO_NO_MAIN
static void seed_g_walk(gwalk_t *w, const ec_gtables_t *gtbl, const ec_gpt_t *Q_m,
                        gmode_t mode, int64_t R_or_halfN, double wild_frac,
                        int is_wild, grng_t *rng, uint64_t *rst_ops) {
    const ec_curve_t *C = &gtbl->C;
    w->is_wild_slot = (uint8_t)is_wild;
    w->len = 0;
    memset(w->ring, 0, sizeof(w->ring));
    int sym_w = gmode_sym_w(mode);

    if (gmode_is_2d(mode)) {
        int64_t R = R_or_halfN;
        int64_t Rw = (int64_t)llround(wild_frac * (double)R);
        int64_t a1, a2;
        if (!is_wild) {
            gsample_glv_ball(rng, R, &a1, &a2);
            w->pt = ec_g_fast_mul_2d(gtbl, a1, a2, rst_ops);
            w->u_code = 0;
        } else {
            gsample_glv_ball(rng, Rw, &a1, &a2);
            ec_gpt_t B0 = ec_g_fast_mul_2d(gtbl, a1, a2, rst_ops);
            w->pt = ec_g_add(C, Q_m, &B0);
            if (rst_ops) (*rst_ops)++;
            w->u_code = 1;
        }
        w->a1 = a1; w->a2 = a2;
    } else if (mode == GMODE_VOW_1D) {
        int64_t M = R_or_halfN;
        int64_t jitter = (int64_t)(grng_next(rng) % (uint64_t)(M / 16 + 1)) - M / 32;
        if (!is_wild) {
            w->pt = ec_g_fast_mul_1d(gtbl, jitter, rst_ops);
            w->u_code = 0; w->a1 = jitter; w->a2 = 0;
        } else {
            ec_gpt_t B0 = ec_g_fast_mul_1d(gtbl, jitter, rst_ops);
            w->pt = ec_g_add(C, Q_m, &B0);
            if (rst_ops) (*rst_ops)++;
            w->u_code = 1; w->a1 = jitter; w->a2 = 0;
        }
        return;
    } else {
        int64_t M = R_or_halfN;
        int64_t WR = (int64_t)llround(wild_frac * 2.0 * (double)M);
        if (!is_wild) {
            int64_t a0 = (int64_t)(grng_next(rng) % (uint64_t)M);
            w->pt = ec_g_fast_mul_1d(gtbl, a0, rst_ops);
            w->u_code = 0; w->a1 = a0; w->a2 = 0;
        } else {
            int64_t b0 = (int64_t)(grng_next(rng) % (uint64_t)(2 * WR + 1)) - WR;
            ec_gpt_t B0 = ec_g_fast_mul_1d(gtbl, b0, rst_ops);
            w->pt = ec_g_add(C, Q_m, &B0);
            if (rst_ops) (*rst_ops)++;
            w->u_code = 1; w->a1 = b0; w->a2 = 0;
        }
    }

    if (!w->pt.inf) {
        if (sym_w == 2) {
            if (ec_g_canon_w2(C, &w->pt)) {
                w->u_code = eis_g_unit_mul(w->u_code, 0, 1);
                w->a1 = -w->a1; w->a2 = -w->a2;
            }
        } else if (sym_w == 6) {
            int neg = 0;
            int j = ec_g_canon_w6(C, &w->pt, &neg);
            w->u_code = eis_g_unit_mul(w->u_code, j, neg);
            eis_g_mul_unit_i64(&w->a1, &w->a2, j, neg);
        }
    }
}
#endif

static void seed_g_walks_batch(gwalk_t *W, const int *w_idx, int cnt,
                               const ec_gtables_t *gtbl, const ec_gpt_t *Q_arr, int q_per_walk,
                               gmode_t mode, int64_t R_or_halfN, double wild_frac,
                               grng_t *rng_arr, int rng_per_walk, uint64_t *rst_ops_arr, int ops_per_walk) {
    if (cnt <= 0) return;
    const ec_curve_t *C = &gtbl->C;
    int sym_w = gmode_sym_w(mode);
    int is_2d = gmode_is_2d(mode);
    int is_vow = (mode == GMODE_VOW_1D);

    int64_t a1_arr[256], a2_arr[256];
    int neg1[256], neg2[256];
    uint64_t u1[256], u2[256];
    ec_gpt_t acc[256], bA[256], bB[256], bO[256];
    u384_t dx_buf[256], pref_buf[256];
    int idx_buf[256], map[256];

    for (int pos = 0; pos < cnt; pos += 256) {
        int n = (cnt - pos > 256) ? 256 : (cnt - pos);
        for (int i = 0; i < n; i++) {
            int wi = w_idx[pos + i];
            grng_t *rng = rng_per_walk ? &rng_arr[wi] : rng_arr;
            int is_wild = W[wi].is_wild_slot;
            W[wi].len = 0;
            memset(W[wi].ring, 0, sizeof(W[wi].ring));
            int64_t a1 = 0, a2 = 0;
            if (is_2d) {
                int64_t R = R_or_halfN;
                int64_t Rw = (int64_t)llround(wild_frac * (double)R);
                if (!is_wild) { gsample_glv_ball(rng, R, &a1, &a2); W[wi].u_code = 0; }
                else          { gsample_glv_ball(rng, Rw, &a1, &a2); W[wi].u_code = 1; }
            } else if (is_vow) {
                int64_t M = R_or_halfN;
                a1 = (int64_t)(grng_next(rng) % (uint64_t)(M / 16 + 1)) - M / 32;
                a2 = 0;
                W[wi].u_code = is_wild ? 1 : 0;
            } else {
                int64_t M = R_or_halfN;
                int64_t WR = (int64_t)llround(wild_frac * 2.0 * (double)M);
                if (!is_wild) { a1 = (int64_t)(grng_next(rng) % (uint64_t)M); W[wi].u_code = 0; }
                else          { a1 = (int64_t)(grng_next(rng) % (uint64_t)(2 * WR + 1)) - WR; W[wi].u_code = 1; }
                a2 = 0;
            }
            a1_arr[i] = a1; a2_arr[i] = a2;
            neg1[i] = (a1 < 0); u1[i] = neg1[i] ? (uint64_t)(-(i128_t)a1) : (uint64_t)a1;
            neg2[i] = (a2 < 0); u2[i] = neg2[i] ? (uint64_t)(-(i128_t)a2) : (uint64_t)a2;
            acc[i] = ec_g_inf();
        }
        for (int r = 0; r < 8; r++) {
            int m = 0;
            for (int i = 0; i < n; i++) {
                uint8_t b = (uint8_t)((u1[i] >> (8 * r)) & 0xFFU);
                if (!b) continue;
                ec_gpt_t term = gtbl->G_rad[r][b];
                if (neg1[i]) term = ec_g_neg(C, term);
                if (acc[i].inf) { acc[i] = term; }
                else {
                    bA[m] = acc[i]; bB[m] = term; map[m++] = i;
                    if (rst_ops_arr) rst_ops_arr[ops_per_walk ? w_idx[pos + i] : 0]++;
                }
            }
            if (m > 0) {
                ec_g_batch_add(C, bO, bA, bB, m, dx_buf, pref_buf, idx_buf);
                for (int k = 0; k < m; k++) acc[map[k]] = bO[k];
            }
        }
        if (is_2d) {
            for (int r = 0; r < 8; r++) {
                int m = 0;
                for (int i = 0; i < n; i++) {
                    uint8_t b = (uint8_t)((u2[i] >> (8 * r)) & 0xFFU);
                    if (!b) continue;
                    ec_gpt_t term = gtbl->PhiG_rad[r][b];
                    if (neg2[i]) term = ec_g_neg(C, term);
                    if (acc[i].inf) { acc[i] = term; }
                    else {
                        bA[m] = acc[i]; bB[m] = term; map[m++] = i;
                        if (rst_ops_arr) rst_ops_arr[ops_per_walk ? w_idx[pos + i] : 0]++;
                    }
                }
                if (m > 0) {
                    ec_g_batch_add(C, bO, bA, bB, m, dx_buf, pref_buf, idx_buf);
                    for (int k = 0; k < m; k++) acc[map[k]] = bO[k];
                }
            }
        }
        {
            int m = 0;
            for (int i = 0; i < n; i++) {
                int wi = w_idx[pos + i];
                if (!W[wi].is_wild_slot) continue;
                const ec_gpt_t *Qp = q_per_walk ? &Q_arr[wi] : Q_arr;
                if (acc[i].inf) { acc[i] = *Qp; }
                else {
                    bA[m] = *Qp; bB[m] = acc[i]; map[m++] = i;
                    if (rst_ops_arr) rst_ops_arr[ops_per_walk ? wi : 0]++;
                }
            }
            if (m > 0) {
                ec_g_batch_add(C, bO, bA, bB, m, dx_buf, pref_buf, idx_buf);
                for (int k = 0; k < m; k++) acc[map[k]] = bO[k];
            }
        }
        for (int i = 0; i < n; i++) {
            int wi = w_idx[pos + i];
            W[wi].pt = acc[i];
            W[wi].a1 = a1_arr[i];
            W[wi].a2 = a2_arr[i];
            if (!is_vow && !W[wi].pt.inf) {
                if (sym_w == 2) {
                    if (ec_g_canon_w2(C, &W[wi].pt)) {
                        W[wi].u_code = eis_g_unit_mul(W[wi].u_code, 0, 1);
                        W[wi].a1 = -W[wi].a1; W[wi].a2 = -W[wi].a2;
                    }
                } else if (sym_w == 6) {
                    int neg = 0;
                    int j = ec_g_canon_w6(C, &W[wi].pt, &neg);
                    W[wi].u_code = eis_g_unit_mul(W[wi].u_code, j, neg);
                    eis_g_mul_unit_i64(&W[wi].a1, &W[wi].a2, j, neg);
                }
            }
        }
    }
}

static int try_resolve_g_collision(const ec_curve_t *C, const gdp_slot_t *A,
                                   uint8_t uB, int64_t a1B, int64_t a2B,
                                   const ec_gpt_t *Q_m, gmode_t mode, u384_t *x_out) {
    if (A->u_code == uB) return 0;
    int64_t u1A, u2A, u1B, u2B;
    eis_g_unit_to_coords(A->u_code, &u1A, &u2A);
    eis_g_unit_to_coords(uB, &u1B, &u2B);
    u384_t cand;
    int ok;
    if (gmode_is_2d(mode)) {
        ok = recover_glv_scalar_g(C, u1B - u1A, u2B - u2A, A->a1 - a1B, A->a2 - a2B, &cand);
    } else {
        ok = recover_1d_scalar_g(C, u1B - u1A, (i128_t)A->a1 - (i128_t)a1B, &cand);
    }
    if (!ok) return 0;
    ec_gpt_t chk = ec_g_mul_u384(C, &C->G_m, &cand);
    if (!chk.inf && u384_eq(&chk.x, &Q_m->x) && u384_eq(&chk.y, &Q_m->y)) {
        *x_out = cand;
        return 1;
    }
    return 0;
}

/* ======================== Multi-Threaded Production Single-Instance Solver ======================== */

typedef struct {
    uint64_t k0, k1;
    int64_t  a1, a2;
    uint8_t  u_code;
} gdp_emit_t;

typedef struct {
    const ec_gtables_t  *gtbl;
    const gstep_table_t *st;
    ec_gpt_t             Q_m;
    gmode_t              mode;
    int64_t              R_or_halfN;
    double               wild_frac;
    uint32_t             dp_bits;
    uint64_t             salt;
    int                  batch_size;
    int                  n_threads;
    int                  dp_flush;
    const char          *ckpt_path;

    pthread_mutex_t      mu;
    gdp_table_t          dpt;
    _Atomic int          found;
    u384_t               x_found;
    _Atomic uint64_t     tot_walk_ops;
    _Atomic uint64_t     tot_la_ops;
    _Atomic uint64_t     tot_rst_ops;
    _Atomic uint64_t     tot_cycles;
    _Atomic uint64_t     tot_cyc_waste;
    _Atomic uint64_t     tot_dps;
    uint64_t             last_ckpt_ns;
} gsolve_ctx_t;

typedef struct {
    gsolve_ctx_t *ctx;
    int tid;
} gworker_arg_t;

static void *gsolver_worker(void *arg) {
    gworker_arg_t *wa = (gworker_arg_t *)arg;
#ifdef __APPLE__
    (void)pthread_set_qos_class_self_np(QOS_CLASS_USER_INITIATED, 0);
#endif
    gsolve_ctx_t *ctx = wa->ctx;
    const ec_curve_t *C = &ctx->gtbl->C;
    const int B = ctx->batch_size;
    const int Lmask = ctx->st->L - 1;
    const int sym_w = gmode_sym_w(ctx->mode);
    const int is_vow = (ctx->mode == GMODE_VOW_1D);
    const int wild_only = (ctx->mode == GMODE_D6_WILD);
    const uint64_t dp_mask = (1ULL << ctx->dp_bits) - 1ULL;
    const uint32_t max_len = (1U << ctx->dp_bits) * 16U;

    grng_t rng;
    grng_init(&rng, ctx->salt ^ ((uint64_t)(wa->tid + 1) * 0x9E3779B97F4A7C15ULL));

    gwalk_t  *W   = (gwalk_t *)calloc((size_t)B, sizeof(gwalk_t));
    ec_gpt_t *bA  = (ec_gpt_t *)malloc((size_t)B * sizeof(ec_gpt_t));
    ec_gpt_t *bB  = (ec_gpt_t *)malloc((size_t)B * sizeof(ec_gpt_t));
    ec_gpt_t *bO  = (ec_gpt_t *)malloc((size_t)B * sizeof(ec_gpt_t));
    ec_gpt_t *laA = (ec_gpt_t *)malloc((size_t)B * sizeof(ec_gpt_t));
    ec_gpt_t *laB = (ec_gpt_t *)malloc((size_t)B * sizeof(ec_gpt_t));
    ec_gpt_t *laO = (ec_gpt_t *)malloc((size_t)B * sizeof(ec_gpt_t));
    u384_t   *dx_buf   = (u384_t *)malloc((size_t)B * sizeof(u384_t));
    u384_t   *pref_buf = (u384_t *)malloc((size_t)B * sizeof(u384_t));
    int      *idx_buf  = (int *)malloc((size_t)B * sizeof(int));
    int      *si_arr   = (int *)malloc((size_t)B * sizeof(int));
    int      *cj_arr   = (int *)malloc((size_t)B * sizeof(int));
    int      *cn_arr   = (int *)malloc((size_t)B * sizeof(int));
    int      *la_idx   = (int *)malloc((size_t)B * sizeof(int));
    int      *rst_idx  = (int *)malloc((size_t)B * sizeof(int));

    const int DP_FLUSH = ctx->dp_flush;
    gdp_emit_t dp_buf[256];
    int dp_n = 0;

    uint64_t loc_walk = 0, loc_la = 0, loc_rst = 0, loc_cyc = 0, loc_cycw = 0;

    for (int i = 0; i < B; i++) {
        W[i].is_wild_slot = (uint8_t)(wild_only ? 1 : (i & 1));
        rst_idx[i] = i;
    }
    seed_g_walks_batch(W, rst_idx, B, ctx->gtbl, &ctx->Q_m, 0, ctx->mode, ctx->R_or_halfN,
                       ctx->wild_frac, &rng, 0, &loc_rst, 0);

    while (!atomic_load_explicit(&ctx->found, memory_order_relaxed)) {
        for (int i = 0; i < B; i++) {
            int si = (int)(gmix64_ptx(&W[i].pt.x, ctx->salt) & (uint64_t)Lmask);
            si_arr[i] = si;
            bA[i] = W[i].pt;
            bB[i] = ctx->st->pts[si];
        }
        ec_g_batch_add(C, bO, bA, bB, B, dx_buf, pref_buf, idx_buf);

        int nla = 0;
        for (int i = 0; i < B; i++) {
            cj_arr[i] = 0;
            cn_arr[i] = 0;
            if (!bO[i].inf) {
                if (sym_w == 2) cn_arr[i] = ec_g_canon_w2(C, &bO[i]);
                else if (sym_w == 6) cj_arr[i] = ec_g_canon_w6(C, &bO[i], &cn_arr[i]);
            }
            if (sym_w > 1 && cj_arr[i] == 0 && cn_arr[i] == 1) {
                int si = si_arr[i];
                if ((int)(gmix64_ptx(&bO[i].x, ctx->salt) & (uint64_t)Lmask) == si) {
                    int s2 = (si + 1) & Lmask;
                    si_arr[i] = s2;
                    laA[nla] = W[i].pt;
                    laB[nla] = ctx->st->pts[s2];
                    la_idx[nla++] = i;
                    loc_la++;
                }
            }
        }
        if (nla > 0) {
            ec_g_batch_add(C, laO, laA, laB, nla, dx_buf, pref_buf, idx_buf);
            for (int r = 0; r < nla; r++) {
                int i = la_idx[r];
                bO[i] = laO[r];
                cj_arr[i] = 0;
                cn_arr[i] = 0;
                if (!bO[i].inf) {
                    if (sym_w == 2) cn_arr[i] = ec_g_canon_w2(C, &bO[i]);
                    else if (sym_w == 6) cj_arr[i] = ec_g_canon_w6(C, &bO[i], &cn_arr[i]);
                }
            }
        }

        int nr_cnt = 0;
        for (int i = 0; i < B; i++) {
            int si = si_arr[i];
            W[i].pt = bO[i];
            W[i].a1 += ctx->st->s1[si];
            W[i].a2 += ctx->st->s2[si];
            if (sym_w == 2 && cn_arr[i]) {
                W[i].u_code = eis_g_unit_mul(W[i].u_code, 0, 1);
                W[i].a1 = -W[i].a1;
                W[i].a2 = -W[i].a2;
            } else if (sym_w == 6) {
                W[i].u_code = eis_g_unit_mul(W[i].u_code, cj_arr[i], cn_arr[i]);
                eis_g_mul_unit_i64(&W[i].a1, &W[i].a2, cj_arr[i], cn_arr[i]);
            }
            loc_walk++;
            W[i].len++;

            int need_restart = 0;
            if (!is_vow) {
                uint64_t xt = (W[i].pt.x.v[0] ^ ((sym_w == 1) ? (W[i].pt.y.v[0] & 1ULL) : 0ULL)) | 1ULL;
                int isc = 0;
                int cn = (W[i].len - 1 < 8) ? (int)(W[i].len - 1) : 8;
                for (int c = 0; c < cn; c++) {
                    if (W[i].ring[c] == xt) { isc = 1; break; }
                }
                W[i].ring[W[i].len & 7U] = xt;
                if (isc || W[i].len > max_len) {
                    loc_cyc++;
                    loc_cycw += W[i].len;
                    need_restart = 1;
                }
            }

            if (!need_restart && (gmix64_ptx(&W[i].pt.x, ctx->salt ^ 0xA5A5A5A5A5A5A5A5ULL) & dp_mask) == 0) {
                uint64_t k0 = W[i].pt.x.v[0];
                uint64_t k1 = W[i].pt.x.v[1];
                if (sym_w == 1) k1 ^= ((W[i].pt.y.v[0] & 1ULL) << 63);
                dp_buf[dp_n++] = (gdp_emit_t){ k0, k1, W[i].a1, W[i].a2, W[i].u_code };
                if (!is_vow) need_restart = 1;
                if (dp_n == DP_FLUSH) {
                    pthread_mutex_lock(&ctx->mu);
                    for (int d = 0; d < dp_n && !atomic_load_explicit(&ctx->found, memory_order_relaxed); d++) {
                        gdp_slot_t ex;
                        int hit = gdp_table_put(&ctx->dpt, dp_buf[d].k0, dp_buf[d].k1,
                                                dp_buf[d].u_code, dp_buf[d].a1, dp_buf[d].a2, &ex);
                        if (hit) {
                            u384_t xrec;
                            if (try_resolve_g_collision(C, &ex, dp_buf[d].u_code, dp_buf[d].a1, dp_buf[d].a2,
                                                        &ctx->Q_m, ctx->mode, &xrec)) {
                                ctx->x_found = xrec;
                                atomic_store_explicit(&ctx->found, 1, memory_order_release);
                            }
                        }
                    }
                    atomic_fetch_add_explicit(&ctx->tot_dps, (uint64_t)dp_n, memory_order_relaxed);
                    if (ctx->ckpt_path && !atomic_load_explicit(&ctx->found, memory_order_relaxed)) {
                        uint64_t now = g_wall_ns();
                        if (now - ctx->last_ckpt_ns > 30000000000ULL) {
                            ctx->last_ckpt_ns = now;
                            uint64_t cur_ops = atomic_load(&ctx->tot_walk_ops) + loc_walk;
                            gdp_save_checkpoint(ctx->ckpt_path, C, ctx->mode, ctx->dp_bits,
                                                ctx->salt, ctx->R_or_halfN, ctx->Q_m, cur_ops, &ctx->dpt);
                        }
                    }
                    pthread_mutex_unlock(&ctx->mu);
                    dp_n = 0;
                }
            }

            if (need_restart) {
                rst_idx[nr_cnt++] = i;
            }
        }
        if (nr_cnt > 0 && !atomic_load_explicit(&ctx->found, memory_order_relaxed)) {
            seed_g_walks_batch(W, rst_idx, nr_cnt, ctx->gtbl, &ctx->Q_m, 0, ctx->mode, ctx->R_or_halfN,
                               ctx->wild_frac, &rng, 0, &loc_rst, 0);
        }
    }

    if (dp_n > 0) {
        pthread_mutex_lock(&ctx->mu);
        for (int d = 0; d < dp_n && !atomic_load_explicit(&ctx->found, memory_order_relaxed); d++) {
            gdp_slot_t ex;
            if (gdp_table_put(&ctx->dpt, dp_buf[d].k0, dp_buf[d].k1,
                              dp_buf[d].u_code, dp_buf[d].a1, dp_buf[d].a2, &ex)) {
                u384_t xrec;
                if (try_resolve_g_collision(C, &ex, dp_buf[d].u_code, dp_buf[d].a1, dp_buf[d].a2,
                                            &ctx->Q_m, ctx->mode, &xrec)) {
                    ctx->x_found = xrec;
                    atomic_store_explicit(&ctx->found, 1, memory_order_release);
                }
            }
        }
        atomic_fetch_add_explicit(&ctx->tot_dps, (uint64_t)dp_n, memory_order_relaxed);
        pthread_mutex_unlock(&ctx->mu);
    }

    atomic_fetch_add_explicit(&ctx->tot_walk_ops, loc_walk, memory_order_relaxed);
    atomic_fetch_add_explicit(&ctx->tot_la_ops, loc_la, memory_order_relaxed);
    atomic_fetch_add_explicit(&ctx->tot_rst_ops, loc_rst, memory_order_relaxed);
    atomic_fetch_add_explicit(&ctx->tot_cycles, loc_cyc, memory_order_relaxed);
    atomic_fetch_add_explicit(&ctx->tot_cyc_waste, loc_cycw, memory_order_relaxed);

    free(W); free(bA); free(bB); free(bO); free(laA); free(laB); free(laO);
    free(dx_buf); free(pref_buf); free(idx_buf); free(si_arr); free(cj_arr); free(cn_arr); free(la_idx); free(rst_idx);
    return NULL;
}

typedef struct {
    u384_t   x_found;
    uint64_t total_ops;
    uint64_t walk_ops;
    uint64_t la_ops;
    uint64_t rst_ops;
    uint64_t dps;
    double   wall_secs;
} gsolve_stats_t;

static int run_g_single_solve(const ec_gtables_t *gtbl, gmode_t mode, int bits, int64_t radius_opt,
                              ec_gpt_t Q_m, int n_threads, int batch_size, int dp_bits_opt,
                              int L_opt, double wild_frac_opt, uint64_t salt, const char *ckpt_path,
                              int quiet, gsolve_stats_t *stats_out) {
    const ec_curve_t *C = &gtbl->C;
    assert(!gmode_is_2d(mode) || C->has_glv);
    assert(!Q_m.inf && ec_g_on_curve(C, &Q_m));

    int64_t R_or_halfN;
    double N_est;
    if (gmode_is_2d(mode)) {
        R_or_halfN = (radius_opt > 0) ? radius_opt : gglv_radius_for_bits(bits);
        N_est = gglv_ball_size_est(R_or_halfN);
    } else {
        R_or_halfN = 1LL << (bits - 1);
        N_est = ldexp(1.0, bits);
    }
    double sqrtN = sqrt(N_est);

    int L = L_opt;
    if (L <= 0) {
        L = (mode == GMODE_GR_1D || mode == GMODE_GS2D_W1 || mode == GMODE_GS2D_W2 || mode == GMODE_D6_WILD) ? 256 : 64;
    }
    double wild_frac = wild_frac_opt;
    if (wild_frac <= 0.0) {
        if (mode == GMODE_D6_2D) wild_frac = (L == 256) ? 0.10 : 0.25;
        else if (mode == GMODE_D6_WILD) wild_frac = 0.80;
        else if (mode == GMODE_GR_1D) wild_frac = 0.08;
        else if (mode == GMODE_GR_1D_CLASSIC) wild_frac = 0.25;
        else if (mode == GMODE_GS2D_W1 || mode == GMODE_GS2D_W2) wild_frac = 0.10;
        else wild_frac = 0.0;
    }

    uint32_t dp_bits;
    if (dp_bits_opt > 0) {
        dp_bits = (uint32_t)dp_bits_opt;
    } else {
        double W_tot = (double)(n_threads * batch_size);
        double c_algo = gmode_is_2d(mode) ? 0.75 : 1.25;
        double c_rst = (mode == GMODE_VOW_1D) ? 0.5 : 5.0;
        double t_opt = sqrt((c_rst * c_algo * sqrtN) / fmax(1.0, W_tot));
        double t_cap = (0.08 * c_algo * sqrtN) / fmax(1.0, W_tot);
        if (t_opt > t_cap && t_cap >= 16.0) t_opt = t_cap;
        int db = (t_opt > 1.0) ? (int)llround(log2(t_opt)) : 4;
        if (db < 4) db = 4;
        if (db > 24) db = 24;
        dp_bits = (uint32_t)db;
    }

    gstep_table_t st;
    build_g_step_table(&st, gtbl, mode, L, R_or_halfN, dp_bits, n_threads * batch_size, salt);

    gsolve_ctx_t ctx;
    memset(&ctx, 0, sizeof(ctx));
    ctx.gtbl = gtbl;
    ctx.st = &st;
    ctx.Q_m = Q_m;
    ctx.mode = mode;
    ctx.R_or_halfN = R_or_halfN;
    ctx.wild_frac = wild_frac;
    ctx.dp_bits = dp_bits;
    ctx.salt = salt;
    ctx.batch_size = batch_size;
    ctx.n_threads = n_threads;
    {
        double exp_dps = (0.75 * sqrtN) / ldexp(1.0, (int)dp_bits);
        int fl = (int)(exp_dps / (double)(n_threads * 16));
        if (fl < 1) fl = 1;
        if (fl > 128) fl = 128;
        ctx.dp_flush = fl;
    }
    ctx.ckpt_path = ckpt_path;
    pthread_mutex_init(&ctx.mu, NULL);
    gdp_table_init(&ctx.dpt, 16384);
    ctx.last_ckpt_ns = g_wall_ns();

    uint64_t prev_ops = 0;
    if (ckpt_path) {
        size_t ld = gdp_load_checkpoint(ckpt_path, C, mode, dp_bits, salt, R_or_halfN, Q_m, &prev_ops, &ctx.dpt);
        if (ld > 0 && !quiet) {
            printf("[ckpt] Resumed %zu DPs (prev_ops=%llu) from %s\n",
                   ld, (unsigned long long)prev_ops, ckpt_path);
        }
    }

    uint64_t t0 = g_wall_ns();
    pthread_t *ths = (pthread_t *)malloc((size_t)n_threads * sizeof(pthread_t));
    gworker_arg_t *wargs = (gworker_arg_t *)malloc((size_t)n_threads * sizeof(gworker_arg_t));
    for (int i = 0; i < n_threads; i++) {
        wargs[i].ctx = &ctx;
        wargs[i].tid = i;
        pthread_create(&ths[i], NULL, gsolver_worker, &wargs[i]);
    }
    for (int i = 0; i < n_threads; i++) pthread_join(ths[i], NULL);
    double sec = (double)(g_wall_ns() - t0) * 1e-9;

    uint64_t wops = atomic_load(&ctx.tot_walk_ops);
    uint64_t laops = atomic_load(&ctx.tot_la_ops);
    uint64_t rstops = atomic_load(&ctx.tot_rst_ops);
    uint64_t tot = prev_ops + wops + laops + rstops;
    uint64_t cyc = atomic_load(&ctx.tot_cycles);
    uint64_t cycw = atomic_load(&ctx.tot_cyc_waste);
    uint64_t dps = atomic_load(&ctx.tot_dps);

    assert(atomic_load(&ctx.found) == 1);
    ec_gpt_t verify = ec_g_mul_u384(C, &C->G_m, &ctx.x_found);
    assert(!verify.inf && u384_eq(&verify.x, &Q_m.x) && u384_eq(&verify.y, &Q_m.y));

    if (stats_out) {
        stats_out->x_found = ctx.x_found;
        stats_out->total_ops = tot;
        stats_out->walk_ops = wops;
        stats_out->la_ops = laops;
        stats_out->rst_ops = rstops;
        stats_out->dps = dps;
        stats_out->wall_secs = sec;
    }

    if (!quiet) {
        char hex[97];
        u384_to_hex_bytes(&ctx.x_found, C->scalar_bytes, hex);
        printf("[SOLVED %s:%s (%dx64)] bits=%d (sqrtN=%.1f) W=%d dp=%u L=%d wf=%.2f | ops=%llu (%.4f*sqrtN) | "
               "walk=%.4f LA=+%.2f%% rst=+%.2f%% cyc=%llu(%.2f%%) DPs=%llu | %.3fs (%.3f Mops/s)\n"
               "  verified x = 0x%s\n",
               C->name, gmode_name(mode), C->fp.nlimbs, bits, sqrtN, n_threads * batch_size, dp_bits, L, wild_frac,
               (unsigned long long)tot, (double)tot / sqrtN,
               (double)wops / sqrtN,
               100.0 * (double)laops / fmax(1.0, (double)wops),
               100.0 * (double)rstops / fmax(1.0, (double)wops),
               (unsigned long long)cyc, 100.0 * (double)cycw / fmax(1.0, (double)wops),
               (unsigned long long)dps, sec, (double)tot / (fmax(sec, 1e-9) * 1e6), hex);
    }

    if (ckpt_path) {
        gdp_save_checkpoint(ckpt_path, C, mode, dp_bits, salt, R_or_halfN, Q_m, tot, &ctx.dpt);
    }

    free(ths); free(wargs);
    gdp_table_free(&ctx.dpt);
    pthread_mutex_destroy(&ctx.mu);
    return 1;
}

/* ======================== Multi-Trial Statistical Benchmark ======================== */

#ifndef D6_KANGAROO_NO_MAIN

typedef struct {
    const ec_gtables_t  *gtbl;
    const gstep_table_t *st;
    gmode_t              mode;
    int                  bits;
    int64_t              R_or_halfN;
    double               sqrtN;
    double               wild_frac;
    uint32_t             dp_bits;
    int                  ntrials;
    int                  n_threads;
    _Atomic int          next_trial;
    double              *ratios;
    uint64_t            *w_ops;
    uint64_t            *la_ops;
    uint64_t            *rst_ops;
    uint64_t            *cyc_cnt;
    uint64_t            *cyc_w;
    uint64_t            *dp_cnt;
    _Atomic uint64_t     tot_cpu_ns;
    uint64_t             base_seed;
} gbench_ctx_t;

static int g_cmp_dbl(const void *a, const void *b) {
    double x = *(const double *)a, y = *(const double *)b;
    return (x > y) - (x < y);
}

static void gbench_init_slot(gbench_ctx_t *bc, int c, int t,
                             int *tidx, int *active_slot,
                             uint64_t *ow, uint64_t *ola, uint64_t *orst,
                             uint64_t *ocyc, uint64_t *ocycw, uint64_t *odp,
                             grng_t *trng, uint64_t *salt, gdp_table_t *tabs,
                             ec_gpt_t *Qs, u384_t *sec_x, gwalk_t *W, int wild_only) {
    const ec_curve_t *C = &bc->gtbl->C;
    tidx[c] = t;
    active_slot[c] = 1;
    ow[c] = ola[c] = orst[c] = ocyc[c] = ocycw[c] = odp[c] = 0;
    grng_init(&trng[c], bc->base_seed ^ ((uint64_t)(t + 1) * 0xD1B54A32D192ED03ULL));
    salt[c] = grng_next(&trng[c]);
    gdp_table_init(&tabs[c], 1024);

    if (gmode_is_2d(bc->mode)) {
        int64_t sk1 = 0, sk2 = 0;
        do {
            gsample_glv_ball(&trng[c], bc->R_or_halfN, &sk1, &sk2);
        } while (sk1 == 0 && sk2 == 0);
        Qs[c] = ec_g_fast_mul_2d(bc->gtbl, sk1, sk2, NULL);
        sec_x[c] = sc_g_from_glv(C, sk1, sk2);
    } else {
        int64_t M = bc->R_or_halfN;
        int64_t sy = 0;
        do {
            sy = (int64_t)(grng_next(&trng[c]) % (uint64_t)(2 * M)) - M;
        } while (sy == 0);
        Qs[c] = ec_g_fast_mul_1d(bc->gtbl, sy, NULL);
        sec_x[c] = sc_g_from_i64(C, sy);
    }
    assert(!Qs[c].inf && ec_g_on_curve(C, &Qs[c]));
    for (int w = 0; w < 2; w++) {
        int k = c * 2 + w;
        int is_wild = wild_only ? 1 : (w == 1);
        seed_g_walk(&W[k], bc->gtbl, &Qs[c], bc->mode, bc->R_or_halfN,
                    bc->wild_frac, is_wild, &trng[c], &orst[c]);
    }
}

static void *gbench_worker(void *arg) {
    gbench_ctx_t *bc = (gbench_ctx_t *)arg;
#ifdef __APPLE__
    (void)pthread_set_qos_class_self_np(QOS_CLASS_USER_INITIATED, 0);
#endif
    uint64_t cpu_t0 = g_thread_cpu_ns();
    const ec_curve_t *C = &bc->gtbl->C;
    const int SLOTS = 32; /* Up to 32 concurrent trials x 2 walks = 64 batched walks/thread */
    const int Lmask = bc->st->L - 1;
    const int sym_w = gmode_sym_w(bc->mode);
    const int is_vow = (bc->mode == GMODE_VOW_1D);
    const int wild_only = (bc->mode == GMODE_D6_WILD);
    const uint64_t dp_mask = (1ULL << bc->dp_bits) - 1ULL;
    const uint32_t max_len = (1U << bc->dp_bits) * 32U;

    gwalk_t W[64];
    ec_gpt_t Qs[32], bA[64], bB[64], bO[64], laA[64], laB[64], laO[64];
    u384_t sec_x[32], dx_buf[64], pref_buf[64];
    uint64_t salt[32], ow[32], ola[32], orst[32], ocyc[32], ocycw[32], odp[32];
    int tidx[32], active_slot[32], mt[64], mw[64], si_arr[64], cj_arr[64], cn_arr[64], la_idx[64];
    gdp_table_t tabs[32];
    grng_t trng[32];
    int idx_buf[64], rst_list[64];
    ec_gpt_t Q_walk[64];
    grng_t rng_walk[64];
    uint64_t rst_walk[64];

    memset(active_slot, 0, sizeof(active_slot));
    int live = 0;
    int max_slots = (bc->ntrials + bc->n_threads - 1) / bc->n_threads;
    if (max_slots > SLOTS) max_slots = SLOTS;
    if (max_slots < 1) max_slots = 1;

    for (int c = 0; c < max_slots; c++) {
        int t = atomic_fetch_add(&bc->next_trial, 1);
        if (t >= bc->ntrials) break;
        gbench_init_slot(bc, c, t, tidx, active_slot, ow, ola, orst, ocyc, ocycw, odp,
                         trng, salt, tabs, Qs, sec_x, W, wild_only);
        live++;
    }

    while (live > 0) {
        int m = 0;
        for (int c = 0; c < max_slots; c++) {
            if (!active_slot[c]) continue;
            for (int w = 0; w < 2; w++) {
                int k = c * 2 + w;
                int si = (int)(gmix64_ptx(&W[k].pt.x, salt[c]) & (uint64_t)Lmask);
                si_arr[m] = si;
                bA[m] = W[k].pt;
                bB[m] = bc->st->pts[si];
                mt[m] = c;
                mw[m] = w;
                m++;
            }
        }
        ec_g_batch_add(C, bO, bA, bB, m, dx_buf, pref_buf, idx_buf);

        int nla = 0;
        for (int i = 0; i < m; i++) {
            int c = mt[i], k = c * 2 + mw[i];
            cj_arr[i] = 0; cn_arr[i] = 0;
            if (!bO[i].inf) {
                if (sym_w == 2) cn_arr[i] = ec_g_canon_w2(C, &bO[i]);
                else if (sym_w == 6) cj_arr[i] = ec_g_canon_w6(C, &bO[i], &cn_arr[i]);
            }
            if (sym_w > 1 && cj_arr[i] == 0 && cn_arr[i] == 1) {
                int si = si_arr[i];
                if ((int)(gmix64_ptx(&bO[i].x, salt[c]) & (uint64_t)Lmask) == si) {
                    int s2 = (si + 1) & Lmask;
                    si_arr[i] = s2;
                    laA[nla] = W[k].pt;
                    laB[nla] = bc->st->pts[s2];
                    la_idx[nla++] = i;
                    ola[c]++;
                }
            }
        }
        if (nla > 0) {
            ec_g_batch_add(C, laO, laA, laB, nla, dx_buf, pref_buf, idx_buf);
            for (int r = 0; r < nla; r++) {
                int i = la_idx[r];
                bO[i] = laO[r];
                cj_arr[i] = 0; cn_arr[i] = 0;
                if (!bO[i].inf) {
                    if (sym_w == 2) cn_arr[i] = ec_g_canon_w2(C, &bO[i]);
                    else if (sym_w == 6) cj_arr[i] = ec_g_canon_w6(C, &bO[i], &cn_arr[i]);
                }
            }
        }

        int nr_cnt = 0;
        for (int i = 0; i < m; i++) {
            int c = mt[i], w = mw[i];
            if (!active_slot[c]) continue;
            int k = c * 2 + w;
            int si = si_arr[i];
            W[k].pt = bO[i];
            W[k].a1 += bc->st->s1[si];
            W[k].a2 += bc->st->s2[si];
            if (sym_w == 2 && cn_arr[i]) {
                W[k].u_code = eis_g_unit_mul(W[k].u_code, 0, 1);
                W[k].a1 = -W[k].a1; W[k].a2 = -W[k].a2;
            } else if (sym_w == 6) {
                W[k].u_code = eis_g_unit_mul(W[k].u_code, cj_arr[i], cn_arr[i]);
                eis_g_mul_unit_i64(&W[k].a1, &W[k].a2, cj_arr[i], cn_arr[i]);
            }
            ow[c]++;
            W[k].len++;

            int nr = 0;
            if (!is_vow) {
                uint64_t xt = (W[k].pt.x.v[0] ^ ((sym_w == 1) ? (W[k].pt.y.v[0] & 1ULL) : 0ULL)) | 1ULL;
                int isc = 0;
                int cn = (W[k].len - 1 < 8) ? (int)(W[k].len - 1) : 8;
                for (int j = 0; j < cn; j++) if (W[k].ring[j] == xt) { isc = 1; break; }
                W[k].ring[W[k].len & 7U] = xt;
                if (isc || W[k].len > max_len) {
                    ocyc[c]++;
                    ocycw[c] += W[k].len;
                    nr = 1;
                }
            }

            int solved_now = 0;
            if (!nr && (gmix64_ptx(&W[k].pt.x, salt[c] ^ 0xA5A5A5A5A5A5A5A5ULL) & dp_mask) == 0) {
                odp[c]++;
                uint64_t k0 = W[k].pt.x.v[0];
                uint64_t k1 = W[k].pt.x.v[1];
                if (sym_w == 1) k1 ^= ((W[k].pt.y.v[0] & 1ULL) << 63);
                gdp_slot_t ex;
                if (gdp_table_put(&tabs[c], k0, k1, W[k].u_code, W[k].a1, W[k].a2, &ex)) {
                    u384_t xrec;
                    if (try_resolve_g_collision(C, &ex, W[k].u_code, W[k].a1, W[k].a2,
                                                &Qs[c], bc->mode, &xrec)) {
                        assert(u384_eq(&xrec, &sec_x[c]));
                        solved_now = 1;
                    }
                }
                if (!is_vow && !solved_now) nr = 1;
            }

            if (solved_now) {
                int t = tidx[c];
                uint64_t tot = ow[c] + ola[c] + orst[c];
                bc->ratios[t] = (double)tot / bc->sqrtN;
                bc->w_ops[t] = ow[c];
                bc->la_ops[t] = ola[c];
                bc->rst_ops[t] = orst[c];
                bc->cyc_cnt[t] = ocyc[c];
                bc->cyc_w[t] = ocycw[c];
                bc->dp_cnt[t] = odp[c];
                gdp_table_free(&tabs[c]);
                active_slot[c] = 0;
                live--;
            } else if (nr) {
                Q_walk[k] = Qs[c];
                grng_init(&rng_walk[k], grng_next(&trng[c]));
                rst_walk[k] = 0;
                rst_list[nr_cnt++] = k;
            }
        }
        if (nr_cnt > 0) {
            /* Filter out any walk whose peer solved its trial earlier in this iteration */
            int keep = 0;
            for (int r = 0; r < nr_cnt; r++) {
                int k = rst_list[r], c = k / 2;
                if (active_slot[c]) rst_list[keep++] = k;
            }
            if (keep > 0) {
                seed_g_walks_batch(W, rst_list, keep, bc->gtbl, Q_walk, 1, bc->mode, bc->R_or_halfN,
                                   bc->wild_frac, rng_walk, 1, rst_walk, 1);
                for (int r = 0; r < keep; r++) {
                    int k = rst_list[r], c = k / 2;
                    orst[c] += rst_walk[k];
                }
            }
        }
        /* Replenish any solved trial slots immediately to maintain full Montgomery batch width */
        for (int c = 0; c < max_slots; c++) {
            if (!active_slot[c]) {
                int next_t = atomic_fetch_add(&bc->next_trial, 1);
                if (next_t < bc->ntrials) {
                    gbench_init_slot(bc, c, next_t, tidx, active_slot, ow, ola, orst, ocyc, ocycw, odp,
                                     trng, salt, tabs, Qs, sec_x, W, wild_only);
                    live++;
                }
            }
        }
    }

    uint64_t cpu_dt = g_thread_cpu_ns() - cpu_t0;
    atomic_fetch_add_explicit(&bc->tot_cpu_ns, cpu_dt, memory_order_relaxed);
    return NULL;
}

static void run_g_bench_trials(const ec_gtables_t *gtbl, gmode_t mode, int bits,
                               int ntrials, int n_threads, int L_opt, double wf_opt, int dp_bits_opt,
                               uint64_t seed) {
    const ec_curve_t *C = &gtbl->C;
    assert(!gmode_is_2d(mode) || C->has_glv);

    int64_t R_or_halfN = gmode_is_2d(mode) ? gglv_radius_for_bits(bits) : (1LL << (bits - 1));
    double N_est = gmode_is_2d(mode) ? gglv_ball_size_est(R_or_halfN) : ldexp(1.0, bits);
    double sqrtN = sqrt(N_est);

    int L = (L_opt > 0) ? L_opt
          : ((mode == GMODE_GR_1D || mode == GMODE_GS2D_W1 || mode == GMODE_GS2D_W2 || mode == GMODE_D6_WILD) ? 256 : 64);
    double wf = wf_opt;
    if (wf <= 0.0) {
        if (mode == GMODE_D6_2D) wf = (L == 256) ? 0.10 : 0.25;
        else if (mode == GMODE_D6_WILD) wf = 0.80;
        else if (mode == GMODE_GR_1D) wf = 0.08;
        else if (mode == GMODE_GR_1D_CLASSIC) wf = 0.25;
        else wf = 0.10;
    }
    uint32_t dp_bits = (dp_bits_opt > 0) ? (uint32_t)dp_bits_opt
                     : (uint32_t)((bits / 2 >= 9) ? (bits / 2 - 9) : 5);
    if (mode == GMODE_VOW_1D && dp_bits_opt <= 0) dp_bits = (uint32_t)((bits / 2 >= 8) ? (bits / 2 - 8) : 5);

    gstep_table_t st;
    build_g_step_table(&st, gtbl, mode, L, R_or_halfN, dp_bits, 2, seed);

    gbench_ctx_t bc;
    memset(&bc, 0, sizeof(bc));
    bc.gtbl = gtbl; bc.st = &st; bc.mode = mode; bc.bits = bits;
    bc.R_or_halfN = R_or_halfN; bc.sqrtN = sqrtN; bc.wild_frac = wf;
    bc.dp_bits = dp_bits; bc.ntrials = ntrials; bc.n_threads = n_threads;
    bc.base_seed = seed;
    bc.ratios  = (double *)calloc((size_t)ntrials, sizeof(double));
    bc.w_ops   = (uint64_t *)calloc((size_t)ntrials, sizeof(uint64_t));
    bc.la_ops  = (uint64_t *)calloc((size_t)ntrials, sizeof(uint64_t));
    bc.rst_ops = (uint64_t *)calloc((size_t)ntrials, sizeof(uint64_t));
    bc.cyc_cnt = (uint64_t *)calloc((size_t)ntrials, sizeof(uint64_t));
    bc.cyc_w   = (uint64_t *)calloc((size_t)ntrials, sizeof(uint64_t));
    bc.dp_cnt  = (uint64_t *)calloc((size_t)ntrials, sizeof(uint64_t));

    uint64_t t0 = g_wall_ns();
    pthread_t *ths = (pthread_t *)malloc((size_t)n_threads * sizeof(pthread_t));
    for (int i = 0; i < n_threads; i++) pthread_create(&ths[i], NULL, gbench_worker, &bc);
    for (int i = 0; i < n_threads; i++) pthread_join(ths[i], NULL);
    double sec = (double)(g_wall_ns() - t0) * 1e-9;

    double s = 0, s2 = 0;
    uint64_t tw = 0, tla = 0, tr = 0, tc = 0, tcw = 0, tdp = 0;
    for (int i = 0; i < ntrials; i++) {
        s += bc.ratios[i]; s2 += bc.ratios[i] * bc.ratios[i];
        tw += bc.w_ops[i]; tla += bc.la_ops[i]; tr += bc.rst_ops[i];
        tc += bc.cyc_cnt[i]; tcw += bc.cyc_w[i]; tdp += bc.dp_cnt[i];
    }
    double mean = s / ntrials;
    double sd = sqrt(fmax(0.0, s2 / ntrials - mean * mean));
    double ci = 1.96 * sd / sqrt((double)ntrials);
    qsort(bc.ratios, (size_t)ntrials, sizeof(double), g_cmp_dbl);
    double med = bc.ratios[ntrials / 2];
    double tot_ops = (double)(tw + tla + tr);
    double cpu_s = (double)atomic_load(&bc.tot_cpu_ns) * 1e-9;

    printf("  %-10s (%3db %dx64) %-13s (b=%2d L=%3d wf=%.2f dp=%2u n=%3d T=%d) | "
           "tot=%.4f±%.4f (med %.4f) | walk=%.4f | LA=+%.2f%% rst=+%.2f%% cyc=%llu(%.2f%%) DP=%.0f | "
           "wall=%.3fs (%.2f Mops/s) cpu=%.3fs (%.2f Mops/s/core)\n",
           C->name, C->fp.bits, C->fp.nlimbs, gmode_name(mode), bits, L, wf, dp_bits, ntrials, n_threads,
           mean, ci, med,
           (double)tw / (ntrials * sqrtN),
           100.0 * (double)tla / fmax(1.0, (double)tw),
           100.0 * (double)tr / fmax(1.0, (double)tw),
           (unsigned long long)tc, 100.0 * (double)tcw / fmax(1.0, (double)tw),
           (double)tdp / ntrials,
           sec, tot_ops / (fmax(sec, 1e-9) * 1e6),
           cpu_s, tot_ops / (fmax(cpu_s, 1e-9) * 1e6));

    free(ths); free(bc.ratios); free(bc.w_ops); free(bc.la_ops);
    free(bc.rst_ops); free(bc.cyc_cnt); free(bc.cyc_w); free(bc.dp_cnt);
}

/* ======================== Single-Thread Step Latency Microbenchmark ======================== */

static void run_g_microbench_curve(const ec_curve_t *C) {
    ec_gtables_t *gtbl = (ec_gtables_t *)malloc(sizeof(ec_gtables_t));
    assert(gtbl != NULL);
    ec_gtables_init(gtbl, C);

    const int B = 256;
    const int ITERS = 800; /* 204,800 steps per mode */
    ec_gpt_t A[256], S[64], O[256], Bstep[256];
    u384_t dx_buf[256], pref_buf[256];
    int idx_buf[256];

    for (int i = 0; i < 64; i++) S[i] = ec_g_fast_mul_1d(gtbl, 1000 + i * 7919, NULL);
    for (int i = 0; i < B; i++) A[i] = ec_g_fast_mul_1d(gtbl, 500000 + i * 104729, NULL);

    printf("\n=== Generic CIOS Montgomery Step Microbenchmark: %s (%d-bit p, %dx64 limbs, %s, B=%d, %d ops) ===\n",
           C->name, C->fp.bits, C->fp.nlimbs, C->has_glv ? "j=0 GLV" : "non-j=0", B, B * ITERS);

    const int n_modes = C->has_glv ? 4 : 2;
    const char *names[4] = {
        "w=1 (raw batch add)",
        "w=2 (y-parity canon)",
        "w_K=6 (1-M_p -(x+bx) opt)",
        "w_K=6 (naive 2-M_p)"
    };
    double ns_base = 0.0;
    volatile uint64_t sink = 0;

    for (int m = 0; m < n_modes; m++) {
        ec_gpt_t P[256];
        memcpy(P, A, sizeof(P));
        for (int it = 0; it < 20; it++) {
            for (int i = 0; i < B; i++) Bstep[i] = S[P[i].x.v[0] & 63];
            ec_g_batch_add(C, O, P, Bstep, B, dx_buf, pref_buf, idx_buf);
            memcpy(P, O, sizeof(P));
        }
        uint64_t t0 = g_thread_cpu_ns();
        for (int it = 0; it < ITERS; it++) {
            for (int i = 0; i < B; i++) Bstep[i] = S[P[i].x.v[0] & 63];
            ec_g_batch_add(C, O, P, Bstep, B, dx_buf, pref_buf, idx_buf);
            if (m == 1) {
                for (int i = 0; i < B; i++) (void)ec_g_canon_w2(C, &O[i]);
            } else if (m == 2) {
                for (int i = 0; i < B; i++) { int neg; (void)ec_g_canon_w6(C, &O[i], &neg); }
            } else if (m == 3) {
                for (int i = 0; i < B; i++) { int neg; (void)ec_g_canon_w6_naive2m(C, &O[i], &neg); }
            }
            memcpy(P, O, sizeof(P));
        }
        uint64_t dt = g_thread_cpu_ns() - t0;
        sink ^= P[0].x.v[0];
        double ns_per = (double)dt / (double)(B * ITERS);
        if (m == 0) ns_base = ns_per;
        printf("  %-10s %-28s | %7.2f ns/step (%6.3f Mops/s/core) | %.4fx\n",
               C->name, names[m], ns_per, 1000.0 / ns_per, ns_per / ns_base);
    }
    (void)sink;
    free(gtbl);
}

/* ======================== Self-Test Suite (All 10 Named Curves + Custom + 24-bit Solves) ======================== */

static void verify_curve_solve_24b(const ec_curve_t *C, gmode_t mode, int n_threads, uint64_t seed) {
    ec_gtables_t *gtbl = (ec_gtables_t *)malloc(sizeof(ec_gtables_t));
    assert(gtbl != NULL);
    ec_gtables_init(gtbl, C);

    const int bits = 24;
    grng_t rng;
    grng_init(&rng, seed);
    ec_gpt_t Q_m;
    u384_t x_true;
    if (gmode_is_2d(mode)) {
        int64_t R = gglv_radius_for_bits(bits);
        int64_t sk1 = 0, sk2 = 0;
        do { gsample_glv_ball(&rng, R, &sk1, &sk2); } while (sk1 == 0 && sk2 == 0);
        Q_m = ec_g_fast_mul_2d(gtbl, sk1, sk2, NULL);
        x_true = sc_g_from_glv(C, sk1, sk2);
    } else {
        int64_t M = 1LL << (bits - 1);
        int64_t sy = 0;
        do { sy = (int64_t)(grng_next(&rng) % (uint64_t)(2 * M)) - M; } while (sy == 0);
        Q_m = ec_g_fast_mul_1d(gtbl, sy, NULL);
        x_true = sc_g_from_i64(C, sy);
    }
    assert(!Q_m.inf && ec_g_on_curve(C, &Q_m));

    gsolve_stats_t st;
    run_g_single_solve(gtbl, mode, bits, 0, Q_m, n_threads, 32, 4, 0, 0.0, seed ^ 0x5A17ULL, NULL, 0, &st);
    assert(u384_eq(&st.x_found, &x_true));
    free(gtbl);
}

static void run_g_self_test(int n_threads) {
    printf("=== Running Generalized Multi-Curve Algebraic Invariant & Solver Self-Test ===\n");
    for (int i = 0; i < EC_NUM_NAMED_CURVES; i++) {
        ec_curve_t C;
        int ok = ec_curve_by_name(EC_NAMED_CURVES[i].name, &C);
        assert(ok == 1);
        ec_curve_assert_invariants(&C);

        /* For j = 0 curves, also verify 1-M_p vs naive 2-M_p canonicalization parity */
        if (C.has_glv) {
            ec_gpt_t P = C.G_m;
            for (int step = 0; step < 8; step++) {
                ec_gpt_t p1 = P, p2 = P;
                int n1 = 0, n2 = 0;
                int j1 = ec_g_canon_w6(&C, &p1, &n1);
                int j2 = ec_g_canon_w6_naive2m(&C, &p2, &n2);
                assert(j1 == j2 && n1 == n2);
                assert(u384_eq(&p1.x, &p2.x) && u384_eq(&p1.y, &p2.y));
                P = ec_g_add(&C, &P, &C.G_m);
            }
        }
        printf("  [PASS] %-10s | p=%3db (%dx64) | r=%3db | %s | [r]G=O%s\n",
               C.name, C.fp.bits, C.fp.nlimbs, C.fr.bits,
               C.has_glv ? "j=0 GLV (w_K=6)" : "non-j=0 (w=2)  ",
               C.has_glv ? ", phi(G)=[lambda]G, 1-M_p==2-M_p" : "");
    }
    printf("  [PASS] All %d built-in named curves passed hard mathematical invariants!\n\n", EC_NUM_NAMED_CURVES);

    printf("=== Running Verified 24-Bit Solves Across Limb Tiers & Curve Families ===\n");
    struct { const char *curve; gmode_t mode; uint64_t seed; } cases[] = {
        { "secp112r1", GMODE_GR_1D,   0x20260101ULL },
        { "secp112r1", GMODE_VOW_1D,  0x20260102ULL },
        { "secp160r1", GMODE_GR_1D,   0x20260103ULL },
        { "p256",      GMODE_GR_1D,   0x20260104ULL },
        { "bn254",     GMODE_D6_2D,   0x20260105ULL },
        { "bn254",     GMODE_D6_WILD, 0x20260106ULL },
        { "bn254",     GMODE_GR_1D,   0x20260107ULL },
        { "pallas",    GMODE_D6_2D,   0x20260108ULL },
        { "bls12-381", GMODE_D6_2D,   0x20260109ULL },
        { "bls12-381", GMODE_GR_1D,   0x2026010AULL }
    };
    int n_cases = (int)(sizeof(cases) / sizeof(cases[0]));
    for (int i = 0; i < n_cases; i++) {
        ec_curve_t C;
        assert(ec_curve_by_name(cases[i].curve, &C));
        verify_curve_solve_24b(&C, cases[i].mode, n_threads, cases[i].seed);
    }

    /* Also exercise custom-curve hex loading path (using Vesta parameters explicitly) */
    {
        const ec_named_spec_t *vs = &EC_NAMED_CURVES[3]; /* vesta */
        ec_curve_t C_custom;
        assert(ec_curve_init_hex(&C_custom, "custom-vesta",
                                 vs->p_hex, vs->a_hex, vs->b_hex, vs->r_hex,
                                 vs->gx_hex, vs->gy_hex, vs->beta_hex, vs->lambda_hex));
        ec_curve_assert_invariants(&C_custom);
        verify_curve_solve_24b(&C_custom, GMODE_D6_2D, n_threads, 0x2026010BULL);
    }

    printf("  [PASS] All %d named-curve + custom-curve 24-bit solves recovered exact verified keys!\n",
           n_cases + 1);
}

#endif /* D6_KANGAROO_NO_MAIN */

/* ======================== FFI Entrypoints (for rust-bridge) ======================== */

#ifdef D6_KANGAROO_FFI

static int ffi_load_curve(const char *curve_name, const d6_ffi_custom_curve_t *custom_spec,
                          ec_curve_t *C_out, char *err_buf, size_t err_cap) {
    int ok = 0;
    if (custom_spec != NULL && (curve_name == NULL || curve_name[0] == '\0' || strcmp(curve_name, "custom") == 0)) {
        ok = ec_curve_init_hex(C_out,
                               custom_spec->name ? custom_spec->name : "custom",
                               custom_spec->p_hex, custom_spec->a_hex, custom_spec->b_hex,
                               custom_spec->r_hex, custom_spec->gx_hex, custom_spec->gy_hex,
                               custom_spec->beta_hex, custom_spec->lambda_hex);
        if (!ok) {
            if (err_buf && err_cap) snprintf(err_buf, err_cap, "invalid custom curve hex parameters");
            return 0;
        }
    } else if (curve_name && curve_name[0]) {
        ok = ec_curve_by_name(curve_name, C_out);
        if (!ok) {
            if (err_buf && err_cap) snprintf(err_buf, err_cap, "unknown named curve: %s", curve_name);
            return 0;
        }
    } else {
        if (err_buf && err_cap) snprintf(err_buf, err_cap, "must specify curve_name or custom_spec");
        return 0;
    }
    ec_curve_assert_invariants(C_out);
    return 1;
}

int d6_ffi_solve_generic_curve(
    const char *curve_name,
    const d6_ffi_custom_curve_t *custom_spec,
    const char *mode_name_str,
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
    d6_ffi_result_t *out) {
    if (!out) return 0;
    memset(out, 0, sizeof(*out));

    ec_curve_t C;
    if (!ffi_load_curve(curve_name, custom_spec, &C, out->err_msg, sizeof(out->err_msg))) {
        return 0;
    }

    gmode_t mode;
    if (!parse_gmode(mode_name_str, &mode)) {
        snprintf(out->err_msg, sizeof(out->err_msg), "unknown solver mode: %s",
                 mode_name_str ? mode_name_str : "(null)");
        return 0;
    }
    if (gmode_is_2d(mode) && !C.has_glv) {
        snprintf(out->err_msg, sizeof(out->err_msg),
                 "mode '%s' requires a j=0 GLV curve (beta, lambda); curve '%s' has no GLV endomorphism",
                 gmode_name(mode), C.name);
        return 0;
    }
    if (bits < 8 || bits > 62) {
        snprintf(out->err_msg, sizeof(out->err_msg), "bits must be in [8, 62] (got %d)", bits);
        return 0;
    }
    if (n_threads < 1) n_threads = 1;
    if (batch_size < 1) batch_size = 64;

    u384_t qx, qy;
    if (!u384_parse_hex(qx_hex, &qx) || !u384_parse_hex(qy_hex, &qy)) {
        snprintf(out->err_msg, sizeof(out->err_msg), "invalid qx_hex or qy_hex");
        return 0;
    }
    if (u384_cmp(&qx, &C.fp.mod) >= 0 || u384_cmp(&qy, &C.fp.mod) >= 0) {
        snprintf(out->err_msg, sizeof(out->err_msg), "target coordinates exceed field modulus p");
        return 0;
    }
    ec_gpt_t Q_m = ec_g_to_mont(&C, &qx, &qy);
    if (!ec_g_on_curve(&C, &Q_m)) {
        snprintf(out->err_msg, sizeof(out->err_msg), "target point Q is not on curve %s", C.name);
        return 0;
    }
    ec_gpt_t rQ = ec_g_mul_u384(&C, &Q_m, &C.fr.mod);
    if (!rQ.inf) {
        snprintf(out->err_msg, sizeof(out->err_msg), "target point Q is not in the prime-order r subgroup");
        return 0;
    }

    ec_gtables_t *gtbl = (ec_gtables_t *)malloc(sizeof(ec_gtables_t));
    if (!gtbl) {
        snprintf(out->err_msg, sizeof(out->err_msg), "out of memory allocating radix tables");
        return 0;
    }
    ec_gtables_init(gtbl, &C);

    gsolve_stats_t st;
    run_g_single_solve(gtbl, mode, bits, radius_opt, Q_m, n_threads, batch_size, dp_bits_opt,
                       L_opt, wild_frac_opt, seed ? seed : 0x20261211ULL, NULL, quiet, &st);
    free(gtbl);

    out->ok = 1;
    u384_to_hex_bytes(&st.x_found, C.scalar_bytes, out->scalar_hex);
    out->total_ops = st.total_ops;
    out->walk_ops = st.walk_ops;
    out->la_ops = st.la_ops;
    out->rst_ops = st.rst_ops;
    out->dps = st.dps;
    out->wall_secs = st.wall_secs;
    return 1;
}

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
    size_t err_cap) {
    ec_curve_t C;
    if (!ffi_load_curve(curve_name, custom_spec, &C, err_out, err_cap)) {
        return 0;
    }
    if (is_2d && !C.has_glv) {
        if (err_out && err_cap) snprintf(err_out, err_cap, "2D derivation requires j=0 GLV curve");
        return 0;
    }
    u384_t x = is_2d ? sc_g_from_glv(&C, k1, k2) : sc_g_from_i64(&C, k1);
    if (u384_is_zero(&x)) {
        if (err_out && err_cap) snprintf(err_out, err_cap, "scalar reduces to 0 mod r");
        return 0;
    }
    ec_gpt_t Q_m = ec_g_mul_u384(&C, &C.G_m, &x);
    if (Q_m.inf) {
        if (err_out && err_cap) snprintf(err_out, err_cap, "derived point is infinity");
        return 0;
    }
    u384_t qx_std, qy_std;
    mont_from(&C.fp, &qx_std, &Q_m.x);
    mont_from(&C.fp, &qy_std, &Q_m.y);

    char bx[97], by[97], bs[97];
    u384_to_hex_bytes(&qx_std, C.coord_bytes, bx);
    u384_to_hex_bytes(&qy_std, C.coord_bytes, by);
    u384_to_hex_bytes(&x, C.scalar_bytes, bs);

    if (qx_hex_out && qx_cap) snprintf(qx_hex_out, qx_cap, "%s", bx);
    if (qy_hex_out && qy_cap) snprintf(qy_hex_out, qy_cap, "%s", by);
    if (x_hex_out && x_cap)   snprintf(x_hex_out, x_cap, "%s", bs);
    return 1;
}

int d6_ffi_verify_scalar_generic(
    const char *curve_name,
    const d6_ffi_custom_curve_t *custom_spec,
    const char *qx_hex,
    const char *qy_hex,
    const char *scalar_hex) {
    ec_curve_t C;
    if (!ffi_load_curve(curve_name, custom_spec, &C, NULL, 0)) return 0;
    u384_t qx, qy, sc;
    if (!u384_parse_hex(qx_hex, &qx) || !u384_parse_hex(qy_hex, &qy) ||
        !u384_parse_hex(scalar_hex, &sc)) return 0;
    if (u384_cmp(&qx, &C.fp.mod) >= 0 || u384_cmp(&qy, &C.fp.mod) >= 0 ||
        u384_cmp(&sc, &C.fr.mod) >= 0) return 0;
    ec_gpt_t Q_m = ec_g_to_mont(&C, &qx, &qy);
    if (!ec_g_on_curve(&C, &Q_m)) return 0;
    ec_gpt_t chk = ec_g_mul_u384(&C, &C.G_m, &sc);
    return (!chk.inf && u384_eq(&chk.x, &Q_m.x) && u384_eq(&chk.y, &Q_m.y)) ? 1 : 0;
}

#endif /* D6_KANGAROO_FFI */

/* ======================== CLI Entrypoint ======================== */

#ifndef D6_KANGAROO_NO_MAIN

static void print_g_curves(void) {
    printf("Built-in verified curves (%d):\n", EC_NUM_NAMED_CURVES);
    printf("  %-11s %-12s %-8s %-8s %-8s %-14s\n",
           "Curve", "Aliases", "p bits", "r bits", "Limbs", "Symmetry");
    for (int i = 0; i < EC_NUM_NAMED_CURVES; i++) {
        ec_curve_t C;
        assert(ec_curve_by_name(EC_NAMED_CURVES[i].name, &C));
        char al[32];
        if (EC_NAMED_CURVES[i].alias1 && EC_NAMED_CURVES[i].alias2)
            snprintf(al, sizeof(al), "%s,%s", EC_NAMED_CURVES[i].alias1, EC_NAMED_CURVES[i].alias2);
        else if (EC_NAMED_CURVES[i].alias1)
            snprintf(al, sizeof(al), "%s", EC_NAMED_CURVES[i].alias1);
        else
            snprintf(al, sizeof(al), "-");
        printf("  %-11s %-12s %-8d %-8d %dx64     %s\n",
               C.name, al, C.fp.bits, C.fr.bits, C.fp.nlimbs,
               C.has_glv ? "j=0 GLV (w_K=6)" : "non-j=0 (w=2)");
    }
}

static void print_g_usage(const char *prog) {
    printf("Usage: %s [options]\n"
           "  --list-curves                 List all 10 built-in verified curves\n"
           "  --self-test                   Verify all 10 curves + 24-bit solves across limb tiers\n"
           "  --microbench                  Single-thread step latency (--curve <NAME|all>)\n"
           "  --bench-trials <N>            Run N independent salted trials\n"
           "  --solve                       Solve a single target (--random-target or --qx/--qy)\n"
           "  --curve <NAME>                secp256k1|bn254|pallas|vesta|grumpkin|bls12-381|\n"
           "                                secp112r1|secp128r1|secp160r1|p256 (default secp256k1)\n"
           "  --custom-curve                Supply arbitrary prime-field curve (<= 384-bit):\n"
           "    --p <HEX> --a <HEX> --b <HEX> --r <HEX> --gx <HEX> --gy <HEX>\n"
           "    [--beta <HEX> --lambda <HEX>] [--name <LABEL>]\n"
           "  --mode <M>                    d6-2d | d6-wild | gr-1d | gr-1d-classic | vow-1d | gs2d-w1 | gs2d-w2\n"
           "  --bits <B>                    Search space log2(N) (default 30)\n"
           "  --radius <R>                  Explicit 2D GLV-ball radius R (overrides --bits for 2D)\n"
           "  --qx <HEX> --qy <HEX>         Target point Q coordinates (hex)\n"
           "  --random-target               Generate random verified target in search space\n"
           "  --threads <T>                 Worker threads (default 4)\n"
           "  --batch <B>                   Walks per thread Montgomery batch (default 128)\n"
           "  --dp-bits <D>                 Distinguished point mask bits (default auto)\n"
           "  --L <64|128|256>              Step table size (default mode-optimal)\n"
           "  --wild-frac <F>               Wild radius/box fraction rho or b (default mode-optimal)\n"
           "  --seed <S>                    PRNG / salt seed (default 0x20261211)\n"
           "  --checkpoint <FILE>           Crash-safe binary DP checkpoint path\n",
           prog);
}

int main(int argc, char **argv) {
    int do_list = 0, do_self_test = 0, do_microbench = 0, do_solve = 0, bench_trials = 0;
    int random_target = 0, has_q = 0, use_custom = 0, mode_explicit = 0;
    const char *curve_name = "secp256k1";
    const char *custom_name = "custom";
    const char *p_hex = NULL, *a_hex = NULL, *b_hex = NULL, *r_hex = NULL;
    const char *gx_hex = NULL, *gy_hex = NULL, *beta_hex = NULL, *lambda_hex = NULL;
    gmode_t mode = GMODE_D6_2D;
    int bits = 30, n_threads = 4, batch_size = 128, dp_bits = 0, L_opt = 0;
    int64_t radius_opt = 0;
    double wild_frac = 0.0;
    uint64_t seed = 0x20261211ULL;
    const char *ckpt_path = NULL;
    u384_t qx = U384_ZERO, qy = U384_ZERO;

    for (int i = 1; i < argc; i++) {
        if (strcmp(argv[i], "--list-curves") == 0) do_list = 1;
        else if (strcmp(argv[i], "--self-test") == 0) do_self_test = 1;
        else if (strcmp(argv[i], "--microbench") == 0) do_microbench = 1;
        else if (strcmp(argv[i], "--solve") == 0) do_solve = 1;
        else if (strcmp(argv[i], "--random-target") == 0) random_target = 1;
        else if (strcmp(argv[i], "--custom-curve") == 0) use_custom = 1;
        else if (strcmp(argv[i], "--curve") == 0 && i + 1 < argc) curve_name = argv[++i];
        else if (strcmp(argv[i], "--name") == 0 && i + 1 < argc) custom_name = argv[++i];
        else if (strcmp(argv[i], "--p") == 0 && i + 1 < argc) { p_hex = argv[++i]; use_custom = 1; }
        else if (strcmp(argv[i], "--a") == 0 && i + 1 < argc) { a_hex = argv[++i]; use_custom = 1; }
        else if (strcmp(argv[i], "--b") == 0 && i + 1 < argc) { b_hex = argv[++i]; use_custom = 1; }
        else if (strcmp(argv[i], "--r") == 0 && i + 1 < argc) { r_hex = argv[++i]; use_custom = 1; }
        else if (strcmp(argv[i], "--gx") == 0 && i + 1 < argc) { gx_hex = argv[++i]; use_custom = 1; }
        else if (strcmp(argv[i], "--gy") == 0 && i + 1 < argc) { gy_hex = argv[++i]; use_custom = 1; }
        else if (strcmp(argv[i], "--beta") == 0 && i + 1 < argc) { beta_hex = argv[++i]; use_custom = 1; }
        else if (strcmp(argv[i], "--lambda") == 0 && i + 1 < argc) { lambda_hex = argv[++i]; use_custom = 1; }
        else if (strcmp(argv[i], "--bench-trials") == 0 && i + 1 < argc) bench_trials = atoi(argv[++i]);
        else if (strcmp(argv[i], "--mode") == 0 && i + 1 < argc) {
            if (!parse_gmode(argv[++i], &mode)) { fprintf(stderr, "Unknown mode: %s\n", argv[i]); return 1; }
            mode_explicit = 1;
        }
        else if (strcmp(argv[i], "--bits") == 0 && i + 1 < argc) bits = atoi(argv[++i]);
        else if (strcmp(argv[i], "--radius") == 0 && i + 1 < argc) radius_opt = strtoll(argv[++i], NULL, 10);
        else if (strcmp(argv[i], "--threads") == 0 && i + 1 < argc) n_threads = atoi(argv[++i]);
        else if (strcmp(argv[i], "--batch") == 0 && i + 1 < argc) batch_size = atoi(argv[++i]);
        else if (strcmp(argv[i], "--dp-bits") == 0 && i + 1 < argc) dp_bits = atoi(argv[++i]);
        else if (strcmp(argv[i], "--L") == 0 && i + 1 < argc) L_opt = atoi(argv[++i]);
        else if (strcmp(argv[i], "--wild-frac") == 0 && i + 1 < argc) wild_frac = atof(argv[++i]);
        else if (strcmp(argv[i], "--seed") == 0 && i + 1 < argc) seed = strtoull(argv[++i], NULL, 0);
        else if (strcmp(argv[i], "--checkpoint") == 0 && i + 1 < argc) ckpt_path = argv[++i];
        else if (strcmp(argv[i], "--qx") == 0 && i + 1 < argc) {
            if (!u384_parse_hex(argv[++i], &qx)) { fprintf(stderr, "Invalid --qx hex\n"); return 1; }
            has_q |= 1;
        }
        else if (strcmp(argv[i], "--qy") == 0 && i + 1 < argc) {
            if (!u384_parse_hex(argv[++i], &qy)) { fprintf(stderr, "Invalid --qy hex\n"); return 1; }
            has_q |= 2;
        }
        else { print_g_usage(argv[0]); return 1; }
    }

    if (do_list) {
        print_g_curves();
        if (!do_self_test && !do_microbench && !do_solve && bench_trials == 0) return 0;
    }

    if (!do_list && !do_self_test && !do_microbench && !do_solve && bench_trials == 0) {
        print_g_usage(argv[0]);
        return 0;
    }

    if (do_self_test) {
        run_g_self_test(n_threads);
    }

    if (do_microbench && !use_custom && strcmp(curve_name, "all") == 0) {
        const char *rep[] = { "secp112r1", "secp160r1", "secp256k1", "bn254", "pallas", "p256", "bls12-381" };
        for (int i = 0; i < (int)(sizeof(rep) / sizeof(rep[0])); i++) {
            ec_curve_t C;
            assert(ec_curve_by_name(rep[i], &C));
            ec_curve_assert_invariants(&C);
            run_g_microbench_curve(&C);
        }
        if (!do_solve && bench_trials == 0) return 0;
    }

    if (do_microbench || do_solve || bench_trials > 0) {
        ec_curve_t C;
        if (use_custom) {
            if (!p_hex || !a_hex || !b_hex || !r_hex || !gx_hex || !gy_hex) {
                fprintf(stderr, "--custom-curve requires --p --a --b --r --gx --gy\n");
                return 1;
            }
            if (!ec_curve_init_hex(&C, custom_name, p_hex, a_hex, b_hex, r_hex,
                                   gx_hex, gy_hex, beta_hex, lambda_hex)) {
                fprintf(stderr, "Failed to parse --custom-curve parameters\n");
                return 1;
            }
        } else {
            if (!ec_curve_by_name(curve_name, &C)) {
                fprintf(stderr, "Unknown curve: %s (use --list-curves)\n", curve_name);
                return 1;
            }
        }
        ec_curve_assert_invariants(&C);

        if (!mode_explicit) {
            mode = C.has_glv ? GMODE_D6_2D : GMODE_GR_1D;
        }
        if ((do_solve || bench_trials > 0) && gmode_is_2d(mode) && !C.has_glv) {
            fprintf(stderr, "Error: mode '%s' requires a j=0 GLV curve; '%s' only supports 1D modes (gr-1d, gr-1d-classic, vow-1d)\n",
                    gmode_name(mode), C.name);
            return 1;
        }

        if (do_microbench && strcmp(curve_name, "all") != 0) {
            run_g_microbench_curve(&C);
        }

        if (bench_trials > 0 || do_solve) {
            ec_gtables_t *gtbl = (ec_gtables_t *)malloc(sizeof(ec_gtables_t));
            assert(gtbl != NULL);
            ec_gtables_init(gtbl, &C);

            if (bench_trials > 0) {
                run_g_bench_trials(gtbl, mode, bits, bench_trials, n_threads, L_opt, wild_frac, dp_bits, seed);
            }

            if (do_solve) {
                ec_gpt_t Q_m;
                u384_t x_expected = U384_ZERO;
                if (has_q == 3) {
                    if (u384_cmp(&qx, &C.fp.mod) >= 0 || u384_cmp(&qy, &C.fp.mod) >= 0) {
                        fprintf(stderr, "Target coordinates exceed field modulus p\n");
                        free(gtbl);
                        return 1;
                    }
                    Q_m = ec_g_to_mont(&C, &qx, &qy);
                    if (!ec_g_on_curve(&C, &Q_m)) {
                        fprintf(stderr, "Target point Q is not on curve %s\n", C.name);
                        free(gtbl);
                        return 1;
                    }
                    ec_gpt_t rQ = ec_g_mul_u384(&C, &Q_m, &C.fr.mod);
                    if (!rQ.inf) {
                        fprintf(stderr, "Target point Q is not in the prime-order r subgroup\n");
                        free(gtbl);
                        return 1;
                    }
                } else if (random_target) {
                    grng_t rng;
                    grng_init(&rng, seed ^ 0x7A12E70000000001ULL);
                    if (gmode_is_2d(mode)) {
                        int64_t R = (radius_opt > 0) ? radius_opt : gglv_radius_for_bits(bits);
                        int64_t sk1 = 0, sk2 = 0;
                        do { gsample_glv_ball(&rng, R, &sk1, &sk2); } while (sk1 == 0 && sk2 == 0);
                        Q_m = ec_g_fast_mul_2d(gtbl, sk1, sk2, NULL);
                        x_expected = sc_g_from_glv(&C, sk1, sk2);
                    } else {
                        int64_t M = 1LL << (bits - 1);
                        int64_t sy = 0;
                        do { sy = (int64_t)(grng_next(&rng) % (uint64_t)(2 * M)) - M; } while (sy == 0);
                        Q_m = ec_g_fast_mul_1d(gtbl, sy, NULL);
                        x_expected = sc_g_from_i64(&C, sy);
                    }
                } else {
                    fprintf(stderr, "Specify either --qx/--qy or --random-target with --solve\n");
                    free(gtbl);
                    return 1;
                }
                gsolve_stats_t st;
                run_g_single_solve(gtbl, mode, bits, radius_opt, Q_m, n_threads, batch_size, dp_bits,
                                   L_opt, wild_frac, seed, ckpt_path, 0, &st);
                if (random_target) assert(u384_eq(&st.x_found, &x_expected));
            }
            free(gtbl);
        }
    }

    return 0;
}

#endif /* D6_KANGAROO_NO_MAIN */
