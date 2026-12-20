import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createCloakClient, secureCodec } from "../src/client";
import { cloakMiddleware, defineActions } from "../src/server";

const actions = defineActions({
  add: async (args: { a: number; b: number }) => args.a + args.b,
});

describe("Express 4 body-parser placeholder", () => {
  const codec = secureCodec("shared");
  const handler = cloakMiddleware({ actions, codec });
  // Mimics Express 4's express.json(): it sets req.body = {} and leaves a text/plain stream unread.
  const server = createServer((req: IncomingMessage, res: ServerResponse) => {
    (req as any).body = {};
    handler(req as any, res);
  });
  let url = "";
  beforeAll(async () => {
    await new Promise<void>((r) => server.listen(0, r));
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/cloak`;
  });
  afterAll(() => new Promise<void>((r) => server.close(() => r())));

  it("reads the raw stream instead of the empty {} placeholder", async () => {
    const client = createCloakClient<typeof actions>({ endpoint: url, codec });
    expect(await client("add", { a: 2, b: 3 })).toBe(5);
  });

  it("still uses a body that body-parser really parsed", async () => {
    const plain = cloakMiddleware({ actions });
    const res = { statusCode: 0, out: "", setHeader() {}, end(c: string) { this.out = c; } };
    await plain(
      { method: "POST", headers: { "x-cloak": "1" }, body: {}, _body: true, readableEnded: true, on() {} } as any,
      res,
    );
    // A parsed {} has no action, so the core answers 400 rather than waiting on a drained stream.
    expect(res.statusCode).toBe(400);
  });
});
