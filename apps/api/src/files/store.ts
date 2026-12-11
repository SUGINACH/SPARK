import { MAX_FILE_BYTES, MAX_THUMBNAIL_BYTES } from "@spark/domain";
import { eq } from "drizzle-orm";
import type { Tx } from "../db/database";
import { files } from "../db/schema";
import { HttpError, notFound } from "../http/errors";
import { sha256 } from "../util/hash";

/**
 * Files (B-06): the type comes from the content, never from the name or the browser; a name only has to agree.
 * Kept in the database (bytea) until a cloud object store is chosen; downloads are always attachments.
 * Malware scanning is not here yet (T-05): it belongs to the deployment (for example ClamAV in front).
 */
export interface Sniffed {
  kind: "pdf" | "png" | "jpeg" | "webp" | "heic" | "xlsx" | "csv" | "epw";
  contentType: string;
}

const starts = (b: Uint8Array, sig: number[], at = 0) => sig.every((v, i) => b[at + i] === v);
const ascii = (b: Uint8Array, from: number, to: number) => String.fromCharCode(...b.subarray(from, to));

export function sniff(bytes: Uint8Array, name: string): Sniffed | null {
  const ext = name.toLowerCase().split(".").pop() ?? "";
  if (starts(bytes, [0x25, 0x50, 0x44, 0x46, 0x2d])) return { kind: "pdf", contentType: "application/pdf" };
  if (starts(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
    return { kind: "png", contentType: "image/png" };
  if (starts(bytes, [0xff, 0xd8, 0xff])) return { kind: "jpeg", contentType: "image/jpeg" };
  if (ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 12) === "WEBP")
    return { kind: "webp", contentType: "image/webp" };
  if (ascii(bytes, 4, 8) === "ftyp" && ["heic", "heix", "hevc", "mif1", "msf1"].includes(ascii(bytes, 8, 12)))
    return { kind: "heic", contentType: "image/heic" };
  if (starts(bytes, [0x50, 0x4b, 0x03, 0x04]) && ext === "xlsx")
    return { kind: "xlsx", contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" };
  if ((ext === "csv" || ext === "txt") && !bytes.subarray(0, 65_536).includes(0))
    return { kind: "csv", contentType: "text/csv" };
  // a typical-year weather file (E-09): text, starting with its LOCATION line
  if (
    ext === "epw" &&
    ascii(bytes, 0, 8).toUpperCase() === "LOCATION" &&
    !bytes.subarray(0, 65_536).includes(0)
  )
    return { kind: "epw", contentType: "text/plain" };
  return null;
}

/** Decodes a base64 upload, checks its size and type. */
export function readUpload(name: string, base64: string): { bytes: Uint8Array; type: Sniffed } {
  const bytes = new Uint8Array(Buffer.from(base64.replace(/\s/g, ""), "base64"));
  if (bytes.length === 0) throw new HttpError(400, "EMPTY_FILE", "The file is empty.");
  if (bytes.length > MAX_FILE_BYTES)
    throw new HttpError(413, "FILE_TOO_LARGE", "The file is larger than 10 MB.");
  const type = sniff(bytes, name);
  if (!type) {
    throw new HttpError(
      415,
      "UNSUPPORTED_FILE_TYPE",
      "Send a PDF, a photo (JPEG, PNG, WebP, HEIC), an IEC meter file (CSV or XLSX), or an EPW weather file.",
    );
  }
  return { bytes, type };
}

const IMAGE_KINDS = new Set(["png", "jpeg", "webp", "heic"]);

/**
 * A thumbnail sent with an image (B-06): kept only when the file is an image and the thumbnail is a JPEG,
 * WebP or PNG of at most 64 KB; anything else is dropped (the file is still kept, without a preview).
 */
export function readThumbnail(
  base64: string | undefined,
  file: Sniffed,
): { bytes: Uint8Array; contentType: string } | null {
  if (!base64 || !IMAGE_KINDS.has(file.kind)) return null;
  const bytes = new Uint8Array(Buffer.from(base64, "base64"));
  if (bytes.length === 0 || bytes.length > MAX_THUMBNAIL_BYTES) return null;
  const type = sniff(bytes, "thumbnail");
  if (!type || !["png", "jpeg", "webp"].includes(type.kind)) return null;
  return { bytes, contentType: type.contentType };
}

export interface StoredFile {
  tenantId: string;
  projectId: string;
  name: string;
  origin: "staff" | "portal";
  intakeLinkId?: string | null;
  createdBy: string | null;
}

export async function putFile(
  t: Tx,
  meta: StoredFile,
  bytes: Uint8Array,
  type: Sniffed,
  thumbnail: { bytes: Uint8Array; contentType: string } | null = null,
) {
  const [row] = await t
    .insert(files)
    .values({
      ...(thumbnail ? { thumbnail: thumbnail.bytes, thumbnailType: thumbnail.contentType } : {}),
      tenantId: meta.tenantId,
      projectId: meta.projectId,
      name: meta.name,
      contentType: type.contentType,
      sizeBytes: bytes.length,
      sha256: sha256(bytes),
      data: bytes,
      origin: meta.origin,
      intakeLinkId: meta.intakeLinkId ?? null,
      createdBy: meta.createdBy,
    })
    .returning({
      id: files.id,
      projectId: files.projectId,
      name: files.name,
      contentType: files.contentType,
      sizeBytes: files.sizeBytes,
      origin: files.origin,
      intakeLinkId: files.intakeLinkId,
      thumbnailType: files.thumbnailType,
      createdAt: files.createdAt,
    });
  return fileDto(row!);
}

export const FILE_COLUMNS = {
  id: files.id,
  projectId: files.projectId,
  name: files.name,
  contentType: files.contentType,
  sizeBytes: files.sizeBytes,
  origin: files.origin,
  intakeLinkId: files.intakeLinkId,
  thumbnailType: files.thumbnailType,
  createdAt: files.createdAt,
};

export function fileDto(r: {
  id: string;
  projectId: string;
  name: string;
  contentType: string;
  sizeBytes: number;
  origin: string;
  intakeLinkId: string | null;
  thumbnailType?: string | null;
  createdAt: Date;
}) {
  return {
    id: r.id,
    projectId: r.projectId,
    name: r.name,
    contentType: r.contentType,
    sizeBytes: r.sizeBytes,
    origin: r.origin as "staff" | "portal",
    fromDataForm: r.intakeLinkId !== null,
    hasThumbnail: !!r.thumbnailType,
    createdAt: r.createdAt.toISOString(),
  };
}

/** A file with its content. */
export async function loadFile(t: Tx, id: string) {
  const [row] = await t.select().from(files).where(eq(files.id, id));
  if (!row) throw notFound("File");
  return { ...row, data: new Uint8Array(row.data) };
}
