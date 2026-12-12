import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  // In dev, forward /api to the Express server so the browser only sees your own origin.
  // changeOrigin: false keeps the browser's Host, so it matches Origin in the CSRF check.
  server: { proxy: { "/api": { target: "http://localhost:3001", changeOrigin: false } } },
});
