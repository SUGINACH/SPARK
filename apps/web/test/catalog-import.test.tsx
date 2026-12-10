import type { CatalogImportReport } from "@spark/api-client";
import { cleanup, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { toBase64 } from "../src/lib/files";
import { CatalogImport } from "../src/pages/catalog-import";
import { renderWithApp, signedIn, stubApi } from "./render";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

const LIST = "00000000-0000-4000-8000-0000000000d1";
const report = (over: Partial<CatalogImportReport>): CatalogImportReport => ({
  applied: false,
  created: 1,
  updated: 2,
  unchanged: 3,
  prices: 4,
  sheets: [
    { name: "פאנלים", category: "panel", rows: 6 },
    { name: "הערות", category: null, rows: 0 },
  ],
  issues: [],
  ignoredColumns: [],
  lines: [],
  ...over,
});

describe("catalog import", () => {
  it("checks the file, shows what to fix, and imports a clean one", async () => {
    signedIn();
    let answer = report({ issues: [{ sheet: "פאנלים", row: 9, column: "הספק (וואט)", code: "INVALID" }] });
    const calls = stubApi(() => ({ body: answer }));
    const onDone = vi.fn();
    renderWithApp(
      <CatalogImport
        lists={[
          {
            id: LIST,
            name: "2026",
            validFrom: "2026-01-01",
            currency: "ILS",
            current: true,
            items: 3,
            createdAt: "",
          },
        ]}
        defaultListId={LIST}
        onDone={onDone}
        onCancel={() => undefined}
      />,
    );
    const user = userEvent.setup();
    const check = screen.getByRole("button", { name: "בדיקת הקובץ" }) as HTMLButtonElement;
    expect(check.disabled).toBe(true);
    const bytes = new Uint8Array([80, 75, 3, 4, 1, 2, 3]);
    await user.upload(screen.getByLabelText(/קובץ Excel/), new File([bytes], "catalog.xlsx"));
    await user.click(screen.getByRole("button", { name: "בדיקת הקובץ" }));
    expect(calls[0]!.body).toEqual({ file: toBase64(bytes), priceListId: LIST, apply: false });
    const issues = screen.getByRole("region", { name: /יש לתקן בקובץ/ });
    expect(within(issues).getByText("הערך לא תקין.")).toBeTruthy();
    expect(within(issues).getByText("9")).toBeTruthy();
    expect(screen.getByText(/הערות/)).toBeTruthy();
    // no import while there is something to fix
    expect(screen.queryByRole("button", { name: "ייבוא" })).toBeNull();

    answer = report({});
    await user.click(screen.getByRole("button", { name: "בדיקת הקובץ" }));
    await user.click(await screen.findByRole("button", { name: "ייבוא" }));
    expect(calls.at(-1)!.body).toMatchObject({ apply: true, priceListId: LIST });
    expect(onDone).toHaveBeenCalled();
  });

  it("encodes large files in chunks", () => {
    const big = new Uint8Array(100_000).map((_, i) => i % 256);
    expect(atob(toBase64(big)).length).toBe(100_000);
  });
});
