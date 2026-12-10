import { defineConfig } from "@playwright/test";
import { fileURLToPath } from "node:url";

/**
 * End-to-end tests: a fresh API with an in-memory database and the fictional demo company, and the built
 * web app served by `vite preview`. Set PLAYWRIGHT_CHROME_PATH to use an installed Chrome instead of the
 * browser downloaded by `playwright install chromium`.
 */
const API_PORT = 8787;
const sessionFile = fileURLToPath(new URL("./e2e/.session.json", import.meta.url));
const executablePath = process.env.PLAYWRIGHT_CHROME_PATH;

export default defineConfig({
  testDir: "e2e",
  timeout: 90_000,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: "http://localhost:4173",
    locale: "he-IL",
    timezoneId: "Asia/Jerusalem",
    trace: "retain-on-failure",
    launchOptions: {
      ...(executablePath ? { executablePath } : {}),
      // Hebrew file names need a UTF-8 locale; without one (bare CI images) Chrome names downloads "download"
      env: { ...process.env, LANG: "C.UTF-8", LC_ALL: "C.UTF-8" },
    },
  },
  projects: [
    { name: "desktop", use: { viewport: { width: 1440, height: 900 } } },
    {
      name: "mobile",
      use: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 },
    },
  ],
  webServer: [
    {
      command: "pnpm --filter @spark/api e2e:server",
      url: `http://127.0.0.1:${API_PORT}/health`,
      env: { SPARK_E2E_SESSION_FILE: sessionFile, PORT: String(API_PORT) },
      reuseExistingServer: false,
      timeout: 60_000,
    },
    {
      command: "pnpm exec vite build && pnpm exec vite preview --strictPort",
      url: "http://localhost:4173",
      env: { SPARK_API_URL: `http://127.0.0.1:${API_PORT}` },
      reuseExistingServer: false,
      timeout: 180_000,
    },
  ],
});
