/**
 * Ink pictures: a page cut into squares, each square written as how dark it is. Two renderings of the same
 * layout give almost the same picture even when anti-aliasing differs; a moved, missing or mirrored element
 * does not. A picture is text: its size in pixels on the first line, then one line per row of squares, one
 * base-36 digit (0 white to z black) per square, so a reference file's diff shows where a change is.
 */

/** Squares of this many pixels (screenshots are taken at device scale 1, so CSS pixels). */
export const CELL = 24;
const LEVELS = 35;
/**
 * How many levels (of 35) a square may move before it counts as changed. Rendering the catalog with other
 * font hinting and without sub-pixel positioning moved no square by more than 1.
 */
export const TOLERANCE = 2;
/** How many squares with something in them may change: 1% of them, and at least 3. */
const CHANGED_SHARE = 0.01;
const CHANGED_MIN = 3;
/** How many pixels the page may grow or shrink by in each direction. */
const SIZE_SLACK = 4;

/** From RGBA pixels (4 bytes each, row by row). Darkness is 1 − luma (Rec. 709 weights). */
export function inkPictureFromRgba(width: number, height: number, rgba: Uint8Array): string {
  const cols = Math.ceil(width / CELL);
  const rows = Math.ceil(height / CELL);
  const lines = [`${width}x${height}`];
  for (let r = 0; r < rows; r++) {
    let line = "";
    for (let c = 0; c < cols; c++) {
      let sum = 0;
      let n = 0;
      for (let y = r * CELL; y < Math.min(height, (r + 1) * CELL); y++) {
        for (let x = c * CELL; x < Math.min(width, (c + 1) * CELL); x++) {
          const i = (y * width + x) * 4;
          sum += 1 - (0.2126 * rgba[i]! + 0.7152 * rgba[i + 1]! + 0.0722 * rgba[i + 2]!) / 255;
          n++;
        }
      }
      line += Math.round((sum / n) * LEVELS).toString(36);
    }
    lines.push(line);
  }
  return `${lines.join("\n")}\n`;
}

interface Picture {
  width: number;
  height: number;
  rows: number[][];
}

function parse(text: string): Picture {
  const [size, ...lines] = text.trim().split("\n");
  const m = /^(\d+)x(\d+)$/.exec(size ?? "");
  if (!m) throw new Error("Not an ink picture: the first line must be the size, e.g. 900x700.");
  return {
    width: Number(m[1]),
    height: Number(m[2]),
    rows: lines.map((l) => [...l].map((ch) => parseInt(ch, 36))),
  };
}

/** null when the actual picture matches the reference; otherwise what changed, with a map of where. */
export function comparePictures(reference: string, actual: string): string | null {
  const a = parse(reference);
  const b = parse(actual);
  if (Math.abs(a.width - b.width) > SIZE_SLACK || Math.abs(a.height - b.height) > SIZE_SLACK) {
    return `The page measures ${b.width}×${b.height} px; the reference is ${a.width}×${a.height}.`;
  }
  const rows = Math.min(a.rows.length, b.rows.length);
  const cols = Math.min(a.rows[0]?.length ?? 0, b.rows[0]?.length ?? 0);
  // the page's own colour is the level most squares of the reference have; the rest have something in them
  const counts = new Map<number, number>();
  for (const row of a.rows) for (const v of row) counts.set(v, (counts.get(v) ?? 0) + 1);
  const page = [...counts].sort((x, y) => y[1] - x[1])[0]?.[0] ?? 0;
  let changed = 0;
  let content = 0;
  const map: string[] = [];
  for (let r = 0; r < rows; r++) {
    let line = "";
    for (let c = 0; c < cols; c++) {
      const va = a.rows[r]![c]!;
      const vb = b.rows[r]![c]!;
      if (va !== page || vb !== page) content++;
      const off = Math.abs(va - vb) > TOLERANCE;
      if (off) changed++;
      line += off ? "#" : ".";
    }
    map.push(line);
  }
  const allowed = Math.max(CHANGED_MIN, Math.floor(content * CHANGED_SHARE));
  if (changed <= allowed) return null;
  return `${changed} of the ${content} squares of ${CELL} px with something in them changed (at most ${allowed} may). Where (# changed):\n${map.join("\n")}`;
}
