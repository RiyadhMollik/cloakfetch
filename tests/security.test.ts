import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { describe, expect, it } from "vitest";
import { createCloakClient, secureCodec } from "../src/client";
import { createCloakActionHandler, createCloakRoute, defineActions } from "../src/next";
import { cloakMiddleware } from "../src/server";
import { createLimiter } from "../src/core/ratelimit";

const actions = defineActions({
  echo: async (a: { x: number }) => a.x,
  typed: {
    input: { parse: (v: any) => { if (typeof v?.n !== "number") throw new Error("bad"); return { n: v.n }; } },
    handler: async (a: { n: number }) => a.n * 2,
  },
  adminOnly: {
    authorize: (ctx: any) => ctx.headers.get("x-role") === "admin",
    handler: async () => "secret",
  },
});

const req = (body: unknown, headers: Record<string, string> = {}, url = "http://app.test/api/cloak") =>
  new Request(url, { method: "POST", headers: { "x-cloak": "1", ...headers }, body: JSON.stringify(body) });

describe("rate limiter", () => {
  it("ignores spoofed x-forwarded-for by default", () => {
    const check = createLimiter({ max: 2 });
    const h = (ip: string) => ({ headers: new Headers({ "x-forwarded-for": ip }), ip: "9.9.9.9" });
    expect(check(h("1.1.1.1")).ok).toBe(true);
    expect(check(h("2.2.2.2")).ok).toBe(true);
    expect(check(h("3.3.3.3")).ok).toBe(false); // same socket ip
  });

  it("with trustProxy uses the rightmost entry (not the spoofable left side)", () => {
    const check = createLimiter({ max: 1, trustProxy: true });
    const h = (xff: string) => ({ headers: new Headers({ "x-forwarded-for": xff }) });
    expect(check(h("fake1, 5.5.5.5")).ok).toBe(true);
    expect(check(h("fake2, 5.5.5.5")).ok).toBe(false);
  });

  it("caps tracked keys", () => {
    const check = createLimiter({ max: 1, maxKeys: 3 });
    for (let i = 0; i < 100; i++) check({ headers: new Headers(), ip: `10.0.0.${i}` });
    // oldest evicted: first ip gets a fresh bucket again
    expect(check({ headers: new Headers(), ip: "10.0.0.0" }).ok).toBe(true);
  });
});

describe("CSRF", () => {
  const { POST } = createCloakRoute({ actions });
  it("rejects requests without x-cloak", async () => {
    const r = new Request("http://app.test/api/cloak", { method: "POST", body: '{"action":"echo","args":{"x":1}}' });
    expect((await POST(r)).status).toBe(403);
  });
  it("rejects cross-site Origin by default, accepts same host", async () => {
    expect((await POST(req({ action: "echo", args: { x: 1 } }, { origin: "https://evil.test", host: "app.test" }))).status).toBe(403);
    expect((await POST(req({ action: "echo", args: { x: 1 } }, { origin: "https://app.test", host: "app.test" }))).status).toBe(200);
  });
  it("accepts a same-origin browser request behind a proxy that rewrites Host", async () => {
    const h = { origin: "http://localhost:5173", host: "localhost:3001" };
    const body = { action: "echo", args: { x: 1 } };
    expect((await POST(req(body, { ...h, "sec-fetch-site": "same-origin" }))).status).toBe(200);
    expect((await POST(req(body, { ...h, "sec-fetch-site": "same-site" }))).status).toBe(403);
    expect((await POST(req(body, h))).status).toBe(403);
  });
  it("keeps allowedOrigins strict even with Sec-Fetch-Site same-origin", async () => {
    const strict = createCloakRoute({ actions, allowedOrigins: ["https://app.test"] });
    const r = req({ action: "echo", args: { x: 1 } }, { origin: "https://evil.test", "sec-fetch-site": "same-origin" });
    expect((await strict.POST(r)).status).toBe(403);
  });
  it("rejects Sec-Fetch-Site cross-site without Origin", async () => {
    expect((await POST(req({ action: "echo", args: { x: 1 } }, { "sec-fetch-site": "cross-site" }))).status).toBe(403);
  });
  it("sets nosniff", async () => {
    expect((await POST(req({ action: "echo", args: { x: 1 } }))).headers.get("x-content-type-options")).toBe("nosniff");
  });
});

describe("validation and authorization", () => {
  const { POST } = createCloakRoute({ actions, onError: () => {} });
  it("validates input", async () => {
    expect((await POST(req({ action: "typed", args: { n: "no" } }))).status).toBe(400);
    expect(await (await POST(req({ action: "typed", args: { n: 4 } }))).json()).toEqual({ ok: true, data: 8 });
  });
  it("per-action authorize", async () => {
    expect((await POST(req({ action: "adminOnly" }))).status).toBe(403);
    expect((await POST(req({ action: "adminOnly" }, { "x-role": "admin" }))).status).toBe(200);
  });
  it("global authorize", async () => {
    const g = createCloakRoute({ actions, authorize: (c) => c.headers.has("x-session") });
    expect((await g.POST(req({ action: "echo", args: { x: 1 } }))).status).toBe(403);
    expect((await g.POST(req({ action: "echo", args: { x: 1 } }, { "x-session": "s" }))).status).toBe(200);
  });
  it("server-action handler validates and authorizes too", async () => {
    const h = createCloakActionHandler({ actions });
    expect(await h({ action: "typed", args: { n: "x" } })).toEqual({ ok: false, error: "Invalid input" });
    expect(await h({ action: "adminOnly" })).toEqual({ ok: false, error: "Forbidden" });
  });
});

describe("body limits", () => {
  it("rejects by content-length and streamed size (Next)", async () => {
    const { POST } = createCloakRoute({ actions, maxBodyBytes: 50 });
    const big = { action: "echo", args: { x: "a".repeat(500) } };
    expect((await POST(req(big, { "content-length": "600" }))).status).toBe(413);
    expect((await POST(req(big))).status).toBe(413);
  });
  it("counts bytes, not characters", async () => {
    const { POST } = createCloakRoute({ actions, maxBodyBytes: 60 });
    const body = { action: "echo", args: { x: "é".repeat(30) } }; // ~30 chars but 60+ bytes
    expect((await POST(req(body))).status).toBe(413);
  });
  it("server action handler limits payload", async () => {
    const h = createCloakActionHandler({ actions, maxBodyBytes: 40 });
    expect(await h({ action: "echo", args: { x: "a".repeat(100) } })).toEqual({ ok: false, error: "Request too large" });
  });
  it("Node: 413 does not reset the connection and the next request works", async () => {
    const server = createServer(cloakMiddleware({ actions, maxBodyBytes: 100 }) as any);
    await new Promise<void>((r) => server.listen(0, r));
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
    const h = { "x-cloak": "1", "content-type": "application/json" };
    const a = await fetch(url, { method: "POST", headers: h, body: JSON.stringify({ action: "echo", args: { x: "a".repeat(5000) } }) });
    expect(a.status).toBe(413);
    const b = await fetch(url, { method: "POST", headers: h, body: JSON.stringify({ action: "echo", args: { x: 1 } }) });
    expect(await b.json()).toEqual({ ok: true, data: 1 });
    await new Promise<void>((r) => server.close(() => r()));
  });
});

describe("secureCodec (AES-GCM)", () => {
  it("round-trips, differs per call, hides plaintext", async () => {
    const c = secureCodec("k");
    const s = JSON.stringify({ action: "users.list", msg: "হ্যালো" });
    const a = await c.encode(s);
    expect(a).not.toContain("users");
    expect(a).not.toBe(await c.encode(s));
    expect(await c.decode(a)).toBe(s);
  });
  it("rejects tampering, wrong key and stale payloads", async () => {
    const c = secureCodec("k");
    const e = await c.encode("hello");
    // Flip the second-to-last character itself; it always carries ciphertext/tag bits.
    const ch = e[e.length - 2];
    const flipped = e.slice(0, -2) + (ch === "A" ? "B" : "A") + e.slice(-1);
    expect(flipped).not.toBe(e);
    await expect(c.decode(flipped)).rejects.toThrow();
    await expect(secureCodec("other").decode(e)).rejects.toThrow();
    const old = secureCodec("k", { maxAgeMs: -1 });
    await expect(old.decode(await old.encode("x"))).rejects.toThrow();
  });
  it("works end to end through the Node server and client", async () => {
    const codec = secureCodec("shared");
    const server = createServer(cloakMiddleware({ actions, codec }) as any);
    await new Promise<void>((r) => server.listen(0, r));
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
    const c = createCloakClient<typeof actions>({ endpoint: url, codec });
    expect(await c("echo", { x: 7 })).toBe(7);
    await new Promise<void>((r) => server.close(() => r()));
  });
});
