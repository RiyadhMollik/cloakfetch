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
    const r = await fetch(`https://api.weather.example/v1?q=${city}&key=${process.env.WEATHER_KEY}`);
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

## Optional: obfuscate payloads

By default the Network tab shows the action name and args, for example `{"action":"weather.today",...}`. Pass the same codec to both sides to turn every request and response into random-looking text that changes on every call:

```ts
import { obfuscate } from "cloakfetch/client"; // also exported from /next and /server
const codec = obfuscate(process.env.NEXT_PUBLIC_CLOAK_KEY!);

createCloakRoute({ actions, codec });     // server
createCloakClient({ codec });             // browser
```

> This is a **deterrent, not encryption**. The key is in your JS bundle, so a determined person can decode it. It stops casual copy-paste from DevTools. Real secrets must stay inside actions on the server.

## Optional: rate limiting

```ts
createCloakRoute({ actions, rateLimit: { max: 60, windowMs: 60_000 } });
```

Limits each client IP (from `x-forwarded-for`, `x-real-ip` or the socket) and returns `429` with `Retry-After`. Pass `key: ({ headers, ip }) => ...` to limit by user instead. It counts in memory per server instance, so on serverless hosts treat it as a basic guard and use your platform's limiter for strict limits.

## Server options

| Option | Default | |
| --- | --- | --- |
| `actions` | required | Map of action name to async function |
| `allowedOrigins` | none | Reject other `Origin` headers with 403 |
| `maxBodyBytes` | 100 KB | Reject larger bodies with 413 |
| `exposeErrors` | `false` | Send thrown error messages to the client |
| `onError` | `console.error` | Log failures |
| `codec` | none | Encode bodies, see `obfuscate` |
| `rateLimit` | none | `{ max, windowMs?, key? }` |

Status: early development (v0.0.x).

## Examples

- [`examples/nextjs`](examples/nextjs): Next.js App Router
- [`examples/react-express`](examples/react-express): Vite React + Express

## License

MIT

## Releasing

Bump `version` in `package.json`, commit, then push a matching tag (`git tag v0.1.1 && git push origin v0.1.1`). The **Publish to npm** workflow runs tests, builds and publishes with provenance using the `NPM_TOKEN` repo secret. It can also be started by hand from the Actions tab.
