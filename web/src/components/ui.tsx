import { Check, Copy, ExternalLink as ExternalIcon, LoaderCircle } from "lucide-react";
import { useState, type ButtonHTMLAttributes, type ReactNode } from "react";

type Variant = "primary" | "secondary" | "ghost" | "danger";

const variants: Record<Variant, string> = {
  primary: "bg-ink text-bg hover:bg-ink/85 disabled:bg-ink/40",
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
      className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-lg px-4 text-[15px] font-medium transition-[background-color,border-color,color,transform] duration-150 ease-out active:scale-[0.98] disabled:active:scale-100 ${variants[variant]} ${className}`}
    >
      {loading && <LoaderCircle className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />}
      {children}
    </button>
  );
}

export function Card({ children, className = "", as: As = "section", ...rest }: { children: ReactNode; className?: string; as?: "section" | "div" | "article"; id?: string; "aria-labelledby"?: string }) {
  return (
    <As {...rest} className={`rounded-xl border border-line bg-surface ${className}`}>
      {children}
    </As>
  );
}

export function SectionTitle({ id, title, children }: { id: string; title: ReactNode; children?: ReactNode }) {
  return (
    <div className="mb-8 flex flex-col gap-3 md:mb-10">
      <h2 id={id} className="max-w-3xl text-[1.75rem] leading-[1.15] font-semibold tracking-[-0.02em] text-ink md:text-[2.25rem]">
        {title}
      </h2>
      {children && <p className="max-w-[62ch] text-[17px] leading-relaxed text-ink-2">{children}</p>}
    </div>
  );
}

type Tone = "neutral" | "ok" | "bad" | "brass";
const tones: Record<Tone, string> = {
  neutral: "bg-surface-2 text-ink-2 border-line",
  ok: "bg-ok-soft text-ok border-ok/25",
  bad: "bg-bad-soft text-bad border-bad/25",
  brass: "bg-surface-2 text-ink border-line-strong",
};

export function Badge({ tone = "neutral", children, className = "" }: { tone?: Tone; children: ReactNode; className?: string }) {
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[13px] font-medium whitespace-nowrap ${tones[tone]} ${className}`}>
      {children}
    </span>
  );
}

export function Skeleton({ className = "" }: { className?: string }) {
  return <div className={`rounded-lg bg-line/70 ${className}`} aria-hidden="true" />;
}

export function Link({ href, children, className = "" }: { href: string; children: ReactNode; className?: string }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className={`inline-flex items-center gap-1 underline decoration-line-strong underline-offset-4 transition-colors duration-150 hover:text-ink hover:decoration-ink ${className}`}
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
      className="inline-flex size-11 shrink-0 items-center justify-center rounded-lg text-muted transition-colors duration-150 hover:bg-surface-2 hover:text-ink"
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
