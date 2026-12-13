import "@spark/ui/styles.css";
import "./app.css";
import { ToastProvider } from "@spark/ui";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { createBrowserRouter, Navigate, RouterProvider, useLocation } from "react-router";
import { Shell } from "./layout";
import { AppProvider, useApp } from "./lib/context";
import { HomePage } from "./pages/home";
import { LoginPage } from "./pages/login";

function RequireSession({ children }: { children: ReactNode }) {
  const { session } = useApp();
  const location = useLocation();
  // a session without a company (signed in to accept an invitation) does not open the workspace; after
  // signing in, the person comes back to the screen they asked for
  return session?.tenantId ? (
    children
  ) : (
    <Navigate to="/login" replace state={{ from: `${location.pathname}${location.search}` }} />
  );
}

const router = createBrowserRouter([
  { path: "/login", element: <LoginPage /> },
  // back from the identity provider (F-02)
  {
    path: "/auth/callback",
    lazy: async () => ({ Component: (await import("./pages/auth-callback")).AuthCallbackPage }),
  },
  // the customer portal: no sign-in, the link token is the key
  { path: "/p/:token", lazy: async () => ({ Component: (await import("./pages/portal")).PortalPage }) },
  // the accessibility statement, reached from a customer's link (F-13)
  {
    path: "/p/:token/accessibility",
    lazy: async () => ({ Component: (await import("./pages/accessibility")).AccessibilityPage }),
  },
  {
    path: "/d/:token/accessibility",
    lazy: async () => ({ Component: (await import("./pages/accessibility")).AccessibilityPage }),
  },
  // the customer's data form (Q-09): also without sign-in
  { path: "/d/:token", lazy: async () => ({ Component: (await import("./pages/intake")).IntakePage }) },
  // joining a company: signed in, before belonging to it
  { path: "/invite/:token", lazy: async () => ({ Component: (await import("./pages/invite")).InvitePage }) },
  {
    element: (
      <RequireSession>
        <Shell />
      </RequireSession>
    ),
    children: [
      { index: true, element: <HomePage /> },
      // every other screen loads on first visit, so the first paint stays small on a phone
      {
        path: "customers",
        lazy: async () => ({ Component: (await import("./pages/customers")).CustomersPage }),
      },
      {
        path: "customers/:id",
        lazy: async () => ({ Component: (await import("./pages/customer")).CustomerPage }),
      },
      {
        path: "projects",
        lazy: async () => ({ Component: (await import("./pages/projects")).ProjectsPage }),
      },
      {
        path: "accessibility",
        lazy: async () => ({ Component: (await import("./pages/accessibility")).AccessibilityPage }),
      },
      {
        path: "search",
        lazy: async () => ({ Component: (await import("./pages/search")).SearchPage }),
      },
      {
        path: "projects/:id",
        lazy: async () => ({ Component: (await import("./pages/project")).ProjectPage }),
      },
      {
        path: "proposals/:id",
        lazy: async () => ({ Component: (await import("./pages/proposal")).ProposalPage }),
      },
      {
        path: "catalog",
        lazy: async () => ({ Component: (await import("./pages/catalog")).CatalogPage }),
      },
      {
        path: "projects/:id/designs/new",
        lazy: async () => ({ Component: (await import("./pages/design-new")).DesignNewPage }),
      },
      {
        path: "projects/:id/sizing",
        lazy: async () => ({ Component: (await import("./pages/sizing")).SizingPage }),
      },
      {
        path: "projects/:id/wizard",
        lazy: async () => ({ Component: (await import("./pages/wizard")).WizardPage }),
      },
      {
        path: "projects/:id/estimates/new",
        lazy: async () => ({ Component: (await import("./pages/estimates")).EstimatePage }),
      },
      {
        path: "estimates/:estimateId",
        lazy: async () => ({ Component: (await import("./pages/estimates")).EstimatePage }),
      },
      {
        path: "projects/:id/sources",
        lazy: async () => ({ Component: (await import("./pages/sources")).SourcesPage }),
      },
      {
        path: "projects/:id/compare",
        lazy: async () => ({ Component: (await import("./pages/compare")).ComparePage }),
      },
      {
        path: "holy/:profileId",
        lazy: async () => ({ Component: (await import("./pages/holy")).HolyBackupPage }),
      },
      {
        path: "designs/:id",
        lazy: async () => ({ Component: (await import("./pages/design")).DesignPage }),
      },
      {
        path: "analysis",
        lazy: async () => ({ Component: (await import("./pages/analysis")).AnalysisPage }),
      },
      {
        path: "estimate",
        lazy: async () => ({ Component: (await import("./pages/estimate")).EstimatePage }),
      },
      {
        path: "settings",
        lazy: async () => ({ Component: (await import("./pages/settings")).SettingsPage }),
      },
      {
        path: "settings/templates/:id",
        lazy: async () => ({ Component: (await import("./pages/template-editor")).TemplateEditorPage }),
      },
    ],
  },
]);

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: (count, error) =>
        count < 2 &&
        !(
          error instanceof Error &&
          "status" in error &&
          (error as { status: number }).status < 500 &&
          (error as { status: number }).status > 0
        ),
      refetchOnWindowFocus: false,
    },
  },
});

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <AppProvider apiBaseUrl={(import.meta.env.VITE_API_URL as string | undefined) ?? "/api"}>
        <ToastProvider>
          <RouterProvider router={router} />
        </ToastProvider>
      </AppProvider>
    </QueryClientProvider>
  </StrictMode>,
);
