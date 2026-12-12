import { createTranslator, type Translator } from "@spark/i18n";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  call,
  emptyTables,
  merge,
  SheetError,
  TABLES,
  type EstimateSettings,
  type Row,
  type Session,
  type Table,
  type Tables,
  type WriteResult,
} from "./sheet";

/**
 * The field app's state: the sheet it is connected to, a token for six hours (renewed with the device
 * token the sheet gave when the phone signed in), and the rows last read, kept on the phone so they can be
 * read without a connection. Writes need a connection; each write is followed by a read of what changed.
 */

export interface Saved {
  url: string;
  username: string;
  role: "editor" | "viewer";
  /** Absent: the phone did not ask to be remembered, and signs in again after a restart. */
  deviceToken: string | null;
}

interface Cache {
  serverTime: string | null;
  tables: Tables;
}

const SAVED = "spark.field.connection";
const CACHE = "spark.field.cache";

function read<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}
function keep(key: string, value: unknown) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // a full or blocked storage only costs the offline copy
  }
}

export interface ConnectInput {
  url: string;
  username: string;
  password: string;
  deviceName: string;
  remember: boolean;
}

export interface FieldContextValue {
  t: Translator;
  saved: Saved | null;
  data: Tables;
  /** When the rows were last read from the sheet. */
  readAt: string | null;
  /** The last read failed for want of a connection: the rows shown are the phone's copy. */
  offline: boolean;
  reading: boolean;
  error: SheetError | null;
  connect(input: ConnectInput): Promise<void>;
  signOut(): Promise<void>;
  reload(): Promise<void>;
  /** Sends rows to a table; returns the sheet's answer per row and reads what changed. */
  write(table: Table, rows: Record<string, unknown>[]): Promise<WriteResult[]>;
  estimateSettings: EstimateSettings | null;
}

const FieldContext = createContext<FieldContextValue | null>(null);

export function useField(): FieldContextValue {
  const v = useContext(FieldContext);
  if (!v) throw new Error("useField outside FieldProvider");
  return v;
}

/** Rows that are not marked deleted. */
export const live = <T extends Row>(rows: T[]) => rows.filter((r) => !r.deleted);

export function FieldProvider({ children }: { children: ReactNode }) {
  const t = useMemo(() => createTranslator("he"), []);
  const [saved, setSaved] = useState<Saved | null>(() => read<Saved>(SAVED));
  const [cache, setCache] = useState<Cache>(() => {
    // the copy belongs to a remembered sign-in; without one it is not read (and was not kept)
    const c = read<Saved>(SAVED) ? read<Cache>(CACHE) : null;
    return c
      ? { serverTime: c.serverTime, tables: { ...emptyTables(), ...c.tables } }
      : { serverTime: null, tables: emptyTables() };
  });
  const [offline, setOffline] = useState(false);
  const [reading, setReading] = useState(false);
  const [error, setError] = useState<SheetError | null>(null);
  const token = useRef<{ value: string; until: number } | null>(null);
  const cacheRef = useRef(cache);
  cacheRef.current = cache;

  const session = useCallback(async (s: Saved): Promise<string> => {
    if (token.current && token.current.until > Date.now()) return token.current.value;
    if (!s.deviceToken) throw new SheetError("sign_in", "Sign in again");
    const r = await call<Session>(s.url, "refresh", [s.deviceToken]);
    token.current = { value: r.token, until: Date.now() + (r.expiresInSec - 60) * 1000 };
    return r.token;
  }, []);

  /** Runs an action with a token, renewing it once if the sheet says it expired. */
  const authed = useCallback(
    async <T,>(s: Saved, action: string, args: unknown[]): Promise<T> => {
      try {
        return await call<T>(s.url, action, args, await session(s));
      } catch (e) {
        if (!(e instanceof SheetError) || !["session_expired", "unauthorized"].includes(e.code)) throw e;
        token.current = null;
        return call<T>(s.url, action, args, await session(s));
      }
    },
    [session],
  );

  const pull = useCallback(
    async (s: Saved, full = false) => {
      setReading(true);
      try {
        const since =
          !full && cacheRef.current.serverTime
            ? new Date(Date.parse(cacheRef.current.serverTime) - 120_000).toISOString()
            : null;
        const r = await authed<{ serverTime: string; tables: Partial<Record<Table, Row[]>> }>(s, "pull", [
          since ? { since } : {},
        ]);
        const next: Cache = {
          serverTime: r.serverTime,
          tables: full ? merge(emptyTables(), r.tables) : merge(cacheRef.current.tables, r.tables),
        };
        setCache(next);
        // a phone that does not remember the sign-in keeps no copy after the app is closed
        keep(CACHE, s.deviceToken ? next : null);
        setOffline(false);
        setError(null);
      } catch (e) {
        const err = e instanceof SheetError ? e : new SheetError("error", String(e));
        setOffline(err.code === "offline");
        setError(err);
        throw err;
      } finally {
        setReading(false);
      }
    },
    [authed],
  );

  useEffect(() => {
    if (saved) pull(saved).catch(() => undefined);
    // a read on opening; later reads are asked for
  }, [saved, pull]);

  const value = useMemo<FieldContextValue>(() => {
    const setting = cache.tables.settings.find((s) => s.id === "estimate" && !s.deleted);
    return {
      t,
      saved,
      data: cache.tables,
      readAt: cache.serverTime,
      offline,
      reading,
      error,
      estimateSettings: setting ? (setting.value as EstimateSettings) : null,
      async connect(input) {
        const url = input.url.trim();
        const r = await call<Session>(url, "login", [
          input.username.trim(),
          input.password,
          { name: input.deviceName.trim() || "טלפון", remember: input.remember },
        ]);
        token.current = { value: r.token, until: Date.now() + (r.expiresInSec - 60) * 1000 };
        const next: Saved = { url, username: r.username, role: r.role, deviceToken: r.deviceToken ?? null };
        // another sheet or another user: the phone's copy belongs to the old one
        if (!saved || saved.url !== url || saved.username !== r.username) {
          const empty = { serverTime: null, tables: emptyTables() };
          cacheRef.current = empty;
          setCache(empty);
          keep(CACHE, null);
        }
        keep(SAVED, next.deviceToken ? next : null);
        setSaved(next);
      },
      async signOut() {
        if (saved) {
          try {
            await authed(saved, "logout", saved.deviceToken ? [saved.deviceToken] : []);
          } catch {
            // the device token expires on its own, and the copy below is gone anyway
          }
        }
        token.current = null;
        keep(SAVED, null);
        keep(CACHE, null);
        setSaved(null);
        setCache({ serverTime: null, tables: emptyTables() });
        setError(null);
        setOffline(false);
      },
      async reload() {
        if (saved) await pull(saved);
      },
      async write(table, rows) {
        if (!saved) throw new SheetError("sign_in", "Not connected");
        const r = await authed<{ results: WriteResult[] }>(saved, "upsert", [{ table, rows }]);
        const failed = r.results.find((x) => x.status === "error");
        await pull(saved).catch(() => undefined);
        if (failed) throw new SheetError(failed.code ?? "error", failed.field ?? "");
        return r.results;
      },
    };
  }, [t, saved, cache, offline, reading, error, authed, pull]);

  return <FieldContext.Provider value={value}>{children}</FieldContext.Provider>;
}

/** The sheet's refusals and the phone's own problems, in words. */
export function problem(t: Translator, e: unknown): string {
  const code = e instanceof SheetError ? e.code : "error";
  const key = `field.error.${code}`;
  const text = t.t(key as Parameters<Translator["t"]>[0]);
  return text === key ? t.t("field.error.error") : text;
}

export { TABLES };
