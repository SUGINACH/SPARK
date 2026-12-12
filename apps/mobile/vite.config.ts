import { readFileSync } from "node:fs";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

const { version } = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8")) as {
  version: string;
};

// The field app is served from the Android app's own files (Capacitor), so its paths are relative.
export default defineConfig({
  plugins: [react()],
  base: "./",
  define: { __APP_VERSION__: JSON.stringify(version) },
  // served from the phone itself, so one larger file costs no download
  build: { target: "es2022", sourcemap: "hidden", chunkSizeWarningLimit: 1500 },
  test: { environment: "jsdom", include: ["test/**/*.test.tsx"], setupFiles: ["test/setup.ts"] },
});
