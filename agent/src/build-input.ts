// Write the prover input for a proposed move, from live testnet state.
//
//   node src/build-input.ts --target 1 --amount 1000000000000 --out ../prover/input.json
//
// Refuses to write anything if the price history rebuilt from events does not
// hash to the vault's on-chain head: then a proof would be rejected anyway.
import { writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { chainHead, fetchSnapshots, readVault, toJson } from "./chain.ts";

export async function buildInput(target: number, amount: bigint) {
  const [vault, snapshots] = await Promise.all([readVault(), fetchSnapshots()]);
  if (snapshots.length !== vault.seq) {
    throw new Error(`found ${snapshots.length} snapshot events, vault has ${vault.seq}`);
  }
  const replayed = chainHead(snapshots);
  if (replayed !== vault.head) {
    throw new Error(`replayed head ${replayed} != on-chain head ${vault.head}`);
  }
  return {
    vault,
    input: {
      initial_head: Array(32).fill(0),
      snapshots,
      target_assets: vault.targetAssets,
      positions: vault.positions,
      idle: vault.idle,
      nonce: vault.nonce,
      target,
      amount,
      max_var_bps: vault.maxVarBps,
    },
  };
}

if (import.meta.main) {
  const { values } = parseArgs({
    options: {
      target: { type: "string" },
      amount: { type: "string" },
      out: { type: "string", default: "../prover/input.json" },
    },
  });
  if (!values.target || !values.amount) throw new Error("need --target and --amount");
  const { vault, input } = await buildInput(Number(values.target), BigInt(values.amount));
  writeFileSync(values.out!, toJson(input));
  console.log(
    `head ok (${vault.seq} snapshots, ${vault.head.slice(0, 12)}…), nonce ${vault.nonce}, ` +
      `idle ${vault.idle}; wrote ${values.out}`,
  );
}
