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
    #[serde(rename = "secp112r1")]
    Secp112r1,
    #[serde(rename = "p160")]
    P160,
    #[serde(rename = "p192")]
    P192,
    #[serde(rename = "secp256k1")]
    Secp256k1,
    #[serde(rename = "p256")]
    P256,
    #[serde(rename = "ed25519")]
    Ed25519,
    #[serde(rename = "p384")]
    P384,
}

impl CurveId {
    pub fn as_str(&self) -> &'static str {
        match self {
            CurveId::Ecdlp36 => "ecdlp-36",
            CurveId::Ecdlp52 => "ecdlp-52",
            CurveId::Ecdlp64 => "ecdlp-64",
            CurveId::Ecdlp80 => "ecdlp-80",
            CurveId::Ecdlp96 => "ecdlp-96",
            CurveId::Secp112r1 => "secp112r1",
            CurveId::P160 => "p160",
            CurveId::P192 => "p192",
            CurveId::Secp256k1 => "secp256k1",
            CurveId::P256 => "p256",
            CurveId::Ed25519 => "ed25519",
            CurveId::P384 => "p384",
        }
    }

    pub fn from_str(s: &str) -> Option<Self> {
        match s {
            "ecdlp-36" => Some(CurveId::Ecdlp36),
            "ecdlp-52" => Some(CurveId::Ecdlp52),
            "ecdlp-64" => Some(CurveId::Ecdlp64),
            "ecdlp-80" => Some(CurveId::Ecdlp80),
            "ecdlp-96" => Some(CurveId::Ecdlp96),
            "secp112r1" => Some(CurveId::Secp112r1),
            "p160" => Some(CurveId::P160),
            "p192" => Some(CurveId::P192),
            "secp256k1" => Some(CurveId::Secp256k1),
            "p256" => Some(CurveId::P256),
            "ed25519" => Some(CurveId::Ed25519),
            "p384" => Some(CurveId::P384),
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
