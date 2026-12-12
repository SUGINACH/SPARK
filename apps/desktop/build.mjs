// SPARK for Windows: assembles app/, the folder electron-builder packs (electron-builder.yml).
//   app/main.mjs, app/preload.cjs   the Electron main process and the window's preload
//   app/server/desktop.mjs           the SPARK API (src/desktop/server.ts), with the job worker next to it
//   app/web/                         the web app's build, without source maps
//   app/package.json                 the API's third-party packages, installed by `npm install` in app/
// Workspace packages (@spark/*) are bundled; third-party packages stay as packages, as in the API's build.
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { build } from "esbuild";

const out = "app";
const workspaceOnly = {
  name: "external-node-modules",
  setup(b) {
    b.onResolve({ filter: /^[^./]/ }, (args) => {
      if (args.path.startsWith("@spark/") || args.path.startsWith("node:")) return undefined;
      return { path: args.path, external: true };
    });
  },
};

if (!existsSync("../web/dist/index.html")) {
  throw new Error("Build the web app first: pnpm --filter @spark/web build");
}
rmSync(out, { recursive: true, force: true });
mkdirSync(`${out}/server`, { recursive: true });

await build({
  entryPoints: {
    desktop: "../api/src/desktop/server.ts",
    // background jobs run in worker threads that load it next to desktop.mjs (src/jobs/runner.ts)
    "job-worker": "../api/src/jobs/job-worker.ts",
  },
  outdir: `${out}/server`,
  outExtension: { ".js": ".mjs" },
  bundle: true,
  platform: "node",
  target: "node22",
  format: "esm",
  loader: { ".json": "json", ".sql": "text" },
  plugins: [workspaceOnly],
  logLevel: "warning",
});
await build({
  entryPoints: { main: "src/main.ts" },
  outdir: out,
  outExtension: { ".js": ".mjs" },
  bundle: true,
  platform: "node",
  target: "node22",
  format: "esm",
  external: ["electron"],
  logLevel: "warning",
});
await build({
  entryPoints: { preload: "src/preload.ts" },
  outdir: out,
  outExtension: { ".js": ".cjs" },
  bundle: true,
  platform: "node",
  format: "cjs",
  external: ["electron"],
  logLevel: "warning",
});

cpSync("../web/dist", `${out}/web`, { recursive: true, filter: (src) => !src.endsWith(".map") });

const api = JSON.parse(readFileSync("../api/package.json", "utf8"));
const self = JSON.parse(readFileSync("package.json", "utf8"));
const dependencies = Object.fromEntries(
  Object.entries(api.dependencies).filter(([name]) => !name.startsWith("@spark/")),
);
writeFileSync(
  `${out}/package.json`,
  JSON.stringify(
    {
      name: "spark",
      productName: "SPARK",
      version: self.version,
      description: "SPARK",
      author: "SPARK",
      license: "UNLICENSED",
      type: "module",
      main: "main.mjs",
      dependencies,
    },
    null,
    2,
  ) + "\n",
);
console.log(`app/ is ready: ${Object.keys(dependencies).length} packages to install with npm`);
