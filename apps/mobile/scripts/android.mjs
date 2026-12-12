// The Android project (Capacitor) is made from Capacitor's template when missing, then given the built
// web app (dist/). The APK itself is built by Gradle in GitHub Actions (.github/workflows/apps.yml).
import { execFileSync } from "node:child_process";
import { cpSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
if (!existsSync(join(root, "dist", "index.html"))) throw new Error("Build the web app first: pnpm build");
const cap = (...args) =>
  execFileSync("npx", ["cap", ...args], { cwd: root, stdio: "inherit", shell: process.platform === "win32" });
if (!existsSync(join(root, "android"))) cap("add", "android");
// the logo as the launcher icon and on the splash screen, over the template's
cpSync(join(root, "resources", "android", "res"), join(root, "android", "app", "src", "main", "res"), {
  recursive: true,
});
cap("sync", "android");
