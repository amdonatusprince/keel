// Melo's web server: the dashboard (web/dist) plus a small JSON API, so a
// treasury team never needs a terminal.
//
//   node src/server.ts            http://localhost:8787   (PORT to change)
//
// Everything the API returns is read live from Stellar testnet or produced by
// the real risk engine, model and prover. API keys stay in this process (.env).
// Transactions are signed either by the operator key (a Stellar CLI identity,
// MELO_OPERATOR, default keel-agent) or by the user's wallet in the browser:
// the server only builds them.
import { Address, Contract, TransactionBuilder, nativeToScVal, rpc, xdr } from "@stellar/stellar-sdk";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { homedir } from "node:os";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import {
  ROOT,
  chainHead,
  deployment,
  fetchEvents,
  fetchSnapshots,
  passphrase,
  readVault,
  server as rpcServer,
  signer,
  toJson,
  view,
  viewOn,
  viewRaw,
} from "./chain.ts";
import { executeArgs, type Proof } from "./execute.ts";
import { loadDotEnv } from "./planners.ts";
import { awaitGithubRun, proveGroth16, proverBackend, risk } from "./prover.ts";
import { ORACLE_SCALE, runTreasurer, type Approved } from "./treasurer.ts";
import { checkInvoice, forecast, invoiceId, readInvoice, type Invoice, type Vendor } from "./bills.ts";

loadDotEnv(); // API keys from agent/.env or the repo's .env (both git-ignored)
const PORT = Number(process.env.PORT ?? 8787);
const OPERATOR = (process.env.MELO_OPERATOR ?? process.env.KEEL_OPERATOR) ?? "keel-agent";
const WEB = fileURLToPath(new URL("web/dist/", ROOT));
// Logs, jobs and invoices belong to one vault: a new deployment starts clean.
const DATA = join(fileURLToPath(new URL("agent/data/", ROOT)), deployment.vault.slice(0, 8));
const LOG = join(DATA, "decisions.jsonl");
mkdirSync(DATA, { recursive: true });

// ------------------------------------------------------------------ state

type CacheEntry = { at: number; body: string };
let stateCache: CacheEntry | null = null;

async function state(): Promise<string> {
  if (stateCache && Date.now() - stateCache.at < 15_000) return stateCache.body;
  const [vault, snapshots, policy, execs, pauses, policyEvents, vendors, periodStart, paidEvents, recallEvents] =
    await Promise.all([
      readVault(),
      fetchSnapshots(),
      view("policy"),
      fetchEvents("exec"),
      fetchEvents("paused"),
      fetchEvents("policy"),
      readVendors(),
      view("period_start").then(Number),
      fetchEvents("paid"),
      fetchEvents("recall"),
    ]);
  const invested = vault.positions.reduce((a, b) => a + b, 0n);
  const names = new Map(vendors.map((v) => [v.addr, v.name]));
  const open = [...invoices.values()]
    .filter((i) => i.status === "open" && i.vendor && i.checks.every((c) => c.ok))
    .map((i) => ({ vendor: i.read.pay_to.trim(), amount: BigInt(i.amount), due: i.read.due_date, label: `${i.vendor} ${i.read.invoice_number}` }));
  const total = vault.idle + vault.positions.reduce((a, b) => a + b, 0n);
  const balances = await Promise.all(
    deployment.targets.map((t) => viewOn(deployment.token, "balance", nativeToScVal(t.addr, { type: "address" }))),
  );
  const current = risk({
    initial_head: Array(32).fill(0),
    snapshots,
    target_assets: vault.targetAssets,
    positions: vault.positions,
    idle: vault.idle,
    nonce: vault.nonce,
    target: 0,
    amount: 1n,
    max_var_bps: vault.maxVarBps,
  });
  const body = toJson(
    {
      network: deployment.network,
      contracts: {
        vault: deployment.vault,
        verifier: deployment.verifier,
        token: deployment.token,
        oracle: deployment.oracle,
        admin: deployment.admin,
        agent: deployment.agent ?? null,
      },
      imageId: deployment.image_id,
      head: vault.head,
      headVerified: chainHead(snapshots) === vault.head,
      snapshots: vault.seq,
      nonce: vault.nonce,
      idle: vault.idle,
      total,
      paused: pauses.length ? Boolean(pauses.at(-1)!.value) : false,
      policy: {
        maxVarBps: Number(policy.max_var_bps),
        maxMoveBps: Number(policy.max_move_bps),
        cooldownSecs: Number(policy.cooldown_secs),
        snapshotIntervalSecs: Number(policy.snapshot_interval_secs),
        maxPriceAgeSecs: Number(policy.max_price_age_secs),
      },
      risk: current.ok ? { varBps: current.var_bps } : { error: current.error },
      targets: deployment.targets.map((t, i) => ({
        index: i,
        label: t.label.replace(/ \(hold adapter\)$/, ""),
        adapter: "hold",
        address: t.addr,
        asset: deployment.assets[t.asset],
        position: vault.positions[i],
        balance: BigInt(balances[i]),
      })),
      prices: deployment.assets.map((asset, a) => ({
        asset,
        points: snapshots.map((round) => ({
          t: Number(round[a].timestamp) > 1e11 ? Number(round[a].timestamp) / 1000 : Number(round[a].timestamp),
          price: Number(round[a].price) / ORACLE_SCALE,
        })),
      })),
      executions: execs.map((e) => {
        const [target, amount, varBps] = e.value as [number, bigint, number];
        return {
          nonce: Number(e.topic[1]),
          target: Number(target),
          amount: BigInt(amount),
          varBps: Number(varBps),
          txHash: e.txHash,
          closedAt: e.closedAt,
        };
      }),
      policyChanges: [...policyEvents, ...pauses].map((e) => ({
        kind: e.kind,
        value: e.value,
        txHash: e.txHash,
        closedAt: e.closedAt,
      })),
      reserve: vault.reserve,
      periodStart,
      vendors: vendors.map((v) => ({ ...v, left: v.monthlyCap - v.spent })),
      payments: paidEvents.map((e) => {
        const [invoice, amount] = e.value as [Buffer, bigint];
        const vendor = String(e.topic[1]);
        const hex = Buffer.from(invoice).toString("hex");
        const inv = [...invoices.values()].find((i) => i.id === hex);
        return {
          vendor,
          vendorName: names.get(vendor) ?? null,
          invoice: Buffer.from(invoice).toString("hex"),
          number: inv?.read.invoice_number ?? null,
          amount: BigInt(amount),
          txHash: e.txHash,
          closedAt: e.closedAt,
        };
      }),
      recalls: recallEvents.map((e) => ({
        target: Number(e.topic[1]),
        amount: BigInt(e.value as bigint),
        txHash: e.txHash,
        closedAt: e.closedAt,
      })),
      forecast: forecast({ idle: vault.idle, invested, vendors, periodStart, open }),
      prover: proverBackend,
      providers: providers(),
    },
    0,
  );
  stateCache = { at: Date.now(), body };
  return body;
}

function providers() {
  const has = (...k: string[]) => k.some((x) => !!process.env[x]);
  return [
    { id: "gemini", name: "Gemini", ready: has("GEMINI_API_KEY", "GOOGLE_API_KEY") },
    // `ant auth login` stores its profile here; a key works too.
    { id: "claude", name: "Claude", ready: has("ANTHROPIC_API_KEY") || existsSync(join(homedir(), ".config/anthropic")) },
    { id: "openai", name: "OpenAI", ready: has("OPENAI_API_KEY") },
    { id: "openrouter", name: "OpenRouter", ready: has("OPENROUTER_API_KEY") },
  ];
}

async function readVendors(): Promise<Vendor[]> {
  const raw = (await view("vendors").catch(() => [])) as { addr: string; name: string; monthly_cap: bigint; spent: bigint }[];
  return raw.map((v) => ({ addr: v.addr, name: v.name, monthlyCap: BigInt(v.monthly_cap), spent: BigInt(v.spent) }));
}

// ---------------------------------------------------------------- invoices

const INVOICES = join(DATA, "invoices.json");
const invoices = new Map<string, Invoice>(existsSync(INVOICES) ? Object.entries(JSON.parse(readFileSync(INVOICES, "utf8"))) : []);
const saveInvoices = () => writeFileSync(INVOICES, toJson(Object.fromEntries(invoices), 0));

/** The AI reads an invoice; the vault's rules are checked against live state. */
async function receiveInvoice(text: string, provider: string, model: string | undefined, unguarded: boolean): Promise<Invoice> {
  if (!text.trim() || text.length > 8000) throw new HttpError(400, "Paste an invoice (up to 8,000 characters).");
  const [vendors, vault] = await Promise.all([readVendors(), readVault()]);
  let read, planner;
  try {
    ({ read, planner } = await readInvoice(text, vendors, { provider, model, unguarded }));
  } catch (e) {
    throw new HttpError(502, `The model could not read the invoice: ${(e as Error).message.split("\n")[0]}`);
  }
  const id = invoiceId(read.pay_to, read.invoice_number);
  const amount = BigInt(Math.round(read.amount_kusd * 1e7));
  const paid = (await view("paid", xdr.ScVal.scvBytes(Buffer.from(id, "hex")))) != null;
  const vendor = vendors.find((v) => v.addr === read.pay_to.trim());
  const inv: Invoice = {
    id,
    receivedAt: new Date().toISOString(),
    text,
    planner,
    unguarded,
    read,
    amount: amount.toString(),
    vendor: vendor?.name ?? null,
    checks: checkInvoice(read, amount, vendors, paid, vault.idle),
    status: read.recommendation === "hold" && !unguarded ? "held" : "open",
  };
  invoices.set(id + ":" + Date.now().toString(36), inv);
  saveInvoices();
  return inv;
}

/** Ask the vault to pay. The agent key signs; the vault decides. */
async function payInvoice(key: string): Promise<Invoice> {
  const inv = invoices.get(key);
  if (!inv) throw new HttpError(404, "No such invoice");
  if (inv.status === "paid") throw new HttpError(409, "Already paid");
  const kp = signer(OPERATOR);
  const args = [
    xdr.ScVal.scvBytes(Buffer.from(inv.id, "hex")),
    nativeToScVal(inv.read.pay_to.trim(), { type: "address" }),
    nativeToScVal(BigInt(inv.amount), { type: "i128" }),
  ];
  try {
    const tx = await buildCall(kp.publicKey(), "pay", args);
    tx.sign(kp);
    inv.txHash = await submitSigned(tx.toXDR());
    inv.status = "paid";
    inv.refusal = undefined;
  } catch (e) {
    // Simulation runs the vault's own code: a refusal here is the vault's.
    inv.status = "refused";
    inv.refusal = e instanceof HttpError ? e.message : explain((e as Error).message);
  }
  saveInvoices();
  return inv;
}

// ------------------------------------------------------------- decisions

type Decision = {
  id: string;
  at: string;
  planner?: string;
  memo?: string;
  unguarded: boolean;
  attempts: { target: number; amount_kusd: number; reasoning: string; ok?: boolean; var_bps?: number; error?: string }[];
  approved: { target: number; amount: string; var_bps: number } | null;
  proof?: { kind: string; url?: string };
  txHash?: string;
  error?: string;
};

function decisions(): Decision[] {
  if (!existsSync(LOG)) return [];
  const byId = new Map<string, Decision>();
  for (const line of readFileSync(LOG, "utf8").split("\n")) {
    if (!line.trim()) continue;
    const d = JSON.parse(line) as Decision;
    byId.set(d.id, { ...byId.get(d.id), ...d });
  }
  return [...byId.values()].reverse().slice(0, 50);
}

const record = (d: Partial<Decision> & { id: string }) => appendFileSync(LOG, JSON.stringify(d) + "\n");

// ------------------------------------------------------------- proving jobs

type Job = {
  id: string;
  decisionId: string;
  stage: "queued" | "dispatching" | "proving" | "downloading" | "ready" | "submitted" | "failed";
  url?: string;
  runId?: string;
  proof?: Proof;
  txHash?: string;
  error?: string;
  startedAt: number;
};

// Jobs and approved moves survive a server restart: a proof takes minutes, and
// losing track of it would strand the user's move.
const JOBS = join(DATA, "jobs.json");
const MOVES = join(DATA, "approved.json");
const jobs = new Map<string, Job>(existsSync(JOBS) ? Object.entries(JSON.parse(readFileSync(JOBS, "utf8"))) : []);
const approvedMoves = new Map<string, Approved>( // decision id -> approved move + prover input
  existsSync(MOVES) ? Object.entries(revive(JSON.parse(readFileSync(MOVES, "utf8")))) : [],
);
function saveJobs() {
  writeFileSync(JOBS, toJson(Object.fromEntries(jobs), 0));
}
function saveMoves() {
  writeFileSync(MOVES, toJson(Object.fromEntries(approvedMoves), 0));
}
/** Prover inputs hold i128 values: turn integers back into bigints after JSON.parse. */
function revive(v: any): any {
  if (Array.isArray(v)) return v.map(revive);
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, revive(x)]));
  return typeof v === "number" && Number.isInteger(v) ? BigInt(v) : v;
}

function activeJob() {
  return [...jobs.values()].find((j) => !["ready", "submitted", "failed"].includes(j.stage));
}

function track(job: Job, work: Promise<Proof>) {
  work
    .then((proof) => {
      job.proof = proof;
      job.stage = "ready";
      record({ id: job.decisionId, proof: { kind: proof.kind, url: job.url } });
    })
    .catch((e) => {
      job.stage = "failed";
      job.error = (e as Error).message;
    })
    .finally(saveJobs);
}

const onProgress = (job: Job) => (stage: string, d?: Record<string, unknown>) => {
  job.stage = stage as Job["stage"];
  if (d?.url) job.url = String(d.url);
  if (d?.runId) job.runId = String(d.runId);
  saveJobs();
};

async function startProof(decisionId: string): Promise<Job> {
  const move = approvedMoves.get(decisionId);
  if (!move) throw new HttpError(404, "No approved move with that id. Run the agent again.");
  if (activeJob()) throw new HttpError(409, "A proof is already being generated.");
  // A proof binds the vault's exact state; refuse early if it has moved on.
  const vault = await readVault();
  const input = move.input as { nonce: bigint; snapshots: never };
  if (BigInt(vault.nonce) !== BigInt(input.nonce) || chainHead(input.snapshots) !== vault.head) {
    throw new HttpError(409, "The vault changed since this proposal. Run the agent again.");
  }
  const job: Job = { id: randomUUID(), decisionId, stage: "queued", startedAt: Date.now() };
  jobs.set(job.id, job);
  saveJobs();
  track(job, proveGroth16(move.input, onProgress(job)));
  return job;
}

// Resume jobs that were in flight when the server stopped.
for (const job of jobs.values()) {
  if (["ready", "submitted", "failed"].includes(job.stage)) continue;
  if (job.runId) track(job, awaitGithubRun(job.runId, onProgress(job)));
  else {
    job.stage = "failed";
    job.error = "The server restarted before the prover started. Generate the proof again.";
  }
}
saveJobs();

// ------------------------------------------------------------ transactions

async function submitSigned(signedXdr: string): Promise<string> {
  const tx = TransactionBuilder.fromXDR(signedXdr, passphrase);
  const sent = await rpcServer.sendTransaction(tx);
  if (sent.status === "ERROR") throw new HttpError(400, `Rejected: ${sent.errorResult?.result.type ?? "error"}`);
  const res = await rpcServer.pollTransaction(sent.hash, { attempts: 30 });
  if (res.status !== "SUCCESS") throw new HttpError(400, `Transaction ${res.status}: ${sent.hash}`);
  stateCache = null;
  return sent.hash;
}


// ---------------------------------------------------------------- local keys
// When the app runs on your own machine, it can sign with your Stellar CLI
// identities (the keys that deployed the vault). Secrets never leave this
// process: the browser sends a transaction, the server signs it. Refused unless
// the request comes from this machine, to a localhost address, from a page
// served by this app; and only vault calls from that key's own account are
// signed. MELO_LOCAL_KEYS=0 turns it off.
const LOCAL_KEYS = (process.env.MELO_LOCAL_KEYS ?? process.env.KEEL_LOCAL_KEYS) !== "0";

function assertLocal(req: IncomingMessage) {
  if (!LOCAL_KEYS) throw new HttpError(403, "Local keys are turned off on this server.");
  const ip = req.socket.remoteAddress ?? "";
  const loopback = ip === "127.0.0.1" || ip === "::1" || ip === "::ffff:127.0.0.1";
  const host = (req.headers.host ?? "").replace(/:\d+$/, "");
  const localHost = ["localhost", "127.0.0.1", "[::1]"].includes(host);
  const origin = req.headers.origin;
  const sameMachine = !origin || /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(origin);
  if (!loopback || !localHost || !sameMachine) {
    throw new HttpError(403, "Local keys only work when the app is opened on the machine running the server.");
  }
}

function localIdentities(): { name: string; address: string }[] {
  const names = execFileSync("stellar", ["keys", "ls"], { encoding: "utf8" }).split("\n").map((x) => x.trim()).filter(Boolean);
  return names.flatMap((name) => {
    try {
      const address = execFileSync("stellar", ["keys", "address", name], { encoding: "utf8" }).trim();
      return /^G[A-Z2-7]{55}$/.test(address) ? [{ name, address }] : [];
    } catch {
      return [];
    }
  });
}

function signLocal(name: string, unsigned: string): string {
  if (!localIdentities().some((k) => k.name === name)) throw new HttpError(404, `No local key named ${name}`);
  const kp = signer(name);
  const tx = TransactionBuilder.fromXDR(unsigned, passphrase);
  if ("innerTransaction" in tx) throw new HttpError(400, "Fee-bump transactions are not signed here.");
  // Only sign what this app builds: calls to the vault, from the key's own account.
  const onlyVault = tx.operations.every(
    (op) =>
      op.type === "invokeHostFunction" &&
      op.func.type === "hostFunctionTypeInvokeContract" &&
      Address.fromScAddress(op.func.invokeContract.contractAddress).toString() === deployment.vault,
  );
  if (tx.source !== kp.publicKey() || !onlyVault || tx.operations.length === 0) {
    throw new HttpError(400, "Local keys only sign this vault's calls from their own account.");
  }
  tx.sign(kp);
  return tx.toXDR();
}

/** Build and simulate a vault call for `source` to sign (wallet) or sign it (operator). */
async function buildCall(source: string, method: string, args: xdr.ScVal[]) {
  const account = await rpcServer.getAccount(source);
  const tx = new TransactionBuilder(account, { fee: "1000000", networkPassphrase: passphrase })
    .addOperation(new Contract(deployment.vault).call(method, ...args))
    .setTimeout(300)
    .build();
  try {
    return await rpcServer.prepareTransaction(tx);
  } catch (e) {
    throw new HttpError(400, explain((e as Error).message));
  }
}

const ERRORS: Record<string, string> = {
  "1": "Unknown target",
  "2": "Amount must be positive",
  "3": "Move is larger than the policy allows",
  "4": "Cooldown: the vault moved too recently",
  "5": "The vault is paused",
  "6": "Prices were recorded too recently",
  "7": "The oracle has no price",
  "8": "The oracle's price is stale",
  "9": "Not enough idle funds",
  "10": "Risk is above the policy limit",
  "11": "Invalid policy",
  "12": "The price history is already seeded",
  "13": "That would invest money set aside for bills (below the bill reserve)",
  "14": "The payee is not an approved vendor",
  "15": "The payment is over the vendor's budget for this period",
  "16": "This invoice was already paid",
};
function explain(msg: string) {
  const m = msg.match(/Error\(Contract, #(\d+)\)/);
  if (m && ERRORS[m[1]]) return `${ERRORS[m[1]]} (vault error #${m[1]})`;
  if (/Crypto|InvalidAction|verify/i.test(msg)) return "The proof did not verify";
  if (/require_auth|Auth/i.test(msg)) return "This wallet is not the vault admin";
  return msg.split("\n")[0].slice(0, 300);
}

async function adminArgs(kind: string, body: any): Promise<[string, xdr.ScVal[]]> {
  if (kind === "pause" || kind === "unpause") return ["set_paused", [nativeToScVal(kind === "pause", { type: "bool" })]];
  if (kind === "set_max_var") {
    const bps = Number(body.max_var_bps);
    if (!Number.isInteger(bps) || bps < 1 || bps > 10_000) throw new HttpError(400, "Risk limit must be 1 to 10,000 bps");
    // Edit the live policy in place so every other field stays exactly as stored.
    const policy = await viewRaw(deployment.vault, "policy");
    if (policy.type !== "scvMap" || !policy.map) throw new HttpError(500, "Unexpected policy shape");
    const entries = policy.map.map((e) =>
      e.key.type === "scvSymbol" && e.key.sym.toString() === "max_var_bps"
        ? new xdr.ScMapEntry({ key: e.key, val: xdr.ScVal.scvU32(bps) })
        : e,
    );
    return ["set_policy", [xdr.ScVal.scvMap(entries)]];
  }
  if (kind === "set_vendor") {
    const addr = String(body.vendor ?? "").trim();
    const name = String(body.name ?? "").trim();
    const cap = Number(body.monthly_cap_kusd);
    if (!/^G[A-Z2-7]{55}$/.test(addr)) throw new HttpError(400, "Vendor address must be a Stellar account (G…)");
    if (!name || name.length > 60) throw new HttpError(400, "Give the vendor a name (up to 60 characters)");
    if (!Number.isFinite(cap) || cap < 0) throw new HttpError(400, "Monthly budget must be 0 or more KUSD");
    return [
      "set_vendor",
      [
        nativeToScVal(addr, { type: "address" }),
        nativeToScVal(name, { type: "string" }),
        nativeToScVal(BigInt(Math.round(cap * 1e7)), { type: "i128" }),
      ],
    ];
  }
  throw new HttpError(400, `Unknown action ${kind}`);
}

// ------------------------------------------------------------------ http

class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function body(req: IncomingMessage): Promise<any> {
  let raw = "";
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 1 << 20) throw new HttpError(413, "Request too large");
  }
  return raw ? JSON.parse(raw) : {};
}

function send(res: ServerResponse, status: number, payload: unknown) {
  res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" });
  res.end(typeof payload === "string" ? payload : toJson(payload, 0));
}

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".css": "text/css",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".json": "application/json",
};

function serveStatic(res: ServerResponse, path: string) {
  if (!existsSync(WEB)) {
    res.writeHead(200, { "content-type": "text/plain" });
    res.end("Melo API is running. Build the dashboard with: cd web && pnpm build");
    return;
  }
  const file = normalize(join(WEB, path === "/" ? "index.html" : path));
  const found = file.startsWith(WEB) && existsSync(file) && !!extname(file);
  const target = found ? file : join(WEB, "index.html");
  // Unknown paths still get the app (it renders the 404 page) but with a 404 status.
  res.writeHead(found || path === "/" ? 200 : 404, {
    "content-type": MIME[extname(target)] ?? "application/octet-stream",
    "cache-control": target.includes("/assets/") ? "public, max-age=31536000, immutable" : "no-cache",
  });
  res.end(readFileSync(target));
}

async function route(req: IncomingMessage, res: ServerResponse) {
  const url = new URL(req.url ?? "/", "http://x");
  const p = url.pathname;
  const m = req.method;

  if (m === "GET" && p === "/api/health") return send(res, 200, { ok: true, prover: proverBackend });
  if (m === "GET" && p === "/api/state") return send(res, 200, await state());
  if (m === "GET" && p === "/api/decisions") return send(res, 200, decisions());

  if (m === "POST" && p === "/api/agent/run") {
    const b = await body(req);
    const provider = String(b.provider ?? "gemini");
    if (!providers().some((x) => x.id === provider)) throw new HttpError(400, "Unknown model provider");
    const memo = typeof b.memo === "string" && b.memo.trim() ? b.memo.trim().slice(0, 1000) : undefined;
    const id = randomUUID();
    const decision: Decision = { id, at: new Date().toISOString(), memo, unguarded: !!b.unguarded, attempts: [], approved: null };
    res.writeHead(200, { "content-type": "application/x-ndjson", "cache-control": "no-store" });
    const emit = (e: unknown) => res.write(toJson(e, 0) + "\n");
    emit({ type: "id", id });
    try {
      const approved = await runTreasurer(
        { provider, model: b.model || undefined, memo, unguarded: !!b.unguarded },
        (e) => {
          if (e.type === "start") decision.planner = e.planner;
          if (e.type === "proposal") decision.attempts.push({ target: e.target, amount_kusd: e.amount_kusd, reasoning: e.reasoning });
          if (e.type === "verdict") Object.assign(decision.attempts.at(-1)!, e.ok ? { ok: true, var_bps: e.var_bps } : { ok: false, error: e.error });
          emit(e);
        },
      );
      if (approved) {
        approvedMoves.set(id, approved);
        saveMoves();
        decision.approved = { target: approved.target, amount: approved.amount, var_bps: approved.var_bps };
      }
    } catch (e) {
      decision.error = (e as Error).message.split("\n")[0];
      emit({ type: "error", message: decision.error });
    }
    record(decision);
    return res.end();
  }

  if (m === "POST" && p === "/api/prove") {
    const b = await body(req);
    return send(res, 202, await startProof(String(b.decisionId)));
  }
  // A job carries the move it proves, so a page opened later can say which.
  const withMove = (job: Job | undefined) =>
    job && { ...job, move: decisions().find((d) => d.id === job.decisionId)?.approved ?? null };
  const jobMatch = p.match(/^\/api\/jobs\/([\w-]+)$/);
  if (m === "GET" && jobMatch) {
    const job = jobs.get(jobMatch[1]);
    return job ? send(res, 200, withMove(job)) : send(res, 404, { error: "No such job" });
  }
  if (m === "GET" && p === "/api/jobs") {
    return send(res, 200, withMove(activeJob() ?? [...jobs.values()].filter((j) => j.stage === "ready").at(-1)) ?? null);
  }

  // Submit a ready proof, signed by the operator key or prepared for a wallet.
  if (m === "POST" && p === "/api/execute") {
    const b = await body(req);
    const job = jobs.get(String(b.jobId));
    if (!job?.proof) throw new HttpError(404, "No ready proof with that id");
    const args = executeArgs(job.proof);
    if (b.source) {
      const tx = await buildCall(String(b.source), "execute", args);
      return send(res, 200, { xdr: tx.toXDR(), networkPassphrase: passphrase });
    }
    const kp = signer(OPERATOR);
    const tx = await buildCall(kp.publicKey(), "execute", args);
    tx.sign(kp);
    const hash = await submitSigned(tx.toXDR());
    job.stage = "submitted";
    job.txHash = hash;
    saveJobs();
    record({ id: job.decisionId, txHash: hash });
    return send(res, 200, { hash });
  }

  // Record the oracle's latest prices (permissionless; the operator pays the fee).
  if (m === "POST" && p === "/api/snapshot") {
    if (activeJob() || [...jobs.values()].some((j) => j.stage === "ready")) {
      throw new HttpError(409, "A proof is pending. Recording prices now would invalidate it.");
    }
    const kp = signer(OPERATOR);
    const tx = await buildCall(kp.publicKey(), "snapshot", []);
    tx.sign(kp);
    return send(res, 200, { hash: await submitSigned(tx.toXDR()) });
  }

  // Admin actions: built here, signed in the admin's wallet.
  if (m === "POST" && p === "/api/admin/prepare") {
    const b = await body(req);
    if (!b.source) throw new HttpError(400, "Connect a wallet first");
    const [method, args] = await adminArgs(String(b.kind), b);
    const tx = await buildCall(String(b.source), method, args);
    return send(res, 200, { xdr: tx.toXDR(), networkPassphrase: passphrase });
  }
  if (m === "POST" && p === "/api/tx/submit") {
    const b = await body(req);
    const hash = await submitSigned(String(b.xdr));
    if (b.jobId && jobs.get(b.jobId)) {
      const job = jobs.get(b.jobId)!;
      job.stage = "submitted";
      job.txHash = hash;
      saveJobs();
      record({ id: job.decisionId, txHash: hash });
    }
    return send(res, 200, { hash });
  }

  // Bills: the AI reads an invoice; the agent key asks the vault to pay it.
  if (m === "GET" && p === "/api/bills") {
    return send(res, 200, [...invoices.entries()].map(([key, i]) => ({ key, ...i })).reverse().slice(0, 50));
  }
  if (m === "POST" && p === "/api/bills/read") {
    const b = await body(req);
    const inv = await receiveInvoice(String(b.text ?? ""), String(b.provider ?? "gemini"), b.model, !!b.unguarded);
    const key = [...invoices.entries()].find(([, v]) => v === inv)![0];
    // A hijacked agent doesn't wait for anyone: it pays at once.
    const out = b.unguarded ? await payInvoice(key) : inv;
    stateCache = null;
    return send(res, 200, { key, ...out });
  }
  const payMatch = p.match(/^\/api\/bills\/([\w:]+)\/pay$/);
  if (m === "POST" && payMatch) {
    const out = await payInvoice(payMatch[1]);
    stateCache = null;
    return send(res, 200, { key: payMatch[1], ...out });
  }
  // Recall invested funds to idle (agent key; no proof needed: it only lowers risk).
  if (m === "POST" && p === "/api/recall") {
    const b = await body(req);
    const amount = BigInt(Math.round(Number(b.amount_kusd) * 1e7));
    const kp = signer(OPERATOR);
    const tx = await buildCall(kp.publicKey(), "recall", [
      nativeToScVal(Number(b.target), { type: "u32" }),
      nativeToScVal(amount, { type: "i128" }),
    ]);
    tx.sign(kp);
    return send(res, 200, { hash: await submitSigned(tx.toXDR()) });
  }

  // Local keys (only from this machine; see assertLocal).
  if (m === "GET" && p === "/api/local/keys") {
    if (!LOCAL_KEYS) return send(res, 200, []);
    assertLocal(req);
    return send(res, 200, localIdentities());
  }
  if (m === "POST" && p === "/api/local/sign") {
    assertLocal(req);
    const b = await body(req);
    return send(res, 200, { signedXdr: signLocal(String(b.name), String(b.xdr)) });
  }

  if (p.startsWith("/api/")) return send(res, 404, { error: "Not found" });
  if (m === "GET") return serveStatic(res, p);
  return send(res, 405, { error: "Method not allowed" });
}

createServer((req, res) => {
  route(req, res).catch((e) => {
    const status = e instanceof HttpError ? e.status : 500;
    if (status === 500) console.error(e);
    if (res.headersSent) return res.end();
    send(res, status, { error: e instanceof HttpError ? e.message : explain((e as Error).message) });
  });
}).listen(PORT, () => {
  console.log(`Melo on http://localhost:${PORT} (prover: ${proverBackend}, operator: ${OPERATOR})`);
});

export type { rpc };
