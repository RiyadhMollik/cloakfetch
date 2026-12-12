# cloakfetch React (Vite) + Express example

```bash
cd ../.. && npm install && npm run build   # build the library first
cd examples/react-express && npm install && npm run dev
```

Vite serves the app on http://localhost:5173 and proxies `/api` to the Express server on port 3001.
In production, serve the built `dist/` from the same Express app (or put both behind one domain).
