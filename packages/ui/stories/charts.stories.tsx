import type { Meta, StoryObj } from "@storybook/react-vite";
import {
  BarSeries,
  CashflowChart,
  Heatmap,
  HourBars,
  LineSeries,
  StackedBars,
  Tornado,
  type CashflowYear,
} from "../src/index";
import { dirOf, iso, say, shekels, whole } from "./text";

/** Every chart has a table with the same numbers under it (WCAG 1.1.1). The data is made up. */
const meta = { title: "Charts" } satisfies Meta;
export default meta;
type Story = StoryObj;

const MONTHS_HE = [
  "ינו׳",
  "פבר׳",
  "מרץ",
  "אפר׳",
  "מאי",
  "יוני",
  "יולי",
  "אוג׳",
  "ספט׳",
  "אוק׳",
  "נוב׳",
  "דצמ׳",
];
const MONTHS_EN = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
// a fictional business: more in summer (air conditioning), about a fifth of it in the evening peak
const MONTHLY = [9.8, 9.1, 9.6, 10.2, 11.8, 13.9, 15.6, 15.9, 14.1, 11.9, 10.1, 10.0];
// an office's average day, kWh in each hour
const HOURLY = [
  1.1, 1.0, 1.0, 1.0, 1.0, 1.2, 2.0, 4.1, 6.8, 7.4, 7.6, 7.7, 7.5, 7.6, 7.4, 7.0, 6.1, 4.2, 2.6, 2.0, 1.6,
  1.4, 1.2, 1.1,
];
const WINTER_PEAK = [17, 18, 19, 20, 21];

export const MonthlyConsumption: Story = {
  render: (_, ctx) => {
    const s = say(ctx);
    const kwh = whole(ctx);
    const months = ctx.globals.dir === "ltr" ? MONTHS_EN : MONTHS_HE;
    return (
      <StackedBars
        title={s("צריכה חודשית", "Monthly consumption")}
        bars={MONTHLY.map((m, i) => ({
          label: months[i]!,
          ...(i === 0 ? { group: "2026" } : {}),
          offPeak: Math.round(m * 790),
          peak: Math.round(m * 210),
        }))}
        legend={{ peak: s("פסגה", "Peak"), offPeak: s("שפל", "Off-peak") }}
        format={kwh}
        scaleFormat={(v) => s(`${kwh(v)} קוט"ש`, `${kwh(v)} kWh`)}
        tableSummary={s("הנתונים בטבלה", "The data as a table")}
        headers={[s("חודש", "Month"), s("שפל", "Off-peak"), s("פסגה", "Peak"), s("סה״כ", "Total")]}
        dir={dirOf(ctx)}
      />
    );
  },
};

export const AverageDay: Story = {
  render: (_, ctx) => {
    const s = say(ctx);
    return (
      <HourBars
        title={s("יום ממוצע", "An average day")}
        values={HOURLY}
        peakHours={WINTER_PEAK}
        format={(v) => iso(v.toFixed(1))}
        tableSummary={s("הנתונים בטבלה", "The data as a table")}
        headers={[s("שעה", "Hour"), s('קוט"ש', "kWh")]}
      />
    );
  },
};

export const DaysAndHours: Story = {
  render: (_, ctx) => {
    const s = say(ctx);
    const days = Array.from({ length: 28 }, (_, d) => {
      const weekend = d % 7 === 5 || d % 7 === 6;
      return {
        label: `${d + 1}/2`,
        // two hours missing on the 9th, to show how a gap looks
        values: HOURLY.map((v, h) => (d === 8 && (h === 3 || h === 4) ? null : weekend ? v * 0.35 : v)),
      };
    });
    return (
      <Heatmap
        title={s("ימים ושעות", "Days and hours")}
        days={days}
        note={s("שעות חסרות מסומנות באדום.", "Missing hours are marked in red.")}
      />
    );
  },
};

export const Cashflow: Story = {
  render: (_, ctx) => {
    const s = say(ctx);
    const ils = shekels(ctx);
    let cumulative = -330_000;
    const years: CashflowYear[] = [{ label: "0", value: -330_000, cumulative }];
    for (let y = 1; y <= 25; y++) {
      const value = Math.round(84_200 * 0.995 ** (y - 1) - 6_000 - (y === 12 ? 95_000 : 0));
      cumulative += value;
      years.push({ label: String(y), value, cumulative });
    }
    return (
      <CashflowChart
        title={s("תזרים לאורך חיי המערכת", "Cash flow over the system's life")}
        years={years}
        legend={{ yearly: s("בשנה", "Each year"), cumulative: s("מצטבר", "Cumulative") }}
        format={ils}
        tableSummary={s("הנתונים בטבלה", "The data as a table")}
        headers={[s("שנה", "Year"), s("בשנה", "Each year"), s("מצטבר", "Cumulative")]}
        dir={dirOf(ctx)}
      />
    );
  },
};

export const Bars: Story = {
  render: (_, ctx) => {
    const s = say(ctx);
    const kwh = whole(ctx);
    const values = [182, 240, 196, 311, 205, 188, 264, 220];
    return (
      <BarSeries
        title={s("אנרגיה בכל חלון שבת וחג", "Energy in each Shabbat and holiday window")}
        items={values.map((v, i) => ({
          label: s(`חלון ${i + 1}`, `Window ${i + 1}`),
          value: v,
          highlight: v === Math.max(...values),
        }))}
        format={kwh}
        scaleFormat={(v) => s(`${kwh(v)} קוט"ש`, `${kwh(v)} kWh`)}
        tableSummary={s("הנתונים בטבלה", "The data as a table")}
        headers={[s("חלון", "Window"), s('קוט"ש', "kWh")]}
        dir={dirOf(ctx)}
      />
    );
  },
};

export const Sensitivity: Story = {
  render: (_, ctx) => {
    const s = say(ctx);
    const ils = shekels(ctx);
    const compact = (v: number) => iso(s(`${Math.round(v / 1000)} אלף ₪`, `₪${Math.round(v / 1000)}k`));
    return (
      <Tornado
        title={s("רגישות הערך הנוכחי", "Sensitivity of the net present value")}
        base={412_000}
        rows={[
          {
            label: s("מחיר החשמל", "Electricity price"),
            atLow: 298_000,
            atHigh: 526_000,
            lowLabel: iso("−10%"),
            highLabel: iso("+10%"),
          },
          {
            label: s("עלות ההקמה", "Installed cost"),
            atLow: 470_000,
            atHigh: 354_000,
            lowLabel: iso("−10%"),
            highLabel: iso("+10%"),
          },
          {
            label: s("ייצור", "Production"),
            atLow: 331_000,
            atHigh: 493_000,
            lowLabel: iso("−5%"),
            highLabel: iso("+5%"),
          },
          {
            label: s("שיעור היוון", "Discount rate"),
            atLow: 468_000,
            atHigh: 362_000,
            lowLabel: iso("5%"),
            highLabel: iso("8%"),
          },
        ]}
        format={ils}
        scaleFormat={compact}
        legend={{ lower: s("יורד", "Lower"), higher: s("עולה", "Higher"), base: s("בסיס", "Base") }}
        tableSummary={s("הנתונים בטבלה", "The data as a table")}
        headers={[
          s("משתנה", "Variable"),
          s("ערך נמוך", "Low value"),
          s("תוצאה", "Outcome"),
          s("ערך גבוה", "High value"),
          s("תוצאה", "Outcome"),
        ]}
        dir={dirOf(ctx)}
      />
    );
  },
};

export const Lines: Story = {
  render: (_, ctx) => {
    const s = say(ctx);
    const ils = shekels(ctx);
    const years = Array.from({ length: 21 }, (_, i) => String(i));
    const line = (capex: number, yearly: number) => years.map((_, y) => -capex + yearly * y);
    return (
      <LineSeries
        title={s("השוואת תכנונים: מצטבר", "Designs compared: cumulative")}
        series={[
          { name: s("60 קוו״ט", "60 kWp"), values: line(150_000, 31_000) },
          { name: s("60 קוו״ט + 100 קוט״ש", "60 kWp + 100 kWh"), values: line(330_000, 52_000) },
          { name: s("90 קוו״ט", "90 kWp"), values: line(214_000, 41_000) },
        ]}
        xLabels={years}
        format={ils}
        scaleFormat={(v) => iso(s(`${Math.round(v / 1000)} אלף`, `${Math.round(v / 1000)}k`))}
        tableSummary={s("הנתונים בטבלה", "The data as a table")}
        xHeader={s("שנה", "Year")}
        readoutLabel={(i) => s(`שנה ${i}`, `Year ${i}`)}
        keyboardHint={s("החצים עוברים בין השנים", "The arrow keys move between years")}
        dir={dirOf(ctx)}
      />
    );
  },
};
