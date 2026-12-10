import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);

/** Unicode ranges as published by @fontsource for each subset. */
const RANGES = {
  hebrew: "U+0307-0308,U+0590-05FF,U+200C-2010,U+20AA,U+25CC,U+FB1D-FB4F",
  latin:
    "U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD",
} as const;

let cache: string | undefined;

/**
 * @font-face rules with IBM Plex Sans Hebrew (OFL-1.1) embedded as data, so documents and PDFs look the same
 * everywhere and the PDF renderer needs no network or installed fonts.
 */
export function embeddedFontCss(): string {
  if (cache !== undefined) return cache;
  const rules: string[] = [];
  for (const subset of ["hebrew", "latin"] as const) {
    for (const weight of [400, 600, 700]) {
      const file = require.resolve(
        `@fontsource/ibm-plex-sans-hebrew/files/ibm-plex-sans-hebrew-${subset}-${weight}-normal.woff2`,
      );
      const data = readFileSync(file).toString("base64");
      rules.push(
        `@font-face{font-family:"IBM Plex Sans Hebrew";font-style:normal;font-weight:${weight};src:url(data:font/woff2;base64,${data}) format("woff2");unicode-range:${RANGES[subset]};}`,
      );
    }
  }
  cache = rules.join("\n");
  return cache;
}

/** Adds the embedded fonts to a stored document (documents are stored without them). */
export function withFonts(html: string): string {
  return html.replace("<style>", `<style>${embeddedFontCss()}\n`);
}
