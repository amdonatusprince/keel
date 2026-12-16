// Signing for admin actions and for submitting a proven move from your own
// account. Watching the vault needs neither.
//
// Two ways to sign:
// - Freighter, the browser wallet, anywhere.
// - A local key: when the app runs on your own machine, the server can sign
//   with your Stellar CLI identities (for example the key that deployed the
//   vault). The secret stays in the server process; the page never sees it.
import { getAddress, isConnected, requestAccess, signTransaction } from "@stellar/freighter-api";
import { useCallback, useEffect, useState } from "react";

export type LocalKey = { name: string; address: string };
export type WalletKind = "freighter" | "local";

const STORE = "melo-wallet";

async function localKeys(): Promise<LocalKey[]> {
  const r = await fetch("/api/local/keys");
  if (!r.ok) return [];
  return r.json();
}

export function useWallet() {
  const [address, setAddress] = useState<string | null>(null);
  const [kind, setKind] = useState<WalletKind | null>(null);
  const [localName, setLocalName] = useState<string | null>(null);
  const [locals, setLocals] = useState<LocalKey[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    // Local keys are offered only when the server allows them (this machine).
    localKeys()
      .then((keys) => {
        setLocals(keys);
        const saved = JSON.parse(localStorage.getItem(STORE) ?? "null") as { kind: WalletKind; name?: string } | null;
        const key = saved?.kind === "local" && keys.find((k) => k.name === saved.name);
        if (key) {
          setKind("local");
          setLocalName(key.name);
          setAddress(key.address);
        }
      })
      .catch(() => {});
    const saved = JSON.parse(localStorage.getItem(STORE) ?? "null") as { kind: WalletKind } | null;
    if (saved?.kind === "freighter") {
      getAddress()
        .then((r) => {
          if (r.address) {
            setKind("freighter");
            setAddress(r.address);
          }
        })
        .catch(() => {});
    }
  }, []);

  const connectFreighter = useCallback(async () => {
    setError(null);
    setBusy(true);
    try {
      const has = await isConnected();
      if (!has.isConnected) {
        setError("Install the Freighter extension to connect a wallet.");
        return;
      }
      const r = await requestAccess();
      if (r.error) throw new Error(r.error.message);
      setKind("freighter");
      setLocalName(null);
      setAddress(r.address);
      localStorage.setItem(STORE, JSON.stringify({ kind: "freighter" }));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }, []);

  const connectLocal = useCallback((key: LocalKey) => {
    setError(null);
    setKind("local");
    setLocalName(key.name);
    setAddress(key.address);
    localStorage.setItem(STORE, JSON.stringify({ kind: "local", name: key.name }));
  }, []);

  const disconnect = useCallback(() => {
    setAddress(null);
    setKind(null);
    setLocalName(null);
    localStorage.removeItem(STORE);
  }, []);

  const sign = useCallback(
    async (xdr: string, networkPassphrase: string) => {
      if (!address) throw new Error("Connect a wallet first");
      if (kind === "local") {
        const r = await fetch("/api/local/sign", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ name: localName, xdr }),
        });
        const j = await r.json();
        if (!r.ok) throw new Error(j.error ?? "The local key could not sign");
        return j.signedXdr as string;
      }
      const r = await signTransaction(xdr, { networkPassphrase, address });
      if (r.error) throw new Error(r.error.message);
      return r.signedTxXdr;
    },
    [address, kind, localName],
  );

  return { address, kind, localName, locals, error, busy, connectFreighter, connectLocal, disconnect, sign };
}

export type Wallet = ReturnType<typeof useWallet>;
