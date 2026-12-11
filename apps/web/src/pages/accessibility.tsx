import { Alert, Loading } from "@spark/ui";
import { useQuery } from "@tanstack/react-query";
import { Link, useLocation, useParams } from "react-router";
import { errorMessage, useApp } from "../lib/context";

const ADJUSTMENTS = [
  "a11y.adj.keyboard",
  "a11y.adj.structure",
  "a11y.adj.contrast",
  "a11y.adj.charts",
  "a11y.adj.touch",
  "a11y.adj.signature",
] as const;
const GAPS = ["a11y.gap.screenReader", "a11y.gap.pdf"] as const;

/**
 * The accessibility statement (F-13): what was done, how to use it, what is not accessible yet and the way
 * around it, and whom to contact. The team reads it inside the app; customers through their link.
 */
export function AccessibilityPage() {
  const { token } = useParams();
  const { pathname } = useLocation();
  const { api, t } = useApp();
  const data = useQuery({
    queryKey: ["accessibility", token ?? "me"],
    queryFn: () => (token ? api.accessibility.forLink(token) : api.accessibility.mine()),
    retry: false,
  });
  const back = token ? pathname.replace(/\/accessibility$/, "") : null;
  const body = (
    <>
      <h1>{t.t("a11y.title")}</h1>
      {data.isLoading ? <Loading label={t.t("common.loading")} /> : null}
      {data.error ? <Alert title={errorMessage(t, data.error)} /> : null}
      {data.data ? (
        <>
          <p>{t.t("a11y.lead", { company: data.data.company })}</p>
          <h2>{t.t("a11y.adjustments")}</h2>
          <p>{t.t("a11y.standard")}</p>
          <ul>
            {ADJUSTMENTS.map((k) => (
              <li key={k}>{t.t(k)}</li>
            ))}
          </ul>
          <h2>{t.t("a11y.use")}</h2>
          <p>{t.t("a11y.useText")}</p>
          <h2>{t.t("a11y.gaps")}</h2>
          <ul>
            {GAPS.map((k) => (
              <li key={k}>{t.t(k)}</li>
            ))}
          </ul>
          <h2>{t.t("a11y.contact")}</h2>
          <p>{t.t("a11y.contactText")}</p>
          <ul className="plain-list">
            {data.data.contact.name ? <li>{data.data.contact.name}</li> : null}
            {data.data.contact.phone ? (
              <li>
                {t.t("a11y.phone")}: <bdi dir="ltr">{data.data.contact.phone}</bdi>
              </li>
            ) : null}
            {data.data.contact.email ? (
              <li>
                {t.t("a11y.email")}:{" "}
                <a href={`mailto:${data.data.contact.email}`}>{data.data.contact.email}</a>
              </li>
            ) : null}
            {data.data.contact.address ? (
              <li>
                {t.t("a11y.address")}: {data.data.contact.address}
              </li>
            ) : null}
          </ul>
          {!data.data.contact.phone && !data.data.contact.email ? (
            <p className="sp-muted">{t.t("a11y.noContact", { company: data.data.company })}</p>
          ) : null}
          <p className="sp-muted">
            {t.t("a11y.updated", { date: t.date(`${data.data.updated}T12:00:00Z`) })}
          </p>
        </>
      ) : null}
      {back ? (
        <p>
          <Link to={back}>{t.t("a11y.back")}</Link>
        </p>
      ) : null}
    </>
  );
  return token ? <main className="portal">{body}</main> : body;
}
