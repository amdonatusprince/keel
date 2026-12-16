import { LogOut, Moon, Sun, Wallet } from "lucide-react";
import { useEffect, useState } from "react";
import { short } from "../lib/format";
import { Wordmark } from "./Logo";
import { Button } from "./ui";

type Props = {
  wallet: { address: string | null; busy: boolean; error: string | null; connect: () => void; disconnect: () => void };
  isAdmin: boolean;
  live: boolean;
};

const links = [
  ["Overview", "#overview"],
  ["Treasurer", "#treasurer"],
  ["Activity", "#activity"],
  ["Governance", "#governance"],
];

export function TopBar({ wallet, isAdmin, live }: Props) {
  const [dark, setDark] = useState(() => document.documentElement.classList.contains("dark"));
  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
    localStorage.setItem("keel-theme", dark ? "dark" : "light");
  }, [dark]);

  return (
    <header className="sticky top-0 z-30 border-b border-line bg-bg/85 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-7xl items-center gap-6 px-4 md:px-6 lg:px-8">
        <a href="#overview" className="flex shrink-0 items-center rounded-md text-navy" aria-label="Keel home">
          <Wordmark className="h-[22px] w-auto" />
        </a>
        <nav aria-label="Sections" className="hidden items-center gap-1 md:flex">
          {links.map(([label, href]) => (
            <a
              key={href}
              href={href}
              className="rounded-md px-3 py-2 text-sm text-ink-2 transition-colors duration-100 hover:bg-surface-2 hover:text-ink"
            >
              {label}
            </a>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-2">
          <span className="hidden items-center gap-2 rounded-full border border-line bg-surface px-3 py-1 text-xs text-ink-2 sm:inline-flex">
            <span className={`size-1.5 rounded-full ${live ? "pulse-dot bg-ok" : "bg-slate"}`} aria-hidden="true" />
            Testnet {live ? "· live" : ""}
          </span>
          <button
            type="button"
            onClick={() => setDark((d) => !d)}
            className="inline-flex size-10 items-center justify-center rounded-lg text-ink-2 transition-colors duration-100 hover:bg-surface-2 hover:text-ink"
            aria-label={dark ? "Switch to light theme" : "Switch to dark theme"}
          >
            {dark ? <Sun className="size-[18px]" aria-hidden="true" /> : <Moon className="size-[18px]" aria-hidden="true" />}
          </button>
          {wallet.address ? (
            <div className="flex items-center gap-1 rounded-lg border border-line bg-surface pl-3">
              <span className="font-mono text-xs text-ink-2">{short(wallet.address)}</span>
              {isAdmin && <span className="rounded bg-brass-soft px-1.5 py-0.5 text-[11px] font-semibold text-brass-ink">Admin</span>}
              <button
                type="button"
                onClick={wallet.disconnect}
                className="inline-flex size-10 items-center justify-center rounded-lg text-muted transition-colors duration-100 hover:text-ink"
                aria-label="Disconnect wallet"
              >
                <LogOut className="size-4" aria-hidden="true" />
              </button>
            </div>
          ) : (
            <Button variant="secondary" onClick={wallet.connect} loading={wallet.busy} title="Only needed for admin actions">
              <Wallet className="size-4" aria-hidden="true" />
              <span className="hidden sm:inline">Connect wallet</span>
              <span className="sm:hidden">Connect</span>
            </Button>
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
