import { describe, expect, it } from "vitest";
import {
  DEFAULT_TEMPLATES,
  defaultTemplate,
  mergeFields,
  renderProposal,
  Template,
  type ProposalData,
} from "../src/index";

const sample: ProposalData = {
  company: { name: "חברת סולאר בדויה" },
  customer: { name: 'ישיבת "הדגמה" <בדויה>', address: "רחוב בדוי 1, ירושלים", vatReclaim: false },
  project: { title: 'מערכת 100 קוו"ט ואגירה' },
  site: { name: "בניין ראשי", address: null },
  proposal: { number: "2026-0001", version: 1, date: "2026-12-10", validUntil: "2027-01-09" },
  system: {
    kwp: 100,
    batteryKwh: 200,
    metering: "selfConsumptionSurplus",
    annualPvKwh: 159_916,
    selfConsumptionShare: 0.71,
    holyBackup: true,
  },
  pricing: {
    lines: [
      { description: 'מערכת סולארית 100 קוו"ט', amountExVat: 260_000 },
      { description: 'אגירה 200 קוט"ש', amountExVat: 300_000 },
    ],
    subtotalExVat: 560_000,
    discountPct: 0.05,
    discountExVat: 28_000,
    netExVat: 532_000,
    vatRate: 0.18,
    vatIls: 95_760,
    totalInclVat: 627_760,
  },
  economics: {
    npvIls: 456_350,
    irr: 0.096,
    paybackYears: 8.4,
    year1BenefitIls: 78_965,
    totalProfitIls: 1_002_664,
    investmentIls: 627_760,
    horizonYears: 25,
    discountRate: 0.035,
    years: Array.from({ length: 26 }, (_, y) => ({
      year: y,
      cashFlowIls: y === 0 ? -627_760 : 65_000,
      cumulativeIls: -627_760 + y * 65_000,
    })),
  },
  assumptions: ["צריכה שעתית לפי פרופיל טיפוסי: ישיבה עם פנימייה"],
  estimate: true,
  versions: { engine: "0.1.0", regulation: "0.1.0" },
};

describe("proposal templates", () => {
  it("ships two valid neutral templates", () => {
    expect(DEFAULT_TEMPLATES.map((t) => t.id)).toEqual(["standard", "short"]);
    for (const t of DEFAULT_TEMPLATES) expect(Template.safeParse(t).success).toBe(true);
    const text = JSON.stringify(DEFAULT_TEMPLATES);
    expect(text).not.toMatch(/בראשית|Bereshit/);
  });

  it("merges known fields and reports unknown ones", () => {
    const r = mergeFields("לכבוד {{customer.name}}, הצעה {{ proposal.number }} {{customer.secret}}", sample);
    expect(r.text).toBe('לכבוד ישיבת "הדגמה" <בדויה>, הצעה 2026-0001 ');
    expect(r.unknown).toEqual(["customer.secret"]);
  });

  it("renders an RTL A4 document with escaped values", () => {
    const { html, unknownFields } = renderProposal(defaultTemplate("standard")!, sample);
    expect(unknownFields).toEqual([]);
    expect(html).toContain('<html lang="he" dir="rtl">');
    expect(html).toContain("@page { size: A4;");
    expect(html).toContain("ישיבת &quot;הדגמה&quot; &lt;בדויה&gt;");
    expect(html).not.toContain("<בדויה>");
    expect(html).toContain("הנחה");
    expect(html).toContain("גיבוי לשבת וחג");
    expect(html).toContain("ולא על נתוני מונה");
  });

  it("isolates merged values and keeps numbers on one line", async () => {
    const { mergeFieldsHtml } = await import("../src/index");
    const r = mergeFieldsHtml("ההצעה {{proposal.number}} ל{{customer.name}}", sample);
    expect(r.html).toBe(
      'ההצעה <bdi class="mf nb">2026-0001</bdi> ל<bdi class="mf">ישיבת &quot;הדגמה&quot; &lt;בדויה&gt;</bdi>',
    );
    expect(mergeFieldsHtml("<b>{{x.y}}</b>", sample)).toEqual({
      html: "&lt;b&gt;&lt;/b&gt;",
      unknown: ["x.y"],
    });
  });

  it("is deterministic and shows the signature mark only when signed", () => {
    const t = defaultTemplate("standard")!;
    const a = renderProposal(t, sample).html;
    expect(renderProposal(t, sample).html).toBe(a);
    expect(a).not.toContain("ההצעה אושרה ונחתמה");
    const signed = renderProposal(t, sample, {
      signature: { name: "חותם בדוי", at: "2026-12-11T08:30:00Z", documentSha256: "ab".repeat(32) },
    }).html;
    expect(signed).toContain("ההצעה אושרה ונחתמה על ידי חותם בדוי");
    expect(signed).toContain("abababababababab");
  });

  it("lists the main components of a bill of quantities, isolated and escaped", () => {
    const withEquipment: ProposalData = {
      ...sample,
      system: {
        ...sample.system,
        equipment: [
          { description: "Maker <PV-550>", quantity: 182, warrantyYears: 25 },
          { description: "Maker HY-50", quantity: 2, warrantyYears: null },
        ],
      },
    };
    const html = renderProposal(defaultTemplate("standard")!, withEquipment).html;
    expect(html).toContain("רכיבים עיקריים");
    expect(html).toContain("<bdi>Maker &lt;PV-550&gt;</bdi>");
    expect(html).toContain("25 שנים");
    expect(renderProposal(defaultTemplate("standard")!, sample).html).not.toContain("רכיבים עיקריים");
  });

  it("shows the library's and the components' pictures, and only embedded ones (PRO-05)", () => {
    const png = "data:image/png;base64,iVBORw0KGgo=";
    const template = Template.parse({
      id: "with-pictures",
      name: "עם תמונות",
      sections: [
        {
          kind: "image",
          source: "library",
          imageId: "6f1c1f43-1111-4b0a-9a51-3b0d5a4d7c01",
          caption: "אצל {{customer.name}}",
        },
        { kind: "image", source: "library", imageId: "6f1c1f43-2222-4b0a-9a51-3b0d5a4d7c02" },
        { kind: "image", source: "equipment", size: "half" },
      ],
    });
    const data: ProposalData = {
      ...sample,
      images: {
        "6f1c1f43-1111-4b0a-9a51-3b0d5a4d7c01": { dataUrl: png, alt: 'גג "בדוי"' },
        // a picture from elsewhere, or a kind that can carry script, is never put in the document
        "6f1c1f43-2222-4b0a-9a51-3b0d5a4d7c02": { dataUrl: "https://example.com/a.png", alt: "x" },
      },
      system: {
        ...sample.system,
        equipment: [
          { description: "Maker <PV-550>", quantity: 182, warrantyYears: 25, imageDataUrl: png },
          {
            description: "Maker HY-50",
            quantity: 2,
            warrantyYears: null,
            imageDataUrl: "data:image/svg+xml;base64,PHN2Zz4=",
          },
          { description: "Maker LV-5", quantity: 4, warrantyYears: 10 },
        ],
      },
    };
    const { html } = renderProposal(template, data);
    expect(html).toContain(
      `<figure class="picture picture--full"><img src="${png}" alt="גג &quot;בדוי&quot;">`,
    );
    expect(html).toContain(
      '<figcaption>אצל <bdi class="mf">ישיבת &quot;הדגמה&quot; &lt;בדויה&gt;</bdi></figcaption>',
    );
    expect(html).not.toContain("example.com");
    expect(html).not.toContain("svg+xml");
    expect(html.match(/<img /g)).toHaveLength(2);
    expect(html).toContain('<div class="pictures pictures--half"><figure class="picture">');
    expect(html).toContain('alt="Maker &lt;PV-550&gt;"');
    // no pictures at all: the section leaves nothing behind
    const bare = renderProposal(template, { ...sample, images: {} }).html;
    expect(bare).not.toContain("<figure");
  });

  it("drops conditional content when it does not apply", () => {
    const noBattery: ProposalData = {
      ...sample,
      system: { ...sample.system, batteryKwh: 0, holyBackup: false },
      pricing: { ...sample.pricing, discountPct: 0, discountExVat: 0 },
      estimate: false,
    };
    const { html } = renderProposal(defaultTemplate("short")!, noBattery);
    expect(html).not.toContain("קיבולת אגירה");
    expect(html).not.toContain("הנחה (");
    expect(html).not.toContain("ולא על נתוני מונה");
    expect(html).not.toContain("<svg"); // summary economics: no chart
  });

  it("shows the company's logo, details and colour, and nothing that could load from elsewhere", () => {
    const branded: ProposalData = {
      ...sample,
      company: {
        name: "חברת סולאר בדויה",
        legalName: 'סולאר בדויה בע"מ',
        businessId: "510000000",
        phone: "03-0000000",
        email: "office@example.test",
        logoDataUrl: "data:image/png;base64,iVBORw0KGgo=",
        accent: "#0b5394",
      },
    };
    const { html } = renderProposal(defaultTemplate("standard")!, branded);
    expect(html).toContain('<img class="logo" src="data:image/png;base64,iVBORw0KGgo="');
    expect(html).toContain("--accent: #0b5394");
    expect(html).toContain("ח.פ./ע.מ. 510000000");
    expect(html).toContain("office@example.test");
    const hostile = renderProposal(defaultTemplate("standard")!, {
      ...branded,
      company: {
        ...branded.company,
        logoDataUrl: 'https://evil.test/x.png" onerror="alert(1)',
        accent: "red;}body{x",
      },
    }).html;
    expect(hostile).not.toContain("evil.test");
    expect(hostile).not.toContain("red;}");
    expect(hostile).toContain("--accent: #14243a");
  });

  it("rejects templates with unknown section kinds or bad colours", () => {
    expect(Template.safeParse({ id: "x", name: "x", sections: [{ kind: "script" }] }).success).toBe(false);
    expect(
      Template.safeParse({ id: "x", name: "x", accent: "red;}", sections: [{ kind: "pageBreak" }] }).success,
    ).toBe(false);
  });
});
