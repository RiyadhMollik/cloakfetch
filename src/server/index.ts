import { createRunner, maxBody } from "../core/handler";
import type { CloakActions, CloakServerOptions } from "../core/types";

export { defineActions } from "../core/types";
export { obfuscate, secureCodec } from "../core/codec";
export type { CloakCodec } from "../core/codec";
export type { RateLimitOptions } from "../core/ratelimit";
export type { CloakAction, CloakActions, CloakContext, CloakServerOptions } from "../core/types";

/** Minimal Node request/response shapes, so Express types are not required. */
interface NodeReq {
  on(event: string, cb: (...a: any[]) => void): unknown;
  resume?(): unknown;
  method?: string;
  headers: Record<string, string | string[] | undefined>;
  body?: unknown;
  /** Set by body-parser (Express 4) once it has read the stream. */
  _body?: boolean;
  readableEnded?: boolean;
  socket?: { remoteAddress?: string };
}
interface NodeRes {
  statusCode: number;
  setHeader(name: string, value: string): unknown;
  end(chunk: string): unknown;
}

function toHeaders(h: NodeReq["headers"]): Headers {
  const out = new Headers();
  for (const [k, v] of Object.entries(h)) {
    if (v === undefined) continue;
    out.set(k, Array.isArray(v) ? v.join(", ") : v);
  }
  return out;
}

/**
 * Express 4's body-parser sets `req.body = {}` even when it skips a request whose content type
 * it does not handle (for example the `text/plain` body a codec sends). The stream is then
 * still unread, so the real body must be read from it instead of using that `{}`.
 */
function unreadPlaceholder(req: NodeReq): boolean {
  return (
    !req._body &&
    req.readableEnded === false &&
    Object.getPrototypeOf(req.body) === Object.prototype &&
    Object.keys(req.body as object).length === 0
  );
}

/** Resolves to the body text, or null when it is larger than `limit` (without destroying the socket). */
function readBody(req: NodeReq, limit: number): Promise<string | null> {
  // Body already parsed by express.json() or similar.
  if (req.body !== undefined && req.body !== null && typeof req.body === "object" && !unreadPlaceholder(req)) {
    return Promise.resolve(JSON.stringify(req.body));
  }
  if (typeof req.body === "string") return Promise.resolve(req.body);
  const declared = Number(req.headers["content-length"]);
  if (Number.isFinite(declared) && declared > limit) return Promise.resolve(null);
  return new Promise((resolve) => {
    let size = 0;
    let over = false;
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer | string) => {
      if (over) return;
      const buf = typeof chunk === "string" ? Buffer.from(chunk) : chunk;
      size += buf.length;
      if (size > limit) {
        over = true;
        chunks.length = 0;
        resolve(null);
        return;
      }
      chunks.push(buf);
    });
    req.on("end", () => !over && resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", () => !over && resolve(null));
  });
}

/**
 * Express / Connect / plain Node `http` handler.
 *
 * ```ts
 * app.post("/api/cloak", cloakMiddleware({ actions }));
 * // or: http.createServer(cloakMiddleware({ actions }))
 * ```
 */
export function cloakMiddleware<T extends CloakActions>(opts: CloakServerOptions<T>) {
  const run = createRunner(opts);
  return async function cloakHandler(req: NodeReq, res: NodeRes): Promise<void> {
    const raw = await readBody(req, maxBody(opts));
    const r = await run(req.method ?? "GET", toHeaders(req.headers), raw, req.socket?.remoteAddress);
    res.statusCode = r.status;
    res.setHeader("content-type", r.contentType);
    res.setHeader("cache-control", "no-store");
    if (raw === null) {
      // Oversized: answer now, close the connection, and discard whatever is still arriving.
      res.setHeader("connection", "close");
      req.resume?.();
    }
    for (const [k, v] of Object.entries(r.headers ?? {})) res.setHeader(k, v);
    res.end(r.body);
  };
}
