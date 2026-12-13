import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Every file opens a PGlite database and runs the migrations in its beforeAll hook; on a two-core
    // CI runner that can take longer than the 10 s default. The tests themselves keep their own timeouts.
    hookTimeout: 30_000,
  },
});
