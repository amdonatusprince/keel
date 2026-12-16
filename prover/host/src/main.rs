//! keel-prove: turns a proposed treasury move into a proof the vault accepts.
//!
//! ```text
//! keel-prove image-id                         print the guest image ID (hex)
//! keel-prove selector                         print the Groth16 verifier selector
//! keel-prove check <input.json>               run the risk engine natively, no proof
//! keel-prove prove <input.json> <out.json>    prove (STARK; fast, for development)
//! keel-prove prove <input.json> <out.json> --groth16
//!                                             prove and wrap in Groth16 for on-chain use
//!   [--elf <guest.bin>] [--expect-image-id <hex>]
//!                                             prove a pinned guest binary, and refuse to
//!                                             start if its image ID is not the vault's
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

/// The guest program to prove: the one compiled into this binary, or a pinned
/// ELF given with `--elf <path>`. Proving with a pinned ELF guarantees the
/// image ID the vault was deployed with, whatever machine runs the prover.
struct Guest {
    elf: Vec<u8>,
    id: R0Digest,
}

fn guest(args: &[String]) -> Result<Guest> {
    match args.iter().position(|a| a == "--elf") {
        Some(i) => {
            let path = args.get(i + 1).context("--elf needs a path")?;
            let elf = fs::read(path).with_context(|| format!("reading {path}"))?;
            let id = risc0_zkvm::compute_image_id(&elf)?;
            Ok(Guest { elf, id })
        }
        None => Ok(Guest { elf: KEEL_GUEST_ELF.to_vec(), id: KEEL_GUEST_ID.into() }),
    }
}

impl Guest {
    fn id_bytes(&self) -> [u8; 32] {
        self.id.as_bytes().try_into().unwrap()
    }

    /// Fail before spending minutes on a proof the vault would reject.
    fn check_expected(&self, args: &[String]) -> Result<()> {
        if let Some(i) = args.iter().position(|a| a == "--expect-image-id") {
            let want = args.get(i + 1).context("--expect-image-id needs a hex id")?;
            let got = hex::encode(self.id_bytes());
            if &got != want {
                bail!("guest image ID {got} != expected {want}; the vault would reject this proof");
            }
        }
        Ok(())
    }
}

fn read_input(path: &str) -> Result<Input> {
    let raw = fs::read_to_string(path).with_context(|| format!("reading {path}"))?;
    serde_json::from_str(&raw).with_context(|| format!("parsing {path}"))
}

fn var_of(journal: &[u8]) -> u32 {
    u32::from_be_bytes(journal[96..100].try_into().unwrap())
}

/// The `parameters.json` the Nethermind Groth16 verifier must be built with to
/// accept proofs from this RISC Zero version. Build the verifier with it and
/// check its printed SELECTOR equals `keel-prove selector`.
fn verifier_params() -> Result<String> {
    use ark_bn254::{Bn254, G1Affine, G2Affine};
    use ark_ec::AffineRepr;
    use ark_serialize::CanonicalDeserialize;
    use serde_json::{json, Value};

    let p = risc0_zkvm::Groth16ReceiptVerifierParameters::default();
    let bytes: Vec<u8> = serde_json::from_value(serde_json::to_value(&p.verifying_key)?)?;
    let vk = ark_groth16::VerifyingKey::<Bn254>::deserialize_compressed(&bytes[..])
        .or_else(|_| ark_groth16::VerifyingKey::<Bn254>::deserialize_uncompressed(&bytes[..]))
        .with_context(|| format!("decoding RISC Zero verifying key ({} bytes)", bytes.len()))?;

    let g1 = |pt: &G1Affine| -> Value {
        let (x, y) = pt.xy().unwrap();
        json!({ "x": x.to_string(), "y": y.to_string() })
    };
    // The verifier's build.rs reads x1/y1 as the imaginary parts (c1) and
    // x2/y2 as the real parts (c0).
    let g2 = |pt: &G2Affine| -> Value {
        let (x, y) = pt.xy().unwrap();
        json!({
            "x1": x.c1.to_string(), "x2": x.c0.to_string(),
            "y1": y.c1.to_string(), "y2": y.c0.to_string(),
        })
    };
    let out = json!({
        "version": "3.2.0",
        "control_root": hex::encode(p.control_root.as_bytes()),
        // The verifier's build.rs reverses this field, so store it reversed.
        "bn254_control_id": hex::encode(p.bn254_control_id.as_bytes().iter().rev().copied().collect::<Vec<u8>>()),
        "verification_key": {
            "alpha": g1(&vk.alpha_g1),
            "beta": g2(&vk.beta_g2),
            "gamma": g2(&vk.gamma_g2),
            "delta": g2(&vk.delta_g2),
            "IC": vk.gamma_abc_g1.iter().map(g1).collect::<Vec<_>>(),
        }
    });
    Ok(serde_json::to_string_pretty(&out)?)
}

fn main() -> Result<()> {
    let args: Vec<String> = env::args().skip(1).collect();
    match args.first().map(String::as_str) {
        Some("image-id") => {
            println!("{}", hex::encode(guest(&args)?.id_bytes()));
        }
        Some("selector") => {
            // Must equal the on-chain Groth16 verifier's `selector()`, or the
            // verifier was built for different RISC Zero parameters.
            use risc0_zkvm::{sha::Digestible, Groth16ReceiptVerifierParameters};
            let d = Groth16ReceiptVerifierParameters::default().digest();
            println!("{}", hex::encode(&d.as_bytes()[..4]));
        }
        Some("params") => {
            // Values for the on-chain verifier's parameters.json.
            use risc0_zkvm::sha::Digestible;
            let p = risc0_zkvm::Groth16ReceiptVerifierParameters::default();
            println!(
                "{{\"control_root\":\"{}\",\"bn254_control_id\":\"{}\",\"vk_digest\":\"{}\"}}",
                hex::encode(p.control_root.as_bytes()),
                hex::encode(p.bn254_control_id.as_bytes()),
                hex::encode(p.verifying_key.digest().as_bytes())
            );
            if args.iter().any(|a| a == "--vk") {
                println!("{}", serde_json::to_string_pretty(&p.verifying_key)?);
            }
        }
        Some("verifier-params") => {
            println!("{}", verifier_params()?);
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
        Some("risk") => {
            // Current portfolio VaR, ignoring the input's proposed move. Same
            // code path as the proof; used by the dashboard's risk gauge.
            let input = read_input(args.get(1).context("usage: risk <input.json>")?)?;
            let total = input.idle + input.positions.iter().sum::<i128>();
            match keel_core::var_bps(&input.snapshots, &input.target_assets, &input.positions, total) {
                Ok(v) => println!("{{\"ok\":true,\"var_bps\":{v},\"max_var_bps\":{}}}", input.max_var_bps),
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
            let g = guest(&args)?;
            g.check_expected(&args)?;
            let input = read_input(inp)?;

            // Fail fast with a readable reason instead of a guest panic.
            if let Err(e) = evaluate(&input) {
                bail!("no proof possible, risk engine rejected the move: {e:?}");
            }

            let exec_env = ExecutorEnv::builder().write(&input)?.build()?;
            let opts = if groth16 { ProverOpts::groth16() } else { ProverOpts::succinct() };
            let t = Instant::now();
            let info = default_prover().prove_with_opts(exec_env, &g.elf, &opts)?;
            let secs = t.elapsed().as_secs_f64();
            let receipt = info.receipt;
            receipt.verify(g.id).context("receipt failed local verification")?;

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
                image_id: hex::encode(g.id_bytes()),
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
