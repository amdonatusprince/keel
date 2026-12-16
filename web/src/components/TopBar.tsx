import { KeyRound, LogOut, Moon, Sun, Wallet } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { Wallet as WalletState } from "../lib/wallet";
import { short } from "../lib/format";
import { Wordmark } from "./Logo";
import { Button } from "./ui";

type Props = {
  wallet: WalletState;
  isAdmin: boolean;
  live: boolean;
};

const links = [
  ["Overview", "#overview"],
  ["Cash", "#cash"],
  ["Bills", "#bills"],
  ["Invest", "#treasurer"],
  ["Activity", "#activity"],
  ["Governance", "#governance"],
];

export function TopBar({ wallet, isAdmin, live }: Props) {
  const [dark, setDark] = useState(() => document.documentElement.classList.contains("dark"));
  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
    localStorage.setItem("melo-theme", dark ? "dark" : "light");
  }, [dark]);

  return (
    <header className="sticky top-0 z-30 border-b border-line bg-bg/85 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-7xl items-center gap-6 px-4 md:px-6 lg:px-8">
        <a href="#overview" className="flex shrink-0 items-center rounded-md text-navy" aria-label="Melo home">
          <Wordmark className="h-[22px] w-auto" />
        </a>
        <nav aria-label="Sections" className="hidden items-center gap-1 md:flex">
          {links.map(([label, href]) => (
            <a
              key={href}
              href={href}
              className="inline-flex min-h-11 items-center rounded-lg px-3 text-[15px] text-ink-2 transition-colors duration-150 hover:bg-surface-2 hover:text-ink"
            >
              {label}
            </a>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-2">
          <span className="hidden items-center gap-2 text-sm text-ink-2 sm:inline-flex">
            <span className={`size-2 rounded-full ${live ? "bg-ok" : "bg-line-strong"}`} aria-hidden="true" />
            {live ? "Live on testnet" : "Connecting to testnet"}
          </span>
          <button
            type="button"
            onClick={() => setDark((d) => !d)}
            className="inline-flex size-11 items-center justify-center rounded-lg text-ink-2 transition-colors duration-150 hover:bg-surface-2 hover:text-ink"
            aria-label={dark ? "Switch to light theme" : "Switch to dark theme"}
          >
            {dark ? <Sun className="size-[18px]" aria-hidden="true" /> : <Moon className="size-[18px]" aria-hidden="true" />}
          </button>
          {wallet.address ? (
            <div className="flex items-center gap-1 rounded-lg border border-line bg-surface pl-3">
              {wallet.kind === "local" && (
                <span className="flex items-center gap-1 text-[13px] text-muted" title="Signs with a Stellar CLI key on this machine">
                  <KeyRound className="size-3.5" aria-hidden="true" /> {wallet.localName}
                </span>
              )}
              <span className="font-mono text-[13px] text-ink-2">{short(wallet.address)}</span>
              {isAdmin && <span className="text-[13px] font-semibold text-ink">Admin</span>}
              <button
                type="button"
                onClick={wallet.disconnect}
                className="inline-flex size-11 items-center justify-center rounded-lg text-muted transition-colors duration-150 hover:text-ink"
                aria-label="Disconnect wallet"
              >
                <LogOut className="size-4" aria-hidden="true" />
              </button>
            </div>
          ) : (
            <ConnectMenu wallet={wallet} />
          )}
        </div>
      </div>
      {wallet.error && (
        <p role="alert" className="border-t border-line bg-bad-soft px-4 py-2 text-center text-sm text-bad">
          {wallet.error}{" "}
          <a className="underline underline-offset-4" href="https://www.freighter.app" target="_blank" rel="noreferrer">
            Get Freighter
          </a>
        </p>
      )}
    </header>
  );
}

/** Freighter, or (when the app runs on this machine) a Stellar CLI key. */
function ConnectMenu({ wallet }: { wallet: WalletState }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);

  // Without local keys there is nothing to choose: go straight to Freighter.
  const onClick = wallet.locals.length ? () => setOpen((o) => !o) : wallet.connectFreighter;
  const item =
    "flex min-h-11 w-full items-center gap-3 rounded-lg px-3 py-2 text-left transition-colors duration-150 hover:bg-surface-2";

  return (
    <div className="relative" ref={ref}>
      <Button
        variant="secondary"
        onClick={onClick}
        loading={wallet.busy}
        aria-haspopup={wallet.locals.length ? "menu" : undefined}
        aria-expanded={wallet.locals.length ? open : undefined}
        title="Only needed for admin actions and submitting from your own account"
      >
        <Wallet className="size-4" aria-hidden="true" />
        <span className="hidden sm:inline">Connect wallet</span>
        <span className="sm:hidden">Connect</span>
      </Button>
      {open && (
        <div role="menu" className="absolute right-0 z-40 mt-2 w-80 rounded-xl border border-line bg-surface p-2">
          <button
            type="button"
            role="menuitem"
            className={item}
            onClick={() => {
              setOpen(false);
              wallet.connectFreighter();
            }}
          >
            <Wallet className="size-[18px] shrink-0 text-ink-2" aria-hidden="true" />
            <span>
              <span className="block text-[15px] font-medium text-ink">Freighter</span>
              <span className="block text-[13px] text-muted">Browser wallet, works anywhere</span>
            </span>
          </button>
          <p className="mt-2 border-t border-line px-3 pt-3 pb-1 text-[13px] text-muted">
            Keys on this machine. They sign on the server and never reach the page.
          </p>
          {wallet.locals.map((k) => (
            <button
              key={k.name}
              type="button"
              role="menuitem"
              className={item}
              onClick={() => {
                setOpen(false);
                wallet.connectLocal(k);
              }}
            >
              <KeyRound className="size-[18px] shrink-0 text-ink-2" aria-hidden="true" />
              <span className="min-w-0">
                <span className="block text-[15px] font-medium text-ink">{k.name}</span>
                <span className="block font-mono text-[13px] text-muted">{short(k.address)}</span>
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
