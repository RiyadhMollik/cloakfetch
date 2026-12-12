"use client";

import { useState, useTransition } from "react";
import { secureAction } from "@/lib/action-client";

type Post = { id: number; title: string };

export default function Posts({ initial }: { initial: Post[] }) {
  const [posts, setPosts] = useState(initial);
  const [error, setError] = useState<string>();
  const [pending, start] = useTransition();

  const loadMore = () =>
    start(async () => {
      try {
        setPosts(await secureAction("posts.list", { limit: posts.length + 3 }));
      } catch (e) {
        setError((e as Error).message);
      }
    });

  return (
    <>
      <ul>{posts.map((p) => <li key={p.id}>{p.title}</li>)}</ul>
      <button onClick={loadMore} disabled={pending}>{pending ? "Loading…" : "Load more"}</button>
      {error && <p style={{ color: "crimson" }}>{error}</p>}
    </>
  );
}
