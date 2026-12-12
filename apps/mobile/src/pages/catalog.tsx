import { EmptyState, TextField } from "@spark/ui";
import { useMemo, useState } from "react";
import { Screen } from "../app";
import { live, useField } from "../field";

const ORDER = ["panel", "inverter", "battery", "mounting", "installation", "protection", "addon", "service"];

/** The company's items with their sale prices, read-only (SPARK on the computer keeps the catalog). */
export function CatalogPage() {
  const { t, data, estimateSettings } = useField();
  const [q, setQ] = useState("");
  const vat = estimateSettings?.vatRate ?? null;
  const groups = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const items = live(data.items).filter(
      (i) =>
        i.active !== false &&
        (!needle ||
          [i.manufacturer, i.model, i.sku, i.description].some((v) => v?.toLowerCase().includes(needle))),
    );
    return ORDER.map((category) => ({
      category,
      items: items
        .filter((i) => i.category === category)
        .sort((a, b) => `${a.manufacturer} ${a.model}`.localeCompare(`${b.manufacturer} ${b.model}`, "he")),
    })).filter((g) => g.items.length > 0);
  }, [data.items, q]);
  return (
    <Screen title={t.t("field.catalog.title")}>
      <div className="fa-toolbar">
        <TextField
          label={t.t("field.catalog.search")}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          type="search"
          autoComplete="off"
        />
      </div>
      {groups.length === 0 ? (
        <EmptyState title={q ? t.t("field.catalog.noMatch") : t.t("field.catalog.empty")} />
      ) : (
        groups.map((g) => (
          <section key={g.category} className="fa-section" aria-labelledby={`fa-cat-${g.category}`}>
            <h2 id={`fa-cat-${g.category}`}>
              {t.t(`catalog.category.${g.category}` as Parameters<typeof t.t>[0])}
            </h2>
            <ul className="fa-list">
              {g.items.map((i) => (
                <li key={i.id} className="fa-card">
                  <span className="fa-card__title">
                    {i.manufacturer} <bdi>{i.model}</bdi>
                  </span>
                  {i.priceExVatIls !== null ? (
                    <span>
                      {t.t("field.catalog.priceExVat", { amount: t.ils(i.priceExVatIls) })}
                      {vat !== null
                        ? `, ${t.t("field.catalog.priceInclVat", { amount: t.ils(i.priceExVatIls * (1 + vat)) })}`
                        : ""}
                    </span>
                  ) : (
                    <span className="sp-muted">{t.t("field.catalog.noPrice")}</span>
                  )}
                  {i.description ? <span className="sp-muted">{i.description}</span> : null}
                </li>
              ))}
            </ul>
          </section>
        ))
      )}
    </Screen>
  );
}
