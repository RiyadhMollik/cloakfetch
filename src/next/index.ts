import { runCloak } from "../core/handler";
import type { CloakActions, CloakServerOptions } from "../core/types";

export { defineActions } from "../core/types";
export type { CloakAction, CloakActions, CloakContext, CloakServerOptions } from "../core/types";

/**
 * Create a Next.js App Router route handler.
 *
 * ```ts
 * // app/api/cloak/route.ts
 * export const { POST } = createCloakRoute({ actions });
 * ```
 */
export function createCloakRoute<T extends CloakActions>(opts: CloakServerOptions<T>) {
  async function POST(req: Request): Promise<Response> {
    const raw = await req.text();
    const { status, body } = await runCloak(opts, req.method, req.headers, raw);
    return new Response(JSON.stringify(body), {
      status,
      headers: { "content-type": "application/json", "cache-control": "no-store" },
    });
  }
  return { POST };
}
