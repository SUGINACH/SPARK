import type { MessageKey } from "@spark/i18n";
import { Alert, Badge, Loading, PageHeader, Section, TableScroll, type BadgeTone } from "@spark/ui";
import { useQuery } from "@tanstack/react-query";
import { errorMessage, useApp } from "../lib/context";
import { CompanyProfileSection, CompanySettingsSection } from "./company-settings";
import { TeamSection } from "./team";
import { TemplatesSection } from "./templates";
import { MailboxSection } from "./mailbox";
import { RegulationOverrides } from "./overrides";
import { CompanyPrivacySection } from "./privacy";
import { SheetSection } from "./sheet-connection";

interface Entry {
  validFrom: string;
  validTo: string | null;
  sources: string[];
  confidence: "high" | "medium" | "low" | "unverified" | "tenant";
  note?: string;
  status?: string;
  value: unknown;
}
interface Pack {
  version: string;
  asOf: string;
  sources: Record<string, { title: string; url?: string }>;
  vat: Entry[];
  retail: {
    touPrices: Record<string, Entry[]>;
    flatTariff: Record<string, Entry[]>;
    touHolidayDefinition: Entry[];
  };
  generation: {
    fitStaircase: Entry[];
    fitTracks: (Entry & { id: string })[];
    urbanPremium: Entry[];
    complementaryStorageTariff: Entry[];
    meteringModel: Entry[];
  };
  tax: { individual: Entry[]; corporate: Entry[]; nonProfit: Entry[] };
}

const TONE: Record<Entry["confidence"], BadgeTone> = {
  high: "ok",
  medium: "neutral",
  low: "warn",
  unverified: "estimate",
  tenant: "estimate",
};

export function SettingsPage() {
  const { api, t } = useApp();
  const me = useQuery({ queryKey: ["me"], queryFn: api.me });
  const pack = useQuery({
    queryKey: ["regulation", "IL", "full"],
    queryFn: () => api.regulation.pack<Pack>(),
  });

  const trackLabel = (id: string) => {
    const key = `familyPart.${id}` as MessageKey;
    const label = t.t(key);
    return label === key ? id : label;
  };
  const rows: [MessageKey, Entry[]][] = pack.data
    ? [
        ["settings.row.vat", pack.data.vat],
        ["settings.row.touLv", pack.data.retail.touPrices.LV ?? []],
        ["settings.row.flatResidential", pack.data.retail.flatTariff.residential ?? []],
        ["settings.row.touHoliday", pack.data.retail.touHolidayDefinition],
        ["settings.row.fitStaircase", pack.data.generation.fitStaircase],
        ["settings.row.fitTracks", pack.data.generation.fitTracks],
        ["settings.row.urbanPremium", pack.data.generation.urbanPremium],
        ["settings.row.storageTariff", pack.data.generation.complementaryStorageTariff],
        ["settings.row.metering", pack.data.generation.meteringModel],
        ["settings.row.taxIndividual", pack.data.tax.individual],
        ["settings.row.taxCorporate", pack.data.tax.corporate],
        ["settings.row.taxNonProfit", pack.data.tax.nonProfit],
      ]
    : [];

  return (
    <>
      <PageHeader title={t.t("settings.title")} />
      <Section title={t.t("settings.account")}>
        {me.data ? (
          <dl className="sp-figures">
            <div className="sp-figure">
              <dt>{t.t("settings.company")}</dt>
              <dd style={{ fontSize: "var(--sp-step-0)" }}>
                <bdi className="sp-num">{me.data.tenantId}</bdi>
              </dd>
            </div>
            <div className="sp-figure">
              <dt>{t.t("settings.roles")}</dt>
              <dd style={{ fontSize: "var(--sp-step-0)" }}>
                {me.data.roles.map((r) => t.t(`role.${r}` as MessageKey)).join(", ")}
              </dd>
            </div>
          </dl>
        ) : null}
      </Section>
      {me.data?.permissions.includes("users:manage") ? (
        <TeamSection isOwner={me.data.roles.includes("owner")} />
      ) : null}
      <CompanyProfileSection canEdit={!!me.data?.permissions.includes("settings:write")} />
      <CompanySettingsSection canEdit={!!me.data?.permissions.includes("settings:write")} />
      <TemplatesSection canEdit={!!me.data?.permissions.includes("settings:write")} />
      <MailboxSection canView={!!me.data?.permissions.includes("settings:write")} />
      <SheetSection canManage={!!me.data?.permissions.includes("settings:write")} />
      <CompanyPrivacySection
        canManage={!!me.data?.permissions.includes("privacy:manage")}
        canExport={!!me.data?.permissions.includes("company:export")}
      />
      <Section title={t.t("settings.regulation")}>
        <p className="sp-muted" style={{ marginBlockEnd: "var(--sp-space-4)" }}>
          {t.t("settings.regulationHelp")}
          {pack.data ? (
            <>
              {" "}
              {t.t("settings.packVersion", {
                version: pack.data.version,
                date: t.date(`${pack.data.asOf}T12:00:00Z`),
              })}
            </>
          ) : null}
        </p>
        {pack.isLoading ? <Loading label={t.t("common.loading")} /> : null}
        {pack.error ? <Alert title={errorMessage(t, pack.error)} /> : null}
        {pack.data ? (
          <TableScroll label={t.t("common.table", { name: t.t("settings.regulation") })}>
            <table className="sp-table">
              <thead>
                <tr>
                  <th scope="col">{t.t("settings.family")}</th>
                  <th scope="col">{t.t("settings.validity")}</th>
                  <th scope="col">{t.t("settings.confidence")}</th>
                  <th scope="col">{t.t("settings.sources")}</th>
                </tr>
              </thead>
              <tbody>
                {rows.flatMap(([label, entries]) =>
                  entries.map((e, i) => (
                    <tr key={`${label}-${i}`}>
                      <td>
                        {t.t(label)}
                        {"id" in e ? (
                          <span className="sp-muted"> ({trackLabel(String((e as { id: string }).id))})</span>
                        ) : null}
                        {e.status === "proposed" ? (
                          <span className="sp-muted"> {t.t("settings.proposed")}</span>
                        ) : null}
                      </td>
                      <td className="validity">
                        {e.validTo ? (
                          <>
                            <bdi className="sp-num">{t.date(`${e.validFrom}T12:00:00Z`)}</bdi>–
                            <bdi className="sp-num">{t.date(`${e.validTo}T12:00:00Z`)}</bdi>
                          </>
                        ) : (
                          t.t("settings.fromDate", { date: t.date(`${e.validFrom}T12:00:00Z`) })
                        )}
                      </td>
                      <td>
                        <Badge tone={TONE[e.confidence]}>
                          {t.t(`confidence.${e.confidence}` as MessageKey)}
                        </Badge>
                      </td>
                      <td className="sp-muted" style={{ fontSize: "var(--sp-step--1)" }}>
                        {e.sources.map((s) => pack.data!.sources[s]?.title ?? s).join("; ")}
                      </td>
                    </tr>
                  )),
                )}
              </tbody>
            </table>
          </TableScroll>
        ) : null}
      </Section>
      {pack.data && me.data?.permissions.includes("settings:write") ? (
        <RegulationOverrides pack={pack.data} />
      ) : null}
    </>
  );
}
