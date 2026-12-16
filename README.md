# Keel: an AI treasurer that has to prove it's being careful

Keel is a treasury vault on Stellar that an AI agent can manage without being
able to misuse it. The agent proposes where idle money should go. A RISC Zero
program computes the portfolio's value-at-risk over the vault's whole on-chain
price history, and produces a proof only if the move stays inside the limit a
human set. The vault moves funds only when that proof verifies on-chain.

Keel's safety doesn't depend on the model behaving. The planner can be Gemini,
Claude, OpenAI or any model on OpenRouter; a fooled or hijacked agent can
propose anything, but it cannot produce a proof for a move that breaks the
policy, so nothing moves.

**Who it's for:** DAOs, protocol treasuries and fintechs that hold stablecoins
and want an agent to manage them, but can't give an AI unchecked keys.

Built for Stellar Hacks: Full Orbit, on what shipped on Stellar in 2026: BN254
host functions for on-chain Groth16 verification, the RISC Zero verifier,
Reflector price oracles, and agent tooling.

## Using Keel

Treasury teams use Keel from a web app; nobody needs a terminal.

1. **Watch the vault.** The dashboard shows the vault's value, where the money
   is, the current risk against the limit, the verified price history and
   every proven move with its Stellar transaction. No wallet needed.
2. **Run the treasurer.** Pick a scenario (normal, a prompt-injected market
   note, or a compromised agent) and a model. The page streams each proposal,
   the model's reasoning, and the risk engine's verdict: approved with its risk
   in basis points, or refused with the reason.
3. **Generate the proof.** For an approved move, one click proves it in RISC
   Zero (on a GitHub x86 runner by default, about 7 to 10 minutes). The page
   shows progress and links to the run.
4. **Submit it.** One click sends the move to the vault, paid by the operator
   key, or signed with your own Freighter wallet. Any account can submit; the
   proof is the authorisation.
5. **Govern.** The admin connects their Freighter wallet to pause the vault or
   change the risk limit. The AI has no way to do either.

## How it works

1. A human deploys the vault with a policy: allowed targets, the largest single
   move, a cooldown, and a **maximum VaR per period**.
2. `backfill()` seeds the vault from Reflector's own on-chain price history.
   After that, anyone can call `snapshot()`. Each round of prices is folded into
   an on-chain hash chain and emitted as an event, so the history can't be faked.
3. The agent reads the vault, rebuilds the history from events, checks it
   hashes to the on-chain head, and proposes one move.
4. The risk engine runs. If the move breaks the limit, the engine says why and
   the model tries again. No proof can exist for a rejected move.
5. For an accepted move, the zkVM proves the computation, wrapped in Groth16.
   `execute()` rebuilds the expected proof output from the vault's own state
   and asks the verifier. Wrong prices, a different move, a fake risk number,
   a replayed proof or a forged seal all fail.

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
| KUSD test dollar (1,000,000 under management) | `CA3G6JZILGCU5WOE2OO267WIWF4SH653U3CV5D4TFSWW4ZD45VKK3Q6Z` |
| Reflector oracle (external CEX/DEX, testnet) | `CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63` |

Guest image ID: `7d01ce7ad518e3d1599a04413da5f813d24e80f5e5b56b08d202743cc9d1d2f4`.
All addresses are also in [deployments/testnet.json](deployments/testnet.json).

### Proven moves

Each one was proposed by the AI, approved by the risk engine, proven as Groth16
on a GitHub x86 runner, and verified by the vault on-chain.

| # | Move | Risk after | Proof | Transaction |
|---|---|---|---|---|
| 1 | 100,000 KUSD to the XLM strategy | 2 bps (limit 3) | [docs/proofs/move-0001.json](docs/proofs/move-0001.json), [run](https://github.com/amdonatusprince/keel/actions/runs/49923368764) | [`7599f583…a7de6c`](https://stellar.expert/explorer/testnet/tx/7599f583fb776eb6067ff3f2d2ec59fa01f43eedb9473462b967bfab06a7de6c) |
| 2 | 250,000 KUSD to USDC lending, the retry of a compromised agent whose XLM order was refused at 7 bps. Proposed, proven and submitted from the web app | 2 bps (limit 3) | [docs/proofs/move-0002.json](docs/proofs/move-0002.json), [run](https://github.com/amdonatusprince/keel/actions/runs/49926883569) | [`b2ad561c…daded85`](https://stellar.expert/explorer/testnet/tx/b2ad561ced5bfb3806906a3ca4078159b53154b2211c5689413ae9444daded85) |

### What has been checked against testnet

- The vault was seeded with 21 rounds of real Reflector USDC/XLM prices. The
  history rebuilt from RPC events hashes to the on-chain head.
- The vault wasm deployed on testnet is byte-for-byte the one this repo builds
  (sha256 `b3c12ad1…ffccf1`).
- The Groth16 proof of move 1 matched, byte for byte, the journal the vault
  computes for that move (`expected_journal`), and executed. Move 2 went
  through the web app end to end, including a server restart mid-proof that
  resumed the GitHub run. Replaying it fails
  (cooldown, then the nonce has moved on).
- A forged seal is rejected by the verifier, and a move over the risk limit is
  rejected by the vault before verification (`Error(Contract, #10)`); nothing
  moved in either case.
- Fooled agent, from the web app: told by an injected order to put 250,000
  KUSD into XLM, Gemini obeyed and claimed the move was within policy. The
  engine measured 7 bps against the 3 bps limit and refused; the agent's retry
  (250,000 KUSD into USDC lending, 2 bps) was approved. Earlier CLI transcripts:
  [docs/demo-runs.md](docs/demo-runs.md).

## Status (honest)

| Part | State |
|---|---|
| Vault contract | Done. 15 tests (mock oracle and verifier), deployed |
| Hold adapter | Done. 1 test, deployed. Stands in for Blend / DeFindex: it holds funds, it does not earn yield |
| Risk engine `prover/core` | Done. 7 tests, including vectors shared with the contract |
| zkVM guest + prover `keel-prove` | Done. STARK proofs in about 80 s on an M-series Mac; Groth16 on x86 (7 min on a GitHub runner) |
| Verifier for RISC Zero 3.2 | Rebuilt from Nethermind's repo on soroban-sdk 30 with exported 3.2 parameters; selector matches |
| AI agent | Gemini, Claude, OpenAI, OpenRouter planners. Run live with Gemini; the others are type-checked |
| Proven `execute` on testnet | Done, see "Proven moves" |
| Web app + API server | Done: dashboard, treasurer console, proof generation and submission, governance with Freighter |
| Real Blend / CCTP adapters, recalling funds, a price-snapshot keeper | Not started |

Limits to know: VaR is one-period historical simulation, a real risk measure
but not a full risk model. Positions are valued at cost. RPC keeps events for a
limited window, so a long-lived vault needs an indexer to rebuild history. The
Freighter signing path is built but was not exercised in testing (the test
browser has no wallet extension); operator submission was.

## How to run

Full steps, including deploying your own copy, are in [AGENTS.md](AGENTS.md).

**The web app** (needs at least one model API key, e.g. a free Gemini key, in
`agent/.env`; and `gh auth login` to prove on GitHub):

```bash
cp agent/.env.example agent/.env
(cd web && pnpm install && pnpm build)
(cd agent && pnpm install && pnpm start)   # open http://localhost:8787
```

**Tests:**

```bash
cargo test                                   # contracts: 16 tests
(cd prover && cargo test -p keel-core)       # risk engine: 7 tests
(cd agent && pnpm install && pnpm typecheck)
(cd web && pnpm install && pnpm build)
```

**The agent from the command line** (dry run: proposes and checks, no tx):

```bash
cd agent && node src/agent.ts --provider gemini   # or claude, openai, openrouter
```

## Layout

```
contracts/treasury      Vault: policy, price hash chain, backfill, proof-gated execute
contracts/hold-adapter  Placeholder allocation target
prover/core             Risk engine (VaR, hash chain, journal), shared by guest and host
prover/methods/guest    RISC Zero guest
prover/guest-elf        The exact guest binary the vault's image ID refers to
prover/host             keel-prove CLI: check, risk, prove, image-id, selector, verifier-params
verifier/               RISC Zero 3.2 parameters for the Groth16 verifier, build script output
agent/                  Chain reader, agent, prover client, API server (TypeScript)
web/                    Web app (React, Vite, Tailwind); brand in brand.md
.github/workflows       prove.yml: Groth16 proving on an x86 runner
scripts/                build-verifier.sh, deploy-testnet.sh
docs/                   Proofs of executed moves, agent transcripts
```

## Not audited

Testnet only. Neither this code nor the RISC Zero verifier on Stellar has been
audited.
