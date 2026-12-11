import type { Meta, StoryObj } from "@storybook/react-vite";
import { Button, Checkbox, SelectField, TextAreaField, TextField } from "../src/index";
import { say } from "./text";

const meta = { title: "Forms" } satisfies Meta;
export default meta;
type Story = StoryObj;

export const Buttons: Story = {
  render: (_, ctx) => {
    const s = say(ctx);
    return (
      <div className="sp-cluster">
        <Button variant="primary">{s("שמירה", "Save")}</Button>
        <Button>{s("ביטול", "Cancel")}</Button>
        <Button variant="quiet">{s("עוד פרטים", "More details")}</Button>
        <Button variant="danger">{s("מחיקה", "Delete")}</Button>
        <Button variant="primary" busy>
          {s("שומר…", "Saving…")}
        </Button>
        <Button disabled>{s("לא זמין", "Unavailable")}</Button>
      </div>
    );
  },
};

/** The same buttons with a company's own accent colour instead of the default ink. */
export const ButtonsInACompanyColour: Story = {
  globals: { accent: "brand" },
  render: (_, ctx) => {
    const s = say(ctx);
    return (
      <div className="sp-cluster">
        <Button variant="primary">{s("שליחת הצעה", "Send the proposal")}</Button>
        <Button>{s("תצוגה מקדימה", "Preview")}</Button>
      </div>
    );
  },
};

export const TextFields: Story = {
  render: (_, ctx) => {
    const s = say(ctx);
    return (
      <div className="sp-stack" style={{ maxInlineSize: "28rem" }}>
        <TextField
          label={s("שם הלקוח", "Customer name")}
          defaultValue={s("מפעל בדוי בע״מ", "Fictional Works Ltd")}
        />
        <TextField
          label={s('צריכה שנתית (קוט"ש)', "Annual consumption (kWh)")}
          inputMode="numeric"
          defaultValue="150000"
          hint={s("מהחשבונות של 12 החודשים האחרונים", "From the last 12 months' bills")}
        />
        <TextField
          label={s("דוא״ל", "Email")}
          type="email"
          defaultValue="not-an-address"
          error={s("כתובת הדוא״ל לא תקינה", "This is not an email address")}
        />
        <TextField label={s("טלפון", "Phone")} optionalLabel={s("רשות", "optional")} />
      </div>
    );
  },
};

export const OtherFields: Story = {
  render: (_, ctx) => {
    const s = say(ctx);
    return (
      <div className="sp-stack" style={{ maxInlineSize: "28rem" }}>
        <SelectField
          label={s("סוג מונה", "Meter type")}
          defaultValue="tou"
          options={[
            { value: "flat", label: s("תעריף אחיד", "Flat rate") },
            { value: "tou", label: s('תעו"ז', "Time of use") },
          ]}
        />
        <TextAreaField
          label={s("הערות", "Notes")}
          rows={3}
          defaultValue={s("גג בטון, גישה מחדר המדרגות.", "Concrete roof, reached from the stairwell.")}
        />
        <Checkbox
          label={s("הלקוח מקזז מע״מ", "The customer reclaims VAT")}
          defaultChecked
          hint={s("משפיע על המחירים שבהצעה", "Changes the prices in the proposal")}
        />
      </div>
    );
  },
};
