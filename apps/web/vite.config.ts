import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

const apiTarget = process.env.SPARK_API_URL ?? "http://localhost:8080";

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: { "/api": { target: apiTarget, changeOrigin: true, rewrite: (p) => p.replace(/^\/api/, "") } },
  },
  preview: {
    port: 4173,
    proxy: { "/api": { target: apiTarget, changeOrigin: true, rewrite: (p) => p.replace(/^\/api/, "") } },
  },
  // hidden source maps: produced for the bundle check and error reporting, never linked from the bundle
  build: { target: "es2022", sourcemap: "hidden" },
  test: { environment: "jsdom", include: ["test/**/*.test.tsx"], setupFiles: ["test/setup.ts"] },
});
