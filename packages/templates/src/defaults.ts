import { Template, type TemplateInput } from "./model";

/**
 * Neutral default templates (Q-02): no company's branding or wording. A company edits its own copies; the
 * terms text here is a placeholder to replace with the company's own terms (reviewed by its lawyer).
 */
const standard: TemplateInput = {
  id: "standard",
  name: "הצעה מלאה",
  sections: [
    { kind: "cover", title: "הצעת מחיר למערכת סולארית" },
    {
      kind: "text",
      heading: "פתיחה",
      body: "לכבוד {{customer.name}},\n\nלהלן הצעתנו עבור {{project.title}}. ההצעה כוללת את פרטי המערכת המוצעת, את המחיר ואת ההערכה הכלכלית לתקופה של {{economics.horizonYears}} שנים.",
    },
    { kind: "system", heading: "המערכת המוצעת" },
    { kind: "pricing", heading: "המחיר" },
    { kind: "economics", heading: "כדאיות כלכלית", detail: "full" },
    { kind: "assumptions", heading: "על מה מבוסס החישוב" },
    {
      kind: "text",
      heading: "תנאים",
      body: 'ההצעה בתוקף עד {{proposal.validUntil}}.\n\nהמחירים בשקלים חדשים, ומע"מ מפורט בטבלת המחיר.\n\n[כאן יבואו תנאי התשלום, האחריות ולוחות הזמנים של החברה.]',
    },
    {
      kind: "signature",
      heading: "אישור ההצעה",
      body: "בחתימתי אני מאשר/ת את ההצעה שמספרה {{proposal.number}}.",
    },
  ],
};

const short: TemplateInput = {
  id: "short",
  name: "הצעה מקוצרת",
  sections: [
    { kind: "header", title: "הצעת מחיר" },
    { kind: "system", heading: "המערכת המוצעת" },
    { kind: "pricing", heading: "המחיר" },
    { kind: "economics", heading: "כדאיות כלכלית", detail: "summary" },
    { kind: "assumptions", heading: "על מה מבוסס החישוב" },
    { kind: "text", heading: "תוקף", body: "ההצעה בתוקף עד {{proposal.validUntil}}." },
    { kind: "signature", heading: "אישור ההצעה" },
  ],
};

export const DEFAULT_TEMPLATES: readonly Template[] = [Template.parse(standard), Template.parse(short)];

export function defaultTemplate(id: string): Template | undefined {
  return DEFAULT_TEMPLATES.find((t) => t.id === id);
}
