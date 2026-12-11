import type { DesignInput } from "@spark/domain";
import { Alert, Loading, PageHeader, useToast } from "@spark/ui";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { errorMessage, useApp } from "../lib/context";
import { DesignForm } from "./design-form";

/**
 * A new design of a project, on a page of its own so the bill of quantities has room. With `?from=<id>` it
 * starts from another design of the project; prices then come from the price list in force today.
 */
export function DesignNewPage() {
  const { id: projectId = "" } = useParams();
  const [params] = useSearchParams();
  const from = params.get("from");
  // or from a sizing run: its input and the size picked (0 = the best, 1.. = the alternatives)
  const sizingId = from ? null : params.get("sizing");
  const pick = Number(params.get("pick") ?? 0);
  const { api, t } = useApp();
  const toast = useToast();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [chosenList, setChosenList] = useState<string | null>(null);

  const project = useQuery({ queryKey: ["project", projectId], queryFn: () => api.projects.get(projectId) });
  const customerId = project.data?.customerId;
  const customer = useQuery({
    queryKey: ["customer", customerId],
    queryFn: () => api.customers.get(customerId!),
    enabled: !!customerId && !!project.data?.siteId,
  });
  const designs = useQuery({ queryKey: ["designs", projectId], queryFn: () => api.designs.list(projectId) });
  const profiles = useQuery({
    queryKey: ["load-profiles", projectId],
    queryFn: () => api.loadProfiles.list(projectId),
  });
  const estimates = useQuery({
    queryKey: ["load-estimates", projectId],
    queryFn: () => api.loadEstimates.list(projectId),
  });
  const projectFiles = useQuery({ queryKey: ["files", projectId], queryFn: () => api.files.list(projectId) });
  const companySettings = useQuery({ queryKey: ["company-settings"], queryFn: api.settings.company });
  const source = useQuery({
    queryKey: ["design", from],
    queryFn: () => api.designs.get(from!),
    enabled: !!from,
  });
  const sizing = useQuery({
    queryKey: ["job", sizingId],
    queryFn: () => api.jobs.get(sizingId!),
    enabled: !!sizingId,
  });
  const lists = useQuery({ queryKey: ["price-lists"], queryFn: api.catalog.priceLists });
  const current = lists.data?.items.find((l) => l.current) ?? null;
  const priceListId = chosenList ?? current?.id ?? null;
  const catalog = useQuery({
    queryKey: ["catalog", "bom", priceListId],
    queryFn: () => api.catalog.items({ active: "all", ...(priceListId ? { priceListId } : {}) }),
    // another price list keeps the form (and what was typed) on screen while its prices load
    placeholderData: keepPreviousData,
  });

  const loading =
    project.isLoading ||
    designs.isLoading ||
    profiles.isLoading ||
    lists.isLoading ||
    (catalog.isLoading && !catalog.data) ||
    (!!from && source.isLoading) ||
    (!!sizingId && sizing.isLoading) ||
    customer.isLoading;
  if (loading) return <Loading label={t.t("common.loading")} />;
  const error = project.error ?? source.error;
  if (error || !project.data) return <Alert title={errorMessage(t, error)} />;

  const p = project.data;
  const site = customer.data?.sites.find((s) => s.id === p.siteId) ?? null;
  const base = source.data && source.data.projectId === projectId ? source.data : undefined;
  const run = sizing.data && sizing.data.projectId === projectId ? sizing.data : undefined;
  const picked = run?.result ? (pick === 0 ? run.result.best : run.result.alternatives[pick - 1]) : undefined;
  const seed: DesignInput | undefined =
    run && picked
      ? {
          name: "",
          load: run.input.load,
          system: { kwp: picked.kwp, batteryKwh: picked.storageKwh },
          metering: run.input.metering,
          fitTrack: run.input.fitTrack ?? "staircase",
          urbanPremium: run.input.urbanPremium ?? false,
          holyBackup: !!run.input.holyBackup && picked.storageKwh > 0,
          ...(run.input.connectionRequestDate
            ? { connectionRequestDate: run.input.connectionRequestDate }
            : {}),
          ...(run.input.firstYear ? { firstYear: run.input.firstYear } : {}),
          capexExVat: picked.capexExVat,
          loan: run.input.loan ?? null,
        }
      : undefined;
  const count = designs.data?.items.length ?? 0;
  const back = `/projects/${projectId}?tab=sizing`;

  return (
    <>
      <PageHeader
        title={base ? t.t("designs.copyOf", { name: base.name }) : t.t("designs.new")}
        lead={p.title}
      />
      <p style={{ marginBlockEnd: "var(--sp-space-5)" }}>
        <Link to={back}>{t.t("designs.back")}</Link>
      </p>
      {seed && picked ? (
        <Alert
          tone="info"
          title={t.t("designs.seeded", {
            kwp: t.number(picked.kwp, 1),
            kwh: t.number(picked.storageKwh, 1),
          })}
        />
      ) : null}
      {catalog.error || lists.error ? (
        <Alert tone="warn" title={errorMessage(t, catalog.error ?? lists.error)} />
      ) : null}
      <div className="design-editor">
        <DesignForm
          // a new form when the source design arrives, so it starts from it
          key={base?.id ?? (seed ? `sizing-${sizingId}-${pick}` : "new")}
          profiles={profiles.data?.items ?? []}
          estimates={estimates.data?.items ?? []}
          files={projectFiles.data?.items ?? []}
          companyYield={companySettings.data?.production.yieldKwhPerKwp ?? null}
          {...(base ? { initial: base.input } : seed ? { initial: seed } : {})}
          // a string parameter: a saved name must not carry the directional marks used around numbers
          defaultName={
            base
              ? `${base.name} (2)`
              : seed
                ? t.t("designs.fromSizing", { n: String(count + 1) })
                : t.t("designs.defaultName", { n: String(count + 1) })
          }
          roofAreaM2={site?.roofAreaM2 ?? null}
          {...(catalog.data && lists.data
            ? {
                catalog: {
                  items: catalog.data.items,
                  costVisible: catalog.data.costVisible,
                  priceLists: lists.data.items,
                  priceListId: catalog.data.priceList?.id ?? priceListId,
                  onPriceListChange: setChosenList,
                },
              }
            : {})}
          onCancel={() => navigate(back)}
          onSubmit={async (input) => {
            const created = await api.designs.create(projectId, input);
            await qc.invalidateQueries({ queryKey: ["designs", projectId] });
            toast.show(t.t("designs.created"));
            navigate(`/designs/${created.id}`);
          }}
        />
      </div>
    </>
  );
}
