# cloakfetch

Keep your real API endpoints, secret keys and raw responses out of the browser's Network tab in **React** and **Next.js** apps.

> **Honest limit:** no library can stop a browser from showing its own requests in DevTools. cloakfetch makes those requests *useless to look at*: the browser only talks to your own server with an action name, and your server calls the real APIs.

## Entry points

| Import | Use it in |
| --- | --- |
| `cloakfetch/client` | Any React app (`secureFetch`, `useSecureQuery`) |
| `cloakfetch/next` | Next.js App Router route handler |
| `cloakfetch/server` | Express / Node server for plain React (Vite, CRA) |

Status: early scaffold, under development.
