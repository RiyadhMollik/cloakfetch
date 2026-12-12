import type { CloakActionDef, CloakActions, CloakContext, CloakServerOptions } from "./types";

export type ExecResult = { status: number; ok: true; data: unknown } | { status: number; ok: false; error: string };

type ExecOpts = Pick<CloakServerOptions, "authorize" | "onError" | "exposeErrors"> & { actions: CloakActions };

/** Run one action: global auth, input validation, per-action auth, then the handler. */
export async function execute(opts: ExecOpts, action: string, args: unknown, ctx: CloakContext): Promise<ExecResult> {
  if (!Object.prototype.hasOwnProperty.call(opts.actions, action)) {
    return { status: 404, ok: false, error: "Unknown action" };
  }
  const entry = opts.actions[action];
  const def: CloakActionDef = typeof entry === "function" ? { handler: entry } : entry;
  try {
    if (opts.authorize && !(await opts.authorize({ ...ctx, action }))) {
      return { status: 403, ok: false, error: "Forbidden" };
    }
    let input = args;
    if (def.input) {
      try {
        input = def.input.parse(args);
      } catch {
        return { status: 400, ok: false, error: "Invalid input" };
      }
    }
    if (def.authorize && !(await def.authorize(ctx, input))) {
      return { status: 403, ok: false, error: "Forbidden" };
    }
    const data = await def.handler(input, ctx);
    return { status: 200, ok: true, data: data === undefined ? null : data };
  } catch (err) {
    (opts.onError ?? ((e, a) => console.error(`[cloakfetch] action "${a}" failed:`, e)))(err, action);
    return { status: 500, ok: false, error: opts.exposeErrors && err instanceof Error ? err.message : "Request failed" };
  }
}
