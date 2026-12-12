/**
 * The Windows app's decisions that need no Electron, kept here so they can be tested: which browser makes
 * proposal PDFs, and which addresses leave the app for the user's own browser or mail program.
 */

/** Edge comes with Windows 10 and 11; Chrome if it is there instead. Null: PDFs are not offered. */
export function findBrowser(
  env: Record<string, string | undefined>,
  exists: (path: string) => boolean,
): string | null {
  const roots = [env["ProgramFiles(x86)"], env.ProgramFiles, env.LOCALAPPDATA].filter(
    (r): r is string => !!r,
  );
  const candidates = [
    ...roots.map((r) => `${r}\\Microsoft\\Edge\\Application\\msedge.exe`),
    ...roots.map((r) => `${r}\\Google\\Chrome\\Application\\chrome.exe`),
  ];
  return candidates.find((p) => exists(p)) ?? null;
}

/** An address for the user's browser, phone dialer or mail program, never for the app's own window. */
export function isExternal(url: string, own: string): boolean {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  if (u.origin === new URL(own).origin) return false;
  return ["https:", "http:", "mailto:", "tel:"].includes(u.protocol);
}
