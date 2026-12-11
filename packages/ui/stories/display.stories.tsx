import type { Meta, StoryObj } from "@storybook/react-vite";
import {
  Alert,
  Badge,
  Button,
  EmptyState,
  Figures,
  Loading,
  Num,
  PageHeader,
  Section,
  TableScroll,
} from "../src/index";
import { iso, say, shekels, whole } from "./text";

const meta = { title: "Display" } satisfies Meta;
export default meta;
type Story = StoryObj;

export const Badges: Story = {
  render: (_, ctx) => {
    const s = say(ctx);
    return (
      <div className="sp-cluster">
        <Badge>{s("טיוטה", "Draft")}</Badge>
        <Badge tone="ok">{s("נחתמה", "Signed")}</Badge>
        <Badge tone="peak">{s("פסגה", "Peak")}</Badge>
        <Badge tone="warn">{s("ממתינה לאישור", "Awaiting approval")}</Badge>
        <Badge tone="danger">{s("נדחתה", "Declined")}</Badge>
        <Badge tone="estimate">{s("הערכה", "Estimate")}</Badge>
      </div>
    );
  },
};

/** Numbers keep their own left-to-right order inside right-to-left text. */
export const NumbersInText: Story = {
  render: (_, ctx) => {
    const s = say(ctx);
    const kwh = whole(ctx);
    return (
      <p>
        {s("המערכת תייצר כ-", "The system will produce about ")}
        <Num>{kwh(96_480)}</Num>
        {s(' קוט"ש בשנה, ', " kWh a year, ")}
        <Num>{iso("−12.5%")}</Num>
        {s(" מהתחזית הקודמת, בשעות ", " against the last forecast, between ")}
        <Num>17:00–22:00</Num>
        {s(" בעיקר מהסוללה.", " mostly from the battery.")}
      </p>
    );
  },
};

export const PageHeaderAndSection: Story = {
  render: (_, ctx) => {
    const s = say(ctx);
    return (
      <>
        <PageHeader
          title={s("גג המפעל הבדוי", "The fictional factory's roof")}
          lead={s(
            "לקוח עסקי, מונה תעו״ז, חיבור 3×80 אמפר",
            "Business customer, time-of-use meter, 3×80 A connection",
          )}
          action={<Button variant="primary">{s("תכנון חדש", "New design")}</Button>}
        />
        <Section
          title={s("פעילות", "Activity")}
          action={<Button variant="quiet">{s("הוספה", "Add")}</Button>}
        >
          <p>{s("סקר גג נקבע ליום שלישי.", "A roof survey is booked for Tuesday.")}</p>
        </Section>
      </>
    );
  },
};

export const KeyFigures: Story = {
  render: (_, ctx) => {
    const s = say(ctx);
    const ils = shekels(ctx);
    const n = whole(ctx);
    return (
      <Figures
        items={[
          { label: s("הספק", "Power"), value: <Num>{s('60 קוו"ט', "60 kWp")}</Num> },
          { label: s("סוללה", "Battery"), value: <Num>{s('100 קוט"ש', "100 kWh")}</Num> },
          {
            label: s("חיסכון בשנה הראשונה", "First-year savings"),
            value: <Num>{ils(84_200)}</Num>,
            note: s("לפני מע״מ", "before VAT"),
          },
          { label: s("החזר", "Payback"), value: <Num>{s(`${n(6)} שנים`, `${n(6)} years`)}</Num> },
        ]}
      />
    );
  },
};

export const Alerts: Story = {
  render: (_, ctx) => {
    const s = say(ctx);
    return (
      <div className="sp-stack">
        <Alert title={s("השמירה נכשלה", "Could not save")}>
          {s(
            "החיבור לשרת נותק. הנתונים לא אבדו; נסו שוב.",
            "The connection dropped. Nothing was lost; try again.",
          )}
        </Alert>
        <Alert tone="warn" title={s("חסרות קריאות", "Readings are missing")}>
          {s("ב-3 ימים חסרות קריאות מונה.", "Meter readings are missing on 3 days.")}
        </Alert>
        <Alert tone="info" title={s("ערך בוודאות נמוכה", "A low-certainty value")}>
          {s("התעריף ממתין לאימות.", "The tariff is awaiting verification.")}
        </Alert>
      </div>
    );
  },
};

export const EmptyAndLoading: Story = {
  render: (_, ctx) => {
    const s = say(ctx);
    return (
      <div className="sp-stack">
        <EmptyState
          title={s("עוד אין תכנונים", "No designs yet")}
          action={<Button variant="primary">{s("תכנון ראשון", "First design")}</Button>}
        >
          <p>
            {s(
              "תכנון מחשב מערכת, חיסכון והחזר.",
              "A design works out a system, its savings and its payback.",
            )}
          </p>
        </EmptyState>
        <Loading label={s("טוען…", "Loading…")} />
      </div>
    );
  },
};

export const Table: Story = {
  render: (_, ctx) => {
    const s = say(ctx);
    const ils = shekels(ctx);
    const rows = [
      [s("פאנל 450W (בדוי)", "450 W panel (fictional)"), 134, 520],
      [s("ממיר 50 קוו״ט (בדוי)", "50 kW inverter (fictional)"), 1, 18_400],
      [s("סוללה 100 קוט״ש (בדויה)", "100 kWh battery (fictional)"), 1, 142_000],
    ] as const;
    return (
      <TableScroll label={s("כתב כמויות", "Bill of materials")}>
        <table className="sp-table">
          <thead>
            <tr>
              <th scope="col">{s("פריט", "Item")}</th>
              <th scope="col" className="sp-num">
                {s("כמות", "Quantity")}
              </th>
              <th scope="col" className="sp-num">
                {s("מחיר ליחידה", "Unit price")}
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map(([item, qty, price]) => (
              <tr key={item}>
                <td>{item}</td>
                <td className="sp-num">{qty}</td>
                <td className="sp-num">{ils(price)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableScroll>
    );
  },
};
