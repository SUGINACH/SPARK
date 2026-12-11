/**
 * A story's text follows the toolbar: Hebrew right to left, English left to right. All names, figures and
 * places in the stories are made up.
 */
export interface StoryGlobals {
  globals: Record<string, unknown>;
}

export const isLtr = (ctx: StoryGlobals) => ctx.globals.dir === "ltr";

/** say(ctx)("שמירה", "Save") */
export const say =
  (ctx: StoryGlobals) =>
  (he: string, en: string): string =>
    isLtr(ctx) ? en : he;

export const dirOf = (ctx: StoryGlobals): "rtl" | "ltr" => (isLtr(ctx) ? "ltr" : "rtl");

/**
 * A number set apart from the text around it (first-strong isolate), as the app's formatters do: "−10%"
 * stays "−10%" in a Hebrew sentence instead of becoming "10%−".
 */
export const iso = (s: string) => `\u2068${s}\u2069`;

/** Whole numbers with grouping, in the story's language. */
export const whole = (ctx: StoryGlobals) => {
  const f = new Intl.NumberFormat(isLtr(ctx) ? "en-US" : "he-IL", { maximumFractionDigits: 0 });
  return (v: number) => iso(f.format(v));
};

/** Shekels, whole, in the story's language. */
export const shekels = (ctx: StoryGlobals) => {
  const f = new Intl.NumberFormat(isLtr(ctx) ? "en-US" : "he-IL", {
    style: "currency",
    currency: "ILS",
    maximumFractionDigits: 0,
  });
  return (v: number) => iso(f.format(v));
};
