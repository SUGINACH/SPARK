import { describe, expect, it } from "vitest";
import { findBrowser, isExternal } from "../src/shell";

describe("the Windows app's shell", () => {
  const env = {
    "ProgramFiles(x86)": "C:\\Program Files (x86)",
    ProgramFiles: "C:\\Program Files",
    LOCALAPPDATA: "C:\\Users\\u\\AppData\\Local",
  };

  it("makes PDFs with Edge, else Chrome, else not at all", () => {
    const edge = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
    const chrome = "C:\\Users\\u\\AppData\\Local\\Google\\Chrome\\Application\\chrome.exe";
    expect(findBrowser(env, (p) => p === edge || p === chrome)).toBe(edge);
    expect(findBrowser(env, (p) => p === chrome)).toBe(chrome);
    expect(findBrowser(env, () => false)).toBeNull();
    expect(findBrowser({}, () => true)).toBeNull();
  });

  it("sends links out of the app to the browser, phone or mail program, and keeps its own", () => {
    const own = "http://127.0.0.1:51234";
    expect(isExternal("https://wa.me/972500000000?text=x", own)).toBe(true);
    expect(isExternal("mailto:someone@example.com", own)).toBe(true);
    expect(isExternal("tel:+972500000000", own)).toBe(true);
    expect(isExternal("http://127.0.0.1:51234/projects", own)).toBe(false);
    expect(isExternal("file:///C:/Windows/system32/calc.exe", own)).toBe(false);
    expect(isExternal("javascript:alert(1)", own)).toBe(false);
    expect(isExternal("not a url", own)).toBe(false);
  });
});
