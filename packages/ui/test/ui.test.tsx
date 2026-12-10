import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Badge, HourBars, StackedBars, TariffRibbon, TextField } from "../src/index";

afterEach(cleanup);

const labels = {
  title: "תעריף היום",
  peak: "פסגה",
  offPeak: "שפל",
  nowPeak: "עכשיו שעת פסגה",
  nowOffPeak: "עכשיו שעת שפל",
  season: "חורף",
};

describe("tariff ribbon", () => {
  it("marks peak hours and the current hour", () => {
    const { container } = render(
      <TariffRibbon peakHours={[17, 18, 19, 20, 21]} currentHour={18} labels={labels} />,
    );
    expect(container.querySelectorAll(".sp-ribbon__hour")).toHaveLength(24);
    expect(container.querySelectorAll(".sp-ribbon__hour--peak")).toHaveLength(5);
    expect(container.querySelector(".sp-ribbon__hour--now")?.getAttribute("title")).toBe("18:00 פסגה");
    expect(screen.getByText("עכשיו שעת פסגה")).toBeTruthy();
    expect(screen.getByText("17:00–22:00")).toBeTruthy();
  });

  it("says off-peak on a rest day without peak hours", () => {
    render(<TariffRibbon peakHours={[]} currentHour={18} labels={{ ...labels, dayNote: "יום מנוחה" }} />);
    expect(screen.getByText("עכשיו שעת שפל")).toBeTruthy();
    expect(screen.getByText("יום מנוחה")).toBeTruthy();
  });
});

describe("form fields", () => {
  it("connects label, hint and error for assistive technology", () => {
    render(
      <TextField label="שם" hint="כפי שיופיע בהצעה" error="שדה חובה" value="" onChange={() => undefined} />,
    );
    const input = screen.getByLabelText("שם");
    expect(input.getAttribute("aria-invalid")).toBe("true");
    const described = input.getAttribute("aria-describedby")!.split(" ");
    expect(described.map((id) => document.getElementById(id)?.textContent)).toEqual([
      "כפי שיופיע בהצעה",
      "שדה חובה",
    ]);
  });

  it("renders an estimate badge with its own style", () => {
    const { container } = render(<Badge tone="estimate">הערכה</Badge>);
    expect(container.querySelector(".sp-badge--estimate")?.textContent).toBe("הערכה");
  });
});

describe("charts", () => {
  it("offer the same numbers as a table", () => {
    const { container } = render(
      <StackedBars
        bars={[
          { label: "ינו", offPeak: 100, peak: 40 },
          { label: "פבר", offPeak: 90, peak: 30 },
        ]}
        title="צריכה לפי חודש"
        legend={{ peak: "פסגה", offPeak: "שפל" }}
        format={(v) => String(v)}
        tableSummary="הצגה כטבלה"
        headers={["חודש", "שפל", "פסגה", 'סה"כ']}
      />,
    );
    expect(screen.getByRole("img", { name: "צריכה לפי חודש" })).toBeTruthy();
    const cells = Array.from(container.querySelectorAll("tbody tr:first-child td")).map(
      (td) => td.textContent,
    );
    expect(cells).toEqual(["ינו", "100", "40", "140"]);
  });

  it("start the bars at the reading direction's edge and anchor the scale there", () => {
    const props = {
      bars: [
        { label: "דצמ׳", group: "2025", offPeak: 100, peak: 40 },
        { label: "ינו׳", group: "2026", offPeak: 90, peak: 30 },
      ],
      title: "צריכה",
      legend: { peak: "פסגה", offPeak: "שפל" },
      format: (v: number) => String(v),
      tableSummary: "טבלה",
      headers: ["חודש", "שפל", "פסגה", 'סה"כ'] as [string, string, string, string],
    };
    const firstX = (c: HTMLElement) => Number(c.querySelector("svg g rect")!.getAttribute("x"));
    const rtl = render(<StackedBars {...props} />);
    const ltr = render(<StackedBars {...props} dir="ltr" />);
    expect(firstX(rtl.container)).toBeGreaterThan(320);
    expect(firstX(ltr.container)).toBeLessThan(320);
    const scale = rtl.container.querySelector("svg > text")!;
    expect(scale.getAttribute("text-anchor")).toBe("start");
    expect((rtl.container.querySelector("svg") as SVGElement).style.direction).toBe("rtl");
    // the table carries the year with the month
    expect(rtl.container.querySelector("tbody tr td")?.textContent).toBe("דצמ׳ 2025");
  });

  it("colours peak hours in the hourly profile", () => {
    const { container } = render(
      <HourBars
        values={Array.from({ length: 24 }, (_, h) => h)}
        peakHours={[17, 18]}
        title="פרופיל"
        format={String}
        tableSummary="טבלה"
        headers={["שעה", 'קוט"ש']}
      />,
    );
    const fills = Array.from(container.querySelectorAll("svg rect")).map((r) => r.getAttribute("fill"));
    expect(fills.filter((f) => f === "var(--sp-peak)")).toHaveLength(2);
  });
});

describe("chart scale", () => {
  it("rounds up to a nearby round number", async () => {
    const { niceMax } = await import("../src/charts");
    expect(niceMax(1_002_664)).toBe(1_200_000);
    expect(niceMax(660_800)).toBe(800_000);
    expect(niceMax(950)).toBe(1_000);
    expect(niceMax(100)).toBe(100);
    expect(niceMax(0)).toBe(1);
  });
});
