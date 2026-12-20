import { createRunner, maxBody } from "../core/handler";
import type { CloakActions, CloakServerOptions } from "../core/types";

export { defineActions } from "../core/types";
export { obfuscate, secureCodec } from "../core/codec";
export type { CloakCodec } from "../core/codec";
export type { RateLimitOptions } from "../core/ratelimit";
export type { CloakAction, CloakActions, CloakContext, CloakServerOptions } from "../core/types";

/** Read the request body up to `limit` bytes. Returns null when larger, without buffering the rest. */
async function readCapped(req: Request, limit: number): Promise<string | null> {
  const declared = Number(req.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > limit) return null;
  if (!req.body) return "";
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > limit) {
      await reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
  const all = new Uint8Array(size);
  let off = 0;
  for (const c of chunks) {
    all.set(c, off);
    off += c.length;
  }
  return new TextDecoder().decode(all);
}

/**
 * Create a Next.js App Router route handler.
 *
 * ```ts
 * // app/api/cloak/route.ts
 * export const { POST } = createCloakRoute({ actions });
 * ```
 */
export function createCloakRoute<T extends CloakActions>(opts: CloakServerOptions<T>) {
  const run = createRunner(opts);
  async function POST(req: Request): Promise<Response> {
    const raw = await readCapped(req, maxBody(opts));
    const r = await run(req.method, req.headers, raw);
    return new Response(r.body, {
      status: r.status,
      headers: { "content-type": r.contentType, "cache-control": "no-store", ...r.headers },
    });
  }
  return { POST };
}

export { createCloakServer, createCloakActionHandler } from "./server";
export type { CloakServer, CloakActionHandler, CloakActionOptions } from "./server";
