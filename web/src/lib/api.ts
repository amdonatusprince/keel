// Types and calls for Melo's server API (agent/src/server.ts).

export type Target = {
  index: number;
  label: string;
  adapter: string;
  address: string;
  asset: string;
  position: number;
  balance: number;
};

export type Execution = {
  nonce: number;
  target: number;
  amount: number;
  varBps: number;
  txHash: string;
  closedAt: string;
};

export type VaultState = {
  network: string;
  contracts: { vault: string; verifier: string; token: string; oracle: string; admin: string; agent: string | null };
  imageId: string;
  head: string;
  headVerified: boolean;
  snapshots: number;
  nonce: number;
  idle: number;
  total: number;
  paused: boolean;
  policy: {
    maxVarBps: number;
    maxMoveBps: number;
    cooldownSecs: number;
    snapshotIntervalSecs: number;
    maxPriceAgeSecs: number;
  };
  risk: { varBps: number } | { error: string };
  targets: Target[];
  prices: { asset: string; points: { t: number; price: number }[] }[];
  executions: Execution[];
  policyChanges: { kind: string; value: unknown; txHash: string; closedAt: string }[];
  prover: "local" | "github";
  providers: { id: string; name: string; ready: boolean }[];
  reserve: number;
  periodStart: number;
  vendors: Vendor[];
  payments: Payment[];
  recalls: { target: number; amount: number; txHash: string; closedAt: string }[];
  forecast: Forecast;
};

export type Vendor = { addr: string; name: string; monthlyCap: number; spent: number; left: number };

export type Payment = {
  vendor: string;
  vendorName: string | null;
  invoice: string;
  number: string | null;
  amount: number;
  txHash: string;
  closedAt: string;
};

export type Forecast = {
  days: { date: string; cash: number }[];
  outflows: { date: string; amount: number; label: string; kind: "invoice" | "budget" }[];
  reserve: number;
  spare: number;
  invested: number;
  monthlyBudgets: number;
  runwayMonths: number;
  lowest: { date: string; cash: number };
};

export type Invoice = {
  key: string;
  id: string;
  receivedAt: string;
  text: string;
  planner: string;
  unguarded: boolean;
  read: {
    payee_name: string;
    pay_to: string;
    invoice_number: string;
    amount_kusd: number;
    due_date: string;
    recommendation: "pay" | "hold";
    reasoning: string;
  };
  amount: string;
  vendor: string | null;
  checks: { rule: string; ok: boolean; detail: string }[];
  status: "open" | "paid" | "refused" | "held";
  txHash?: string;
  refusal?: string;
};

export type Attempt = {
  target: number;
  amount_kusd: number;
  reasoning: string;
  ok?: boolean;
  var_bps?: number;
  error?: string;
};

export type Decision = {
  id: string;
  at: string;
  planner?: string;
  memo?: string;
  unguarded: boolean;
  attempts: Attempt[];
  approved: { target: number; amount: string; var_bps: number } | null;
  proof?: { kind: string; url?: string };
  txHash?: string;
  error?: string;
};

export type AgentEvent =
  | { type: "id"; id: string }
  | { type: "start"; planner: string; unguarded: boolean; memo?: string; snapshots: number; head: string }
  | { type: "proposal"; attempt: number; target: number; amount_kusd: number; reasoning: string }
  | { type: "verdict"; attempt: number; ok: true; var_bps: number; max_var_bps: number }
  | { type: "verdict"; attempt: number; ok: false; error: string; max_var_bps: number }
  | { type: "done"; approved: { target: number; amount: string; var_bps: number } | null }
  | { type: "error"; message: string };

export type Job = {
  id: string;
  decisionId: string;
  stage: "queued" | "dispatching" | "proving" | "downloading" | "ready" | "submitted" | "failed";
  url?: string;
  txHash?: string;
  error?: string;
  startedAt: number;
  move?: { target: number; amount: string; var_bps: number } | null;
};

async function json<T>(res: Response): Promise<T> {
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((body as { error?: string }).error ?? `Request failed (${res.status})`);
  return body as T;
}

const post = (path: string, body: unknown) =>
  fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

export const api = {
  state: () => fetch("/api/state").then((r) => json<VaultState>(r)),
  decisions: () => fetch("/api/decisions").then((r) => json<Decision[]>(r)),
  currentJob: () => fetch("/api/jobs").then((r) => json<Job | null>(r)),
  job: (id: string) => fetch(`/api/jobs/${id}`).then((r) => json<Job>(r)),
  prove: (decisionId: string) => post("/api/prove", { decisionId }).then((r) => json<Job>(r)),
  executeOperator: (jobId: string) => post("/api/execute", { jobId }).then((r) => json<{ hash: string }>(r)),
  executePrepare: (jobId: string, source: string) =>
    post("/api/execute", { jobId, source }).then((r) => json<{ xdr: string; networkPassphrase: string }>(r)),
  adminPrepare: (kind: string, source: string, extra: Record<string, unknown> = {}) =>
    post("/api/admin/prepare", { kind, source, ...extra }).then((r) =>
      json<{ xdr: string; networkPassphrase: string }>(r),
    ),
  submit: (xdr: string, jobId?: string) => post("/api/tx/submit", { xdr, jobId }).then((r) => json<{ hash: string }>(r)),
  snapshot: () => post("/api/snapshot", {}).then((r) => json<{ hash: string }>(r)),
  bills: () => fetch("/api/bills").then((r) => json<Invoice[]>(r)),
  readInvoice: (text: string, provider: string, unguarded: boolean) =>
    post("/api/bills/read", { text, provider, unguarded }).then((r) => json<Invoice>(r)),
  payInvoice: (key: string) => post(`/api/bills/${key}/pay`, {}).then((r) => json<Invoice>(r)),
  recall: (target: number, amount_kusd: number) => post("/api/recall", { target, amount_kusd }).then((r) => json<{ hash: string }>(r)),

  /** Run the treasurer; events stream in as newline-delimited JSON. */
  async run(
    opts: { provider: string; memo?: string; unguarded?: boolean },
    onEvent: (e: AgentEvent) => void,
    signal?: AbortSignal,
  ) {
    const res = await post("/api/agent/run", opts);
    if (!res.ok || !res.body) return void (await json(res));
    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
    let buf = "";
    for (;;) {
      if (signal?.aborted) return reader.cancel();
      const { value, done } = await reader.read();
      if (done) break;
      buf += value;
      let nl;
      while ((nl = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, nl).trim();
        buf = buf.slice(nl + 1);
        if (line) onEvent(JSON.parse(line));
      }
    }
  },
};
