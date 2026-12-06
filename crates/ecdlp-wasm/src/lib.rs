use ecdlp_core::curves::CurveId;
use ecdlp_core::keygen::derive_public_key;
use ecdlp_core::mov::SteppedMovSession;
use ecdlp_core::rho::SteppedRhoSession;
use ecdlp_core::small_curve::get_small_curve;
use ecdlp_core::verify::{sign_with_scalar, verify_signature};
use wasm_bindgen::prelude::*;

fn parse_randomness(randomness_hex: &str) -> Result<[u8; 32], JsValue> {
    let bytes = hex::decode(randomness_hex.trim())
        .map_err(|e| JsValue::from_str(&format!("invalid randomness hex: {}", e)))?;
    bytes
        .try_into()
        .map_err(|_| JsValue::from_str("randomness must be exactly 32 bytes (64 hex chars)"))
}

fn parse_curve(curve_id: &str) -> Result<CurveId, JsValue> {
    CurveId::from_str(curve_id)
        .ok_or_else(|| JsValue::from_str(&format!("unknown curve: {}", curve_id)))
}

#[wasm_bindgen]
pub fn derive_pubkey_json(
    curve_id: &str,
    round: u64,
    randomness_hex: &str,
) -> Result<String, JsValue> {
    let cid = parse_curve(curve_id)?;
    let rand = parse_randomness(randomness_hex)?;
    let pk = derive_public_key(cid, round, &rand).map_err(|e| JsValue::from_str(&e))?;
    serde_json::to_string(&pk).map_err(|e| JsValue::from_str(&e.to_string()))
}

#[wasm_bindgen]
pub fn verify_signature_json(
    curve_id: &str,
    round: u64,
    randomness_hex: &str,
    handle: &str,
    signature_hex: &str,
) -> Result<String, JsValue> {
    let cid = parse_curve(curve_id)?;
    let rand = parse_randomness(randomness_hex)?;
    let res = verify_signature(cid, round, &rand, handle, signature_hex)
        .map_err(|e| JsValue::from_str(&e))?;
    serde_json::to_string(&res).map_err(|e| JsValue::from_str(&e.to_string()))
}

#[wasm_bindgen]
pub fn sign_with_scalar_hex(
    curve_id: &str,
    round: u64,
    handle: &str,
    scalar_hex: &str,
) -> Result<String, JsValue> {
    let cid = parse_curve(curve_id)?;
    sign_with_scalar(cid, round, handle, scalar_hex).map_err(|e| JsValue::from_str(&e))
}

#[wasm_bindgen]
pub struct WasmRhoSession {
    curve_id: CurveId,
    round: u64,
    inner: SteppedRhoSession,
}

#[wasm_bindgen]
impl WasmRhoSession {
    #[wasm_bindgen(constructor)]
    pub fn new(
        curve_id: &str,
        round: u64,
        randomness_hex: &str,
        seed: u64,
    ) -> Result<WasmRhoSession, JsValue> {
        let cid = parse_curve(curve_id)?;
        let sc = get_small_curve(cid)
            .ok_or_else(|| JsValue::from_str("in-browser Pollard's rho only supports 36/52/64-bit curves"))?;
        let rand = parse_randomness(randomness_hex)?;
        let pk = derive_public_key(cid, round, &rand).map_err(|e| JsValue::from_str(&e))?;
        let qx = sc
            .decode_coord(&hex::decode(&pk.x_hex).map_err(|e| JsValue::from_str(&e.to_string()))?)
            .map_err(|e| JsValue::from_str(&e))?;
        let qy = sc
            .decode_coord(
                &hex::decode(pk.y_hex.as_ref().unwrap())
                    .map_err(|e| JsValue::from_str(&e.to_string()))?,
            )
            .map_err(|e| JsValue::from_str(&e))?;

        Ok(Self {
            curve_id: cid,
            round,
            inner: SteppedRhoSession::new(sc, qx, qy, seed),
        })
    }

    pub fn step_json(&mut self, rounds: u32) -> String {
        let tick = self.inner.step(rounds);
        serde_json::to_string(&tick).unwrap_or_else(|_| "{}".to_string())
    }

    pub fn sign_solution(&self, handle: &str, scalar_hex: &str) -> Result<String, JsValue> {
        sign_with_scalar(self.curve_id, self.round, handle, scalar_hex)
            .map_err(|e| JsValue::from_str(&e))
    }
}

/// Interactive MOV transfer solver for supersingular k=2 curves (`ss-36`, `ss-52`):
/// evaluates the Tate pairing into G_T = mu_r subset F_{p^2}* and runs conjugation-map
/// Pollard's rho in F_{p^2}* with zero per-step inversions.
#[wasm_bindgen]
pub struct WasmMovSession {
    curve_id: CurveId,
    round: u64,
    inner: SteppedMovSession,
}

#[wasm_bindgen]
impl WasmMovSession {
    #[wasm_bindgen(constructor)]
    pub fn new(
        curve_id: &str,
        round: u64,
        randomness_hex: &str,
        seed: u64,
    ) -> Result<WasmMovSession, JsValue> {
        let cid = parse_curve(curve_id)?;
        let sc = get_small_curve(cid)
            .ok_or_else(|| JsValue::from_str("MOV solver only supports supersingular ss-36 / ss-52"))?;
        let rand = parse_randomness(randomness_hex)?;
        let pk = derive_public_key(cid, round, &rand).map_err(|e| JsValue::from_str(&e))?;
        let qx = sc
            .decode_coord(&hex::decode(&pk.x_hex).map_err(|e| JsValue::from_str(&e.to_string()))?)
            .map_err(|e| JsValue::from_str(&e))?;
        let qy = sc
            .decode_coord(
                &hex::decode(pk.y_hex.as_ref().unwrap())
                    .map_err(|e| JsValue::from_str(&e.to_string()))?,
            )
            .map_err(|e| JsValue::from_str(&e))?;
        let inner = SteppedMovSession::new(sc, qx, qy, seed).map_err(|e| JsValue::from_str(&e))?;
        Ok(Self {
            curve_id: cid,
            round,
            inner,
        })
    }

    pub fn transfer_info_json(&self) -> String {
        let info = self.inner.transfer_info();
        serde_json::to_string(&info).unwrap_or_else(|_| "{}".to_string())
    }

    pub fn step_json(&mut self, rounds: u32) -> String {
        let tick = self.inner.step(rounds);
        serde_json::to_string(&tick).unwrap_or_else(|_| "{}".to_string())
    }

    pub fn sign_solution(&self, handle: &str, scalar_hex: &str) -> Result<String, JsValue> {
        sign_with_scalar(self.curve_id, self.round, handle, scalar_hex)
            .map_err(|e| JsValue::from_str(&e))
    }
}
