import { createLimiter } from "../core/ratelimit";
import type { ActionArgs, ActionResult, CloakActions, CloakResponse, CloakServerOptions } from "../core/types";

/* ------------------------------------------------------------------ */
/* 1. Server Components: call actions directly, data lands in the HTML */
/* ------------------------------------------------------------------ */

export interface CloakServer<T extends CloakActions> {
  /**
   * Run an action on the server, for example inside a React Server Component.
   * No browser request is made: the result is rendered straight into the HTML.
   */
  call<K extends keyof T & string>(
    action: K,
    args?: ActionArgs<T[K]>,
    ctx?: { headers?: Headers; ip?: string },
  ): Promise<ActionResult<T[K]>>;
}

/**
 * ```ts
 * // lib/cloak.ts
 * import "server-only";
 * export const cloak = createCloakServer(actions);
 *
 * // app/page.tsx (Server Component)
 * const posts = await cloak.call("posts.list", { limit: 5 });
 * ```
 */
export function createCloakServer<T extends CloakActions>(actions: T): CloakServer<T> {
  return {
    async call(action, args, ctx) {
      if (!Object.prototype.hasOwnProperty.call(actions, action)) {
        throw new Error(`[cloakfetch] Unknown action "${action}"`);
      }
      return actions[action](args, { headers: ctx?.headers ?? new Headers(), ip: ctx?.ip });
    },
  };
}

/* ------------------------------------------------------------------ */
/* 2. Server Actions: interactive calls with no /api URL               */
/* ------------------------------------------------------------------ */

/** Options for server-action handlers. `allowedOrigins` and `maxBodyBytes` are handled by Next.js itself. */
export type CloakActionOptions<T extends CloakActions> = Pick<
  CloakServerOptions<T>,
  "actions" | "codec" | "rateLimit" | "onError" | "exposeErrors"
>;

export type CloakActionHandler = (payload: unknown, headers?: Headers) => Promise<CloakResponse | string>;

/**
 * Create the body of a Next.js Server Action. Wrap it in your own "use server" file:
 *
 * ```ts
 * // app/cloak-action.ts
 * "use server";
 * import { headers } from "next/headers";
 * import { createCloakActionHandler } from "cloakfetch/next";
 * import { actions } from "@/lib/actions";
 *
 * const handle = createCloakActionHandler({ actions });
 * export async function cloakAction(payload: unknown) {
 *   return handle(payload, await headers());
 * }
 * ```
 */
export function createCloakActionHandler<T extends CloakActions>(opts: CloakActionOptions<T>): CloakActionHandler {
  const limiter = opts.rateLimit ? createLimiter(opts.rateLimit) : undefined;
  const codec = opts.codec;
  const out = (r: CloakResponse) => (codec ? codec.encode(JSON.stringify(r)) : r);
  const fail = (error: string) => out({ ok: false, error });

  return async (payload, headers = new Headers()) => {
    if (limiter && !limiter({ headers }).ok) return fail("Too many requests");

    let req: unknown = payload;
    if (codec) {
      if (typeof payload !== "string") return fail("Invalid request");
      try {
        req = JSON.parse(codec.decode(payload));
      } catch {
        return fail("Invalid request");
      }
    }
    if (!req || typeof req !== "object" || typeof (req as any).action !== "string") return fail("Missing action");
    const { action, args } = req as { action: string; args?: unknown };
    if (!Object.prototype.hasOwnProperty.call(opts.actions, action)) return fail("Unknown action");

    try {
      const data = await opts.actions[action](args, { headers });
      return out({ ok: true, data: data === undefined ? null : data });
    } catch (err) {
      (opts.onError ?? ((e, a) => console.error(`[cloakfetch] action "${a}" failed:`, e)))(err, action);
      return fail(opts.exposeErrors && err instanceof Error ? err.message : "Request failed");
    }
  };
}
