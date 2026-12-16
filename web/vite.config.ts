import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// In development the API runs separately: `cd agent && pnpm server` (port 8787).
// In production the same server also serves this app's build (web/dist).
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    proxy: { "/api": { target: "http://localhost:8787", changeOrigin: false } },
  },
});
