import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { comparePictures, inkPictureFromRgba } from "./ink";

/**
 * Every story of the catalog, right to left and left to right:
 *
 * 1. axe finds no WCAG 2.1 A/AA violation in it;
 * 2. its picture matches the reference in `baselines/`. The page is cut into squares of 24 px and each square
 *    keeps how dark it is (see ink.ts). A moved, missing or mirrored element, a missing font or the wrong
 *    direction changes many squares; anti-aliasing and another build of the browser change few or none. It is
 *    the idea of the proposal PDF's check (Q-05), so the test does not break on a new Chromium.
 *
 * After a change on purpose: `UPDATE_VISUAL=1 pnpm --filter @spark/ui visual`, and look at the diff of the
 * reference files (each is a small text picture) before committing them.
 */
const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));
const update = process.env.UPDATE_VISUAL === "1";

interface Entry {
  id: string;
  type: string;
  title: string;
  name: string;
}
const index = JSON.parse(readFileSync(here("../storybook-static/index.json"), "utf8")) as {
  entries: Record<string, Entry>;
};
const stories = Object.values(index.entries).filter((e) => e.type === "story");

for (const story of stories) {
  for (const dir of ["rtl", "ltr"] as const) {
    test(`${story.title}: ${story.name} (${dir})`, async ({ page }) => {
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await open(page, story.id, dir);
      expect(await page.evaluate(() => document.documentElement.dir)).toBe(dir);

      const picture = await pictureOf(page);
      const file = here(`./baselines/${story.id}.${dir}.txt`);
      if (update) {
        writeFileSync(file, picture);
      } else {
        expect(existsSync(file), `no reference picture; run with UPDATE_VISUAL=1`).toBe(true);
        expect(comparePictures(readFileSync(file, "utf8"), picture)).toBeNull();
      }

      const axe = await new AxeBuilder({ page })
        .include("#storybook-root")
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
        .analyze();
      expect(
        axe.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`),
      ).toEqual([]);
      expect(errors).toEqual([]);
    });
  }
}

async function open(page: Page, id: string, dir: "rtl" | "ltr"): Promise<void> {
  // a11y.manual: the catalog's own axe run stays off, so it does not collide with the one here
  await page.goto(`/iframe.html?id=${id}&viewMode=story&globals=dir:${dir};a11y.manual:!true`);
  await page.locator("#storybook-root > *").first().waitFor();
  // the fonts, then two frames for charts that size themselves to their box
  await page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  });
}

/** A screenshot of the whole page, read back by the browser itself into pixels, as an ink picture. */
async function pictureOf(page: Page): Promise<string> {
  const png = await page.screenshot({ fullPage: true, animations: "disabled", caret: "hide" });
  const { width, height, data } = await page.evaluate(async (b64) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const ctx = canvas.getContext("2d")!;
    ctx.drawImage(bitmap, 0, 0);
    const pixels = ctx.getImageData(0, 0, bitmap.width, bitmap.height).data;
    // base64 back to Node: an array of numbers this size would be slow to pass
    let s = "";
    for (let i = 0; i < pixels.length; i += 0x8000)
      s += String.fromCharCode(...pixels.subarray(i, i + 0x8000));
    return { width: bitmap.width, height: bitmap.height, data: btoa(s) };
  }, png.toString("base64"));
  return inkPictureFromRgba(width, height, Buffer.from(data, "base64"));
}
