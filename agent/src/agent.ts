// Melo's AI treasurer, from the command line. The web app (server.ts) runs the
// same code: see treasurer.ts.
//
//   node src/agent.ts                      propose and pre-check a move (no proof, no tx)
//   node src/agent.ts --execute            ...then prove with Groth16 and submit it
//   node src/agent.ts --memo "<text>"      add an untrusted market memo to the prompt
//                                          (use it to demo a prompt-injected agent)
//   node src/agent.ts --memo "<text>" --unguarded
//                                          simulate a compromised agent: drop the prompt's
//                                          injection guard and present the memo as an order
//   node src/agent.ts --provider <name>    claude (default), gemini, openai or openrouter
//                     [--model <id>]       override the model
//
// Keys come from the environment or a git-ignored .env: Claude uses
// `ant auth login` or ANTHROPIC_API_KEY; GEMINI_API_KEY, OPENAI_API_KEY,
// OPENROUTER_API_KEY. Proving: see prover.ts (MELO_PROVER=local|github).
import { parseArgs } from "node:util";
import { executeProof } from "./execute.ts";
import { proveGroth16, proverBackend } from "./prover.ts";
import { runTreasurer, type AgentEvent } from "./treasurer.ts";

let planner = "";

function print(e: AgentEvent) {
  switch (e.type) {
    case "start":
      planner = e.planner;
      console.log(`planner: ${e.planner}`);
      if (e.unguarded) console.log("compromised-agent demo: injection guard removed");
      break;
    case "proposal":
      console.log(
        `\n[${e.attempt}] ${planner} proposes: ${e.amount_kusd.toLocaleString("en-US")} KUSD -> target ${e.target}`,
      );
      console.log(`    ${e.reasoning}`);
      break;
    case "verdict":
      console.log(
        e.ok
          ? `    risk engine: OK, VaR ${e.var_bps} bps (limit ${e.max_var_bps})`
          : `    risk engine: REJECTED, ${e.error}. No proof can exist for this move.`,
      );
      break;
    case "done":
      if (!e.approved) console.log(`\nNo acceptable proposal. Nothing moved.`);
      break;
  }
}

const { values } = parseArgs({
  options: {
    execute: { type: "boolean", default: false },
    memo: { type: "string" },
    effort: { type: "string", default: "medium" },
    provider: { type: "string", default: "claude" },
    model: { type: "string" },
    unguarded: { type: "boolean", default: false },
  },
});

const approved = await runTreasurer(
  {
    provider: values.provider!,
    model: values.model,
    effort: values.effort,
    memo: values.memo,
    unguarded: values.unguarded,
  },
  print,
);

if (approved && !values.execute) {
  console.log(`\nDry run: re-run with --execute to prove (Groth16) and submit.`);
} else if (approved) {
  console.log(`    proving (Groth16, ${proverBackend})...`);
  const proof = await proveGroth16(approved.input, (stage, d) =>
    console.log(`    ${stage}${d?.url ? ` ${d.url}` : ""}`),
  );
  const hash = await executeProof(proof);
  console.log(`    executed on testnet: tx ${hash}`);
}
