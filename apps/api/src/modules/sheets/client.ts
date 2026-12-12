import { HttpError } from "../../http/errors";

/**
 * The client of a company's Google Sheet data server (apps/sheet-script, Apps Script v3): one POST to the
 * web app's address, answered after Google's redirect to script.googleusercontent.com. Only a web app on
 * script.google.com is accepted, so a company cannot point the server at another address.
 */
export const SHEET_URL = /^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/;

/** The installation's part: the key that seals device tokens, and (for tests) the way out to the network. */
export interface SheetsOptions {
  /** 32 bytes that seal the device token in the database (SHEETS_TOKEN_KEY). */
  key: Buffer;
  fetch?: typeof fetch;
}

export type SheetTable =
  "customers" | "projects" | "designs" | "proposals" | "activities" | "items" | "settings";

export interface SheetRow {
  id: string;
  version: number;
  deleted: boolean;
  createdAt: string | null;
  updatedAt: string | null;
  updatedBy: string | null;
  [field: string]: unknown;
}

export interface SheetSession {
  token: string;
  username: string;
  role: "editor" | "viewer";
  deviceToken?: string;
}

export interface UpsertResult {
  id: string | null;
  status: "created" | "updated" | "deleted" | "error";
  version?: number;
  stale?: boolean;
  code?: string;
  error?: string;
  field?: string;
}

/** The sheet's refusals, as this API's errors. */
const REFUSALS: Record<string, [number, string]> = {
  bad_credentials: [400, "SHEET_BAD_CREDENTIALS"],
  locked: [429, "SHEET_LOCKED"],
  device_expired: [409, "SHEET_SIGN_IN_AGAIN"],
  session_expired: [409, "SHEET_SIGN_IN_AGAIN"],
  unauthorized: [409, "SHEET_SIGN_IN_AGAIN"],
  forbidden: [403, "SHEET_READ_ONLY"],
  busy: [503, "SHEET_BUSY"],
};

export class SheetClient {
  constructor(
    readonly url: string,
    private readonly fetchImpl: typeof fetch,
  ) {
    if (!SHEET_URL.test(url)) {
      throw new HttpError(400, "SHEET_URL_INVALID", "The address must be a web app on script.google.com.");
    }
  }

  async call<T>(action: string, args: unknown[] = [], token?: string): Promise<T> {
    let text: string;
    try {
      const res = await this.fetchImpl(this.url, {
        method: "POST",
        // text/plain is what the script reads; a browser would also skip the CORS preflight for it
        headers: { "content-type": "text/plain;charset=utf-8" },
        body: JSON.stringify({ action, args, ...(token ? { token } : {}) }),
        redirect: "follow",
        signal: AbortSignal.timeout(90_000),
      });
      text = await res.text();
    } catch {
      throw new HttpError(502, "SHEET_UNREACHABLE", "The sheet's address did not answer.");
    }
    let body: { ok?: unknown; result?: unknown; code?: unknown; error?: unknown };
    try {
      body = JSON.parse(text) as typeof body;
    } catch {
      // a Google sign-in page instead of the script's answer: the deployment is not open to "Anyone"
      throw new HttpError(
        502,
        "SHEET_NOT_A_SCRIPT",
        "The address did not answer as the sheet's script. Check that the deployment's access is \"Anyone\".",
      );
    }
    if (body.ok === true) return body.result as T;
    const code = typeof body.code === "string" ? body.code : "";
    const [status, ours] = REFUSALS[code] ?? [502, "SHEET_ERROR"];
    throw new HttpError(
      status,
      ours,
      typeof body.error === "string" ? body.error : "The sheet refused the request.",
      {
        sheetCode: code || null,
      },
    );
  }

  ping() {
    return this.call<{ service: string; version: string; schema: number }>("ping");
  }
  login(username: string, password: string, deviceName: string) {
    return this.call<SheetSession>("login", [username, password, { name: deviceName, remember: true }]);
  }
  refresh(deviceToken: string) {
    return this.call<SheetSession>("refresh", [deviceToken]);
  }
  logout(token: string, deviceToken: string) {
    return this.call<null>("logout", [deviceToken], token);
  }
  pull(token: string, since: string | null) {
    return this.call<{ serverTime: string; tables: Partial<Record<SheetTable, SheetRow[]>> }>(
      "pull",
      [since ? { since } : {}],
      token,
    );
  }
  upsert(token: string, table: SheetTable, rows: Record<string, unknown>[]) {
    return this.call<{ serverTime: string; results: UpsertResult[] }>("upsert", [{ table, rows }], token);
  }
  remove(token: string, table: SheetTable, ids: string[]) {
    return this.call<{ serverTime: string; results: UpsertResult[] }>("remove", [{ table, ids }], token);
  }
}
