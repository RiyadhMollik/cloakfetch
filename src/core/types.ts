/** Shape of the single request the browser sends to the proxy endpoint. */
export interface CloakRequest {
  action: string;
  args?: unknown;
}

/** Shape of the proxy's response. */
export type CloakResponse<T = unknown> =
  | { ok: true; data: T }
  | { ok: false; error: string };

import type { CloakCodec } from "./codec";
import type { RateLimitOptions } from "./ratelimit";

/** Per-request context passed to every action. */
export interface CloakContext {
  /** Incoming request headers (lower-cased names). */
  headers: Headers;
  /** Client IP when the adapter knows it. */
  ip?: string;
}

/** Validator with a zod-compatible `parse` (throws on bad input, returns the typed value). */
export interface CloakSchema<T = any> {
  parse(input: unknown): T;
}

/** A server-side action: receives the client's args, calls the real API, returns data. */
export type CloakAction<A = any, R = any> = (args: A, ctx: CloakContext) => R | Promise<R>;

/** Action with input validation and its own authorization check. */
export interface CloakActionDef<A = any, R = any> {
  /** Validate and narrow `args` before the handler runs. Failure returns 400. */
  input?: CloakSchema<A>;
  /** Return false to reject with 403. Runs after validation, so it sees typed args. */
  authorize?: (ctx: CloakContext, args: A) => boolean | Promise<boolean>;
  handler: CloakAction<A, R>;
}

export type CloakActionEntry = CloakAction | CloakActionDef;
export type CloakActions = Record<string, CloakActionEntry>;

/** Header every browser call must carry. Cross-site pages cannot set it without a CORS preflight. */
export const CLOAK_HEADER = "x-cloak";

export interface CloakServerOptions<T extends CloakActions = CloakActions> {
  /** Map of action name to server-side implementation. */
  actions: T;
  /**
   * Allowed browser origins. A request whose Origin is not listed gets 403.
   * Default: the Origin must match the request Host (same-origin only).
   * Requests without an Origin header (server-to-server) are still checked for the x-cloak header.
   */
  allowedOrigins?: string[];
  /**
   * Require the `x-cloak: 1` header (sent by the bundled client). Default true.
   * This blocks cross-site form posts and `text/plain` CSRF.
   */
  requireCustomHeader?: boolean;
  /**
   * Runs before every action. Return false to reject with 403, for example to require a session.
   * Per-action `authorize` runs after this.
   */
  authorize?: (ctx: CloakContext & { action: string }) => boolean | Promise<boolean>;
  /** Max accepted request body size in bytes. Default 100 KB. */
  maxBodyBytes?: number;
  /** Called when an action throws. Return value is ignored. Defaults to console.error. */
  onError?: (error: unknown, action: string) => void;
  /** Send the thrown error's message to the client. Default false (sends a generic message). */
  exposeErrors?: boolean;
  /** Encode request and response bodies. Must match the client's codec. */
  codec?: CloakCodec;
  /** Basic in-memory rate limit. */
  rateLimit?: RateLimitOptions;
}

/** Helper that infers action types for the typed client. */
export function defineActions<T extends CloakActions>(actions: T): T {
  return actions;
}

/** Args type of an action. */
export type ActionArgs<F> = F extends { handler: (args: infer A, ctx: CloakContext) => any }
  ? A
  : F extends (args: infer A, ctx: CloakContext) => any
    ? A
    : never;
/** Awaited result type of an action. */
export type ActionResult<F> = F extends { handler: (...a: any[]) => infer R }
  ? Awaited<R>
  : F extends (...a: any[]) => infer R
    ? Awaited<R>
    : never;
