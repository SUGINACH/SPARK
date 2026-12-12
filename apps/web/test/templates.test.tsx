import type { DesignDto, ProposalTemplate, TemplateList } from "@spark/api-client";
import type { ProposalInput } from "@spark/domain";
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ProposalForm } from "../src/pages/proposal-form";
import { TemplateEditorPage } from "../src/pages/template-editor";
import { TemplatesSection } from "../src/pages/templates";
import { renderRoutes, renderWithApp, signedIn, stubApi, type Call } from "./render";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

const OWN = "00000000-0000-4000-8000-0000000000c1";
const NEW = "00000000-0000-4000-8000-0000000000c2";

const list: TemplateList = {
  items: [
    { id: "standard", name: "הצעה מלאה", sections: 9, updatedAt: null, builtIn: true, isDefault: false },
    { id: "short", name: "הצעה מקוצרת", sections: 6, updatedAt: null, builtIn: true, isDefault: false },
    {
      id: OWN,
      name: "ההצעה שלנו",
      sections: 3,
      updatedAt: "2026-12-01T00:00:00.000Z",
      builtIn: false,
      isDefault: true,
    },
  ],
  defaultId: OWN,
  mergeFields: ["company.name", "customer.name", "system.kwp"],
  showIf: ["hasBattery", "hasDiscount", "holyBackup", "estimate", "notEstimate"],
};

const own: ProposalTemplate = {
  id: OWN,
  name: "ההצעה שלנו",
  accent: "#0f6b4f",
  sections: [
    { kind: "cover", title: "הצעה ל-{{customer.name}}" },
    { kind: "text", heading: "מי אנחנו", body: "{{company.name}} מתקינה מערכות." },
    { kind: "pricing", heading: "המחיר" },
  ],
};

const me = (permissions: string[]) => ({
  userId: "u1",
  tenantId: "00000000-0000-4000-8000-000000000001",
  roles: ["owner"],
  permissions,
  subject: "dev|u1",
});

/** The API the template screens talk to; `overrides` answers a call first when it returns something. */
function api(
  permissions: string[],
  overrides: (c: Call) => { status?: number; body: unknown } | undefined = () => undefined,
) {
  return stubApi((c) => {
    const o = overrides(c);
    if (o) return o;
    if (c.url.endsWith("/v1/me")) return { body: me(permissions) };
    if (c.url.endsWith("/v1/proposal-templates") && c.method === "GET") return { body: list };
    if (c.url.endsWith("/v1/proposal-templates/preview")) {
      return { body: { html: "<html><body><p>תצוגה</p></body></html>", unknownFields: [] } };
    }
    if (c.url.endsWith(`/v1/proposal-templates/${OWN}`) && c.method === "GET") {
      return { body: { template: own, builtIn: false } };
    }
    if (c.url.endsWith("/v1/proposal-templates/standard")) {
      return {
        body: {
          template: {
            ...own,
            id: "standard",
            name: "הצעה מלאה",
            sections: [{ kind: "pricing", heading: "מחיר" }],
          },
          builtIn: true,
        },
      };
    }
    if (c.url.endsWith(`/v1/proposal-templates/${OWN}`) && c.method === "PUT") {
      return { body: { template: { ...(c.body as object), id: OWN }, builtIn: false } };
    }
    return { status: 404, body: { error: { code: "NOT_FOUND", message: "no" } } };
  });
}

describe("templates section", () => {
  beforeEach(signedIn);

  it("lists built-in and company templates, marks the default, and copies one into the editor", async () => {
    const calls = api(["settings:write"], (c) =>
      c.method === "POST"
        ? { status: 201, body: { template: { ...own, id: NEW, name: "הצעה מלאה (עותק)" }, builtIn: false } }
        : undefined,
    );
    const { router } = renderRoutes([
      { path: "/", element: <TemplatesSection canEdit /> },
      { path: "/settings/templates/:id", element: <p>editor</p> },
    ]);
    const table = await screen.findByRole("region", { name: "טבלה: תבניות הצעה" });
    const rows = within(table).getAllByRole("row").slice(1);
    expect(rows).toHaveLength(3);
    // built-in templates are viewed and copied, not edited or removed
    expect(within(rows[0]!).getByRole("link", { name: "צפייה: הצעה מלאה" })).toBeTruthy();
    expect(within(rows[0]!).queryByRole("button", { name: /מחיקה/ })).toBeNull();
    // the company's own template is the default, so it has no "make default" action
    expect(within(rows[2]!).getByText("ברירת מחדל")).toBeTruthy();
    expect(within(rows[2]!).getByRole("link", { name: "עריכה: ההצעה שלנו" })).toBeTruthy();
    expect(within(rows[2]!).queryByRole("button", { name: /^ברירת מחדל/ })).toBeNull();

    const user = userEvent.setup();
    await user.click(within(rows[0]!).getByRole("button", { name: "שכפול: הצעה מלאה" }));
    const dialog = screen.getByRole("dialog");
    expect((within(dialog).getByLabelText("שם התבנית") as HTMLInputElement).value).toBe("הצעה מלאה (עותק)");
    await user.click(within(dialog).getByRole("button", { name: "שכפול" }));
    await waitFor(() => expect(router.state.location.pathname).toBe(`/settings/templates/${NEW}`));
    expect(calls.find((c) => c.method === "POST")!.body).toEqual({
      copyFrom: "standard",
      name: "הצעה מלאה (עותק)",
    });
  });

  it("makes a template the default and removes a company template after confirmation", async () => {
    const calls = api(["settings:write"], (c) =>
      c.method === "PUT"
        ? { body: { defaultId: "short" } }
        : c.method === "DELETE"
          ? { status: 204, body: null }
          : undefined,
    );
    renderWithApp(<TemplatesSection canEdit />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "ברירת מחדל: הצעה מקוצרת" }));
    await waitFor(() => expect(calls.some((c) => c.method === "PUT")).toBe(true));
    expect(calls.find((c) => c.method === "PUT")!.url).toBe("/api/v1/proposal-templates/short/default");

    await user.click(screen.getByRole("button", { name: "מחיקה: ההצעה שלנו" }));
    const dialog = screen.getByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "מחיקה" }));
    await waitFor(() => expect(calls.some((c) => c.method === "DELETE")).toBe(true));
    expect(calls.find((c) => c.method === "DELETE")!.url).toBe(`/api/v1/proposal-templates/${OWN}`);
  });

  it("offers no changes to someone who may not edit settings", async () => {
    api(["projects:read"]);
    renderWithApp(<TemplatesSection canEdit={false} />);
    const table = await screen.findByRole("region", { name: "טבלה: תבניות הצעה" });
    expect(within(table).queryAllByRole("button")).toHaveLength(0);
    expect(within(table).getByRole("link", { name: "צפייה: ההצעה שלנו" })).toBeTruthy();
  });
});

describe("template editor", () => {
  beforeEach(signedIn);

  const open = (path: string) =>
    renderRoutes([{ path: "/settings/templates/:id", element: <TemplateEditorPage /> }], path);

  it("edits, reorders and adds sections, flags unknown fields at once, and saves", async () => {
    const calls = api(["settings:write"]);
    open(`/settings/templates/${OWN}`);
    const user = userEvent.setup();
    const name = await screen.findByLabelText("שם התבנית");
    expect((name as HTMLInputElement).value).toBe("ההצעה שלנו");

    // a merge field that does not exist is pointed out while typing
    const text = screen.getByRole("group", { name: /מקטע\D*2\D*: טקסט/ });
    const body = within(text).getByLabelText("תוכן");
    await user.clear(body);
    await user.type(body, "{{{{customer.secret}}");
    expect(await within(text).findByText(/שדות שלא קיימים: customer\.secret/)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "שמירה" }));
    expect(calls.some((c) => c.method === "PUT")).toBe(false);
    await user.clear(body);
    await user.type(body, "שלום {{{{customer.name}}");

    // the optional heading may be emptied; it is left out of what is sent
    await user.clear(within(text).getByLabelText(/כותרת המקטע/));
    // the pricing section moves up, before the text
    await user.click(screen.getByRole("button", { name: /הזזת מקטע\D*3\D*למעלה/ }));
    // a page break is added at the end
    await user.selectOptions(screen.getByLabelText("סוג המקטע"), "pageBreak");
    await user.click(screen.getByRole("button", { name: "הוספת מקטע" }));
    expect(screen.getByRole("group", { name: /מקטע\D*4\D*: מעבר עמוד/ })).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "שמירה" }));
    await waitFor(() => expect(calls.some((c) => c.method === "PUT")).toBe(true));
    const put = calls.find((c) => c.method === "PUT")!;
    expect(put.url).toBe(`/api/v1/proposal-templates/${OWN}`);
    expect(put.body).toEqual({
      name: "ההצעה שלנו",
      accent: "#0f6b4f",
      sections: [
        { kind: "cover", title: "הצעה ל-{{customer.name}}" },
        { kind: "pricing", heading: "המחיר" },
        { kind: "text", body: "שלום {{customer.name}}" },
        { kind: "pageBreak" },
      ],
    });
    expect(await screen.findByText("התבנית נשמרה.")).toBeTruthy();
  });

  it("shows the server's preview of the template being edited", async () => {
    const calls = api(["settings:write"]);
    open(`/settings/templates/${OWN}`);
    const frame = await screen.findByTitle("תצוגה מקדימה", {}, { timeout: 3000 });
    expect(frame.tagName).toBe("IFRAME");
    const preview = calls.find((c) => c.url.endsWith("/preview"))!;
    expect((preview.body as { sections: unknown[] }).sections).toHaveLength(3);
  });

  it("keeps a section a template needs at least one of, and requires headings on save", async () => {
    const calls = api(["settings:write"], (c) =>
      c.url.endsWith(`/v1/proposal-templates/${OWN}`) && c.method === "GET"
        ? {
            body: { template: { ...own, sections: [{ kind: "pricing", heading: "המחיר" }] }, builtIn: false },
          }
        : undefined,
    );
    open(`/settings/templates/${OWN}`);
    const user = userEvent.setup();
    const group = await screen.findByRole("group", { name: /מקטע\D*1\D*: מחיר/ });
    await user.click(within(group).getByRole("button", { name: /הסרה של מקטע/ }));
    expect(screen.getByRole("group", { name: /מקטע\D*1\D*: מחיר/ })).toBeTruthy();
    await user.clear(within(group).getByLabelText("כותרת המקטע"));
    await user.click(screen.getByRole("button", { name: "שמירה" }));
    expect(within(group).getByText("שדה חובה")).toBeTruthy();
    expect(calls.some((c) => c.method === "PUT")).toBe(false);
  });

  it("adds a picture section: the components' pictures at once, a library picture once one is chosen", async () => {
    const PICTURE = "00000000-0000-4000-8000-0000000000f1";
    const calls = api(["settings:write", "catalog:read"], (c) =>
      c.url.endsWith("/v1/images") && c.method === "GET"
        ? {
            body: {
              items: [
                {
                  id: PICTURE,
                  name: "התקנה בדויה",
                  contentType: "image/png",
                  sizeBytes: 9000,
                  hasThumbnail: false,
                  createdAt: "2026-12-01T00:00:00.000Z",
                },
              ],
            },
          }
        : c.url.endsWith(`/v1/images/${PICTURE}/content`)
          ? { body: "png" }
          : undefined,
    );
    open(`/settings/templates/${OWN}`);
    const user = userEvent.setup();
    await screen.findByLabelText("שם התבנית");
    await user.selectOptions(screen.getByLabelText("סוג המקטע"), "image");
    await user.click(screen.getByRole("button", { name: "הוספת מקטע" }));
    const group = screen.getByRole("group", { name: /מקטע\D*4\D*: תמונה/ });
    expect(within(group).getByText(/רכיב בלי תמונה לא מוצג/)).toBeTruthy();
    // from the library: nothing is saved until a picture is chosen
    await user.selectOptions(within(group).getByLabelText("מקור התמונה"), "library");
    await user.click(screen.getByRole("button", { name: "שמירה" }));
    expect(within(group).getByText("יש לבחור תמונה מהספרייה.")).toBeTruthy();
    expect(calls.some((c) => c.method === "PUT")).toBe(false);
    await user.selectOptions(await within(group).findByLabelText("התמונה"), PICTURE);
    await user.type(within(group).getByLabelText(/כיתוב/), "מערכת שהתקנו");
    await user.selectOptions(within(group).getByLabelText("גודל"), "half");
    await user.click(screen.getByRole("button", { name: "שמירה" }));
    await waitFor(() => expect(calls.some((c) => c.method === "PUT")).toBe(true));
    const put = calls.find((c) => c.method === "PUT")!.body as { sections: unknown[] };
    expect(put.sections[3]).toEqual({
      kind: "image",
      source: "library",
      imageId: PICTURE,
      caption: "מערכת שהתקנו",
      size: "half",
    });
  });

  it("shows a built-in template read-only, with a way to copy it", async () => {
    api(["settings:write"]);
    open("/settings/templates/standard");
    expect(await screen.findByRole("heading", { name: "הצעה מלאה", level: 1 })).toBeTruthy();
    expect(screen.getByText(/זו תבנית מובנית/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "שמירה" })).toBeNull();
    expect(screen.getByRole("button", { name: "שכפול" })).toBeTruthy();
    expect(within(screen.getByRole("list")).getAllByRole("listitem")).toHaveLength(1);
  });
});

describe("proposal form template", () => {
  beforeEach(signedIn);

  const design = {
    id: "00000000-0000-4000-8000-0000000000d1",
    name: "חלופה א",
    summary: { kwp: 50, batteryKwh: 0 },
  } as unknown as DesignDto;

  it("starts from the company default and sends the chosen template", async () => {
    api(["projects:read"]);
    const submitted: ProposalInput[] = [];
    renderWithApp(
      <ProposalForm
        designs={[design]}
        submitLabel="יצירה"
        onSubmit={async (input) => {
          submitted.push(input);
        }}
        onCancel={() => undefined}
      />,
    );
    const select = (await screen.findByLabelText("תבנית")) as HTMLSelectElement;
    expect(select.value).toBe(OWN);
    expect(within(select).getByRole("option", { name: "ההצעה שלנו (ברירת מחדל)" })).toBeTruthy();
    const user = userEvent.setup();
    await user.selectOptions(select, "short");
    await user.click(screen.getByRole("button", { name: "יצירה" }));
    await waitFor(() => expect(submitted).toHaveLength(1));
    expect(submitted[0]!.templateId).toBe("short");
  });

  it("falls back to the default when the earlier template was removed, and says so", async () => {
    api(["projects:read"]);
    renderWithApp(
      <ProposalForm
        designs={[design]}
        initial={{ designId: design.id, templateId: "00000000-0000-4000-8000-0000000000ff", discountPct: 0 }}
        submitLabel="שמירה"
        onSubmit={async () => undefined}
        onCancel={() => undefined}
      />,
    );
    const select = (await screen.findByLabelText("תבנית")) as HTMLSelectElement;
    expect(select.value).toBe(OWN);
    expect(screen.getByText(/התבנית שנבחרה קודם נמחקה/)).toBeTruthy();
  });
});
