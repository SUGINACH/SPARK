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
  build: {
    target: "es2022",
    // hidden source maps: produced for the bundle check and error reporting, never linked from the bundle
    sourcemap: "hidden",
    rolldownOptions: {
      output: {
        // React, the router and the query cache change far less often than the app: in a chunk of their
        // own they stay cached from one release to the next
        codeSplitting: {
          groups: [
            {
              name: "react",
              test: /node_modules[\\/](react|react-dom|scheduler|react-router|@tanstack)[\\/]/,
            },
          ],
        },
      },
    },
  },
  test: { environment: "jsdom", include: ["test/**/*.test.tsx"], setupFiles: ["test/setup.ts"] },
});
