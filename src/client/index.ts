import type { ActionArgs, ActionResult, CloakActions, CloakResponse } from "../core/types";

export type { ActionArgs, ActionResult, CloakActions, CloakRequest, CloakResponse } from "../core/types";

export class CloakError extends Error {
  constructor(message: string, public status: number) {
    super(message);
    this.name = "CloakError";
  }
}

export interface CloakClientOptions {
  /** URL of your proxy endpoint. Default "/api/cloak". */
  endpoint?: string;
  /** Extra headers sent with every call (for example an auth token). */
  headers?: Record<string, string> | (() => Record<string, string>);
  /** fetch implementation. Defaults to global fetch. */
  fetch?: typeof fetch;
}

export interface CloakClient<T extends CloakActions> {
  <K extends keyof T & string>(action: K, args?: ActionArgs<T[K]>, init?: { signal?: AbortSignal }): Promise<
    ActionResult<T[K]>
  >;
}

/**
 * Create a typed client. Pass your server's actions type for autocomplete:
 *
 * ```ts
 * import type { actions } from "./server/actions";
 * export const secureFetch = createCloakClient<typeof actions>();
 * ```
 */
export function createCloakClient<T extends CloakActions = CloakActions>(
  opts: CloakClientOptions = {},
): CloakClient<T> {
  const endpoint = opts.endpoint ?? "/api/cloak";
  return (async (action: string, args?: unknown, init?: { signal?: AbortSignal }) => {
    const f = opts.fetch ?? fetch;
    const extra = typeof opts.headers === "function" ? opts.headers() : opts.headers;
    const res = await f(endpoint, {
      method: "POST",
      headers: { "content-type": "application/json", ...extra },
      body: JSON.stringify({ action, args }),
      credentials: "same-origin",
      signal: init?.signal,
    });
    let json: CloakResponse;
    try {
      json = await res.json();
    } catch {
      throw new CloakError(`Bad response (${res.status})`, res.status);
    }
    if (!json.ok) throw new CloakError(json.error, res.status);
    return json.data;
  }) as CloakClient<T>;
}

/** Untyped default client pointing at /api/cloak. */
export const secureFetch = createCloakClient();
