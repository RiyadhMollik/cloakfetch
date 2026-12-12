import { maxBody, runCloak } from "../core/handler";
import type { CloakActions, CloakServerOptions } from "../core/types";

export { defineActions } from "../core/types";
export type { CloakAction, CloakActions, CloakContext, CloakServerOptions } from "../core/types";

/** Minimal Node request/response shapes, so Express types are not required. */
interface NodeReq extends AsyncIterable<any> {
  method?: string;
  headers: Record<string, string | string[] | undefined>;
  body?: unknown;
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

async function readBody(req: NodeReq, limit: number): Promise<string> {
  // Body already parsed by express.json() or similar.
  if (req.body !== undefined && req.body !== null && typeof req.body === "object") {
    return JSON.stringify(req.body);
  }
  if (typeof req.body === "string") return req.body;
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    const buf = typeof chunk === "string" ? Buffer.from(chunk) : chunk;
    size += buf.length;
    if (size > limit) return "x".repeat(limit + 1); // let core reject with 413
    chunks.push(buf);
  }
  return Buffer.concat(chunks).toString("utf8");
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
  return async function cloakHandler(req: NodeReq, res: NodeRes): Promise<void> {
    const raw = await readBody(req, maxBody(opts));
    const { status, body } = await runCloak(opts, req.method ?? "GET", toHeaders(req.headers), raw);
    res.statusCode = status;
    res.setHeader("content-type", "application/json");
    res.setHeader("cache-control", "no-store");
    res.end(JSON.stringify(body));
  };
}
