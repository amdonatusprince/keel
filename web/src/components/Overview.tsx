import { ArrowRight } from "lucide-react";
import type { VaultState } from "../lib/api";
import { ago, duration, explorer, kusd, pct } from "../lib/format";
import { Badge, Card, Skeleton } from "./ui";

// Allocation: idle is quiet slate; the two targets are the logo's navy and brass.
const SEG = ["bg-navy", "bg-brass"];

export function Overview({ s }: { s: VaultState | null }) {
  const last = s?.executions.at(-1);
  return (
    <section id="overview" aria-labelledby="overview-title">
      <div className="mx-auto grid max-w-7xl grid-cols-[minmax(0,1fr)] gap-12 px-4 pt-14 pb-16 md:px-6 md:pt-20 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] lg:gap-16 lg:px-8 lg:pt-24">
        <div className="flex flex-col justify-center">
          <h1
            id="overview-title"
            className="text-[2.5rem] leading-[1.05] font-semibold tracking-[-0.035em] text-ink md:text-[3.25rem] lg:text-[3.75rem]"
          >
            Pays the bills. Invests the rest. A <span className="seal">proof</span> keeps it honest.
          </h1>
          <p className="mt-6 max-w-[34rem] text-lg leading-relaxed text-ink-2">
            Melo is an AI treasury that pays bills, forecasts cash and invests idle funds inside rules the company
            owns. The vault on Stellar pays only approved vendors within budget, keeps bill money back, and invests
            only with a zero-knowledge proof that risk stays inside your limit. If the AI is fooled, nothing moves.
          </p>
          <div className="mt-9 flex flex-wrap items-center gap-x-6 gap-y-3">
            <a
              href="#bills"
              className="inline-flex min-h-12 items-center gap-2 rounded-lg bg-ink px-5 text-[15px] font-medium text-bg transition-[background-color,transform] duration-150 ease-out hover:bg-ink/85 active:scale-[0.98]"
            >
              Hand the treasurer an invoice <ArrowRight className="size-4" aria-hidden="true" />
            </a>
            {last && (
              <a
                href={explorer.tx(last.txHash)}
                target="_blank"
                rel="noreferrer"
                className="text-[15px] text-ink-2 underline decoration-line-strong underline-offset-4 transition-colors duration-150 hover:text-ink hover:decoration-ink"
              >
                See the last proven move on Stellar Expert
                <span className="sr-only"> (opens in a new tab)</span>
              </a>
            )}
          </div>
          <p className="mt-10 max-w-[34rem] text-[15px] leading-relaxed text-muted">
            Proofs come from RISC Zero and are checked on-chain by a Groth16 verifier. Prices come from the Reflector
            oracle. Running on Stellar testnet.
          </p>
        </div>

        <VaultCard s={s} />
      </div>
      <StatRow s={s} />
    </section>
  );
}

function VaultCard({ s }: { s: VaultState | null }) {
  if (!s) {
    return (
      <Card className="p-6 md:p-8" aria-labelledby="vault-loading">
        <span id="vault-loading" className="sr-only">Loading the vault from Stellar</span>
        <Skeleton className="h-4 w-28" />
        <Skeleton className="mt-4 h-12 w-64" />
        <Skeleton className="mt-8 h-3 w-full" />
        <div className="mt-6 space-y-3">
          <Skeleton className="h-11 w-full" />
          <Skeleton className="h-11 w-full" />
          <Skeleton className="h-11 w-full" />
        </div>
      </Card>
    );
  }
  const rows = [
    ...s.targets.map((t, i) => ({ key: t.address, label: t.label, sub: `Follows ${t.asset}`, value: t.position, dot: SEG[i % 2] })),
    {
      key: "reserve",
      label: "Kept for bills",
      sub: "This month’s vendor budgets",
      value: Math.min(s.reserve, s.idle),
      dot: "bg-line-strong",
    },
    {
      key: "idle",
      label: "Spare in the vault",
      sub: "Can be invested with a proof",
      value: Math.max(s.idle - s.reserve, 0),
      dot: "bg-slate",
    },
  ];
  return (
    <Card className="self-center p-6 md:p-8" aria-labelledby="vault-title">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 id="vault-title" className="text-[15px] text-muted">
            Vault value
          </h2>
          <p className="mt-1 flex items-baseline gap-2">
            <span className="num text-[2.75rem] sm:text-[3.25rem] leading-none font-semibold tracking-[-0.03em] text-ink">{kusd(s.total)}</span>
            <span className="text-[15px] font-medium text-muted">KUSD</span>
          </p>
        </div>
        {s.paused ? <Badge tone="bad">Paused</Badge> : <Badge tone="ok">Active</Badge>}
      </div>

      <div
        className="mt-7 flex h-3 w-full overflow-hidden rounded-full bg-slate"
        role="img"
        aria-label={rows.map((r) => `${r.label} ${pct(r.value, s.total).toFixed(0)}%`).join(", ")}
      >
        {s.targets.map((t, i) => (
          <div key={t.address} className={`${SEG[i % 2]} h-full`} style={{ width: `${pct(t.position, s.total)}%` }} />
        ))}
      </div>

      <table className="mt-5 w-full text-left">
        <caption className="sr-only">Where the vault’s funds are</caption>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key} className="border-b border-line last:border-b-0">
              <th scope="row" className="py-3 pr-3 font-normal">
                <span className="flex items-center gap-3">
                  <span className={`size-2.5 shrink-0 rounded-full ${r.dot}`} aria-hidden="true" />
                  <span>
                    <span className="block text-base font-medium text-ink">{r.label}</span>
                    <span className="block text-sm text-muted">{r.sub}</span>
                  </span>
                </span>
              </th>
              <td className="num py-3 text-right align-middle">
                <span className="block text-base font-medium text-ink">{kusd(r.value)}</span>
                <span className="block text-sm text-muted">{pct(r.value, s.total).toFixed(1)}%</span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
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
    <div className="mt-6 rounded-lg bg-surface-2 p-4">
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-base font-medium text-ink">Risk right now</p>
        <p className="num text-base text-ink-2">
          {value === null ? (
            "Unavailable"
          ) : (
            <>
              <span className={`font-semibold ${over ? "text-bad" : "text-ink"}`}>{value} bps</span> of a {limit} bps limit
            </>
          )}
        </p>
      </div>
      <div className="relative mt-4 h-2 rounded-full bg-line" aria-hidden="true">
        <div className={`absolute inset-y-0 left-0 rounded-full ${over ? "bg-bad" : "bg-ink"}`} style={{ width: `${((value ?? 0) / scale) * 100}%` }} />
        <div className="absolute -top-1.5 -bottom-1.5 w-[3px] rounded-full bg-brass" style={{ left: `calc(${(limit / scale) * 100}% - 1.5px)` }} />
      </div>
      <p className="mt-4 text-sm leading-relaxed text-muted">
        The most the vault could lose in one {duration(s.policy.snapshotIntervalSecs)} period, in 19 periods out of
        20, measured on {s.snapshots} on-chain price rounds. The brass mark is the limit; no move may cross it.
      </p>
    </div>
  );
}

function StatRow({ s }: { s: VaultState | null }) {
  const last = s?.executions.at(-1);
  const readyAt = last ? new Date(last.closedAt).getTime() + (s?.policy.cooldownSecs ?? 0) * 1000 : 0;
  const stats = s
    ? [
        { label: "Price history", value: `${s.snapshots} rounds`, note: s.headVerified ? "Matches the hash stored on-chain" : "Does not match the on-chain hash", ok: s.headVerified },
        { label: "Proven moves", value: String(s.executions.length), note: last ? `Last one ${ago(last.closedAt)}` : "None yet", ok: true },
        { label: "Largest single move", value: `${kusd((s.total * s.policy.maxMoveBps) / 10_000)} KUSD`, note: `${s.policy.maxMoveBps / 100}% of the vault`, ok: true },
        {
          label: "Next move",
          value: s.paused ? "Paused" : Date.now() >= readyAt ? "Allowed now" : `In ${duration(Math.ceil((readyAt - Date.now()) / 1000))}`,
          note: `At least ${duration(s.policy.cooldownSecs)} between moves`,
          ok: !s.paused,
        },
      ]
    : null;
  return (
    <div className="mx-auto max-w-7xl px-4 md:px-6 lg:px-8">
      <dl className="grid grid-cols-1 gap-px overflow-hidden rounded-xl border border-line bg-line sm:grid-cols-2 lg:grid-cols-4">
        {(stats ?? Array.from({ length: 4 }, () => null)).map((st, i) => (
          <div key={i} className="bg-surface px-5 py-5">
            {st ? (
              <>
                <dt className="text-[15px] text-muted">{st.label}</dt>
                <dd className="num mt-1 text-2xl font-semibold tracking-[-0.02em] text-ink">{st.value}</dd>
                <dd className={`mt-1 text-sm ${st.ok ? "text-muted" : "text-bad"}`}>{st.note}</dd>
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
