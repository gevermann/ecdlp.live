/*
 * secp256k1_fe.h: Shared 256-bit secp256k1 Field, Scalar, GLV/Eisenstein,
 * and Elliptic Curve Arithmetic (Portable C11 / Objective-C / CUDA Host).
 *
 * Implements:
 *   - Solinas 2^256 == 2^32 + 977 (mod p) 4x64-bit multiplication & symmetric squaring
 *   - Exact secp256k1 addition-chain Fermat inversion (255S + 15M) + Montgomery batch inversion
 *   - 1-M_p D_6 (mu_6) equivalence-class canonicalization using beta^2*x = -(x + beta*x) mod p
 *   - Exact 256-bit scalar arithmetic mod r (order of secp256k1) via Solinas-style
 *     2^256 == N_C (mod r) reduction + extended Fermat inversion mod r
 *   - Eisenstein integer Z[omega] (omega^2 + omega + 1 = 0) unit rotation & ball sampling
 *   - Runtime mathematical self-test asserting p, r, G, [r]G = O, beta^3 = 1,
 *     lambda^2 + lambda + 1 = 0 (mod r), and phi(G) = [lambda]G
 */
#ifndef SECP256K1_FE_H
#define SECP256K1_FE_H

#include <stdint.h>
#include <stddef.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <math.h>
#include <assert.h>

typedef unsigned __int128 u128_t;
typedef __int128 i128_t;

typedef struct {
    uint64_t v[4];
} u256_t;

typedef struct {
    u256_t x;
    u256_t y;
    int inf;
} ec_pt_t;

/* secp256k1 prime p = 2^256 - 2^32 - 977 */
static const u256_t K1_P = {{
    0xFFFFFFFEFFFFFC2FULL,
    0xFFFFFFFFFFFFFFFFULL,
    0xFFFFFFFFFFFFFFFFULL,
    0xFFFFFFFFFFFFFFFFULL
}};
static const uint64_t K1_C = 0x1000003D1ULL; /* 2^32 + 977 */

/* secp256k1 prime group order r = 2^256 - K1_NC */
static const u256_t K1_R = {{
    0xBFD25E8CD0364141ULL,
    0xBAAEDCE6AF48A03BULL,
    0xFFFFFFFFFFFFFFFEULL,
    0xFFFFFFFFFFFFFFFFULL
}};
/* 2^256 - r = 0x0000000000000000 0000000000000001 4551231950B75FC4 402DA1732FC9BEBF */
static const uint64_t K1_NC0 = 0x402DA1732FC9BEBFULL;
static const uint64_t K1_NC1 = 0x4551231950B75FC4ULL;
static const uint64_t K1_NC2 = 0x0000000000000001ULL;

/* Generator G */
static const u256_t K1_GX = {{
    0x59F2815B16F81798ULL,
    0x029BFCDB2DCE28D9ULL,
    0x55A06295CE870B07ULL,
    0x79BE667EF9DCBBACULL
}};
static const u256_t K1_GY = {{
    0x9C47D08FFB10D4B8ULL,
    0xFD17B448A6855419ULL,
    0x5DA4FBFC0E1108A8ULL,
    0x483ADA7726A3C465ULL
}};

/* GLV endomorphism phi(x, y) = (beta * x mod p, y) = [lambda](x, y) */
static const u256_t K1_BETA = {{
    0xC1396C28719501EEULL,
    0x9CF0497512F58995ULL,
    0x6E64479EAC3434E9ULL,
    0x7AE96A2B657C0710ULL
}};
static const u256_t K1_BETA2 = {{
    0x3EC693D68E6AFA40ULL,
    0x630FB68AED0A766AULL,
    0x919BB86153CBCB16ULL,
    0x851695D49A83F8EFULL
}};
static const u256_t K1_LAMBDA = {{
    0xDF02967C1B23BD72ULL,
    0x122E22EA20816678ULL,
    0xA5261C028812645AULL,
    0x5363AD4CC05C30E0ULL
}};

static const u256_t U256_ZERO = {{ 0, 0, 0, 0 }};
static const u256_t U256_ONE  = {{ 1, 0, 0, 0 }};

/* ======================== Basic u256 Helpers ======================== */

static inline int u256_is_zero(const u256_t *a) {
    return (a->v[0] | a->v[1] | a->v[2] | a->v[3]) == 0;
}

static inline int u256_eq(const u256_t *a, const u256_t *b) {
    return ((a->v[0] ^ b->v[0]) | (a->v[1] ^ b->v[1]) |
            (a->v[2] ^ b->v[2]) | (a->v[3] ^ b->v[3])) == 0;
}

static inline int u256_cmp(const u256_t *a, const u256_t *b) {
    for (int i = 3; i >= 0; i--) {
        if (a->v[i] != b->v[i]) return (a->v[i] < b->v[i]) ? -1 : 1;
    }
    return 0;
}

static inline uint64_t u256_add_raw(u256_t *r, const u256_t *a, const u256_t *b) {
    u128_t c = 0;
    for (int i = 0; i < 4; i++) {
        c += (u128_t)a->v[i] + b->v[i];
        r->v[i] = (uint64_t)c;
        c >>= 64;
    }
    return (uint64_t)c;
}

static inline uint64_t u256_sub_raw(u256_t *r, const u256_t *a, const u256_t *b) {
    u128_t bw = 0;
    for (int i = 0; i < 4; i++) {
        u128_t ai = a->v[i];
        u128_t bi = (u128_t)b->v[i] + bw;
        r->v[i] = (uint64_t)(ai - bi);
        bw = (ai < bi);
    }
    return (uint64_t)bw;
}

static inline u256_t u256_from_u64(uint64_t x) {
    u256_t r = {{ x, 0, 0, 0 }};
    return r;
}

static inline int u256_parse_hex(const char *s, u256_t *out) {
    if (!s) return 0;
    if (s[0] == '0' && (s[1] == 'x' || s[1] == 'X')) s += 2;
    u256_t r = U256_ZERO;
    int digits = 0;
    for (; *s; s++) {
        char c = *s;
        if (c == '_' || c == ' ') continue;
        uint32_t d;
        if (c >= '0' && c <= '9') d = (uint32_t)(c - '0');
        else if (c >= 'a' && c <= 'f') d = (uint32_t)(c - 'a' + 10);
        else if (c >= 'A' && c <= 'F') d = (uint32_t)(c - 'A' + 10);
        else return 0;
        if (++digits > 64) return 0;
        uint64_t carry = d;
        for (int i = 0; i < 4; i++) {
            uint64_t next_c = r.v[i] >> 60;
            r.v[i] = (r.v[i] << 4) | carry;
            carry = next_c;
        }
    }
    *out = r;
    return digits > 0;
}

static inline void u256_to_hex(const u256_t *a, char out[65]) {
    snprintf(out, 65, "%016llx%016llx%016llx%016llx",
             (unsigned long long)a->v[3], (unsigned long long)a->v[2],
             (unsigned long long)a->v[1], (unsigned long long)a->v[0]);
}

static inline void u256_to_u32_limbs(const u256_t *a, uint32_t out[8]) {
    for (int i = 0; i < 4; i++) {
        out[2 * i]     = (uint32_t)(a->v[i] & 0xFFFFFFFFULL);
        out[2 * i + 1] = (uint32_t)(a->v[i] >> 32);
    }
}

static inline u256_t u256_from_u32_limbs(const uint32_t in[8]) {
    u256_t r;
    for (int i = 0; i < 4; i++) {
        r.v[i] = (uint64_t)in[2 * i] | ((uint64_t)in[2 * i + 1] << 32);
    }
    return r;
}

/* ======================== Field F_p Arithmetic ======================== */

static inline void fe_add(u256_t *r, const u256_t *a, const u256_t *b) {
    if (u256_add_raw(r, a, b) || u256_cmp(r, &K1_P) >= 0) {
        u256_sub_raw(r, r, &K1_P);
    }
}

static inline void fe_sub(u256_t *r, const u256_t *a, const u256_t *b) {
    if (u256_sub_raw(r, a, b)) {
        u256_add_raw(r, r, &K1_P);
    }
}

static inline void fe_neg(u256_t *r, const u256_t *a) {
    if (u256_is_zero(a)) *r = *a;
    else u256_sub_raw(r, &K1_P, a);
}

static inline void fe_reduce_512(u256_t *r, const uint64_t t[8]) {
    u128_t c;
    c = (u128_t)t[0] + (u128_t)t[4] * K1_C; r->v[0] = (uint64_t)c; c >>= 64;
    c += (u128_t)t[1] + (u128_t)t[5] * K1_C; r->v[1] = (uint64_t)c; c >>= 64;
    c += (u128_t)t[2] + (u128_t)t[6] * K1_C; r->v[2] = (uint64_t)c; c >>= 64;
    c += (u128_t)t[3] + (u128_t)t[7] * K1_C; r->v[3] = (uint64_t)c; c >>= 64;

    u128_t ov = c * K1_C;
    c = (u128_t)r->v[0] + (uint64_t)ov;          r->v[0] = (uint64_t)c; c >>= 64;
    c += (u128_t)r->v[1] + (uint64_t)(ov >> 64); r->v[1] = (uint64_t)c; c >>= 64;
    c += r->v[2];                                r->v[2] = (uint64_t)c; c >>= 64;
    c += r->v[3];                                r->v[3] = (uint64_t)c; c >>= 64;

    if (c) {
        u128_t c2 = (u128_t)r->v[0] + K1_C;
        r->v[0] = (uint64_t)c2; c2 >>= 64;
        for (int i = 1; i < 4 && c2; i++) {
            c2 += r->v[i]; r->v[i] = (uint64_t)c2; c2 >>= 64;
        }
    }
    if (u256_cmp(r, &K1_P) >= 0) {
        u256_sub_raw(r, r, &K1_P);
    }
}

static inline void fe_mul(u256_t *r, const u256_t *a, const u256_t *b) {
    uint64_t a0 = a->v[0], a1 = a->v[1], a2 = a->v[2], a3 = a->v[3];
    uint64_t b0 = b->v[0], b1 = b->v[1], b2 = b->v[2], b3 = b->v[3];
    uint64_t t[8];
    u128_t c;

    c = (u128_t)a0 * b0;        t[0] = (uint64_t)c; c >>= 64;
    c += (u128_t)a0 * b1;       t[1] = (uint64_t)c; c >>= 64;
    c += (u128_t)a0 * b2;       t[2] = (uint64_t)c; c >>= 64;
    c += (u128_t)a0 * b3;       t[3] = (uint64_t)c; t[4] = (uint64_t)(c >> 64);

    c = (u128_t)a1 * b0 + t[1]; t[1] = (uint64_t)c; c >>= 64;
    c += (u128_t)a1 * b1 + t[2]; t[2] = (uint64_t)c; c >>= 64;
    c += (u128_t)a1 * b2 + t[3]; t[3] = (uint64_t)c; c >>= 64;
    c += (u128_t)a1 * b3 + t[4]; t[4] = (uint64_t)c; t[5] = (uint64_t)(c >> 64);

    c = (u128_t)a2 * b0 + t[2]; t[2] = (uint64_t)c; c >>= 64;
    c += (u128_t)a2 * b1 + t[3]; t[3] = (uint64_t)c; c >>= 64;
    c += (u128_t)a2 * b2 + t[4]; t[4] = (uint64_t)c; c >>= 64;
    c += (u128_t)a2 * b3 + t[5]; t[5] = (uint64_t)c; t[6] = (uint64_t)(c >> 64);

    c = (u128_t)a3 * b0 + t[3]; t[3] = (uint64_t)c; c >>= 64;
    c += (u128_t)a3 * b1 + t[4]; t[4] = (uint64_t)c; c >>= 64;
    c += (u128_t)a3 * b2 + t[5]; t[5] = (uint64_t)c; c >>= 64;
    c += (u128_t)a3 * b3 + t[6]; t[6] = (uint64_t)c; t[7] = (uint64_t)(c >> 64);

    fe_reduce_512(r, t);
}

static inline void fe_sqr(u256_t *r, const u256_t *a) {
    uint64_t a0 = a->v[0], a1 = a->v[1], a2 = a->v[2], a3 = a->v[3];
    uint64_t t[8];
    u128_t c, d;

    c = (u128_t)a0 * a1;         t[1] = (uint64_t)c; c >>= 64;
    c += (u128_t)a0 * a2;        t[2] = (uint64_t)c; c >>= 64;
    c += (u128_t)a0 * a3;        t[3] = (uint64_t)c; t[4] = (uint64_t)(c >> 64);

    c = (u128_t)a1 * a2 + t[3];  t[3] = (uint64_t)c; c >>= 64;
    c += (u128_t)a1 * a3 + t[4]; t[4] = (uint64_t)c; t[5] = (uint64_t)(c >> 64);

    c = (u128_t)a2 * a3 + t[5];  t[5] = (uint64_t)c; t[6] = (uint64_t)(c >> 64);

    t[7] = t[6] >> 63;
    t[6] = (t[6] << 1) | (t[5] >> 63);
    t[5] = (t[5] << 1) | (t[4] >> 63);
    t[4] = (t[4] << 1) | (t[3] >> 63);
    t[3] = (t[3] << 1) | (t[2] >> 63);
    t[2] = (t[2] << 1) | (t[1] >> 63);
    t[1] <<= 1;

    d = (u128_t)a0 * a0; t[0] = (uint64_t)d; c = d >> 64;
    c += (u128_t)t[1]; t[1] = (uint64_t)c; c >>= 64;

    d = (u128_t)a1 * a1; c += (u128_t)(uint64_t)d + t[2]; t[2] = (uint64_t)c;
    c = (c >> 64) + (d >> 64) + t[3]; t[3] = (uint64_t)c; c >>= 64;

    d = (u128_t)a2 * a2; c += (u128_t)(uint64_t)d + t[4]; t[4] = (uint64_t)c;
    c = (c >> 64) + (d >> 64) + t[5]; t[5] = (uint64_t)c; c >>= 64;

    d = (u128_t)a3 * a3; c += (u128_t)(uint64_t)d + t[6]; t[6] = (uint64_t)c;
    c = (c >> 64) + (d >> 64); t[7] += (uint64_t)c;

    fe_reduce_512(r, t);
}

static inline void fe_sqrn(u256_t *r, const u256_t *a, int n) {
    *r = *a;
    for (int i = 0; i < n; i++) fe_sqr(r, r);
}

/* Exact secp256k1 addition chain for a^(p-2) mod p (255S + 15M) */
static inline void fe_inv(u256_t *r, const u256_t *a) {
    u256_t x2, x3, x6, x9, x11, x22, x44, x88, x176, x220, x223, t;
    fe_sqr(&t, a);     fe_mul(&x2, &t, a);
    fe_sqr(&t, &x2);   fe_mul(&x3, &t, a);
    fe_sqrn(&t, &x3, 3);  fe_mul(&x6, &t, &x3);
    fe_sqrn(&t, &x6, 3);  fe_mul(&x9, &t, &x3);
    fe_sqrn(&t, &x9, 2);  fe_mul(&x11, &t, &x2);
    fe_sqrn(&t, &x11, 11); fe_mul(&x22, &t, &x11);
    fe_sqrn(&t, &x22, 22); fe_mul(&x44, &t, &x22);
    fe_sqrn(&t, &x44, 44); fe_mul(&x88, &t, &x44);
    fe_sqrn(&t, &x88, 88); fe_mul(&x176, &t, &x88);
    fe_sqrn(&t, &x176, 44); fe_mul(&x220, &t, &x44);
    fe_sqrn(&t, &x220, 3);  fe_mul(&x223, &t, &x3);
    /* Remaining 33 bits of p-2 = 0xFFFFFFFEFFFFFC2D -> top 223 ones, then 0, then 22 ones, then 0000101101 */
    fe_sqrn(&t, &x223, 23); fe_mul(&t, &t, &x22);
    fe_sqrn(&t, &t, 5);     fe_mul(&t, &t, a);
    fe_sqrn(&t, &t, 3);     fe_mul(&t, &t, &x2);
    fe_sqrn(&t, &t, 2);     fe_mul(r, &t, a);
}

/* ======================== Scalar mod r Arithmetic ======================== */

static inline void sc_add(u256_t *res, const u256_t *a, const u256_t *b) {
    if (u256_add_raw(res, a, b) || u256_cmp(res, &K1_R) >= 0) {
        u256_sub_raw(res, res, &K1_R);
    }
}

static inline void sc_sub(u256_t *res, const u256_t *a, const u256_t *b) {
    if (u256_sub_raw(res, a, b)) {
        u256_add_raw(res, res, &K1_R);
    }
}

static inline void sc_neg(u256_t *res, const u256_t *a) {
    if (u256_is_zero(a)) *res = *a;
    else u256_sub_raw(res, &K1_R, a);
}

static inline u256_t sc_from_i64(int64_t x) {
    if (x >= 0) return u256_from_u64((uint64_t)x);
    u256_t pos = u256_from_u64((uint64_t)(-(i128_t)x));
    u256_t r;
    sc_neg(&r, &pos);
    return r;
}

static inline u256_t sc_from_i128(i128_t x) {
    int neg = (x < 0);
    u128_t mag = neg ? (u128_t)(-x) : (u128_t)x;
    u256_t v = {{ (uint64_t)mag, (uint64_t)(mag >> 64), 0, 0 }};
    if (neg && !u256_is_zero(&v)) sc_neg(&v, &v);
    return v;
}

/* Exact 256-bit multiplication mod r (rarely called: collision resolution & verification) */
static inline void sc_mul(u256_t *res, const u256_t *a, const u256_t *b) {
    u256_t acc = U256_ZERO;
    u256_t cur = *a;
    if (u256_cmp(&cur, &K1_R) >= 0) u256_sub_raw(&cur, &cur, &K1_R);
    for (int limb = 0; limb < 4; limb++) {
        uint64_t w = b->v[limb];
        for (int bit = 0; bit < 64; bit++) {
            if ((w >> bit) & 1ULL) sc_add(&acc, &acc, &cur);
            sc_add(&cur, &cur, &cur);
        }
    }
    *res = acc;
}

static inline void sc_inv(u256_t *res, const u256_t *a) {
    /* r - 2 */
    u256_t exp = K1_R;
    u256_t two = u256_from_u64(2);
    u256_sub_raw(&exp, &exp, &two);
    u256_t acc = U256_ONE;
    u256_t base = *a;
    for (int limb = 0; limb < 4; limb++) {
        uint64_t w = exp.v[limb];
        for (int bit = 0; bit < 64; bit++) {
            if ((w >> bit) & 1ULL) sc_mul(&acc, &acc, &base);
            sc_mul(&base, &base, &base);
        }
    }
    *res = acc;
}

/* ======================== Elliptic Curve Arithmetic ======================== */

static inline int ec_on_curve(const ec_pt_t *P) {
    if (P->inf) return 1;
    if (u256_cmp(&P->x, &K1_P) >= 0 || u256_cmp(&P->y, &K1_P) >= 0) return 0;
    u256_t y2, x2, x3, rhs, seven = u256_from_u64(7);
    fe_sqr(&y2, &P->y);
    fe_sqr(&x2, &P->x);
    fe_mul(&x3, &x2, &P->x);
    fe_add(&rhs, &x3, &seven);
    return u256_eq(&y2, &rhs);
}

static inline ec_pt_t ec_neg(ec_pt_t P) {
    if (!P.inf) fe_neg(&P.y, &P.y);
    return P;
}

static inline ec_pt_t ec_phi(ec_pt_t P) {
    if (!P.inf) fe_mul(&P.x, &P.x, &K1_BETA);
    return P;
}

static inline ec_pt_t ec_add(const ec_pt_t *P, const ec_pt_t *Q) {
    if (P->inf) return *Q;
    if (Q->inf) return *P;
    u256_t dx, dy, lam, lam2, x3, y3;
    if (u256_eq(&P->x, &Q->x)) {
        if (!u256_eq(&P->y, &Q->y) || u256_is_zero(&P->y)) {
            ec_pt_t o = { U256_ZERO, U256_ZERO, 1 };
            return o;
        }
        /* Doubling: lam = 3*x^2 / (2*y) */
        u256_t x2, num, den, inv_den;
        fe_sqr(&x2, &P->x);
        fe_add(&num, &x2, &x2);
        fe_add(&num, &num, &x2);
        fe_add(&den, &P->y, &P->y);
        fe_inv(&inv_den, &den);
        fe_mul(&lam, &num, &inv_den);
    } else {
        u256_t inv_dx;
        fe_sub(&dx, &Q->x, &P->x);
        fe_sub(&dy, &Q->y, &P->y);
        fe_inv(&inv_dx, &dx);
        fe_mul(&lam, &dy, &inv_dx);
    }
    fe_sqr(&lam2, &lam);
    fe_sub(&x3, &lam2, &P->x);
    fe_sub(&x3, &x3, &Q->x);
    fe_sub(&dx, &P->x, &x3);
    fe_mul(&y3, &lam, &dx);
    fe_sub(&y3, &y3, &P->y);
    ec_pt_t R = { x3, y3, 0 };
    return R;
}

static inline ec_pt_t ec_mul_u256(const ec_pt_t *P, const u256_t *k) {
    ec_pt_t acc = { U256_ZERO, U256_ZERO, 1 };
    ec_pt_t cur = *P;
    for (int limb = 0; limb < 4; limb++) {
        uint64_t w = k->v[limb];
        for (int bit = 0; bit < 64; bit++) {
            if ((w >> bit) & 1ULL) acc = ec_add(&acc, &cur);
            cur = ec_add(&cur, &cur);
        }
    }
    return acc;
}

static inline ec_pt_t ec_mul_i64(const ec_pt_t *P, int64_t k) {
    if (k == 0) {
        ec_pt_t o = { U256_ZERO, U256_ZERO, 1 };
        return o;
    }
    int neg = (k < 0);
    uint64_t uk = neg ? (uint64_t)(-(i128_t)k) : (uint64_t)k;
    u256_t kv = u256_from_u64(uk);
    ec_pt_t r = ec_mul_u256(P, &kv);
    return neg ? ec_neg(r) : r;
}

/*
 * Montgomery Batch Affine Addition: out[i] = A[i] + B[i] for i = 0..n-1.
 * Handles edge cases (inf or x_A == x_B) transparently with exact fallback.
 * Uses only 1 fe_inv + 3*n + 2*n + n = 6*n multiplications/squarings!
 */
static inline void ec_batch_add(ec_pt_t *out, const ec_pt_t *A, const ec_pt_t *B,
                                int n, u256_t *dx_buf, u256_t *pref_buf, int *idx_buf) {
    int m = 0;
    u256_t acc = U256_ONE;
    for (int i = 0; i < n; i++) {
        if (A[i].inf || B[i].inf || u256_eq(&A[i].x, &B[i].x)) {
            out[i] = ec_add(&A[i], &B[i]);
            continue;
        }
        fe_sub(&dx_buf[m], &B[i].x, &A[i].x);
        pref_buf[m] = acc;
        fe_mul(&acc, &acc, &dx_buf[m]);
        idx_buf[m] = i;
        m++;
    }
    if (m == 0) return;
    u256_t inv_acc;
    fe_inv(&inv_acc, &acc);
    for (int k = m - 1; k >= 0; k--) {
        int i = idx_buf[k];
        u256_t inv_dx, dy, lam, lam2, x3, y3, t;
        fe_mul(&inv_dx, &inv_acc, &pref_buf[k]);
        fe_mul(&inv_acc, &inv_acc, &dx_buf[k]);
        fe_sub(&dy, &B[i].y, &A[i].y);
        fe_mul(&lam, &dy, &inv_dx);
        fe_sqr(&lam2, &lam);
        fe_sub(&x3, &lam2, &A[i].x);
        fe_sub(&x3, &x3, &B[i].x);
        fe_sub(&t, &A[i].x, &x3);
        fe_mul(&y3, &lam, &t);
        fe_sub(&y3, &y3, &A[i].y);
        out[i].x = x3;
        out[i].y = y3;
        out[i].inf = 0;
    }
}

/* ======================== 1-M_p D_6 Canonicalization & Z[omega] ======================== */

/*
 * Canonicalize P in E(F_p) / mu_6 using ONLY 1 field multiplication:
 *   x0 = x, x1 = beta*x (1 M_p), x2 = -(x0 + x1) mod p (0 M_p).
 * Returns j in {0, 1, 2} (power of phi) and sets *neg_out in {0, 1} (y parity).
 */
static inline int ec_canon_w6(ec_pt_t *P, int *neg_out) {
    if (P->inf) { *neg_out = 0; return 0; }
    u256_t x0 = P->x;
    u256_t x1, s, x2;
    fe_mul(&x1, &x0, &K1_BETA);
    fe_add(&s, &x0, &x1);
    fe_neg(&x2, &s);

    int j = 0;
    u256_t xmin = x0;
    if (u256_cmp(&x1, &xmin) < 0) { xmin = x1; j = 1; }
    if (u256_cmp(&x2, &xmin) < 0) { xmin = x2; j = 2; }
    P->x = xmin;

    int neg = (int)(P->y.v[0] & 1ULL);
    if (neg) fe_neg(&P->y, &P->y);
    *neg_out = neg;
    return j;
}

/* Naive 2-M_p canonicalization (for microbench comparison only) */
static inline int ec_canon_w6_naive2m(ec_pt_t *P, int *neg_out) {
    if (P->inf) { *neg_out = 0; return 0; }
    u256_t x0 = P->x, x1, x2;
    fe_mul(&x1, &x0, &K1_BETA);
    fe_mul(&x2, &x0, &K1_BETA2);
    int j = 0;
    u256_t xmin = x0;
    if (u256_cmp(&x1, &xmin) < 0) { xmin = x1; j = 1; }
    if (u256_cmp(&x2, &xmin) < 0) { xmin = x2; j = 2; }
    P->x = xmin;
    int neg = (int)(P->y.v[0] & 1ULL);
    if (neg) fe_neg(&P->y, &P->y);
    *neg_out = neg;
    return j;
}

static inline int ec_canon_w2(ec_pt_t *P) {
    if (P->inf) return 0;
    int neg = (int)(P->y.v[0] & 1ULL);
    if (neg) fe_neg(&P->y, &P->y);
    return neg;
}

/*
 * Multiply (c1 + c2*omega) in Z[omega] (omega^2 + omega + 1 = 0) by (-1)^neg * omega^j:
 *   j = 1: omega*(a + b*omega)   = (-b) + (a - b)*omega
 *   j = 2: omega^2*(a + b*omega) = (b - a) + (-a)*omega
 */
static inline void eis_mul_unit_i64(int64_t *c1, int64_t *c2, int j, int neg) {
    int64_t a = *c1, b = *c2;
    int64_t r1 = a, r2 = b;
    if (j == 1)      { r1 = -b;    r2 = a - b; }
    else if (j == 2) { r1 = b - a; r2 = -a;    }
    if (neg)         { r1 = -r1;   r2 = -r2;   }
    *c1 = r1;
    *c2 = r2;
}

/* Compact 3-bit unit code for wild multiplier u in {0=Tame, 1..6 = (+1,+w,+w^2,-1,-w,-w^2)} */
static inline void eis_unit_to_coords(uint8_t u_code, int64_t *u1, int64_t *u2) {
    static const int8_t U1[7] = { 0,  1,  0, -1, -1,  0,  1 };
    static const int8_t U2[7] = { 0,  0,  1, -1,  0, -1,  1 };
    *u1 = U1[u_code];
    *u2 = U2[u_code];
}

static inline uint8_t eis_unit_mul(uint8_t u_code, int j, int neg) {
    if (u_code == 0) return 0;
    int idx = (int)u_code - 1;        /* 0..5: neg_bit*3 + pow_w */
    int nb  = (idx / 3) ^ (neg & 1);
    int pw  = (idx % 3 + j) % 3;
    return (uint8_t)(1 + nb * 3 + pw);
}

/* Convert (a1 + a2*lambda) mod r to u256_t */
static inline u256_t sc_from_glv(int64_t a1, int64_t a2) {
    u256_t s1 = sc_from_i64(a1);
    u256_t s2 = sc_from_i64(a2);
    u256_t prod, res;
    sc_mul(&prod, &s2, &K1_LAMBDA);
    sc_add(&res, &s1, &prod);
    return res;
}

/*
 * Recover secret x mod r from a collision:
 *   [u1_A + u2_A*lambda]Q + [a1_A + a2_A*lambda]G == [u1_B + u2_B*lambda]Q + [a1_B + a2_B*lambda]G
 * => [(u1_A - u1_B) + (u2_A - u2_B)*lambda] * x == (a1_B - a1_A) + (a2_B - a2_A)*lambda (mod r)
 * Returns 1 if denominator != 0 and x recovered, 0 if degenerate collision.
 */
static inline int recover_glv_scalar(int64_t du1, int64_t du2,
                                     int64_t da1, int64_t da2,
                                     u256_t *x_out) {
    u256_t den = sc_from_glv(du1, du2);
    if (u256_is_zero(&den)) return 0;
    u256_t num = sc_from_glv(da1, da2);
    u256_t inv_den;
    sc_inv(&inv_den, &den);
    sc_mul(x_out, &num, &inv_den);
    return 1;
}

/* Recover secret x mod r for 1D collision: du * x == da (mod r), supporting i128 offsets */
static inline int recover_1d_scalar(int64_t du, i128_t da, u256_t *x_out) {
    if (du == 0) return 0;
    u256_t den = sc_from_i64(du);
    u256_t num = sc_from_i128(da);
    u256_t inv_den;
    sc_inv(&inv_den, &den);
    sc_mul(x_out, &num, &inv_den);
    return 1;
}

/* ======================== Fast PRNG & Hash Mix ======================== */

typedef struct { uint64_t s[4]; } rng_t;

static inline uint64_t rotl64(uint64_t x, int k) {
    return (x << k) | (x >> (64 - k));
}

static inline uint64_t rng_next(rng_t *r) {
    uint64_t res = rotl64(r->s[1] * 5ULL, 7) * 9ULL;
    uint64_t t = r->s[1] << 17;
    r->s[2] ^= r->s[0];
    r->s[3] ^= r->s[1];
    r->s[1] ^= r->s[2];
    r->s[0] ^= r->s[3];
    r->s[2] ^= t;
    r->s[3] = rotl64(r->s[3], 45);
    return res;
}

static inline void rng_init(rng_t *r, uint64_t seed) {
    for (int i = 0; i < 4; i++) {
        seed += 0x9E3779B97F4A7C15ULL;
        uint64_t z = seed;
        z = (z ^ (z >> 30)) * 0xBF58476D1CE4E5B9ULL;
        z = (z ^ (z >> 27)) * 0x94D049BB133111EBULL;
        r->s[i] = z ^ (z >> 31);
    }
}

/* Shared deterministic hash mixer (IDENTICAL on CPU and Metal/CUDA GPU!) */
static inline uint64_t mix64_u32(uint32_t x0, uint32_t x1, uint64_t salt) {
    uint64_t z = (((uint64_t)x1 << 32) | (uint64_t)x0) ^ salt;
    z ^= z >> 30;
    z *= 0xBF58476D1CE4E5B9ULL;
    z ^= z >> 27;
    z *= 0x94D049BB133111EBULL;
    return z ^ (z >> 31);
}

static inline uint64_t mix64_ptx(const u256_t *x, uint64_t salt) {
    uint32_t x0 = (uint32_t)(x->v[0] & 0xFFFFFFFFULL);
    uint32_t x1 = (uint32_t)(x->v[0] >> 32);
    return mix64_u32(x0, x1, salt);
}

/* Exact uniform sampling of Eisenstein integers in B_R: a^2 - a*b + b^2 <= R^2 */
static inline void sample_glv_ball(rng_t *rng, int64_t R, int64_t *k1_out, int64_t *k2_out) {
    if (R <= 0) { *k1_out = 0; *k2_out = 0; return; }
    /* Bounding box: |a|, |b| <= ceil(2*R / sqrt(3)) */
    int64_t B = (int64_t)ceil((double)R * 1.1547005383792517) + 1;
    uint64_t span = (uint64_t)(2 * B + 1);
    u128_t R2 = (u128_t)R * (u128_t)R;
    while (1) {
        int64_t a = (int64_t)(rng_next(rng) % span) - B;
        int64_t b = (int64_t)(rng_next(rng) % span) - B;
        i128_t nm = (i128_t)a * a - (i128_t)a * b + (i128_t)b * b;
        if (nm >= 0 && (u128_t)nm <= R2) {
            *k1_out = a;
            *k2_out = b;
            return;
        }
    }
}

/* Approximate exact cardinality |B_R| ~ (2*pi/sqrt(3)) * R^2 */
static inline double glv_ball_size_est(int64_t R) {
    return 3.6275987284684357 * (double)R * (double)R;
}

/* Choose radius R so |B_R| ~= 2^bits */
static inline int64_t glv_radius_for_bits(int bits) {
    double N = ldexp(1.0, bits);
    return (int64_t)llround(sqrt(N / 3.6275987284684357));
}

/* ======================== Fast Radix-256 Scalar Mul Tables ======================== */

typedef struct {
    ec_pt_t G_rad[8][256];
    ec_pt_t PhiG_rad[8][256];
    ec_pt_t G;
    ec_pt_t PhiG;
} k1_tables_t;

static inline void k1_tables_init(k1_tables_t *tbl) {
    tbl->G = (ec_pt_t){ K1_GX, K1_GY, 0 };
    tbl->PhiG = ec_phi(tbl->G);
    ec_pt_t bg = tbl->G;
    ec_pt_t bp = tbl->PhiG;
    for (int r = 0; r < 8; r++) {
        tbl->G_rad[r][0]    = (ec_pt_t){ U256_ZERO, U256_ZERO, 1 };
        tbl->PhiG_rad[r][0] = (ec_pt_t){ U256_ZERO, U256_ZERO, 1 };
        for (int b = 1; b < 256; b++) {
            tbl->G_rad[r][b]    = ec_add(&tbl->G_rad[r][b - 1], &bg);
            tbl->PhiG_rad[r][b] = ec_add(&tbl->PhiG_rad[r][b - 1], &bp);
        }
        /* Advance base by 256x (8 doublings) */
        for (int d = 0; d < 8; d++) {
            bg = ec_add(&bg, &bg);
            bp = ec_add(&bp, &bp);
        }
    }
}

static inline ec_pt_t k1_fast_mul_1d(const k1_tables_t *tbl, int64_t k, uint64_t *ops) {
    if (k == 0) return (ec_pt_t){ U256_ZERO, U256_ZERO, 1 };
    int neg = (k < 0);
    uint64_t uk = neg ? (uint64_t)(-(i128_t)k) : (uint64_t)k;
    ec_pt_t acc = { U256_ZERO, U256_ZERO, 1 };
    for (int r = 0; r < 8 && uk; r++, uk >>= 8) {
        uint8_t byte = (uint8_t)(uk & 0xFF);
        if (byte) {
            if (acc.inf) acc = tbl->G_rad[r][byte];
            else { acc = ec_add(&acc, &tbl->G_rad[r][byte]); if (ops) (*ops)++; }
        }
    }
    return neg ? ec_neg(acc) : acc;
}

static inline ec_pt_t k1_fast_mul_2d(const k1_tables_t *tbl, int64_t k1, int64_t k2, uint64_t *ops) {
    ec_pt_t p1 = k1_fast_mul_1d(tbl, k1, ops);
    if (k2 == 0) return p1;
    int neg2 = (k2 < 0);
    uint64_t u2 = neg2 ? (uint64_t)(-(i128_t)k2) : (uint64_t)k2;
    ec_pt_t p2 = { U256_ZERO, U256_ZERO, 1 };
    for (int r = 0; r < 8 && u2; r++, u2 >>= 8) {
        uint8_t byte = (uint8_t)(u2 & 0xFF);
        if (byte) {
            if (p2.inf) p2 = tbl->PhiG_rad[r][byte];
            else { p2 = ec_add(&p2, &tbl->PhiG_rad[r][byte]); if (ops) (*ops)++; }
        }
    }
    if (neg2) p2 = ec_neg(p2);
    if (p1.inf) return p2;
    if (p2.inf) return p1;
    if (ops) (*ops)++;
    return ec_add(&p1, &p2);
}

/* ======================== Mandatory Runtime Precondition Self-Test ======================== */

static inline void secp256k1_assert_invariants(void) {
    ec_pt_t G = { K1_GX, K1_GY, 0 };
    assert(ec_on_curve(&G));

    /* Assert [r]G == O (exact prime group order) */
    ec_pt_t rG = ec_mul_u256(&G, &K1_R);
    assert(rG.inf == 1);

    /* Assert beta^3 == 1 (mod p) and 1 + beta + beta^2 == 0 (mod p) */
    u256_t b2, b3, sum;
    fe_mul(&b2, &K1_BETA, &K1_BETA);
    assert(u256_eq(&b2, &K1_BETA2));
    fe_mul(&b3, &b2, &K1_BETA);
    assert(u256_eq(&b3, &U256_ONE));
    fe_add(&sum, &U256_ONE, &K1_BETA);
    fe_add(&sum, &sum, &K1_BETA2);
    assert(u256_is_zero(&sum));

    /* Assert lambda^2 + lambda + 1 == 0 (mod r) */
    u256_t l2, lsum;
    sc_mul(&l2, &K1_LAMBDA, &K1_LAMBDA);
    sc_add(&lsum, &l2, &K1_LAMBDA);
    sc_add(&lsum, &lsum, &U256_ONE);
    assert(u256_is_zero(&lsum));

    /* Assert phi(G) == [lambda]G */
    ec_pt_t phiG = ec_phi(G);
    ec_pt_t lamG = ec_mul_u256(&G, &K1_LAMBDA);
    assert(!phiG.inf && !lamG.inf && u256_eq(&phiG.x, &lamG.x) && u256_eq(&phiG.y, &lamG.y));

    /* Assert 1-M_p D_6 canonicalization matches naive 2-M_p on all 6 orbit members */
    ec_pt_t orb[6] = {
        G, ec_phi(G), ec_phi(ec_phi(G)),
        ec_neg(G), ec_neg(ec_phi(G)), ec_neg(ec_phi(ec_phi(G)))
    };
    ec_pt_t ref = orb[0];
    int ref_neg = 0;
    ec_canon_w6(&ref, &ref_neg);
    for (int i = 0; i < 6; i++) {
        ec_pt_t a = orb[i], b = orb[i];
        int na = 0, nb = 0;
        int ja = ec_canon_w6(&a, &na);
        int jb = ec_canon_w6_naive2m(&b, &nb);
        assert(ja == jb && na == nb);
        assert(u256_eq(&a.x, &ref.x) && u256_eq(&a.y, &ref.y));
        assert(u256_eq(&b.x, &ref.x) && u256_eq(&b.y, &ref.y));
    }

    /* Assert Fermat inversion against known test vector */
    u256_t inv_gx, chk;
    fe_inv(&inv_gx, &K1_GX);
    fe_mul(&chk, &inv_gx, &K1_GX);
    assert(u256_eq(&chk, &U256_ONE));
}

#endif /* SECP256K1_FE_H */
