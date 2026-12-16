// Submit a proven move to the vault.
//
//   node src/execute.ts <proof.json> [--as keel-agent]
//
// The submitting key needs no permissions on the vault: the proof is the
// authorisation. Pass a proof JSON written by `keel-prove prove ... --groth16`.
import { nativeToScVal, xdr } from "@stellar/stellar-sdk";
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { invoke, signer } from "./chain.ts";

export type Proof = {
  target: number;
  amount: string;
  var_bps: number;
  seal: string;
  kind: string;
};

export function executeArgs(p: Proof): xdr.ScVal[] {
  const action = nativeToScVal(
    { amount: BigInt(p.amount), target: p.target },
    { type: { amount: ["symbol", "i128"], target: ["symbol", "u32"] } },
  );
  return [
    action,
    nativeToScVal(p.var_bps, { type: "u32" }),
    nativeToScVal(Buffer.from(p.seal, "hex"), { type: "bytes" }),
  ];
}

export async function executeProof(p: Proof, identity = "keel-agent"): Promise<string> {
  if (p.kind !== "groth16" || !p.seal) {
    throw new Error(`need a groth16 proof with a seal, got kind=${p.kind}`);
  }
  return invoke(signer(identity), "execute", ...executeArgs(p));
}

if (import.meta.main) {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      as: { type: "string", default: "keel-agent" },
      "var-bps": { type: "string" }, // override, to demo a lying agent
    },
  });
  const proof: Proof = JSON.parse(readFileSync(positionals[0], "utf8"));
  if (values["var-bps"]) proof.var_bps = Number(values["var-bps"]);
  const hash = await executeProof(proof, values.as);
  console.log(`executed: target ${proof.target}, amount ${proof.amount}, var ${proof.var_bps} bps`);
  console.log(`tx ${hash}`);
}
