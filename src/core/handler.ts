import { execute } from "./exec";
import { createLimiter } from "./ratelimit";
import { CLOAK_HEADER } from "./types";
import type { CloakActions, CloakResponse, CloakServerOptions } from "./types";

export interface CoreResult {
  status: number;
  /** Serialized response body (encoded when a codec is set). */
  body: string;
  contentType: string;
  headers?: Record<string, string>;
}

const DEFAULT_MAX_BODY = 100 * 1024;
const utf8 = new TextEncoder();

export function maxBody(opts: { maxBodyBytes?: number }): number {
  return opts.maxBodyBytes ?? DEFAULT_MAX_BODY;
}

/** True when the string is larger than `limit` bytes (UTF-8). */
export function overLimit(raw: string, limit: number): boolean {
  return raw.length > limit || (raw.length * 3 > limit && utf8.encode(raw).length > limit);
}

export interface CloakRunner {
  /** `rawBody` is null when the adapter already saw the body exceed the limit. */
  (method: string, headers: Headers, rawBody: string | null, ip?: string): Promise<CoreResult>;
}

function sameHost(origin: string, headers: Headers): boolean {
  let host: string;
  try {
    host = new URL(origin).host;
  } catch {
    return false;
  }
  const own = [headers.get("host"), headers.get("x-forwarded-host")?.split(",")[0].trim()];
  return own.some((h) => !!h && h.toLowerCase() === host.toLowerCase());
}

/** Framework-agnostic core: validates the request and runs the named action. */
export function createRunner<T extends CloakActions>(opts: CloakServerOptions<T>): CloakRunner {
  const limiter = opts.rateLimit ? createLimiter(opts.rateLimit) : undefined;
  const codec = opts.codec;

  const respond = async (status: number, payload: CloakResponse, headers?: Record<string, string>): Promise<CoreResult> => {
    const json = JSON.stringify(payload);
    const base = { "x-content-type-options": "nosniff", ...headers };
    return codec
      ? { status, body: await codec.encode(json), contentType: "text/plain; charset=utf-8", headers: base }
      : { status, body: json, contentType: "application/json", headers: base };
  };
  const fail = (status: number, error: string, headers?: Record<string, string>) =>
    respond(status, { ok: false, error }, headers);

  return async (method, headers, rawBody, ip) => {
    if (method.toUpperCase() !== "POST") return fail(405, "Method not allowed");

    // CSRF: custom header (forces a CORS preflight cross-site) plus Origin / Fetch-Metadata checks.
    if (opts.requireCustomHeader !== false && headers.get(CLOAK_HEADER) !== "1") {
      return fail(403, "Forbidden");
    }
    const origin = headers.get("origin");
    if (origin) {
      // Sec-Fetch-Site is set by the browser and cannot be forged by page scripts, so "same-origin"
      // stays reliable when a dev server or reverse proxy rewrites Host.
      const ok = opts.allowedOrigins
        ? opts.allowedOrigins.includes(origin)
        : headers.get("sec-fetch-site") === "same-origin" || sameHost(origin, headers);
      if (!ok) return fail(403, "Origin not allowed");
    } else if (headers.get("sec-fetch-site") === "cross-site") {
      return fail(403, "Origin not allowed");
    }

    if (limiter) {
      const r = limiter({ headers, ip });
      if (!r.ok) return fail(429, "Too many requests", { "retry-after": String(r.retryAfter) });
    }

    if (rawBody === null || overLimit(rawBody, maxBody(opts))) return fail(413, "Request too large");

    let parsed: unknown;
    try {
      parsed = JSON.parse(codec ? await codec.decode(rawBody) : rawBody);
    } catch {
      return fail(400, "Invalid request");
    }
    if (!parsed || typeof parsed !== "object" || typeof (parsed as any).action !== "string") {
      return fail(400, "Missing action");
    }
    const { action, args } = parsed as { action: string; args?: unknown };

    const r = await execute(opts, action, args, { headers, ip });
    return r.ok ? respond(200, { ok: true, data: r.data }) : fail(r.status, r.error);
  };
}
