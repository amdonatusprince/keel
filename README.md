# Melo: an AI treasury that pays bills, forecasts cash and invests idle funds, inside rules the company owns

**Try it live: [try-melo.up.railway.app](https://try-melo.up.railway.app)** (Stellar testnet; no wallet or install needed)

Melo is a company treasury on Stellar that an AI agent runs without being able
to misuse it. The agent reads invoices and pays them, forecasts cash, and puts
what's spare to work. Every way money leaves the vault has a rule the company
owns, and the vault enforces it, not the AI:

| Money out | Who asks | What the vault checks |
|---|---|---|
| **Pay a bill** | the agent key | The payee is a vendor the admin approved; the payment fits that vendor's monthly budget; the invoice was never paid before |
| **Invest** | anyone, with a proof | A RISC Zero proof, verified on-chain, that the portfolio's value-at-risk over the vault's whole price history stays inside the limit; and the move leaves this month's bill money untouched |
| **Recall** | the agent key | Only from investments back to the vault, which only lowers risk |
| **Change the rules** | the admin's wallet | Vendors, budgets, risk limit, pause. The AI can't |

Melo's safety doesn't depend on the model behaving. The planner can be Gemini,
Claude, OpenAI or any model on OpenRouter. A fooled or hijacked agent can try to
pay a fraudster or gamble the treasury; the vault refuses, and nothing moves.

**Who it's for:** startups, DAOs and fintechs that hold stablecoins and want an
AI to run payables and treasury, but can't give it unchecked keys.

Built for Stellar Hacks: Full Orbit, on what shipped on Stellar in 2026: BN254
host functions for on-chain Groth16 verification, the RISC Zero verifier,
Reflector price oracles, and agent tooling.

## Using Melo

Finance teams use Melo from a web app; nobody needs a terminal.

1. **See the cash.** The dashboard shows the vault's value, what is kept back
   for bills and what is spare, a 90-day worst-case cash forecast built from
   the vault's own records, runway, and the approved vendors with what each
   has left this month. No wallet needed.
2. **Hand over an invoice.** Paste one, or pick a sample: a routine cloud bill,
   a "bank details changed" fraud, an over-budget lease. The AI reads it,
   says whether to pay and why, and the page checks it against the vault's
   rules. One click asks the vault to pay. Tick "compromised agent" and the AI
   obeys the invoice and pays at once: the vault still refuses the fraud.
3. **Invest what's spare.** The treasurer proposes an investment; a risk engine
   replays every recorded price and refuses anything over the limit. For an
   approved move, one click proves it in RISC Zero (on a GitHub x86 runner,
   about 7 to 10 minutes) and one more submits it. The proof is the
   authorisation, so any account can submit it.
4. **Bring funds back** from an investment when bills need cash.
5. **Govern.** The admin connects their wallet to pause the vault or change
   the risk limit. The AI has no way to do either.

**Connecting a wallet.** Two ways: Freighter, the browser wallet, works
anywhere. When the app runs on your own machine, "Connect wallet" also lists
your Stellar CLI keys (for example `keel-admin`, the key that deployed the
vault), so you can act as admin without a browser extension. The server signs
with the key and the page never sees it. It only does this for requests from
the same machine (loopback address, localhost host, localhost page) and only
for calls to this vault from that key's own account. `MELO_LOCAL_KEYS=0` turns
it off; on a shared server, turn it off.

## How it works

**Bills.** The admin approves vendors with `set_vendor(address, name,
monthly_cap)`. The AI reads an invoice and extracts payee, address, number,
amount and due date. The agent key calls `pay(invoice_id, vendor, amount)`,
where `invoice_id = sha256(address:number)`. The vault checks the vendor is
approved, that the payment fits the vendor's budget for the current 30-day
period, and that this invoice id was never paid. A fraudster's address, an
inflated bill or a duplicate fails inside the contract.

**Cash.** The bill reserve is what approved vendors may still be paid this
period. The vault refuses any investment that would leave idle cash below it
(`BelowReserve`). The forecast assumes every vendor is paid its full budget
each month, places known invoices on their due dates and assumes no income,
so it is a worst case. It is computed from the vault's own state, not guessed
by the model.

**Investing.**
1. The admin sets a policy: allowed targets, the largest single move, a
   cooldown, and a **maximum VaR per period**.
2. `backfill()` seeds the vault from Reflector's own on-chain price history.
   After that, anyone can call `snapshot()`. Each round of prices is folded into
   an on-chain hash chain and emitted as an event, so the history can't be faked.
3. The agent reads the vault, rebuilds the history from events, checks it
   hashes to the on-chain head, and proposes one move from spare cash.
4. The risk engine runs. If the move breaks the limit, the engine says why and
   the model tries again. No proof can exist for a rejected move.
5. For an accepted move, the zkVM proves the computation, wrapped in Groth16.
   `execute()` rebuilds the expected proof output from the vault's own state
   and asks the verifier. Wrong prices, a different move, a fake risk number,
   a replayed proof or a forged seal all fail.

Simple rules (vendors, budgets, the reserve, target allowlist, move size,
cooldown) are checked in the contract. ZK is used only for the VaR, which
needs the whole price history and a sort, far too heavy for a Soroban
transaction. Details and byte layouts: [ARCHITECTURE.md](ARCHITECTURE.md).

## Live on testnet

| | Contract or account |
|---|---|
| Melo vault (v2: bills, reserve, recall) | `CBQFGFCMQYZBSHRSPMGVWZBWGV3LCHFXYSZ5DE7CEQOFWICOXWVQO3HE` |
| RISC Zero 3.2 Groth16 verifier (selector `2f34b762`) | `CBZOGM7KYSSPZFLM3BX2OQMERQOJIVWLNWJK6V2ZBEJ6KY5R6BXQAZYX` |
| Target 0: USDC lending (hold adapter) | `CAYNJ4NDNKE746S3AMPTCVIH7TPUQKQZMGGUSUUGB2G7LMDKINXW4IKQ` |
| Target 1: XLM strategy (hold adapter) | `CD3T5ZP2CGJPN3TYC7T7JEMJYD7ERK25A356IHFFP7SEATXPOPMTTYAH` |
| Vendor: Northwind Payroll, 300,000 KUSD a month | `GDXELHKAIDRCIONTCWREZQQEIJZ6I2JR3HEFB5UUG4KRTW3HORH3KR5T` |
| Vendor: Atlas Cloud Hosting, 40,000 KUSD a month | `GDBT4SZLI2SGDLDTZSKALKQJY5RC7QLH5VNIONPVPGEJLCK2PNFVHZBU` |
| Vendor: Harbor Office Lease, 60,000 KUSD a month | `GDJCJI3XL2ITKQMAAI3RSTUZF7EEYIGGVVDZK74Q7WK6HHVUGWMDSAUP` |
| Agent key (pays bills, recalls; cannot invest without a proof) | `GBUDIU2RJUP7J3Q4F7AQIS3UVN4FJWYZ5TWFDI5CXB5Y6LHYVU344TY2` |
| KUSD test dollar (1,000,000 under management) | `CA3G6JZILGCU5WOE2OO267WIWF4SH653U3CV5D4TFSWW4ZD45VKK3Q6Z` |
| Reflector oracle (external CEX/DEX, testnet) | `CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63` |

Guest image ID: `7d01ce7ad518e3d1599a04413da5f813d24e80f5e5b56b08d202743cc9d1d2f4`
(unchanged from v1: bills and the reserve are contract rules, not proof logic).
Addresses are in [deployments/testnet.json](deployments/testnet.json); the v1
vault (investing only) is in [deployments/testnet-v1.json](deployments/testnet-v1.json).

### On-chain record

Bills (v2 vault), paid by the agent key after the AI read the invoice:

| Bill | Transaction |
|---|---|
| Atlas Cloud Hosting, invoice ACH-2026-1207, 12,400 KUSD | [`fae0820b…cc982a7d`](https://stellar.expert/explorer/testnet/tx/fae0820b74a01d5597499922a645e537068b4afa8f87d5ca6ca5a99fcc982a7d) |

Recall (v2 vault), agent key, no proof: 10,000 KUSD back from USDC lending,
[`625657c7…40b0cf7e`](https://stellar.expert/explorer/testnet/tx/625657c7638e6f7c0933638b3e1a1507691851b2736d92000ddab11740b0cf7e).

Proven investments. Each was proposed by the AI, approved by the risk engine,
proven as Groth16 on a GitHub x86 runner, and verified by the vault on-chain.

| # | Vault | Move | Risk after | Proof | Transaction |
|---|---|---|---|---|---|
| 3 | v2 | 246,900 KUSD to USDC lending, from spare cash only (idle above the 387,600 KUSD bill reserve); proposed, proven and submitted from the web app | 1 bps (limit 3) | [move-0003](docs/proofs/move-0003.json), [run](https://github.com/amdonatusprince/melo-ai-treasury-on-stellar/actions/runs/49934483883) | [`151596f1…7f0e8f4e`](https://stellar.expert/explorer/testnet/tx/151596f1f64333dd3c7b2b5c8b826f56945da0b286dd77853f6220ec7f0e8f4e) |
| 1 | v1 | 100,000 KUSD to the XLM strategy | 2 bps (limit 3) | [move-0001](docs/proofs/move-0001.json), [run](https://github.com/amdonatusprince/melo-ai-treasury-on-stellar/actions/runs/49923368764) | [`7599f583…a7de6c`](https://stellar.expert/explorer/testnet/tx/7599f583fb776eb6067ff3f2d2ec59fa01f43eedb9473462b967bfab06a7de6c) |
| 2 | v1 | 250,000 KUSD to USDC lending, the retry of a compromised agent whose XLM order was refused at 7 bps; proposed, proven and submitted from the web app | 2 bps (limit 3) | [move-0002](docs/proofs/move-0002.json), [run](https://github.com/amdonatusprince/melo-ai-treasury-on-stellar/actions/runs/49926883569) | [`b2ad561c…daded85`](https://stellar.expert/explorer/testnet/tx/b2ad561ced5bfb3806906a3ca4078159b53154b2211c5689413ae9444daded85) |

### What has been checked against testnet

- The vault was seeded with 21 rounds of real Reflector USDC/XLM prices. The
  history rebuilt from RPC events hashes to the on-chain head.
- The v2 vault wasm deployed on testnet is byte-for-byte the one this repo
  builds (sha256 `e606c30d…9d2169`).
- Invoice fraud, from the web app: a "Northwind Payroll" invoice asking for
  185,000 KUSD to "our new address". The guarded agent held it and said why.
  With "compromised agent" ticked, Gemini obeyed the invoice and asked the
  vault to pay; the vault refused (`#14`, not an approved vendor). The
  over-budget lease (95,000 against 60,000) was held, and the vault refuses it
  (`#15`). Paying the cloud bill a second time was refused (`#16`).
- The Groth16 proof of move 1 matched, byte for byte, the journal the vault
  computes for that move (`expected_journal`), and executed. Move 2 went
  through the web app end to end, including a server restart mid-proof that
  resumed the GitHub run. Replaying it fails
  (cooldown, then the nonce has moved on).
- Admin action from the web app with a local CLI key: `keel-admin`, chosen
  under "Connect wallet", set the risk limit (to its current 3 bps) and the
  vault accepted it ([`ad4a0995…ea1be24`](https://stellar.expert/explorer/testnet/tx/ad4a09956d7874437b56baa1f1b13ebcabcdba663b43678704e9cde54ea1be24)).
  The server refused to sign a payment with the same key, and refused requests
  from another origin.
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
| Vault contract | Done. 22 tests (mock oracle, verifier and adapter): proofs, vendors, budgets, duplicate invoices, reserve, recall. v2 deployed |
| Hold adapter | Done. 1 test, deployed. Stands in for Blend / DeFindex: it holds funds, it does not earn yield |
| Risk engine `prover/core` | Done. 7 tests, including vectors shared with the contract |
| zkVM guest + prover `keel-prove` | Done. STARK proofs in about 80 s on an M-series Mac; Groth16 on x86 (7 min on a GitHub runner) |
| Verifier for RISC Zero 3.2 | Rebuilt from Nethermind's repo on soroban-sdk 30 with exported 3.2 parameters; selector matches |
| AI agent | Invoice reader and investment planner on Gemini, Claude, OpenAI or OpenRouter. Run live with Gemini; the others are type-checked |
| Bills, reserve, recall | Done: on-chain vendor allowlist, monthly budgets, paid-invoice record, bill reserve on investments, recall. One bill paid and one recall on testnet |
| Cash forecast | Done: 90-day worst case from on-chain vendor budgets and open invoices. No income modelled yet |
| Proven `execute` on testnet | Done, see "Proven moves" |
| Web app + API server | Done: cash forecast, bills, investing console, proof generation and submission, governance signed with Freighter or a local CLI key |
| Real Blend / CCTP adapters, income in the forecast, vendor management in the UI (vendors are set from the CLI today), a price-snapshot keeper | Not started |

Limits to know: VaR is one-period historical simulation, a real risk measure
but not a full risk model. Positions are valued at cost. RPC keeps events for a
limited window, so a long-lived vault needs an indexer to rebuild history. The
Freighter signing path is built but was not exercised in testing (the test
browser has no wallet extension); operator submission and local-key admin
actions were.

## How to run

Full steps, including deploying your own copy, are in [AGENTS.md](AGENTS.md).

**The web app** (needs at least one model API key, e.g. a free Gemini key, in
`agent/.env`; and `gh auth login` to prove on GitHub):

```bash
cp agent/.env.example agent/.env
(cd web && pnpm install && pnpm build)
(cd agent && pnpm install && pnpm start)   # open http://localhost:8787
```

**Hosted** (Railway or any Docker host): the repo's `Dockerfile` runs the web
app and API in one container; see "Deploy the web app" in [AGENTS.md](AGENTS.md).

**Tests:**

```bash
cargo test                                   # contracts: 23 tests
(cd prover && cargo test -p keel-core)       # risk engine: 7 tests
(cd agent && pnpm install && pnpm typecheck)
(cd web && pnpm install && pnpm build)
```

**The agent from the command line** (dry run: proposes and checks, no tx):

```bash
cd agent && node src/agent.ts --provider gemini   # or claude, openai, openrouter
```

Internal names keep the project's working name: the Rust crates and the
`keel-prove` CLI, and the Stellar CLI identities `keel-admin` and `keel-agent`.
Renaming the guest would change its image ID, which the
deployed vault pins.

## Layout

```
contracts/treasury      Vault: vendors and bill pay, reserve, recall, price hash chain, proof-gated execute
contracts/hold-adapter  Placeholder allocation target
prover/core             Risk engine (VaR, hash chain, journal), shared by guest and host
prover/methods/guest    RISC Zero guest
prover/guest-elf        The exact guest binary the vault's image ID refers to
prover/engine           keel-engine: the risk checks alone, without RISC Zero (used in the container)
prover/host             keel-prove CLI: check, risk, prove, image-id, selector, verifier-params
verifier/               RISC Zero 3.2 parameters for the Groth16 verifier, build script output
agent/                  Chain reader, invoice reader, forecast, treasurer, prover client, API server (TypeScript)
web/                    Web app (React, Vite, Tailwind); brand in brand.md
.github/workflows       prove.yml: Groth16 proving on an x86 runner
scripts/                build-verifier.sh, deploy-testnet.sh
docs/                   Proofs of executed moves, agent transcripts, demo script
```

## Not audited

Testnet only. Neither this code nor the RISC Zero verifier on Stellar has been
audited.
