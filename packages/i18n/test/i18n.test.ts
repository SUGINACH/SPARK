import { describe, expect, it } from "vitest";
import { createTranslator } from "../src/index";

describe("translator", () => {
  const t = createTranslator("he");

  it("translates with parameters and isolates numbers", () => {
    expect(t.t("nav.customers")).toBe("לקוחות");
    expect(t.t("home.greeting", { name: "דנה" })).toBe("שלום, דנה");
    expect(t.t("analysis.minutes", { n: 15 })).toBe("⁨15⁩ דקות");
    expect(t.dir).toBe("rtl");
  });

  it("formats numbers, shekels and percentages for Israel", () => {
    expect(t.number(1234567)).toBe("⁨1,234,567⁩");
    expect(t.ils(1500)).toMatch(/1,500/);
    expect(t.ilsCompact(436_535)).toMatch(/436\.5K/);
    expect(t.ilsCompact(0)).toMatch(/^⁨\D*0\D*⁩$/);
    expect(t.percent(0.1234)).toBe("⁨12.3%⁩");
    expect(t.date("2026-12-10T10:00:00Z")).toBe("10.12.2026");
  });

  it("falls back to Hebrew for missing English strings", () => {
    const e = createTranslator("en");
    expect(e.t("nav.home")).toBe("Home");
    expect(e.t("analysis.quality")).toBe("איכות הנתונים");
    expect(e.dir).toBe("ltr");
  });
});
