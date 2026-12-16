export const KUSD = 1e7;

const whole = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });

/** Token units (7 decimals) to "100,000". */
export const kusd = (units: number) => whole.format(units / KUSD);
export const kusdCompact = (units: number) => compact.format(units / KUSD);
export const pct = (part: number, total: number) => (total ? (part / total) * 100 : 0);

export const short = (s: string, head = 4, tail = 4) => (s.length > head + tail + 1 ? `${s.slice(0, head)}…${s.slice(-tail)}` : s);

export const explorer = {
  tx: (h: string) => `https://stellar.expert/explorer/testnet/tx/${h}`,
  contract: (c: string) => `https://stellar.expert/explorer/testnet/contract/${c}`,
  account: (a: string) => `https://stellar.expert/explorer/testnet/account/${a}`,
};

const rtf = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
export function ago(date: string | number | Date) {
  const s = (new Date(date).getTime() - Date.now()) / 1000;
  const abs = Math.abs(s);
  if (abs < 60) return rtf.format(Math.round(s), "second");
  if (abs < 3600) return rtf.format(Math.round(s / 60), "minute");
  if (abs < 86400) return rtf.format(Math.round(s / 3600), "hour");
  return rtf.format(Math.round(s / 86400), "day");
}

export function duration(secs: number) {
  if (secs < 60) return `${secs}s`;
  if (secs < 3600) return `${Math.round(secs / 60)} min`;
  return `${+(secs / 3600).toFixed(1)} h`;
}

/** Map vault/engine error names to plain words. */
export function plainError(e: string) {
  const m = e.match(/VarAboveLimit \{ var_bps: (\d+), max_var_bps: (\d+) \}/);
  if (m) return `Risk ${m[1]} bps is above the ${m[2]} bps limit`;
  if (e.startsWith("MoveTooLarge")) return "Larger than one move may be";
  if (e === "InsufficientIdle") return "More than the idle balance";
  if (e.startsWith("BelowReserve")) return "That would invest money set aside for bills";
  if (e === "BadTarget") return "Not a target of this vault";
  if (e === "BadAmount") return "Amount must be positive";
  return e;
}
