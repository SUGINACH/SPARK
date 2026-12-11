import { describe, expect, it } from "vitest";
import { CELL, comparePictures, inkPictureFromRgba, TOLERANCE } from "../visual/ink";

/** An RGBA image of w × h pixels, grey level from paint(x, y) (0 black, 255 white). */
function image(w: number, h: number, paint: (x: number, y: number) => number): Uint8Array {
  const px = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const v = paint(x, y);
      px.set([v, v, v, 255], (y * w + x) * 4);
    }
  }
  return px;
}

/** A picture text of the given size and squares (a digit per square). */
const picture = (w: number, h: number, rows: string[]) => `${w}x${h}\n${rows.join("\n")}\n`;

describe("ink pictures", () => {
  it("writes each square as how dark it is, 0 to z", () => {
    const w = CELL * 3;
    const px = image(w, CELL, (x) => (x < CELL ? 0 : x < 2 * CELL ? 255 : 128));
    expect(inkPictureFromRgba(w, CELL, px)).toBe(`${w}x${CELL}\nz0h\n`);
  });

  it("averages a partial square at the edge over its own pixels", () => {
    expect(
      inkPictureFromRgba(
        CELL + 2,
        2,
        image(CELL + 2, 2, () => 0),
      ),
    ).toBe(`${CELL + 2}x2\nzz\n`);
  });

  it("accepts small differences and a few changed squares", () => {
    const ref = picture(
      240,
      240,
      Array.from({ length: 10 }, () => "0000000000"),
    );
    const near = picture(242, 238, ["1111111111", ...Array.from({ length: 9 }, () => "0000000000")]);
    expect(comparePictures(ref, near)).toBeNull();
    const fewOff = picture(240, 240, ["zzz0000000", ...Array.from({ length: 9 }, () => "0000000000")]);
    expect(comparePictures(ref, fewOff)).toBeNull();
    expect(TOLERANCE).toBeLessThan(35);
  });

  it("reports a moved or missing element, with a map of where", () => {
    const ref = picture(
      240,
      240,
      Array.from({ length: 10 }, (_, r) => (r === 2 ? "00zzzz0000" : "0000000000")),
    );
    const moved = picture(
      240,
      240,
      Array.from({ length: 10 }, (_, r) => (r === 2 ? "000000zzzz" : "0000000000")),
    );
    const message = comparePictures(ref, moved);
    expect(message).toMatch(/^8 of the 8 squares of 24 px with something in them changed \(at most 3 may\)/);
    // the map's third row: the old place and the new one
    expect(message!.split("\n")[3]).toBe("..########");
  });

  it("reports a page that grew or shrank", () => {
    const ref = picture(
      240,
      240,
      Array.from({ length: 10 }, () => "0000000000"),
    );
    expect(
      comparePictures(
        ref,
        picture(
          240,
          300,
          Array.from({ length: 13 }, () => "0000000000"),
        ),
      ),
    ).toMatch(/240×300 px; the reference is 240×240/);
  });
});
