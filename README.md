# Keel: an AI treasurer that has to prove it's being careful

Keel is a treasury vault on Stellar that an AI agent can manage without being
able to misuse it. Claude proposes where to put the money. A RISC Zero program
computes the portfolio's Value-at-Risk over the vault's full on-chain price
history and produces a proof only if the move stays inside the limit a human
set. The vault moves funds only when that proof verifies on-chain.

The planner is model-agnostic: Claude, Gemini, OpenAI or any model on
OpenRouter. Keel's safety doesn't depend on the model behaving; it depends on
the proof.

**Who it's for:** DAOs, protocol treasuries and fintechs that hold stablecoins
and want an agent to manage them, but can't give an AI unchecked keys.

Built for Stellar Hacks: Full Orbit. It uses what shipped on Stellar in 2026:
BN254 host functions for on-chain Groth16 verification (Protocol 25), the
RISC Zero verifier, Reflector price oracles, and agent tooling.

## How it works

1. A human deploys the vault with a policy: allowed targets, the largest single
   move, a cooldown, and a **maximum VaR per period**.
2. `backfill()` seeds the vault from Reflector's own on-chain price history.
   After that, anyone can call `snapshot()`. Each round of prices is folded into
   an on-chain hash chain and emitted as an event, so the history can't be faked.
3. The agent (an LLM) reads the vault, rebuilds the history from events, checks
   it hashes to the on-chain head, and proposes one move.
4. The risk engine runs. If the move breaks the limit, the engine says why and
   the model tries again. No proof can exist for a rejected move.
5. For an accepted move, the zkVM proves the computation, wrapped in Groth16.
   `execute()` rebuilds the expected proof output from the vault's own state
   and asks the verifier. Wrong prices, a different move, a fake risk number,
   a replayed proof or a forged seal all fail.

The agent's key has no permissions on the vault. The proof is the authorisation.

Simple rules (target allowlist, move size, cooldown) are checked in the
contract. ZK is used only for the VaR, which needs the whole price history and
a sort, far too heavy for a Soroban transaction. Details and byte layouts:
[ARCHITECTURE.md](ARCHITECTURE.md).

## Live on testnet

| | Contract |
|---|---|
| Keel vault | `CAAZPE7ILLGIMNQONDTT2KMQV5FDPQCPBH43XAW67RYIIGC4KSNVELTH` |
| RISC Zero 3.2 Groth16 verifier (selector `2f34b762`) | `CBZOGM7KYSSPZFLM3BX2OQMERQOJIVWLNWJK6V2ZBEJ6KY5R6BXQAZYX` |
| Target 0: USDC lending (hold adapter) | `CA2TMNASDLJKPXAEVHR4ERHH5RDZZLHDUZJVXX3E7TB6VCE3PWZT3LQA` |
| Target 1: XLM strategy (hold adapter) | `CCKACSHXCZK42OJDRKQQKITCVG4SUEKBUZG62PYPRLLPBI5VY5HGXRYY` |
| KUSD test dollar (1,000,000 in the vault) | `CA3G6JZILGCU5WOE2OO267WIWF4SH653U3CV5D4TFSWW4ZD45VKK3Q6Z` |
| Reflector oracle (external CEX/DEX, testnet) | `CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63` |

Guest image ID: `7d01ce7ad518e3d1599a04413da5f813d24e80f5e5b56b08d202743cc9d1d2f4`.
All addresses are also in [deployments/testnet.json](deployments/testnet.json).

What has been checked against testnet:

- The vault was seeded with 21 rounds of real Reflector USDC/XLM prices.
  The history rebuilt from RPC events hashes to the on-chain head.
- On those real prices, moving 100,000 KUSD (10%) into XLM has a VaR of 2 bps
  and passes; moving 250,000 KUSD (25%) has 5 bps and is refused (limit 3 bps).
- With Gemini as the planner, a fooled agent ordered by an injected memo to put
  250,000 KUSD into XLM claimed the move was within policy; the engine measured
  5 bps against the 3 bps limit and refused. Transcripts: [docs/demo-runs.md](docs/demo-runs.md).
- An `execute` with a forged seal is rejected by the real verifier
  (`Error(Crypto, InvalidInput)`); the vault nonce stays at 0.
- Policy update tx: `867ba8703feb03d9c49479212a1f91fdada39b3265edcc482373a50ab9b7443b`.

## Status (honest)

| Part | State |
|---|---|
| Vault contract | Done. 15 tests (mock oracle and verifier), deployed |
| Hold adapter | Done. 1 test, deployed. Stands in for Blend / DeFindex |
| Risk engine `prover/core` | Done. 7 tests, including vectors shared with the contract |
| zkVM guest + prover `keel-prove` | Done. Real STARK proofs in ~150 s on an M-series Mac |
| Verifier for RISC Zero 3.2 | Rebuilt from Nethermind's repo on soroban-sdk 30 with exported 3.2 parameters; selector matches |
| Chain reader / executor (`agent/`) | Done, run against testnet |
| LLM agent (`agent/src/agent.ts`, `planners.ts`) | Claude, Gemini, OpenAI, OpenRouter planners. **Run live with Gemini** (dry runs, see docs/demo-runs.md); the others are type-checked only |
| Groth16 proof and a proven `execute` on testnet | **In progress.** Groth16 wrapping needs an x86 prover image; on Apple Silicon it runs under emulation |
| Real Blend / CCTP adapters, recalling funds, dashboard | **Not started** |

Limits to know: VaR is one-period historical simulation, a real risk measure
but not a full risk model. Positions are valued at cost. RPC keeps events for
a limited window, so a long-lived vault needs an indexer to rebuild history.

## How to run

Full steps, including deploying your own copy, are in [AGENTS.md](AGENTS.md).

```bash
cargo test                                   # contracts: 16 tests
(cd prover && cargo test -p keel-core)       # risk engine: 7 tests
(cd agent && pnpm install && pnpm typecheck)
```

Ask a model for a move against the live vault (dry run: proposes and checks, no tx):

```bash
cd agent && node src/agent.ts --provider gemini   # or claude, openai, openrouter
```

## Layout

```
contracts/treasury      Vault: policy, price hash chain, backfill, proof-gated execute
contracts/hold-adapter  Placeholder allocation target
prover/core             Risk engine (VaR, hash chain, journal), shared by guest and host
prover/methods/guest    RISC Zero guest
prover/host             keel-prove CLI: check, prove, image-id, selector, verifier-params
verifier/               RISC Zero 3.2 parameters for the Groth16 verifier, build script output
agent/                  Chain reader, executor, Claude agent (TypeScript)
scripts/                build-verifier.sh, deploy-testnet.sh
```

## Not audited

Testnet only. Neither this code nor the RISC Zero verifier on Stellar has been
audited.
