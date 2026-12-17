// Stellar RPC access for Melo: read vault state, rebuild the price history
// from `snap` events, and submit transactions.
import {
  BASE_FEE,
  Contract,
  Keypair,
  Networks,
  TransactionBuilder,
  nativeToScVal,
  rpc,
  scValToNative,
  xdr,
} from "@stellar/stellar-sdk";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

export type Deployment = {
  network: string;
  rpc: string;
  start_ledger?: number;
  admin: string;
  agent?: string;
  token: string;
  oracle: string;
  verifier: string;
  selector: string;
  image_id: string;
  vault: string;
  targets: { addr: string; asset: number; label: string }[];
  assets: string[];
  vendors?: { name: string; addr: string }[];
};

export type Price = { price: bigint; timestamp: bigint };

export type VaultState = {
  head: string; // hex
  seq: number;
  nonce: bigint;
  idle: bigint;
  positions: bigint[];
  targetAssets: number[];
  maxVarBps: number;
  maxMoveBps: number;
  /** Idle cash set aside for this period's vendor budgets; never invested. */
  reserve: bigint;
};

export const ROOT = new URL("../../", import.meta.url);
export const deployment: Deployment = JSON.parse(
  readFileSync(new URL("deployments/testnet.json", ROOT), "utf8"),
);
export const server = new rpc.Server(deployment.rpc);
const passphrase = Networks.TESTNET;

/** Read-only contract call via simulation. */
export async function view(method: string, ...args: xdr.ScVal[]): Promise<any> {
  const account = await server.getAccount(deployment.admin);
  const tx = new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase: passphrase })
    .addOperation(new Contract(deployment.vault).call(method, ...args))
    .setTimeout(30)
    .build();
  const sim = await server.simulateTransaction(tx);
  if (rpc.Api.isSimulationError(sim)) throw new Error(`${method}: ${sim.error}`);
  return scValToNative(sim.result!.retval);
}

export async function readVault(): Promise<VaultState> {
  const [head, seq, nonce, idle, positions, policy, reserve] = await Promise.all([
    view("head"),
    view("snapshot_seq"),
    view("nonce"),
    view("idle"),
    view("positions"),
    view("policy"),
    view("reserve").catch(() => 0n), // v1 vaults have no bill reserve
  ]);
  return {
    head: Buffer.from(head).toString("hex"),
    seq: Number(seq),
    nonce: BigInt(nonce),
    idle: BigInt(idle),
    positions: (positions as bigint[]).map(BigInt),
    targetAssets: policy.targets.map((t: { asset: number }) => Number(t.asset)),
    maxVarBps: Number(policy.max_var_bps),
    maxMoveBps: Number(policy.max_move_bps),
    reserve: BigInt(reserve),
  };
}

/** All `snap` events of the vault, ordered by sequence number. */
export async function fetchSnapshots(): Promise<Price[][]> {
  const health = await server.getHealth();
  const start = Math.max(deployment.start_ledger ?? health.oldestLedger, health.oldestLedger);
  const bySeq = new Map<number, Price[]>();
  let cursor: string | undefined;
  for (;;) {
    const filters: rpc.Api.EventFilter[] = [
      {
        type: "contract",
        contractIds: [deployment.vault],
        topics: [[nativeToScVal("snap", { type: "symbol" }).toXDR("base64"), "*"]],
      },
    ];
    const page = cursor
      ? await server.getEvents({ filters, cursor, limit: 200 })
      : await server.getEvents({ filters, startLedger: start, limit: 200 });
    for (const ev of page.events) {
      const seq = Number(scValToNative(ev.topic[1]));
      const round = (scValToNative(ev.value) as { price: bigint; timestamp: bigint }[]).map(
        (p) => ({ price: BigInt(p.price), timestamp: BigInt(p.timestamp) }),
      );
      bySeq.set(seq, round);
    }
    // RPC scans a bounded ledger window per call: keep paging until the
    // cursor reaches the latest ledger, not just until a page comes back short.
    const scannedTo = Number(BigInt(page.cursor.split("-")[0]) >> 32n);
    if (page.events.length < 200 && scannedTo >= page.latestLedger - 1) break;
    if (page.cursor === cursor) break;
    cursor = page.cursor;
  }
  const seqs = [...bySeq.keys()].sort((a, b) => a - b);
  seqs.forEach((s, i) => {
    if (s !== i + 1) throw new Error(`missing snapshot ${i + 1} (RPC retention?)`);
  });
  return seqs.map((s) => bySeq.get(s)!);
}

function be(value: bigint, bytes: number): Buffer {
  const b = Buffer.alloc(bytes);
  let v = BigInt.asUintN(bytes * 8, value);
  for (let i = bytes - 1; i >= 0; i--) {
    b[i] = Number(v & 0xffn);
    v >>= 8n;
  }
  return b;
}

/** Same hash chain as `Treasury::fold` and `keel_core::chain_head`. */
export function chainHead(snapshots: Price[][]): string {
  let head = Buffer.alloc(32);
  for (const round of snapshots) {
    const h = createHash("sha256").update(head);
    for (const p of round) h.update(be(p.price, 16)).update(be(p.timestamp, 8));
    head = h.digest();
  }
  return head.toString("hex");
}

/** JSON with bigints written as plain integers (the prover parses them as i128). */
export function toJson(value: unknown, indent: number = 2): string {
  return JSON.stringify(
    value,
    (_k, v) => (typeof v === "bigint" ? (JSON as any).rawJSON(v.toString()) : v),
    indent,
  );
}

/** Read-only call on any contract (e.g. the token's `balance`). */
export async function viewOn(contractId: string, method: string, ...args: xdr.ScVal[]): Promise<any> {
  return scValToNative(await viewRaw(contractId, method, ...args));
}

/** Read-only call returning the raw ScVal (to edit and send back, e.g. the policy). */
export async function viewRaw(contractId: string, method: string, ...args: xdr.ScVal[]): Promise<xdr.ScVal> {
  const account = await server.getAccount(deployment.admin);
  const tx = new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase: passphrase })
    .addOperation(new Contract(contractId).call(method, ...args))
    .setTimeout(30)
    .build();
  const sim = await server.simulateTransaction(tx);
  if (rpc.Api.isSimulationError(sim)) throw new Error(`${method}: ${sim.error}`);
  return sim.result!.retval;
}

export type VaultEvent = {
  kind: string;
  topic: unknown[];
  value: unknown;
  ledger: number;
  closedAt: string;
  txHash: string;
};

/** All vault events whose first topic is `kind` (e.g. "exec", "paused"), oldest first. */
export async function fetchEvents(kind: string): Promise<VaultEvent[]> {
  const health = await server.getHealth();
  const start = Math.max(deployment.start_ledger ?? health.oldestLedger, health.oldestLedger);
  const out: VaultEvent[] = [];
  const filters: rpc.Api.EventFilter[] = [
    {
      type: "contract",
      contractIds: [deployment.vault],
      topics: [[nativeToScVal(kind, { type: "symbol" }).toXDR("base64"), "**"]],
    },
  ];
  let cursor: string | undefined;
  for (;;) {
    const page = cursor
      ? await server.getEvents({ filters, cursor, limit: 200 })
      : await server.getEvents({ filters, startLedger: start, limit: 200 });
    for (const ev of page.events) {
      out.push({
        kind,
        topic: ev.topic.map((t) => scValToNative(t)),
        value: scValToNative(ev.value),
        ledger: ev.ledger,
        closedAt: ev.ledgerClosedAt,
        txHash: ev.txHash,
      });
    }
    const scannedTo = Number(BigInt(page.cursor.split("-")[0]) >> 32n);
    if (page.events.length < 200 && scannedTo >= page.latestLedger - 1) break;
    if (page.cursor === cursor) break;
    cursor = page.cursor;
  }
  return out;
}

export { passphrase };

/**
 * Secret key of a Stellar CLI identity. Never written to disk by Melo.
 * On a host without the Stellar CLI (e.g. a container), the operator's key can
 * come from MELO_OPERATOR_SECRET instead; it is used only for the operator.
 */
export function signer(identity: string): Keypair {
  const operator = process.env.MELO_OPERATOR ?? process.env.KEEL_OPERATOR ?? "keel-agent";
  const fromEnv = process.env.MELO_OPERATOR_SECRET?.trim();
  if (fromEnv && identity === operator) return Keypair.fromSecret(fromEnv);
  const secret = execFileSync("stellar", ["keys", "show", identity], { encoding: "utf8" }).trim();
  return Keypair.fromSecret(secret);
}

/** Build, simulate, sign and submit a vault call. Returns the tx hash. */
export async function invoke(kp: Keypair, method: string, ...args: xdr.ScVal[]): Promise<string> {
  const account = await server.getAccount(kp.publicKey());
  const tx = new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase: passphrase })
    .addOperation(new Contract(deployment.vault).call(method, ...args))
    .setTimeout(60)
    .build();
  const prepared = await server.prepareTransaction(tx);
  prepared.sign(kp);
  const sent = await server.sendTransaction(prepared);
  if (sent.status === "ERROR") throw new Error(`send failed: ${JSON.stringify(sent.errorResult)}`);
  const res = await server.pollTransaction(sent.hash, { attempts: 30 });
  if (res.status !== "SUCCESS") throw new Error(`${method} failed: ${res.status} ${sent.hash}`);
  return sent.hash;
}
