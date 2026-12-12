import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { app, BrowserWindow, dialog, ipcMain, Menu, shell, type MenuItemConstructorOptions } from "electron";
import { findBrowser, isExternal } from "./shell";

/**
 * SPARK for Windows. The main process starts the whole SPARK server (apps/api, src/desktop/server.ts) on
 * 127.0.0.1 with its database in the user's app-data folder, and opens one window on it. The window is
 * sandboxed without Node; its preload only asks for the owner's session (preload.ts).
 */

interface DesktopServer {
  url: string;
  session: { tenantId: string; token: string };
  close(): Promise<void>;
}

const here = dirname(fileURLToPath(import.meta.url));
let server: DesktopServer | null = null;
let win: BrowserWindow | null = null;

if (!app.requestSingleInstanceLock()) app.quit();

function menu(dataDir: string): Menu {
  const template: MenuItemConstructorOptions[] = [
    {
      label: "קובץ",
      submenu: [
        { label: "פתיחת תיקיית הנתונים", click: () => void shell.openPath(dataDir) },
        { type: "separator" },
        { role: "quit", label: "יציאה" },
      ],
    },
    {
      label: "עריכה",
      submenu: [
        { role: "undo", label: "ביטול פעולה" },
        { role: "redo", label: "ביצוע שוב" },
        { type: "separator" },
        { role: "cut", label: "גזירה" },
        { role: "copy", label: "העתקה" },
        { role: "paste", label: "הדבקה" },
        { role: "selectAll", label: "בחירת הכל" },
      ],
    },
    {
      label: "תצוגה",
      submenu: [
        { role: "reload", label: "רענון" },
        { role: "resetZoom", label: "גודל רגיל" },
        { role: "zoomIn", label: "הגדלה" },
        { role: "zoomOut", label: "הקטנה" },
        { type: "separator" },
        { role: "togglefullscreen", label: "מסך מלא" },
        { role: "toggleDevTools", label: "כלי פיתוח" },
      ],
    },
    {
      label: "עזרה",
      submenu: [
        {
          label: "אודות SPARK",
          click: () =>
            void dialog.showMessageBox({
              title: "SPARK",
              message: `SPARK ${app.getVersion()}`,
              detail: `הנתונים נשמרים במחשב הזה, בתיקייה:\n${dataDir}`,
            }),
        },
      ],
    },
  ];
  return Menu.buildFromTemplate(template);
}

async function start(): Promise<void> {
  const dataDir = join(app.getPath("userData"), "data");
  const { startDesktopServer } = (await import(pathToFileURL(join(here, "server", "desktop.mjs")).href)) as {
    startDesktopServer: (o: {
      dataDir: string;
      webDir: string;
      chromePath: string | null;
      log: (m: string) => void;
    }) => Promise<DesktopServer>;
  };
  server = await startDesktopServer({
    dataDir,
    webDir: join(here, "web"),
    chromePath: findBrowser(process.env, existsSync),
    log: (m) => console.warn(`[spark] ${m}`),
  });
  const own = server.url;
  Menu.setApplicationMenu(menu(dataDir));

  win = new BrowserWindow({
    width: 1320,
    height: 880,
    minWidth: 960,
    minHeight: 640,
    title: "SPARK",
    backgroundColor: "#f6f8fa",
    show: false,
    webPreferences: {
      preload: join(here, "preload.cjs"),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      spellcheck: false,
    },
  });
  // the owner's session goes to this window only, and only while it shows the app's own address
  ipcMain.on("spark:session", (event) => {
    const ok = event.sender.id === win?.webContents.id && event.senderFrame?.url.startsWith(own);
    event.returnValue = ok ? JSON.stringify(server!.session) : "";
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (isExternal(url, own)) void shell.openExternal(url);
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (event, url) => {
    if (url.startsWith(own)) return;
    event.preventDefault();
    if (isExternal(url, own)) void shell.openExternal(url);
  });
  win.once("ready-to-show", () => win?.show());
  await win.loadURL(own);
}

app.on("second-instance", () => {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.focus();
});

app.on("window-all-closed", () => {
  const closing = server?.close() ?? Promise.resolve();
  server = null;
  void closing.finally(() => app.quit());
});

app
  .whenReady()
  .then(start)
  .catch((err: unknown) => {
    dialog.showErrorBox(
      "SPARK",
      `SPARK לא הצליח לעלות:\n${err instanceof Error ? err.message : String(err)}`,
    );
    app.quit();
  });
