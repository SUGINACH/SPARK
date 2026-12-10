/**
 * Local (Asia/Jerusalem) calendar labels for UTC hour indices, using the browser's IANA data (no DST rules
 * of our own, ADR-0005). Display only: all calculations happen in the engine on the server.
 */
const fmt = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Jerusalem",
  hourCycle: "h23",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
});

export interface LocalHour {
  dayKey: string; // YYYY-MM-DD
  hour: number;
}

export function localHours(startHour: number, count: number): LocalHour[] {
  const out: LocalHour[] = new Array(count);
  for (let i = 0; i < count; i++) {
    const parts = fmt.formatToParts(new Date((startHour + i) * 3_600_000));
    const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
    out[i] = { dayKey: `${get("year")}-${get("month")}-${get("day")}`, hour: Number(get("hour")) };
  }
  return out;
}

const monthFmt = new Intl.DateTimeFormat("he-IL", { month: "short", timeZone: "UTC" });

/** "2026-03" → "מרץ" (short Hebrew month). */
export function monthLabel(key: string): string {
  const [y, m] = key.split("-").map(Number);
  return monthFmt.format(new Date(Date.UTC(y!, m! - 1, 15)));
}

/** Decode a CSV file: UTF-8 first, then Windows-1255 (older Hebrew exports). */
export async function readTextFile(file: File): Promise<string> {
  const buf = await file.arrayBuffer();
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(buf);
  } catch {
    return new TextDecoder("windows-1255").decode(buf);
  }
}
