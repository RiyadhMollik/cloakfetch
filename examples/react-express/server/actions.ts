import { defineActions } from "cloakfetch/server";

const UPSTREAM = process.env.UPSTREAM_URL ?? "https://jsonplaceholder.typicode.com";

export const actions = defineActions({
  "users.list": async () => {
    const res = await fetch(`${UPSTREAM}/users`, {
      headers: { authorization: `Bearer ${process.env.UPSTREAM_API_KEY ?? ""}` },
    });
    const users: { id: number; name: string; email: string }[] = await res.json();
    return users.map(({ id, name }) => ({ id, name })); // drop fields the UI doesn't need
  },
});
