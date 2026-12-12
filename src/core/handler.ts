import { createLimiter } from "./ratelimit";
import type { CloakActions, CloakResponse, CloakServerOptions } from "./types";

export interface CoreResult {
  status: number;
  /** Serialized response body (encoded when a codec is set). */
  body: string;
  contentType: string;
  headers?: Record<string, string>;
}

const DEFAULT_MAX_BODY = 100 * 1024;

export function maxBody(opts: CloakServerOptions): number {
  return opts.maxBodyBytes ?? DEFAULT_MAX_BODY;
}

export interface CloakRunner {
  (method: string, headers: Headers, rawBody: string, ip?: string): Promise<CoreResult>;
}

/** Framework-agnostic core: validates the request and runs the named action. */
export function createRunner<T extends CloakActions>(opts: CloakServerOptions<T>): CloakRunner {
  const limiter = opts.rateLimit ? createLimiter(opts.rateLimit) : undefined;
  const codec = opts.codec;

  const respond = (status: number, payload: CloakResponse, headers?: Record<string, string>): CoreResult => {
    const json = JSON.stringify(payload);
    return codec
      ? { status, body: codec.encode(json), contentType: "text/plain; charset=utf-8", headers }
      : { status, body: json, contentType: "application/json", headers };
  };
  const fail = (status: number, error: string, headers?: Record<string, string>) =>
    respond(status, { ok: false, error }, headers);

  return async (method, headers, rawBody, ip) => {
    if (method.toUpperCase() !== "POST") return fail(405, "Method not allowed");

    const origin = headers.get("origin");
    if (opts.allowedOrigins && origin && !opts.allowedOrigins.includes(origin)) {
      return fail(403, "Origin not allowed");
    }

    if (limiter) {
      const r = limiter({ headers, ip });
      if (!r.ok) return fail(429, "Too many requests", { "retry-after": String(r.retryAfter) });
    }

    if (rawBody.length > maxBody(opts)) return fail(413, "Request too large");

    let parsed: unknown;
    try {
      parsed = JSON.parse(codec ? codec.decode(rawBody) : rawBody);
    } catch {
      return fail(400, "Invalid request");
    }
    if (!parsed || typeof parsed !== "object" || typeof (parsed as any).action !== "string") {
      return fail(400, "Missing action");
    }
    const { action, args } = parsed as { action: string; args?: unknown };

    if (!Object.prototype.hasOwnProperty.call(opts.actions, action)) {
      return fail(404, "Unknown action");
    }

    try {
      const data = await opts.actions[action](args, { headers, ip });
      return respond(200, { ok: true, data: data === undefined ? null : data });
    } catch (err) {
      (opts.onError ?? ((e, a) => console.error(`[cloakfetch] action "${a}" failed:`, e)))(err, action);
      const message = opts.exposeErrors && err instanceof Error ? err.message : "Request failed";
      return fail(500, message);
    }
  };
}
