use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub enum CurveId {
    #[serde(rename = "ecdlp-36")]
    Ecdlp36,
    #[serde(rename = "ecdlp-52")]
    Ecdlp52,
    #[serde(rename = "ecdlp-64")]
    Ecdlp64,
    #[serde(rename = "ecdlp-80")]
    Ecdlp80,
    #[serde(rename = "ecdlp-96")]
    Ecdlp96,
    #[serde(rename = "eccp-109")]
    Eccp109,
    #[serde(rename = "secp112r1")]
    Secp112r1,
    #[serde(rename = "curve125")]
    Curve125,
    #[serde(rename = "eccp-131")]
    Eccp131,
    #[serde(rename = "secp144k1")]
    Secp144k1,
    #[serde(rename = "p160")]
    P160,
    #[serde(rename = "p192")]
    P192,
    #[serde(rename = "secp256k1")]
    Secp256k1,
    #[serde(rename = "p256")]
    P256,
    #[serde(rename = "brainpoolp256r1")]
    BrainpoolP256r1,
    #[serde(rename = "ed25519")]
    Ed25519,
    #[serde(rename = "p384")]
    P384,
    #[serde(rename = "ed448")]
    Ed448,
    #[serde(rename = "p521")]
    P521,
    #[serde(rename = "ss-36")]
    Ss36,
    #[serde(rename = "ss-52")]
    Ss52,
    #[serde(rename = "ss-128")]
    Ss128,
    #[serde(rename = "ss-192")]
    Ss192,
    #[serde(rename = "ss-256")]
    Ss256,
    #[serde(rename = "mnt4-126")]
    Mnt4126,
    #[serde(rename = "ss-320")]
    Ss320,
    #[serde(rename = "cp3-240")]
    Cp3240,
    #[serde(rename = "mnt6-159")]
    Mnt6159,
    #[serde(rename = "ss-384")]
    Ss384,
    #[serde(rename = "bn-128")]
    Bn128,
    #[serde(rename = "bn254")]
    Bn254,
    #[serde(rename = "bls12-381")]
    Bls12381,
}

impl CurveId {
    pub fn as_str(&self) -> &'static str {
        match self {
            CurveId::Ecdlp36 => "ecdlp-36",
            CurveId::Ecdlp52 => "ecdlp-52",
            CurveId::Ecdlp64 => "ecdlp-64",
            CurveId::Ecdlp80 => "ecdlp-80",
            CurveId::Ecdlp96 => "ecdlp-96",
            CurveId::Eccp109 => "eccp-109",
            CurveId::Secp112r1 => "secp112r1",
            CurveId::Curve125 => "curve125",
            CurveId::Eccp131 => "eccp-131",
            CurveId::Secp144k1 => "secp144k1",
            CurveId::P160 => "p160",
            CurveId::P192 => "p192",
            CurveId::Secp256k1 => "secp256k1",
            CurveId::P256 => "p256",
            CurveId::BrainpoolP256r1 => "brainpoolp256r1",
            CurveId::Ed25519 => "ed25519",
            CurveId::P384 => "p384",
            CurveId::Ed448 => "ed448",
            CurveId::P521 => "p521",
            CurveId::Ss36 => "ss-36",
            CurveId::Ss52 => "ss-52",
            CurveId::Ss128 => "ss-128",
            CurveId::Ss192 => "ss-192",
            CurveId::Ss256 => "ss-256",
            CurveId::Mnt4126 => "mnt4-126",
            CurveId::Ss320 => "ss-320",
            CurveId::Cp3240 => "cp3-240",
            CurveId::Mnt6159 => "mnt6-159",
            CurveId::Ss384 => "ss-384",
            CurveId::Bn128 => "bn-128",
            CurveId::Bn254 => "bn254",
            CurveId::Bls12381 => "bls12-381",
        }
    }

    pub fn from_str(s: &str) -> Option<Self> {
        match s {
            "ecdlp-36" => Some(CurveId::Ecdlp36),
            "ecdlp-52" => Some(CurveId::Ecdlp52),
            "ecdlp-64" => Some(CurveId::Ecdlp64),
            "ecdlp-80" => Some(CurveId::Ecdlp80),
            "ecdlp-96" => Some(CurveId::Ecdlp96),
            "eccp-109" => Some(CurveId::Eccp109),
            "secp112r1" => Some(CurveId::Secp112r1),
            "curve125" => Some(CurveId::Curve125),
            "eccp-131" => Some(CurveId::Eccp131),
            "secp144k1" => Some(CurveId::Secp144k1),
            "p160" => Some(CurveId::P160),
            "p192" => Some(CurveId::P192),
            "secp256k1" => Some(CurveId::Secp256k1),
            "p256" => Some(CurveId::P256),
            "brainpoolp256r1" => Some(CurveId::BrainpoolP256r1),
            "ed25519" => Some(CurveId::Ed25519),
            "p384" => Some(CurveId::P384),
            "ed448" => Some(CurveId::Ed448),
            "p521" => Some(CurveId::P521),
            "ss-36" => Some(CurveId::Ss36),
            "ss-52" => Some(CurveId::Ss52),
            "ss-128" => Some(CurveId::Ss128),
            "ss-192" => Some(CurveId::Ss192),
            "ss-256" => Some(CurveId::Ss256),
            "mnt4-126" => Some(CurveId::Mnt4126),
            "ss-320" => Some(CurveId::Ss320),
            "cp3-240" => Some(CurveId::Cp3240),
            "mnt6-159" => Some(CurveId::Mnt6159),
            "ss-384" => Some(CurveId::Ss384),
            "bn-128" => Some(CurveId::Bn128),
            "bn254" => Some(CurveId::Bn254),
            "bls12-381" => Some(CurveId::Bls12381),
            _ => None,
        }
    }

    #[cfg(feature = "full-curves")]
    pub fn spec(&self) -> &'static CurveSpec {
        ALL_CURVES.iter().find(|c| c.id == *self).expect("all curves listed")
    }
}

#[cfg(feature = "full-curves")]
#[derive(Debug, Clone, Serialize)]
pub struct CurveSpec {
    pub id: CurveId,
    pub display_name: &'static str,
    pub alias: &'static str,
    pub tier: &'static str,
    pub bits: u32,
    pub coord_bytes: usize,
    pub sig_bytes: usize,
    pub sig_scheme: &'static str,
    pub expected_rho_ops: &'static str,
    pub browser_solvable: bool,
    pub webcrypto_native: bool,
    pub usage_note: &'static str,
}

#[cfg(feature = "full-curves")]
pub const ALL_CURVES: &[CurveSpec] = &[
    CurveSpec {
        id: CurveId::Ecdlp36,
        display_name: "ECDLP-36",
        alias: "36-bit NUMS prime",
        tier: "daily",
        bits: 36,
        coord_bytes: 5,
        sig_bytes: 10,
        sig_scheme: "ECDSA-SHA256",
        expected_rho_ops: "2^18 ops",
        browser_solvable: true,
        webcrypto_native: false,
        usage_note: "In-browser WASM Pollard's rho warm-up",
    },
    CurveSpec {
        id: CurveId::Ecdlp52,
        display_name: "ECDLP-52",
        alias: "52-bit NUMS prime",
        tier: "daily",
        bits: 52,
        coord_bytes: 7,
        sig_bytes: 14,
        sig_scheme: "ECDSA-SHA256",
        expected_rho_ops: "2^26 ops",
        browser_solvable: true,
        webcrypto_native: false,
        usage_note: "Daily CPU sprint (Rust / C++ / Go)",
    },
    CurveSpec {
        id: CurveId::Ecdlp64,
        display_name: "ECDLP-64",
        alias: "64-bit NUMS prime",
        tier: "daily",
        bits: 64,
        coord_bytes: 8,
        sig_bytes: 16,
        sig_scheme: "ECDSA-SHA256",
        expected_rho_ops: "2^32 ops",
        browser_solvable: false,
        webcrypto_native: false,
        usage_note: "Multi-core CPU / GPU sprint",
    },
    CurveSpec {
        id: CurveId::Ecdlp80,
        display_name: "ECDLP-80",
        alias: "80-bit NUMS prime",
        tier: "stepping",
        bits: 80,
        coord_bytes: 10,
        sig_bytes: 20,
        sig_scheme: "ECDSA-SHA256",
        expected_rho_ops: "2^40 ops",
        browser_solvable: false,
        webcrypto_native: false,
        usage_note: "Single-GPU / Metal / FPGA marathon (p = 2^80 - 65)",
    },
    CurveSpec {
        id: CurveId::Ecdlp96,
        display_name: "ECDLP-96",
        alias: "96-bit NUMS prime",
        tier: "stepping",
        bits: 96,
        coord_bytes: 12,
        sig_bytes: 24,
        sig_scheme: "ECDSA-SHA256",
        expected_rho_ops: "2^48 ops",
        browser_solvable: false,
        webcrypto_native: false,
        usage_note: "Multi-GPU / cluster marathon (p = 2^96 - 17)",
    },
    CurveSpec {
        id: CurveId::Eccp109,
        display_name: "ECCp-109",
        alias: "Certicom 109-bit (1997)",
        tier: "stepping",
        bits: 109,
        coord_bytes: 14,
        sig_bytes: 28,
        sig_scheme: "ECDSA-SHA256",
        expected_rho_ops: "2^54 ops",
        browser_solvable: false,
        webcrypto_native: false,
        usage_note: "Certicom 1997 Level I Challenge (broken 2002 on ~10,000 PCs in 549 days)",
    },
    CurveSpec {
        id: CurveId::Secp112r1,
        display_name: "secp112r1",
        alias: "SEC 2 112-bit",
        tier: "stepping",
        bits: 112,
        coord_bytes: 14,
        sig_bytes: 28,
        sig_scheme: "ECDSA-SHA256",
        expected_rho_ops: "2^56 ops",
        browser_solvable: false,
        webcrypto_native: false,
        usage_note: "Standardized cluster stepping stone (broken 2009 on 200 PS3s)",
    },
    CurveSpec {
        id: CurveId::Curve125,
        display_name: "Curve125",
        alias: "Montgomery / Twisted Edwards 125-bit NUMS",
        tier: "stepping",
        bits: 123,
        coord_bytes: 16,
        sig_bytes: 32,
        sig_scheme: "ECDSA-SHA256",
        expected_rho_ops: "~2^61 ops",
        browser_solvable: false,
        webcrypto_native: false,
        usage_note: "CFRG NUMS Montgomery/Edwards stepping stone (p = 2^125 - 9, A = 163634, h = 4)",
    },
    CurveSpec {
        id: CurveId::Eccp131,
        display_name: "ECCp-131",
        alias: "Certicom 131-bit (1997, unsolved)",
        tier: "stepping",
        bits: 131,
        coord_bytes: 17,
        sig_bytes: 34,
        sig_scheme: "ECDSA-SHA256",
        expected_rho_ops: "2^65 ops",
        browser_solvable: false,
        webcrypto_native: false,
        usage_note: "Certicom 1997 Level I Challenge (still unsolved)",
    },
    CurveSpec {
        id: CurveId::Secp144k1,
        display_name: "secp144k1",
        alias: "Koblitz 144-bit (y^2 = x^3 + 7, GLV)",
        tier: "stepping",
        bits: 144,
        coord_bytes: 18,
        sig_bytes: 36,
        sig_scheme: "ECDSA-SHA256",
        expected_rho_ops: "~2^71 ops",
        browser_solvable: false,
        webcrypto_native: false,
        usage_note: "Prime-field Koblitz stepping stone (p = 2^144 - 1869, GLV endomorphism)",
    },
    CurveSpec {
        id: CurveId::P160,
        display_name: "P-160",
        alias: "secp160r1 / SEC 2 160-bit",
        tier: "stepping",
        bits: 160,
        coord_bytes: 20,
        sig_bytes: 42,
        sig_scheme: "ECDSA-SHA256",
        expected_rho_ops: "2^80 ops",
        browser_solvable: false,
        webcrypto_native: false,
        usage_note: "Historic SEC 2 160-bit stepping stone (161-bit prime order, 21B r||21B s)",
    },
    CurveSpec {
        id: CurveId::P192,
        display_name: "P-192",
        alias: "secp192r1 / NIST P-192",
        tier: "stepping",
        bits: 192,
        coord_bytes: 24,
        sig_bytes: 48,
        sig_scheme: "ECDSA-SHA256",
        expected_rho_ops: "2^96 ops",
        browser_solvable: false,
        webcrypto_native: false,
        usage_note: "Legacy NIST 192-bit stepping stone (deprecated from TLS)",
    },
    CurveSpec {
        id: CurveId::Ed25519,
        display_name: "Ed25519 / X25519",
        alias: "Curve25519 (RFC 8032)",
        tier: "canary",
        bits: 255,
        coord_bytes: 32,
        sig_bytes: 64,
        sig_scheme: "Ed25519",
        expected_rho_ops: "2^126 ops",
        browser_solvable: false,
        webcrypto_native: true,
        usage_note: "SSH, Signal, WireGuard, TLS key exchange (birational X25519)",
    },
    CurveSpec {
        id: CurveId::Secp256k1,
        display_name: "secp256k1",
        alias: "SEC 2 v2.0",
        tier: "canary",
        bits: 256,
        coord_bytes: 32,
        sig_bytes: 64,
        sig_scheme: "ECDSA-SHA256",
        expected_rho_ops: "2^128 ops",
        browser_solvable: false,
        webcrypto_native: false,
        usage_note: "Bitcoin, Ethereum",
    },
    CurveSpec {
        id: CurveId::P256,
        display_name: "P-256",
        alias: "NIST SP 800-186 / SEC 2 (secp256r1)",
        tier: "canary",
        bits: 256,
        coord_bytes: 32,
        sig_bytes: 64,
        sig_scheme: "ECDSA-SHA256",
        expected_rho_ops: "2^128 ops",
        browser_solvable: false,
        webcrypto_native: true,
        usage_note: "TLS certificates, WebAuthn, Passkeys",
    },
    CurveSpec {
        id: CurveId::BrainpoolP256r1,
        display_name: "BrainpoolP256r1",
        alias: "RFC 5639 / BSI TR-03111 (verifiable random prime)",
        tier: "canary",
        bits: 256,
        coord_bytes: 32,
        sig_bytes: 64,
        sig_scheme: "ECDSA-SHA256",
        expected_rho_ops: "2^128 ops",
        browser_solvable: false,
        webcrypto_native: false,
        usage_note: "European eID, German BSI, TLS 1.3 (RFC 8734) verifiable random prime",
    },
    CurveSpec {
        id: CurveId::P384,
        display_name: "P-384",
        alias: "NIST SP 800-186 / SEC 2 (secp384r1)",
        tier: "canary",
        bits: 384,
        coord_bytes: 48,
        sig_bytes: 96,
        sig_scheme: "ECDSA-SHA384",
        expected_rho_ops: "2^192 ops",
        browser_solvable: false,
        webcrypto_native: true,
        usage_note: "TLS, CNSA 1.0, high-assurance systems",
    },
    CurveSpec {
        id: CurveId::Ed448,
        display_name: "Ed448 / X448",
        alias: "Curve448 Goldilocks (RFC 8032 / RFC 7748)",
        tier: "canary",
        bits: 448,
        coord_bytes: 57,
        sig_bytes: 114,
        sig_scheme: "Ed448",
        expected_rho_ops: "2^223 ops",
        browser_solvable: false,
        webcrypto_native: false,
        usage_note: "TLS 1.3, high-margin EdDSA & X448 key exchange (446-bit prime subgroup)",
    },
    CurveSpec {
        id: CurveId::P521,
        display_name: "P-521",
        alias: "NIST SP 800-186 / SEC 2 (secp521r1)",
        tier: "canary",
        bits: 521,
        coord_bytes: 66,
        sig_bytes: 132,
        sig_scheme: "ECDSA-SHA512",
        expected_rho_ops: "2^261 ops",
        browser_solvable: false,
        webcrypto_native: true,
        usage_note: "Maximum-margin NIST Mersenne prime (p = 2^521 - 1), high-assurance PKI",
    },
    // Pairing-friendly parallel track (13 curves: 11 above Production Use Line + 2 canaries)
    CurveSpec {
        id: CurveId::Ss36,
        display_name: "SS-36",
        alias: "Supersingular k=2 (38b p, 36b r)",
        tier: "daily",
        bits: 36,
        coord_bytes: 5,
        sig_bytes: 10,
        sig_scheme: "ECDSA-SHA256",
        expected_rho_ops: "2^18 ops",
        browser_solvable: true,
        webcrypto_native: false,
        usage_note: "In-browser Tate pairing MOV transfer or G1 Pollard's rho warm-up",
    },
    CurveSpec {
        id: CurveId::Ss52,
        display_name: "SS-52",
        alias: "Supersingular k=2 (54b p, 52b r)",
        tier: "daily",
        bits: 52,
        coord_bytes: 7,
        sig_bytes: 14,
        sig_scheme: "ECDSA-SHA256",
        expected_rho_ops: "2^26 ops",
        browser_solvable: true,
        webcrypto_native: false,
        usage_note: "Supersingular k=2 CPU sprint (MOV crossover in 108b GF(p^2))",
    },
    CurveSpec {
        id: CurveId::Ss128,
        display_name: "SS-128",
        alias: "Supersingular k=2 (128b p, 256b GF(p^2))",
        tier: "stepping",
        bits: 126,
        coord_bytes: 16,
        sig_bytes: 32,
        sig_scheme: "ECDSA-SHA256",
        expected_rho_ops: "~2^34 NFS",
        browser_solvable: false,
        webcrypto_native: false,
        usage_note: "MOV bottleneck: 63-bit curve rho collapses to ~2^34 NFS precomp in 256-bit GF(p^2)",
    },
    CurveSpec {
        id: CurveId::Ss192,
        display_name: "SS-192",
        alias: "Supersingular k=2 (192b p, 384b GF(p^2))",
        tier: "stepping",
        bits: 190,
        coord_bytes: 24,
        sig_bytes: 48,
        sig_scheme: "ECDSA-SHA256",
        expected_rho_ops: "~2^42 NFS",
        browser_solvable: false,
        webcrypto_native: false,
        usage_note: "MOV bottleneck: 95-bit curve rho collapses to ~2^42 NFS precomp in 384-bit GF(p^2)",
    },
    CurveSpec {
        id: CurveId::Ss256,
        display_name: "SS-256",
        alias: "Supersingular k=2 (256b p, 512b GF(p^2))",
        tier: "stepping",
        bits: 254,
        coord_bytes: 32,
        sig_bytes: 64,
        sig_scheme: "ECDSA-SHA256",
        expected_rho_ops: "~2^49 NFS",
        browser_solvable: false,
        webcrypto_native: false,
        usage_note: "256-bit supersingular curve: 127-bit curve rho collapses to ~2^49 NFS precomp in 512-bit GF(p^2)",
    },
    CurveSpec {
        id: CurveId::Mnt4126,
        display_name: "MNT4-126",
        alias: "MNT4 k=4 (126b p, 503b GF(p^4))",
        tier: "stepping",
        bits: 126,
        coord_bytes: 16,
        sig_bytes: 32,
        sig_scheme: "ECDSA-SHA256",
        expected_rho_ops: "~2^52 NFS",
        browser_solvable: false,
        webcrypto_native: false,
        usage_note: "Ordinary prime-order k=4 MNT4 curve (D=684811): 63-bit curve rho vs. ~2^52 4D exTNFS in 503-bit GF(p^4)",
    },
    CurveSpec {
        id: CurveId::Ss320,
        display_name: "SS-320",
        alias: "Supersingular k=2 (320b p, 640b GF(p^2))",
        tier: "stepping",
        bits: 318,
        coord_bytes: 40,
        sig_bytes: 80,
        sig_scheme: "ECDSA-SHA256",
        expected_rho_ops: "~2^55 NFS",
        browser_solvable: false,
        webcrypto_native: false,
        usage_note: "320-bit supersingular curve: 159-bit curve rho collapses to ~2^55 NFS precomp in 640-bit GF(p^2)",
    },
    CurveSpec {
        id: CurveId::Cp3240,
        display_name: "CP3-240",
        alias: "Cocks-Pinch k=3 (240b random p, 720b GF(p^3))",
        tier: "stepping",
        bits: 118,
        coord_bytes: 30,
        sig_bytes: 30,
        sig_scheme: "ECDSA-SHA256",
        expected_rho_ops: "~2^57 NFS",
        browser_solvable: false,
        webcrypto_native: false,
        usage_note: "Ordinary k=3 Cocks-Pinch curve (SHA-256 NUMS, D=7): 59-bit curve rho vs. ~2^57 general NFS in 720-bit GF(p^3)",
    },
    CurveSpec {
        id: CurveId::Mnt6159,
        display_name: "MNT6-159",
        alias: "MNT6 k=6 (159b p, 954b GF(p^6))",
        tier: "stepping",
        bits: 158,
        coord_bytes: 20,
        sig_bytes: 40,
        sig_scheme: "ECDSA-SHA256",
        expected_rho_ops: "~2^58 exTNFS",
        browser_solvable: false,
        webcrypto_native: false,
        usage_note: "Ordinary k=6 MNT6 curve (D=62003, h=3): 79-bit curve rho vs. ~2^58 Special exTNFS in 954-bit GF(p^6)",
    },
    CurveSpec {
        id: CurveId::Ss384,
        display_name: "SS-384",
        alias: "Supersingular k=2 (384b p, 768b GF(p^2))",
        tier: "stepping",
        bits: 382,
        coord_bytes: 48,
        sig_bytes: 96,
        sig_scheme: "ECDSA-SHA256",
        expected_rho_ops: "~2^60 NFS",
        browser_solvable: false,
        webcrypto_native: false,
        usage_note: "384-bit supersingular curve: 191-bit curve rho collapses to ~2^60 NFS precomp in 768-bit GF(p^2)",
    },
    CurveSpec {
        id: CurveId::Bn128,
        display_name: "BN-128",
        alias: "Barreto-Naehrig k=12 (128b p, 1536b GF(p^12))",
        tier: "stepping",
        bits: 128,
        coord_bytes: 16,
        sig_bytes: 32,
        sig_scheme: "ECDSA-SHA256",
        expected_rho_ops: "2^64 ops",
        browser_solvable: false,
        webcrypto_native: false,
        usage_note: "Mini-BN254: raising k=2->12 restores 2^64 curve rho as the bottleneck",
    },
    CurveSpec {
        id: CurveId::Bn254,
        display_name: "BN254",
        alias: "alt_bn128 (EIP-196/197, k=12)",
        tier: "canary",
        bits: 254,
        coord_bytes: 32,
        sig_bytes: 64,
        sig_scheme: "ECDSA-SHA256",
        expected_rho_ops: "~2^100 exTNFS",
        browser_solvable: false,
        webcrypto_native: false,
        usage_note: "Ethereum ecPairing precompile, Groth16 zk-SNARKs (~27b exTNFS gap below G1 rho)",
    },
    CurveSpec {
        id: CurveId::Bls12381,
        display_name: "BLS12-381",
        alias: "IETF CFRG k=12 (381b p, 255b r)",
        tier: "canary",
        bits: 255,
        coord_bytes: 48,
        sig_bytes: 64,
        sig_scheme: "ECDSA-SHA256",
        expected_rho_ops: "~2^124 exTNFS",
        browser_solvable: false,
        webcrypto_native: false,
        usage_note: "drand quicknet (anchors ecdlp.live), Ethereum Consensus, Zcash, Filecoin",
    },
];

pub fn validate_handle(handle: &str) -> bool {
    let len = handle.len();
    if len == 0 || len > 15 {
        return false;
    }
    handle
        .bytes()
        .all(|b| b.is_ascii_alphanumeric() || b == b'_')
}

pub fn canonical_message(curve_id: CurveId, round: u64, handle: &str) -> String {
    format!("ecdlp.live|v1|{}|{}|{}", curve_id.as_str(), round, handle)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_twitter_handle_validation_blocks_injection() {
        assert!(validate_handle("a"));
        assert!(validate_handle("grittygrease"));
        assert!(validate_handle("User_Name_12345")); // exact 15 chars
        assert!(!validate_handle(""));
        assert!(!validate_handle("1234567890123456")); // 16 chars > 15
        assert!(!validate_handle("@grittygrease"));
        assert!(!validate_handle("alice.bob"));
        assert!(!validate_handle("alice-bob"));
        assert!(!validate_handle("a|b"));
        assert!(!validate_handle("<script>"));
        assert!(!validate_handle("'; DROP TABLE"));
        assert!(!validate_handle("user name"));
        assert!(!validate_handle("üser"));
    }
}
