import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// The static build is the globe alone: relative paths, no server, nothing to configure.
export default defineConfig(({ mode }) => ({
  plugins: [react()],
  base: mode === "static" ? "./" : "/",
  build: mode === "static" ? { outDir: "dist-static" } : { rolldownOptions: { input: ["index.html", "console.html"] } },
  worker: { format: "es" as const },
  server: { proxy: { "/api": "http://127.0.0.1:8787" } },
}));
