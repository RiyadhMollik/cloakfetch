# cloakfetch Next.js example

```bash
cd ../.. && npm install && npm run build   # build the library first
cd examples/nextjs && cp .env.example .env.local && npm install && npm run dev
```

Open http://localhost:3000 and check the Network tab: the first load makes no API request (data is in the HTML), and "Load more" is a Server Action POST to the page itself.
