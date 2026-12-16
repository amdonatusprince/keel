import { useCallback, useEffect, useState } from "react";
import { Bills, Cash } from "./components/Bills";
import { Mark } from "./components/Logo";
import { Overview } from "./components/Overview";
import { Activity, Footer, Governance, HowItWorks, Markets } from "./components/Sections";
import { TopBar } from "./components/TopBar";
import { Treasurer } from "./components/Treasurer";
import { Button } from "./components/ui";
import { api, type Decision, type VaultState } from "./lib/api";
import { useWallet } from "./lib/wallet";

function NotFound() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-xl flex-col justify-center px-4">
      <a href="/" className="text-navy" aria-label="Melo home">
        <Mark className="size-12" />
      </a>
      <h1 className="mt-8 text-4xl font-semibold tracking-[-0.03em] text-ink">This page ran aground</h1>
      <p className="mt-4 text-lg leading-relaxed text-ink-2">
        There’s nothing at <span className="seal">{window.location.pathname}</span>. The vault, the treasurer and
        every proven move are on the home page.
      </p>
      <a
        href="/"
        className="mt-8 inline-flex min-h-12 w-fit items-center rounded-lg bg-ink px-5 text-[15px] font-medium text-bg transition-colors duration-150 hover:bg-ink/85"
      >
        Back to the vault
      </a>
    </main>
  );
}

export default function App() {
  if (window.location.pathname !== "/" && window.location.pathname !== "/index.html") return <NotFound />;
  return <Dashboard />;
}

function Dashboard() {
  const wallet = useWallet();
  const [state, setState] = useState<VaultState | null>(null);
  const [decisions, setDecisions] = useState<Decision[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [snapBusy, setSnapBusy] = useState(false);
  const [snapError, setSnapError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const [s, d] = await Promise.all([api.state(), api.decisions()]);
      setState(s);
      setDecisions(d);
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);

  useEffect(() => {
    refresh();
    const t = window.setInterval(refresh, 20_000);
    return () => clearInterval(t);
  }, [refresh]);

  const isAdmin = !!state && wallet.address === state.contracts.admin;

  async function adminCall(kind: string, extra: Record<string, unknown> = {}) {
    const { xdr, networkPassphrase } = await api.adminPrepare(kind, wallet.address!, extra);
    const signed = await wallet.sign(xdr, networkPassphrase);
    return (await api.submit(signed)).hash;
  }

  async function snapshot() {
    setSnapBusy(true);
    setSnapError(null);
    try {
      await api.snapshot();
      await refresh();
    } catch (e) {
      setSnapError((e as Error).message);
    } finally {
      setSnapBusy(false);
    }
  }

  return (
    <div className="min-h-dvh">
      <a href="#treasurer" className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-md focus:bg-ink focus:px-3 focus:py-2 focus:text-bg">
        Skip to the treasurer
      </a>
      <TopBar wallet={wallet} isAdmin={isAdmin} live={!!state && !error} />
      {error && (
        <div role="alert" className="border-b border-bad/30 bg-bad-soft">
          <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-3 px-4 py-3 text-sm text-bad md:px-6 lg:px-8">
            <span>
              Couldn’t reach the Melo server: {error}. {state ? "Showing the last data received." : ""}
            </span>
            <Button variant="secondary" onClick={refresh}>
              Retry
            </Button>
          </div>
        </div>
      )}
      <main>
        <Overview s={state} />
        <Cash s={state} onChanged={refresh} />
        <Bills s={state} onChanged={refresh} />
        <Treasurer s={state} wallet={wallet} onChanged={refresh} />
        <Markets s={state} onSnapshot={snapshot} snapBusy={snapBusy} snapError={snapError} />
        <Activity s={state} decisions={decisions} />
        <Governance s={state} wallet={wallet} isAdmin={isAdmin} onChanged={refresh} adminCall={adminCall} />
        <HowItWorks />
      </main>
      <Footer s={state} />
    </div>
  );
}
