import { createRoot } from "react-dom/client";
import { useSecureQuery } from "cloakfetch/react";
import { secureFetch } from "./client";

function App() {
  const { data, loading, error } = useSecureQuery<{ id: number; name: string }[]>("users.list", undefined, {
    client: secureFetch,
  });
  return (
    <main style={{ fontFamily: "system-ui", maxWidth: 640, margin: "40px auto" }}>
      <h1>cloakfetch + React + Express</h1>
      <p>Network tab: one <code>POST /api/cloak</code>, scrambled body, no upstream URL.</p>
      {loading && <p>Loading…</p>}
      {error && <p style={{ color: "crimson" }}>{error.message}</p>}
      <ul>{data?.map((u) => <li key={u.id}>{u.name}</li>)}</ul>
    </main>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
