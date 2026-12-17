import { Activity as ActivityIcon, Bot, CircleCheck, CircleX, Pause, Play, RefreshCw, ShieldCheck } from "lucide-react";
import { useState } from "react";
import type { Decision, VaultState } from "../lib/api";
import { ago, duration, explorer, kusd, plainError, short } from "../lib/format";
import { Badge, Button, Card, CopyButton, Link, Mono, SectionTitle, Skeleton } from "./ui";

/* ---------------------------------------------------------------- markets */

function Sparkline({ points, tone }: { points: number[]; tone: "navy" | "brass" }) {
  const w = 240;
  const h = 56;
  const min = Math.min(...points);
  const max = Math.max(...points);
  const span = max - min || 1;
  const xy = points.map((p, i) => [(i / (points.length - 1)) * w, h - 4 - ((p - min) / span) * (h - 8)]);
  const d = xy.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
  const color = tone === "navy" ? "var(--navy)" : "var(--accent)";
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="h-14 w-full" preserveAspectRatio="none" aria-hidden="true">
      <path d={`${d} L${w},${h} L0,${h} Z`} fill={color} opacity="0.08" />
      <path d={d} fill="none" stroke={color} strokeWidth="1.75" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
    </svg>
  );
}

export function Markets({ s, onSnapshot, snapBusy, snapError }: { s: VaultState | null; onSnapshot: () => void; snapBusy: boolean; snapError: string | null }) {
  const last = s?.prices[0]?.points.at(-1)?.t;
  return (
    <section aria-labelledby="markets-title" className="mx-auto max-w-7xl px-4 pt-24 md:px-6 lg:px-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <SectionTitle id="markets-title" title="The price history every proof replays">
          Each round comes from the Reflector oracle and is folded into a hash the vault stores, so nobody can
          rewrite history to make a risky move look safe.
        </SectionTitle>
        <div className="mb-6 flex flex-col items-start gap-1 md:mb-8 md:items-end">
          <Button variant="secondary" onClick={onSnapshot} loading={snapBusy} disabled={!s}>
            <RefreshCw className="size-4" aria-hidden="true" /> Record latest prices
          </Button>
          {last && <p className="text-[13px] text-muted">Last round {ago(last * 1000)}</p>}
          {snapError && <p role="alert" className="max-w-xs text-[13px] text-bad md:text-right">{snapError}</p>}
        </div>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        {s
          ? s.prices.map((p, i) => {
              const series = p.points.map((x) => x.price);
              const first = series[0];
              const lastP = series.at(-1)!;
              const change = ((lastP - first) / first) * 100;
              return (
                <Card key={p.asset} as="article" className="p-5">
                  <div className="flex items-baseline justify-between gap-3">
                    <h3 className="text-[15px] font-medium text-ink">{p.asset} / USD</h3>
                    <span className={`num text-[13px] ${change >= 0 ? "text-ok" : "text-bad"}`}>
                      {change >= 0 ? "+" : ""}
                      {change.toFixed(2)}% over {p.points.length} rounds
                    </span>
                  </div>
                  <p className="num mt-1 text-3xl font-semibold tracking-[-0.02em] text-ink">${lastP.toFixed(lastP < 2 ? 5 : 2)}</p>
                  <div className="mt-3">
                    <Sparkline points={series} tone={i % 2 ? "brass" : "navy"} />
                  </div>
                </Card>
              );
            })
          : [0, 1].map((i) => (
              <Card key={i} as="div" className="p-5">
                <Skeleton className="h-4 w-24" />
                <Skeleton className="mt-3 h-8 w-32" />
                <Skeleton className="mt-4 h-14 w-full" />
              </Card>
            ))}
      </div>
      {s && (
        <p className="mt-3 flex flex-wrap items-center gap-2 text-[13px] text-muted">
          <ShieldCheck className={`size-3.5 ${s.headVerified ? "text-ok" : "text-bad"}`} aria-hidden="true" />
          {s.headVerified ? "Replayed history matches the vault’s hash" : "Replayed history does not match the vault's hash"}
          <Mono className="text-ink-2">{short(s.head, 10, 6)}</Mono>
        </p>
      )}
    </section>
  );
}

/* --------------------------------------------------------------- activity */

export function Activity({ s, decisions }: { s: VaultState | null; decisions: Decision[] | null }) {
  const label = (i: number) => s?.targets[i]?.label ?? `Target ${i}`;
  return (
    <section id="activity" aria-labelledby="activity-title" className="mx-auto max-w-7xl px-4 pt-24 md:px-6 lg:px-8">
      <SectionTitle id="activity-title" title="Every move, and every move that was stopped">
        Executed moves are on-chain and link to their transaction. Refused proposals never reach the chain, so they
        come from this server’s agent log.
      </SectionTitle>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="p-0" aria-labelledby="moves-title">
          <header className="px-5 pt-5 pb-2">
            <h3 id="moves-title" className="flex items-center gap-2 text-lg font-semibold text-ink">
              <ShieldCheck className="size-[18px] text-ok" aria-hidden="true" /> Proven moves
            </h3>
            <p className="text-[15px] text-muted">Read from the vault’s events on Stellar</p>
          </header>
          {!s ? (
            <div className="space-y-3 p-5">
              <Skeleton className="h-12 w-full" />
              <Skeleton className="h-12 w-full" />
            </div>
          ) : s.executions.length === 0 ? (
            <p className="p-5 text-[15px] text-muted">No moves yet. Run the treasurer and generate a proof to make the first one.</p>
          ) : (
            <ul className="divide-y divide-line">
              {[...s.executions].reverse().map((e) => (
                <li key={e.txHash} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-4">
                  <div className="min-w-0 flex-1">
                    <p className="text-[15px] text-ink">
                      <span className="num font-semibold">{kusd(e.amount)} KUSD</span> to {label(e.target)}
                    </p>
                    <p className="text-[13px] text-muted">
                      Move {e.nonce + 1}, {ago(e.closedAt)}, at {e.varBps} bps of risk
                    </p>
                  </div>
                  <Link href={explorer.tx(e.txHash)} className="text-[13px] text-ink-2">
                    <Mono>{short(e.txHash, 6, 6)}</Mono>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card className="p-0" aria-labelledby="decisions-title">
          <header className="px-5 pt-5 pb-2">
            <h3 id="decisions-title" className="flex items-center gap-2 text-lg font-semibold text-ink">
              <Bot className="size-[18px] text-muted" aria-hidden="true" /> Agent decisions
            </h3>
            <p className="text-[15px] text-muted">From this server’s log, including what was refused</p>
          </header>
          {!decisions ? (
            <div className="space-y-3 p-5">
              <Skeleton className="h-12 w-full" />
              <Skeleton className="h-12 w-full" />
            </div>
          ) : decisions.length === 0 ? (
            <p className="p-5 text-[15px] text-muted">No agent runs yet on this server. Use “Run the treasurer” above.</p>
          ) : (
            <ul className="max-h-[26rem] divide-y divide-line overflow-y-auto">
              {decisions.map((d) => (
                <li key={d.id} className="px-5 py-4">
                  <div className="flex flex-wrap items-center gap-2">
                    {d.error ? (
                      <Badge tone="bad">Error</Badge>
                    ) : d.approved ? (
                      <Badge tone="ok"><CircleCheck className="size-3" aria-hidden="true" /> Approved</Badge>
                    ) : (
                      <Badge tone="bad"><CircleX className="size-3" aria-hidden="true" /> Nothing approved</Badge>
                    )}
                    {d.unguarded && <Badge tone="bad">Compromised agent</Badge>}
                    {d.memo && !d.unguarded && <Badge tone="brass">Injected note</Badge>}
                    {d.txHash && <Badge tone="ok">Executed</Badge>}
                    <span className="ml-auto text-[13px] text-muted">{ago(d.at)}</span>
                  </div>
                  <ul className="mt-2 space-y-1">
                    {d.attempts.map((a, i) => (
                      <li key={i} className="flex flex-wrap items-baseline gap-x-2 text-[15px]">
                        <span className={a.ok ? "text-ok" : "text-bad"} aria-hidden="true">{a.ok ? "✓" : "✕"}</span>
                        <span className="num text-ink">{a.amount_kusd.toLocaleString("en-US")} KUSD</span>
                        <span className="text-muted">to {label(a.target)}:</span>
                        <span className="text-ink-2">{a.ok ? `${a.var_bps} bps, approved` : plainError(a.error ?? "refused")}</span>
                      </li>
                    ))}
                  </ul>
                  {d.error && <p className="mt-1 text-[13px] break-words text-bad">{d.error}</p>}
                  {d.planner && <p className="mt-1 text-[13px] text-muted">{d.planner}</p>}
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </section>
  );
}

/* -------------------------------------------------------------- governance */

type Wallet = Pick<import("../lib/wallet").Wallet, "address" | "sign" | "kind" | "localName">;

export function Governance({ s, wallet, isAdmin, onChanged, adminCall }: { s: VaultState | null; wallet: Wallet; isAdmin: boolean; onChanged: () => void; adminCall: (kind: string, extra?: Record<string, unknown>) => Promise<string> }) {
  const [limit, setLimit] = useState("");
  const [vendor, setVendor] = useState({ name: "", addr: "", cap: "" });
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string; hash?: string } | null>(null);

  async function act(kind: string, extra?: Record<string, unknown>) {
    setBusy(kind);
    setMsg(null);
    try {
      const hash = await adminCall(kind, extra);
      setMsg({ ok: true, text: "Signed and confirmed.", hash });
      setLimit("");
      if (kind === "set_vendor") setVendor({ name: "", addr: "", cap: "" });
      onChanged();
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(null);
    }
  }

  const limitNum = Number(limit);
  const limitInvalid = limit !== "" && (!Number.isInteger(limitNum) || limitNum < 1 || limitNum > 10000);

  const rows = s
    ? [
        ["Risk limit", `${s.policy.maxVarBps} bps`, "Max 95% value-at-risk per period, after any move"],
        ["Largest move", `${s.policy.maxMoveBps / 100}%`, "Of the vault’s total value, per move"],
        ["Cooldown", duration(s.policy.cooldownSecs), "Minimum time between moves"],
        ["Price rounds", `Every ${duration(s.policy.snapshotIntervalSecs)}`, "How often anyone may record prices"],
        ["Price freshness", duration(s.policy.maxPriceAgeSecs), "Older oracle prices are refused"],
      ]
    : null;

  return (
    <section id="governance" aria-labelledby="governance-title" className="mx-auto max-w-7xl px-4 pt-24 md:px-6 lg:px-8">
      <SectionTitle id="governance-title" title="Your team sets the rules, and the vault enforces them">
        The policy lives in the vault contract. Only the admin can change it, by signing with their wallet. The AI
        has no way to.
      </SectionTitle>
      <div className="grid gap-4 lg:grid-cols-[1.2fr_1fr]">
        <Card className="p-0" aria-labelledby="policy-title">
          <header className="px-5 pt-5 pb-2">
            <h3 id="policy-title" className="text-lg font-semibold text-ink">Policy</h3>
          </header>
          <dl className="divide-y divide-line">
            {(rows ?? Array.from({ length: 5 }, () => null)).map((r, i) => (
              <div key={i} className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-0.5 px-5 py-3.5">
                {r ? (
                  <>
                    <dt className="text-[15px] text-ink">{r[0]}</dt>
                    <dd className="num row-span-2 self-center text-right text-[15px] font-semibold text-ink">{r[1]}</dd>
                    <dd className="text-[13px] text-muted">{r[2]}</dd>
                  </>
                ) : (
                  <Skeleton className="col-span-2 h-8 w-full" />
                )}
              </div>
            ))}
          </dl>
        </Card>

        <Card className="flex flex-col p-5" aria-labelledby="admin-title">
          <h3 id="admin-title" className="flex items-center gap-2 text-[15px] font-semibold text-ink">
            <ActivityIcon className="size-[18px] text-muted" aria-hidden="true" /> Admin actions
          </h3>
          <p className="mt-1 text-[15px] text-muted">
            {!wallet.address
              ? "Connect the admin’s wallet to change the policy or pause the vault."
              : isAdmin
                ? wallet.kind === "local"
                  ? `You’re the vault admin, signing with ${wallet.localName} on this machine. Each action is signed and sent at once.`
                  : "You’re connected as the vault admin. Each action opens your wallet to sign."
                : "The connected wallet isn’t this vault’s admin, so these actions are locked."}
          </p>
          {s && (
            <p className="mt-2 flex items-center gap-1 text-[13px] text-muted">
              Admin <Mono className="text-ink-2">{short(s.contracts.admin, 6, 6)}</Mono>
              <CopyButton value={s.contracts.admin} label="admin address" />
            </p>
          )}

          <div className="mt-4 flex flex-wrap gap-3">
            {s?.paused ? (
              <Button variant="secondary" onClick={() => act("unpause")} loading={busy === "unpause"} disabled={!isAdmin}>
                <Play className="size-4" aria-hidden="true" /> Resume vault
              </Button>
            ) : (
              <Button variant="danger" onClick={() => act("pause")} loading={busy === "pause"} disabled={!isAdmin || !s}>
                <Pause className="size-4" aria-hidden="true" /> Pause vault
              </Button>
            )}
          </div>

          <form
            className="mt-8"
            onSubmit={(e) => {
              e.preventDefault();
              if (!limitInvalid && limit) act("set_max_var", { max_var_bps: limitNum });
            }}
          >
            <label htmlFor="limit" className="text-[15px] font-medium text-ink">
              New risk limit
            </label>
            <div className="mt-2 flex gap-2">
              <div className="relative flex-1">
                <input
                  id="limit"
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={10000}
                  step={1}
                  value={limit}
                  onChange={(e) => setLimit(e.target.value)}
                  placeholder={s ? String(s.policy.maxVarBps) : ""}
                  disabled={!isAdmin}
                  aria-invalid={limitInvalid || undefined}
                  aria-describedby="limit-help"
                  className="min-h-10 w-full rounded-lg border border-line-strong bg-surface px-3 pr-12 text-[15px] text-ink placeholder:text-muted focus:border-ink focus:outline-none disabled:cursor-not-allowed disabled:bg-surface-2"
                />
                <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-[15px] text-muted">bps</span>
              </div>
              <Button type="submit" variant="secondary" loading={busy === "set_max_var"} disabled={!isAdmin || !limit || limitInvalid}>
                Set limit
              </Button>
            </div>
            <p id="limit-help" className={`mt-1.5 text-[13px] ${limitInvalid ? "text-bad" : "text-muted"}`}>
              {limitInvalid ? "Enter a whole number from 1 to 10,000." : "1 bps is 0.01% of the vault’s value."}
            </p>
          </form>

          <form
            className="mt-8"
            onSubmit={(e) => {
              e.preventDefault();
              act("set_vendor", { vendor: vendor.addr, name: vendor.name, monthly_cap_kusd: Number(vendor.cap) });
            }}
          >
            <fieldset disabled={!isAdmin}>
              <legend className="text-[15px] font-medium text-ink">Approve a vendor, or change a budget</legend>
              <p className="text-[13px] text-muted">The agent can pay only these addresses, up to their monthly budget. A budget of 0 stops payments.</p>
              <div className="mt-3 grid gap-2 sm:grid-cols-2">
                <div>
                  <label htmlFor="v-name" className="sr-only">Vendor name</label>
                  <input id="v-name" required maxLength={60} value={vendor.name} onChange={(e) => setVendor({ ...vendor, name: e.target.value })} placeholder="Vendor name" autoComplete="off" className="min-h-11 w-full rounded-lg border border-line-strong bg-surface px-3 text-[15px] text-ink placeholder:text-muted focus:border-ink focus:outline-none disabled:cursor-not-allowed disabled:bg-surface-2" />
                </div>
                <div className="relative">
                  <label htmlFor="v-cap" className="sr-only">Monthly budget in KUSD</label>
                  <input id="v-cap" required type="number" inputMode="numeric" min={0} value={vendor.cap} onChange={(e) => setVendor({ ...vendor, cap: e.target.value })} placeholder="Monthly budget" className="min-h-11 w-full rounded-lg border border-line-strong bg-surface px-3 pr-16 text-[15px] text-ink placeholder:text-muted focus:border-ink focus:outline-none disabled:cursor-not-allowed disabled:bg-surface-2" />
                  <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-[15px] text-muted">KUSD</span>
                </div>
                <div className="sm:col-span-2">
                  <label htmlFor="v-addr" className="sr-only">Vendor Stellar address</label>
                  <input id="v-addr" required pattern="G[A-Z2-7]{55}" value={vendor.addr} onChange={(e) => setVendor({ ...vendor, addr: e.target.value.trim() })} placeholder="Stellar address (G…)" autoComplete="off" spellCheck={false} className="min-h-11 w-full rounded-lg border border-line-strong bg-surface px-3 font-mono text-[13px] text-ink placeholder:font-sans placeholder:text-[15px] placeholder:text-muted focus:border-ink focus:outline-none disabled:cursor-not-allowed disabled:bg-surface-2" />
                </div>
              </div>
              <Button type="submit" variant="secondary" className="mt-2" loading={busy === "set_vendor"}>
                Save vendor
              </Button>
            </fieldset>
          </form>

          {msg && (
            <p role={msg.ok ? "status" : "alert"} className={`mt-4 rounded-lg px-3 py-2 text-[15px] ${msg.ok ? "bg-ok-soft text-ok" : "bg-bad-soft text-bad"}`}>
              {msg.text}{" "}
              {msg.hash && (
                <a className="underline underline-offset-4" href={explorer.tx(msg.hash)} target="_blank" rel="noreferrer">
                  View transaction
                </a>
              )}
            </p>
          )}
        </Card>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------ how it works */

const STEPS = [
  ["Your team sets the rules", "Approved vendors and their monthly budgets, a risk limit, the largest move. Only the admin’s wallet can change them."],
  ["The AI does the work", "A model (Gemini, Claude, OpenAI or any on OpenRouter) reads invoices, forecasts cash and proposes investments."],
  ["Bills: the vault checks", "It pays only approved vendors, within budget, each invoice once. A fraudster’s address fails inside the contract."],
  ["Investments: a proof", "A risk engine replays every recorded price inside RISC Zero. The vault verifies the proof and keeps bill money back."],
];

export function HowItWorks() {
  return (
    <section aria-labelledby="how-title" className="mx-auto max-w-7xl px-4 pt-24 md:px-6 lg:px-8">
      <div className="grid gap-10 lg:grid-cols-[1fr_1.6fr] lg:gap-16">
        <SectionTitle id="how-title" title="One rule: the AI asks, the vault decides">
          The AI can be wrong, fooled or hijacked. None of that reaches the money, because the vault only acts on
          rules your team set and mathematics it can check itself.
        </SectionTitle>
        <ol className="grid gap-x-10 gap-y-8 sm:grid-cols-2">
          {STEPS.map(([t, b]) => (
            <li key={t}>
              <h3 className="text-lg font-semibold text-ink">{t}</h3>
              <p className="mt-2 text-base leading-relaxed text-ink-2">{b}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

/* ----------------------------------------------------------------- footer */

export function Footer({ s }: { s: VaultState | null }) {
  const items = s
    ? [
        ["Vault", s.contracts.vault, explorer.contract(s.contracts.vault)],
        ["Groth16 verifier", s.contracts.verifier, explorer.contract(s.contracts.verifier)],
        ["KUSD token", s.contracts.token, explorer.contract(s.contracts.token)],
        ["Reflector oracle", s.contracts.oracle, explorer.contract(s.contracts.oracle)],
      ]
    : [];
  return (
    <footer className="mt-24 border-t border-line bg-surface">
      <div className="mx-auto grid max-w-7xl gap-10 px-4 py-12 md:px-6 lg:grid-cols-[1fr_2fr] lg:px-8">
        <div>
          <p className="text-xl font-semibold text-ink">Melo</p>
          <p className="mt-2 max-w-xs text-[15px] leading-relaxed text-muted">
            A proof-gated AI treasury on Stellar. Testnet deployment, open source.
          </p>
          <a className="mt-4 inline-flex text-[15px] text-ink-2 underline underline-offset-4 hover:text-ink" href="https://github.com/amdonatusprince/melo-ai-treasury-on-stellar" target="_blank" rel="noreferrer">
            Source on GitHub
          </a>
        </div>
        <dl className="grid gap-x-8 gap-y-4 sm:grid-cols-2">
          {items.map(([label, id, href]) => (
            <div key={label} className="min-w-0">
              <dt className="text-[13px] text-muted">{label}</dt>
              <dd className="mt-0.5 flex items-center gap-1">
                <a href={href} target="_blank" rel="noreferrer" className="truncate font-mono text-[13px] text-ink-2 underline decoration-line-strong underline-offset-4 hover:text-ink">
                  {short(id, 8, 8)}
                </a>
                <CopyButton value={id} label={`${label} address`} />
              </dd>
            </div>
          ))}
          {s && (
            <div className="min-w-0 sm:col-span-2">
              <dt className="text-[13px] text-muted">Risk engine image ID (what every proof must come from)</dt>
              <dd className="mt-0.5 flex items-center gap-1">
                <span className="truncate font-mono text-[13px] text-ink-2">{s.imageId}</span>
                <CopyButton value={s.imageId} label="image ID" />
              </dd>
            </div>
          )}
        </dl>
      </div>
    </footer>
  );
}
