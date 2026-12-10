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
