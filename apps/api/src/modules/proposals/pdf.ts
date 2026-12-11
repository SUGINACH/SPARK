import { chromium, type Browser } from "playwright-core";
import { traced } from "../../telemetry";

/** Turns a self-contained HTML document into a PDF (Q-05). */
export interface PdfRenderer {
  render(html: string): Promise<Buffer>;
  close(): Promise<void>;
}

/**
 * Headless Chromium through playwright-core. One browser per process, one isolated context per document,
 * JavaScript off and every network request refused: the document is self-contained (fonts embedded).
 */
export function chromiumPdf(options: { executablePath?: string; concurrency?: number } = {}): PdfRenderer {
  let browser: Promise<Browser> | null = null;
  // a few documents at a time: each is a Chromium page, and a burst of requests must not open dozens (Q-05)
  const limit = Math.max(1, options.concurrency ?? 2);
  let running = 0;
  const waiting: (() => void)[] = [];
  const acquire = () =>
    running < limit ? (running++, Promise.resolve()) : new Promise<void>((resolve) => waiting.push(resolve));
  // a finished render hands its place to the next one waiting
  const release = () => {
    const next = waiting.shift();
    if (next) next();
    else running--;
  };
  const launch = () =>
    chromium.launch({
      headless: true,
      ...(options.executablePath ? { executablePath: options.executablePath } : {}),
    });
  async function renderNow(html: string): Promise<Buffer> {
    await acquire();
    try {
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
    } finally {
      release();
    }
  }
  return {
    render: (html) => traced("pdf.render", { "spark.html_bytes": html.length }, () => renderNow(html)),
    async close() {
      if (browser) await (await browser).close().catch(() => undefined);
      browser = null;
    },
  };
}
