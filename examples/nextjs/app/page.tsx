"use client";

import { useState } from "react";
import { useSecureQuery } from "cloakfetch/react";
import { secureFetch } from "@/lib/client";

export default function Home() {
  const [limit, setLimit] = useState(5);
  const { data, loading, error, refetch } = useSecureQuery<{ id: number; title: string }[]>(
    "posts.list",
    { limit },
    { client: secureFetch },
  );

  return (
    <main>
      <h1>cloakfetch + Next.js</h1>
      <p>Open DevTools → Network. You will only see <code>POST /api/cloak</code> with scrambled text.</p>
      <button onClick={() => setLimit((l) => l + 1)}>Load more</button>{" "}
      <button onClick={refetch}>Refresh</button>
      {loading && <p>Loading…</p>}
      {error && <p style={{ color: "crimson" }}>{error.message}</p>}
      <ul>{data?.map((p) => <li key={p.id}>{p.title}</li>)}</ul>
    </main>
  );
}
