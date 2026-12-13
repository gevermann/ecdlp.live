use crate::curves::CurveId;
use crate::rfc6979::{bits2int, is_low_s, normalize_low_s, Rfc6979Sha256};
use num_bigint::BigUint;
use num_traits::{One, Zero};
use sha2::{Digest, Sha256, Sha512};

/// RFC 9380 map family used to derive NUMS challenge points on BigWeierstrassCurve.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum H2cMapKind {
    Sswu,
    SswuSha512,
    Svdw,
    SvdwSha512,
    Bls12381G1,
}

/// Unified BigUint short Weierstrass curve arithmetic (p ≡ 3 mod 4) covering:
///   Prime track stepping stones (a = p - 3, h = 1, SSWU):
///   - ECDLP-80  (p = 2^80 - 65, b = 5, prime n < 2^80, Z = -4, L = 26)
///   - ECDLP-96  (p = 2^96 - 17, b = 73, prime n < 2^96, Z = -4, L = 28)
///   - secp112r1 (SEC 2 v2, Z = +14, L = 30)
///   - P-160     (SEC 2 secp160r1, 161-bit order n => scalar_bytes = 21, Z = +3, L = 36)
///   - P-192     (FIPS 186-4 secp192r1, Z = -5, L = 40)
///   Pairing-friendly track (G1 prime-order r subgroup):
///   - SS-128    (Supersingular y^2 = x^3 + x, k = 2, h = 4, SVDW Z = 4, L = 32)
///   - SS-192    (Supersingular y^2 = x^3 + x, k = 2, h = 4, SVDW Z = -3, L = 40)
///   - SS-256    (Supersingular y^2 = x^3 + x, k = 2, h = 4, SVDW Z = -1, L = 48)
///   - MNT4-126  (Ordinary MNT4 a = p - 3, k = 4, h = 1, CM D = 684811, SSWU Z = -7, L = 32)
///   - BN-128    (Barreto-Naehrig y^2 = x^3 + 3, k = 12, h = 1, SVDW Z = 1, L = 32)
///   - BN254     (alt_bn128 y^2 = x^3 + 3, k = 12, h = 1, SVDW Z = 1, L = 48)
///   - BLS12-381 (IRTF CFRG y^2 = x^3 + 4, k = 12, 381b p, 255b r, RFC 9380 §8.8.1 SSWU+11-iso)
#[derive(Debug, Clone)]
pub struct BigWeierstrassCurve {
    pub id: CurveId,
    pub coord_bytes: usize,
    pub scalar_bytes: usize,
    pub h2c_map: H2cMapKind,
    pub z_signed: i64,
    pub h2c_l_bytes: usize,
    pub p: BigUint,
    pub a: BigUint,
    pub b: BigUint,
    pub n: BigUint,
    pub h: BigUint,
    pub gx: BigUint,
    pub gy: BigUint,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum BigPoint {
    Inf,
    Affine(BigUint, BigUint),
}

fn from_hex(h: &str) -> BigUint {
    BigUint::parse_bytes(h.as_bytes(), 16).expect("valid hex constant")
}

fn encode_fixed_be(v: &BigUint, len: usize) -> Vec<u8> {
    let raw = v.to_bytes_be();
    let mut out = vec![0u8; len];
    let start = len.saturating_sub(raw.len());
    let src_start = raw.len().saturating_sub(len);
    out[start..].copy_from_slice(&raw[src_start..]);
    out
}

impl BigWeierstrassCurve {
    pub fn for_curve(id: CurveId) -> Option<Self> {
        match id {
            // Deterministic NUMS 80-bit Crandall prime:
            // p = 2^80 - 65 ≡ 3 (mod 4), a = p - 3, smallest b >= 1 with prime n < 2^80 (b = 5),
            // smallest gx >= 2 with even gy (gx = 7), RFC 9380 Appendix H.2 Z = -4, L = 26.
            CurveId::Ecdlp80 => Some(Self {
                id,
                coord_bytes: 10,
                scalar_bytes: 10,
                h2c_map: H2cMapKind::Sswu,
                z_signed: -4,
                h2c_l_bytes: 26,
                p: from_hex("ffffffffffffffffffbf"),
                a: from_hex("ffffffffffffffffffbc"),
                b: from_hex("05"),
                n: from_hex("fffffffffe820ef79bab"),
                h: BigUint::one(),
                gx: from_hex("07"),
                gy: from_hex("1112b53010172edf2664"),
            }),
            // Deterministic NUMS 96-bit Crandall prime:
            // p = 2^96 - 17 ≡ 3 (mod 4), a = p - 3, smallest b >= 1 with prime n < 2^96 (b = 73),
            // smallest gx >= 2 with even gy (gx = 2), RFC 9380 Appendix H.2 Z = -4, L = 28.
            CurveId::Ecdlp96 => Some(Self {
                id,
                coord_bytes: 12,
                scalar_bytes: 12,
                h2c_map: H2cMapKind::Sswu,
                z_signed: -4,
                h2c_l_bytes: 28,
                p: from_hex("ffffffffffffffffffffffef"),
                a: from_hex("ffffffffffffffffffffffec"),
                b: from_hex("49"),
                n: from_hex("ffffffffffffc9e15e67db59"),
                h: BigUint::one(),
                gx: from_hex("02"),
                gy: from_hex("6eaad194bd901851b2f6cfaa"),
            }),
            // Historic 1997 Certicom ECCp-109 Level I Challenge (broken Nov 2002 by Monico et al.):
            // 109-bit prime p ≡ 1 (mod 8), prime order n (h = 1), RFC 9380 SSWU Z = +3, L = 30.
            CurveId::Eccp109 => Some(Self {
                id,
                coord_bytes: 14,
                scalar_bytes: 14,
                h2c_map: H2cMapKind::Sswu,
                z_signed: 3,
                h2c_l_bytes: 30,
                p: from_hex("1bd579792b380b5b521e6d9fb599"),
                a: from_hex("0fd4c926fd178e9805e663021744"),
                b: from_hex("153d3cbb508ffe3a7f31ff4faffd"),
                n: from_hex("1bd579792b380b049c4d13a75ae5"),
                h: BigUint::one(),
                gx: from_hex("04cc974ebbcbfdc3636feb9f11c7"),
                gy: from_hex("07611b0eb1229c0bfc5f35521692"),
            }),
            CurveId::Secp112r1 => Some(Self {
                id,
                coord_bytes: 14,
                scalar_bytes: 14,
                h2c_map: H2cMapKind::Sswu,
                z_signed: 14,
                h2c_l_bytes: 30,
                p: from_hex("db7c2abf62e35e668076bead208b"),
                a: from_hex("db7c2abf62e35e668076bead2088"),
                b: from_hex("659ef8ba043916eede8911702b22"),
                n: from_hex("db7c2abf62e35e7628dfac6561c5"),
                h: BigUint::one(),
                gx: from_hex("09487239995a5ee76b55f9c2f098"),
                gy: from_hex("a89ce5af8724c0a23e0e0ff77500"),
            }),
            // CFRG RFC 7748 NUMS Montgomery curve v^2 = u^3 + 163634 u^2 + u over F_{2^125 - 9}
            // in birational short Weierstrass form (X = u + A/3, Y = v); cofactor h = 4; generator at u = 25.
            CurveId::Curve125 => Some(Self {
                id,
                coord_bytes: 16,
                scalar_bytes: 16,
                h2c_map: H2cMapKind::Sswu,
                z_signed: -2,
                h2c_l_bytes: 32,
                p: from_hex("1ffffffffffffffffffffffffffffff7"),
                a: from_hex("15555555555555555555555341571e0f"),
                b: from_hex("0f684bda12f684bda1308f79f3c0fd9b"),
                n: from_hex("07fffffffffffffff86372349fbba0eb"),
                h: BigUint::from(4u32),
                gx: from_hex("15555555555555555555555555562a79"),
                gy: from_hex("0b976324a6df18ef4c6bca2f90249a7e"),
            }),
            // Certicom 1997 Level I Challenge ECCp-131 (still unsolved)
            CurveId::Eccp131 => Some(Self {
                id,
                coord_bytes: 17,
                scalar_bytes: 17,
                h2c_map: H2cMapKind::Sswu,
                z_signed: 6,
                h2c_l_bytes: 33,
                p: from_hex("048e1d43f293469e33194c43186b3abc0b"),
                a: from_hex("041cb121ce2b31f608a76fc8f23d73cb66"),
                b: from_hex("02f74f717e8dec90991e5ea9b2ff03da58"),
                n: from_hex("048e1d43f293469e317f7ed728f6b8e6f1"),
                h: BigUint::one(),
                gx: from_hex("03df84a96b5688ef574fa91a32e197198a"),
                gy: from_hex("014721161917a44fb7b4626f36f0942e71"),
            }),
            // Prime-field Koblitz curve y^2 = x^3 + 7 over F_{2^144 - 1869} (arXiv:2508.14011, GLV)
            CurveId::Secp144k1 => Some(Self {
                id,
                coord_bytes: 18,
                scalar_bytes: 18,
                h2c_map: H2cMapKind::Svdw,
                z_signed: -1,
                h2c_l_bytes: 34,
                p: from_hex("fffffffffffffffffffffffffffffffff8b3"),
                a: BigUint::zero(),
                b: BigUint::from(7u32),
                n: from_hex("fffffffffffffffffe75f6f0f0c72fe841d1"),
                h: BigUint::one(),
                gx: from_hex("b33f4f69a88768a79d3f029c3928d61ff18d"),
                gy: from_hex("29c5fdf724157d6b1bcca8a783ff6d7676c3"),
            }),
            CurveId::P160 => Some(Self {
                id,
                coord_bytes: 20,
                scalar_bytes: 21,
                h2c_map: H2cMapKind::Sswu,
                z_signed: 3,
                h2c_l_bytes: 36,
                p: from_hex("ffffffffffffffffffffffffffffffff7fffffff"),
                a: from_hex("ffffffffffffffffffffffffffffffff7ffffffc"),
                b: from_hex("1c97befc54bd7a8b65acf89f81d4d4adc565fa45"),
                n: from_hex("0100000000000000000001f4c8f927aed3ca752257"),
                h: BigUint::one(),
                gx: from_hex("4a96b5688ef573284664698968c38bb913cbfc82"),
                gy: from_hex("23a628553168947d59dcc912042351377ac5fb32"),
            }),
            CurveId::P192 => Some(Self {
                id,
                coord_bytes: 24,
                scalar_bytes: 24,
                h2c_map: H2cMapKind::Sswu,
                z_signed: -5,
                h2c_l_bytes: 40,
                p: from_hex("fffffffffffffffffffffffffffffffeffffffffffffffff"),
                a: from_hex("fffffffffffffffffffffffffffffffefffffffffffffffc"),
                b: from_hex("64210519e59c80e70fa7e9ab72243049feb8deecc146b9b1"),
                n: from_hex("ffffffffffffffffffffffff99def836146bc9b1b4d22831"),
                h: BigUint::one(),
                gx: from_hex("188da80eb03090f67cbf20eb43a18800f4ff0afd82ff1012"),
                gy: from_hex("07192b95ffc8da78631011ed6b24cdd573f977a11e794811"),
            }),
            // Production RFC 5639 / BSI TR-03111 BrainpoolP256r1 (verifiable random prime from pi, h = 1, RFC 9380 §6.6.2 SSWU Z = -2, L = 48)
            CurveId::BrainpoolP256r1 => Some(Self {
                id,
                coord_bytes: 32,
                scalar_bytes: 32,
                h2c_map: H2cMapKind::Sswu,
                z_signed: -2,
                h2c_l_bytes: 48,
                p: from_hex("a9fb57dba1eea9bc3e660a909d838d726e3bf623d52620282013481d1f6e5377"),
                a: from_hex("7d5a0975fc2c3057eef67530417affe7fb8055c126dc5c6ce94a4b44f330b5d9"),
                b: from_hex("26dc5c6ce94a4b44f330b5d9bbd77cbf958416295cf7e1ce6bccdc18ff8c07b6"),
                n: from_hex("a9fb57dba1eea9bc3e660a909d838d718c397aa3b561a6f7901e0e82974856a7"),
                h: BigUint::one(),
                gx: from_hex("8bd2aeb9cb7e57cb2c4b482ffc81b7afb9de27e1e3bd23c23a4453bd9ace3262"),
                gy: from_hex("547ef835c3dac4fd97f8461a14611dc9c27745132ded8e545c1d54c72f046997"),
            }),
            // Production NIST P-521 (secp521r1): Mersenne prime p = 2^521 - 1, RFC 9380 §8.4 SSWU (SHA-512, Z = -4, L = 98)
            CurveId::P521 => Some(Self {
                id,
                coord_bytes: 66,
                scalar_bytes: 66,
                h2c_map: H2cMapKind::SswuSha512,
                z_signed: -4,
                h2c_l_bytes: 98,
                p: from_hex("01ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff"),
                a: from_hex("01fffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffc"),
                b: from_hex("0051953eb9618e1c9a1f929a21a0b68540eea2da725b99b315f3b8b489918ef109e156193951ec7e937b1652c0bd3bb1bf073573df883d2c34f1ef451fd46b503f00"),
                n: from_hex("01fffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffa51868783bf2f966b7fcc0148f709a5d03bb5c9b8899c47aebb6fb71e91386409"),
                h: BigUint::one(),
                gx: from_hex("00c6858e06b70404e9cd9e3ecb662395b4429c648139053fb521f828af606b4d3dbaa14b5e77efe75928fe1dc127a2ffa8de3348b3c1856a429bf97e7e31c2e5bd66"),
                gy: from_hex("011839296a789a3bc0045c8a5fb42c7d1bd998f54449579b446817afbd17273e662c97ee72995ef42640c550b9013fad0761353c7086a272c24088be94769fd16650"),
            }),
            // Supersingular k=2 auxiliary pairing curve (68-bit prime p ≡ 7 mod 8, 60-bit prime subgroup n, h = 216, 136-bit GF(p^2))
            CurveId::Ss68 => Some(Self {
                id,
                coord_bytes: 9,
                scalar_bytes: 8,
                h2c_map: H2cMapKind::Svdw,
                z_signed: 1,
                h2c_l_bytes: 25,
                p: from_hex("c9a5eb21bf1ad0167"),
                a: BigUint::one(),
                b: BigUint::zero(),
                n: from_hex("0eefd8873d903557"),
                h: BigUint::from(216u32),
                gx: from_hex("19"),
                gy: from_hex("5ff68a210bab86a18"),
            }),
            // Supersingular k=2 pairing curve with SHA-256 NUMS non-Crandall 128-bit prime p (GNFS target GF(p^2) = 256b)
            // Seed: SHA-256("ecdlp.live:v1:ss-128:prime")[:16] | 2^127 | 3, stepping by +4 to first (p, (p+1)/4) prime pair (step 1437)
            CurveId::Ss128 => Some(Self {
                id,
                coord_bytes: 16,
                scalar_bytes: 16,
                h2c_map: H2cMapKind::Svdw,
                z_signed: 4,
                h2c_l_bytes: 32,
                p: from_hex("91e871f6ce770231df3fcc62d6ef8a9b"),
                a: BigUint::one(),
                b: BigUint::zero(),
                n: from_hex("247a1c7db39dc08c77cff318b5bbe2a7"),
                h: BigUint::from(4u32),
                gx: from_hex("0b"),
                gy: from_hex("144770100b24a018c5569eb310504222"),
            }),
            // Supersingular k=2 pairing curve with SHA-256 NUMS 192-bit prime p:
            // (SHA-256("ecdlp.live:v1:ss-192:p:4141")[:24] & ~7) | 2^191 | 3 (p ≡ 3 mod 8, first valid counter 4141)
            CurveId::Ss192 => Some(Self {
                id,
                coord_bytes: 24,
                scalar_bytes: 24,
                h2c_map: H2cMapKind::Svdw,
                z_signed: -3,
                h2c_l_bytes: 40,
                p: from_hex("a51058bcd34160fc58257cbb0a1d6caa51175124e9fb106b"),
                a: BigUint::one(),
                b: BigUint::zero(),
                n: from_hex("2944162f34d0583f16095f2ec2875b2a9445d4493a7ec41b"),
                h: BigUint::from(4u32),
                gx: from_hex("0a"),
                gy: from_hex("1166767a3f18f3918c41770a3011b094e97ad0fbd9bb6bae"),
            }),
            // Supersingular k=2 pairing curve with SHA-256 NUMS 224-bit prime p (448b GF(p^2)):
            // top 224 bits of SHA-256("ecdlp.live:ss-224:prime:v1") with MSB=1 and p ≡ 3 (mod 4), stepped +51416
            CurveId::Ss224 => Some(Self {
                id,
                coord_bytes: 28,
                scalar_bytes: 28,
                h2c_map: H2cMapKind::Svdw,
                z_signed: 3,
                h2c_l_bytes: 44,
                p: from_hex("b58d5eb90ae6ae40242a7206f06e0fc53ed251897ca7a10c8a91a81b"),
                a: BigUint::one(),
                b: BigUint::zero(),
                n: from_hex("2d6357ae42b9ab90090a9c81bc1b83f14fb494625f29e84322a46a07"),
                h: BigUint::from(4u32),
                gx: from_hex("05"),
                gy: from_hex("5161daf40de37b5bb1827faa1c7fffd6a9bab585ad352e172d33e5f3"),
            }),
            // Supersingular k=2 pairing curve with SHA-256 NUMS 256-bit prime p:
            // (SHA-256("ecdlp.live:v1:ss-256:p:5503")[:32] & ~7) | 2^255 | 3 (p ≡ 3 mod 8, first valid counter 5503)
            CurveId::Ss256 => Some(Self {
                id,
                coord_bytes: 32,
                scalar_bytes: 32,
                h2c_map: H2cMapKind::Svdw,
                z_signed: -1,
                h2c_l_bytes: 48,
                p: from_hex("af3284467eae6496fafdf4d5083dd823803c95d4be09905c5002cfd9e54d458b"),
                a: BigUint::one(),
                b: BigUint::zero(),
                n: from_hex("2bcca1119fab9925bebf7d35420f7608e00f25752f8264171400b3f679535163"),
                h: BigUint::from(4u32),
                gx: from_hex("05"),
                gy: from_hex("64929ddd8aad8db897b103b93d1ce2142f4d012a7dbafa78d193b0728d79df3e"),
            }),
            // Ordinary Miyaji-Nakabayashi-Takano MNT4 k=4 curve (CM D = 684811, h = 1 prime order, a = p - 3, 503b GF(p^4))
            CurveId::Mnt4126 => Some(Self {
                id,
                coord_bytes: 16,
                scalar_bytes: 16,
                h2c_map: H2cMapKind::Sswu,
                z_signed: -7,
                h2c_l_bytes: 32,
                p: from_hex("33596ba8606bb014d1f9f66e65d97751"),
                a: from_hex("33596ba8606bb014d1f9f66e65d9774e"),
                b: from_hex("229a572ee5271aecdb2b04ac17a13bb9"),
                n: from_hex("33596ba8606bb01544a140ea0926d901"),
                h: BigUint::one(),
                gx: from_hex("04"),
                gy: from_hex("19e86a464e2088c96dec50506c955514"),
            }),
            // Supersingular k=2 pairing curve with SHA-512 NUMS 320-bit prime p (640b GF(p^2)):
            // (SHA-512("ecdlp.live:v1:ss-320:p:35372")[:40] & ~7) | 2^319 | 3 (p ≡ 3 mod 8, first valid counter 35372)
            CurveId::Ss320 => Some(Self {
                id,
                coord_bytes: 40,
                scalar_bytes: 40,
                h2c_map: H2cMapKind::Svdw,
                z_signed: -1,
                h2c_l_bytes: 56,
                p: from_hex("e2af2849c7f34136bc504ee7c6df83c25199bc51672ef7e662e8a69d24194c40ffa0eb2faa743df3"),
                a: BigUint::one(),
                b: BigUint::zero(),
                n: from_hex("38abca1271fcd04daf1413b9f1b7e0f094666f1459cbbdf998ba29a7490653103fe83acbea9d0f7d"),
                h: BigUint::from(4u32),
                gx: from_hex("06"),
                gy: from_hex("5af0f2681583b15ffdb56ef4a3aff97c00702e698634cc9caa05c19026c34df4bdca77ae3fab4676"),
            }),
            // Ordinary Cocks-Pinch k=3 curve (SHA-256 NUMS seed "ecdlp.live:cp3-240:r:3063", D=7, j=-3375, non-special 240b p, 118b r, 720b GF(p^3), canonical RFC 9380 H.2 Z=-4, L=48)
            CurveId::Cp3240 => Some(Self {
                id,
                coord_bytes: 30,
                scalar_bytes: 15,
                h2c_map: H2cMapKind::Sswu,
                z_signed: -4,
                h2c_l_bytes: 48,
                p: from_hex("baca1639f4241c52b76306849f4c38f5fdc91c3ca837de60c77b984ce283"),
                a: from_hex("baca1639f4241c52b76306849f4c38f5fdc91c3ca837de60c77b984ce260"),
                b: from_hex("62"),
                n: from_hex("2f785d58139ba7a7da292704123d69"),
                h: from_hex("03ef543e4f5d9f4197dd10d3e3d2c218"),
                gx: from_hex("acc83d8fc322df37f2ed02576a3c04c0a00bc8e343a9f371d1ac982ec78e"),
                gy: from_hex("0b257e05e4f87387b8ac1f9f91605c4f4c1d89d87d2382263b1c64304793"),
            }),
            // Ordinary Miyaji-Nakabayashi-Takano MNT6 k=6 curve (minimal CM D = 62003, h = 3, 159b p, 158b r, 954b GF(p^6), canonical RFC 9380 H.2 Z=5, L=36)
            CurveId::Mnt6159 => Some(Self {
                id,
                coord_bytes: 20,
                scalar_bytes: 20,
                h2c_map: H2cMapKind::Sswu,
                z_signed: 5,
                h2c_l_bytes: 36,
                p: from_hex("6da035d6c365b49575d31c38205468fcfd6a65c5"),
                a: from_hex("4d435d10b8eab42c337b0a012a9ad2d823d4c2e8"),
                b: from_hex("4279bf796017095e72b303eed8b24b7685f83749"),
                n: from_hex("248abc9cebcc918727469694bc7f6b835b34c6fd"),
                h: BigUint::from(3u32),
                gx: from_hex("28c5dff9f2eae5a3128e58ef8bce65919c57ca03"),
                gy: from_hex("4c9eceef2b7dda7dea5633be072f7c39673cb8ac"),
            }),
            // Supersingular k=2 pairing curve with SHA-512 NUMS 384-bit prime p (768b GF(p^2)):
            // (SHA-512("ecdlp.live:v1:ss-384:p:33578")[:48] & ~7) | 2^383 | 3 (p ≡ 3 mod 8, first valid counter 33578)
            CurveId::Ss384 => Some(Self {
                id,
                coord_bytes: 48,
                scalar_bytes: 48,
                h2c_map: H2cMapKind::Svdw,
                z_signed: 1,
                h2c_l_bytes: 64,
                p: from_hex("baec132c88743609ff6b1efa5bd37a5e2db0d1668e9e29d1cacaa4b0db95460c0de5ca65547e047d5a7c7ebb7431238b"),
                a: BigUint::one(),
                b: BigUint::zero(),
                n: from_hex("2ebb04cb221d0d827fdac7be96f4de978b6c3459a3a78a7472b2a92c36e5518303797299551f811f569f1faedd0c48e3"),
                h: BigUint::from(4u32),
                gx: from_hex("04"),
                gy: from_hex("27cc58d0b2b6f0ef1e7b37ca08eb4b342d81f3f2cf9670736e87ce747e8c9a547382ab5d6e82546290e932ebcb5b2e7f"),
            }),
            // Barreto-Naehrig k=12 solvable stepping stone: u = 0x57e4b3, y^2 = x^3 + 3, G1 = (1, 2)
            CurveId::Bn96 => Some(Self {
                id,
                coord_bytes: 12,
                scalar_bytes: 12,
                h2c_map: H2cMapKind::Svdw,
                z_signed: 1,
                h2c_l_bytes: 28,
                p: from_hex("800edc33324abaad30caa07b"),
                a: BigUint::zero(),
                b: BigUint::from(3u32),
                n: from_hex("800edc33324a059dbcf2a185"),
                h: BigUint::one(),
                gx: BigUint::one(),
                gy: BigUint::from(2u32),
            }),
            // Barreto-Naehrig k=12 mini-BN254 curve: u = 0x57e22f91, y^2 = x^3 + 3, G1 = (1, 2)
            CurveId::Bn128 => Some(Self {
                id,
                coord_bytes: 16,
                scalar_bytes: 16,
                h2c_map: H2cMapKind::Svdw,
                z_signed: 1,
                h2c_l_bytes: 32,
                p: from_hex("800035859fb80c906d94fd828a58b687"),
                a: BigUint::zero(),
                b: BigUint::from(3u32),
                n: from_hex("800035859fb80c8fb88fe477193955c1"),
                h: BigUint::one(),
                gx: BigUint::one(),
                gy: BigUint::from(2u32),
            }),
            // Retired libsnark / ark-mnt4-298 k=4 pairing cycle curve (BCTV14, 298b p/r, h = 1)
            CurveId::Mnt4298 => Some(Self {
                id,
                coord_bytes: 38,
                scalar_bytes: 38,
                h2c_map: H2cMapKind::Sswu,
                z_signed: 31,
                h2c_l_bytes: 54,
                p: from_hex("03bcf7bcd473a266249da7b0548ecaeec9635d1330ea41a9e35e51200e12c90cd65a71660001"),
                a: BigUint::from(2u32),
                b: from_hex("03545a27639415585ea4d523234fc3edd2a2070a085c7b980f4e9cd21a515d4b0ef528ec0fd5"),
                n: from_hex("03bcf7bcd473a266249da7b0548ecaeec9635cf44194fb494c07925d6ad3bb4334a400000001"),
                h: BigUint::one(),
                gx: from_hex("007a2caf82a1ba85213fe6ca3875aee86aba8f73d69060c4079492b948dea216b5b9c8d2af46"),
                gy: from_hex("02db619461cc82672f7f159fec2e89d0148dcc9862d36778c1afd96a71e29cba48e710a48ab2"),
            }),
            // Supersingular k=2 (y^2 = x^3 + x, SHA-512 NUMS ctr=35404, 512b p = 3 mod 8, 510b n, h=4, 1,024b GF(p^2))
            CurveId::Ss512 => Some(Self {
                id,
                coord_bytes: 64,
                scalar_bytes: 64,
                h2c_map: H2cMapKind::SvdwSha512,
                z_signed: -3,
                h2c_l_bytes: 96,
                p: from_hex("b37b0f66791cecccab01f7a0339b81ef06870b10af4ad39bfc72ec66ba83e158cc1dee19f691a4a703ae0c117ff472aed89b2d738cf40399c26210aee9dcb5db"),
                a: BigUint::one(),
                b: BigUint::zero(),
                n: from_hex("2cdec3d99e473b332ac07de80ce6e07bc1a1c2c42bd2b4e6ff1cbb19aea0f85633077b867da46929c0eb83045ffd1cabb626cb5ce33d00e67098842bba772d77"),
                h: BigUint::from(4u32),
                gx: BigUint::from(9u32),
                gy: from_hex("0024213b934383fa702f5693c9bf645702d72c4e1e2f67ae112c36e72cdb42cdd644ea31e57a9f3624eccd5f936e25b6ab426976a0b32571bfd59ba6c1c95498"),
            }),
            // Mini-BLS12 k=12 stepping stone: SHA-256 NUMS u = 0x73310b6c, y^2 = x^3 + 4, 184b p, 124b r
            CurveId::Bls12184 => Some(Self {
                id,
                coord_bytes: 23,
                scalar_bytes: 16,
                h2c_map: H2cMapKind::Svdw,
                z_signed: 3,
                h2c_l_bytes: 39,
                p: from_hex("b551a9c27acd335b8b8e94ab0bb5d9923dd44d82589c4f"),
                a: BigUint::zero(),
                b: BigUint::from(4u32),
                n: from_hex("0a7e999cce302f6ff19cd85de7627b71"),
                h: from_hex("1147088d2b281f93"),
                gx: from_hex("94a6a017efa689d2f46948f928a1cfa6492077c843f6ea"),
                gy: from_hex("0fe45b7f3727ef4a4529787e7520947fcd77cc6a37c0b2"),
            }),
            // Mini-BLS12 k=12 stepping stone: SHA-256 NUMS x = 0x77a11f9b687, y^2 = x^3 + 4, 256b p, 172b r
            CurveId::Bls12256 => Some(Self {
                id,
                coord_bytes: 32,
                scalar_bytes: 22,
                h2c_map: H2cMapKind::Svdw,
                z_signed: -3,
                h2c_l_bytes: 48,
                p: from_hex("e37b46f4f7d348d1dd4c71fc5b0f54ed7e62ce5f08bf6aa9341bb2dbc44ee2d3"),
                a: BigUint::zero(),
                b: BigUint::from(4u32),
                n: from_hex("0c3527c06dcef95cfe3619d6fd4794b9933905316431"),
                h: from_hex("12a2659915788374ef9a0c"),
                gx: from_hex("64d3dc3ead5f79cc6e02e79c06fe658eb4b85e0c0f5c2f1f30fbd76d542e14ce"),
                gy: from_hex("09fd73484e8bbd18651dd896f06524e38b2a47de4d204f59a6788592cc394eb0c"),
            }),
            // Production BN254 (alt_bn128, Ethereum EIP-196/197): y^2 = x^3 + 3, G1 = (1, 2)
            CurveId::Bn254 => Some(Self {
                id,
                coord_bytes: 32,
                scalar_bytes: 32,
                h2c_map: H2cMapKind::Svdw,
                z_signed: 1,
                h2c_l_bytes: 48,
                p: from_hex("30644e72e131a029b85045b68181585d97816a916871ca8d3c208c16d87cfd47"),
                a: BigUint::zero(),
                b: BigUint::from(3u32),
                n: from_hex("30644e72e131a029b85045b68181585d2833e84879b9709143e1f593f0000001"),
                h: BigUint::one(),
                gx: BigUint::one(),
                gy: BigUint::from(2u32),
            }),
            // Production BLS12-381 G1 (IRTF CFRG / drand quicknet): y^2 = x^3 + 4, 381b p, 255b r
            CurveId::Bls12381 => Some(Self {
                id,
                coord_bytes: 48,
                scalar_bytes: 32,
                h2c_map: H2cMapKind::Bls12381G1,
                z_signed: 11,
                h2c_l_bytes: 64,
                p: from_hex("1a0111ea397fe69a4b1ba7b6434bacd764774b84f38512bf6730d2a0f6b0f6241eabfffeb153ffffb9feffffffffaaab"),
                a: BigUint::zero(),
                b: BigUint::from(4u32),
                n: from_hex("73eda753299d7d483339d80809a1d80553bda402fffe5bfeffffffff00000001"),
                h: from_hex("396c8c005555e1568c00aaab0000aaab"),
                gx: from_hex("17f1d3a73197d7942695638c4fa9ac0fc3688c4f9774b905a14e3a3f171bac586c55e83ff97a1aeffb3af00adb22c6bb"),
                gy: from_hex("08b3f481e3aaa0f1a09e30ed741d8ae4fcf5e095d5d00af600db18cb2c04b3edd03cc744a2888ae40caa232946c5e7e1"),
            }),
            // Prime-order MNT6 k=6 (CM D=19587, h=1, x0=0x1e926b8543b71a79, p=4*x0^2+1=5 mod 8,
            // p=2 mod 7 so K_{3,7} inert, (-2*x0/p)=-1, 744b GF(p^6), SSWU Z=+6, L=32)
            CurveId::Mnt6124 => Some(Self {
                id,
                coord_bytes: 16,
                scalar_bytes: 16,
                h2c_map: H2cMapKind::Sswu,
                z_signed: 6,
                h2c_l_bytes: 32,
                p: from_hex("0e9a93c834234c2431400a30c6eb34c5"),
                a: from_hex("073d4d36b842b49dd347b163ba234c45"),
                b: from_hex("04d388cf2581cdbe8cda76427c17882e"),
                n: from_hex("0e9a93c834234c246e64e13b4e5969b7"),
                h: BigUint::one(),
                gx: from_hex("05"),
                gy: from_hex("0648a382f6f3d6663018f19f0a027c24"),
            }),
            // Production BLS24-509-SNARK k=24 (El Housni-Guillevic ePrint 2020/1159 / 2022/586,
            // seed u=0x811e000000001, y^2=x^3+1, 509b p, 409b r, h=(u-1)^2/3, SVDW SHA-512 Z=1, L=96)
            CurveId::Bls24509 => Some(Self {
                id,
                coord_bytes: 64,
                scalar_bytes: 52,
                h2c_map: H2cMapKind::SvdwSha512,
                z_signed: 1,
                h2c_l_bytes: 96,
                p: from_hex("17452a017cbdd682a502a1e13a9d671d27958eecd2c33c3a36c2ade221d9b956bea4f49b2b5ee7d7d72ad20065dcb2b8e9ca0015b5152c00000811e000000001"),
                a: BigUint::zero(),
                b: BigUint::one(),
                n: from_hex("1126e414a831633d70af7cd00e285569ef5e4e2c86f03f25ae6c7e77eb5cf329b0f3a2b9dc60598af7558000020478000000001"),
                h: from_hex("15b5152c000000000000000000"),
                gx: from_hex("95b9e9feb9f982b4ca0ca585bfa9520f5221bb84b5d8912c723a10ea287128232a41ed47f17bb8c479a7b41cdd082b7b18e522f4c4bb4bbf80ecd0121e42f19"),
                gy: from_hex("137272dfe54a45bdc9e39fba20a1a786e0b072d7fa05da45cf93d0e03e81043f7cd047ba14871aafdab4b910f33e917f0085f5679d11e2e3b5acfa2e350305db"),
            }),
            _ => None,
        }
    }

    pub fn generator(&self) -> BigPoint {
        BigPoint::Affine(self.gx.clone(), self.gy.clone())
    }

    pub fn add_mod(a: &BigUint, b: &BigUint, m: &BigUint) -> BigUint {
        (a + b) % m
    }

    pub fn sub_mod(a: &BigUint, b: &BigUint, m: &BigUint) -> BigUint {
        let a = a % m;
        let b = b % m;
        if a >= b {
            a - b
        } else {
            m + a - b
        }
    }

    pub fn mul_mod(a: &BigUint, b: &BigUint, m: &BigUint) -> BigUint {
        (a * b) % m
    }

    pub fn inv_mod(a: &BigUint, m: &BigUint) -> Option<BigUint> {
        let a = a % m;
        if a.is_zero() {
            return None;
        }
        let exp = m - BigUint::from(2u32);
        Some(a.modpow(&exp, m))
    }

    pub fn sqrt_mod_p(&self, v: &BigUint) -> Option<BigUint> {
        let a = v % &self.p;
        if a.is_zero() {
            return Some(BigUint::zero());
        }
        let one = BigUint::one();
        let four = BigUint::from(4u32);
        if (&self.p % &four) == BigUint::from(3u32) {
            let exp = (&self.p + &one) >> 2;
            let r = a.modpow(&exp, &self.p);
            return if Self::mul_mod(&r, &r, &self.p) == a {
                Some(r)
            } else {
                None
            };
        }
        // General Tonelli-Shanks for odd primes p ≡ 1 (mod 4) (e.g. Certicom ECCp-109)
        let half = (&self.p - &one) >> 1;
        if a.modpow(&half, &self.p) != one {
            return None;
        }
        let mut q = &self.p - &one;
        let mut s: u32 = 0;
        while !q.bit(0) {
            q >>= 1;
            s += 1;
        }
        let p_minus_one = &self.p - &one;
        let mut z = BigUint::from(2u32);
        while z.modpow(&half, &self.p) != p_minus_one {
            z += &one;
        }
        let mut m = s;
        let mut c = z.modpow(&q, &self.p);
        let mut t = a.modpow(&q, &self.p);
        let mut r = a.modpow(&((&q + &one) >> 1), &self.p);
        while t != one {
            let mut i = 1u32;
            let mut t2i = Self::mul_mod(&t, &t, &self.p);
            while t2i != one {
                t2i = Self::mul_mod(&t2i, &t2i, &self.p);
                i += 1;
            }
            let shift_exp = BigUint::one() << (m - i - 1);
            let b = c.modpow(&shift_exp, &self.p);
            r = Self::mul_mod(&r, &b, &self.p);
            c = Self::mul_mod(&b, &b, &self.p);
            t = Self::mul_mod(&t, &c, &self.p);
            m = i;
        }
        if Self::mul_mod(&r, &r, &self.p) == a {
            Some(r)
        } else {
            None
        }
    }

    pub fn is_on_curve(&self, x: &BigUint, y: &BigUint) -> bool {
        if x >= &self.p || y >= &self.p {
            return false;
        }
        let lhs = Self::mul_mod(y, y, &self.p);
        let x2 = Self::mul_mod(x, x, &self.p);
        let x3 = Self::mul_mod(&x2, x, &self.p);
        let ax = Self::mul_mod(&self.a, x, &self.p);
        let rhs = Self::add_mod(&Self::add_mod(&x3, &ax, &self.p), &self.b, &self.p);
        lhs == rhs
    }

    pub fn add(&self, p1: &BigPoint, p2: &BigPoint) -> BigPoint {
        match (p1, p2) {
            (BigPoint::Inf, q) | (q, BigPoint::Inf) => q.clone(),
            (BigPoint::Affine(x1, y1), BigPoint::Affine(x2, y2)) => {
                if x1 == x2 {
                    if Self::add_mod(y1, y2, &self.p).is_zero() {
                        return BigPoint::Inf;
                    }
                    let x1_sq = Self::mul_mod(x1, x1, &self.p);
                    let num = Self::add_mod(
                        &Self::mul_mod(&BigUint::from(3u32), &x1_sq, &self.p),
                        &self.a,
                        &self.p,
                    );
                    let den = Self::add_mod(y1, y1, &self.p);
                    let Some(inv) = Self::inv_mod(&den, &self.p) else {
                        return BigPoint::Inf;
                    };
                    let lam = Self::mul_mod(&num, &inv, &self.p);
                    let lam2 = Self::mul_mod(&lam, &lam, &self.p);
                    let x3 = Self::sub_mod(&Self::sub_mod(&lam2, x1, &self.p), x2, &self.p);
                    let dx = Self::sub_mod(x1, &x3, &self.p);
                    let y3 = Self::sub_mod(&Self::mul_mod(&lam, &dx, &self.p), y1, &self.p);
                    BigPoint::Affine(x3, y3)
                } else {
                    let num = Self::sub_mod(y2, y1, &self.p);
                    let den = Self::sub_mod(x2, x1, &self.p);
                    let Some(inv) = Self::inv_mod(&den, &self.p) else {
                        return BigPoint::Inf;
                    };
                    let lam = Self::mul_mod(&num, &inv, &self.p);
                    let lam2 = Self::mul_mod(&lam, &lam, &self.p);
                    let x3 = Self::sub_mod(&Self::sub_mod(&lam2, x1, &self.p), x2, &self.p);
                    let dx = Self::sub_mod(x1, &x3, &self.p);
                    let y3 = Self::sub_mod(&Self::mul_mod(&lam, &dx, &self.p), y1, &self.p);
                    BigPoint::Affine(x3, y3)
                }
            }
        }
    }

    /// Unreduced scalar multiplication (does NOT reduce k mod n) — mandatory for
    /// cofactor clearing `[h]P` and strict prime-order subgroup checks `[n]Q == Inf`.
    pub fn scalar_mul_raw(&self, pt: &BigPoint, k: &BigUint) -> BigPoint {
        let mut k = k.clone();
        let mut acc = BigPoint::Inf;
        let mut cur = pt.clone();
        while !k.is_zero() {
            if k.bit(0) {
                acc = self.add(&acc, &cur);
            }
            cur = self.add(&cur, &cur);
            k >>= 1;
        }
        acc
    }

    pub fn scalar_mul(&self, pt: &BigPoint, k: &BigUint) -> BigPoint {
        let reduced = k % &self.n;
        self.scalar_mul_raw(pt, &reduced)
    }

    /// Strict prime-order subgroup membership check: Q on E(Fp) AND (h == 1 OR [n]Q == Inf).
    pub fn is_in_subgroup(&self, x: &BigUint, y: &BigUint) -> bool {
        if !self.is_on_curve(x, y) {
            return false;
        }
        if self.h == BigUint::one() {
            return true;
        }
        self.scalar_mul_raw(&BigPoint::Affine(x.clone(), y.clone()), &self.n) == BigPoint::Inf
    }

    pub fn hash_to_scalar(&self, msg: &[u8]) -> BigUint {
        if matches!(self.id, CurveId::P521 | CurveId::Bls24509 | CurveId::Ss512) {
            let digest = Sha512::digest(msg);
            bits2int(&digest, self.n.bits() as usize) % &self.n
        } else {
            let digest = Sha256::digest(msg);
            bits2int(&digest, self.n.bits() as usize) % &self.n
        }
    }

    pub fn sign(&self, d: &BigUint, msg: &[u8]) -> Result<(BigUint, BigUint), String> {
        if d.is_zero() || d >= &self.n {
            return Err("private scalar out of range".to_string());
        }
        let h1: [u8; 32] = Sha256::digest(msg).into();
        let z = self.hash_to_scalar(msg);
        let mut drbg = Rfc6979Sha256::new(&self.n, d, &h1);
        for _ in 0..1024 {
            let k = drbg.next_k();
            let BigPoint::Affine(rx, _) = self.scalar_mul(&self.generator(), &k) else {
                continue;
            };
            let r = rx % &self.n;
            if r.is_zero() {
                continue;
            }
            let Some(k_inv) = Self::inv_mod(&k, &self.n) else {
                continue;
            };
            let rd = Self::mul_mod(&r, d, &self.n);
            let s = Self::mul_mod(&k_inv, &Self::add_mod(&z, &rd, &self.n), &self.n);
            if s.is_zero() {
                continue;
            }
            return Ok((r, normalize_low_s(s, &self.n)));
        }
        Err("RFC 6979 nonce search exhausted".to_string())
    }

    pub fn verify(&self, qx: &BigUint, qy: &BigUint, msg: &[u8], r: &BigUint, s: &BigUint) -> bool {
        if !self.is_in_subgroup(qx, qy) {
            return false;
        }
        if r.is_zero() || r >= &self.n || !is_low_s(s, &self.n) {
            return false;
        }
        let z = self.hash_to_scalar(msg);
        let Some(w) = Self::inv_mod(s, &self.n) else {
            return false;
        };
        let u1 = Self::mul_mod(&z, &w, &self.n);
        let u2 = Self::mul_mod(r, &w, &self.n);
        let p1 = self.scalar_mul(&self.generator(), &u1);
        let p2 = self.scalar_mul(&BigPoint::Affine(qx.clone(), qy.clone()), &u2);
        match self.add(&p1, &p2) {
            BigPoint::Inf => false,
            BigPoint::Affine(x, _) => (x % &self.n) == *r,
        }
    }

    pub fn encode_coord(&self, v: &BigUint) -> Vec<u8> {
        encode_fixed_be(v, self.coord_bytes)
    }

    pub fn encode_scalar(&self, v: &BigUint) -> Vec<u8> {
        encode_fixed_be(v, self.scalar_bytes)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_all_big_weierstrass_curves_order_and_ecdsa() {
        let cases = [
            (CurveId::Ecdlp80, 0xdeadbeef12345678u64),
            (CurveId::Ecdlp96, 0xcafebabe87654321u64),
            (CurveId::Eccp109, 0x123456789abcdef0u64),
            (CurveId::Secp112r1, 0xdeadbeef12345678u64),
            (CurveId::Curve125, 0x1122334455667789u64),
            (CurveId::Eccp131, 0x2233445566778899u64),
            (CurveId::Secp144k1, 0x33445566778899aau64),
            (CurveId::P160, 0x1122334455667788u64),
            (CurveId::P192, 0x5566778899aabbccu64),
            (CurveId::BrainpoolP256r1, 0x66778899aabbccddu64),
            (CurveId::P521, 0x778899aabbccddeeu64),
            (CurveId::Ss68, 0x0123456789abcde1u64),
            (CurveId::Ss128, 0x123456789abcdef1u64),
            (CurveId::Ss192, 0x13579bdf2468ace1u64),
            (CurveId::Ss224, 0x1a2b3c4d5e6f7081u64),
            (CurveId::Bn96, 0x2468ace013579bdfu64),
            (CurveId::Ss256, 0x2468ace113579bdfu64),
            (CurveId::Mnt4126, 0x3141592653589793u64),
            (CurveId::Mnt6124, 0x2718281828459045u64),
            (CurveId::Ss320, 0x3579bdf02468ace1u64),
            (CurveId::Cp3240, 0x415263748596a7b1u64),
            (CurveId::Mnt6159, 0x5162738495a6b7c1u64),
            (CurveId::Ss384, 0x468ace013579bdf1u64),
            (CurveId::Bls12184, 0x7418529630fedcbau64),
            (CurveId::Bn128, 0x987654321fedcba9u64),
            (CurveId::Ss512, 0x6543210fedcba987u64),
            (CurveId::Mnt4298, 0x718293a4b5c6d7e9u64),
            (CurveId::Bls12256, 0x8293a4b5c6d7e8f1u64),
            (CurveId::Bn254, 0x0fedcba987654321u64),
            (CurveId::Bls12381, 0x2468ace013579bdfu64),
            (CurveId::Bls24509, 0x369cf258be147ad0u64),
        ];
        for (cid, d_u64) in cases {
            let c = BigWeierstrassCurve::for_curve(cid).expect("curve params");
            assert!(c.is_on_curve(&c.gx, &c.gy), "{} G not on curve", cid.as_str());
            assert!(c.is_in_subgroup(&c.gx, &c.gy), "{} G not in subgroup", cid.as_str());
            assert_eq!(c.scalar_mul_raw(&c.generator(), &c.n), BigPoint::Inf, "{} n*G != Inf", cid.as_str());
            if matches!(
                cid,
                CurveId::Ss68
                    | CurveId::Ss128
                    | CurveId::Ss192
                    | CurveId::Ss224
                    | CurveId::Ss256
                    | CurveId::Ss320
                    | CurveId::Ss384
                    | CurveId::Ss512
            ) {
                assert!(c.is_on_curve(&BigUint::zero(), &BigUint::zero()));
                assert!(!c.is_in_subgroup(&BigUint::zero(), &BigUint::zero()));
            }
            let d = BigUint::from(d_u64);
            let BigPoint::Affine(qx, qy) = c.scalar_mul(&c.generator(), &d) else {
                panic!("inf");
            };
            let msg = format!("ecdlp.live|v1|{}|34570612|alice", cid.as_str());
            let (r, s) = c.sign(&d, msg.as_bytes()).unwrap();
            assert!(is_low_s(&s, &c.n));
            assert!(c.verify(&qx, &qy, msg.as_bytes(), &r, &s));
            assert!(!c.verify(&qx, &qy, msg.as_bytes(), &r, &(&c.n - &s)));
            assert!(!c.verify(&qx, &qy, b"wrong", &r, &s));
        }
    }
}
