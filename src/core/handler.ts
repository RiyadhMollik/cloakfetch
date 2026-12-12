import type { CloakActions, CloakResponse, CloakServerOptions } from "./types";

export interface CoreResult {
  status: number;
  body: CloakResponse;
}

const DEFAULT_MAX_BODY = 100 * 1024;

export function maxBody(opts: CloakServerOptions): number {
  return opts.maxBodyBytes ?? DEFAULT_MAX_BODY;
}

function fail(status: number, error: string): CoreResult {
  return { status, body: { ok: false, error } };
}

/** Framework-agnostic core: validates the request and runs the named action. */
export async function runCloak<T extends CloakActions>(
  opts: CloakServerOptions<T>,
  method: string,
  headers: Headers,
  rawBody: string,
): Promise<CoreResult> {
  if (method.toUpperCase() !== "POST") return fail(405, "Method not allowed");

  const origin = headers.get("origin");
  if (opts.allowedOrigins && origin && !opts.allowedOrigins.includes(origin)) {
    return fail(403, "Origin not allowed");
  }

  if (rawBody.length > maxBody(opts)) return fail(413, "Request too large");

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawBody);
  } catch {
    return fail(400, "Invalid JSON");
  }
  if (!parsed || typeof parsed !== "object" || typeof (parsed as any).action !== "string") {
    return fail(400, "Missing action");
  }
  const { action, args } = parsed as { action: string; args?: unknown };

  if (!Object.prototype.hasOwnProperty.call(opts.actions, action)) {
    return fail(404, "Unknown action");
  }

  try {
    const data = await opts.actions[action](args, { headers });
    return { status: 200, body: { ok: true, data: data === undefined ? null : data } };
  } catch (err) {
    (opts.onError ?? ((e, a) => console.error(`[cloakfetch] action "${a}" failed:`, e)))(err, action);
    const message = opts.exposeErrors && err instanceof Error ? err.message : "Request failed";
    return fail(500, message);
  }
}
