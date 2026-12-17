//! `check` and `risk`, shared by `keel-engine` and `keel-prove`.
//! Each returns the JSON line to print and whether the engine accepted.
use keel_core::{evaluate, var_bps, Input};

pub fn parse(raw: &str) -> Result<Input, serde_json::Error> {
    serde_json::from_str(raw)
}

/// Would the vault accept this move? Same code path as the proof.
pub fn check(input: &Input) -> (String, bool) {
    match evaluate(input) {
        Ok(j) => {
            let v = u32::from_be_bytes(j[96..100].try_into().unwrap());
            (format!("{{\"ok\":true,\"var_bps\":{v},\"max_var_bps\":{}}}", input.max_var_bps), true)
        }
        Err(e) => (format!("{{\"ok\":false,\"error\":\"{e:?}\"}}"), false),
    }
}

/// Current portfolio VaR, ignoring the input's proposed move.
pub fn risk(input: &Input) -> (String, bool) {
    let total = input.idle + input.positions.iter().sum::<i128>();
    match var_bps(&input.snapshots, &input.target_assets, &input.positions, total) {
        Ok(v) => (format!("{{\"ok\":true,\"var_bps\":{v},\"max_var_bps\":{}}}", input.max_var_bps), true),
        Err(e) => (format!("{{\"ok\":false,\"error\":\"{e:?}\"}}"), false),
    }
}
