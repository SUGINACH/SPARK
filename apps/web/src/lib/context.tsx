import { ApiError, createApiClient, type ApiClient, type Session } from "@spark/api-client";
import { createTranslator, type MessageKey, type Translator } from "@spark/i18n";
import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from "react";

/**
 * App-wide context: the session (token + company), the API client and the translator.
 * The session is kept in sessionStorage only (cleared when the tab closes); storage may be unavailable in
 * some embedded contexts, so every access is guarded.
 */

const STORAGE_KEY = "spark.session";

function readStored(): Session | null {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (raw) return JSON.parse(raw) as Session;
  } catch {
    /* storage unavailable */
  }
  const token = import.meta.env.VITE_DEV_TOKEN as string | undefined;
  const tenantId = import.meta.env.VITE_DEV_TENANT_ID as string | undefined;
  return token && tenantId ? { token, tenantId } : null;
}

function writeStored(s: Session | null): void {
  try {
    if (s) sessionStorage.setItem(STORAGE_KEY, JSON.stringify(s));
    else sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    /* storage unavailable */
  }
}

interface AppContextValue {
  session: Session | null;
  signIn(s: Session): void;
  signOut(): void;
  api: ApiClient;
  t: Translator;
}

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children, apiBaseUrl = "/api" }: { children: ReactNode; apiBaseUrl?: string }) {
  const [session, setSession] = useState<Session | null>(() => readStored());
  const t = useMemo(() => createTranslator("he"), []);
  // The client reads the session through a ref, so a call made right after signIn already carries it.
  const sessionRef = useRef<Session | null>(session);
  const api = useMemo(
    () => createApiClient({ baseUrl: apiBaseUrl, session: () => sessionRef.current }),
    [apiBaseUrl],
  );
  const signIn = useCallback((s: Session) => {
    sessionRef.current = s;
    writeStored(s);
    setSession(s);
  }, []);
  const signOut = useCallback(() => {
    sessionRef.current = null;
    writeStored(null);
    setSession(null);
  }, []);
  const value = useMemo(() => ({ session, signIn, signOut, api, t }), [session, signIn, signOut, api, t]);
  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppContextValue {
  const v = useContext(AppContext);
  if (!v) throw new Error("useApp outside AppProvider");
  return v;
}

/** User-facing message for any error, in the interface's voice (no apologies, says what to do). */
export function errorMessage(t: Translator, error: unknown): string {
  if (error instanceof ApiError) {
    if (error.code === "NETWORK") return t.t("errors.network");
    if (error.status === 401) return t.t("errors.session");
    if (error.status === 403) return t.t("errors.forbidden");
    if (error.status === 404) return t.t("errors.notFound");
    if (error.code === "VALIDATION_ERROR") return t.t("errors.validation");
    if (error.status >= 500) return t.t("errors.unknown", { ref: error.requestId ?? "—" });
    // the server's messages are for developers; known codes have a Hebrew one
    const key = `errors.code.${error.code}` as MessageKey;
    const known = t.t(key);
    return known === key ? error.message : known;
  }
  return t.t("errors.unknown", { ref: "—" });
}

/** Hebrew message for a field that failed validation (the schema's own messages are for developers). */
export function fieldMessage(t: Translator, path: string, code?: string): string {
  if (code === "too_small" || code === "invalid_type") return t.t("errors.required");
  if (path === "phone") return t.t("errors.phone");
  if (path === "email") return t.t("errors.email");
  return t.t("errors.invalid");
}

/** Field errors from a VALIDATION_ERROR response, keyed by the field path. */
export function fieldErrors(error: unknown, t?: Translator): Record<string, string> {
  if (!(error instanceof ApiError) || error.code !== "VALIDATION_ERROR" || !Array.isArray(error.details))
    return {};
  const out: Record<string, string> = {};
  for (const d of error.details as { path: string; message: string; code?: string }[])
    out[d.path] = t ? fieldMessage(t, d.path, d.code) : d.message;
  return out;
}
