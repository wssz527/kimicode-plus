import { useCallback, useEffect, useState } from "react";
import type { NativeBootstrap, NativeHost } from "../native";
import { errorText } from "./workbench/pieces";
import { ErrorNotice } from "./ui";
import { errorRecovery } from "../lib/useResource";

export function PageError({ error }: { error: unknown }) {
  if (!error) return null;
  return <ErrorNotice message={error instanceof Error ? error.message : String(error)} recovery={errorRecovery(error)} />;
}

export function useNativeBootstrap(host: NativeHost) {
  const [boot, setBoot] = useState<NativeBootstrap | null>(null);
  const [error, setError] = useState("");
  const reload = useCallback(async () => {
    setError("");
    try {
      const active = host.activeSession();
      setBoot(await host.request<NativeBootstrap>("bootstrap", active ? { sourceSessionId: active } : {}));
    } catch (cause) {
      setError(errorText(cause));
    }
  }, [host]);
  useEffect(() => { void reload(); }, [reload]);
  return { boot, error, reload };
}
