import { defineConfig } from "vitest/config";

/** Performance budgets (NFR-01): run alone, without coverage instrumentation. */
export default defineConfig({
  test: {
    include: ["perf/**/*.test.ts"],
    testTimeout: 60_000,
    fileParallelism: false,
  },
});
