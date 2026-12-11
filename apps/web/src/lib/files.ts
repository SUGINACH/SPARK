/** Reading files the user picks: text in Hebrew encodings, and binary files sent as base64. */

/** File bytes as base64, in chunks (a large file would overflow one call's arguments). */
export function toBase64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/** Text from bytes: UTF-8 first, then Windows-1255 (older Hebrew exports). */
export function decodeText(bytes: Uint8Array): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1255").decode(bytes);
  }
}

/** A meter file as the API takes it: CSV text, or an Excel workbook in base64 (read by the server). */
export type MeterFileBody = { csv: string } | { xlsx: string };

/** An Excel 97-2003 workbook (.xls): the server reads .xlsx only, so the user is asked to save it again. */
export class OldExcelError extends Error {
  constructor() {
    super("Excel 97-2003 workbooks (.xls) are not read; save the file as .xlsx or .csv.");
    this.name = "OldExcelError";
  }
}

/** Largest workbook the API accepts, before base64 (its limit is 24 MB of base64). */
export const MAX_METER_XLSX_BYTES = 18 * 1024 * 1024;

/** The file's contents in the form the API takes, told apart by the file's first bytes, not its name. */
export async function readMeterFile(file: File): Promise<MeterFileBody> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  // a zip archive ("PK"): an .xlsx workbook
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) return { xlsx: toBase64(bytes) };
  // an OLE compound file: an .xls workbook
  if (bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0) {
    throw new OldExcelError();
  }
  return { csv: decodeText(bytes) };
}

/** The file types a meter file may be, for a file input's `accept`. */
export const METER_FILE_ACCEPT =
  ".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

/** A file's name without a meter file's extension. */
export const baseName = (name: string) => name.replace(/\.(csv|xlsx)$/i, "");

/**
 * A small preview of a photo (B-06), made in the browser so the server needs no image library: at most
 * `size` pixels on its long side, WebP or JPEG under 60 KB, as base64. Null when this browser cannot read
 * the image (HEIC outside Safari, a damaged file) or it is not an image: the file is still uploaded.
 */
export async function makeThumbnail(file: File, size = 320): Promise<string | null> {
  const image =
    /^image\/(jpeg|png|webp|hei[cf])$/i.test(file.type) || /\.(jpe?g|png|webp|hei[cf])$/i.test(file.name);
  if (!image || typeof createImageBitmap !== "function") return null;
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    return null;
  }
  const scale = Math.min(1, size / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  for (const [type, quality] of [
    ["image/webp", 0.8],
    ["image/jpeg", 0.8],
    ["image/jpeg", 0.55],
  ] as const) {
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));
    if (blob && blob.type === type && blob.size <= 60_000)
      return toBase64(new Uint8Array(await blob.arrayBuffer()));
  }
  return null;
}
