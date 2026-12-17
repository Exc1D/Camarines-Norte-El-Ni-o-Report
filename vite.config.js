import { defineConfig } from "vite";

// BASE_PATH is set by the GitHub Pages workflow to "/<repo-name>/".
export default defineConfig({
  base: process.env.BASE_PATH || "./",
  // maplibre-gl v6 loads its worker module by URL; pre-bundling breaks that path in dev.
  optimizeDeps: { exclude: ["maplibre-gl"] },
  build: { target: "es2022", chunkSizeWarningLimit: 1100 },
  server: { host: true },
});
