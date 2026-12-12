/*
 * mont_multi.h: Multi-Precision CIOS Montgomery Field/Scalar Arithmetic (up to 384 bits),
 * General Short Weierstrass Elliptic Curves (a != 0 and j = 0 GLV), 1-M_p D_6 Canonicalization,
 * Deterministic Miller-Rabin Primality Asserts, and Verified Built-In Named Curve Registry.
 *
 * Supported limb widths (dispatched cleanly at runtime to unrolled CIOS paths):
 *   2x64 (up to 128-bit: secp112r1, secp128r1)
 *   3x64 (up to 192-bit: secp160r1 / p160)
 *   4x64 (up to 256-bit: secp256k1, bn254, pallas, vesta, grumpkin, p256)
 *   5x64 (up to 320-bit: custom curves)
 *   6x64 (up to 384-bit: bls12-381 G1, P-384, custom curves)
 */
#ifndef MONT_MULTI_H
#define MONT_MULTI_H

#include <stdint.h>
#include <stddef.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <math.h>
#include <assert.h>

typedef unsigned __int128 u128_t;
typedef __int128 i128_t;

#define MONT_MAX_LIMBS 6

typedef struct {
    uint64_t v[MONT_MAX_LIMBS];
} u384_t;

typedef struct {
    u384_t   mod;
    int      nlimbs;
    int      bits;
    uint64_t inv64;   /* -mod^{-1} mod 2^64 */
    u384_t   r1;      /* R mod mod (Montgomery 1) */
    u384_t   r2;      /* R^2 mod mod (for to_mont) */
    u384_t   r3;      /* R^3 mod mod (for binary mont_inv) */
} mont_ctx_t;

typedef struct {
    u384_t x;
    u384_t y;
    int    inf;
} ec_gpt_t;

typedef struct {
    char       name[32];
    mont_ctx_t fp;          /* Base field F_p */
    mont_ctx_t fr;          /* Prime subgroup scalar field F_r */
    u384_t     a_std;
    u384_t     b_std;
    u384_t     a_m;         /* a in Montgomery domain */
    u384_t     b_m;         /* b in Montgomery domain */
    u384_t     gx_std;
    u384_t     gy_std;
    ec_gpt_t   G_m;         /* Generator G in Montgomery domain */
    int        has_glv;     /* 1 iff j = 0 (a = 0) with verified (beta, lambda) */
    u384_t     beta_std;
    u384_t     beta_m;
    u384_t     beta2_m;
    u384_t     lambda_std;
    u384_t     lambda_m;    /* lambda in F_r Montgomery domain */
    int        coord_bytes;
    int        scalar_bytes;
} ec_curve_t;

static const u384_t U384_ZERO = {{ 0, 0, 0, 0, 0, 0 }};
static const u384_t U384_ONE  = {{ 1, 0, 0, 0, 0, 0 }};

/* ======================== Basic u384 Helpers ======================== */

static inline int u384_is_zero(const u384_t *a) {
    return (a->v[0] | a->v[1] | a->v[2] | a->v[3] | a->v[4] | a->v[5]) == 0ULL;
}

static inline int u384_is_one(const u384_t *a) {
    return (a->v[0] == 1ULL) &&
           ((a->v[1] | a->v[2] | a->v[3] | a->v[4] | a->v[5]) == 0ULL);
}

static inline int u384_eq(const u384_t *a, const u384_t *b) {
    return ((a->v[0] ^ b->v[0]) | (a->v[1] ^ b->v[1]) |
            (a->v[2] ^ b->v[2]) | (a->v[3] ^ b->v[3]) |
            (a->v[4] ^ b->v[4]) | (a->v[5] ^ b->v[5])) == 0ULL;
}

static inline int u384_cmp_n(const u384_t *a, const u384_t *b, int n) {
    for (int i = n - 1; i >= 0; i--) {
        if (a->v[i] != b->v[i]) return (a->v[i] < b->v[i]) ? -1 : 1;
    }
    return 0;
}

static inline int u384_cmp(const u384_t *a, const u384_t *b) {
    return u384_cmp_n(a, b, MONT_MAX_LIMBS);
}

static inline u384_t u384_from_u64(uint64_t x) {
    u384_t r = {{ x, 0, 0, 0, 0, 0 }};
    return r;
}

static inline int u384_bitlen(const u384_t *a) {
    for (int i = MONT_MAX_LIMBS - 1; i >= 0; i--) {
        if (a->v[i] != 0ULL) {
            return i * 64 + (64 - __builtin_clzll(a->v[i]));
        }
    }
    return 0;
}

static inline uint64_t u384_add_raw_n(u384_t *r, const u384_t *a, const u384_t *b, int n) {
    u128_t c = 0;
    for (int i = 0; i < n; i++) {
        c += (u128_t)a->v[i] + b->v[i];
        r->v[i] = (uint64_t)c;
        c >>= 64;
    }
    for (int i = n; i < MONT_MAX_LIMBS; i++) r->v[i] = 0;
    return (uint64_t)c;
}

static inline uint64_t u384_sub_raw_n(u384_t *r, const u384_t *a, const u384_t *b, int n) {
    u128_t bw = 0;
    for (int i = 0; i < n; i++) {
        u128_t ai = a->v[i];
        u128_t bi = (u128_t)b->v[i] + bw;
        r->v[i] = (uint64_t)(ai - bi);
        bw = (ai < bi);
    }
    for (int i = n; i < MONT_MAX_LIMBS; i++) r->v[i] = 0;
    return (uint64_t)bw;
}

static inline void u384_shr1_n(u384_t *a, int n) {
    for (int i = 0; i < n - 1; i++) {
        a->v[i] = (a->v[i] >> 1) | (a->v[i + 1] << 63);
    }
    a->v[n - 1] >>= 1;
}

static inline void u384_shr1_carry_n(u384_t *a, uint64_t carry, int n) {
    for (int i = 0; i < n - 1; i++) {
        a->v[i] = (a->v[i] >> 1) | (a->v[i + 1] << 63);
    }
    a->v[n - 1] = (a->v[n - 1] >> 1) | (carry << 63);
}

static inline uint64_t u384_mod_u64(const u384_t *a, uint64_t d) {
    u128_t rem = 0;
    for (int i = MONT_MAX_LIMBS - 1; i >= 0; i--) {
        rem = ((rem << 64) | a->v[i]) % d;
    }
    return (uint64_t)rem;
}

static inline int u384_parse_hex(const char *s, u384_t *out) {
    if (!s) return 0;
    while (*s == ' ' || *s == '\t') s++;
    if (s[0] == '0' && (s[1] == 'x' || s[1] == 'X')) s += 2;
    u384_t r = U384_ZERO;
    int seen_any = 0;
    int sig_digits = 0;
    for (; *s; s++) {
        char c = *s;
        if (c == '_' || c == ' ') continue;
        uint32_t d;
        if (c >= '0' && c <= '9') d = (uint32_t)(c - '0');
        else if (c >= 'a' && c <= 'f') d = (uint32_t)(c - 'a' + 10);
        else if (c >= 'A' && c <= 'F') d = (uint32_t)(c - 'A' + 10);
        else return 0;
        seen_any = 1;
        if (sig_digits > 0 || d != 0) {
            if (++sig_digits > 96) return 0;
        }
        uint64_t carry = d;
        for (int i = 0; i < MONT_MAX_LIMBS; i++) {
            uint64_t next_c = r.v[i] >> 60;
            r.v[i] = (r.v[i] << 4) | carry;
            carry = next_c;
        }
    }
    *out = r;
    return seen_any;
}

static inline void u384_to_hex_bytes(const u384_t *a, int nbytes, char *out) {
    static const char HEX[] = "0123456789abcdef";
    if (nbytes < 1) nbytes = 1;
    if (nbytes > 48) nbytes = 48;
    for (int i = 0; i < nbytes; i++) {
        int byte_idx = nbytes - 1 - i;
        int limb = byte_idx / 8;
        int shift = (byte_idx % 8) * 8;
        uint8_t b = (limb < MONT_MAX_LIMBS) ? (uint8_t)((a->v[limb] >> shift) & 0xFFU) : 0U;
        out[2 * i]     = HEX[b >> 4];
        out[2 * i + 1] = HEX[b & 0x0F];
    }
    out[2 * nbytes] = '\0';
}

/* ======================== CIOS Montgomery Field Arithmetic ======================== */

static inline void mont_add(const mont_ctx_t *ctx, u384_t *r, const u384_t *a, const u384_t *b) {
    int n = ctx->nlimbs;
    if (u384_add_raw_n(r, a, b, n) || u384_cmp_n(r, &ctx->mod, n) >= 0) {
        u384_sub_raw_n(r, r, &ctx->mod, n);
    }
}

static inline void mont_sub(const mont_ctx_t *ctx, u384_t *r, const u384_t *a, const u384_t *b) {
    int n = ctx->nlimbs;
    if (u384_sub_raw_n(r, a, b, n)) {
        u384_add_raw_n(r, r, &ctx->mod, n);
    }
}

static inline void mont_neg(const mont_ctx_t *ctx, u384_t *r, const u384_t *a) {
    if (u384_is_zero(a)) *r = U384_ZERO;
    else u384_sub_raw_n(r, &ctx->mod, a, ctx->nlimbs);
}

/* Exact full-word CIOS Montgomery multiplication: res = a * b * R^{-1} mod m.
 * Handles arbitrary odd m < 2^{64*N} with ZERO spare-bit assumption and full aliasing safety. */
static inline void mont_mul_cios_n(const mont_ctx_t *ctx, u384_t *res,
                                   const u384_t *a, const u384_t *b, const int N) {
    uint64_t t[MONT_MAX_LIMBS + 2];
    for (int k = 0; k <= N + 1; k++) t[k] = 0;
    const uint64_t *m = ctx->mod.v;
    const uint64_t inv = ctx->inv64;

    for (int i = 0; i < N; i++) {
        uint64_t bi = b->v[i];
        uint64_t c = 0;
        for (int j = 0; j < N; j++) {
            u128_t tmp = (u128_t)a->v[j] * bi + t[j] + c;
            t[j] = (uint64_t)tmp;
            c = (uint64_t)(tmp >> 64);
        }
        u128_t hi = (u128_t)t[N] + c;
        t[N] = (uint64_t)hi;
        t[N + 1] = (uint64_t)(hi >> 64);

        uint64_t q = t[0] * inv;
        u128_t r0 = (u128_t)t[0] + (u128_t)q * m[0];
        c = (uint64_t)(r0 >> 64);
        for (int j = 1; j < N; j++) {
            u128_t tmp = (u128_t)t[j] + (u128_t)q * m[j] + c;
            t[j - 1] = (uint64_t)tmp;
            c = (uint64_t)(tmp >> 64);
        }
        u128_t top = (u128_t)t[N] + c;
        t[N - 1] = (uint64_t)top;
        t[N] = t[N + 1] + (uint64_t)(top >> 64);
    }

    int sub = (t[N] != 0ULL);
    if (!sub) {
        for (int i = N - 1; i >= 0; i--) {
            if (t[i] != m[i]) { sub = (t[i] > m[i]); break; }
            if (i == 0) sub = 1;
        }
    }
    if (sub) {
        u128_t bw = 0;
        for (int i = 0; i < N; i++) {
            u128_t ti = t[i];
            u128_t mi = (u128_t)m[i] + bw;
            res->v[i] = (uint64_t)(ti - mi);
            bw = (ti < mi);
        }
    } else {
        for (int i = 0; i < N; i++) res->v[i] = t[i];
    }
    for (int i = N; i < MONT_MAX_LIMBS; i++) res->v[i] = 0;
}

static inline void mont_mul(const mont_ctx_t *ctx, u384_t *res,
                            const u384_t *a, const u384_t *b) {
    switch (ctx->nlimbs) {
        case 2:  mont_mul_cios_n(ctx, res, a, b, 2); return;
        case 3:  mont_mul_cios_n(ctx, res, a, b, 3); return;
        case 4:  mont_mul_cios_n(ctx, res, a, b, 4); return;
        case 6:  mont_mul_cios_n(ctx, res, a, b, 6); return;
        case 5:  mont_mul_cios_n(ctx, res, a, b, 5); return;
        default: mont_mul_cios_n(ctx, res, a, b, 1); return;
    }
}

/* Symmetric SOS squaring + Montgomery reduction for arbitrary N limbs */
static inline void mont_sqr_sos_n(const mont_ctx_t *ctx, u384_t *res,
                                  const u384_t *a, const int N) {
    uint64_t t[2 * MONT_MAX_LIMBS + 1];
    for (int k = 0; k <= 2 * N; k++) t[k] = 0;

    /* Off-diagonal products a[i]*a[j] for i < j */
    for (int i = 0; i < N - 1; i++) {
        uint64_t ai = a->v[i];
        uint64_t c = 0;
        for (int j = i + 1; j < N; j++) {
            u128_t tmp = (u128_t)ai * a->v[j] + t[i + j] + c;
            t[i + j] = (uint64_t)tmp;
            c = (uint64_t)(tmp >> 64);
        }
        t[i + N] = c;
    }
    /* Double off-diagonal terms */
    t[2 * N - 1] = t[2 * N - 2] >> 63;
    for (int k = 2 * N - 2; k >= 2; k--) {
        t[k] = (t[k] << 1) | (t[k - 1] >> 63);
    }
    t[1] <<= 1;

    /* Add diagonal squares a[i]^2 */
    u128_t c = 0;
    for (int i = 0; i < N; i++) {
        u128_t sq = (u128_t)a->v[i] * a->v[i];
        c += (u128_t)(uint64_t)sq + t[2 * i];
        t[2 * i] = (uint64_t)c;
        c = (c >> 64) + (sq >> 64) + t[2 * i + 1];
        t[2 * i + 1] = (uint64_t)c;
        c >>= 64;
    }
    t[2 * N] = (uint64_t)c;

    /* Montgomery reduction mod m */
    const uint64_t *m = ctx->mod.v;
    const uint64_t inv = ctx->inv64;
    for (int i = 0; i < N; i++) {
        uint64_t q = t[i] * inv;
        u128_t r0 = (u128_t)t[i] + (u128_t)q * m[0];
        uint64_t rc = (uint64_t)(r0 >> 64);
        for (int j = 1; j < N; j++) {
            u128_t tmp = (u128_t)t[i + j] + (u128_t)q * m[j] + rc;
            t[i + j] = (uint64_t)tmp;
            rc = (uint64_t)(tmp >> 64);
        }
        int k = i + N;
        while (rc) {
            u128_t tmp = (u128_t)t[k] + rc;
            t[k] = (uint64_t)tmp;
            rc = (uint64_t)(tmp >> 64);
            k++;
        }
    }

    int sub = (t[2 * N] != 0ULL);
    if (!sub) {
        for (int i = N - 1; i >= 0; i--) {
            if (t[N + i] != m[i]) { sub = (t[N + i] > m[i]); break; }
            if (i == 0) sub = 1;
        }
    }
    if (sub) {
        u128_t bw = 0;
        for (int i = 0; i < N; i++) {
            u128_t ti = t[N + i];
            u128_t mi = (u128_t)m[i] + bw;
            res->v[i] = (uint64_t)(ti - mi);
            bw = (ti < mi);
        }
    } else {
        for (int i = 0; i < N; i++) res->v[i] = t[N + i];
    }
    for (int i = N; i < MONT_MAX_LIMBS; i++) res->v[i] = 0;
}

static inline void mont_sqr(const mont_ctx_t *ctx, u384_t *res, const u384_t *a) {
    switch (ctx->nlimbs) {
        case 2:  mont_sqr_sos_n(ctx, res, a, 2); return;
        case 3:  mont_sqr_sos_n(ctx, res, a, 3); return;
        case 4:  mont_sqr_sos_n(ctx, res, a, 4); return;
        case 6:  mont_sqr_sos_n(ctx, res, a, 6); return;
        case 5:  mont_sqr_sos_n(ctx, res, a, 5); return;
        default: mont_mul_cios_n(ctx, res, a, a, 1); return;
    }
}

static inline void mont_to(const mont_ctx_t *ctx, u384_t *res, const u384_t *a_std) {
    mont_mul(ctx, res, a_std, &ctx->r2);
}

static inline void mont_from(const mont_ctx_t *ctx, u384_t *res, const u384_t *a_m) {
    mont_mul(ctx, res, a_m, &U384_ONE);
}

static inline void mont_pow(const mont_ctx_t *ctx, u384_t *res,
                            const u384_t *base_m, const u384_t *exp) {
    u384_t acc = ctx->r1;
    u384_t cur = *base_m;
    int top = u384_bitlen(exp);
    for (int b = 0; b < top; b++) {
        if ((exp->v[b / 64] >> (b & 63)) & 1ULL) {
            mont_mul(ctx, &acc, &acc, &cur);
        }
        mont_sqr(ctx, &cur, &cur);
    }
    *res = acc;
}

/* Fast Binary Extended GCD modular inverse (HMV Alg 2.22): returns a^{-1} mod m */
static inline void mont_bin_inv_std(const mont_ctx_t *ctx, u384_t *res, const u384_t *a) {
    const int N = ctx->nlimbs;
    if (u384_is_zero(a)) { *res = U384_ZERO; return; }
    u384_t u = *a;
    u384_t v = ctx->mod;
    u384_t x1 = U384_ONE;
    u384_t x2 = U384_ZERO;
    while (!u384_is_one(&u) && !u384_is_one(&v)) {
        if (u384_is_zero(&u) || u384_is_zero(&v)) { *res = U384_ZERO; return; }
        while ((u.v[0] & 1ULL) == 0ULL) {
            u384_shr1_n(&u, N);
            if ((x1.v[0] & 1ULL) == 0ULL) {
                u384_shr1_n(&x1, N);
            } else {
                uint64_t carry = u384_add_raw_n(&x1, &x1, &ctx->mod, N);
                u384_shr1_carry_n(&x1, carry, N);
            }
        }
        while ((v.v[0] & 1ULL) == 0ULL) {
            u384_shr1_n(&v, N);
            if ((x2.v[0] & 1ULL) == 0ULL) {
                u384_shr1_n(&x2, N);
            } else {
                uint64_t carry = u384_add_raw_n(&x2, &x2, &ctx->mod, N);
                u384_shr1_carry_n(&x2, carry, N);
            }
        }
        if (u384_cmp_n(&u, &v, N) >= 0) {
            u384_sub_raw_n(&u, &u, &v, N);
            mont_sub(ctx, &x1, &x1, &x2);
        } else {
            u384_sub_raw_n(&v, &v, &u, N);
            mont_sub(ctx, &x2, &x2, &x1);
        }
    }
    *res = u384_is_one(&u) ? x1 : x2;
}

/* Montgomery-domain inverse: given a*R mod m, returns a^{-1}*R mod m */
static inline void mont_inv(const mont_ctx_t *ctx, u384_t *res, const u384_t *a_m) {
    if (u384_is_zero(a_m)) { *res = U384_ZERO; return; }
    u384_t inv_std;
    mont_bin_inv_std(ctx, &inv_std, a_m);
    mont_mul(ctx, res, &inv_std, &ctx->r3);
}

static inline void mont_ctx_init(mont_ctx_t *ctx, const u384_t *mod) {
    memset(ctx, 0, sizeof(*ctx));
    ctx->mod = *mod;
    ctx->bits = u384_bitlen(mod);
    assert(ctx->bits >= 3 && ctx->bits <= 384);
    assert((mod->v[0] & 1ULL) == 1ULL); /* Odd modulus required for Montgomery */
    ctx->nlimbs = (ctx->bits + 63) / 64;
    if (ctx->nlimbs < 1) ctx->nlimbs = 1;
    assert(ctx->nlimbs <= MONT_MAX_LIMBS);

    /* Newton iteration for -mod^{-1} mod 2^64 */
    uint64_t m0 = mod->v[0];
    uint64_t x = 1ULL;
    for (int i = 0; i < 6; i++) x *= 2ULL - m0 * x;
    ctx->inv64 = (uint64_t)(0ULL - x);
    assert((uint64_t)(m0 * ctx->inv64 + 1ULL) == 0ULL);

    /* R = 2^{64*nlimbs} mod m, R^2 = R^2 mod m, R^3 = mont_mul(R^2, R^2) */
    u384_t val = U384_ONE;
    for (int i = 0; i < 64 * ctx->nlimbs; i++) mont_add(ctx, &val, &val, &val);
    ctx->r1 = val;
    for (int i = 0; i < 64 * ctx->nlimbs; i++) mont_add(ctx, &val, &val, &val);
    ctx->r2 = val;
    mont_mul(ctx, &ctx->r3, &ctx->r2, &ctx->r2);

    /* Sanity self-check on Montgomery constants */
    u384_t chk;
    mont_from(ctx, &chk, &ctx->r1);
    assert(u384_is_one(&chk));
}

/* Deterministic-base 20-round Miller-Rabin primality test for u384_t */
static inline int u384_is_probable_prime(const u384_t *n) {
    static const uint64_t SMALL_PRIMES[25] = {
        2, 3, 5, 7, 11, 13, 17, 19, 23, 29, 31, 37, 41,
        43, 47, 53, 59, 61, 67, 71, 73, 79, 83, 89, 97
    };
    if (u384_bitlen(n) < 2) return 0;
    for (int i = 0; i < 25; i++) {
        u384_t sp = u384_from_u64(SMALL_PRIMES[i]);
        if (u384_eq(n, &sp)) return 1;
        if (u384_mod_u64(n, SMALL_PRIMES[i]) == 0ULL) return 0;
    }
    if ((n->v[0] & 1ULL) == 0ULL) return 0;

    mont_ctx_t ctx;
    mont_ctx_init(&ctx, n);

    u384_t d = *n;
    u384_sub_raw_n(&d, &d, &U384_ONE, ctx.nlimbs);
    int s = 0;
    while ((d.v[0] & 1ULL) == 0ULL) {
        u384_shr1_n(&d, ctx.nlimbs);
        s++;
    }
    u384_t neg1;
    mont_neg(&ctx, &neg1, &ctx.r1);

    for (int i = 0; i < 20; i++) {
        u384_t base_std = u384_from_u64(SMALL_PRIMES[i]);
        if (u384_cmp(&base_std, n) >= 0) break;
        u384_t base_m, x;
        mont_to(&ctx, &base_m, &base_std);
        mont_pow(&ctx, &x, &base_m, &d);
        if (u384_eq(&x, &ctx.r1) || u384_eq(&x, &neg1)) continue;
        int witness = 1;
        for (int r = 1; r < s; r++) {
            mont_sqr(&ctx, &x, &x);
            if (u384_eq(&x, &neg1)) { witness = 0; break; }
        }
        if (witness) return 0;
    }
    return 1;
}

/* ======================== Scalar mod r Arithmetic ======================== */

static inline u384_t sc_g_from_i64(const ec_curve_t *C, int64_t x) {
    if (x >= 0) {
        u384_t v = u384_from_u64((uint64_t)x);
        while (u384_cmp(&v, &C->fr.mod) >= 0) u384_sub_raw_n(&v, &v, &C->fr.mod, C->fr.nlimbs);
        return v;
    }
    u384_t pos = u384_from_u64((uint64_t)(-(i128_t)x));
    while (u384_cmp(&pos, &C->fr.mod) >= 0) u384_sub_raw_n(&pos, &pos, &C->fr.mod, C->fr.nlimbs);
    u384_t r;
    mont_neg(&C->fr, &r, &pos);
    return r;
}

static inline u384_t sc_g_from_i128(const ec_curve_t *C, i128_t x) {
    int neg = (x < 0);
    u128_t mag = neg ? (u128_t)(-x) : (u128_t)x;
    u384_t v = {{ (uint64_t)mag, (uint64_t)(mag >> 64), 0, 0, 0, 0 }};
    /* Reduce v mod r if r < 2^128 (e.g. secp112r1) using mont_to / mont_from on chunks */
    if (u384_cmp(&v, &C->fr.mod) >= 0) {
        u384_t hi = u384_from_u64((uint64_t)(mag >> 64));
        u384_t lo = u384_from_u64((uint64_t)mag);
        while (u384_cmp(&hi, &C->fr.mod) >= 0) u384_sub_raw_n(&hi, &hi, &C->fr.mod, C->fr.nlimbs);
        while (u384_cmp(&lo, &C->fr.mod) >= 0) u384_sub_raw_n(&lo, &lo, &C->fr.mod, C->fr.nlimbs);
        u384_t two64_m = C->fr.r1;
        for (int i = 0; i < 64; i++) mont_add(&C->fr, &two64_m, &two64_m, &two64_m);
        u384_t hi_m, prod_m, prod_std;
        mont_to(&C->fr, &hi_m, &hi);
        mont_mul(&C->fr, &prod_m, &hi_m, &two64_m);
        mont_from(&C->fr, &prod_std, &prod_m);
        mont_add(&C->fr, &v, &prod_std, &lo);
    }
    if (neg && !u384_is_zero(&v)) mont_neg(&C->fr, &v, &v);
    return v;
}

static inline void sc_g_mul(const ec_curve_t *C, u384_t *res,
                            const u384_t *a_std, const u384_t *b_std) {
    u384_t am, bm, pm;
    mont_to(&C->fr, &am, a_std);
    mont_to(&C->fr, &bm, b_std);
    mont_mul(&C->fr, &pm, &am, &bm);
    mont_from(&C->fr, res, &pm);
}

static inline void sc_g_inv(const ec_curve_t *C, u384_t *res, const u384_t *a_std) {
    mont_bin_inv_std(&C->fr, res, a_std);
}

static inline u384_t sc_g_from_glv(const ec_curve_t *C, int64_t a1, int64_t a2) {
    u384_t s1 = sc_g_from_i64(C, a1);
    u384_t s2 = sc_g_from_i64(C, a2);
    u384_t prod, res;
    sc_g_mul(C, &prod, &s2, &C->lambda_std);
    mont_add(&C->fr, &res, &s1, &prod);
    return res;
}

static inline int recover_glv_scalar_g(const ec_curve_t *C,
                                       int64_t du1, int64_t du2,
                                       int64_t da1, int64_t da2,
                                       u384_t *x_out) {
    u384_t den = sc_g_from_glv(C, du1, du2);
    if (u384_is_zero(&den)) return 0;
    u384_t num = sc_g_from_glv(C, da1, da2);
    u384_t inv_den;
    sc_g_inv(C, &inv_den, &den);
    sc_g_mul(C, x_out, &num, &inv_den);
    return 1;
}

static inline int recover_1d_scalar_g(const ec_curve_t *C, int64_t du, i128_t da, u384_t *x_out) {
    if (du == 0) return 0;
    u384_t den = sc_g_from_i64(C, du);
    if (u384_is_zero(&den)) return 0;
    u384_t num = sc_g_from_i128(C, da);
    u384_t inv_den;
    sc_g_inv(C, &inv_den, &den);
    sc_g_mul(C, x_out, &num, &inv_den);
    return 1;
}

/* ======================== General Short Weierstrass EC Arithmetic (Montgomery Domain) ======================== */

static inline ec_gpt_t ec_g_inf(void) {
    ec_gpt_t o = { U384_ZERO, U384_ZERO, 1 };
    return o;
}

static inline ec_gpt_t ec_g_to_mont(const ec_curve_t *C, const u384_t *x_std, const u384_t *y_std) {
    ec_gpt_t P;
    mont_to(&C->fp, &P.x, x_std);
    mont_to(&C->fp, &P.y, y_std);
    P.inf = 0;
    return P;
}

static inline int ec_g_on_curve(const ec_curve_t *C, const ec_gpt_t *P) {
    if (P->inf) return 1;
    if (u384_cmp(&P->x, &C->fp.mod) >= 0 || u384_cmp(&P->y, &C->fp.mod) >= 0) return 0;
    u384_t y2, x2, x3, ax, rhs;
    mont_sqr(&C->fp, &y2, &P->y);
    mont_sqr(&C->fp, &x2, &P->x);
    mont_mul(&C->fp, &x3, &x2, &P->x);
    mont_mul(&C->fp, &ax, &C->a_m, &P->x);
    mont_add(&C->fp, &rhs, &x3, &ax);
    mont_add(&C->fp, &rhs, &rhs, &C->b_m);
    return u384_eq(&y2, &rhs);
}

static inline ec_gpt_t ec_g_neg(const ec_curve_t *C, ec_gpt_t P) {
    if (!P.inf) mont_neg(&C->fp, &P.y, &P.y);
    return P;
}

static inline ec_gpt_t ec_g_phi(const ec_curve_t *C, ec_gpt_t P) {
    assert(C->has_glv);
    if (!P.inf) mont_mul(&C->fp, &P.x, &P.x, &C->beta_m);
    return P;
}

static inline ec_gpt_t ec_g_add(const ec_curve_t *C, const ec_gpt_t *P, const ec_gpt_t *Q) {
    if (P->inf) return *Q;
    if (Q->inf) return *P;
    const mont_ctx_t *fp = &C->fp;
    u384_t dx, dy, lam, lam2, x3, y3;
    if (u384_eq(&P->x, &Q->x)) {
        if (!u384_eq(&P->y, &Q->y) || u384_is_zero(&P->y)) {
            return ec_g_inf();
        }
        /* General doubling: lam = (3*x^2 + a) / (2*y) */
        u384_t x2, num, den, inv_den;
        mont_sqr(fp, &x2, &P->x);
        mont_add(fp, &num, &x2, &x2);
        mont_add(fp, &num, &num, &x2);
        mont_add(fp, &num, &num, &C->a_m);
        mont_add(fp, &den, &P->y, &P->y);
        mont_inv(fp, &inv_den, &den);
        mont_mul(fp, &lam, &num, &inv_den);
    } else {
        u384_t inv_dx;
        mont_sub(fp, &dx, &Q->x, &P->x);
        mont_sub(fp, &dy, &Q->y, &P->y);
        mont_inv(fp, &inv_dx, &dx);
        mont_mul(fp, &lam, &dy, &inv_dx);
    }
    mont_sqr(fp, &lam2, &lam);
    mont_sub(fp, &x3, &lam2, &P->x);
    mont_sub(fp, &x3, &x3, &Q->x);
    mont_sub(fp, &dx, &P->x, &x3);
    mont_mul(fp, &y3, &lam, &dx);
    mont_sub(fp, &y3, &y3, &P->y);
    ec_gpt_t R = { x3, y3, 0 };
    return R;
}

static inline ec_gpt_t ec_g_mul_u384(const ec_curve_t *C, const ec_gpt_t *P, const u384_t *k) {
    ec_gpt_t acc = ec_g_inf();
    ec_gpt_t cur = *P;
    int top = u384_bitlen(k);
    for (int b = 0; b < top; b++) {
        if ((k->v[b / 64] >> (b & 63)) & 1ULL) acc = ec_g_add(C, &acc, &cur);
        cur = ec_g_add(C, &cur, &cur);
    }
    return acc;
}

/* Montgomery Batch Affine Addition strictly inside Montgomery domain */
static inline void ec_g_batch_add(const ec_curve_t *C, ec_gpt_t *out,
                                  const ec_gpt_t *A, const ec_gpt_t *B, int n,
                                  u384_t *dx_buf, u384_t *pref_buf, int *idx_buf) {
    const mont_ctx_t *fp = &C->fp;
    int m = 0;
    u384_t acc = fp->r1;
    for (int i = 0; i < n; i++) {
        if (A[i].inf || B[i].inf || u384_eq(&A[i].x, &B[i].x)) {
            out[i] = ec_g_add(C, &A[i], &B[i]);
            continue;
        }
        mont_sub(fp, &dx_buf[m], &B[i].x, &A[i].x);
        pref_buf[m] = acc;
        mont_mul(fp, &acc, &acc, &dx_buf[m]);
        idx_buf[m] = i;
        m++;
    }
    if (m == 0) return;
    u384_t inv_acc;
    mont_inv(fp, &inv_acc, &acc);
    for (int k = m - 1; k >= 0; k--) {
        int i = idx_buf[k];
        u384_t inv_dx, dy, lam, lam2, x3, y3, t;
        mont_mul(fp, &inv_dx, &inv_acc, &pref_buf[k]);
        mont_mul(fp, &inv_acc, &inv_acc, &dx_buf[k]);
        mont_sub(fp, &dy, &B[i].y, &A[i].y);
        mont_mul(fp, &lam, &dy, &inv_dx);
        mont_sqr(fp, &lam2, &lam);
        mont_sub(fp, &x3, &lam2, &A[i].x);
        mont_sub(fp, &x3, &x3, &B[i].x);
        mont_sub(fp, &t, &A[i].x, &x3);
        mont_mul(fp, &y3, &lam, &t);
        mont_sub(fp, &y3, &y3, &A[i].y);
        out[i].x = x3;
        out[i].y = y3;
        out[i].inf = 0;
    }
}

/* ======================== In-Domain 1-M_p D_6 & w=2 Canonicalization ======================== */

/* Because x -> x*R mod p is a bijection and p is odd:
 *   x0 = x*R, x1 = beta*x*R (1 M_p), x2 = -(x0 + x1) mod p = beta^2*x*R (0 M_p)
 *   min(x0, x1, x2) + y_mont parity uniquely canonicalizes E(F_p) / mu_6 with zero from_mont! */
static inline int ec_g_canon_w6(const ec_curve_t *C, ec_gpt_t *P, int *neg_out) {
    if (P->inf) { *neg_out = 0; return 0; }
    const mont_ctx_t *fp = &C->fp;
    const int N = fp->nlimbs;
    u384_t x0 = P->x, x1, s, x2;
    mont_mul(fp, &x1, &x0, &C->beta_m);
    mont_add(fp, &s, &x0, &x1);
    mont_neg(fp, &x2, &s);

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

static inline int ec_g_canon_w2(const ec_curve_t *C, ec_gpt_t *P) {
    if (P->inf) return 0;
    int neg = (int)(P->y.v[0] & 1ULL);
    if (neg) mont_neg(&C->fp, &P->y, &P->y);
    return neg;
}

/* ======================== Eisenstein Z[omega], PRNG & Hash ======================== */

static inline void eis_g_mul_unit_i64(int64_t *c1, int64_t *c2, int j, int neg) {
    int64_t a = *c1, b = *c2;
    int64_t r1 = a, r2 = b;
    if (j == 1)      { r1 = -b;    r2 = a - b; }
    else if (j == 2) { r1 = b - a; r2 = -a;    }
    if (neg)         { r1 = -r1;   r2 = -r2;   }
    *c1 = r1;
    *c2 = r2;
}

static inline void eis_g_unit_to_coords(uint8_t u_code, int64_t *u1, int64_t *u2) {
    static const int8_t U1[7] = { 0,  1,  0, -1, -1,  0,  1 };
    static const int8_t U2[7] = { 0,  0,  1, -1,  0, -1,  1 };
    *u1 = U1[u_code];
    *u2 = U2[u_code];
}

static inline uint8_t eis_g_unit_mul(uint8_t u_code, int j, int neg) {
    if (u_code == 0) return 0;
    int idx = (int)u_code - 1;
    int nb  = (idx / 3) ^ (neg & 1);
    int pw  = (idx % 3 + j) % 3;
    return (uint8_t)(1 + nb * 3 + pw);
}

typedef struct { uint64_t s[4]; } grng_t;

static inline uint64_t grotl64(uint64_t x, int k) {
    return (x << k) | (x >> (64 - k));
}

static inline uint64_t grng_next(grng_t *r) {
    uint64_t res = grotl64(r->s[1] * 5ULL, 7) * 9ULL;
    uint64_t t = r->s[1] << 17;
    r->s[2] ^= r->s[0];
    r->s[3] ^= r->s[1];
    r->s[1] ^= r->s[2];
    r->s[0] ^= r->s[3];
    r->s[2] ^= t;
    r->s[3] = grotl64(r->s[3], 45);
    return res;
}

static inline void grng_init(grng_t *r, uint64_t seed) {
    for (int i = 0; i < 4; i++) {
        seed += 0x9E3779B97F4A7C15ULL;
        uint64_t z = seed;
        z = (z ^ (z >> 30)) * 0xBF58476D1CE4E5B9ULL;
        z = (z ^ (z >> 27)) * 0x94D049BB133111EBULL;
        r->s[i] = z ^ (z >> 31);
    }
}

static inline uint64_t gmix64_ptx(const u384_t *x, uint64_t salt) {
    uint64_t z = x->v[0] ^ salt;
    z ^= z >> 30;
    z *= 0xBF58476D1CE4E5B9ULL;
    z ^= z >> 27;
    z *= 0x94D049BB133111EBULL;
    return z ^ (z >> 31);
}

static inline void gsample_glv_ball(grng_t *rng, int64_t R, int64_t *k1_out, int64_t *k2_out) {
    if (R <= 0) { *k1_out = 0; *k2_out = 0; return; }
    int64_t B = (int64_t)ceil((double)R * 1.1547005383792517) + 1;
    uint64_t span = (uint64_t)(2 * B + 1);
    u128_t R2 = (u128_t)R * (u128_t)R;
    while (1) {
        int64_t a = (int64_t)(grng_next(rng) % span) - B;
        int64_t b = (int64_t)(grng_next(rng) % span) - B;
        i128_t nm = (i128_t)a * a - (i128_t)a * b + (i128_t)b * b;
        if (nm >= 0 && (u128_t)nm <= R2) {
            *k1_out = a;
            *k2_out = b;
            return;
        }
    }
}

static inline double gglv_ball_size_est(int64_t R) {
    return 3.6275987284684357 * (double)R * (double)R;
}

static inline int64_t gglv_radius_for_bits(int bits) {
    double N = ldexp(1.0, bits);
    return (int64_t)llround(sqrt(N / 3.6275987284684357));
}

/* ======================== Fast Radix-256 Tables (Montgomery Domain) ======================== */

typedef struct {
    ec_curve_t C;
    ec_gpt_t   G_rad[8][256];
    ec_gpt_t   PhiG_rad[8][256];
    ec_gpt_t   PhiG_m;
} ec_gtables_t;

static inline void ec_gtables_init(ec_gtables_t *tbl, const ec_curve_t *C) {
    tbl->C = *C;
    ec_gpt_t base[8];
    ec_gpt_t bg = C->G_m;
    tbl->PhiG_m = C->has_glv ? ec_g_phi(C, C->G_m) : ec_g_inf();
    for (int r = 0; r < 8; r++) {
        base[r] = bg;
        tbl->G_rad[r][0] = ec_g_inf();
        tbl->G_rad[r][1] = bg;
        tbl->PhiG_rad[r][0] = ec_g_inf();
        tbl->PhiG_rad[r][1] = C->has_glv ? ec_g_phi(C, bg) : ec_g_inf();
        if (r < 7) {
            for (int d = 0; d < 8; d++) bg = ec_g_add(C, &bg, &bg);
        }
    }
    /* Batched radix build: 254 batch inversions of width 8 + 0-inversion phi homomorphism */
    ec_gpt_t prev[8], next[8];
    u384_t dx_buf[8], pref_buf[8];
    int idx_buf[8];
    for (int b = 2; b < 256; b++) {
        for (int r = 0; r < 8; r++) prev[r] = tbl->G_rad[r][b - 1];
        ec_g_batch_add(C, next, prev, base, 8, dx_buf, pref_buf, idx_buf);
        for (int r = 0; r < 8; r++) {
            tbl->G_rad[r][b] = next[r];
            tbl->PhiG_rad[r][b] = C->has_glv ? ec_g_phi(C, next[r]) : ec_g_inf();
        }
    }
}

static inline ec_gpt_t ec_g_fast_mul_1d(const ec_gtables_t *tbl, int64_t k, uint64_t *ops) {
    if (k == 0) return ec_g_inf();
    int neg = (k < 0);
    uint64_t uk = neg ? (uint64_t)(-(i128_t)k) : (uint64_t)k;
    ec_gpt_t acc = ec_g_inf();
    for (int r = 0; r < 8 && uk; r++, uk >>= 8) {
        uint8_t byte = (uint8_t)(uk & 0xFFU);
        if (byte) {
            if (acc.inf) acc = tbl->G_rad[r][byte];
            else { acc = ec_g_add(&tbl->C, &acc, &tbl->G_rad[r][byte]); if (ops) (*ops)++; }
        }
    }
    return neg ? ec_g_neg(&tbl->C, acc) : acc;
}

static inline ec_gpt_t ec_g_fast_mul_2d(const ec_gtables_t *tbl, int64_t k1, int64_t k2, uint64_t *ops) {
    assert(tbl->C.has_glv);
    ec_gpt_t p1 = ec_g_fast_mul_1d(tbl, k1, ops);
    if (k2 == 0) return p1;
    int neg2 = (k2 < 0);
    uint64_t u2 = neg2 ? (uint64_t)(-(i128_t)k2) : (uint64_t)k2;
    ec_gpt_t p2 = ec_g_inf();
    for (int r = 0; r < 8 && u2; r++, u2 >>= 8) {
        uint8_t byte = (uint8_t)(u2 & 0xFFU);
        if (byte) {
            if (p2.inf) p2 = tbl->PhiG_rad[r][byte];
            else { p2 = ec_g_add(&tbl->C, &p2, &tbl->PhiG_rad[r][byte]); if (ops) (*ops)++; }
        }
    }
    if (neg2) p2 = ec_g_neg(&tbl->C, p2);
    if (p1.inf) return p2;
    if (p2.inf) return p1;
    if (ops) (*ops)++;
    return ec_g_add(&tbl->C, &p1, &p2);
}

/* ======================== Curve Initialization & Hard Runtime Invariants ======================== */

static inline int ec_curve_init_hex(ec_curve_t *C, const char *name,
                                    const char *p_hex, const char *a_hex, const char *b_hex,
                                    const char *r_hex, const char *gx_hex, const char *gy_hex,
                                    const char *beta_hex, const char *lambda_hex) {
    memset(C, 0, sizeof(*C));
    snprintf(C->name, sizeof(C->name), "%s", name ? name : "custom");

    u384_t p, a, b, r, gx, gy;
    if (!u384_parse_hex(p_hex, &p) || !u384_parse_hex(a_hex, &a) ||
        !u384_parse_hex(b_hex, &b) || !u384_parse_hex(r_hex, &r) ||
        !u384_parse_hex(gx_hex, &gx) || !u384_parse_hex(gy_hex, &gy)) {
        return 0;
    }
    if (u384_bitlen(&p) < 5 || (p.v[0] & 1ULL) == 0ULL) return 0;
    if (u384_bitlen(&r) < 5 || (r.v[0] & 1ULL) == 0ULL) return 0;
    if (u384_cmp(&a, &p) >= 0 || u384_cmp(&b, &p) >= 0) return 0;
    if (u384_cmp(&gx, &p) >= 0 || u384_cmp(&gy, &p) >= 0) return 0;

    mont_ctx_init(&C->fp, &p);
    mont_ctx_init(&C->fr, &r);
    C->a_std = a;
    C->b_std = b;
    mont_to(&C->fp, &C->a_m, &a);
    mont_to(&C->fp, &C->b_m, &b);
    C->gx_std = gx;
    C->gy_std = gy;
    C->G_m = ec_g_to_mont(C, &gx, &gy);
    C->coord_bytes  = (C->fp.bits + 7) / 8;
    C->scalar_bytes = (C->fr.bits + 7) / 8;

    if (beta_hex && beta_hex[0] && lambda_hex && lambda_hex[0]) {
        u384_t beta, lam;
        if (!u384_parse_hex(beta_hex, &beta) || !u384_parse_hex(lambda_hex, &lam)) return 0;
        if (u384_cmp(&beta, &p) >= 0 || u384_cmp(&lam, &r) >= 0) return 0;
        C->has_glv = 1;
        C->beta_std = beta;
        mont_to(&C->fp, &C->beta_m, &beta);
        mont_sqr(&C->fp, &C->beta2_m, &C->beta_m);
        C->lambda_std = lam;
        mont_to(&C->fr, &C->lambda_m, &lam);
    } else {
        C->has_glv = 0;
    }
    return 1;
}

/* Mandatory runtime mathematical precondition asserts (Gate 8) */
static inline void ec_curve_assert_invariants(const ec_curve_t *C) {
    /* 1. p and r are odd probable primes > 3, and curve is non-anomalous (r != p) */
    assert((C->fp.mod.v[0] & 1ULL) == 1ULL);
    assert((C->fr.mod.v[0] & 1ULL) == 1ULL);
    assert(C->fp.bits >= 5 && C->fp.bits <= 384);
    assert(C->fr.bits >= 5 && C->fr.bits <= 384);
    assert(u384_is_probable_prime(&C->fp.mod));
    assert(u384_is_probable_prime(&C->fr.mod));
    assert(!u384_eq(&C->fp.mod, &C->fr.mod));

    /* 2. Non-singular short Weierstrass discriminant: 4*a^3 + 27*b^2 != 0 (mod p) */
    u384_t a2, a3, t4a3, b2, c27, t27b2, disc;
    mont_sqr(&C->fp, &a2, &C->a_m);
    mont_mul(&C->fp, &a3, &a2, &C->a_m);
    mont_add(&C->fp, &t4a3, &a3, &a3);
    mont_add(&C->fp, &t4a3, &t4a3, &t4a3);
    mont_sqr(&C->fp, &b2, &C->b_m);
    u384_t u27 = u384_from_u64(27);
    mont_to(&C->fp, &c27, &u27);
    mont_mul(&C->fp, &t27b2, &c27, &b2);
    mont_add(&C->fp, &disc, &t4a3, &t27b2);
    assert(!u384_is_zero(&disc));

    /* 3. Verify mont_sqr == mont_mul and mont_inv round-trip on G.x and G.y */
    u384_t s1, s2, inv_y, prod_y;
    mont_sqr(&C->fp, &s1, &C->G_m.x);
    mont_mul(&C->fp, &s2, &C->G_m.x, &C->G_m.x);
    assert(u384_eq(&s1, &s2));
    assert(!u384_is_zero(&C->G_m.y));
    mont_inv(&C->fp, &inv_y, &C->G_m.y);
    mont_mul(&C->fp, &prod_y, &C->G_m.y, &inv_y);
    assert(u384_eq(&prod_y, &C->fp.r1));

    /* 4. Generator G is on curve and has exact prime order [r]G = O */
    assert(!C->G_m.inf);
    assert(ec_g_on_curve(C, &C->G_m));
    ec_gpt_t rG = ec_g_mul_u384(C, &C->G_m, &C->fr.mod);
    assert(rG.inf == 1);

    /* 5. If j = 0 GLV enabled, assert a = 0, beta^3 = 1, 1 + beta + beta^2 = 0,
     *    lambda^2 + lambda + 1 = 0 (mod r), phi(G) == [lambda]G, and 6-orbit canonicalization */
    if (C->has_glv) {
        assert(u384_is_zero(&C->a_std));
        assert(!u384_is_zero(&C->b_std));
        assert(!u384_eq(&C->beta_std, &U384_ONE));
        assert(!u384_eq(&C->lambda_std, &U384_ONE));

        u384_t b3, bsum;
        mont_mul(&C->fp, &b3, &C->beta2_m, &C->beta_m);
        assert(u384_eq(&b3, &C->fp.r1));
        mont_add(&C->fp, &bsum, &C->fp.r1, &C->beta_m);
        mont_add(&C->fp, &bsum, &bsum, &C->beta2_m);
        assert(u384_is_zero(&bsum));

        u384_t l2, lsum;
        mont_sqr(&C->fr, &l2, &C->lambda_m);
        mont_add(&C->fr, &lsum, &l2, &C->lambda_m);
        mont_add(&C->fr, &lsum, &lsum, &C->fr.r1);
        assert(u384_is_zero(&lsum));

        ec_gpt_t phiG = ec_g_phi(C, C->G_m);
        ec_gpt_t lamG = ec_g_mul_u384(C, &C->G_m, &C->lambda_std);
        assert(!phiG.inf && !lamG.inf);
        assert(u384_eq(&phiG.x, &lamG.x) && u384_eq(&phiG.y, &lamG.y));

        /* Check 1-M_p D_6 canonicalization gives identical canonical point across all 6 orbit images */
        ec_gpt_t ref = C->G_m;
        int rneg = 0;
        (void)ec_g_canon_w6(C, &ref, &rneg);
        ec_gpt_t cur = C->G_m;
        for (int k = 0; k < 3; k++) {
            ec_gpt_t pos = cur, negp = ec_g_neg(C, cur);
            int n1 = 0, n2 = 0;
            (void)ec_g_canon_w6(C, &pos, &n1);
            (void)ec_g_canon_w6(C, &negp, &n2);
            assert(u384_eq(&pos.x, &ref.x) && u384_eq(&pos.y, &ref.y));
            assert(u384_eq(&negp.x, &ref.x) && u384_eq(&negp.y, &ref.y));
            cur = ec_g_phi(C, cur);
        }
    }
}

/* ======================== Built-In Verified Named Curve Registry ======================== */

typedef struct {
    const char *name;
    const char *alias1;
    const char *alias2;
    const char *p_hex;
    const char *a_hex;
    const char *b_hex;
    const char *r_hex;
    const char *gx_hex;
    const char *gy_hex;
    const char *beta_hex;
    const char *lambda_hex;
} ec_named_spec_t;

static const ec_named_spec_t EC_NAMED_CURVES[] = {
    /* 1. secp256k1 (256-bit, j = 0, y^2 = x^3 + 7) */
    {
        "secp256k1", "k256", NULL,
        "fffffffffffffffffffffffffffffffffffffffffffffffffffffffefffffc2f",
        "0", "7",
        "fffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141",
        "79be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798",
        "483ada7726a3c4655da4fbfc0e1108a8fd17b448a68554199c47d08ffb10d4b8",
        "7ae96a2b657c07106e64479eac3434e99cf0497512f58995c1396c28719501ee",
        "5363ad4cc05c30e0a5261c028812645a122e22ea20816678df02967c1b23bd72"
    },
    /* 2. bn254 / alt_bn128 G1 (254-bit, j = 0, y^2 = x^3 + 3) */
    {
        "bn254", "alt_bn128", "bn-254",
        "30644e72e131a029b85045b68181585d97816a916871ca8d3c208c16d87cfd47",
        "0", "3",
        "30644e72e131a029b85045b68181585d2833e84879b9709143e1f593f0000001",
        "1", "2",
        "59e26bcea0d48bacd4f263f1acdb5c4f5763473177fffffe",
        "b3c4d79d41a917585bfc41088d8daaa78b17ea66b99c90dd"
    },
    /* 3. pallas (Pasta cycle, 255-bit, j = 0, y^2 = x^3 + 5) */
    {
        "pallas", NULL, NULL,
        "40000000000000000000000000000000224698fc094cf91b992d30ed00000001",
        "0", "5",
        "40000000000000000000000000000000224698fc0994a8dd8c46eb2100000001",
        "40000000000000000000000000000000224698fc094cf91b992d30ed00000000",
        "2",
        "12ccca834acdba712caad5dc57aab1b01d1f8bd237ad31491dad5ebdfdfe4ab9",
        "06819a58283e528e511db4d81cf70f5a0fed467d47c033af2aa9d2e050aa0e4f"
    },
    /* 4. vesta (Pasta cycle dual, 255-bit, j = 0, y^2 = x^3 + 5) */
    {
        "vesta", NULL, NULL,
        "40000000000000000000000000000000224698fc0994a8dd8c46eb2100000001",
        "0", "5",
        "40000000000000000000000000000000224698fc094cf91b992d30ed00000001",
        "40000000000000000000000000000000224698fc0994a8dd8c46eb2100000000",
        "2",
        "06819a58283e528e511db4d81cf70f5a0fed467d47c033af2aa9d2e050aa0e4f",
        "12ccca834acdba712caad5dc57aab1b01d1f8bd237ad31491dad5ebdfdfe4ab9"
    },
    /* 5. grumpkin (BN254 cycle dual, 254-bit, j = 0, y^2 = x^3 - 17) */
    {
        "grumpkin", NULL, NULL,
        "30644e72e131a029b85045b68181585d2833e84879b9709143e1f593f0000001",
        "0",
        "30644e72e131a029b85045b68181585d2833e84879b9709143e1f593effffff0",
        "30644e72e131a029b85045b68181585d97816a916871ca8d3c208c16d87cfd47",
        "1",
        "0000000000000002cf135e7506a45d632d270d45f1181294833fc48d823f272c",
        "b3c4d79d41a917585bfc41088d8daaa78b17ea66b99c90dd",
        "59e26bcea0d48bacd4f263f1acdb5c4f5763473177fffffe"
    },
    /* 6. bls12-381 G1 (381-bit p, 255-bit r, j = 0, y^2 = x^3 + 4) */
    {
        "bls12-381", "bls12_381", "bls12381",
        "1a0111ea397fe69a4b1ba7b6434bacd764774b84f38512bf6730d2a0f6b0f6241eabfffeb153ffffb9feffffffffaaab",
        "0", "4",
        "73eda753299d7d483339d80809a1d80553bda402fffe5bfeffffffff00000001",
        "17f1d3a73197d7942695638c4fa9ac0fc3688c4f9774b905a14e3a3f171bac586c55e83ff97a1aeffb3af00adb22c6bb",
        "08b3f481e3aaa0f1a09e30ed741d8ae4fcf5e095d5d00af600db18cb2c04b3edd03cc744a2888ae40caa232946c5e7e1",
        "5f19672fdf76ce51ba69c6076a0f77eaddb3a93be6f89688de17d813620a00022e01fffffffefffe",
        "73eda753299d7d483339d80809a1d804a7780001fffcb7fcfffffffe00000001"
    },
    /* 7. secp112r1 (SEC 2 v2, 112-bit, non-j=0) */
    {
        "secp112r1", NULL, NULL,
        "db7c2abf62e35e668076bead208b",
        "db7c2abf62e35e668076bead2088",
        "659ef8ba043916eede8911702b22",
        "db7c2abf62e35e7628dfac6561c5",
        "09487239995a5ee76b55f9c2f098",
        "a89ce5af8724c0a23e0e0ff77500",
        NULL, NULL
    },
    /* 8. secp128r1 (SEC 2 v1, 128-bit, non-j=0) */
    {
        "secp128r1", NULL, NULL,
        "fffffffdffffffffffffffffffffffff",
        "fffffffdfffffffffffffffffffffffc",
        "e87579c11079f43dd824993c2cee5ed3",
        "fffffffe0000000075a30d1b9038a115",
        "161ff7528b899b2d0c28607ca52c5b86",
        "cf5ac8395bafeb13c02da292dded7a83",
        NULL, NULL
    },
    /* 9. secp160r1 / p160 (SEC 2 v2, 160-bit p, 161-bit r, non-j=0) */
    {
        "secp160r1", "p160", NULL,
        "ffffffffffffffffffffffffffffffff7fffffff",
        "ffffffffffffffffffffffffffffffff7ffffffc",
        "1c97befc54bd7a8b65acf89f81d4d4adc565fa45",
        "0100000000000000000001f4c8f927aed3ca752257",
        "4a96b5688ef573284664698968c38bb913cbfc82",
        "23a628553168947d59dcc912042351377ac5fb32",
        NULL, NULL
    },
    /* 10. p256 / secp256r1 (NIST P-256, 256-bit, non-j=0) */
    {
        "p256", "secp256r1", "nistp256",
        "ffffffff00000001000000000000000000000000ffffffffffffffffffffffff",
        "ffffffff00000001000000000000000000000000fffffffffffffffffffffffc",
        "5ac635d8aa3a93e7b3ebbd55769886bc651d06b0cc53b0f63bce3c3e27d2604b",
        "ffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551",
        "6b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c296",
        "4fe342e2fe1a7f9b8ee7eb4a7c0f9e162bce33576b315ececbb6406837bf51f5",
        NULL, NULL
    }
};

#define EC_NUM_NAMED_CURVES ((int)(sizeof(EC_NAMED_CURVES) / sizeof(EC_NAMED_CURVES[0])))

static inline int ec_curve_by_name(const char *name, ec_curve_t *out) {
    if (!name || !name[0]) return 0;
    for (int i = 0; i < EC_NUM_NAMED_CURVES; i++) {
        const ec_named_spec_t *s = &EC_NAMED_CURVES[i];
        if (strcmp(name, s->name) == 0 ||
            (s->alias1 && strcmp(name, s->alias1) == 0) ||
            (s->alias2 && strcmp(name, s->alias2) == 0)) {
            return ec_curve_init_hex(out, s->name, s->p_hex, s->a_hex, s->b_hex,
                                     s->r_hex, s->gx_hex, s->gy_hex,
                                     s->beta_hex, s->lambda_hex);
        }
    }
    return 0;
}

#endif /* MONT_MULTI_H */
