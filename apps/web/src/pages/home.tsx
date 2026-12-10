import type { ProjectStage } from "@spark/domain";
import type { MessageKey } from "@spark/i18n";
import { Alert, EmptyState, Loading, PageHeader, Section, TableScroll } from "@spark/ui";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router";
import { errorMessage, useApp } from "../lib/context";

const OPEN: ProjectStage[] = ["lead", "survey", "analysis", "design", "proposal", "negotiation"];

export function HomePage() {
  const { api, t } = useApp();
  const projects = useQuery({
    queryKey: ["projects", "all"],
    queryFn: () => api.projects.list({ limit: 200 }),
  });

  return (
    <>
      <PageHeader
        title={t.t("nav.home")}
        action={
          <Link className="sp-button sp-button--primary" to="/customers?new=1">
            {t.t("customers.new")}
          </Link>
        }
      />
      <nav className="home-more" aria-label={t.t("nav.more")}>
        <Link className="sp-button sp-button--secondary" to="/catalog">
          {t.t("nav.catalog")}
        </Link>
        <Link className="sp-button sp-button--secondary" to="/settings">
          {t.t("nav.settings")}
        </Link>
      </nav>
      {projects.isLoading ? <Loading label={t.t("common.loading")} /> : null}
      {projects.error ? <Alert title={errorMessage(t, projects.error)} /> : null}
      {projects.data ? (
        projects.data.items.length === 0 ? (
          <EmptyState title={t.t("home.empty")} />
        ) : (
          <>
            <Section title={t.t("home.pipeline")}>
              <ul className="board" style={{ listStyle: "none", margin: 0, padding: 0 }}>
                {OPEN.map((stage) => {
                  const n = projects.data.items.filter((p) => p.stage === stage).length;
                  return (
                    <li key={stage}>
                      <Link className="board__item" to={`/projects#${stage}`}>
                        <strong className="sp-num" style={{ fontSize: "var(--sp-step-2)" }}>
                          {t.number(n)}
                        </strong>
                        <span>{t.t(`projects.stage.${stage}` as MessageKey)}</span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </Section>
            <Section title={t.t("home.recent")}>
              <TableScroll label={t.t("common.table", { name: t.t("home.recent") })}>
                <table className="sp-table">
                  <thead>
                    <tr>
                      <th scope="col">{t.t("projects.field.title")}</th>
                      <th scope="col">{t.t("projects.field.customer")}</th>
                      <th scope="col">{t.t("projects.field.stage")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {projects.data.items.slice(0, 6).map((p) => (
                      <tr key={p.id}>
                        <td>
                          <Link to={`/projects/${p.id}`}>{p.title}</Link>
                        </td>
                        <td>{p.customerName}</td>
                        <td>{t.t(`projects.stage.${p.stage}` as MessageKey)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </TableScroll>
            </Section>
          </>
        )
      ) : null}
    </>
  );
}
