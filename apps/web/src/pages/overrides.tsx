import type { CompanySettings, RegulationOverride } from "@spark/domain";
import type { MessageKey } from "@spark/i18n";
import { Alert, Button, Section, SelectField, TextField, useToast } from "@spark/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState, type FormEvent } from "react";
import { errorMessage, useApp } from "../lib/context";

interface Entry {
  validFrom: string;
  validTo: string | null;
  value: unknown;
}

/** The families a company may give its own value for, with the label of their row in the table above. */
export const OVERRIDABLE: { family: string; label: MessageKey }[] = [
  { family: "vat", label: "settings.row.vat" },
  { family: "retail.touPrices.LV", label: "settings.row.touLv" },
  { family: "retail.flatTariff.residential", label: "settings.row.flatResidential" },
  { family: "generation.fitStaircase", label: "settings.row.fitStaircase" },
  { family: "generation.urbanPremium", label: "settings.row.urbanPremium" },
  { family: "generation.complementaryStorageTariff", label: "settings.row.storageTariff" },
  { family: "tax.individual", label: "settings.row.taxIndividual" },
  { family: "tax.corporate", label: "settings.row.taxCorporate" },
];

const today = () => new Date().toISOString().slice(0, 10);
const at = (pack: unknown, family: string) =>
  family.split(".").reduce<unknown>((n, k) => (n as Record<string, unknown> | undefined)?.[k], pack) as
    Entry[] | undefined;
/** The entry in force today, or the latest one. */
const currentEntry = (entries: Entry[] | undefined) => {
  if (!entries?.length) return undefined;
  const d = today();
  return (
    entries.find((e) => e.validFrom <= d && (e.validTo === null || e.validTo >= d)) ??
    entries.slice().sort((a, b) => b.validFrom.localeCompare(a.validFrom))[0]
  );
};

/** Every number in a value, by path: the fields of the form. */
function numbers(value: unknown, path: string[] = []): { path: string[]; value: number }[] {
  if (typeof value === "number") return [{ path, value }];
  if (value && typeof value === "object")
    return Object.entries(value).flatMap(([k, v]) => numbers(v, [...path, k]));
  return [];
}
function withNumbers(value: unknown, edits: Map<string, number>, path: string[] = []): unknown {
  if (typeof value === "number") return edits.get(path.join(".")) ?? value;
  if (Array.isArray(value)) return value.map((v, k) => withNumbers(v, edits, [...path, String(k)]));
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [k, withNumbers(v, edits, [...path, k])]),
    );
  return value;
}

/** The company's own regulation values (B-08, F-11): listed, added and removed by whoever manages settings. */
export function RegulationOverrides({ pack }: { pack: unknown }) {
  const { api, t } = useApp();
  const toast = useToast();
  const qc = useQueryClient();
  const settings = useQuery({ queryKey: ["company-settings"], queryFn: api.settings.company });
  const list: RegulationOverride[] =
    (settings.data as CompanySettings | undefined)?.regulationOverrides ?? [];
  const [family, setFamily] = useState("");
  const [fields, setFields] = useState<Record<string, string>>({});
  const [validFrom, setValidFrom] = useState(today());
  const [validTo, setValidTo] = useState("");
  const [note, setNote] = useState("");
  const [source, setSource] = useState("");
  const [error, setError] = useState<string | null>(null);
  const base = useMemo(() => currentEntry(at(pack, family)), [pack, family]);
  const nums = useMemo(() => (base ? numbers(base.value) : []), [base]);
  const label = (f: string) => {
    const known = OVERRIDABLE.find((o) => o.family === f);
    return known ? t.t(known.label) : f;
  };
  const partLabel = (path: string[]) =>
    path
      .map((k) => (/^\d+$/.test(k) ? String(Number(k) + 1) : t.t(`override.key.${k}` as MessageKey)))
      .join(" › ");

  const save = useMutation({
    mutationFn: (next: RegulationOverride[]) => api.regulationOverrides.save(next),
    onSuccess: async (_r, next) => {
      await qc.invalidateQueries({ queryKey: ["company-settings"] });
      await qc.invalidateQueries({ queryKey: ["regulation"] });
      toast.show(t.t(next.length < list.length ? "override.removed" : "override.saved"));
      if (next.length >= list.length) {
        setFamily("");
        setNote("");
        setSource("");
        setValidTo("");
      }
    },
  });

  function add(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!base) return;
    const edits = new Map<string, number>();
    for (const n of nums) {
      const raw = fields[n.path.join(".")];
      if (raw === undefined || raw.trim() === "") continue;
      const v = Number(raw.replace(/,/g, ""));
      if (!Number.isFinite(v)) return setError(t.t("errors.code.INVALID_OVERRIDE"));
      edits.set(n.path.join("."), v);
    }
    if (note.trim().length < 3) return setError(t.t("override.noteHint"));
    save.mutate([
      ...list,
      {
        family,
        validFrom,
        validTo: validTo || null,
        value: withNumbers(base.value, edits),
        note: note.trim(),
        ...(source.trim() ? { source: source.trim() } : {}),
      },
    ]);
  }

  return (
    <Section title={t.t("override.title")}>
      <p className="sp-muted">{t.t("override.lead")}</p>
      {list.length === 0 ? <p>{t.t("override.none")}</p> : null}
      {list.length > 0 ? (
        <ul className="plain-list intake-links">
          {list.map((o, k) => (
            <li key={`${o.family}-${o.validFrom}-${k}`} className="sp-cluster">
              <strong>{label(o.family)}</strong>
              <span>
                {o.validTo
                  ? t.t("override.period", {
                      from: t.date(`${o.validFrom}T12:00:00Z`),
                      to: t.date(`${o.validTo}T12:00:00Z`),
                    })
                  : t.t("override.open", { from: t.date(`${o.validFrom}T12:00:00Z`) })}
              </span>
              <span className="sp-muted">{o.note}</span>
              <Button
                variant="quiet"
                busy={save.isPending}
                onClick={() => save.mutate(list.filter((_, j) => j !== k))}
              >
                {t.t("override.remove")}
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
      <form className="sp-form" onSubmit={add} noValidate style={{ marginBlockStart: "var(--sp-space-4)" }}>
        <SelectField
          label={t.t("override.add")}
          value={family}
          onChange={(e) => {
            setFamily(e.target.value);
            setFields({});
          }}
          options={[
            { value: "", label: "—" },
            ...OVERRIDABLE.map((o) => ({ value: o.family, label: t.t(o.label) })),
          ]}
        />
        {family && base ? (
          <>
            <div className="sp-form__row">
              {nums.map((n) => (
                <TextField
                  key={n.path.join(".")}
                  label={partLabel(n.path)}
                  hint={t.t("override.current", { value: String(n.value) })}
                  value={fields[n.path.join(".")] ?? String(n.value)}
                  onChange={(e) => setFields({ ...fields, [n.path.join(".")]: e.target.value })}
                  inputMode="decimal"
                  dir="ltr"
                />
              ))}
            </div>
            <div className="sp-form__row">
              <TextField
                label={t.t("override.from")}
                type="date"
                value={validFrom}
                onChange={(e) => setValidFrom(e.target.value)}
                dir="ltr"
              />
              <TextField
                label={t.t("override.to")}
                type="date"
                value={validTo}
                onChange={(e) => setValidTo(e.target.value)}
                dir="ltr"
              />
            </div>
            <TextField
              label={t.t("override.note")}
              hint={t.t("override.noteHint")}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
            <TextField
              label={t.t("override.source")}
              optionalLabel={t.t("common.optional")}
              type="url"
              dir="ltr"
              value={source}
              onChange={(e) => setSource(e.target.value)}
            />
            {error ? <Alert title={error} /> : null}
            {save.error ? <Alert title={errorMessage(t, save.error)} /> : null}
            <div className="sp-form__actions">
              <Button type="submit" variant="primary" busy={save.isPending}>
                {t.t("override.save")}
              </Button>
            </div>
          </>
        ) : null}
      </form>
    </Section>
  );
}
