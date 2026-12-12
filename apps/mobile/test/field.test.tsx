import { describe, expect, it } from "vitest";
import { whatsappNumber } from "../src/pages/customers";
import { emptyTables, merge, SHEET_URL, type Customer } from "../src/sheet";

const customer = (id: string, version: number, name: string): Customer => ({
  id,
  version,
  deleted: false,
  createdAt: null,
  updatedAt: null,
  updatedBy: null,
  kind: "individual",
  name,
  contactName: null,
  phone: null,
  email: null,
  taxId: null,
  address: null,
  locality: null,
  vatReclaim: null,
  notes: null,
  legacyId: null,
});

describe("the field app's sheet helpers", () => {
  it("accepts only a web app address of Apps Script", () => {
    expect(SHEET_URL.test("https://script.google.com/macros/s/AKfyTEST-1/exec")).toBe(true);
    expect(SHEET_URL.test("https://script.google.com/macros/s/AKfyTEST-1/dev")).toBe(false);
    expect(SHEET_URL.test("http://script.google.com/macros/s/AKfyTEST-1/exec")).toBe(false);
    expect(SHEET_URL.test("https://example.com/macros/s/AKfyTEST-1/exec")).toBe(false);
  });

  it("merges a read since a time into the phone's copy: the higher version wins", () => {
    const copy = merge(emptyTables(), { customers: [customer("a", 2, "ישן"), customer("b", 1, "בי")] });
    const next = merge(copy, { customers: [customer("a", 3, "חדש"), customer("b", 0, "ישן יותר")] });
    expect(next.customers.map((c) => [c.id, c.name])).toEqual([
      ["a", "חדש"],
      ["b", "בי"],
    ]);
    expect(next.projects).toEqual([]);
  });

  it("turns an Israeli phone number into WhatsApp's form", () => {
    expect(whatsappNumber("050-1234567")).toBe("972501234567");
    expect(whatsappNumber("+972 50 123 4567")).toBe("972501234567");
    expect(whatsappNumber("12345")).toBeNull();
  });
});
