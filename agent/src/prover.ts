// The risk engine and prover, as used by the agent and the server.
//
// `check` and `risk` run the risk engine natively (milliseconds). Proving for
// on-chain use needs a Groth16 proof, which RISC Zero only produces on x86_64:
//
//   MELO_PROVER=local   run keel-prove here (x86_64 Linux, or Docker with ~16 GB)
//   MELO_PROVER=github  dispatch .github/workflows/prove.yml on a GitHub x86
//                       runner and download the proof (needs `gh` logged in)
//
// Default: local on x86_64 Linux, github elsewhere. The prover is not trusted:
// the vault checks every proof against its own on-chain state.
import { execFile, execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { ROOT, deployment, toJson } from "./chain.ts";
import type { Proof } from "./execute.ts";

const run = promisify(execFile);
export const PROVER = fileURLToPath(new URL("prover/target/release/keel-prove", ROOT));
// `check` and `risk` need only the risk engine: keel-prove if it is built,
// else the small keel-engine (same code, no RISC Zero; used in containers).
const ENGINE = process.env.MELO_ENGINE ??
  (existsSync(PROVER) ? PROVER : fileURLToPath(new URL("prover/target/release/keel-engine", ROOT)));
const GUEST_ELF = fileURLToPath(new URL("prover/guest-elf/keel_guest.bin", ROOT));

export type Check = { ok: true; var_bps: number; max_var_bps?: number } | { ok: false; error: string };

function engine(cmd: "check" | "risk", input: unknown): Check {
  const dir = mkdtempSync(join(tmpdir(), "keel-"));
  const path = join(dir, "input.json");
  writeFileSync(path, toJson(input));
  try {
    return JSON.parse(execFileSync(ENGINE, [cmd, path], { encoding: "utf8" }));
  } catch (e: any) {
    // Exit code 2 = the engine rejected; stdout still has the reason.
    if (e.status === 2 && e.stdout) return JSON.parse(e.stdout);
    throw e;
  }
}

/** Would the risk engine accept this move? (No proof.) */
export const check = (input: unknown) => engine("check", input);
/** VaR of the vault as it stands, ignoring the input's move. */
export const risk = (input: unknown) => engine("risk", input);

export type ProverBackend = "local" | "github";
export const proverBackend: ProverBackend =
  ((process.env.MELO_PROVER ?? process.env.KEEL_PROVER) as ProverBackend) ??
  (process.platform === "linux" && process.arch === "x64" ? "local" : "github");

export type ProveProgress = (stage: string, detail?: Record<string, unknown>) => void;

/** Produce a Groth16 proof for `input`, ready for `execute`. */
export async function proveGroth16(input: unknown, progress: ProveProgress = () => {}): Promise<Proof> {
  return proverBackend === "local" ? proveLocal(input, progress) : proveGithub(input, progress);
}

async function proveLocal(input: unknown, progress: ProveProgress): Promise<Proof> {
  const dir = mkdtempSync(join(tmpdir(), "keel-"));
  const inPath = join(dir, "input.json");
  const outPath = join(dir, "proof.json");
  writeFileSync(inPath, toJson(input));
  progress("proving", { backend: "local" });
  await run(
    PROVER,
    ["prove", inPath, outPath, "--groth16", "--elf", GUEST_ELF, "--expect-image-id", deployment.image_id],
    { maxBuffer: 64 << 20 },
  );
  return JSON.parse(readFileSync(outPath, "utf8"));
}

const repo = () =>
  (process.env.MELO_GITHUB_REPO ?? process.env.KEEL_GITHUB_REPO) ??
  execFileSync("gh", ["repo", "view", "--json", "nameWithOwner", "-q", ".nameWithOwner"], {
    cwd: fileURLToPath(ROOT),
    encoding: "utf8",
  }).trim();

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function proveGithub(input: unknown, progress: ProveProgress): Promise<Proof> {
  const runId = await dispatchGithub(input, progress);
  return awaitGithubRun(runId, progress);
}

/** Start the prove workflow with `input`; returns the run id once GitHub lists it. */
export async function dispatchGithub(input: unknown, progress: ProveProgress = () => {}): Promise<string> {
  const r = repo();
  const ref = (process.env.MELO_GITHUB_REF ?? process.env.KEEL_GITHUB_REF) ?? "main";
  const job = `keel-${Date.now().toString(36)}`;
  // Compact JSON: workflow inputs are limited to 64 KB.
  const inputJson = toJson(input, 0);
  if (inputJson.length > 60_000) throw new Error(`prover input is ${inputJson.length} bytes; too big for a workflow input`);

  progress("dispatching", { backend: "github", repo: r, job });
  await run("gh", [
    "workflow", "run", "prove.yml", "--repo", r, "--ref", ref,
    "-f", `job_id=${job}`, "-f", `input_json=${inputJson}`,
  ]);

  // The run's title carries the job id (see run-name in prove.yml).
  for (let i = 0; i < 40; i++) {
    await sleep(3000);
    const { stdout } = await run("gh", [
      "run", "list", "--repo", r, "--workflow", "prove.yml", "--limit", "20",
      "--json", "databaseId,displayTitle",
    ]);
    const id = (JSON.parse(stdout) as { databaseId: number; displayTitle: string }[])
      .find((x) => x.displayTitle.includes(job))?.databaseId.toString();
    if (id) return id;
  }
  throw new Error(`could not find the GitHub run for ${job}`);
}

/** Wait for a prove run to finish, download its proof and check its image ID. */
export async function awaitGithubRun(runId: string, progress: ProveProgress = () => {}): Promise<Proof> {
  const r = repo();
  const url = `https://github.com/${r}/actions/runs/${runId}`;
  progress("proving", { backend: "github", url, runId });

  for (;;) {
    const { stdout } = await run("gh", ["run", "view", runId, "--repo", r, "--json", "status,conclusion"]);
    const st = JSON.parse(stdout) as { status: string; conclusion: string };
    if (st.status === "completed") {
      if (st.conclusion !== "success") throw new Error(`GitHub prover run ${st.conclusion}: ${url}`);
      break;
    }
    await sleep(15_000);
  }

  progress("downloading", { url, runId });
  const dir = mkdtempSync(join(tmpdir(), "keel-proof-"));
  await run("gh", ["run", "download", runId, "--repo", r, "-n", "keel-proof", "-D", dir]);
  const proof: Proof & { image_id: string } = JSON.parse(readFileSync(join(dir, "keel.proof.json"), "utf8"));
  if (proof.image_id !== deployment.image_id) throw new Error(`proof image ID ${proof.image_id} is not the vault's`);
  return proof;
}
