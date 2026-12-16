import { ArrowRight, ShieldCheck } from "lucide-react";
import type { VaultState } from "../lib/api";
import { ago, duration, explorer, kusd, pct } from "../lib/format";
import { Mark } from "./Logo";
import { Badge, Card, Eyebrow, Skeleton } from "./ui";

// Allocation colours: idle is quiet, positions carry the brand.
const SEG = ["bg-navy", "bg-brass"];
const DOT = ["bg-navy", "bg-brass"];

export function Overview({ s }: { s: VaultState | null }) {
  return (
    <section id="overview" aria-labelledby="overview-title" className="relative">
      <div className="mx-auto grid max-w-7xl gap-10 px-4 pt-12 pb-14 md:px-6 md:pt-16 lg:grid-cols-[1.05fr_1fr] lg:gap-16 lg:px-8 lg:pt-20">
        <div className="flex flex-col justify-center">
          <Eyebrow>AI treasury · Stellar</Eyebrow>
          <h1
            id="overview-title"
            className="mt-4 font-display text-4xl leading-[1.08] font-medium tracking-tight text-ink md:text-5xl lg:text-[3.5rem]"
          >
            An AI runs the treasury. <span className="text-brass-ink italic">A proof</span> keeps it honest.
          </h1>
          <p className="mt-5 max-w-[34rem] text-[17px] leading-relaxed text-ink-2">
            Keel's agent proposes where idle funds should go. Before a single token moves, a zero-knowledge proof
            shows the vault that the move keeps risk inside the limit your team set. No proof, no move. Even if the
            AI is fooled.
          </p>
          <div className="mt-8 flex flex-wrap items-center gap-3">
            <a
              href="#treasurer"
              className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-ink px-5 text-sm font-medium text-bg shadow-card transition-[background-color,transform] duration-100 ease-out hover:bg-ink/90 active:scale-[0.98]"
            >
              Ask the treasurer <ArrowRight className="size-4" aria-hidden="true" />
            </a>
            {s?.executions.at(-1) && (
              <a
                href={explorer.tx(s.executions.at(-1)!.txHash)}
                target="_blank"
                rel="noreferrer"
                className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-line-strong bg-surface px-5 text-sm font-medium text-ink transition-colors duration-100 hover:bg-surface-2"
              >
                <ShieldCheck className="size-4 text-ok" aria-hidden="true" />
                Latest proven move
                <span className="sr-only">(opens Stellar Expert in a new tab)</span>
              </a>
            )}
          </div>
          <dl className="mt-10 grid max-w-md grid-cols-3 gap-6 border-t border-line pt-6 text-sm">
            <div>
              <dt className="text-muted">Proof system</dt>
              <dd className="mt-1 font-medium text-ink">RISC Zero</dd>
            </div>
            <div>
              <dt className="text-muted">Verified by</dt>
              <dd className="mt-1 font-medium text-ink">Groth16</dd>
            </div>
            <div>
              <dt className="text-muted">Prices</dt>
              <dd className="mt-1 font-medium text-ink">Reflector</dd>
            </div>
          </dl>
        </div>

        <VaultCard s={s} />
      </div>
      <div className="relative mx-auto max-w-7xl px-4 md:px-6 lg:px-8" aria-hidden="true">
        <div className="waterline" />
        <Mark className="absolute top-1/2 left-1/2 size-7 -translate-x-1/2 -translate-y-1/2 bg-bg px-1 text-navy" />
      </div>
      <StatRow s={s} />
    </section>
  );
}

function VaultCard({ s }: { s: VaultState | null }) {
  if (!s) {
    return (
      <Card className="p-6 md:p-8" aria-labelledby="vault-loading">
        <span id="vault-loading" className="sr-only">Loading vault</span>
        <Skeleton className="h-4 w-28" />
        <Skeleton className="mt-4 h-12 w-64" />
        <Skeleton className="mt-8 h-3 w-full" />
        <div className="mt-6 space-y-3">
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
        </div>
      </Card>
    );
  }
  const rows = [
    ...s.targets.map((t, i) => ({ key: t.address, label: t.label, sub: `Tracks ${t.asset}`, value: t.position, dot: DOT[i % 2] })),
    { key: "idle", label: "Idle in vault", sub: "Waiting for a proven move", value: s.idle, dot: "bg-slate" },
  ];
  return (
    <Card className="self-center p-6 md:p-8" aria-labelledby="vault-title">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 id="vault-title" className="text-sm text-muted">
            Vault value
          </h2>
          <p className="mt-2 flex items-baseline gap-2">
            <span className="num font-display text-5xl font-medium tracking-tight text-ink">{kusd(s.total)}</span>
            <span className="text-sm font-medium text-muted">KUSD</span>
          </p>
        </div>
        {s.paused ? <Badge tone="bad">Paused</Badge> : <Badge tone="ok">Active</Badge>}
      </div>

      <div className="mt-7 flex h-3 w-full overflow-hidden rounded-full bg-slate/35" role="img" aria-label={rows.map((r) => `${r.label} ${pct(r.value, s.total).toFixed(0)}%`).join(", ")}>
        {s.targets.map((t, i) => (
          <div key={t.address} className={`${SEG[i % 2]} h-full`} style={{ width: `${pct(t.position, s.total)}%` }} />
        ))}
      </div>

      <ul className="mt-6 divide-y divide-line">
        {rows.map((r) => (
          <li key={r.key} className="flex items-center gap-3 py-3">
            <span className={`size-2.5 shrink-0 rounded-full ${r.dot}`} aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium text-ink">{r.label}</p>
              <p className="text-xs text-muted">{r.sub}</p>
            </div>
            <div className="text-right">
              <p className="num text-sm font-medium text-ink">{kusd(r.value)}</p>
              <p className="num text-xs text-muted">{pct(r.value, s.total).toFixed(1)}%</p>
            </div>
          </li>
        ))}
      </ul>
      <RiskMeter s={s} />
    </Card>
  );
}

export function RiskMeter({ s }: { s: VaultState }) {
  const limit = s.policy.maxVarBps;
  const value = "varBps" in s.risk ? s.risk.varBps : null;
  const scale = Math.max(limit + 2, (value ?? 0) + 1);
  const over = value !== null && value > limit;
  return (
    <div className="mt-6 rounded-xl border border-line bg-surface-2 p-4">
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-sm font-medium text-ink">Risk right now</p>
        <p className="num text-sm text-ink-2">
          {value === null ? "Unavailable" : (
            <>
              <span className={`font-semibold ${over ? "text-bad" : "text-ink"}`}>{value} bps</span> of {limit} bps limit
            </>
          )}
        </p>
      </div>
      <div className="relative mt-3 h-2 rounded-full bg-line" aria-hidden="true">
        <div
          className={`absolute inset-y-0 left-0 rounded-full ${over ? "bg-bad" : "bg-ink"}`}
          style={{ width: `${((value ?? 0) / scale) * 100}%` }}
        />
        <div className="absolute -top-1 -bottom-1 w-0.5 rounded bg-brass" style={{ left: `${(limit / scale) * 100}%` }} />
      </div>
      <p className="mt-3 text-xs leading-relaxed text-muted">
        95% value-at-risk over one {duration(s.policy.snapshotIntervalSecs)} period, from {s.snapshots} on-chain price rounds.
        The brass mark is the limit no move can cross.
      </p>
    </div>
  );
}

function StatRow({ s }: { s: VaultState | null }) {
  const last = s?.executions.at(-1);
  const readyAt = last ? new Date(last.closedAt).getTime() + (s?.policy.cooldownSecs ?? 0) * 1000 : 0;
  const stats = s
    ? [
        {
          label: "Price history",
          value: `${s.snapshots} rounds`,
          note: s.headVerified ? "Matches the on-chain hash" : "Hash mismatch",
          ok: s.headVerified,
        },
        { label: "Proven moves", value: String(s.executions.length), note: last ? `Last ${ago(last.closedAt)}` : "None yet", ok: true },
        {
          label: "Per-move cap",
          value: `${kusd((s.total * s.policy.maxMoveBps) / 10_000)}`,
          note: `${s.policy.maxMoveBps / 100}% of the vault`,
          ok: true,
        },
        {
          label: "Next move",
          value: s.paused ? "Paused" : Date.now() >= readyAt ? "Ready" : `In ${duration(Math.ceil((readyAt - Date.now()) / 1000))}`,
          note: `Cooldown ${duration(s.policy.cooldownSecs)} between moves`,
          ok: !s.paused,
        },
      ]
    : null;
  return (
    <div className="mx-auto max-w-7xl px-4 pt-12 md:px-6 lg:px-8">
      <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-line bg-line lg:grid-cols-4">
        {(stats ?? Array.from({ length: 4 }, () => null)).map((st, i) => (
          <div key={i} className="bg-surface p-5">
            {st ? (
              <>
                <dt className="text-sm text-muted">{st.label}</dt>
                <dd className="num mt-1.5 text-2xl font-medium tracking-tight text-ink">{st.value}</dd>
                <dd className={`mt-1 text-xs ${st.ok ? "text-muted" : "text-bad"}`}>{st.note}</dd>
              </>
            ) : (
              <>
                <Skeleton className="h-4 w-24" />
                <Skeleton className="mt-3 h-7 w-20" />
                <Skeleton className="mt-2 h-3 w-32" />
              </>
            )}
          </div>
        ))}
      </dl>
    </div>
  );
}
