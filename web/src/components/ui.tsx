import { Check, Copy, ExternalLink as ExternalIcon, LoaderCircle } from "lucide-react";
import { useState, type ButtonHTMLAttributes, type ReactNode } from "react";

type Variant = "primary" | "secondary" | "ghost" | "danger";

const variants: Record<Variant, string> = {
  primary:
    "bg-ink text-bg hover:bg-ink/90 disabled:bg-ink/40 shadow-card",
  secondary:
    "bg-surface text-ink border border-line-strong hover:border-ink/40 hover:bg-surface-2 disabled:text-muted",
  ghost: "text-ink-2 hover:text-ink hover:bg-surface-2 disabled:text-muted",
  danger: "bg-surface text-bad border border-bad/40 hover:bg-bad-soft disabled:opacity-50",
};

export function Button({
  variant = "primary",
  loading = false,
  className = "",
  children,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; loading?: boolean }) {
  return (
    <button
      {...props}
      disabled={props.disabled || loading}
      aria-busy={loading || undefined}
      className={`inline-flex min-h-10 items-center justify-center gap-2 rounded-lg px-4 text-sm font-medium transition-[background-color,border-color,color,transform] duration-100 ease-out active:scale-[0.98] disabled:cursor-not-allowed disabled:active:scale-100 ${variants[variant]} ${className}`}
    >
      {loading && <LoaderCircle className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />}
      {children}
    </button>
  );
}

export function Card({ children, className = "", as: As = "section", ...rest }: { children: ReactNode; className?: string; as?: "section" | "div" | "article"; id?: string; "aria-labelledby"?: string }) {
  return (
    <As {...rest} className={`rounded-2xl border border-line bg-surface shadow-card ${className}`}>
      {children}
    </As>
  );
}

export function Eyebrow({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <p className={`text-xs font-semibold uppercase tracking-[0.14em] text-brass-ink ${className}`}>{children}</p>;
}

export function SectionTitle({ id, eyebrow, title, children }: { id: string; eyebrow: string; title: string; children?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-col gap-2 md:mb-8">
      <Eyebrow>{eyebrow}</Eyebrow>
      <h2 id={id} className="font-display text-2xl font-medium tracking-tight text-ink md:text-3xl">
        {title}
      </h2>
      {children && <p className="max-w-prose text-[15px] leading-relaxed text-muted">{children}</p>}
    </div>
  );
}

type Tone = "neutral" | "ok" | "bad" | "brass";
const tones: Record<Tone, string> = {
  neutral: "bg-surface-2 text-ink-2 border-line",
  ok: "bg-ok-soft text-ok border-ok/25",
  bad: "bg-bad-soft text-bad border-bad/25",
  brass: "bg-brass-soft text-brass-ink border-brass/30",
};

export function Badge({ tone = "neutral", children, className = "" }: { tone?: Tone; children: ReactNode; className?: string }) {
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium whitespace-nowrap ${tones[tone]} ${className}`}>
      {children}
    </span>
  );
}

export function Skeleton({ className = "" }: { className?: string }) {
  return <div className={`shimmer rounded-md ${className}`} aria-hidden="true" />;
}

export function Link({ href, children, className = "" }: { href: string; children: ReactNode; className?: string }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className={`inline-flex items-center gap-1 underline decoration-line-strong underline-offset-4 transition-colors duration-100 hover:text-ink hover:decoration-brass ${className}`}
    >
      {children}
      <ExternalIcon className="size-3.5 shrink-0" aria-hidden="true" />
      <span className="sr-only">(opens in a new tab)</span>
    </a>
  );
}

export function Copy_({ value, label }: { value: string; label: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      onClick={() => {
        navigator.clipboard.writeText(value).then(() => {
          setDone(true);
          setTimeout(() => setDone(false), 1500);
        });
      }}
      className="inline-flex size-10 shrink-0 items-center justify-center rounded-md text-muted transition-colors duration-100 hover:bg-surface-2 hover:text-ink"
      aria-label={done ? `${label} copied` : `Copy ${label}`}
    >
      {done ? <Check className="size-4 text-ok" aria-hidden="true" /> : <Copy className="size-4" aria-hidden="true" />}
    </button>
  );
}
export { Copy_ as CopyButton };

export function Mono({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <span className={`font-mono text-[0.85em] ${className}`}>{children}</span>;
}
