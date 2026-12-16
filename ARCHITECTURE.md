# Melo: architecture

Melo is a Stellar treasury vault that an AI agent runs but cannot misuse. The
agent pays bills, forecasts cash and invests what's spare. Each way money
leaves the vault has its own gate:

- **Bills** (`pay`): only the agent key may call; the vault checks the payee
  is an approved vendor, the amount fits the vendor's budget for the current
  30-day period, and the invoice id was never paid.
- **Investments** (`execute`): anyone may submit, with a RISC Zero proof that
  the move keeps the portfolio inside the risk policy; the vault also refuses
  a move that would leave idle cash below the bill reserve.
- **Recall** (`recall`): only the agent key; funds only go back to the vault.
- **Rules** (`set_vendor`, `set_policy`, `set_paused`, `set_agent`): admin only.

## Bills and the reserve

State: `Vendors: Map<Address, {name, monthly_cap, spent, period}>` in instance
storage, and `Paid(invoice_id) -> amount` in persistent storage (about a year
of TTL). `period = ledger_time / 2_592_000`; a vendor's `spent` resets when
its stored period is older than the current one.

`reserve() = sum over vendors of max(monthly_cap - spent, 0)`: what the
company may still owe approved vendors this period. `execute` refuses with
`BelowReserve` (#13) when `idle - amount < reserve`. Paying a bill lowers
`idle` and the reserve by the same amount, so the spare cash stays the same.

The invoice id is `sha256("<pay_to>:<invoice_number>")`, computed by the agent
from what it read. A changed number creates a new id, so the duplicate check
stops honest re-sends and replays, not a vendor who re-numbers; the budget
still caps what any vendor can be paid per period.

These are plain contract rules: cheap to check on-chain, so they need no
proof. The guest program and its image ID are unchanged from v1, and the
journal layout below is the same.

The cash forecast (`agent/src/bills.ts`) is computed off-chain from on-chain
state: idle cash, each vendor's budget and spending, and open invoices. It
assumes every vendor is paid its full budget each period and no income, so
it is a worst case.

## Why ZK, and not just an on-chain check?

Simple rules (allowlisted destinations, max size per move, cooldown) are checked
directly in the contract. ZK is used only for the part that is too heavy to run
on-chain: a **historical-simulation Value-at-Risk** over the full oracle price
history for every asset the treasury is exposed to. That is thousands of price
points and a sort, which no Soroban transaction could afford.

## The trust problem with off-chain data, and how Melo removes it

A proof is only as good as its inputs. If the agent could feed the zkVM made-up
prices, it could "prove" anything. Melo closes this gap with an on-chain
**price hash chain**:

1. Anyone can call `snapshot()` on the vault (once per interval). It reads the
   current price of each tracked asset from the oracle (Reflector), rejects
   stale prices, and folds them into a running hash:
   `head = sha256(head || price_1 || ts_1 || ... || price_k || ts_k)`.
   The prices are also emitted as an event so anyone can rebuild the history.
2. The prover rebuilds the history from those events and replays the hash chain
   inside the zkVM. The resulting head goes into the proof's journal.
3. The contract rebuilds the expected journal from **its own stored head**.
   If the agent changed a single price, the head would not match and the proof
   would fail.

So the contract trusts the oracle (as any DeFi app does) and the math, but not
the agent and not the prover.

## Components

```
           human (passkey smart account)
                    │ sets policy, can pause
                    ▼
┌──────────────────────────────────────────────┐
│ Treasury vault (Soroban)                     │
│  - policy: targets, max move, max VaR, ...   │
│  - price hash chain  ◄── snapshot() ── Reflector oracle
│  - positions per target                      │
│  - execute(action, var_bps, seal)            │
│  - pay / recall (agent key), vendors, reserve│
│        │ rebuilds journal, sha256            │
│        ▼                                     │
│   RISC Zero verifier (Nethermind, Groth16)   │
└──────────────────────────────────────────────┘
        ▲ action + seal                 │ funds
        │                               ▼
┌───────────────┐   proposal   ┌─────────────────┐   target adapters:
│ AI agent      │ ───────────► │ Prover host     │   Blend pool, DeFindex
│ (LLM planner) │              │ + zkVM guest    │   vault, CCTP bridge
└───────────────┘              │ (risk engine)   │
                               └─────────────────┘
```

| Part | Path | Status |
|---|---|---|
| Vault contract | `contracts/treasury` | Done, tested, on testnet |
| Hold adapter (placeholder target) | `contracts/hold-adapter` | Done, tested, on testnet |
| Risk engine (pure Rust) | `prover/core` | Done, tested |
| zkVM guest | `prover/methods/guest` | Done, real STARK proofs |
| Prover CLI | `prover/host` (`keel-prove`) | Done |
| Groth16 verifier for RISC Zero 3.2 | `verifier/` + `scripts/build-verifier.sh` | Built and deployed, selector matches |
| Vendors, bill pay, reserve, recall | `contracts/treasury` | Done, tested, on testnet (v2) |
| Chain reader, invoice reader, forecast, treasurer, API server | `agent/` | Done; run live with Gemini |
| Web app | `web/` | Done |
| Real Blend / DeFindex / CCTP adapters | | TODO |

## Seeding history: `backfill`

A new vault has no history, and the engine needs at least 20 returns. Waiting
for 21 snapshots at Reflector's 5-minute resolution takes almost two hours.
`backfill(records)` instead reads the oracle's own on-chain history (SEP-40
`prices`), checks that rounds line up across assets, and folds them into the
chain oldest-first, exactly as repeated `snapshot()` calls would. It works only
once, before the first snapshot, and is permissionless: the data comes from the
oracle, not the caller. Reflector on testnet serves at most 20 records per call
and returns one extra, so `backfill(20)` yields 21 rounds.

## Units

VaR is per snapshot period (5 minutes on the testnet feed), in bps of total
nominal value. On real USDC/XLM data, 10% of the book in XLM gives about 2 bps
and 25% about 5 bps, so the testnet policy limit is 3 bps per period.

## The journal

Both sides build the same 100 bytes, big-endian:

| Bytes | Field |
|---|---|
| 0..32 | price hash chain head |
| 32..64 | positions hash (`sha256` over each target's `asset u32 ‖ allocated i128`) |
| 64..72 | vault nonce (`u64`) |
| 72..76 | target index (`u32`) |
| 76..92 | amount (`i128`) |
| 92..96 | max VaR the policy allows, in bps (`u32`) |
| 96..100 | VaR the guest computed, in bps (`u32`) |

The guest commits these bytes. The contract never parses them: it rebuilds
them from its own state plus the submitted action, hashes them, and asks the
verifier whether the seal proves the guest image produced exactly that digest.

## Demo script (what judges see)

1. Human creates the vault and sets a policy: two targets, max 25% per move,
   max VaR of 3 bps per 5-minute period.
2. `backfill()` seeds 21 rounds of real Reflector history.
3. **Good move.** Agent proposes moving 10% into the XLM strategy (VaR 2 bps). The proof
   verifies and the funds move.
4. **Reckless move.** A prompt-injected agent proposes 25% in XLM. The engine
   computes 5 bps, above the 3 bps limit, so no proof can exist.
5. **Lying agent.** The agent submits the reckless move with a faked
   `var_bps = 100`. The contract's journal digest does not match any real
   proof, so the verifier rejects it.

6. **Invoice fraud.** An invoice in the payroll vendor's name asks for payment
   to a "new address". The guarded agent holds it. A compromised agent pays
   it; the vault refuses (`#14`, not an approved vendor).
7. **Over budget, paid twice.** A lease invoice over its vendor's budget is
   refused (`#15`); paying the same invoice again is refused (`#16`).
8. **Bill money is safe.** An investment that would dip into the reserve is
   refused (`#13`), even with a valid proof.

## Known limits (say these in the README)

- VaR is one-period historical simulation. It is a real risk measure but not a
  full risk model.
- Adapters are hold adapters: they hold and release funds but earn nothing.
- The forecast models no income, and budgets reset on fixed 30-day windows,
  not calendar months.
- RPC keeps events for a limited window; a long-lived vault needs an indexer
  (or periodic checkpoints) to rebuild its full history.
- Smart-account and verifier libraries on Stellar are unaudited. Testnet only.
