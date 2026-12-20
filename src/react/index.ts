import { useCallback, useEffect, useRef, useState } from "react";
import { secureFetch as defaultClient } from "../client/index";

export interface UseSecureQueryResult<R> {
  data: R | undefined;
  error: Error | undefined;
  loading: boolean;
  refetch: () => void;
}

export interface UseSecureQueryOptions {
  /** Skip the request while false. Default true. */
  enabled?: boolean;
  /** Client from createCloakClient. Defaults to the untyped /api/cloak client. */
  client?: (action: any, args?: any, init?: { signal?: AbortSignal }) => Promise<any>;
}

/** Run an action on mount and whenever `action` or `args` change. */
export function useSecureQuery<R = unknown>(
  action: string,
  args?: unknown,
  options: UseSecureQueryOptions = {},
): UseSecureQueryResult<R> {
  const { enabled = true, client = defaultClient } = options;
  const [data, setData] = useState<R>();
  const [error, setError] = useState<Error>();
  const [loading, setLoading] = useState(enabled);
  const [tick, setTick] = useState(0);
  const argsKey = JSON.stringify(args ?? null);
  const clientRef = useRef(client);
  clientRef.current = client;

  useEffect(() => {
    if (!enabled) {
      // A request cancelled by turning `enabled` off never reaches its finally, so clear loading here.
      setLoading(false);
      return;
    }
    const ctrl = new AbortController();
    setLoading(true);
    setError(undefined);
    clientRef
      .current(action, JSON.parse(argsKey), { signal: ctrl.signal })
      .then((d: R) => !ctrl.signal.aborted && setData(d))
      .catch((e: unknown) => {
        if (!ctrl.signal.aborted) setError(e instanceof Error ? e : new Error(String(e)));
      })
      .finally(() => !ctrl.signal.aborted && setLoading(false));
    return () => ctrl.abort();
  }, [action, argsKey, enabled, tick]);

  const refetch = useCallback(() => setTick((t) => t + 1), []);
  return { data, error, loading, refetch };
}
