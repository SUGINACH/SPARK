// Runs in the window before the web app (sandboxed): signs the computer's owner in. The server made the
// owner's token at start-up and hands it over only to this window (main.ts checks the sender).
import { ipcRenderer } from "electron";

const session: unknown = ipcRenderer.sendSync("spark:session");
if (typeof session === "string" && session) {
  window.sessionStorage.setItem("spark.session", session);
  window.sessionStorage.setItem("spark.desktop", "1");
}
