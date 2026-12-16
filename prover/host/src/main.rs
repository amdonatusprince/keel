//! keel-prove: turns a proposed treasury move into a proof the vault accepts.
//!
//! ```text
//! keel-prove image-id                         print the guest image ID (hex)
//! keel-prove selector                         print the Groth16 verifier selector
//! keel-prove check <input.json>               run the risk engine natively, no proof
//! keel-prove prove <input.json> <out.json>    prove (STARK; fast, for development)
//! keel-prove prove <input.json> <out.json> --groth16
//!                                             prove and wrap in Groth16 for on-chain use
//! ```
//!
//! `input.json` is a serialized `keel_core::Input`, normally written by the
//! agent from on-chain state. Set `RISC0_DEV_MODE=1` for instant fake proofs
//! while wiring things up (the on-chain verifier will reject them).
use anyhow::{bail, Context, Result};
use keel_core::{evaluate, Input};
use keel_methods::{KEEL_GUEST_ELF, KEEL_GUEST_ID};
use risc0_zkvm::{default_prover, sha::Digest as R0Digest, ExecutorEnv, ProverOpts};
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::{env, fs, time::Instant};

#[derive(Serialize)]
struct ProofOut {
    image_id: String,
    journal: String,
    journal_digest: String,
    target: u32,
    amount: String,
    var_bps: u32,
    max_var_bps: u32,
    /// `selector || groth16 seal`, ready for `Treasury::execute`. Empty unless --groth16.
    seal: String,
    kind: &'static str,
    prove_seconds: f64,
}

fn image_id_bytes() -> [u8; 32] {
    let d: R0Digest = KEEL_GUEST_ID.into();
    d.as_bytes().try_into().unwrap()
}

fn read_input(path: &str) -> Result<Input> {
    let raw = fs::read_to_string(path).with_context(|| format!("reading {path}"))?;
    serde_json::from_str(&raw).with_context(|| format!("parsing {path}"))
}

fn var_of(journal: &[u8]) -> u32 {
    u32::from_be_bytes(journal[96..100].try_into().unwrap())
}

fn main() -> Result<()> {
    let args: Vec<String> = env::args().skip(1).collect();
    match args.first().map(String::as_str) {
        Some("image-id") => {
            println!("{}", hex::encode(image_id_bytes()));
        }
        Some("selector") => {
            // Must equal the on-chain Groth16 verifier's `selector()`, or the
            // verifier was built for different RISC Zero parameters.
            use risc0_zkvm::{sha::Digestible, Groth16ReceiptVerifierParameters};
            let d = Groth16ReceiptVerifierParameters::default().digest();
            println!("{}", hex::encode(&d.as_bytes()[..4]));
        }
        Some("check") => {
            let input = read_input(args.get(1).context("usage: check <input.json>")?)?;
            match evaluate(&input) {
                Ok(j) => println!(
                    "{{\"ok\":true,\"var_bps\":{},\"max_var_bps\":{}}}",
                    var_of(&j),
                    input.max_var_bps
                ),
                Err(e) => {
                    println!("{{\"ok\":false,\"error\":\"{e:?}\"}}");
                    std::process::exit(2);
                }
            }
        }
        Some("prove") => {
            let (inp, out) = match (args.get(1), args.get(2)) {
                (Some(i), Some(o)) => (i, o),
                _ => bail!("usage: prove <input.json> <out.json> [--groth16]"),
            };
            let groth16 = args.iter().any(|a| a == "--groth16");
            let input = read_input(inp)?;

            // Fail fast with a readable reason instead of a guest panic.
            if let Err(e) = evaluate(&input) {
                bail!("no proof possible, risk engine rejected the move: {e:?}");
            }

            let exec_env = ExecutorEnv::builder().write(&input)?.build()?;
            let opts = if groth16 { ProverOpts::groth16() } else { ProverOpts::succinct() };
            let t = Instant::now();
            let info = default_prover().prove_with_opts(exec_env, KEEL_GUEST_ELF, &opts)?;
            let secs = t.elapsed().as_secs_f64();
            let receipt = info.receipt;
            receipt.verify(KEEL_GUEST_ID).context("receipt failed local verification")?;

            let journal = receipt.journal.bytes.clone();
            if journal.len() != keel_core::JOURNAL_LEN {
                bail!("unexpected journal length {}", journal.len());
            }
            let seal = if groth16 {
                let g = receipt.inner.groth16().context("expected a Groth16 receipt")?;
                // Same encoding as risc0-ethereum-contracts `encode_seal`: the
                // first 4 bytes of the verifier parameters digest select the
                // verifier, followed by the raw Groth16 seal.
                let mut s = g.verifier_parameters.as_bytes()[..4].to_vec();
                s.extend_from_slice(&g.seal);
                hex::encode(s)
            } else {
                String::new()
            };

            let res = ProofOut {
                image_id: hex::encode(image_id_bytes()),
                journal_digest: hex::encode(Sha256::digest(&journal)),
                journal: hex::encode(&journal),
                target: input.target,
                amount: input.amount.to_string(),
                var_bps: var_of(&journal),
                max_var_bps: input.max_var_bps,
                seal,
                kind: if groth16 { "groth16" } else { "succinct" },
                prove_seconds: secs,
            };
            fs::write(out, serde_json::to_string_pretty(&res)?)?;
            eprintln!(
                "proved in {secs:.1}s: var {} bps (limit {}), wrote {out}",
                res.var_bps, res.max_var_bps
            );
        }
        _ => bail!("usage: keel-prove <image-id | check | prove> ..."),
    }
    Ok(())
}
