import { chromium, type Browser } from "playwright-core";

/** Turns a self-contained HTML document into a PDF (Q-05). */
export interface PdfRenderer {
  render(html: string): Promise<Buffer>;
  close(): Promise<void>;
}

/**
 * Headless Chromium through playwright-core. One browser per process, one isolated context per document,
 * JavaScript off and every network request refused: the document is self-contained (fonts embedded).
 */
export function chromiumPdf(options: { executablePath?: string } = {}): PdfRenderer {
  let browser: Promise<Browser> | null = null;
  const launch = () =>
    chromium.launch({
      headless: true,
      ...(options.executablePath ? { executablePath: options.executablePath } : {}),
    });
  return {
    async render(html) {
      browser ??= launch().catch((e: unknown) => {
        browser = null;
        throw e;
      });
      const b = await browser;
      const context = await b.newContext({ javaScriptEnabled: false });
      try {
        await context.route("**/*", (route) => route.abort());
        const page = await context.newPage();
        await page.setContent(html, { waitUntil: "load" });
        return await page.pdf({ format: "A4", printBackground: true, preferCSSPageSize: true });
      } finally {
        await context.close();
      }
    },
    async close() {
      if (browser) await (await browser).close().catch(() => undefined);
      browser = null;
    },
  };
}
