import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import {
  Badge,
  HourBars,
  LineSeries,
  niceScale,
  niceTicks,
  StackedBars,
  Tabs,
  TariffRibbon,
  TextField,
  Tornado,
} from "../src/index";
import { useState } from "react";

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

describe("sensitivity and comparison charts", () => {
  const fmt = (v: number) => `${Math.round(v)}`;

  it("picks round ticks that cover the range", () => {
    expect(niceTicks(0, 100, 5)).toEqual([0, 25, 50, 75, 100]);
    expect(niceTicks(-37, 412, 5)).toEqual([0, 100, 200, 300, 400]);
    // 20,000 would give six ticks and 25,000 four: the fewer wins the tie
    expect(niceTicks(380_000, 495_000, 5)).toEqual([400_000, 425_000, 450_000, 475_000]);
    expect(niceTicks(-1.5, 2.5, 5)).toEqual([-1, 0, 1, 2]);
    expect(niceTicks(5, 5)).toEqual([5]);
    // an axis rounds outward, so the extremes sit under a gridline
    expect(niceScale(-330_400, 1_496_594, 5)).toEqual({
      lo: -500_000,
      hi: 1_500_000,
      ticks: [-500_000, 0, 500_000, 1_000_000, 1_500_000],
    });
    expect(niceScale(0, 1, 5).ticks).toEqual([0, 0.25, 0.5, 0.75, 1]);
  });

  it("draws one row per variable, colours by direction and lists every value in the table", () => {
    const { container } = render(
      <Tornado
        rows={[
          { label: "עלות", atLow: 480, atHigh: 380, lowLabel: "−10%", highLabel: "+10%" },
          { label: "שיעור היוון", atLow: 450, atHigh: 430, lowLabel: "4%", highLabel: "6%" },
          { label: "ללא שינוי", atLow: 440, atHigh: 440, lowLabel: "0%", highLabel: "0%" },
        ]}
        base={440}
        title="רגישות"
        format={fmt}
        scaleFormat={fmt}
        legend={{ lower: "נמוך מהבסיס", higher: "גבוה מהבסיס", base: "בסיס" }}
        tableSummary="טבלה"
        headers={["הנחה", "ערך נמוך", "תוצאה", "ערך גבוה", "תוצאה"]}
      />,
    );
    const svg = screen.getByRole("img", { name: "רגישות" });
    const bars = svg.querySelectorAll("path");
    // two bars for each moving row; none for the row that does not move
    expect(bars).toHaveLength(4);
    expect(bars[0]!.getAttribute("fill")).toBe("#2b6cb0"); // cost −10%: above the base
    expect(bars[1]!.getAttribute("fill")).toBe("var(--sp-peak)"); // cost +10%: below the base
    expect(within(svg).getByText("+10%")).toBeTruthy();
    expect(bars[1]!.querySelector("title")?.textContent).toBe("עלות, +10%: 380");
    const table = container.querySelector("table")!;
    expect(within(table).getAllByRole("row")).toHaveLength(4);
    expect(within(table).getByText("ללא שינוי")).toBeTruthy();
  });

  it("follows the arrow keys along the reading direction and reads out every series", () => {
    const { container } = render(
      <LineSeries
        series={[
          { name: "חלופה 1", values: [-100, -40, 20, 80] },
          { name: "חלופה 2", values: [-150, -60, 30, 120] },
        ]}
        xLabels={["0", "1", "2", "3"]}
        title="תזרים מצטבר"
        format={fmt}
        scaleFormat={fmt}
        tableSummary="טבלה"
        xHeader="שנה"
        readoutLabel={(i) => `שנה ${i}`}
        keyboardHint="חצים"
      />,
    );
    const plot = screen.getByRole("group", { name: "תזרים מצטבר. חצים" });
    fireEvent.focus(plot);
    expect(screen.getByText("שנה 3")).toBeTruthy();
    fireEvent.keyDown(plot, { key: "ArrowRight" }); // right-to-left: the right arrow goes back in time
    const readout = container.querySelector<HTMLElement>(".sp-chart__readout")!;
    expect(within(readout).getByText("שנה 2")).toBeTruthy();
    expect(within(readout).getByText("20")).toBeTruthy();
    expect(within(readout).getByText("30")).toBeTruthy();
    fireEvent.keyDown(plot, { key: "Home" });
    expect(screen.getByText("שנה 0")).toBeTruthy();
    fireEvent.blur(plot);
    expect(screen.queryByText("שנה 0")).toBeNull();
    expect(() =>
      render(
        <LineSeries
          series={[1, 2, 3, 4].map((k) => ({ name: `ח${k}`, values: [0, 1] }))}
          xLabels={["0", "1"]}
          title="יותר מדי"
          format={fmt}
          scaleFormat={fmt}
          tableSummary="טבלה"
          xHeader="שנה"
          readoutLabel={(i) => String(i)}
          keyboardHint="חצים"
        />,
      ),
    ).toThrow(/At most 3 series/);
  });
});

describe("tabs", () => {
  function Harness({ initial = "a" }: { initial?: string }) {
    const [selected, setSelected] = useState(initial);
    return (
      <div dir="rtl">
        <Tabs
          label="לשוניות"
          items={[
            { id: "a", label: "ראשונה" },
            { id: "b", label: "שנייה" },
            { id: "c", label: "שלישית" },
          ]}
          selected={selected}
          onSelect={setSelected}
        >
          <p>תוכן {selected}</p>
        </Tabs>
      </div>
    );
  }

  it("marks the selected tab and labels the panel by it", () => {
    render(<Harness initial="b" />);
    const tab = screen.getByRole("tab", { name: "שנייה" });
    expect(tab.getAttribute("aria-selected")).toBe("true");
    expect(tab.tabIndex).toBe(0);
    expect(screen.getByRole("tab", { name: "ראשונה" }).tabIndex).toBe(-1);
    const panel = screen.getByRole("tabpanel", { name: "שנייה" });
    expect(panel.textContent).toBe("תוכן b");
    expect(tab.getAttribute("aria-controls")).toBe(panel.id);
  });

  it("moves with the arrow keys in reading order (right to left), and Home and End", () => {
    render(<Harness />);
    const list = screen.getByRole("tablist", { name: "לשוניות" });
    fireEvent.keyDown(list, { key: "ArrowLeft" });
    expect(screen.getByRole("tab", { name: "שנייה" }).getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(screen.getByRole("tab", { name: "שנייה" }));
    fireEvent.keyDown(list, { key: "ArrowRight" });
    expect(screen.getByRole("tab", { name: "ראשונה" }).getAttribute("aria-selected")).toBe("true");
    fireEvent.keyDown(list, { key: "ArrowRight" });
    expect(screen.getByRole("tab", { name: "שלישית" }).getAttribute("aria-selected")).toBe("true");
    fireEvent.keyDown(list, { key: "Home" });
    expect(screen.getByRole("tab", { name: "ראשונה" }).getAttribute("aria-selected")).toBe("true");
    fireEvent.keyDown(list, { key: "End" });
    expect(screen.getByRole("tabpanel").textContent).toBe("תוכן c");
  });

  it("selects on click", () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole("tab", { name: "שלישית" }));
    expect(screen.getByRole("tabpanel", { name: "שלישית" })).toBeTruthy();
  });
});
