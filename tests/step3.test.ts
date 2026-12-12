import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createCloakClient, obfuscate } from "../src/client";
import { createCloakRoute, defineActions } from "../src/next";
import { cloakMiddleware } from "../src/server";

const actions = defineActions({
  echo: async (args: { msg: string }) => ({ msg: args.msg, url: "https://secret-upstream.example/v1" }),
});

describe("obfuscate codec", () => {
  const codec = obfuscate("my-app-key") as { encode(s: string): string; decode(s: string): string };

  it("round-trips unicode", () => {
    const s = JSON.stringify({ action: "echo", args: { msg: "হ্যালো 👋" } });
    expect(codec.decode(codec.encode(s))).toBe(s);
  });

  it("hides plain text and varies per call", () => {
    const s = '{"action":"users.list"}';
    const a = codec.encode(s);
    const b = codec.encode(s);
    expect(a).not.toContain("users");
    expect(a).not.toBe(b);
  });

  it("wrong key does not decode", () => {
    const e = codec.encode('{"action":"x"}');
    expect(() => JSON.parse((obfuscate("other") as any).decode(e))).toThrow();
  });
});

describe("encoded transport end to end", () => {
  const codec = obfuscate("k1");
  let url = "";
  const seen: string[] = [];
  const server = createServer(cloakMiddleware({ actions, codec }) as any);
  beforeAll(async () => {
    await new Promise<void>((r) => server.listen(0, r));
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
  });
  afterAll(() => new Promise<void>((r) => server.close(() => r())));

  it("client and server agree, and the wire shows no readable data", async () => {
    const spyFetch: typeof fetch = async (input, init) => {
      seen.push(String(init?.body));
      const res = await fetch(input, init);
      const text = await res.text();
      seen.push(text);
      return new Response(text, { status: res.status });
    };
    const client = createCloakClient<typeof actions>({ endpoint: url, codec, fetch: spyFetch });
    const out = await client("echo", { msg: "hello" });
    expect(out.msg).toBe("hello");
    for (const wire of seen) {
      expect(wire).not.toContain("echo");
      expect(wire).not.toContain("hello");
      expect(wire).not.toContain("secret-upstream");
    }
  });

  it("server rejects un-encoded JSON when a codec is set", async () => {
    const res = await fetch(url, { method: "POST", headers: { "x-cloak": "1" }, body: '{"action":"echo"}' });
    expect(res.status).toBe(400);
  });
});

describe("rate limiting", () => {
  const req = (ip: string) =>
    new Request("http://localhost/", {
      method: "POST",
      headers: { "x-forwarded-for": ip, "x-cloak": "1" },
      body: JSON.stringify({ action: "echo", args: { msg: "x" } }),
    });

  it("returns 429 with retry-after after the limit, per IP", async () => {
    const { POST } = createCloakRoute({ actions, rateLimit: { max: 2, windowMs: 60_000, trustProxy: true } });
    expect((await POST(req("1.1.1.1"))).status).toBe(200);
    expect((await POST(req("1.1.1.1"))).status).toBe(200);
    const blocked = await POST(req("1.1.1.1"));
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers.get("retry-after"))).toBeGreaterThan(0);
    expect((await POST(req("2.2.2.2"))).status).toBe(200);
  });

  it("resets after the window", async () => {
    const { POST } = createCloakRoute({ actions, rateLimit: { max: 1, windowMs: 30, trustProxy: true } });
    expect((await POST(req("3.3.3.3"))).status).toBe(200);
    expect((await POST(req("3.3.3.3"))).status).toBe(429);
    await new Promise((r) => setTimeout(r, 40));
    expect((await POST(req("3.3.3.3"))).status).toBe(200);
  });
});
