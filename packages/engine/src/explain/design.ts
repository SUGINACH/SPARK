import type { Provenance } from "@spark/regulation";
import type { DesignInput, DesignResult } from "../design/evaluate";
import { pvFactor } from "../design/evaluate";
import { node, weakestConfidence, type ExplainNode } from "./tree";

/**
 * The explanation tree of one design (CALC-21, E-15): year one's energy (production, load, self-consumption,
 * the bill, the battery) and the economics, each node with its formula, value and unit, and the regulation
 * parameters it rests on, with their sources and validity. The UI shows it to answer "why this number?".
 */
export function explainDesign(
  input: DesignInput,
  result: DesignResult,
  options: { loadEstimated?: boolean } = {},
): ExplainNode {
  const y1 = result.energyByYear[0]!;
  const { project: p, baseline: b } = result.year1;
  const params = (prefix: string) => result.provenance.filter((x) => x.family.startsWith(prefix));
  const withParams = (n: ExplainNode, list: Provenance[]): ExplainNode =>
    list.length > 0 ? { ...n, params: list, confidence: weakestConfidence(list) } : n;

  let specificYield = 0;
  for (const v of input.site.pvPerKwp) specificYield += v;
  let loadKwh = 0;
  for (const v of input.site.load.values) loadKwh += v;
  const f1 = pvFactor(1, input.degradation);

  const children: ExplainNode[] = [
    node("pv1", "new kWp × specific yield × degradation factor (year 1)", y1.pvKwh, "kWh", [
      node("kwp", "installed panel power", input.system.kwp, "kWp"),
      node(
        "specificYield",
        "Σ hourly kWh per kWp in the base year (weather year or sine model)",
        specificYield,
        "kWh/kWp",
      ),
      node("pvFactor1", "1 − first-year degradation", f1, "×"),
    ]),
    node(
      "load",
      "Σ hourly load in the base year",
      loadKwh,
      "kWh",
      undefined,
      options.loadEstimated ? { confidence: "estimate" } : {},
    ),
  ];
  if (input.metering !== "fullSale" && y1.pvKwh > 0) {
    children.push(
      node("selfConsumption1", "1 − sold ÷ new production", 1 - y1.soldKwh / y1.pvKwh, "share", [
        node("sold1", "export with the system − export without it", y1.soldKwh, "kWh"),
        node("onSite1", "new production − sold", y1.pvKwh - y1.soldKwh, "kWh"),
      ]),
    );
  }
  children.push(
    withParams(
      node(
        "billSavings1",
        "bill without the system − bill with it (energy, before VAT)",
        y1.billSavingsIls,
        "ILS",
        [
          node("baselineBill1", "Σ grid import × hourly price, without the system", b.billIls, "ILS"),
          node("projectBill1", "Σ grid import × hourly price, with the system", p.billIls, "ILS"),
          node("gridImport1", "kWh drawn from the grid with the system", p.gridImport, "kWh"),
        ],
      ),
      params("retail."),
    ),
  );
  if (input.system.battery) {
    children.push(
      node("storage1", "battery energy delivered to the load", p.batteryToLoad, "kWh", [
        node("cycles1", "delivered ÷ usable capacity", p.equivalentFullCycles, "cycles"),
        node("gridToBattery1", "charged from the grid", p.gridToBattery, "kWh"),
        node("pvToBattery1", "charged from the panels", p.pvToBattery, "kWh"),
        node("batteryInWindows1", "delivered in Shabbat and holiday windows", p.batteryInWindows, "kWh"),
      ]),
    );
  }
  // the economics, with the parameters each line rests on
  const finance = (n: ExplainNode): ExplainNode => {
    const kids = n.children?.map(finance);
    const out = kids ? { ...n, children: kids } : n;
    switch (n.id) {
      case "vatFactor":
        return withParams(out, params("vat"));
      case "fitRate1":
        return withParams(out, params("generation.fit"));
      case "premium1":
        return withParams(out, params("generation.urbanPremium"));
      case "savings1":
        return withParams(out, params("retail."));
      case "tax1": {
        const list = params("tax.");
        // tax rules await the CPA (D-01): never more certain than that, whatever the pack says
        return list.length > 0 ? { ...out, params: list, confidence: "unverified" } : out;
      }
      default:
        return out;
    }
  };
  children.push(finance(result.finance.explain));
  return node("design", "the design's year one and its lifetime", null, "", children);
}

/** The node with this id, depth first, or null. */
export function findNode(tree: ExplainNode, id: string): ExplainNode | null {
  if (tree.id === id) return tree;
  for (const c of tree.children ?? []) {
    const hit = findNode(c, id);
    if (hit) return hit;
  }
  return null;
}
