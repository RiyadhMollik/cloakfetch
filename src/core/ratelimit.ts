export interface RateLimitOptions {
  /** Window length in ms. Default 60_000. */
  windowMs?: number;
  /** Max requests per key per window. */
  max: number;
  /** Max distinct keys tracked at once; the oldest are evicted beyond this. Default 10_000. */
  maxKeys?: number;
  /**
   * Trust proxy headers to find the client IP. Default false.
   * When false the socket IP is used, and when the adapter has none (Next.js route handlers)
   * all clients share one bucket. Turn this on only behind a proxy that sets
   * x-forwarded-for itself (Vercel, Cloudflare, nginx). The rightmost entry is used,
   * because the left side is client-controlled and spoofable.
   */
  trustProxy?: boolean;
  /** Derive the limit key from the request instead (for example by user id). */
  key?: (info: { headers: Headers; ip?: string }) => string;
}

/** Client IP for rate limiting. Never trusts client-supplied headers unless `trustProxy` is set. */
export function clientKey(info: { headers: Headers; ip?: string }, trustProxy?: boolean): string {
  if (trustProxy) {
    const xff = info.headers.get("x-forwarded-for");
    if (xff) {
      const parts = xff.split(",");
      const last = parts[parts.length - 1].trim();
      if (last) return last;
    }
    const real = info.headers.get("x-real-ip");
    if (real) return real.trim();
  }
  return info.ip || "global";
}

/**
 * In-memory fixed-window limiter. Works per server instance: on serverless platforms
 * (Vercel etc.) each instance counts separately, so use it as a basic guard only.
 */
export function createLimiter(opts: RateLimitOptions) {
  const windowMs = opts.windowMs ?? 60_000;
  const maxKeys = opts.maxKeys ?? 10_000;
  const hits = new Map<string, { count: number; reset: number }>();
  let lastSweep = 0;

  return function check(info: { headers: Headers; ip?: string }): { ok: boolean; retryAfter: number } {
    const now = Date.now();
    if (now - lastSweep > windowMs || hits.size >= maxKeys) {
      for (const [k, v] of hits) if (v.reset <= now) hits.delete(k);
      lastSweep = now;
    }
    const key = opts.key?.(info) ?? clientKey(info, opts.trustProxy);
    let entry = hits.get(key);
    if (!entry || entry.reset <= now) {
      hits.delete(key);
      if (hits.size >= maxKeys) hits.delete(hits.keys().next().value as string); // oldest first
      entry = { count: 0, reset: now + windowMs };
      hits.set(key, entry);
    }
    entry.count++;
    return { ok: entry.count <= opts.max, retryAfter: Math.ceil((entry.reset - now) / 1000) };
  };
}
