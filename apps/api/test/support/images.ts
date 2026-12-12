/** A real 8×8 PNG (the server reads a picture's type from its first bytes). */
export const PNG_8x8 = Buffer.from(
  "89504e470d0a1a0a0000000d49484452000000080000000808020000004b6d29dc0000001149" +
    "444154789c633861a38115310c2d0900767b4b011b3bf9a70000000049454e44ae426082",
  "hex",
);
export const b64 = (b: Buffer | Uint8Array) => Buffer.from(b).toString("base64");
