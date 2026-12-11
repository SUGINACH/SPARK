import type { MessageKey } from "@spark/i18n";
import { Alert, Loading, PageHeader, TextField } from "@spark/ui";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { errorMessage, useApp } from "../lib/context";

/** One search over customers, projects and proposals (F-02). The query stays in the address, to share or go back. */
export function SearchPage() {
  const { api, t } = useApp();
  const [params, setParams] = useSearchParams();
  const [text, setText] = useState(params.get("q") ?? "");
  const [q, setQ] = useState(text.trim());
  // wait for a pause in typing before asking the server
  useEffect(() => {
    const id = setTimeout(() => {
      const next = text.trim();
      setQ(next);
      setParams(next ? { q: next } : {}, { replace: true });
    }, 250);
    return () => clearTimeout(id);
  }, [text, setParams]);
  const results = useQuery({
    queryKey: ["search", q],
    queryFn: () => api.search(q),
    enabled: q.length >= 2,
    placeholderData: keepPreviousData,
  });
  const r = q.length >= 2 ? results.data : undefined;
  const total = r ? r.customers.length + r.projects.length + r.proposals.length : 0;

  return (
    <>
      <PageHeader title={t.t("search.title")} />
      <form role="search" onSubmit={(e) => e.preventDefault()}>
        <TextField
          label={t.t("search.label")}
          hint={t.t("search.hint")}
          type="search"
          value={text}
          onChange={(e) => setText(e.target.value)}
          autoFocus
          autoComplete="off"
        />
      </form>
      <div className="search-results" aria-live="polite">
        {text.trim().length === 1 ? <p className="sp-muted">{t.t("search.short")}</p> : null}
        {results.isFetching && !r ? <Loading label={t.t("common.loading")} /> : null}
        {results.error ? <Alert title={errorMessage(t, results.error)} /> : null}
        {r && total === 0 ? <p>{t.t("search.none", { q: r.q })}</p> : null}
        {r && total > 0 ? <p className="sp-muted">{t.t("search.count", { n: total })}</p> : null}
        {r && r.customers.length > 0 ? (
          <section>
            <h2>{t.t("search.customers")}</h2>
            <ul className="plain-list">
              {r.customers.map((c) => (
                <li key={c.id}>
                  <Link to={`/customers/${c.id}`}>{c.name}</Link>
                  {[c.locality, c.phone, c.email].some(Boolean) ? (
                    <span className="sp-muted">
                      {" "}
                      {[c.locality, c.phone, c.email].filter(Boolean).map((v, k) => (
                        <bdi key={k}>
                          {k > 0 ? ", " : ""}
                          {v}
                        </bdi>
                      ))}
                    </span>
                  ) : null}
                </li>
              ))}
            </ul>
          </section>
        ) : null}
        {r && r.projects.length > 0 ? (
          <section>
            <h2>{t.t("search.projects")}</h2>
            <ul className="plain-list">
              {r.projects.map((p) => (
                <li key={p.id}>
                  <Link to={`/projects/${p.id}`}>{p.title}</Link>{" "}
                  <span className="sp-muted">
                    {p.customerName}, {t.t(`projects.stage.${p.stage}` as MessageKey)}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
        {r && r.proposals.length > 0 ? (
          <section>
            <h2>{t.t("search.proposals")}</h2>
            <ul className="plain-list">
              {r.proposals.map((p) => (
                <li key={p.id}>
                  <Link to={`/proposals/${p.id}`}>
                    <bdi>{p.number}</bdi>
                  </Link>{" "}
                  <span className="sp-muted">
                    {p.customerName}
                    {p.status ? `, ${t.t(`proposals.status.${p.status}` as MessageKey)}` : ""}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </div>
    </>
  );
}
