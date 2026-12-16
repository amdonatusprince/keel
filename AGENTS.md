# AGENTS.md: how to build, test and run Keel

## Requirements

- Rust 1.84+ with the `wasm32v1-none` target: `rustup target add wasm32v1-none`
- Stellar CLI 30.0.1+ (soroban-sdk 30 refuses to build wasm without it)
- For proving: RISC Zero toolchain (`rzup`) and Docker (Groth16 wrapping)
- Node 22.12+ (agent and dashboard, not yet written)

## Test (works today, no network needed)

```bash
cargo test
```

Runs 12 contract tests (mock oracle, mock verifier) and 7 risk-engine tests,
including shared hash vectors that prove the contract and the zkVM guest hash
identically.

## Build the contract

```bash
stellar contract build
```

## Deploy to testnet (not done yet)

Planned order:

1. Deploy the Nethermind RISC Zero verifier
   (https://github.com/NethermindEth/stellar-risc0-verifier), or reuse a known
   testnet deployment.
2. Build the guest and note its image ID.
3. Deploy `keel-treasury` with: admin, USDC token, Reflector testnet oracle,
   tracked assets, verifier ID, guest image ID, policy.
4. Call `snapshot` at least 21 times (the engine needs 20 returns).

Contract IDs and transaction hashes will be listed in README.md once deployed.

## Conventions

- Any change to a byte layout must change `contracts/treasury` and
  `prover/core` together, and update the shared vectors in both test suites.
- No secrets in the repo. Testnet keys come from `stellar keys generate`.
