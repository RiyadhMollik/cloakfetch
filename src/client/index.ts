import type { CloakCodec } from "../core/codec";
import { CLOAK_HEADER } from "../core/types";
import type { ActionArgs, ActionResult, CloakActions, CloakResponse } from "../core/types";

export { obfuscate, secureCodec } from "../core/codec";
export type { CloakCodec } from "../core/codec";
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
  /** Encode request and response bodies. Must match the server's codec. */
  codec?: CloakCodec;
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
    const plain = JSON.stringify({ action, args });
    const res = await f(endpoint, {
      method: "POST",
      headers: { "content-type": opts.codec ? "text/plain" : "application/json", ...extra, [CLOAK_HEADER]: "1" },
      body: opts.codec ? await opts.codec.encode(plain) : plain,
      credentials: "same-origin",
      signal: init?.signal,
    });
    let json: CloakResponse;
    try {
      const text = await res.text();
      json = JSON.parse(opts.codec ? await opts.codec.decode(text) : text);
    } catch {
      throw new CloakError(`Bad response (${res.status})`, res.status);
    }
    if (!json.ok) throw new CloakError(json.error, res.status);
    return json.data;
  }) as CloakClient<T>;
}

/** Untyped default client pointing at /api/cloak. */
export const secureFetch = createCloakClient();

/**
 * Typed client that calls a Next.js Server Action instead of /api/cloak.
 * The Network tab shows a POST to the current page URL only, with no API path.
 *
 * ```ts
 * "use client";
 * import { cloakAction } from "@/app/cloak-action";
 * const secureAction = createCloakActionClient<typeof actions>(cloakAction);
 * const posts = await secureAction("posts.list", { limit: 5 });
 * ```
 */
export function createCloakActionClient<T extends CloakActions = CloakActions>(
  serverAction: (payload: any) => Promise<unknown>,
  opts: { codec?: CloakCodec } = {},
): CloakClient<T> {
  return (async (action: string, args?: unknown) => {
    const req = { action, args };
    const raw = await serverAction(opts.codec ? await opts.codec.encode(JSON.stringify(req)) : req);
    let res: CloakResponse;
    try {
      res = (opts.codec ? JSON.parse(await opts.codec.decode(String(raw))) : raw) as CloakResponse;
    } catch {
      throw new CloakError("Bad response", 0);
    }
    if (!res || !res.ok) throw new CloakError(res?.ok === false ? res.error : "Bad response", 0);
    return res.data;
  }) as CloakClient<T>;
}
