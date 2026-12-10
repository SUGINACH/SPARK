const fmt = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Jerusalem",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** Today's civil date in Israel (YYYY-MM-DD). `now` is injectable for tests. */
export function todayInIsrael(now: Date = new Date()): string {
  return fmt.format(now);
}
