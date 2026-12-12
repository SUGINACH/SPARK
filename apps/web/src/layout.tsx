import type { MessageKey } from "@spark/i18n";
import { TariffRibbon } from "@spark/ui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { Link, NavLink, Outlet, useNavigate } from "react-router";
import {
  IconCatalog,
  IconCustomers,
  IconHome,
  IconMeter,
  IconPipeline,
  IconSearch,
  IconSettings,
  IconSun,
} from "./components/icons";
import { useApp } from "./lib/context";
import { endSessionUrl, rememberCompany } from "./lib/oidc";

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
          signIn({ ...session, tenantId: e.target.value });
          rememberCompany(e.target.value);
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

/** "/" opens the search from anywhere outside a field, as in most web apps (F-02). */
function useSearchShortcut() {
  const navigate = useNavigate();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey) return;
      const el = e.target as HTMLElement | null;
      if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return;
      e.preventDefault();
      navigate("/search");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [navigate]);
}

/** The company's accent for the whole app, and its logo for the side bar (F-01). */
function useCompanyTheme(): string | null {
  const { api } = useApp();
  const settings = useQuery({
    queryKey: ["company-settings"],
    queryFn: api.settings.company,
    staleTime: 300_000,
  });
  const accent = settings.data?.branding.accent;
  useEffect(() => {
    if (!accent) return;
    const root = document.documentElement;
    root.style.setProperty("--sp-accent", accent);
    return () => {
      root.style.removeProperty("--sp-accent");
    };
  }, [accent]);
  return settings.data?.branding.logoDataUrl ?? null;
}

/**
 * Sign out here, and at the identity provider too when the person signed in through it (F-02), so the next
 * person at this computer has to sign in again.
 */
function useSignOut(): () => void {
  const { api, session, signOut } = useApp();
  const qc = useQueryClient();
  const config = useQuery({ queryKey: ["auth-config"], queryFn: api.auth.config, staleTime: Infinity });
  return () => {
    const idToken = session?.provider === "oidc" ? session.token : undefined;
    signOut();
    qc.clear();
    const there = config.data?.mode === "oidc" && idToken ? endSessionUrl(config.data, idToken) : null;
    if (there) window.location.assign(there);
  };
}

/** The Windows app signs its one owner in by itself (apps/desktop): there is nobody to sign out. */
function inDesktopApp(): boolean {
  try {
    return sessionStorage.getItem("spark.desktop") === "1";
  } catch {
    return false;
  }
}

export function Shell() {
  const { t } = useApp();
  const signOut = useSignOut();
  const desktop = inDesktopApp();
  useSearchShortcut();
  const logo = useCompanyTheme();
  return (
    <div className="app">
      <a className="sp-skip" href="#main">
        {t.t("app.skipToContent")}
      </a>
      <nav className="app-nav" aria-label={t.t("nav.main")}>
        <div className="app-brand">
          {logo ? <img className="app-brand__logo" src={logo} alt="" /> : null}
          {t.t("app.name")}
        </div>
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
        <Link className="sp-button sp-button--quiet app-search-link" to="/search" aria-keyshortcuts="/">
          <IconSearch />
          <span>{t.t("search.open")}</span>
        </Link>
        <CompanySwitch />
        {desktop ? null : (
          <button type="button" className="sp-button sp-button--quiet" onClick={signOut}>
            {t.t("nav.signOut")}
          </button>
        )}
      </header>
      <main id="main" className="app-main" tabIndex={-1}>
        <Outlet />
        <footer className="app-footer">
          <Link to="/accessibility">{t.t("a11y.title")}</Link>
        </footer>
      </main>
    </div>
  );
}
