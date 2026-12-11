import { defineConfig } from "@playwright/test";

/**
 * The design system's stories in a browser (F-01): every story, right to left and left to right, passes axe
 * (WCAG 2.1 AA) and matches its reference picture. Needs the built catalog (`pnpm storybook:build`). Set
 * PLAYWRIGHT_CHROME_PATH to use an installed Chrome instead of the browser of `playwright install chromium`.
 */
const executablePath = process.env.PLAYWRIGHT_CHROME_PATH;
const PORT = 6007;

export default defineConfig({
  testDir: "visual",
  timeout: 30_000,
  fullyParallel: true,
  workers: 2,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: `http://localhost:${PORT}`,
    viewport: { width: 900, height: 700 },
    deviceScaleFactor: 1,
    locale: "he-IL",
    timezoneId: "Asia/Jerusalem",
    ...(executablePath ? { launchOptions: { executablePath } } : {}),
  },
  webServer: {
    command: `pnpm exec vite preview --outDir storybook-static --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}/iframe.html`,
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
