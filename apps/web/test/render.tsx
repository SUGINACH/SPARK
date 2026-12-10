import { ToastProvider } from "@spark/ui";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, type RenderResult } from "@testing-library/react";
import type { ReactNode } from "react";
import { createMemoryRouter, RouterProvider, type RouteObject } from "react-router";

type MemoryRouter = ReturnType<typeof createMemoryRouter>;
import { vi } from "vitest";
import { AppProvider } from "../src/lib/context";

export interface Call {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: unknown;
}

/** Replaces fetch with a handler; returns the recorded calls. Responses are JSON. */
export function stubApi(handler: (call: Call) => { status?: number; body: unknown }): Call[] {
  const calls: Call[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
      const headers: Record<string, string> = {};
      new Headers(init.headers).forEach((v, k) => (headers[k] = v));
      const call: Call = {
        url: String(input),
        method: init.method ?? "GET",
        headers,
        body: typeof init.body === "string" ? JSON.parse(init.body) : undefined,
      };
      calls.push(call);
      const r = handler(call);
      return new Response(JSON.stringify(r.body), {
        status: r.status ?? 200,
        headers: { "content-type": "application/json" },
      });
    }),
  );
  return calls;
}

export function signedIn(): void {
  sessionStorage.setItem(
    "spark.session",
    JSON.stringify({ tenantId: "00000000-0000-4000-8000-000000000001", token: "test-token" }),
  );
}

/** Renders routes inside the same providers the app uses (query client, app context, toasts, router). */
export function renderRoutes(
  routes: RouteObject[],
  initialPath = "/",
): RenderResult & { router: MemoryRouter } {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const router = createMemoryRouter(routes, { initialEntries: [initialPath] });
  const utils = render(
    <QueryClientProvider client={queryClient}>
      <AppProvider apiBaseUrl="/api">
        <ToastProvider>
          <RouterProvider router={router} />
        </ToastProvider>
      </AppProvider>
    </QueryClientProvider>,
  );
  return { ...utils, router };
}

export function renderWithApp(ui: ReactNode): RenderResult & { router: MemoryRouter } {
  return renderRoutes([{ path: "/", element: ui }]);
}
