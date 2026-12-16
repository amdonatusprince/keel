# Keel: architecture

Keel is a Stellar treasury vault that an AI agent can manage but cannot misuse.
The agent proposes a move; a RISC Zero program checks that the move keeps the
portfolio inside the risk policy a human set; the vault contract only moves
funds when that proof verifies on-chain.

## Why ZK, and not just an on-chain check?

Simple rules (allowlisted destinations, max size per move, cooldown) are checked
directly in the contract. ZK is used only for the part that is too heavy to run
on-chain: a **historical-simulation Value-at-Risk** over the full oracle price
history for every asset the treasury is exposed to. That is thousands of price
points and a sort, which no Soroban transaction could afford.

## The trust problem with off-chain data, and how Keel removes it

A proof is only as good as its inputs. If the agent could feed the zkVM made-up
prices, it could "prove" anything. Keel closes this gap with an on-chain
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
| Vault contract | `contracts/treasury` | Written, unit-tested with a mock verifier |
| Risk engine (pure Rust) | `prover/core` | Written, unit-tested natively |
| zkVM guest | `prover/guest` | Written, not yet built (needs RISC Zero toolchain) |
| Prover host | `prover/host` | TODO |
| Agent | `agent/` | TODO |
| Target adapters | `contracts/adapters` | TODO (Blend first, then CCTP) |
| Dashboard | `web/` | TODO |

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

1. Human creates the vault and sets a policy: three targets, max 25% per move,
   max 1-period VaR of 2%.
2. Keeper calls `snapshot()` repeatedly to build price history.
3. **Good move.** Agent proposes moving 20% into a USDC lending pool. The proof
   verifies and the funds move.
4. **Reckless move.** A prompt-injected agent proposes going heavy on a volatile
   asset. The guest computes a VaR above 2% and panics, so no proof can exist.
5. **Lying agent.** The agent submits the reckless move with a faked
   `var_bps = 100`. The contract's journal digest does not match any real
   proof, so the verifier rejects it.

## Known limits (say these in the README)

- VaR is one-period historical simulation. It is a real risk measure but not a
  full risk model.
- Only allocations out of the idle balance are implemented. Recalling funds
  from a target needs the adapters.
- Smart-account and verifier libraries on Stellar are unaudited. Testnet only.
