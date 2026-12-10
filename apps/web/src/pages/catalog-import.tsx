import type { CatalogImportReport, PriceListDto } from "@spark/api-client";
import type { MessageKey } from "@spark/i18n";
import { Alert, Button, Figures, SelectField, TableScroll, useToast } from "@spark/ui";
import { useId, useState } from "react";
import { errorMessage, useApp } from "../lib/context";

const MAX_BYTES = 10 * 1024 * 1024;

/** File bytes as base64, in chunks (a large file would overflow one call's arguments). */
export function toBase64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/**
 * Importing the catalog workbook (CAT-07): the file is checked first and the report shows what would be
 * added and changed, or which cells to fix; only a clean file can be imported, all at once.
 */
export function CatalogImport({
  lists,
  defaultListId,
  onDone,
  onCancel,
}: {
  lists: PriceListDto[];
  defaultListId: string | null;
  onDone: () => Promise<void> | void;
  onCancel: () => void;
}) {
  const { api, t } = useApp();
  const toast = useToast();
  const fileId = useId();
  const [file, setFile] = useState<{ name: string; base64: string } | null>(null);
  const [listId, setListId] = useState(defaultListId ?? "");
  const [report, setReport] = useState<CatalogImportReport | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState<"check" | "apply" | null>(null);

  async function run(apply: boolean) {
    if (!file) return;
    setBusy(apply ? "apply" : "check");
    setFailure(null);
    try {
      const r = await api.catalog.import({ file: file.base64, priceListId: listId || null, apply });
      if (apply) {
        toast.show(t.t("catalog.imported", { created: r.created, updated: r.updated, prices: r.prices }));
        await onDone();
      } else setReport(r);
    } catch (err) {
      setFailure(errorMessage(t, err));
    } finally {
      setBusy(null);
    }
  }

  const unknown = report?.sheets.filter((s) => s.category === null).map((s) => s.name) ?? [];
  const changes = report ? report.created + report.updated + report.prices : 0;
  return (
    <div className="sp-form">
      <p>{t.t("catalog.importLead")}</p>
      <div className="sp-field">
        <label className="sp-field__label" htmlFor={fileId}>
          {t.t("catalog.importFile")}
        </label>
        <input
          id={fileId}
          className="sp-input"
          type="file"
          accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            setReport(null);
            setFailure(null);
            if (!f) return setFile(null);
            if (f.size > MAX_BYTES) {
              setFile(null);
              setFailure(t.t("catalog.import.tooLarge"));
              return;
            }
            setFile({ name: f.name, base64: toBase64(new Uint8Array(await f.arrayBuffer())) });
          }}
        />
      </div>
      <SelectField
        label={t.t("catalog.importPriceList")}
        value={listId}
        onChange={(e) => {
          setListId(e.target.value);
          setReport(null);
        }}
        options={[
          { value: "", label: t.t("catalog.importNoPrices") },
          ...lists.map((l) => ({
            value: l.id,
            label: t.t("catalog.priceListOption", { name: l.name, date: t.date(`${l.validFrom}T12:00:00Z`) }),
          })),
        ]}
      />

      {report ? (
        <div className="import-report" aria-live="polite">
          <Figures
            items={[
              { label: t.t("catalog.import.created"), value: t.number(report.created) },
              { label: t.t("catalog.import.updated"), value: t.number(report.updated) },
              { label: t.t("catalog.import.unchanged"), value: t.number(report.unchanged) },
              ...(listId ? [{ label: t.t("catalog.import.prices"), value: t.number(report.prices) }] : []),
            ]}
          />
          {report.ignoredColumns.length > 0 ? (
            <p className="sp-muted">
              {t.t("catalog.import.ignored", { columns: report.ignoredColumns.join(", ") })}
            </p>
          ) : null}
          {unknown.length > 0 ? (
            <p className="sp-muted">{t.t("catalog.import.unknownSheets", { names: unknown.join(", ") })}</p>
          ) : null}
          {report.issues.length > 0 ? (
            <>
              <Alert tone="warn" title={t.t("catalog.import.issues")} />
              <TableScroll label={t.t("common.table", { name: t.t("catalog.import.issues") })}>
                <table className="sp-table">
                  <thead>
                    <tr>
                      <th scope="col">{t.t("catalog.import.col.sheet")}</th>
                      <th scope="col" className="sp-num">
                        {t.t("catalog.import.col.row")}
                      </th>
                      <th scope="col">{t.t("catalog.import.col.column")}</th>
                      <th scope="col">{t.t("catalog.import.col.problem")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.issues.slice(0, 200).map((i, k) => (
                      <tr key={k}>
                        <td>{i.sheet}</td>
                        <td className="sp-num">{i.row ?? ""}</td>
                        <td>{i.column ?? ""}</td>
                        <td>{t.t(`catalog.import.issue.${i.code}` as MessageKey)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </TableScroll>
            </>
          ) : changes === 0 ? (
            <p>{t.t("catalog.import.nothing")}</p>
          ) : null}
        </div>
      ) : null}

      {failure ? <Alert title={failure} /> : null}
      <div className="sp-form__actions">
        {report && report.issues.length === 0 && changes > 0 ? (
          <Button variant="primary" busy={busy === "apply"} onClick={() => void run(true)}>
            {t.t("catalog.importApply")}
          </Button>
        ) : (
          <Button variant="primary" busy={busy === "check"} disabled={!file} onClick={() => void run(false)}>
            {t.t("catalog.importCheck")}
          </Button>
        )}
        <Button variant="quiet" onClick={onCancel}>
          {t.t("common.cancel")}
        </Button>
      </div>
    </div>
  );
}
