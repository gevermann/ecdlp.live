/*
 * d6_kangaroo_cpu.c: Production Multi-Threaded C11 Hexagonal D_6 (w_K = 6) 2D GLV-Ball
 * Kangaroo and Optimized 1D Galbraith-Ruprai (w = 2) Solver on Real 256-Bit secp256k1.
 *
 * Modes:
 *   d6-2d        : Hexagonal D_6 (w_K = 6) 2D GLV-ball Kangaroo (rho=0.25 L=64 or rho=0.10 L=256, +LA)
 *   d6-wild      : Pure Wild-Only 2D D_6 (p_T = 0, rho = 0.80, +LA, self-folding via |1-(-w)|=1)
 *   gr-1d        : Optimized 1D Galbraith-Ruprai (w = 2, b = 0.08, L = 256, +LA, non-recurrent steps)
 *   gr-1d-classic: Classic 1D Galbraith-Ruprai (w = 2, b = 0.25, L = 64, +LA)
 *   vow-1d       : Matched 1D 2-herd van Oorschot-Wiener baseline (w = 1, drifting)
 *   gs2d-w1      : Matched 2D GLV-ball baseline (w = 1, zero-mean isotropic)
 *   gs2d-w2      : Matched 2D GLV-ball inversion-only baseline (w = 2, +LA)
 *
 * Build:
 *   clang -O3 -march=native -pthread -Wall -Wextra d6_kangaroo_cpu.c -lm -o d6_kangaroo_cpu
 */
#include "secp256k1_fe.h"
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

static inline uint64_t wall_ns(void) {
    struct timespec ts;
    clock_gettime(CLOCK_MONOTONIC, &ts);
    return (uint64_t)ts.tv_sec * 1000000000ULL + (uint64_t)ts.tv_nsec;
}

#ifndef D6_KANGAROO_NO_MAIN
static inline uint64_t thread_cpu_ns(void) {
    struct timespec ts;
    clock_gettime(CLOCK_THREAD_CPUTIME_ID, &ts);
    return (uint64_t)ts.tv_sec * 1000000000ULL + (uint64_t)ts.tv_nsec;
}
#endif

/* ======================== Solver Modes & Configuration ======================== */

typedef enum {
    MODE_D6_2D = 0,
    MODE_D6_WILD,
    MODE_GR_1D,
    MODE_GR_1D_CLASSIC,
    MODE_VOW_1D,
    MODE_GS2D_W1,
    MODE_GS2D_W2
} solver_mode_t;

static const char *mode_name(solver_mode_t m) {
    switch (m) {
        case MODE_D6_2D:         return "d6-2d";
        case MODE_D6_WILD:       return "d6-wild";
        case MODE_GR_1D:         return "gr-1d";
        case MODE_GR_1D_CLASSIC: return "gr-1d-classic";
        case MODE_VOW_1D:        return "vow-1d";
        case MODE_GS2D_W1:       return "gs2d-w1";
        case MODE_GS2D_W2:       return "gs2d-w2";
    }
    return "unknown";
}

#ifndef D6_KANGAROO_NO_MAIN
static int parse_mode(const char *s, solver_mode_t *out) {
    if (strcmp(s, "d6-2d") == 0)         { *out = MODE_D6_2D; return 1; }
    if (strcmp(s, "d6-wild") == 0)       { *out = MODE_D6_WILD; return 1; }
    if (strcmp(s, "gr-1d") == 0)         { *out = MODE_GR_1D; return 1; }
    if (strcmp(s, "gr-1d-classic") == 0) { *out = MODE_GR_1D_CLASSIC; return 1; }
    if (strcmp(s, "vow-1d") == 0)        { *out = MODE_VOW_1D; return 1; }
    if (strcmp(s, "gs2d-w1") == 0)       { *out = MODE_GS2D_W1; return 1; }
    if (strcmp(s, "gs2d-w2") == 0)       { *out = MODE_GS2D_W2; return 1; }
    return 0;
}
#endif

static inline int mode_is_2d(solver_mode_t m) {
    return (m == MODE_D6_2D || m == MODE_D6_WILD || m == MODE_GS2D_W1 || m == MODE_GS2D_W2);
}

static inline int mode_sym_w(solver_mode_t m) {
    if (m == MODE_D6_2D || m == MODE_D6_WILD) return 6;
    if (m == MODE_GR_1D || m == MODE_GR_1D_CLASSIC || m == MODE_GS2D_W2) return 2;
    return 1;
}

/* ======================== Open-Addressing DP Table ======================== */

typedef struct {
    uint64_t key0;     /* x.v[0] (or 0 = empty; exact tag0 = x.v[0] | 1 for occupancy) */
    uint64_t key1;     /* x.v[1] ^ (y_parity << 63 for w=1) */
    int64_t  a1;
    int64_t  a2;
    uint8_t  u_code;   /* 0 = Tame, 1..6 = Wild mu_6 unit (+1,+w,+w^2,-1,-w,-w^2) */
    uint8_t  used;
    uint8_t  pad[6];
} dp_slot_t;

typedef struct {
    dp_slot_t *slots;
    size_t cap;
    size_t count;
} dp_table_t;

static void dp_table_init(dp_table_t *t, size_t cap_pow2) {
    if (cap_pow2 < 1024) cap_pow2 = 1024;
    size_t p2 = 1;
    while (p2 < cap_pow2) p2 <<= 1;
    t->cap = p2;
    t->count = 0;
    t->slots = (dp_slot_t *)calloc(p2, sizeof(dp_slot_t));
    assert(t->slots != NULL);
}

static void dp_table_free(dp_table_t *t) {
    free(t->slots);
    t->slots = NULL;
    t->cap = 0;
    t->count = 0;
}

static inline size_t dp_hash(uint64_t k0, uint64_t k1, size_t mask) {
    uint64_t h = k0 ^ (k1 * 0x9E3779B97F4A7C15ULL);
    h ^= h >> 33;
    h *= 0xFF51AFD7ED558CCDULL;
    h ^= h >> 33;
    return (size_t)h & mask;
}

static void dp_table_grow(dp_table_t *t) {
    size_t ncap = t->cap * 2;
    dp_slot_t *ns = (dp_slot_t *)calloc(ncap, sizeof(dp_slot_t));
    assert(ns != NULL);
    size_t mask = ncap - 1;
    for (size_t i = 0; i < t->cap; i++) {
        if (t->slots[i].used) {
            size_t p = dp_hash(t->slots[i].key0, t->slots[i].key1, mask);
            while (ns[p].used) p = (p + 1) & mask;
            ns[p] = t->slots[i];
        }
    }
    free(t->slots);
    t->slots = ns;
    t->cap = ncap;
}

/* Returns 1 if collision with existing entry (copied to *out), 0 if newly inserted */
static int dp_table_put(dp_table_t *t, uint64_t k0, uint64_t k1,
                        uint8_t u_code, int64_t a1, int64_t a2, dp_slot_t *out) {
    if (t->count * 2 >= t->cap) dp_table_grow(t);
    size_t mask = t->cap - 1;
    size_t p = dp_hash(k0, k1, mask);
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
#define CKPT_MAGIC 0x44364B414E473031ULL /* "D6KANG01" */

typedef struct {
    uint64_t magic;
    uint32_t mode;
    uint32_t dp_bits;
    uint64_t salt;
    int64_t  radius_or_halfN;
    u256_t   qx;
    u256_t   qy;
    uint64_t total_ops;
    uint64_t count;
} ckpt_hdr_t;

static int dp_save_checkpoint(const char *path, solver_mode_t mode, uint32_t dp_bits,
                              uint64_t salt, int64_t radius_or_halfN, ec_pt_t Q,
                              uint64_t total_ops, const dp_table_t *t) {
    if (!path || !path[0]) return 0;
    char tmp[1024];
    snprintf(tmp, sizeof(tmp), "%s.tmp", path);
    FILE *f = fopen(tmp, "wb");
    if (!f) return 0;
    ckpt_hdr_t hdr;
    memset(&hdr, 0, sizeof(hdr));
    hdr.magic = CKPT_MAGIC;
    hdr.mode = (uint32_t)mode;
    hdr.dp_bits = dp_bits;
    hdr.salt = salt;
    hdr.radius_or_halfN = radius_or_halfN;
    hdr.qx = Q.x;
    hdr.qy = Q.y;
    hdr.total_ops = total_ops;
    hdr.count = (uint64_t)t->count;
    fwrite(&hdr, sizeof(hdr), 1, f);
    for (size_t i = 0; i < t->cap; i++) {
        if (t->slots[i].used) fwrite(&t->slots[i], sizeof(dp_slot_t), 1, f);
    }
    fclose(f);
    return (rename(tmp, path) == 0);
}

static size_t dp_load_checkpoint(const char *path, solver_mode_t mode, uint32_t dp_bits,
                                 uint64_t salt, int64_t radius_or_halfN, ec_pt_t Q,
                                 uint64_t *prev_ops_out, dp_table_t *t) {
    if (!path || !path[0]) return 0;
    FILE *f = fopen(path, "rb");
    if (!f) return 0;
    ckpt_hdr_t hdr;
    if (fread(&hdr, sizeof(hdr), 1, f) != 1 || hdr.magic != CKPT_MAGIC ||
        hdr.mode != (uint32_t)mode || hdr.dp_bits != dp_bits || hdr.salt != salt ||
        hdr.radius_or_halfN != radius_or_halfN ||
        !u256_eq(&hdr.qx, &Q.x) || !u256_eq(&hdr.qy, &Q.y)) {
        fclose(f);
        return 0;
    }
    if (prev_ops_out) *prev_ops_out = hdr.total_ops;
    size_t loaded = 0;
    dp_slot_t s, ex;
    while (fread(&s, sizeof(dp_slot_t), 1, f) == 1) {
        if (s.used) {
            dp_table_put(t, s.key0, s.key1, s.u_code, s.a1, s.a2, &ex);
            loaded++;
        }
    }
    fclose(f);
    return loaded;
}

/* ======================== Step-Set Construction ======================== */

#define MAX_STEPS 256

typedef struct {
    int L;
    int64_t s1[MAX_STEPS];
    int64_t s2[MAX_STEPS];
    ec_pt_t pts[MAX_STEPS];
} step_table_t;

static void build_step_table(step_table_t *st, const k1_tables_t *ktbl,
                             solver_mode_t mode, int L, int64_t R_or_halfN,
                             uint32_t dp_bits, int n_walks_total, uint64_t seed) {
    assert(L == 64 || L == 128 || L == 256);
    st->L = L;
    rng_t rng;
    rng_init(&rng, seed ^ 0x57E97AB1E0000001ULL ^ ((uint64_t)mode << 16) ^ (uint64_t)L);

    double sqrtT = ldexp(1.0, (int)dp_bits / 2) * ((dp_bits & 1) ? 1.4142135623730951 : 1.0);

    if (mode_is_2d(mode)) {
        int64_t R = R_or_halfN;
        int sym_w = mode_sym_w(mode);
        double target_max = (0.12 * (double)R) / sqrtT;
        if (target_max > 0.04 * (double)R) target_max = 0.04 * (double)R;
        if (target_max < 120.0) target_max = (R > 60) ? (double)R * 0.15 : 30.0;
        if (R >= 10000 && target_max < 500.0) target_max = 500.0;
        int64_t smax = (int64_t)llround(target_max);
        int64_t smin = (int64_t)llround(0.30 * (double)smax);
        if (smin < 10) smin = 10;
        if (smax <= smin + 32) smax = smin + 64;

        i128_t norms[MAX_STEPS];
        for (int i = 0; i < L; i++) {
            int tries = 0;
            while (1) {
                int64_t a, b;
                if (sym_w == 1) {
                    sample_glv_ball(&rng, smax, &a, &b);
                    i128_t nm = (i128_t)a * a - (i128_t)a * b + (i128_t)b * b;
                    if (nm < (i128_t)smin * smin) continue;
                    int dup = 0;
                    for (int j = 0; j < i; j++) if (norms[j] == nm) { dup = 1; break; }
                    if (dup && ++tries < 20000) continue;
                    st->s1[i] = a; st->s2[i] = b; norms[i] = nm;
                    st->pts[i] = k1_fast_mul_2d(ktbl, a, b, NULL);
                    break;
                } else {
                    /* First 60-degree wedge: a in [smin, smax], 0 <= b < a, strictly distinct norms */
                    a = smin + (int64_t)(rng_next(&rng) % (uint64_t)(smax - smin + 1));
                    b = (int64_t)(rng_next(&rng) % (uint64_t)a);
                    i128_t nm = (i128_t)a * a - (i128_t)a * b + (i128_t)b * b;
                    int dup = 0;
                    for (int j = 0; j < i; j++) if (norms[j] == nm) { dup = 1; break; }
                    if (dup) {
                        if (++tries > 50000) { smax += smax / 4 + 16; tries = 0; }
                        continue;
                    }
                    st->s1[i] = a; st->s2[i] = b; norms[i] = nm;
                    st->pts[i] = k1_fast_mul_2d(ktbl, a, b, NULL);
                    break;
                }
            }
        }
    } else if (mode == MODE_VOW_1D) {
        /* Optimal van Oorschot-Wiener parallel mean step size: mu* = 0.50 * sqrt((W/2) * N) */
        double N = 2.0 * (double)R_or_halfN;
        double m_herds = fmax(1.0, 0.5 * (double)n_walks_total);
        double mu_opt = 0.50 * sqrt(m_herds * N);
        double raw[MAX_STEPS], rsum = 0.0;
        for (int i = 0; i < L; i++) {
            raw[i] = 1.0 + (double)(rng_next(&rng) % 1000000ULL) / 500000.0;
            rsum += raw[i];
        }
        double sc = (mu_opt * (double)L) / rsum;
        for (int i = 0; i < L; i++) {
            int64_t s = (int64_t)llround(raw[i] * sc);
            if (s < 1) s = 1;
            st->s1[i] = s;
            st->s2[i] = 0;
            st->pts[i] = k1_fast_mul_1d(ktbl, s, NULL);
        }
    } else {
        /* 1D Equivalence-Class GR2010: non-recurrent large distinct steps */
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
                int64_t s = smin + (int64_t)(rng_next(&rng) % (uint64_t)(smax - smin + 1));
                int dup = 0;
                for (int j = 0; j < i; j++) if (st->s1[j] == s) { dup = 1; break; }
                if (!dup) {
                    st->s1[i] = s;
                    st->s2[i] = 0;
                    st->pts[i] = k1_fast_mul_1d(ktbl, s, NULL);
                    break;
                }
            }
        }
    }
}

/* ======================== Walk State & Seeding ======================== */

typedef struct {
    ec_pt_t  pt;
    int64_t  a1, a2;
    uint8_t  u_code;   /* 0 = Tame, 1..6 = Wild mu_6 unit */
    uint8_t  is_wild_slot;
    uint32_t len;
    uint64_t ring[8];
} walk_t;

#ifndef D6_KANGAROO_NO_MAIN
static void seed_walk(walk_t *w, const k1_tables_t *ktbl, const ec_pt_t *Q,
                      solver_mode_t mode, int64_t R_or_halfN, double wild_frac,
                      int is_wild, rng_t *rng, uint64_t *rst_ops) {
    w->is_wild_slot = (uint8_t)is_wild;
    w->len = 0;
    memset(w->ring, 0, sizeof(w->ring));
    int sym_w = mode_sym_w(mode);

    if (mode_is_2d(mode)) {
        int64_t R = R_or_halfN;
        int64_t Rw = (int64_t)llround(wild_frac * (double)R);
        int64_t a1, a2;
        if (!is_wild) {
            sample_glv_ball(rng, R, &a1, &a2);
            w->pt = k1_fast_mul_2d(ktbl, a1, a2, rst_ops);
            w->u_code = 0;
        } else {
            sample_glv_ball(rng, Rw, &a1, &a2);
            ec_pt_t B0 = k1_fast_mul_2d(ktbl, a1, a2, rst_ops);
            w->pt = ec_add(Q, &B0);
            if (rst_ops) (*rst_ops)++;
            w->u_code = 1; /* +1 */
        }
        w->a1 = a1; w->a2 = a2;
    } else if (mode == MODE_VOW_1D) {
        int64_t M = R_or_halfN;
        if (!is_wild) {
            /* Tame starts near center of [-M, M] with small jitter */
            int64_t jitter = (int64_t)(rng_next(rng) % (uint64_t)(M / 16 + 1)) - M / 32;
            w->pt = k1_fast_mul_1d(ktbl, jitter, rst_ops);
            w->u_code = 0; w->a1 = jitter; w->a2 = 0;
        } else {
            int64_t jitter = (int64_t)(rng_next(rng) % (uint64_t)(M / 16 + 1)) - M / 32;
            ec_pt_t B0 = k1_fast_mul_1d(ktbl, jitter, rst_ops);
            w->pt = ec_add(Q, &B0);
            if (rst_ops) (*rst_ops)++;
            w->u_code = 1; w->a1 = jitter; w->a2 = 0;
        }
        return; /* no canonicalization for w=1 drifting */
    } else {
        /* 1D GR2010: Tame in [0, M), Wild in Q + [-b*N, +b*N] */
        int64_t M = R_or_halfN;
        int64_t WR = (int64_t)llround(wild_frac * 2.0 * (double)M);
        if (!is_wild) {
            int64_t a0 = (int64_t)(rng_next(rng) % (uint64_t)M);
            w->pt = k1_fast_mul_1d(ktbl, a0, rst_ops);
            w->u_code = 0; w->a1 = a0; w->a2 = 0;
        } else {
            int64_t b0 = (int64_t)(rng_next(rng) % (uint64_t)(2 * WR + 1)) - WR;
            ec_pt_t B0 = k1_fast_mul_1d(ktbl, b0, rst_ops);
            w->pt = ec_add(Q, &B0);
            if (rst_ops) (*rst_ops)++;
            w->u_code = 1; w->a1 = b0; w->a2 = 0;
        }
    }

    if (!w->pt.inf) {
        if (sym_w == 2) {
            int neg = ec_canon_w2(&w->pt);
            if (neg) {
                w->u_code = eis_unit_mul(w->u_code, 0, 1);
                w->a1 = -w->a1; w->a2 = -w->a2;
            }
        } else if (sym_w == 6) {
            int neg = 0;
            int j = ec_canon_w6(&w->pt, &neg);
            w->u_code = eis_unit_mul(w->u_code, j, neg);
            eis_mul_unit_i64(&w->a1, &w->a2, j, neg);
        }
    }
}
#endif

/* Batch-seed `cnt` walks simultaneously using Montgomery-batched radix additions (ZERO unbatched fe_inv!) */
static void seed_walks_batch(walk_t *W, const int *w_idx, int cnt,
                             const k1_tables_t *ktbl, const ec_pt_t *Q_arr, int q_per_walk,
                             solver_mode_t mode, int64_t R_or_halfN, double wild_frac,
                             rng_t *rng_arr, int rng_per_walk, uint64_t *rst_ops_arr, int ops_per_walk) {
    if (cnt <= 0) return;
    int sym_w = mode_sym_w(mode);
    int is_2d = mode_is_2d(mode);
    int is_vow = (mode == MODE_VOW_1D);

    int64_t a1_arr[256], a2_arr[256];
    int neg1[256], neg2[256];
    uint64_t u1[256], u2[256];
    ec_pt_t acc[256], bA[256], bB[256], bO[256];
    u256_t dx_buf[256], pref_buf[256];
    int idx_buf[256], map[256];

    for (int pos = 0; pos < cnt; pos += 256) {
        int n = (cnt - pos > 256) ? 256 : (cnt - pos);
        for (int i = 0; i < n; i++) {
            int wi = w_idx[pos + i];
            rng_t *rng = rng_per_walk ? &rng_arr[wi] : rng_arr;
            int is_wild = W[wi].is_wild_slot;
            W[wi].len = 0;
            memset(W[wi].ring, 0, sizeof(W[wi].ring));
            int64_t a1 = 0, a2 = 0;
            if (is_2d) {
                int64_t R = R_or_halfN;
                int64_t Rw = (int64_t)llround(wild_frac * (double)R);
                if (!is_wild) { sample_glv_ball(rng, R, &a1, &a2); W[wi].u_code = 0; }
                else          { sample_glv_ball(rng, Rw, &a1, &a2); W[wi].u_code = 1; }
            } else if (is_vow) {
                int64_t M = R_or_halfN;
                a1 = (int64_t)(rng_next(rng) % (uint64_t)(M / 16 + 1)) - M / 32;
                a2 = 0;
                W[wi].u_code = is_wild ? 1 : 0;
            } else {
                int64_t M = R_or_halfN;
                int64_t WR = (int64_t)llround(wild_frac * 2.0 * (double)M);
                if (!is_wild) { a1 = (int64_t)(rng_next(rng) % (uint64_t)M); W[wi].u_code = 0; }
                else          { a1 = (int64_t)(rng_next(rng) % (uint64_t)(2 * WR + 1)) - WR; W[wi].u_code = 1; }
                a2 = 0;
            }
            a1_arr[i] = a1; a2_arr[i] = a2;
            neg1[i] = (a1 < 0); u1[i] = neg1[i] ? (uint64_t)(-(i128_t)a1) : (uint64_t)a1;
            neg2[i] = (a2 < 0); u2[i] = neg2[i] ? (uint64_t)(-(i128_t)a2) : (uint64_t)a2;
            acc[i] = (ec_pt_t){ U256_ZERO, U256_ZERO, 1 };
        }
        /* Radix bytes for a1 * G */
        for (int r = 0; r < 8; r++) {
            int m = 0;
            for (int i = 0; i < n; i++) {
                uint8_t b = (uint8_t)((u1[i] >> (8 * r)) & 0xFF);
                if (!b) continue;
                ec_pt_t term = ktbl->G_rad[r][b];
                if (neg1[i]) term = ec_neg(term);
                if (acc[i].inf) { acc[i] = term; }
                else {
                    bA[m] = acc[i]; bB[m] = term; map[m++] = i;
                    if (rst_ops_arr) rst_ops_arr[ops_per_walk ? w_idx[pos + i] : 0]++;
                }
            }
            if (m > 0) {
                ec_batch_add(bO, bA, bB, m, dx_buf, pref_buf, idx_buf);
                for (int k = 0; k < m; k++) acc[map[k]] = bO[k];
            }
        }
        /* Radix bytes for a2 * Phi(G) */
        if (is_2d) {
            for (int r = 0; r < 8; r++) {
                int m = 0;
                for (int i = 0; i < n; i++) {
                    uint8_t b = (uint8_t)((u2[i] >> (8 * r)) & 0xFF);
                    if (!b) continue;
                    ec_pt_t term = ktbl->PhiG_rad[r][b];
                    if (neg2[i]) term = ec_neg(term);
                    if (acc[i].inf) { acc[i] = term; }
                    else {
                        bA[m] = acc[i]; bB[m] = term; map[m++] = i;
                        if (rst_ops_arr) rst_ops_arr[ops_per_walk ? w_idx[pos + i] : 0]++;
                    }
                }
                if (m > 0) {
                    ec_batch_add(bO, bA, bB, m, dx_buf, pref_buf, idx_buf);
                    for (int k = 0; k < m; k++) acc[map[k]] = bO[k];
                }
            }
        }
        /* Add Q for wild walks in one batch */
        {
            int m = 0;
            for (int i = 0; i < n; i++) {
                int wi = w_idx[pos + i];
                if (!W[wi].is_wild_slot) continue;
                const ec_pt_t *Qp = q_per_walk ? &Q_arr[wi] : Q_arr;
                if (acc[i].inf) { acc[i] = *Qp; }
                else {
                    bA[m] = *Qp; bB[m] = acc[i]; map[m++] = i;
                    if (rst_ops_arr) rst_ops_arr[ops_per_walk ? wi : 0]++;
                }
            }
            if (m > 0) {
                ec_batch_add(bO, bA, bB, m, dx_buf, pref_buf, idx_buf);
                for (int k = 0; k < m; k++) acc[map[k]] = bO[k];
            }
        }
        /* Store & canonicalize */
        for (int i = 0; i < n; i++) {
            int wi = w_idx[pos + i];
            W[wi].pt = acc[i];
            W[wi].a1 = a1_arr[i];
            W[wi].a2 = a2_arr[i];
            if (!is_vow && !W[wi].pt.inf) {
                if (sym_w == 2) {
                    if (ec_canon_w2(&W[wi].pt)) {
                        W[wi].u_code = eis_unit_mul(W[wi].u_code, 0, 1);
                        W[wi].a1 = -W[wi].a1; W[wi].a2 = -W[wi].a2;
                    }
                } else if (sym_w == 6) {
                    int neg = 0;
                    int j = ec_canon_w6(&W[wi].pt, &neg);
                    W[wi].u_code = eis_unit_mul(W[wi].u_code, j, neg);
                    eis_mul_unit_i64(&W[wi].a1, &W[wi].a2, j, neg);
                }
            }
        }
    }
}

/* Try resolving collision between DP entries A and B against target Q */
static int try_resolve_collision(const dp_slot_t *A, uint8_t uB, int64_t a1B, int64_t a2B,
                                 const ec_pt_t *G, const ec_pt_t *Q, solver_mode_t mode,
                                 u256_t *x_out) {
    if (A->u_code == uB) return 0;
    int64_t u1A, u2A, u1B, u2B;
    eis_unit_to_coords(A->u_code, &u1A, &u2A);
    eis_unit_to_coords(uB, &u1B, &u2B);
    u256_t cand;
    int ok;
    if (mode_is_2d(mode)) {
        ok = recover_glv_scalar(u1B - u1A, u2B - u2A, A->a1 - a1B, A->a2 - a2B, &cand);
    } else {
        ok = recover_1d_scalar(u1B - u1A, (i128_t)A->a1 - (i128_t)a1B, &cand);
    }
    if (!ok) return 0;
    ec_pt_t chk = ec_mul_u256(G, &cand);
    if (!chk.inf && u256_eq(&chk.x, &Q->x) && u256_eq(&chk.y, &Q->y)) {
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
} dp_emit_t;

typedef struct {
    const k1_tables_t  *ktbl;
    const step_table_t *st;
    ec_pt_t             Q;
    solver_mode_t       mode;
    int64_t             R_or_halfN;
    double              wild_frac;
    uint32_t            dp_bits;
    uint64_t            salt;
    int                 batch_size;
    int                 n_threads;
    int                 dp_flush;
    const char         *ckpt_path;

    pthread_mutex_t     mu;
    dp_table_t          dpt;
    _Atomic int         found;
    u256_t              x_found;
    _Atomic uint64_t    tot_walk_ops;
    _Atomic uint64_t    tot_la_ops;
    _Atomic uint64_t    tot_rst_ops;
    _Atomic uint64_t    tot_cycles;
    _Atomic uint64_t    tot_cyc_waste;
    _Atomic uint64_t    tot_dps;
    uint64_t            last_ckpt_ns;
} solve_ctx_t;

typedef struct {
    solve_ctx_t *ctx;
    int tid;
} worker_arg_t;

static void *solver_worker(void *arg) {
    worker_arg_t *wa = (worker_arg_t *)arg;
#ifdef __APPLE__
    (void)pthread_set_qos_class_self_np(QOS_CLASS_USER_INITIATED, 0);
#endif
    solve_ctx_t *ctx = wa->ctx;
    const int B = ctx->batch_size;
    const int Lmask = ctx->st->L - 1;
    const int sym_w = mode_sym_w(ctx->mode);
    const int is_vow = (ctx->mode == MODE_VOW_1D);
    const int wild_only = (ctx->mode == MODE_D6_WILD);
    const uint64_t dp_mask = (1ULL << ctx->dp_bits) - 1ULL;
    const uint32_t max_len = (1U << ctx->dp_bits) * 16U;

    rng_t rng;
    rng_init(&rng, ctx->salt ^ ((uint64_t)(wa->tid + 1) * 0x9E3779B97F4A7C15ULL));

    walk_t *W   = (walk_t *)calloc((size_t)B, sizeof(walk_t));
    ec_pt_t *bA = (ec_pt_t *)malloc((size_t)B * sizeof(ec_pt_t));
    ec_pt_t *bB = (ec_pt_t *)malloc((size_t)B * sizeof(ec_pt_t));
    ec_pt_t *bO = (ec_pt_t *)malloc((size_t)B * sizeof(ec_pt_t));
    ec_pt_t *laA = (ec_pt_t *)malloc((size_t)B * sizeof(ec_pt_t));
    ec_pt_t *laB = (ec_pt_t *)malloc((size_t)B * sizeof(ec_pt_t));
    ec_pt_t *laO = (ec_pt_t *)malloc((size_t)B * sizeof(ec_pt_t));
    u256_t  *dx_buf   = (u256_t *)malloc((size_t)B * sizeof(u256_t));
    u256_t  *pref_buf = (u256_t *)malloc((size_t)B * sizeof(u256_t));
    int     *idx_buf  = (int *)malloc((size_t)B * sizeof(int));
    int     *si_arr   = (int *)malloc((size_t)B * sizeof(int));
    int     *cj_arr   = (int *)malloc((size_t)B * sizeof(int));
    int     *cn_arr   = (int *)malloc((size_t)B * sizeof(int));
    int     *la_idx   = (int *)malloc((size_t)B * sizeof(int));
    int     *rst_idx  = (int *)malloc((size_t)B * sizeof(int));

    const int DP_FLUSH = ctx->dp_flush;
    dp_emit_t dp_buf[256];
    int dp_n = 0;

    uint64_t loc_walk = 0, loc_la = 0, loc_rst = 0, loc_cyc = 0, loc_cycw = 0;

    for (int i = 0; i < B; i++) {
        W[i].is_wild_slot = (uint8_t)(wild_only ? 1 : (i & 1));
        rst_idx[i] = i;
    }
    seed_walks_batch(W, rst_idx, B, ctx->ktbl, &ctx->Q, 0, ctx->mode, ctx->R_or_halfN,
                     ctx->wild_frac, &rng, 0, &loc_rst, 0);

    while (!atomic_load_explicit(&ctx->found, memory_order_relaxed)) {
        for (int i = 0; i < B; i++) {
            int si = (int)(mix64_ptx(&W[i].pt.x, ctx->salt) & (uint64_t)Lmask);
            si_arr[i] = si;
            bA[i] = W[i].pt;
            bB[i] = ctx->st->pts[si];
        }
        ec_batch_add(bO, bA, bB, B, dx_buf, pref_buf, idx_buf);

        int nla = 0;
        for (int i = 0; i < B; i++) {
            cj_arr[i] = 0;
            cn_arr[i] = 0;
            if (!bO[i].inf) {
                if (sym_w == 2) cn_arr[i] = ec_canon_w2(&bO[i]);
                else if (sym_w == 6) cj_arr[i] = ec_canon_w6(&bO[i], &cn_arr[i]);
            }
            if (sym_w > 1 && cj_arr[i] == 0 && cn_arr[i] == 1) {
                int si = si_arr[i];
                if ((int)(mix64_ptx(&bO[i].x, ctx->salt) & (uint64_t)Lmask) == si) {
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
            ec_batch_add(laO, laA, laB, nla, dx_buf, pref_buf, idx_buf);
            for (int r = 0; r < nla; r++) {
                int i = la_idx[r];
                bO[i] = laO[r];
                cj_arr[i] = 0;
                cn_arr[i] = 0;
                if (!bO[i].inf) {
                    if (sym_w == 2) cn_arr[i] = ec_canon_w2(&bO[i]);
                    else if (sym_w == 6) cj_arr[i] = ec_canon_w6(&bO[i], &cn_arr[i]);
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
                W[i].u_code = eis_unit_mul(W[i].u_code, 0, 1);
                W[i].a1 = -W[i].a1;
                W[i].a2 = -W[i].a2;
            } else if (sym_w == 6) {
                W[i].u_code = eis_unit_mul(W[i].u_code, cj_arr[i], cn_arr[i]);
                eis_mul_unit_i64(&W[i].a1, &W[i].a2, cj_arr[i], cn_arr[i]);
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

            if (!need_restart && (mix64_ptx(&W[i].pt.x, ctx->salt ^ 0xA5A5A5A5A5A5A5A5ULL) & dp_mask) == 0) {
                uint64_t k0 = W[i].pt.x.v[0];
                uint64_t k1 = W[i].pt.x.v[1];
                if (sym_w == 1) k1 ^= ((W[i].pt.y.v[0] & 1ULL) << 63);
                dp_buf[dp_n++] = (dp_emit_t){ k0, k1, W[i].a1, W[i].a2, W[i].u_code };
                if (!is_vow) need_restart = 1;
                if (dp_n == DP_FLUSH) {
                    pthread_mutex_lock(&ctx->mu);
                    for (int d = 0; d < dp_n && !atomic_load_explicit(&ctx->found, memory_order_relaxed); d++) {
                        dp_slot_t ex;
                        int hit = dp_table_put(&ctx->dpt, dp_buf[d].k0, dp_buf[d].k1,
                                               dp_buf[d].u_code, dp_buf[d].a1, dp_buf[d].a2, &ex);
                        if (hit) {
                            u256_t xrec;
                            if (try_resolve_collision(&ex, dp_buf[d].u_code, dp_buf[d].a1, dp_buf[d].a2,
                                                      &ctx->ktbl->G, &ctx->Q, ctx->mode, &xrec)) {
                                ctx->x_found = xrec;
                                atomic_store_explicit(&ctx->found, 1, memory_order_release);
                            }
                        }
                    }
                    atomic_fetch_add_explicit(&ctx->tot_dps, (uint64_t)dp_n, memory_order_relaxed);
                    if (ctx->ckpt_path && !atomic_load_explicit(&ctx->found, memory_order_relaxed)) {
                        uint64_t now = wall_ns();
                        if (now - ctx->last_ckpt_ns > 30000000000ULL) {
                            ctx->last_ckpt_ns = now;
                            uint64_t cur_ops = atomic_load(&ctx->tot_walk_ops) + loc_walk;
                            dp_save_checkpoint(ctx->ckpt_path, ctx->mode, ctx->dp_bits,
                                               ctx->salt, ctx->R_or_halfN, ctx->Q, cur_ops, &ctx->dpt);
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
            seed_walks_batch(W, rst_idx, nr_cnt, ctx->ktbl, &ctx->Q, 0, ctx->mode, ctx->R_or_halfN,
                             ctx->wild_frac, &rng, 0, &loc_rst, 0);
        }
    }

    if (dp_n > 0) {
        pthread_mutex_lock(&ctx->mu);
        for (int d = 0; d < dp_n && !atomic_load_explicit(&ctx->found, memory_order_relaxed); d++) {
            dp_slot_t ex;
            if (dp_table_put(&ctx->dpt, dp_buf[d].k0, dp_buf[d].k1,
                             dp_buf[d].u_code, dp_buf[d].a1, dp_buf[d].a2, &ex)) {
                u256_t xrec;
                if (try_resolve_collision(&ex, dp_buf[d].u_code, dp_buf[d].a1, dp_buf[d].a2,
                                          &ctx->ktbl->G, &ctx->Q, ctx->mode, &xrec)) {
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
    u256_t   x_found;
    uint64_t total_ops;
    uint64_t walk_ops;
    uint64_t la_ops;
    uint64_t rst_ops;
    uint64_t dps;
    double   wall_secs;
} k1_solve_stats_t;

static int run_single_solve_ex(const k1_tables_t *ktbl, solver_mode_t mode, int bits, int64_t radius_opt,
                               ec_pt_t Q, int n_threads, int batch_size, int dp_bits_opt,
                               int L_opt, double wild_frac_opt, uint64_t salt, const char *ckpt_path,
                               int quiet, k1_solve_stats_t *stats_out) {
    int64_t R_or_halfN;
    double N_est;
    if (mode_is_2d(mode)) {
        R_or_halfN = (radius_opt > 0) ? radius_opt : glv_radius_for_bits(bits);
        N_est = glv_ball_size_est(R_or_halfN);
    } else {
        R_or_halfN = 1LL << (bits - 1);
        N_est = ldexp(1.0, bits);
    }
    double sqrtN = sqrt(N_est);

    int L = L_opt;
    if (L <= 0) {
        L = (mode == MODE_GR_1D || mode == MODE_GS2D_W1 || mode == MODE_GS2D_W2 || mode == MODE_D6_WILD) ? 256 : 64;
    }
    double wild_frac = wild_frac_opt;
    if (wild_frac <= 0.0) {
        if (mode == MODE_D6_2D) wild_frac = (L == 256) ? 0.10 : 0.25;
        else if (mode == MODE_D6_WILD) wild_frac = 0.80;
        else if (mode == MODE_GR_1D) wild_frac = 0.08;
        else if (mode == MODE_GR_1D_CLASSIC) wild_frac = 0.25;
        else if (mode == MODE_GS2D_W1 || mode == MODE_GS2D_W2) wild_frac = 0.10;
        else wild_frac = 0.0;
    }

    uint32_t dp_bits;
    if (dp_bits_opt > 0) {
        dp_bits = (uint32_t)dp_bits_opt;
    } else {
        /* Exact closed-form optimum minimizing (c_rst * c * sqrtN / T) + W * T */
        double W_tot = (double)(n_threads * batch_size);
        double c_algo = mode_is_2d(mode) ? 0.75 : 1.25;
        double c_rst = (mode == MODE_VOW_1D) ? 0.5 : 5.0;
        double t_opt = sqrt((c_rst * c_algo * sqrtN) / fmax(1.0, W_tot));
        double t_cap = (0.08 * c_algo * sqrtN) / fmax(1.0, W_tot);
        if (t_opt > t_cap && t_cap >= 16.0) t_opt = t_cap;
        int db = (t_opt > 1.0) ? (int)llround(log2(t_opt)) : 4;
        if (db < 4) db = 4;
        if (db > 24) db = 24;
        dp_bits = (uint32_t)db;
    }

    step_table_t st;
    build_step_table(&st, ktbl, mode, L, R_or_halfN, dp_bits, n_threads * batch_size, salt);

    solve_ctx_t ctx;
    memset(&ctx, 0, sizeof(ctx));
    ctx.ktbl = ktbl;
    ctx.st = &st;
    ctx.Q = Q;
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
    dp_table_init(&ctx.dpt, 16384);
    ctx.last_ckpt_ns = wall_ns();

    uint64_t prev_ops = 0;
    if (ckpt_path) {
        size_t ld = dp_load_checkpoint(ckpt_path, mode, dp_bits, salt, R_or_halfN, Q, &prev_ops, &ctx.dpt);
        if (ld > 0 && !quiet) printf("[ckpt] Resumed %zu DPs (prev_ops=%llu) from %s\n",
                                     ld, (unsigned long long)prev_ops, ckpt_path);
    }

    uint64_t t0 = wall_ns();
    pthread_t *ths = (pthread_t *)malloc((size_t)n_threads * sizeof(pthread_t));
    worker_arg_t *wargs = (worker_arg_t *)malloc((size_t)n_threads * sizeof(worker_arg_t));
    for (int i = 0; i < n_threads; i++) {
        wargs[i].ctx = &ctx;
        wargs[i].tid = i;
        pthread_create(&ths[i], NULL, solver_worker, &wargs[i]);
    }
    for (int i = 0; i < n_threads; i++) pthread_join(ths[i], NULL);
    double sec = (double)(wall_ns() - t0) * 1e-9;

    uint64_t wops = atomic_load(&ctx.tot_walk_ops);
    uint64_t laops = atomic_load(&ctx.tot_la_ops);
    uint64_t rstops = atomic_load(&ctx.tot_rst_ops);
    uint64_t tot = prev_ops + wops + laops + rstops;
    uint64_t cyc = atomic_load(&ctx.tot_cycles);
    uint64_t cycw = atomic_load(&ctx.tot_cyc_waste);
    uint64_t dps = atomic_load(&ctx.tot_dps);

    assert(atomic_load(&ctx.found) == 1);
    /* Independent verification: [x_found]G == Q */
    ec_pt_t verify = ec_mul_u256(&ktbl->G, &ctx.x_found);
    assert(!verify.inf && u256_eq(&verify.x, &Q.x) && u256_eq(&verify.y, &Q.y));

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
        char hex[65];
        u256_to_hex(&ctx.x_found, hex);
        printf("[SOLVED cpu:%s] bits=%d (sqrtN=%.1f) W=%d dp=%u L=%d wf=%.2f | ops=%llu (%.4f*sqrtN) | "
               "walk=%.4f LA=+%.2f%% rst=+%.2f%% cyc=%llu(%.2f%%) DPs=%llu | %.3fs (%.3f Mops/s)\n"
               "  verified x = 0x%s\n",
               mode_name(mode), bits, sqrtN, n_threads * batch_size, dp_bits, L, wild_frac,
               (unsigned long long)tot, (double)tot / sqrtN,
               (double)wops / sqrtN,
               100.0 * (double)laops / fmax(1.0, (double)wops),
               100.0 * (double)rstops / fmax(1.0, (double)wops),
               (unsigned long long)cyc, 100.0 * (double)cycw / fmax(1.0, (double)wops),
               (unsigned long long)dps, sec, (double)tot / (fmax(sec, 1e-9) * 1e6), hex);
    }

    if (ckpt_path) {
        dp_save_checkpoint(ckpt_path, mode, dp_bits, salt, R_or_halfN, Q, tot, &ctx.dpt);
    }

    free(ths); free(wargs);
    dp_table_free(&ctx.dpt);
    pthread_mutex_destroy(&ctx.mu);
    return 1;
}

#ifndef D6_KANGAROO_NO_MAIN
static int run_single_solve(const k1_tables_t *ktbl, solver_mode_t mode, int bits, int64_t radius_opt,
                            ec_pt_t Q, int n_threads, int batch_size, int dp_bits_opt,
                            int L_opt, double wild_frac_opt, uint64_t salt, const char *ckpt_path,
                            u256_t *x_out, uint64_t *tot_ops_out, double *wall_s_out) {
    k1_solve_stats_t st;
    int ok = run_single_solve_ex(ktbl, mode, bits, radius_opt, Q, n_threads, batch_size, dp_bits_opt,
                                 L_opt, wild_frac_opt, salt, ckpt_path, 0, &st);
    if (x_out) *x_out = st.x_found;
    if (tot_ops_out) *tot_ops_out = st.total_ops;
    if (wall_s_out) *wall_s_out = st.wall_secs;
    return ok;
}

/* ======================== Multi-Trial Statistical Benchmark on Real 256-Bit secp256k1 ======================== */

typedef struct {
    const k1_tables_t  *ktbl;
    const step_table_t *st;
    solver_mode_t       mode;
    int                 bits;
    int64_t             R_or_halfN;
    double              sqrtN;
    double              wild_frac;
    uint32_t            dp_bits;
    int                 ntrials;
    int                 n_threads;
    _Atomic int         next_trial;
    double             *ratios;
    uint64_t           *w_ops;
    uint64_t           *la_ops;
    uint64_t           *rst_ops;
    uint64_t           *cyc_cnt;
    uint64_t           *cyc_w;
    uint64_t           *dp_cnt;
    uint64_t            base_seed;
} bench_ctx_t;

static int cmp_dbl(const void *a, const void *b) {
    double x = *(const double *)a, y = *(const double *)b;
    return (x > y) - (x < y);
}

/* Each thread runs a batch of trials concurrently (Montgomery-batched across active trials!) */
static void *bench_worker(void *arg) {
    bench_ctx_t *bc = (bench_ctx_t *)arg;
#ifdef __APPLE__
    (void)pthread_set_qos_class_self_np(QOS_CLASS_USER_INITIATED, 0);
#endif
    const int CHUNK = 16; /* 16 trials x 2 walks = 32 walks batched per thread */
    const int Lmask = bc->st->L - 1;
    const int sym_w = mode_sym_w(bc->mode);
    const int is_vow = (bc->mode == MODE_VOW_1D);
    const int wild_only = (bc->mode == MODE_D6_WILD);
    const uint64_t dp_mask = (1ULL << bc->dp_bits) - 1ULL;
    const uint32_t max_len = (1U << bc->dp_bits) * 32U;

    walk_t W[32];
    ec_pt_t Qs[16], bA[32], bB[32], bO[32], laA[32], laB[32], laO[32];
    u256_t sec_x[16], dx_buf[32], pref_buf[32];
    uint64_t salt[16], ow[16], ola[16], orst[16], ocyc[16], ocycw[16], odp[16];
    int tidx[16], solved[16], mt[32], mw[32], si_arr[32], cj_arr[32], cn_arr[32], la_idx[32];
    dp_table_t tabs[16];
    rng_t trng[16];
    int idx_buf[32], rst_list[32];
    ec_pt_t Q_walk[32];
    rng_t rng_walk[32];
    uint64_t rst_walk[32];

    while (1) {
        int active = 0;
        for (int c = 0; c < CHUNK; c++) {
            int t = atomic_fetch_add(&bc->next_trial, 1);
            if (t >= bc->ntrials) break;
            tidx[active] = t;
            solved[active] = 0;
            ow[active] = ola[active] = orst[active] = ocyc[active] = ocycw[active] = odp[active] = 0;
            rng_init(&trng[active], bc->base_seed ^ ((uint64_t)(t + 1) * 0xD1B54A32D192ED03ULL));
            salt[active] = rng_next(&trng[active]);
            dp_table_init(&tabs[active], 1024);

            if (mode_is_2d(bc->mode)) {
                int64_t sk1, sk2;
                sample_glv_ball(&trng[active], bc->R_or_halfN, &sk1, &sk2);
                Qs[active] = k1_fast_mul_2d(bc->ktbl, sk1, sk2, NULL);
                sec_x[active] = sc_from_glv(sk1, sk2);
            } else {
                int64_t M = bc->R_or_halfN;
                int64_t sy = (int64_t)(rng_next(&trng[active]) % (uint64_t)(2 * M)) - M;
                Qs[active] = k1_fast_mul_1d(bc->ktbl, sy, NULL);
                sec_x[active] = sc_from_i64(sy);
            }
            for (int w = 0; w < 2; w++) {
                int k = active * 2 + w;
                int is_wild = wild_only ? 1 : (w == 1);
                seed_walk(&W[k], bc->ktbl, &Qs[active], bc->mode, bc->R_or_halfN,
                          bc->wild_frac, is_wild, &trng[active], &orst[active]);
            }
            active++;
        }
        if (active == 0) break;

        int rem = active;
        while (rem > 0) {
            int m = 0;
            for (int c = 0; c < active; c++) {
                if (solved[c]) continue;
                for (int w = 0; w < 2; w++) {
                    int k = c * 2 + w;
                    int si = (int)(mix64_ptx(&W[k].pt.x, salt[c]) & (uint64_t)Lmask);
                    si_arr[m] = si;
                    bA[m] = W[k].pt;
                    bB[m] = bc->st->pts[si];
                    mt[m] = c;
                    mw[m] = w;
                    m++;
                }
            }
            ec_batch_add(bO, bA, bB, m, dx_buf, pref_buf, idx_buf);

            int nla = 0;
            for (int i = 0; i < m; i++) {
                int c = mt[i], k = c * 2 + mw[i];
                cj_arr[i] = 0; cn_arr[i] = 0;
                if (!bO[i].inf) {
                    if (sym_w == 2) cn_arr[i] = ec_canon_w2(&bO[i]);
                    else if (sym_w == 6) cj_arr[i] = ec_canon_w6(&bO[i], &cn_arr[i]);
                }
                if (sym_w > 1 && cj_arr[i] == 0 && cn_arr[i] == 1) {
                    int si = si_arr[i];
                    if ((int)(mix64_ptx(&bO[i].x, salt[c]) & (uint64_t)Lmask) == si) {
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
                ec_batch_add(laO, laA, laB, nla, dx_buf, pref_buf, idx_buf);
                for (int r = 0; r < nla; r++) {
                    int i = la_idx[r];
                    bO[i] = laO[r];
                    cj_arr[i] = 0; cn_arr[i] = 0;
                    if (!bO[i].inf) {
                        if (sym_w == 2) cn_arr[i] = ec_canon_w2(&bO[i]);
                        else if (sym_w == 6) cj_arr[i] = ec_canon_w6(&bO[i], &cn_arr[i]);
                    }
                }
            }

            int nr_cnt = 0;
            for (int i = 0; i < m; i++) {
                int c = mt[i], w = mw[i];
                if (solved[c]) continue;
                int k = c * 2 + w;
                int si = si_arr[i];
                W[k].pt = bO[i];
                W[k].a1 += bc->st->s1[si];
                W[k].a2 += bc->st->s2[si];
                if (sym_w == 2 && cn_arr[i]) {
                    W[k].u_code = eis_unit_mul(W[k].u_code, 0, 1);
                    W[k].a1 = -W[k].a1; W[k].a2 = -W[k].a2;
                } else if (sym_w == 6) {
                    W[k].u_code = eis_unit_mul(W[k].u_code, cj_arr[i], cn_arr[i]);
                    eis_mul_unit_i64(&W[k].a1, &W[k].a2, cj_arr[i], cn_arr[i]);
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

                if (!nr && (mix64_ptx(&W[k].pt.x, salt[c] ^ 0xA5A5A5A5A5A5A5A5ULL) & dp_mask) == 0) {
                    odp[c]++;
                    uint64_t k0 = W[k].pt.x.v[0];
                    uint64_t k1 = W[k].pt.x.v[1];
                    if (sym_w == 1) k1 ^= ((W[k].pt.y.v[0] & 1ULL) << 63);
                    dp_slot_t ex;
                    if (dp_table_put(&tabs[c], k0, k1, W[k].u_code, W[k].a1, W[k].a2, &ex)) {
                        u256_t xrec;
                        if (try_resolve_collision(&ex, W[k].u_code, W[k].a1, W[k].a2,
                                                  &bc->ktbl->G, &Qs[c], bc->mode, &xrec)) {
                            assert(u256_eq(&xrec, &sec_x[c]));
                            solved[c] = 1;
                            rem--;
                        }
                    }
                    if (!is_vow && !solved[c]) nr = 1;
                }

                if (nr && !solved[c]) {
                    Q_walk[k] = Qs[c];
                    rng_init(&rng_walk[k], rng_next(&trng[c]));
                    rst_walk[k] = 0;
                    rst_list[nr_cnt++] = k;
                }
            }
            if (nr_cnt > 0) {
                seed_walks_batch(W, rst_list, nr_cnt, bc->ktbl, Q_walk, 1, bc->mode, bc->R_or_halfN,
                                 bc->wild_frac, rng_walk, 1, rst_walk, 1);
                for (int r = 0; r < nr_cnt; r++) {
                    int k = rst_list[r], c = k / 2;
                    orst[c] += rst_walk[k];
                }
            }
        }

        for (int c = 0; c < active; c++) {
            int t = tidx[c];
            uint64_t tot = ow[c] + ola[c] + orst[c];
            bc->ratios[t] = (double)tot / bc->sqrtN;
            bc->w_ops[t] = ow[c];
            bc->la_ops[t] = ola[c];
            bc->rst_ops[t] = orst[c];
            bc->cyc_cnt[t] = ocyc[c];
            bc->cyc_w[t] = ocycw[c];
            bc->dp_cnt[t] = odp[c];
            dp_table_free(&tabs[c]);
        }
    }
    return NULL;
}

static void run_bench_trials(const k1_tables_t *ktbl, solver_mode_t mode, int bits,
                             int ntrials, int n_threads, int L_opt, double wf_opt, int dp_bits_opt,
                             uint64_t seed) {
    int64_t R_or_halfN = mode_is_2d(mode) ? glv_radius_for_bits(bits) : (1LL << (bits - 1));
    double N_est = mode_is_2d(mode) ? glv_ball_size_est(R_or_halfN) : ldexp(1.0, bits);
    double sqrtN = sqrt(N_est);

    int L = (L_opt > 0) ? L_opt
          : ((mode == MODE_GR_1D || mode == MODE_GS2D_W1 || mode == MODE_GS2D_W2 || mode == MODE_D6_WILD) ? 256 : 64);
    double wf = wf_opt;
    if (wf <= 0.0) {
        if (mode == MODE_D6_2D) wf = (L == 256) ? 0.10 : 0.25;
        else if (mode == MODE_D6_WILD) wf = 0.80;
        else if (mode == MODE_GR_1D) wf = 0.08;
        else if (mode == MODE_GR_1D_CLASSIC) wf = 0.25;
        else wf = 0.10;
    }
    uint32_t dp_bits = (dp_bits_opt > 0) ? (uint32_t)dp_bits_opt
                     : (uint32_t)((bits / 2 >= 9) ? (bits / 2 - 9) : 5);
    if (mode == MODE_VOW_1D && dp_bits_opt <= 0) dp_bits = (uint32_t)((bits / 2 >= 8) ? (bits / 2 - 8) : 5);

    step_table_t st;
    build_step_table(&st, ktbl, mode, L, R_or_halfN, dp_bits, 2, seed);

    bench_ctx_t bc;
    memset(&bc, 0, sizeof(bc));
    bc.ktbl = ktbl; bc.st = &st; bc.mode = mode; bc.bits = bits;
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

    uint64_t t0 = wall_ns();
    pthread_t *ths = (pthread_t *)malloc((size_t)n_threads * sizeof(pthread_t));
    for (int i = 0; i < n_threads; i++) pthread_create(&ths[i], NULL, bench_worker, &bc);
    for (int i = 0; i < n_threads; i++) pthread_join(ths[i], NULL);
    double sec = (double)(wall_ns() - t0) * 1e-9;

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
    qsort(bc.ratios, (size_t)ntrials, sizeof(double), cmp_dbl);
    double med = bc.ratios[ntrials / 2];
    double tot_ops = (double)(tw + tla + tr);

    printf("  %-14s (b=%2d L=%3d wf=%.2f dp=%2u n=%3d) | tot=%.4f±%.4f (med %.4f) | walk=%.4f | "
           "LA=+%.2f%% rst=+%.2f%% cyc=%llu(%.2f%%) DP=%.0f | %.2fs (%.2f Mops/s)\n",
           mode_name(mode), bits, L, wf, dp_bits, ntrials, mean, ci, med,
           (double)tw / (ntrials * sqrtN),
           100.0 * (double)tla / fmax(1.0, (double)tw),
           100.0 * (double)tr / fmax(1.0, (double)tw),
           (unsigned long long)tc, 100.0 * (double)tcw / fmax(1.0, (double)tw),
           (double)tdp / ntrials,
           sec, tot_ops / (sec * 1e6));

    free(ths); free(bc.ratios); free(bc.w_ops); free(bc.la_ops);
    free(bc.rst_ops); free(bc.cyc_cnt); free(bc.cyc_w); free(bc.dp_cnt);
}

/* ======================== Real 256-Bit Single-Step Microbenchmark ======================== */

static void run_microbench(const k1_tables_t *ktbl) {
    const int B = 256;
    const int ITERS = 800; /* 204,800 steps per mode */
    ec_pt_t A[256], S[64], O[256], Bstep[256];
    u256_t dx_buf[256], pref_buf[256];
    int idx_buf[256];

    rng_t rng; rng_init(&rng, 0xCAFEBABE12345678ULL);
    for (int i = 0; i < 64; i++) S[i] = k1_fast_mul_1d(ktbl, 1000 + i * 7919, NULL);
    for (int i = 0; i < B; i++) A[i] = k1_fast_mul_1d(ktbl, 500000 + i * 104729, NULL);

    printf("\n=== Real 256-Bit secp256k1 Single-Thread CPU Step Microbenchmark (B=%d, %d ops, CLOCK_THREAD_CPUTIME_ID) ===\n",
           B, B * ITERS);
    const char *names[4] = {
        "secp256k1 w=1 (raw batch add)",
        "secp256k1 w=2 (y-parity canon)",
        "secp256k1 w_K=6 (1-M_p -(x+bx) opt)",
        "secp256k1 w_K=6 (naive 2-M_p)"
    };
    double ns_base = 0.0;
    volatile uint64_t sink = 0;

    for (int m = 0; m < 4; m++) {
        ec_pt_t P[256];
        memcpy(P, A, sizeof(P));
        /* Warmup */
        for (int it = 0; it < 20; it++) {
            for (int i = 0; i < B; i++) Bstep[i] = S[P[i].x.v[0] & 63];
            ec_batch_add(O, P, Bstep, B, dx_buf, pref_buf, idx_buf);
            memcpy(P, O, sizeof(P));
        }
        uint64_t t0 = thread_cpu_ns();
        for (int it = 0; it < ITERS; it++) {
            for (int i = 0; i < B; i++) Bstep[i] = S[P[i].x.v[0] & 63];
            ec_batch_add(O, P, Bstep, B, dx_buf, pref_buf, idx_buf);
            if (m == 1) {
                for (int i = 0; i < B; i++) ec_canon_w2(&O[i]);
            } else if (m == 2) {
                for (int i = 0; i < B; i++) { int neg; ec_canon_w6(&O[i], &neg); }
            } else if (m == 3) {
                for (int i = 0; i < B; i++) { int neg; ec_canon_w6_naive2m(&O[i], &neg); }
            }
            memcpy(P, O, sizeof(P));
        }
        uint64_t dt = thread_cpu_ns() - t0;
        sink ^= P[0].x.v[0];
        double ns_per = (double)dt / (double)(B * ITERS);
        if (m == 0) ns_base = ns_per;
        printf("  %-38s | %7.2f ns/step (%6.3f Mops/s/core) | %.4fx\n",
               names[m], ns_per, 1000.0 / ns_per, ns_per / ns_base);
    }
    (void)sink;
}

/* ======================== Self-Test Suite ======================== */

static void run_self_test(const k1_tables_t *ktbl, int n_threads) {
    printf("=== Running secp256k1 Algebraic & Multi-Mode Solver Self-Test ===\n");
    secp256k1_assert_invariants();
    printf("  [PASS] secp256k1 curve, order [r]G=O, GLV phi(G)=[lambda]G, 1-M_p D_6 canon, Fermat inv\n");

    rng_t rng; rng_init(&rng, 0x2026121100000001ULL);
    solver_mode_t modes[5] = { MODE_D6_2D, MODE_D6_WILD, MODE_GR_1D, MODE_VOW_1D, MODE_GS2D_W2 };
    for (int i = 0; i < 5; i++) {
        solver_mode_t m = modes[i];
        int bits = 24;
        ec_pt_t Q;
        u256_t x_true, x_rec;
        if (mode_is_2d(m)) {
            int64_t R = glv_radius_for_bits(bits);
            int64_t sk1, sk2;
            sample_glv_ball(&rng, R, &sk1, &sk2);
            Q = k1_fast_mul_2d(ktbl, sk1, sk2, NULL);
            x_true = sc_from_glv(sk1, sk2);
        } else {
            int64_t M = 1LL << (bits - 1);
            int64_t sy = (int64_t)(rng_next(&rng) % (uint64_t)(2 * M)) - M;
            Q = k1_fast_mul_1d(ktbl, sy, NULL);
            x_true = sc_from_i64(sy);
        }
        run_single_solve(ktbl, m, bits, 0, Q, n_threads, 32, 4, 0, 0.0, 0x100 + (uint64_t)i, NULL, &x_rec, NULL, NULL);
        assert(u256_eq(&x_rec, &x_true));
    }
    printf("  [PASS] All 5 solver modes recovered exact verified 256-bit secp256k1 keys!\n");
}
#endif /* D6_KANGAROO_NO_MAIN */

/* ======================== FFI Entrypoints (for rust-bridge) ======================== */

#ifdef D6_KANGAROO_FFI

static pthread_once_t g_k1_ffi_once = PTHREAD_ONCE_INIT;
static k1_tables_t g_k1_ffi_tbl;

static void k1_ffi_init_once(void) {
    secp256k1_assert_invariants();
    k1_tables_init(&g_k1_ffi_tbl);
}

static int k1_ffi_solve_common(
    solver_mode_t mode,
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
    if (bits < 8 || bits > 62) {
        snprintf(out->err_msg, sizeof(out->err_msg), "bits must be in [8, 62] (got %d)", bits);
        return 0;
    }
    if (n_threads < 1) n_threads = 1;
    if (batch_size < 1) batch_size = 64;

    u256_t qx, qy;
    if (!u256_parse_hex(qx_hex, &qx) || !u256_parse_hex(qy_hex, &qy)) {
        snprintf(out->err_msg, sizeof(out->err_msg), "invalid secp256k1 qx_hex or qy_hex");
        return 0;
    }
    if (u256_cmp(&qx, &K1_P) >= 0 || u256_cmp(&qy, &K1_P) >= 0) {
        snprintf(out->err_msg, sizeof(out->err_msg), "target coordinates exceed secp256k1 prime p");
        return 0;
    }
    ec_pt_t Q = { qx, qy, 0 };
    if (!ec_on_curve(&Q)) {
        snprintf(out->err_msg, sizeof(out->err_msg), "target point Q is not on secp256k1");
        return 0;
    }

    pthread_once(&g_k1_ffi_once, k1_ffi_init_once);

    k1_solve_stats_t st;
    run_single_solve_ex(&g_k1_ffi_tbl, mode, bits, radius_opt, Q, n_threads, batch_size, dp_bits_opt,
                        L_opt, wild_frac_opt, seed ? seed : 0x20261211ULL, NULL, quiet, &st);

    out->ok = 1;
    u256_to_hex(&st.x_found, out->scalar_hex);
    out->total_ops = st.total_ops;
    out->walk_ops = st.walk_ops;
    out->la_ops = st.la_ops;
    out->rst_ops = st.rst_ops;
    out->dps = st.dps;
    out->wall_secs = st.wall_secs;
    return 1;
}

int d6_ffi_solve_d6_2d_secp256k1(
    const char *qx_hex, const char *qy_hex,
    int bits, int64_t radius_opt,
    int n_threads, int batch_size, int dp_bits_opt,
    int L_opt, double wild_frac_opt, uint64_t seed,
    int quiet, d6_ffi_result_t *out) {
    return k1_ffi_solve_common(MODE_D6_2D, qx_hex, qy_hex, bits, radius_opt,
                               n_threads, batch_size, dp_bits_opt, L_opt, wild_frac_opt,
                               seed, quiet, out);
}

int d6_ffi_solve_gr_1d_secp256k1(
    const char *qx_hex, const char *qy_hex,
    int bits,
    int n_threads, int batch_size, int dp_bits_opt,
    int L_opt, double wild_frac_opt, uint64_t seed,
    int quiet, d6_ffi_result_t *out) {
    return k1_ffi_solve_common(MODE_GR_1D, qx_hex, qy_hex, bits, 0,
                               n_threads, batch_size, dp_bits_opt, L_opt, wild_frac_opt,
                               seed, quiet, out);
}

#endif /* D6_KANGAROO_FFI */

/* ======================== CLI Entrypoint ======================== */

#ifndef D6_KANGAROO_NO_MAIN

static void print_usage(const char *prog) {
    printf("Usage: %s [options]\n"
           "  --self-test                   Verify secp256k1 algebraic invariants & all 5 modes\n"
           "  --microbench                  Single-thread 256-bit step latency (w=1, w=2, w_K=6)\n"
           "  --bench-trials <N>            Run N independent salted trials on real 256-bit secp256k1\n"
           "  --solve                       Solve a single target (--random-target or --qx/--qy)\n"
           "  --mode <M>                    d6-2d | d6-wild | gr-1d | gr-1d-classic | vow-1d | gs2d-w1 | gs2d-w2\n"
           "  --bits <B>                    Search space log2(N) (default 32)\n"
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
    int do_self_test = 0, do_microbench = 0, do_solve = 0, bench_trials = 0;
    int random_target = 0, has_q = 0;
    solver_mode_t mode = MODE_D6_2D;
    int bits = 32, n_threads = 4, batch_size = 128, dp_bits = 0, L_opt = 0;
    int64_t radius_opt = 0;
    double wild_frac = 0.0;
    uint64_t seed = 0x20261211ULL;
    const char *ckpt_path = NULL;
    u256_t qx = U256_ZERO, qy = U256_ZERO;

    for (int i = 1; i < argc; i++) {
        if (strcmp(argv[i], "--self-test") == 0) do_self_test = 1;
        else if (strcmp(argv[i], "--microbench") == 0) do_microbench = 1;
        else if (strcmp(argv[i], "--solve") == 0) do_solve = 1;
        else if (strcmp(argv[i], "--random-target") == 0) random_target = 1;
        else if (strcmp(argv[i], "--bench-trials") == 0 && i + 1 < argc) bench_trials = atoi(argv[++i]);
        else if (strcmp(argv[i], "--mode") == 0 && i + 1 < argc) {
            if (!parse_mode(argv[++i], &mode)) { fprintf(stderr, "Unknown mode: %s\n", argv[i]); return 1; }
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
        else if (strcmp(argv[i], "--qx") == 0 && i + 1 < argc) { assert(u256_parse_hex(argv[++i], &qx)); has_q |= 1; }
        else if (strcmp(argv[i], "--qy") == 0 && i + 1 < argc) { assert(u256_parse_hex(argv[++i], &qy)); has_q |= 2; }
        else { print_usage(argv[0]); return 1; }
    }

    if (!do_self_test && !do_microbench && !do_solve && bench_trials == 0) {
        print_usage(argv[0]);
        return 0;
    }

    static k1_tables_t ktbl;
    k1_tables_init(&ktbl);

    if (do_self_test) run_self_test(&ktbl, n_threads);
    if (do_microbench) run_microbench(&ktbl);

    if (bench_trials > 0) {
        secp256k1_assert_invariants();
        run_bench_trials(&ktbl, mode, bits, bench_trials, n_threads, L_opt, wild_frac, dp_bits, seed);
    }

    if (do_solve) {
        secp256k1_assert_invariants();
        ec_pt_t Q;
        u256_t x_expected = U256_ZERO;
        if (has_q == 3) {
            Q = (ec_pt_t){ qx, qy, 0 };
            assert(ec_on_curve(&Q));
        } else if (random_target) {
            rng_t rng; rng_init(&rng, seed ^ 0x7A12E70000000001ULL);
            if (mode_is_2d(mode)) {
                int64_t R = (radius_opt > 0) ? radius_opt : glv_radius_for_bits(bits);
                int64_t sk1, sk2;
                sample_glv_ball(&rng, R, &sk1, &sk2);
                Q = k1_fast_mul_2d(&ktbl, sk1, sk2, NULL);
                x_expected = sc_from_glv(sk1, sk2);
            } else {
                int64_t M = 1LL << (bits - 1);
                int64_t sy = (int64_t)(rng_next(&rng) % (uint64_t)(2 * M)) - M;
                Q = k1_fast_mul_1d(&ktbl, sy, NULL);
                x_expected = sc_from_i64(sy);
            }
        } else {
            fprintf(stderr, "Specify either --qx/--qy or --random-target with --solve\n");
            return 1;
        }
        u256_t x_rec;
        run_single_solve(&ktbl, mode, bits, radius_opt, Q, n_threads, batch_size, dp_bits,
                         L_opt, wild_frac, seed, ckpt_path, &x_rec, NULL, NULL);
        if (random_target) assert(u256_eq(&x_rec, &x_expected));
    }
    return 0;
}

#endif /* D6_KANGAROO_NO_MAIN */
