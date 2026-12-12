/** Shape of the single request the browser sends to the proxy endpoint. */
export interface CloakRequest {
  action: string;
  args?: unknown;
}

/** Shape of the proxy's response. */
export type CloakResponse<T = unknown> =
  | { ok: true; data: T }
  | { ok: false; error: string };
