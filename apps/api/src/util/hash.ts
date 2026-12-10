import { createHash } from "node:crypto";

/** SHA-256 as lowercase hex: link tokens are stored only as this, and documents are fingerprinted with it. */
export const sha256 = (s: string | Uint8Array) => createHash("sha256").update(s).digest("hex");
