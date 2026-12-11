import { ApiError, type LoadEstimateDto } from "@spark/api-client";
import { DeviceCategory, PropertyType, type LoadEstimateData } from "@spark/domain";
import type { MessageKey } from "@spark/i18n";
import {
  Alert,
  Badge,
  Button,
  Checkbox,
  EmptyState,
  Loading,
  PageHeader,
  Section,
  SelectField,
  TableScroll,
  TextField,
  useToast,
} from "@spark/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { errorMessage, useApp } from "../lib/context";
import { monthLabel } from "../lib/time";

const MONTHS = Array.from({ length: 12 }, (_, k) => k + 1);
const monthName = (m: number) => monthLabel(`2026-${String(m).padStart(2, "0")}`);
const WEEKDAYS = [0, 1, 2, 3, 4, 5, 6];

/** Consumption estimates saved on a project (DAT-05, DAT-06): listed on the project page. */
export function LoadEstimatesSection({ projectId, canEdit }: { projectId: string; canEdit: boolean }) {
  const { api, t } = useApp();
  const toast = useToast();
  const qc = useQueryClient();
  const list = useQuery({
    queryKey: ["load-estimates", projectId],
    queryFn: () => api.loadEstimates.list(projectId),
  });
  const refresh = () => qc.invalidateQueries({ queryKey: ["load-estimates", projectId] });
  const copy = useMutation({
    mutationFn: (e: LoadEstimateDto) =>
      api.loadEstimates.create(projectId, {
        name: t.t("estimates.copyName", { name: e.name }),
        data: e.data,
      }),
    onSuccess: async () => {
      await refresh();
      toast.show(t.t("estimates.copied"));
    },
  });
  const remove = useMutation({
    mutationFn: (id: string) => api.loadEstimates.remove(id),
    onSuccess: async () => {
      await refresh();
      toast.show(t.t("estimates.deleted"));
    },
  });
  const items = list.data?.items ?? [];
  return (
    <Section
      title={t.t("estimates.title")}
      action={
        canEdit ? (
          <div className="sp-cluster">
            <Link
              className="sp-button sp-button--secondary"
              to={`/projects/${projectId}/estimates/new?kind=inventory`}
            >
              {t.t("estimates.newInventory")}
            </Link>
            <Link
              className="sp-button sp-button--secondary"
              to={`/projects/${projectId}/estimates/new?kind=bills`}
            >
              {t.t("estimates.newBills")}
            </Link>
          </div>
        ) : undefined
      }
    >
      {list.isLoading ? <Loading label={t.t("common.loading")} /> : null}
      {list.error ? <Alert title={errorMessage(t, list.error)} /> : null}
      {list.data && items.length === 0 ? <EmptyState title={t.t("estimates.empty")} /> : null}
      {remove.error ? <Alert title={errorMessage(t, remove.error)} /> : null}
      {copy.error ? <Alert title={errorMessage(t, copy.error)} /> : null}
      {items.length > 0 ? (
        <>
          <TableScroll label={t.t("common.table", { name: t.t("estimates.title") })}>
            <table className="sp-table">
              <thead>
                <tr>
                  <th scope="col">{t.t("estimates.col.name")}</th>
                  <th scope="col">{t.t("estimates.col.kind")}</th>
                  <th scope="col">{t.t("estimates.col.updated")}</th>
                  {canEdit ? <th scope="col">{t.t("common.actions")}</th> : null}
                </tr>
              </thead>
              <tbody>
                {items.map((e) => (
                  <tr key={e.id}>
                    <td>
                      <Link to={`/estimates/${e.id}`}>{e.name}</Link>{" "}
                      {e.origin === "portal" ? (
                        <Badge tone="estimate">{t.t("estimates.fromPortal")}</Badge>
                      ) : null}
                    </td>
                    <td>{t.t(`estimates.kind.${e.kind}` as MessageKey)}</td>
                    <td>{t.date(e.updatedAt)}</td>
                    {canEdit ? (
                      <td>
                        <div className="sp-cluster">
                          <Button variant="quiet" busy={copy.isPending} onClick={() => copy.mutate(e)}>
                            {t.t("estimates.copy")}
                          </Button>
                          <Button variant="quiet" onClick={() => remove.mutate(e.id)}>
                            {t.t("common.delete")}
                          </Button>
                        </div>
                      </td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </TableScroll>
          <p style={{ marginBlockStart: "var(--sp-space-3)" }}>
            <Link to={`/projects/${projectId}/sources`}>{t.t("sources.open")}</Link>
          </p>
        </>
      ) : null}
    </Section>
  );
}

// ---- the editor ----

type Unit = "w" | "kw" | "hp";
interface DeviceDraft {
  key: number;
  name: string;
  category: DeviceCategory;
  location: string;
  power: string;
  unit: Unit;
  quantity: string;
  dutyPct: string;
  days: number[];
  fromHour: number;
  toHour: number;
  allYear: boolean;
  months: number[];
  offOnHolyDays: boolean;
}

let nextKey = 1;
const newDevice = (): DeviceDraft => ({
  key: nextKey++,
  name: "",
  category: "general",
  location: "",
  power: "",
  unit: "w",
  quantity: "1",
  dutyPct: "100",
  days: [0, 1, 2, 3, 4],
  fromHour: 8,
  toHour: 17,
  allYear: true,
  months: [...MONTHS],
  offOnHolyDays: true,
});

const num = (v: string) => {
  const n = Number(v.replace(/,/g, "").trim());
  return v.trim() === "" || !Number.isFinite(n) ? undefined : n;
};

function deviceFromData(d: Extract<LoadEstimateData, { kind: "inventory" }>["devices"][number]): DeviceDraft {
  const unit: Unit = d.horsepower !== undefined ? "hp" : (d.watts ?? 0) >= 1000 ? "kw" : "w";
  const power = unit === "hp" ? d.horsepower! : unit === "kw" ? d.watts! / 1000 : d.watts!;
  return {
    key: nextKey++,
    name: d.name,
    category: d.category,
    location: d.location ?? "",
    power: String(power),
    unit,
    quantity: String(d.quantity),
    dutyPct: String(Math.round(d.dutyFactor * 1000) / 10),
    days: [...d.schedule.days],
    fromHour: d.schedule.fromHour,
    toHour: d.schedule.toHour,
    allYear: !d.schedule.months,
    months: d.schedule.months ? [...d.schedule.months] : [...MONTHS],
    offOnHolyDays: d.schedule.offOnHolyDays,
  };
}

function deviceToData(d: DeviceDraft) {
  const p = num(d.power) ?? Number.NaN;
  return {
    name: d.name.trim(),
    category: d.category,
    ...(d.location.trim() ? { location: d.location.trim() } : {}),
    ...(d.unit === "hp" ? { horsepower: p } : { watts: d.unit === "kw" ? p * 1000 : p }),
    quantity: num(d.quantity) ?? Number.NaN,
    dutyFactor: (num(d.dutyPct) ?? Number.NaN) / 100,
    schedule: {
      days: [...d.days].sort(),
      fromHour: d.fromHour,
      toHour: d.toHour,
      ...(d.allYear ? {} : { months: [...d.months].sort((a, b) => a - b) }),
      offOnHolyDays: d.offOnHolyDays,
    },
  };
}

/** A rough annual kWh while typing: the year's weeks, without holidays (the comparison has the exact one). */
function roughKwh(devices: DeviceDraft[], diversity: number): number {
  let kwh = 0;
  for (const d of devices) {
    const p = num(d.power);
    const q = num(d.quantity);
    const duty = num(d.dutyPct);
    if (p === undefined || q === undefined || duty === undefined) continue;
    const kw = (d.unit === "hp" ? p * 0.7457 : d.unit === "kw" ? p : p / 1000) * q * (duty / 100);
    const hours = d.fromHour < d.toHour ? d.toHour - d.fromHour : 24 - d.fromHour + d.toHour;
    const days = d.days.filter((x) => !(d.offOnHolyDays && x === 6)).length;
    const months = d.allYear ? 12 : d.months.length;
    kwh += kw * hours * days * (365 / 7) * (months / 12);
  }
  return kwh * diversity;
}

type Cycle = "monthly" | "bimonthly";
const PERIODS: Record<Cycle, number[][]> = {
  monthly: MONTHS.map((m) => [m]),
  bimonthly: [
    [1, 2],
    [3, 4],
    [5, 6],
    [7, 8],
    [9, 10],
    [11, 12],
  ],
};

function billsDraft(data?: Extract<LoadEstimateData, { kind: "bills" }>) {
  const cycle: Cycle = data && data.periods.some((p) => p.months.length === 2) ? "bimonthly" : "monthly";
  const kwh = PERIODS[cycle].map((months) => {
    const found = data?.periods.find((p) => p.months[0] === months[0]);
    return found ? String(found.kwh) : "";
  });
  return { cycle, kwh, propertyType: data?.propertyType ?? "" };
}

/** Creating or changing a consumption estimate: a consumer inventory, or the kWh of the bills. */
export function EstimatePage() {
  const { id: projectParam, estimateId } = useParams();
  const [search] = useSearchParams();
  const { api } = useApp();
  const existing = useQuery({
    queryKey: ["load-estimate", estimateId],
    queryFn: () => api.loadEstimates.get(estimateId!),
    enabled: !!estimateId,
  });
  if (estimateId && !existing.data) {
    return existing.error ? <Alert title={String(existing.error)} /> : <Loading label="…" />;
  }
  const kind = (existing.data?.kind ?? (search.get("kind") === "bills" ? "bills" : "inventory")) as
    "inventory" | "bills";
  return (
    <EstimateEditor
      key={existing.data?.id ?? "new"}
      projectId={existing.data?.projectId ?? projectParam!}
      kind={kind}
      {...(existing.data ? { initial: existing.data } : {})}
    />
  );
}

export function EstimateEditor({
  projectId,
  kind,
  initial,
}: {
  projectId: string;
  kind: "inventory" | "bills";
  initial?: LoadEstimateDto;
}) {
  const { api, t } = useApp();
  const toast = useToast();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const inv = initial?.data.kind === "inventory" ? initial.data : undefined;
  const [name, setName] = useState(
    initial?.name ?? t.t(kind === "inventory" ? "estimates.kind.inventory" : "estimates.kind.bills"),
  );
  const [devices, setDevices] = useState<DeviceDraft[]>(() =>
    inv ? inv.devices.map(deviceFromData) : [newDevice()],
  );
  const [diversityPct, setDiversityPct] = useState(inv ? String(Math.round(inv.diversity * 100)) : "100");
  const [bills, setBills] = useState(() =>
    billsDraft(initial?.data.kind === "bills" ? initial.data : undefined),
  );
  const [error, setError] = useState<string | null>(null);

  const body = () => {
    const data: LoadEstimateData =
      kind === "inventory"
        ? ({
            kind: "inventory",
            diversity: (num(diversityPct) ?? Number.NaN) / 100,
            devices: devices.map(deviceToData),
          } as LoadEstimateData)
        : ({
            kind: "bills",
            propertyType: bills.propertyType,
            periods: PERIODS[bills.cycle]
              .map((months, k) => ({ months, kwh: num(bills.kwh[k]!) }))
              .filter((p) => p.kwh !== undefined),
          } as LoadEstimateData);
    return { name: name.trim(), data };
  };
  const done = async () => {
    await qc.invalidateQueries({ queryKey: ["load-estimates", projectId] });
    toast.show(t.t("estimates.saved"));
    navigate(`/projects/${projectId}`);
  };
  const save = useMutation({
    mutationFn: (asCopy: boolean) =>
      initial && !asCopy
        ? api.loadEstimates.update(initial.id, body())
        : api.loadEstimates.create(projectId, body()),
    onSuccess: done,
  });
  const inUse = save.error instanceof ApiError && save.error.code === "ESTIMATE_IN_USE";

  function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!name.trim()) return setError(t.t("estimates.nameRequired"));
    if (kind === "inventory") {
      const bad = devices.findIndex(
        (d) => !d.name.trim() || !(num(d.power)! > 0) || !(num(d.quantity)! >= 1) || d.days.length === 0,
      );
      if (bad >= 0) return setError(t.t("estimates.deviceIncomplete", { n: bad + 1 }));
    } else {
      if (!bills.propertyType) return setError(t.t("estimates.propertyTypeRequired"));
      if (!bills.kwh.some((v) => (num(v) ?? 0) > 0)) return setError(t.t("estimates.billsRequired"));
    }
    save.mutate(false);
  }

  const update = (key: number, patch: Partial<DeviceDraft>) =>
    setDevices((ds) => ds.map((d) => (d.key === key ? { ...d, ...patch } : d)));
  const toggle = (list: number[], v: number) =>
    list.includes(v) ? list.filter((x) => x !== v) : [...list, v];
  const hours = Array.from({ length: 24 }, (_, h) => ({
    value: String(h),
    label: `${String(h).padStart(2, "0")}:00`,
  }));
  const ends = Array.from({ length: 24 }, (_, k) => ({
    value: String(k + 1),
    label: `${String((k + 1) % 24).padStart(2, "0")}:00`,
  }));
  const rough = kind === "inventory" ? roughKwh(devices, (num(diversityPct) ?? 100) / 100) : 0;
  const billed = bills.kwh.reduce((a, v) => a + (num(v) ?? 0), 0);

  return (
    <>
      <PageHeader
        title={t.t(
          initial
            ? "estimates.editTitle"
            : kind === "inventory"
              ? "estimates.newInventoryTitle"
              : "estimates.newBillsTitle",
        )}
        lead={t.t(kind === "inventory" ? "estimates.inventoryLead" : "estimates.billsLead")}
      />
      <form className="sp-form" onSubmit={submit} noValidate>
        <TextField label={t.t("estimates.name")} value={name} onChange={(e) => setName(e.target.value)} />
        {kind === "inventory" ? (
          <>
            {devices.map((d, i) => (
              <fieldset key={d.key} className="settings-group">
                <legend>{d.name.trim() || t.t("estimates.device", { n: i + 1 })}</legend>
                <div className="sp-form__row">
                  <TextField
                    label={t.t("estimates.deviceName")}
                    value={d.name}
                    onChange={(e) => update(d.key, { name: e.target.value })}
                  />
                  <SelectField
                    label={t.t("estimates.category")}
                    value={d.category}
                    onChange={(e) => update(d.key, { category: e.target.value as DeviceCategory })}
                    options={DeviceCategory.options.map((c) => ({
                      value: c,
                      label: t.t(`estimates.category.${c}` as MessageKey),
                    }))}
                  />
                  <TextField
                    label={t.t("estimates.location")}
                    optionalLabel={t.t("common.optional")}
                    value={d.location}
                    onChange={(e) => update(d.key, { location: e.target.value })}
                  />
                </div>
                <div className="sp-form__row">
                  <TextField
                    label={t.t("estimates.power")}
                    value={d.power}
                    onChange={(e) => update(d.key, { power: e.target.value })}
                    inputMode="decimal"
                    dir="ltr"
                  />
                  <SelectField
                    label={t.t("estimates.unit")}
                    value={d.unit}
                    onChange={(e) => update(d.key, { unit: e.target.value as Unit })}
                    options={[
                      { value: "w", label: t.t("estimates.unit.w") },
                      { value: "kw", label: t.t("estimates.unit.kw") },
                      { value: "hp", label: t.t("estimates.unit.hp") },
                    ]}
                  />
                  <TextField
                    label={t.t("estimates.quantity")}
                    value={d.quantity}
                    onChange={(e) => update(d.key, { quantity: e.target.value })}
                    inputMode="numeric"
                    dir="ltr"
                  />
                  <TextField
                    label={t.t("estimates.duty")}
                    hint={t.t("estimates.dutyHint")}
                    value={d.dutyPct}
                    onChange={(e) => update(d.key, { dutyPct: e.target.value })}
                    inputMode="decimal"
                    dir="ltr"
                  />
                </div>
                <fieldset className="estimate-days">
                  <legend>{t.t("estimates.days")}</legend>
                  <div className="sp-cluster">
                    {WEEKDAYS.map((w) => (
                      <Checkbox
                        key={w}
                        label={t.t(`export.weekday.${w}` as MessageKey)}
                        checked={d.days.includes(w)}
                        onChange={() => update(d.key, { days: toggle(d.days, w) })}
                      />
                    ))}
                  </div>
                </fieldset>
                <div className="sp-form__row">
                  <SelectField
                    label={t.t("estimates.from")}
                    value={String(d.fromHour)}
                    onChange={(e) => update(d.key, { fromHour: Number(e.target.value) })}
                    options={hours}
                  />
                  <SelectField
                    label={t.t("estimates.to")}
                    hint={d.fromHour >= d.toHour ? t.t("estimates.overnight") : undefined}
                    value={String(d.toHour)}
                    onChange={(e) => update(d.key, { toHour: Number(e.target.value) })}
                    options={ends}
                  />
                </div>
                <Checkbox
                  label={t.t("estimates.offOnHolyDays")}
                  checked={d.offOnHolyDays}
                  onChange={(e) => update(d.key, { offOnHolyDays: e.target.checked })}
                />
                <Checkbox
                  label={t.t("estimates.allYear")}
                  checked={d.allYear}
                  onChange={(e) => update(d.key, { allYear: e.target.checked })}
                />
                {!d.allYear ? (
                  <fieldset className="estimate-days">
                    <legend>{t.t("estimates.months")}</legend>
                    <div className="sp-cluster">
                      {MONTHS.map((m) => (
                        <Checkbox
                          key={m}
                          label={monthName(m)}
                          checked={d.months.includes(m)}
                          onChange={() => update(d.key, { months: toggle(d.months, m) })}
                        />
                      ))}
                    </div>
                  </fieldset>
                ) : null}
                <div className="sp-cluster">
                  <Button
                    variant="quiet"
                    onClick={() =>
                      setDevices((ds) => {
                        const k = ds.findIndex((x) => x.key === d.key);
                        return [...ds.slice(0, k + 1), { ...d, key: nextKey++ }, ...ds.slice(k + 1)];
                      })
                    }
                  >
                    {t.t("estimates.duplicateDevice")}
                  </Button>
                  {devices.length > 1 ? (
                    <Button
                      variant="quiet"
                      onClick={() => setDevices((ds) => ds.filter((x) => x.key !== d.key))}
                    >
                      {t.t("estimates.removeDevice")}
                    </Button>
                  ) : null}
                </div>
              </fieldset>
            ))}
            <div className="sp-cluster">
              <Button variant="secondary" onClick={() => setDevices((ds) => [...ds, newDevice()])}>
                {t.t("estimates.addDevice")}
              </Button>
            </div>
            <TextField
              label={t.t("estimates.diversity")}
              hint={t.t("estimates.diversityHint")}
              value={diversityPct}
              onChange={(e) => setDiversityPct(e.target.value)}
              inputMode="decimal"
              dir="ltr"
            />
            <p className="sp-muted" aria-live="polite">
              {t.t("estimates.rough", { kwh: t.number(rough) })}
            </p>
          </>
        ) : (
          <>
            <div className="sp-form__row">
              <SelectField
                label={t.t("designs.propertyType")}
                value={bills.propertyType}
                onChange={(e) => setBills({ ...bills, propertyType: e.target.value })}
                options={[
                  { value: "", label: "—" },
                  ...PropertyType.options.map((p) => ({
                    value: p,
                    label: t.t(`propertyType.${p}` as MessageKey),
                  })),
                ]}
              />
              <SelectField
                label={t.t("estimates.cycle")}
                value={bills.cycle}
                onChange={(e) => {
                  const cycle = e.target.value as Cycle;
                  setBills({ ...bills, cycle, kwh: PERIODS[cycle].map(() => "") });
                }}
                options={[
                  { value: "monthly", label: t.t("estimates.cycle.monthly") },
                  { value: "bimonthly", label: t.t("estimates.cycle.bimonthly") },
                ]}
              />
            </div>
            <div className="sp-form__row estimate-bills">
              {PERIODS[bills.cycle].map((months, k) => (
                <TextField
                  key={months.join("-")}
                  label={t.t("estimates.billKwh", { period: months.map(monthName).join("–") })}
                  value={bills.kwh[k]!}
                  onChange={(e) =>
                    setBills({ ...bills, kwh: bills.kwh.map((v, j) => (j === k ? e.target.value : v)) })
                  }
                  inputMode="decimal"
                  dir="ltr"
                />
              ))}
            </div>
            <p className="sp-muted" aria-live="polite">
              {t.t("estimates.billedTotal", { kwh: t.number(billed) })}
            </p>
          </>
        )}
        {error ? <Alert title={error} /> : null}
        {inUse ? (
          <Alert tone="warn" title={t.t("errors.code.ESTIMATE_IN_USE")}>
            <Button variant="secondary" busy={save.isPending} onClick={() => save.mutate(true)}>
              {t.t("estimates.saveCopy")}
            </Button>
          </Alert>
        ) : save.error ? (
          <Alert title={errorMessage(t, save.error)} />
        ) : null}
        <div className="sp-form__actions">
          <Button type="submit" variant="primary" busy={save.isPending}>
            {t.t("estimates.save")}
          </Button>
          <Link className="sp-button sp-button--quiet" to={`/projects/${projectId}`}>
            {t.t("common.cancel")}
          </Link>
        </div>
      </form>
    </>
  );
}
