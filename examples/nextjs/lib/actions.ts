import "server-only";
import { defineActions } from "cloakfetch/next";

// The real upstream URL and key live only here, on the server.
const UPSTREAM = process.env.UPSTREAM_URL ?? "https://jsonplaceholder.typicode.com";

export const actions = defineActions({
  "posts.list": async ({ limit = 5 }: { limit?: number }) => {
    const res = await fetch(`${UPSTREAM}/posts?_limit=${limit}`, {
      headers: { authorization: `Bearer ${process.env.UPSTREAM_API_KEY ?? ""}` },
    });
    const posts: { id: number; title: string }[] = await res.json();
    return posts.map((p) => ({ id: p.id, title: p.title })); // return only what the UI needs
  },
});
