import { describe, expect, it } from "vitest";
import { CloakError, createCloakActionClient, obfuscate } from "../src/client";
import { createCloakActionHandler, createCloakServer, defineActions } from "../src/next";

const actions = defineActions({
  "posts.list": async ({ limit }: { limit: number }) =>
    Array.from({ length: limit }, (_, i) => ({ id: i + 1, title: `Post ${i + 1}` })),
  whoami: async (_: undefined, ctx) => ctx.headers.get("x-user"),
  boom: async () => {
    throw new Error("secret upstream detail");
  },
});

describe("createCloakServer (Server Components)", () => {
  const cloak = createCloakServer(actions);

  it("calls actions directly with types", async () => {
    const posts = await cloak.call("posts.list", { limit: 2 });
    expect(posts.map((p) => p.title)).toEqual(["Post 1", "Post 2"]);
  });

  it("passes headers through", async () => {
    expect(await cloak.call("whoami", undefined, { headers: new Headers({ "x-user": "riyadh" }) })).toBe("riyadh");
  });

  it("rejects unknown actions", async () => {
    await expect(cloak.call("nope" as any)).rejects.toThrow(/Unknown action/);
  });
});

describe("server action handler + client", () => {
  it("round-trips without a codec", async () => {
    const handle = createCloakActionHandler({ actions });
    const client = createCloakActionClient<typeof actions>((p) => handle(p));
    expect(await client("posts.list", { limit: 3 })).toHaveLength(3);
  });

  it("round-trips with a codec and the payload is opaque", async () => {
    const codec = obfuscate("k");
    const handle = createCloakActionHandler({ actions, codec });
    const wire: unknown[] = [];
    const client = createCloakActionClient<typeof actions>(
      async (p) => {
        wire.push(p);
        const r = await handle(p);
        wire.push(r);
        return r;
      },
      { codec },
    );
    expect(await client("posts.list", { limit: 1 })).toEqual([{ id: 1, title: "Post 1" }]);
    for (const w of wire) {
      expect(typeof w).toBe("string");
      expect(w).not.toContain("posts");
      expect(w).not.toContain("Post 1");
    }
  });

  it("hides error details and throws CloakError", async () => {
    const handle = createCloakActionHandler({ actions, onError: () => {} });
    const client = createCloakActionClient<typeof actions>((p) => handle(p));
    const err = await client("boom").catch((e) => e);
    expect(err).toBeInstanceOf(CloakError);
    expect(err.message).not.toContain("secret");
  });

  it("rejects unknown actions and bad payloads", async () => {
    const handle = createCloakActionHandler({ actions, codec: obfuscate("k") });
    expect(await handle({ action: "posts.list" })).toBeTypeOf("string"); // plain object refused when codec set
    const plain = createCloakActionHandler({ actions });
    expect(await plain({ action: "__proto__" })).toEqual({ ok: false, error: "Unknown action" });
    expect(await plain("junk")).toEqual({ ok: false, error: "Missing action" });
  });

  it("rate limits", async () => {
    const handle = createCloakActionHandler({ actions, rateLimit: { max: 1 } });
    const h = new Headers({ "x-forwarded-for": "9.9.9.9" });
    expect(await handle({ action: "whoami" }, h)).toMatchObject({ ok: true });
    expect(await handle({ action: "whoami" }, h)).toEqual({ ok: false, error: "Too many requests" });
  });
});
