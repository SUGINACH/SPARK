import type { FastifyInstance } from "fastify";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { audit } from "../../audit/audit";
import type { Tx } from "../../db/database";
import {
  activities,
  customers,
  projects,
  sheetConnections,
  sheetSyncState,
  sites,
  tenants,
} from "../../db/schema";
import { HttpError } from "../../http/errors";
import { routeFactory, type AppDeps, type RouteRegistry } from "../../http/route";
import { SHEET_URL, SheetClient } from "./client";
import { seal, unseal } from "./seal";
import { syncWithSheet, type SyncSummary } from "./sync";

/**
 * The company's Google Sheet (apps/sheet-script): connect with the sheet's user and password (the password
 * is used once, to get a device token, and is not kept), check the connection, sync, disconnect, and a
 * sample project to see the whole way through. Owners and admins only.
 */

const ConnectBody = z.object({
  url: z.string().trim().regex(SHEET_URL, "The address must be a web app on script.google.com"),
  username: z.string().trim().min(1).max(100),
  password: z.string().min(1).max(200),
  defaultCustomerKind: z.enum(["individual", "business", "nonProfit"]).default("business"),
  defaultVatReclaim: z.boolean().default(false),
});

const notConfigured = () =>
  new HttpError(
    503,
    "SHEETS_NOT_CONFIGURED",
    "This installation does not connect to Google Sheets (SHEETS_TOKEN_KEY).",
  );

type Connection = typeof sheetConnections.$inferSelect;

function connectionDto(c: Connection | undefined) {
  if (!c) return { connected: false as const };
  return {
    connected: true as const,
    url: c.url,
    username: c.username,
    defaultCustomerKind: c.defaultCustomerKind as "individual" | "business" | "nonProfit",
    defaultVatReclaim: c.defaultVatReclaim,
    lastPullAt: c.lastPullAt,
    lastSync: (c.lastSync as SyncSummary | null) ?? null,
    syncing: c.syncStartedAt !== null && c.syncStartedAt.getTime() > Date.now() - 600_000,
    connectedAt: c.createdAt.toISOString(),
  };
}

async function loadConnection(t: Tx, tenantId: string) {
  const [c] = await t.select().from(sheetConnections).where(eq(sheetConnections.tenantId, tenantId));
  return c;
}

export function registerSheetRoutes(app: FastifyInstance, deps: AppDeps, registry: RouteRegistry): void {
  const route = routeFactory(app, deps, registry);
  const options = deps.sheets;
  const clientFor = (url: string) => {
    if (!options) throw notConfigured();
    return new SheetClient(url, options.fetch ?? fetch);
  };
  const tokenOf = (c: Connection) => {
    if (!options) throw notConfigured();
    return unseal(options.key, c.deviceTokenSealed);
  };

  route(
    {
      method: "GET",
      url: "/v1/integrations/sheets",
      summary: "The company's connection to its Google Sheet, and how the last sync went",
      tag: "Integrations",
      permission: "settings:write",
    },
    async ({ principal, tx }) => ({
      available: !!options,
      ...connectionDto(await tx((t) => loadConnection(t, principal.tenantId))),
    }),
  );

  route(
    {
      method: "PUT",
      url: "/v1/integrations/sheets",
      summary:
        "Connect to the sheet: the user and password sign in once for a device token, which is kept sealed; the password is not kept",
      tag: "Integrations",
      permission: "settings:write",
      body: ConnectBody,
    },
    async ({ body, principal, req, tx }) => {
      const client = clientFor(body.url);
      const company = await tx(async (t) => {
        const [row] = await t
          .select({ name: tenants.name })
          .from(tenants)
          .where(eq(tenants.id, principal.tenantId));
        return row?.name ?? "";
      });
      const session = await client.login(
        body.username,
        body.password,
        `SPARK ${company}`.trim().slice(0, 100),
      );
      if (!session.deviceToken)
        throw new HttpError(502, "SHEET_ERROR", "The sheet did not give a device token.");
      const sealed = seal(options!.key, session.deviceToken);
      const previous = await tx(async (t) => {
        const old = await loadConnection(t, principal.tenantId);
        const values = {
          url: body.url,
          username: session.username,
          deviceTokenSealed: sealed,
          defaultCustomerKind: body.defaultCustomerKind,
          defaultVatReclaim: body.defaultVatReclaim,
          updatedAt: new Date(),
        };
        // another sheet, or another user: what was synced before says nothing about this one
        const fresh = !old || old.url !== body.url;
        if (fresh) await t.delete(sheetSyncState);
        if (old) {
          await t
            .update(sheetConnections)
            .set({ ...values, ...(fresh ? { lastPullAt: null, lastSync: null } : {}) })
            .where(eq(sheetConnections.tenantId, principal.tenantId));
        } else {
          await t
            .insert(sheetConnections)
            .values({ tenantId: principal.tenantId, ...values, createdBy: principal.userId });
        }
        await audit(t, principal, req.id, old ? "update" : "create", "sheet_connection", null, {
          url: { from: old?.url ?? null, to: body.url },
          username: { from: old?.username ?? null, to: session.username },
        });
        return old;
      });
      // the device the old connection used is let go of (best effort: the sheet may be gone)
      if (previous) {
        try {
          const oldClient = clientFor(previous.url);
          const oldToken = tokenOf(previous);
          const s = await oldClient.refresh(oldToken);
          await oldClient.logout(s.token, oldToken);
        } catch {
          /* the old device expires on its own */
        }
      }
      return {
        available: true,
        ...connectionDto(await tx((t) => loadConnection(t, principal.tenantId))),
        role: session.role,
      };
    },
  );

  route(
    {
      method: "POST",
      url: "/v1/integrations/sheets/test",
      summary: "Check the connection: the script's version, and the sheet user and role it signs in as",
      tag: "Integrations",
      permission: "settings:write",
    },
    async ({ principal, tx }) => {
      const c = await tx((t) => loadConnection(t, principal.tenantId));
      if (!c) throw new HttpError(404, "SHEET_NOT_CONNECTED", "The company is not connected to a sheet.");
      const client = clientFor(c.url);
      const ping = await client.ping();
      const session = await client.refresh(tokenOf(c));
      return { version: ping.version, username: session.username, role: session.role };
    },
  );

  const runSync = async (ctx: {
    principal: Parameters<typeof syncWithSheet>[0]["principal"];
    req: { id: string };
    tx: <T>(fn: (t: Tx) => Promise<T>) => Promise<T>;
  }) => {
    const c = await ctx.tx((t) => loadConnection(t, ctx.principal.tenantId));
    if (!c) throw new HttpError(404, "SHEET_NOT_CONNECTED", "The company is not connected to a sheet.");
    return syncWithSheet({
      tx: ctx.tx,
      principal: ctx.principal,
      requestId: ctx.req.id,
      client: clientFor(c.url),
      deviceToken: tokenOf(c),
    });
  };

  route(
    {
      method: "POST",
      url: "/v1/integrations/sheets/sync",
      summary: "Sync now: take what changed in the sheet, then send what changed here",
      tag: "Integrations",
      permission: "settings:write",
    },
    async ({ principal, req, tx }) => runSync({ principal, req, tx }),
  );

  route(
    {
      method: "POST",
      url: "/v1/integrations/sheets/sample",
      summary: "Add a made-up sample customer and project, marked as a sample, and sync them to the sheet",
      tag: "Integrations",
      permission: "settings:write",
      successStatus: 201,
    },
    async ({ principal, req, tx }) => {
      const ids = await tx(async (t) => {
        const c = await loadConnection(t, principal.tenantId);
        if (!c) throw new HttpError(404, "SHEET_NOT_CONNECTED", "The company is not connected to a sheet.");
        const [customer] = await t
          .insert(customers)
          .values({
            tenantId: principal.tenantId,
            kind: "business",
            name: "לקוח לדוגמה (SPARK)",
            phone: "050-0000000",
            address: "רחוב הדוגמה 1",
            locality: "ירושלים",
            vatReclaim: true,
            notes: "לקוח בדוי שנוצר כדי לבדוק את החיבור לגיליון. אפשר למחוק אותו.",
          })
          .returning({ id: customers.id });
        const [site] = await t
          .insert(sites)
          .values({
            tenantId: principal.tenantId,
            customerId: customer!.id,
            name: "גג ראשי",
            address: "רחוב הדוגמה 1",
            locality: "ירושלים",
            roofAreaM2: 300,
            existingKwp: 0,
          })
          .returning({ id: sites.id });
        const [project] = await t
          .insert(projects)
          .values({
            tenantId: principal.tenantId,
            customerId: customer!.id,
            siteId: site!.id,
            title: 'פרויקט לדוגמה: מערכת 50 קוו"ט ואגירה',
            stage: "lead",
            expectedValueIls: 250_000,
          })
          .returning({ id: projects.id });
        await t.insert(activities).values({
          tenantId: principal.tenantId,
          projectId: project!.id,
          kind: "note",
          text: "פרויקט לדוגמה שנוצר כדי לבדוק את החיבור לגיליון. אפשר למחוק אותו.",
          createdBy: principal.userId,
        });
        await audit(t, principal, req.id, "create", "sheet_sample", project!.id, {
          customerId: { from: null, to: customer!.id },
        });
        return { customerId: customer!.id, projectId: project!.id };
      });
      return { ...ids, sync: await runSync({ principal, req, tx }) };
    },
  );

  route(
    {
      method: "DELETE",
      url: "/v1/integrations/sheets",
      summary: "Disconnect: the device is signed out of the sheet, and the sync state is forgotten",
      tag: "Integrations",
      permission: "settings:write",
      successStatus: 204,
    },
    async ({ principal, req, tx }) => {
      const c = await tx((t) => loadConnection(t, principal.tenantId));
      if (!c) return null;
      try {
        const client = clientFor(c.url);
        const token = tokenOf(c);
        const s = await client.refresh(token);
        await client.logout(s.token, token);
      } catch {
        /* disconnecting works even when the sheet is gone; the device expires on its own */
      }
      await tx(async (t) => {
        await t.delete(sheetSyncState);
        await t.delete(sheetConnections).where(eq(sheetConnections.tenantId, principal.tenantId));
        await audit(t, principal, req.id, "delete", "sheet_connection", null, {
          url: { from: c.url, to: null },
        });
      });
      return null;
    },
  );
}
