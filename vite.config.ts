import { readFileSync, rmSync } from "node:fs";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// The preview answers with the headers the host will send, so a policy that blocks a feed fails here first.
const hosted = JSON.parse(readFileSync(new URL("./vercel.json", import.meta.url), "utf8")).headers[0].headers as { key: string; value: string }[];
const headers = Object.fromEntries(hosted.filter((h) => h.key !== "Strict-Transport-Security").map((h) => [h.key, h.value.replace("; upgrade-insecure-requests", "")]));

// The static build is the globe alone: relative paths, no server, nothing to configure.
export default defineConfig(({ mode }) => ({
  plugins: [react(), ...(mode === "static" ? [{ name: "globe-only", closeBundle: () => rmSync("dist-static/countries.geojson", { force: true }) }] : [])],
  base: mode === "static" ? "./" : "/",
  build: mode === "static" ? { outDir: "dist-static" } : { rolldownOptions: { input: ["index.html", "console.html"] } },
  preview: { headers, proxy: {} },
  worker: { format: "es" as const },
  server: { proxy: { "/api": "http://127.0.0.1:8787" } },
}));
