import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createCloakClient, CloakError } from "../src/client";
import { createCloakRoute, defineActions } from "../src/next";
import { cloakMiddleware } from "../src/server";

const actions = defineActions({
  add: async (args: { a: number; b: number }) => args.a + args.b,
  secret: async (_: undefined, ctx) => ({ auth: ctx.headers.get("authorization") }),
  boom: async () => {
    throw new Error("upstream key=sk_live_123 failed");
  },
});

const post = (body: unknown, headers: Record<string, string> = {}) =>
  new Request("http://localhost/api/cloak", {
    method: "POST",
    headers: { "content-type": "application/json", "x-cloak": "1", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });

describe("Next.js route handler", () => {
  const { POST } = createCloakRoute({ actions, allowedOrigins: ["https://app.test"], onError: () => {} });

  it("runs an action", async () => {
    const res = await POST(post({ action: "add", args: { a: 2, b: 3 } }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, data: 5 });
  });

  it("passes headers to actions", async () => {
    const res = await POST(post({ action: "secret" }, { authorization: "Bearer t" }));
    expect((await res.json()).data).toEqual({ auth: "Bearer t" });
  });

  it("rejects unknown and prototype actions", async () => {
    expect((await POST(post({ action: "nope" }))).status).toBe(404);
    expect((await POST(post({ action: "toString" }))).status).toBe(404);
    expect((await POST(post({ action: "__proto__" }))).status).toBe(404);
  });

  it("rejects bad input", async () => {
    expect((await POST(post("{not json"))).status).toBe(400);
    expect((await POST(post({ args: 1 }))).status).toBe(400);
  });

  it("enforces allowed origins", async () => {
    expect((await POST(post({ action: "add", args: { a: 1, b: 1 } }, { origin: "https://evil.test" }))).status).toBe(403);
    expect((await POST(post({ action: "add", args: { a: 1, b: 1 } }, { origin: "https://app.test" }))).status).toBe(200);
  });

  it("hides upstream error details by default", async () => {
    const res = await POST(post({ action: "boom" }));
    expect(res.status).toBe(500);
    const text = await res.text();
    expect(text).not.toContain("sk_live");
  });

  it("rejects oversized bodies", async () => {
    const { POST: small } = createCloakRoute({ actions, maxBodyBytes: 10 });
    expect((await small(post({ action: "add", args: { a: 1, b: 2 } }))).status).toBe(413);
  });
});

describe("Express / Node middleware + client", () => {
  let url = "";
  const server = createServer(cloakMiddleware({ actions, onError: () => {} }) as any);
  beforeAll(async () => {
    await new Promise<void>((r) => server.listen(0, r));
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/cloak`;
  });
  afterAll(() => new Promise<void>((r) => server.close(() => r())));

  it("typed client calls through the Node server", async () => {
    const client = createCloakClient<typeof actions>({ endpoint: url });
    const sum: number = await client("add", { a: 4, b: 5 });
    expect(sum).toBe(9);
  });

  it("client throws CloakError on failure", async () => {
    const client = createCloakClient<typeof actions>({ endpoint: url });
    await expect(client("boom")).rejects.toBeInstanceOf(CloakError);
  });

  it("sends custom headers", async () => {
    const client = createCloakClient<typeof actions>({ endpoint: url, headers: () => ({ authorization: "X" }) });
    expect(await client("secret")).toEqual({ auth: "X" });
  });

  it("handles a pre-parsed express.json() body", async () => {
    const handler = cloakMiddleware({ actions });
    const res = { statusCode: 0, headers: {} as any, out: "", setHeader: vi.fn(), end(c: string) { this.out = c; } };
    await handler({ method: "POST", headers: { "x-cloak": "1" }, body: { action: "add", args: { a: 1, b: 1 } }, [Symbol.asyncIterator]: async function* () {} } as any, res);
    expect(JSON.parse(res.out)).toEqual({ ok: true, data: 2 });
  });
});
