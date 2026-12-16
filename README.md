# Keel: an AI treasurer that has to prove it's being careful

Keel is a treasury vault on Stellar that an AI agent can manage without being
able to misuse it. The agent proposes where to put the money. A RISC Zero
program checks that the move keeps the portfolio's risk inside the limit a
human set. The vault only moves funds when that proof verifies on-chain.

**Who it's for:** DAOs, protocol treasuries and fintechs that hold stablecoins
and want an agent to manage them, but can't give an AI unchecked keys.

Built for Stellar Hacks: Full Orbit. It uses three things that shipped on
Stellar in 2026: on-chain ZK verification (BN254 / Groth16, via the RISC Zero
verifier), agent tooling, and oracles (Reflector). Cross-chain moves over CCTP
are planned.

## How it works

1. A human deploys the vault with a policy: allowed destinations, the largest
   single move, a cooldown, and a **maximum Value-at-Risk**.
2. Anyone can call `snapshot()`. It reads oracle prices and folds them into an
   on-chain hash chain, so the price history can't be faked later.
3. The agent proposes a move. The prover replays the price history inside the
   zkVM, computes a 95% historical VaR of the portfolio after the move, and
   produces a proof only if it is within the limit.
4. `execute()` rebuilds the expected proof output from the vault's own state
   and checks the proof. A wrong price, a different move, a fake risk number or
   a replayed proof all fail.

Simple rules are checked in the contract. ZK is used only for the VaR, which
needs the whole price history and is far too heavy to compute on-chain.
Details and the exact byte layout are in [ARCHITECTURE.md](ARCHITECTURE.md).

## Status (honest)

| Part | State |
|---|---|
| Vault contract `contracts/treasury` | Done. 12 unit tests pass, using a mock verifier |
| Risk engine `prover/core` | Done. 7 unit tests pass |
| Contract and engine agree on hashing | Checked by shared test vectors on both sides |
| zkVM guest `prover/guest` | Written, **not yet built** |
| Prover host, agent, adapters, dashboard | **Not started** |
| Testnet deployment | **Not yet.** Contract IDs and tx hashes will go here |

Funds currently go straight to the target address. Real Blend / DeFindex /
CCTP adapters, and recalling funds from a target, are still to do.

## How to run

See [AGENTS.md](AGENTS.md). Short version, for what runs today:

```bash
cargo test
```

## Layout

```
contracts/treasury   Soroban vault: policy, price hash chain, proof-gated execute
prover/core          Risk engine (VaR, hash chain, journal), shared by guest and host
prover/guest         RISC Zero guest that proves prover/core accepted a move
```

## Not audited

Testnet only. The RISC Zero verifier and smart-account libraries on Stellar
have not completed public audits, and neither has this code.
