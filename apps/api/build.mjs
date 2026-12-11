// Production build: one ESM file per entry. Workspace packages (@spark/*, TypeScript source) are bundled;
// third-party packages stay in node_modules (they are installed with `pnpm deploy --prod`).
import { build } from "esbuild";

const workspaceOnly = {
  name: "external-node-modules",
  setup(b) {
    b.onResolve({ filter: /^[^./]/ }, (args) => {
      if (args.path.startsWith("@spark/") || args.path.startsWith("node:")) return undefined;
      return { path: args.path, external: true };
    });
  },
};

await build({
  entryPoints: {
    server: "src/server.ts",
    // JOBS_MODE=worker: background work in its own processes (B-07)
    worker: "src/worker.ts",
    migrate: "src/db/migrate-cli.ts",
    // onboarding: a company and its first owner's invitation (docs/guide/admin.md)
    "create-company": "src/admin/create-company-cli.ts",
    seed: "src/dev/seed.ts",
    // worker threads load it next to server.mjs (src/jobs/runner.ts)
    "job-worker": "src/jobs/job-worker.ts",
  },
  outdir: "dist",
  outExtension: { ".js": ".mjs" },
  bundle: true,
  platform: "node",
  target: "node22",
  format: "esm",
  sourcemap: true,
  loader: { ".json": "json", ".sql": "text" },
  plugins: [workspaceOnly],
  logLevel: "info",
});
