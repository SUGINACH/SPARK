import type { MessageKey } from "@spark/i18n";
import { TariffRibbon } from "@spark/ui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { NavLink, Outlet, useNavigate } from "react-router";
import {
  IconCatalog,
  IconCustomers,
  IconHome,
  IconMeter,
  IconPipeline,
  IconSettings,
  IconSun,
} from "./components/icons";
import { useApp } from "./lib/context";

const NAV: { to: string; label: MessageKey; icon: () => React.JSX.Element; end?: boolean }[] = [
  { to: "/", label: "nav.home", icon: IconHome, end: true },
  { to: "/customers", label: "nav.customers", icon: IconCustomers },
  { to: "/projects", label: "nav.projects", icon: IconPipeline },
  { to: "/analysis", label: "nav.analysis", icon: IconMeter },
  { to: "/estimate", label: "nav.estimate", icon: IconSun },
  { to: "/catalog", label: "nav.catalog", icon: IconCatalog },
  { to: "/settings", label: "nav.settings", icon: IconSettings },
];

function Ribbon() {
  const { api, t } = useApp();
  const day = useQuery({
    queryKey: ["tou-day"],
    queryFn: () => api.regulation.touDay(),
    staleTime: 10 * 60_000,
  });
  if (!day.data) return <div className="app-ribbon-placeholder" aria-hidden="true" />;
  const d = day.data;
  const restNote = d.specialDays.length ? d.specialDays.join(", ") : t.t("ribbon.restDay");
  return (
    <TariffRibbon
      peakHours={d.peakHours}
      currentHour={d.currentHour}
      labels={{
        title: t.t("ribbon.label"),
        peak: t.t("ribbon.peak"),
        offPeak: t.t("ribbon.offPeak"),
        nowPeak: t.t("ribbon.peakNow"),
        nowOffPeak: t.t("ribbon.offPeakNow"),
        season: `${t.t(`season.${d.season}` as MessageKey)}, ${d.hebrewDate}`,
        ...(d.dayType === "restDay" ? { dayNote: restNote } : {}),
      }}
    />
  );
}

/** The company to work in, for a person who belongs to more than one (IAM-04). */
function CompanySwitch() {
  const { api, t, session, signIn } = useApp();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const companies = useQuery({
    queryKey: ["companies", session?.token],
    queryFn: api.companies,
    staleTime: 5 * 60_000,
  });
  const items = companies.data?.items ?? [];
  if (!session || items.length < 2) return null;
  return (
    <label className="company-switch">
      <span className="sp-visually-hidden">{t.t("company.switch")}</span>
      <select
        className="sp-input"
        value={session.tenantId}
        onChange={(e) => {
          signIn({ token: session.token, tenantId: e.target.value });
          // nothing cached for one company may show in another
          qc.clear();
          navigate("/");
        }}
      >
        {items.map((c) => (
          <option key={c.tenantId} value={c.tenantId}>
            {c.name}
          </option>
        ))}
      </select>
    </label>
  );
}

export function Shell() {
  const { t, signOut } = useApp();
  return (
    <div className="app">
      <a className="sp-skip" href="#main">
        {t.t("app.skipToContent")}
      </a>
      <nav className="app-nav" aria-label={t.t("nav.main")}>
        <div className="app-brand">{t.t("app.name")}</div>
        <ul>
          {NAV.map(({ to, label, icon: Icon, end }) => (
            <li key={to}>
              <NavLink
                to={to}
                end={end ?? false}
                className={({ isActive }) => `app-nav__link${isActive ? " is-active" : ""}`}
              >
                <Icon />
                <span>{t.t(label)}</span>
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
      <header className="app-header">
        <Ribbon />
        <CompanySwitch />
        <button type="button" className="sp-button sp-button--quiet" onClick={signOut}>
          {t.t("nav.signOut")}
        </button>
      </header>
      <main id="main" className="app-main" tabIndex={-1}>
        <Outlet />
      </main>
    </div>
  );
}
