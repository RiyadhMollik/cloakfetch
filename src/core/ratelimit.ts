export interface RateLimitOptions {
  /** Window length in ms. Default 60_000. */
  windowMs?: number;
  /** Max requests per key per window. */
  max: number;
  /**
   * Derive the limit key from the request. Defaults to the client IP
   * (x-forwarded-for, x-real-ip, or the socket address), falling back to "global".
   */
  key?: (info: { headers: Headers; ip?: string }) => string;
}

/**
 * In-memory fixed-window limiter. Works per server instance: on serverless platforms
 * (Vercel etc.) each instance counts separately, so use it as a basic guard only.
 */
export function createLimiter(opts: RateLimitOptions) {
  const windowMs = opts.windowMs ?? 60_000;
  const hits = new Map<string, { count: number; reset: number }>();
  let lastSweep = 0;

  return function check(info: { headers: Headers; ip?: string }): { ok: boolean; retryAfter: number } {
    const now = Date.now();
    if (now - lastSweep > windowMs) {
      for (const [k, v] of hits) if (v.reset <= now) hits.delete(k);
      lastSweep = now;
    }
    const key =
      opts.key?.(info) ??
      (info.headers.get("x-forwarded-for")?.split(",")[0].trim() || info.headers.get("x-real-ip") || info.ip || "global");
    let entry = hits.get(key);
    if (!entry || entry.reset <= now) {
      entry = { count: 0, reset: now + windowMs };
      hits.set(key, entry);
    }
    entry.count++;
    return { ok: entry.count <= opts.max, retryAfter: Math.ceil((entry.reset - now) / 1000) };
  };
}
