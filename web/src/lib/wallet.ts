// Freighter wallet: needed only to sign admin actions or to submit a proven
// move from your own account. Watching the vault needs no wallet.
import { getAddress, isConnected, requestAccess, signTransaction } from "@stellar/freighter-api";
import { useCallback, useEffect, useState } from "react";

export function useWallet() {
  const [address, setAddress] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    // Restore a previous connection silently.
    getAddress()
      .then((r) => r.address && setAddress(r.address))
      .catch(() => {});
  }, []);

  const connect = useCallback(async () => {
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
      setAddress(r.address);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }, []);

  const sign = useCallback(
    async (xdr: string, networkPassphrase: string) => {
      if (!address) throw new Error("Connect a wallet first");
      const r = await signTransaction(xdr, { networkPassphrase, address });
      if (r.error) throw new Error(r.error.message);
      return r.signedTxXdr;
    },
    [address],
  );

  return { address, error, busy, connect, disconnect: () => setAddress(null), sign };
}
