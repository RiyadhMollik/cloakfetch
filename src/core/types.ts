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

/** A server-side action: receives the client's args, calls the real API, returns data. */
export type CloakAction<A = any, R = any> = (args: A, ctx: CloakContext) => R | Promise<R>;

export type CloakActions = Record<string, CloakAction>;

export interface CloakServerOptions<T extends CloakActions = CloakActions> {
  /** Map of action name to server-side implementation. */
  actions: T;
  /**
   * If set, requests whose Origin header is not in this list are rejected with 403.
   * Requests without an Origin header (same-origin GETs, server-to-server) are allowed.
   */
  allowedOrigins?: string[];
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
export type ActionArgs<F> = F extends (args: infer A, ctx: CloakContext) => any ? A : never;
/** Awaited result type of an action. */
export type ActionResult<F> = F extends (...a: any[]) => infer R ? Awaited<R> : never;
