import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  // In dev, forward /api to the Express server so the browser only sees your own origin.
  server: { proxy: { "/api": "http://localhost:3001" } },
});
