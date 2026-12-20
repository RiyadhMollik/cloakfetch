# cloakfetch

Keep your real API endpoints, secret keys and raw responses out of the browser's Network tab in **React** and **Next.js** apps.

> **Honest limit:** no library can stop a browser from showing its own requests in DevTools. cloakfetch makes those requests *useless to look at*: the browser only sends an action name to your own server, and your server calls the real APIs with the secret keys.

## Entry points

| Import | Use it in |
| --- | --- |
| `cloakfetch/next` | Next.js: route handler, Server Component and Server Action helpers |
| `cloakfetch/server` | Express / Node server for plain React (Vite, CRA) |
| `cloakfetch/client` | Any browser code (`createCloakClient`, `secureFetch`) |
| `cloakfetch/react` | React hook `useSecureQuery` |

## 1. Define actions (server only)

```ts
// actions.ts — never imported by client code
import { defineActions } from "cloakfetch/next"; // or "cloakfetch/server"

export const actions = defineActions({
  "weather.today": async ({ city }: { city: string }) => {
    const q = new URLSearchParams({ q: city, key: process.env.WEATHER_KEY! }); // encodes user input
    const r = await fetch(`https://api.weather.example/v1?${q}`);
    const json = await r.json();
    return { temp: json.main.temp }; // return only what the UI needs
  },
});
```

## 2a. Next.js

```ts
// app/api/cloak/route.ts
import { createCloakRoute } from "cloakfetch/next";
import { actions } from "@/actions";

export const { POST } = createCloakRoute({ actions, allowedOrigins: ["https://your-site.com"] });
```

## 2b. Plain React + Express

```ts
import express from "express";
import { cloakMiddleware } from "cloakfetch/server";
import { actions } from "./actions";

const app = express();
app.post("/api/cloak", cloakMiddleware({ actions }));
app.listen(3001);
```

## 3. Call from the browser

```ts
import { createCloakClient } from "cloakfetch/client";
import type { actions } from "./actions"; // type-only import, no server code is bundled

export const secureFetch = createCloakClient<typeof actions>();
const { temp } = await secureFetch("weather.today", { city: "Dhaka" });
```

```tsx
import { useSecureQuery } from "cloakfetch/react";

const { data, loading, error } = useSecureQuery("weather.today", { city: "Dhaka" });
```

The Network tab shows one `POST /api/cloak` with `{"action":"weather.today","args":{"city":"Dhaka"}}`. No third-party URL, no key.

### Client options

`createCloakClient(options)` takes:

| Option | Default | |
| --- | --- | --- |
| `endpoint` | `"/api/cloak"` | URL of your proxy route |
| `headers` | none | Extra headers, an object or a function called on every request (for example an auth token) |
| `fetch` | global `fetch` | Custom fetch implementation (tests, SSR) |
| `codec` | none | Must match the server's codec, see `secureCodec` |

A failed call throws `CloakError` with the server's message and the HTTP `status`:

```ts
import { CloakError } from "cloakfetch/client";

try {
  await secureFetch("weather.today", { city: "Dhaka" });
} catch (e) {
  if (e instanceof CloakError && e.status === 429) showRetryLater();
}
```

Pass `{ signal }` as the third argument to cancel a call: `secureFetch("weather.today", args, { signal })`.

### `useSecureQuery`

```tsx
const { data, loading, error, refetch } = useSecureQuery<Weather>("weather.today", { city }, {
  enabled: city.length > 0,   // skip the request while false
  client: secureFetch,        // your typed client or one with a codec; default is the plain /api/cloak client
});
```

It refetches when the action name or the args change (compared by JSON), cancels the old request, and `refetch()` runs it again.

## Next.js: no API request in the Network tab at all

For data shown when the page loads, skip the browser request entirely. Call actions from a **Server Component**, so the data arrives inside the HTML:

```ts
// lib/cloak.ts
import "server-only";
import { createCloakServer } from "cloakfetch/next";
import { actions } from "./actions";
export const cloak = createCloakServer(actions);

// app/page.tsx (Server Component)
const posts = await cloak.call("posts.list", { limit: 5 });
```

For buttons and forms, use a **Server Action** instead of `/api/cloak`. The Network tab shows only a `POST` to the current page URL with an opaque body, and no API path.

```ts
// app/cloak-action.ts
"use server";
import { headers } from "next/headers";
import { createCloakActionHandler } from "cloakfetch/next";
import { actions } from "@/lib/actions";

const handle = createCloakActionHandler({ actions /*, codec, rateLimit */ });
export async function cloakAction(payload: unknown) {
  return handle(payload, await headers());
}
```

```tsx
// any client component
import { createCloakActionClient } from "cloakfetch/client";
import { cloakAction } from "@/app/cloak-action";
import type { actions } from "@/lib/actions";

const secureAction = createCloakActionClient<typeof actions>(cloakAction /*, { codec } */);
const more = await secureAction("posts.list", { limit: 10 });
```

Plain React apps (Vite, CRA) have no server rendering, so the browser must make a request. Use `/api/cloak` there.

## Security defaults (v0.3)

- **CSRF:** every call must carry `x-cloak: 1` (the bundled client adds it). Browsers cannot send a custom header cross-site without a CORS preflight, which your server never approves. If an `Origin` is present it must match the request `Host`, or be listed in `allowedOrigins`. Without `allowedOrigins`, a browser-set `Sec-Fetch-Site: same-origin` is also accepted, so dev proxies work. Behind a proxy that rewrites `Host`, forward the original `Host` or set `allowedOrigins` for browsers that do not send that header. Requests flagged `Sec-Fetch-Site: cross-site` are rejected. Opt out of the header with `requireCustomHeader: false`.
- **Rate limit keys:** the socket IP, never a client-supplied header. Behind a proxy that sets `x-forwarded-for` itself (Vercel, Cloudflare, nginx), pass `rateLimit: { max, trustProxy: true }`, which uses the rightmost entry. Next.js route handlers have no socket IP, so without `trustProxy` all clients share one bucket. Tracked keys are capped (`maxKeys`, default 10,000).
- **Body size:** checked by `content-length` and while streaming, in bytes. Oversized bodies get `413` without buffering the rest. The Server Action handler checks size too.
- **Responses:** `x-content-type-options: nosniff` and `cache-control: no-store`.

## Validate input and authorize

An action can be a function, or an object with a validator and an auth check:

```ts
import { z } from "zod";
export const actions = defineActions({
  "posts.list": {
    input: z.object({ limit: z.number().int().max(50) }), // any object with parse()
    handler: async ({ limit }) => fetchPosts(limit),
  },
  "admin.users": {
    authorize: (ctx) => isAdmin(ctx.headers.get("cookie")), // false -> 403
    handler: async () => listUsers(),
  },
});

createCloakRoute({ actions, authorize: ({ headers }) => hasSession(headers) }); // runs before every action
```

Bad input returns `400 Invalid input`. A failed check returns `403 Forbidden`. Both are the same in the Server Action handler.

## Optional: encrypt payloads

`secureCodec(secret)` encrypts every request and response with AES-256-GCM. Tampered payloads are rejected, and payloads older than `maxAgeMs` (default 5 min) are refused, which limits replay.

```ts
import { secureCodec } from "cloakfetch/client"; // also exported from /next and /server
const codec = secureCodec(process.env.NEXT_PUBLIC_CLOAK_KEY!);

createCloakRoute({ actions, codec });     // server
createCloakClient({ codec });             // browser
```

> Still a **deterrent**. A secret in your JS bundle can be read by anyone who reads the bundle. Real secrets stay inside actions on the server. `obfuscate()` is deprecated: it is not cryptography.

## Optional: rate limiting

```ts
createCloakRoute({ actions, rateLimit: { max: 60, windowMs: 60_000, trustProxy: true } });
```

Returns `429` with `Retry-After`. Pass `key: ({ headers, ip }) => ...` to limit by user instead. It counts in memory per server instance, so on serverless hosts treat it as a basic guard and use your platform's limiter for strict limits.

## Server options

| Option | Default | |
| --- | --- | --- |
| `actions` | required | Map of name to function or `{ input, authorize, handler }` |
| `authorize` | none | `(ctx) => boolean` before every action, `false` gives 403 |
| `allowedOrigins` | same host only | Allowed browser origins, others get 403 |
| `requireCustomHeader` | `true` | Require `x-cloak: 1` |
| `maxBodyBytes` | 100 KB | Reject larger bodies with 413 |
| `exposeErrors` | `false` | Send thrown error messages to the client |
| `onError` | `console.error` | Log failures |
| `codec` | none | Encode bodies, see `secureCodec` |
| `rateLimit` | none | `{ max, windowMs?, maxKeys?, trustProxy?, key? }` |

Status: early development (v0.x).

## Examples

- [`examples/nextjs`](examples/nextjs): Next.js App Router
- [`examples/react-express`](examples/react-express): Vite React + Express

## License

MIT

## Releasing

Bump `version` in `package.json`, commit, then push a matching tag (`git tag v0.1.1 && git push origin v0.1.1`). The **Publish to npm** workflow runs tests, builds and publishes with provenance using the `NPM_TOKEN` repo secret. It can also be started by hand from the Actions tab.
