import { Alert, Button } from "@spark/ui";
import { useState, type ReactNode } from "react";
import {
  createHashRouter,
  Navigate,
  NavLink,
  Outlet,
  RouterProvider,
  useNavigate,
  type RouteObject,
} from "react-router";
import { problem, useField } from "./field";
import { CatalogPage } from "./pages/catalog";
import { ConnectPage } from "./pages/connect";
import { CustomerFormPage, CustomerPage, CustomersPage } from "./pages/customers";
import { EstimatePage } from "./pages/estimate";
import { ProjectFormPage, ProjectPage } from "./pages/projects";
import { SettingsPage } from "./pages/settings";

/** A screen's top: its title, and the way back on screens below the tabs. */
export function Screen({
  title,
  back,
  children,
  action,
}: {
  title: string;
  back?: boolean;
  children: ReactNode;
  action?: ReactNode;
}) {
  const { t } = useField();
  const navigate = useNavigate();
  return (
    <>
      <header className="fa-top">
        {back ? (
          <button
            type="button"
            className="fa-back"
            onClick={() => navigate(-1)}
            aria-label={t.t("field.back")}
          >
            <span aria-hidden="true">→</span>
          </button>
        ) : null}
        <h1>{title}</h1>
        {action ? <div className="fa-top__action">{action}</div> : null}
      </header>
      <main className="fa-main">{children}</main>
    </>
  );
}

function Shell() {
  const { t, saved, offline, error, reload, reading } = useField();
  if (!saved) return <Navigate to="/connect" replace />;
  const signInAgain = error && ["sign_in", "device_expired"].includes(error.code);
  return (
    <div className="fa-shell">
      {offline ? (
        <p className="fa-banner" role="status">
          {t.t("field.offline")}
        </p>
      ) : null}
      {signInAgain ? (
        <div className="fa-banner fa-banner--alert" role="alert">
          <p>{problem(t, error)}</p>
          <NavLink to="/connect" className="sp-button sp-button--secondary">
            {t.t("field.signInAgain")}
          </NavLink>
        </div>
      ) : error && !offline ? (
        <div className="fa-banner fa-banner--alert">
          <Alert title={problem(t, error)}>
            <Button variant="quiet" busy={reading} onClick={() => void reload().catch(() => undefined)}>
              {t.t("field.retry")}
            </Button>
          </Alert>
        </div>
      ) : null}
      <Outlet />
      <nav className="fa-tabs" aria-label={t.t("field.tabs")}>
        <NavLink to="/" end>
          {t.t("field.tab.customers")}
        </NavLink>
        <NavLink to="/catalog">{t.t("field.tab.catalog")}</NavLink>
        <NavLink to="/settings">{t.t("field.tab.settings")}</NavLink>
      </nav>
    </div>
  );
}

// in the address's hash: the app is opened from its own files, where only "/" exists
export const routes: RouteObject[] = [
  { path: "/connect", element: <ConnectPage /> },
  {
    element: <Shell />,
    children: [
      { path: "/", element: <CustomersPage /> },
      { path: "/customers/new", element: <CustomerFormPage /> },
      { path: "/customers/:id", element: <CustomerPage /> },
      { path: "/customers/:id/edit", element: <CustomerFormPage /> },
      { path: "/customers/:id/projects/new", element: <ProjectFormPage /> },
      { path: "/projects/:id", element: <ProjectPage /> },
      { path: "/projects/:id/edit", element: <ProjectFormPage /> },
      { path: "/projects/:id/estimate", element: <EstimatePage /> },
      { path: "/catalog", element: <CatalogPage /> },
      { path: "/settings", element: <SettingsPage /> },
      { path: "*", element: <Navigate to="/" replace /> },
    ],
  },
];

export function App() {
  const [router] = useState(() => createHashRouter(routes));
  return <RouterProvider router={router} />;
}
