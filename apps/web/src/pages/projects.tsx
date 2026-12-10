import type { ProjectStage } from "@spark/domain";
import type { MessageKey } from "@spark/i18n";
import { Alert, Badge, Loading, PageHeader } from "@spark/ui";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router";
import { errorMessage, useApp } from "../lib/context";

const OPEN: ProjectStage[] = ["lead", "survey", "analysis", "design", "proposal", "negotiation"];
const CLOSED: ProjectStage[] = ["won", "installation", "operation", "lost"];

/** Pipeline board: one column per open stage; closed stages summarised below. */
export function ProjectsPage() {
  const { api, t } = useApp();
  const list = useQuery({ queryKey: ["projects", "all"], queryFn: () => api.projects.list({ limit: 200 }) });
  return (
    <>
      <PageHeader
        title={t.t("projects.title")}
        action={
          <Link className="sp-button sp-button--primary" to="/customers">
            {t.t("projects.new")}
          </Link>
        }
      />
      {list.isLoading ? <Loading label={t.t("common.loading")} /> : null}
      {list.error ? <Alert title={errorMessage(t, list.error)} /> : null}
      {list.data ? (
        <>
          {/* scrolls sideways on narrow screens: named and focusable so it can be scrolled with the keyboard */}
          <div className="board" role="group" aria-label={t.t("projects.boardLabel")} tabIndex={0}>
            {OPEN.map((stage) => {
              const items = list.data.items.filter((p) => p.stage === stage);
              return (
                <section
                  key={stage}
                  className="board__column"
                  id={stage}
                  aria-label={t.t(`projects.stage.${stage}` as MessageKey)}
                >
                  <h2>
                    <span>{t.t(`projects.stage.${stage}` as MessageKey)}</span>
                    <bdi className="sp-num sp-muted">{items.length}</bdi>
                  </h2>
                  {items.length === 0 ? <span className="sp-muted">{t.t("projects.emptyStage")}</span> : null}
                  {items.map((p) => (
                    <Link key={p.id} className="board__item" to={`/projects/${p.id}`}>
                      <strong>{p.title}</strong>
                      <span className="sp-muted">{p.customerName}</span>
                      {p.expectedValueIls ? (
                        <span className="sp-muted"> {t.ils(p.expectedValueIls)}</span>
                      ) : null}
                    </Link>
                  ))}
                </section>
              );
            })}
          </div>
          <div className="sp-cluster" style={{ marginBlockStart: "var(--sp-space-5)" }}>
            {CLOSED.map((stage) => (
              <Badge key={stage} tone={stage === "lost" ? "neutral" : "ok"}>
                {t.t(`projects.stage.${stage}` as MessageKey)}:{" "}
                <bdi className="sp-num">{list.data.items.filter((p) => p.stage === stage).length}</bdi>
              </Badge>
            ))}
          </div>
        </>
      ) : null}
    </>
  );
}
