import { en } from "./en";
import { he, type MessageKey } from "./he";

export type { MessageKey } from "./he";
export type Locale = "he" | "en";

const DICTS: Record<Locale, Partial<Record<MessageKey, string>>> = { he, en };
const LOCALE_TAG: Record<Locale, string> = { he: "he-IL", en: "en-IL" };

/** Unicode isolation for numbers and Latin text inside right-to-left sentences. */
const FSI = "⁨";
const PDI = "⁩";
export const isolate = (s: string) => `${FSI}${s}${PDI}`;

export interface Translator {
  locale: Locale;
  dir: "rtl" | "ltr";
  t(key: MessageKey, params?: Record<string, string | number>): string;
  number(value: number, digits?: number): string;
  ils(value: number): string;
  /** Shekels in short form for axis ticks (436.5K ₪). */
  ilsCompact(value: number): string;
  kwh(value: number): string;
  percent(ratio: number, digits?: number): string;
  date(value: Date | string): string;
  dateTime(value: Date | string): string;
}

export function createTranslator(locale: Locale = "he"): Translator {
  const tag = LOCALE_TAG[locale];
  const nf = (digits: number) =>
    new Intl.NumberFormat(tag, { maximumFractionDigits: digits, minimumFractionDigits: 0 });
  const cache = new Map<number, Intl.NumberFormat>();
  const fmt = (v: number, digits: number) => {
    let f = cache.get(digits);
    if (!f) {
      f = nf(digits);
      cache.set(digits, f);
    }
    return f.format(v);
  };
  const ilsFormat = new Intl.NumberFormat(tag, {
    style: "currency",
    currency: "ILS",
    maximumFractionDigits: 0,
  });
  const ilsCompactFormat = new Intl.NumberFormat(tag, {
    style: "currency",
    currency: "ILS",
    notation: "compact",
    maximumFractionDigits: 1,
    minimumFractionDigits: 0,
  });
  const dateFormat = new Intl.DateTimeFormat(tag, {
    timeZone: "Asia/Jerusalem",
    day: "numeric",
    month: "numeric",
    year: "numeric",
  });
  const dateTimeFormat = new Intl.DateTimeFormat(tag, {
    timeZone: "Asia/Jerusalem",
    day: "numeric",
    month: "numeric",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
  return {
    locale,
    dir: locale === "he" ? "rtl" : "ltr",
    t(key, params) {
      const template = DICTS[locale][key] ?? he[key] ?? key;
      if (!params) return template;
      return template.replace(/\{(\w+)\}/g, (_, name: string) => {
        const v = params[name];
        return v === undefined ? `{${name}}` : typeof v === "number" ? isolate(fmt(v, 2)) : String(v);
      });
    },
    number: (v, digits = 0) => isolate(fmt(v, digits)),
    ils: (v) => isolate(ilsFormat.format(v)),
    ilsCompact: (v) => isolate(ilsCompactFormat.format(v)),
    kwh: (v) => isolate(`${fmt(v, v < 100 ? 1 : 0)} קוט"ש`),
    percent: (ratio, digits = 1) => isolate(`${fmt(ratio * 100, digits)}%`),
    date: (v) => dateFormat.format(typeof v === "string" ? new Date(v) : v),
    dateTime: (v) => dateTimeFormat.format(typeof v === "string" ? new Date(v) : v),
  };
}
