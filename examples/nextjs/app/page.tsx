import { cloak } from "@/lib/cloak";
import Posts from "./posts";

export const dynamic = "force-dynamic";

// Server Component: the API is called on the server and the result is part of the HTML.
export default async function Home() {
  const posts = await cloak.call("posts.list", { limit: 5 });
  return (
    <main>
      <h1>cloakfetch + Next.js</h1>
      <p>
        Open DevTools → Network and reload. The posts below arrive inside the HTML, so there is no API request.
        &quot;Load more&quot; uses a Server Action, so it is a POST to this page, not an /api URL.
      </p>
      <Posts initial={posts} />
    </main>
  );
}
