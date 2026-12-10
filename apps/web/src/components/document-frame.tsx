import { useCallback, useRef, useState } from "react";

/**
 * Shows a server-rendered document (a proposal) in a sandboxed frame: no scripts run inside it, and its
 * styles cannot leak into the app. The frame grows to the document's height so the page scrolls as one.
 */
export function DocumentFrame({ html, title }: { html: string; title: string }) {
  const ref = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState(900);
  const fit = useCallback(() => {
    const doc = ref.current?.contentDocument;
    if (doc) setHeight(Math.max(400, doc.documentElement.scrollHeight + 8));
  }, []);
  return (
    <iframe
      ref={ref}
      className="document-frame"
      title={title}
      srcDoc={html}
      sandbox="allow-same-origin"
      onLoad={fit}
      style={{ blockSize: `${height}px` }}
    />
  );
}

/** A file name from a title, without the characters file systems refuse. */
export function safeFileName(name: string, ext: string): string {
  const clean = name
    // eslint-disable-next-line no-control-regex -- control characters are what is removed
    .replace(/[\\/:*?"<>|\u0000-\u001F]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);
  return `${clean || "export"}.${ext}`;
}

/** Saves a blob (e.g. a PDF from the API) under a file name. */
export function saveBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
