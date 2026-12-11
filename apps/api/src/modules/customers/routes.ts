import { ContactInput, CustomerInput, CustomerPatch, ListQuery, SiteInput } from "@spark/domain";
import { and, desc, eq, ilike, isNull, or } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { audit, diff } from "../../audit/audit";
import type { Tx } from "../../db/database";
import { contacts, customers, sites } from "../../db/schema";
import { notFound } from "../../http/errors";
import { IdParams, routeFactory, type AppDeps, type RouteRegistry } from "../../http/route";

type CustomerRow = typeof customers.$inferSelect;
type SiteRow = typeof sites.$inferSelect;

export function customerDto(r: CustomerRow) {
  return {
    id: r.id,
    kind: r.kind,
    name: r.name,
    taxId: r.taxId,
    phone: r.phone,
    email: r.email,
    address: r.address,
    locality: r.locality,
    vatReclaim: r.vatReclaim,
    notes: r.notes,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  };
}

function siteDto(r: SiteRow) {
  return {
    id: r.id,
    customerId: r.customerId,
    name: r.name,
    address: r.address,
    locality: r.locality,
    lat: r.lat,
    lon: r.lon,
    roofAreaM2: r.roofAreaM2,
    pvTiltDeg: r.pvTiltDeg,
    pvAzimuthDeg: r.pvAzimuthDeg,
    connectionAmps: r.connectionAmps,
    connectionPhases: r.connectionPhases as 1 | 3 | null,
    existingKwp: r.existingKwp,
    tariffPlan: r.tariffPlan,
  };
}

export async function loadCustomer(tx: Tx, id: string): Promise<CustomerRow> {
  const [row] = await tx
    .select()
    .from(customers)
    .where(and(eq(customers.id, id), isNull(customers.deletedAt)));
  if (!row) throw notFound("Customer");
  return row;
}

/** Escape LIKE wildcards in user input. */
const likeArg = (q: string) => `%${q.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;

export function registerCustomerRoutes(app: FastifyInstance, deps: AppDeps, registry: RouteRegistry): void {
  const route = routeFactory(app, deps, registry);

  route(
    {
      method: "GET",
      url: "/v1/customers",
      summary: "List and search customers",
      tag: "CRM",
      permission: "customers:read",
      query: ListQuery,
    },
    async ({ query, tx }) =>
      tx(async (t) => {
        const filter = query.q
          ? and(
              isNull(customers.deletedAt),
              or(
                ilike(customers.name, likeArg(query.q)),
                ilike(customers.phone, likeArg(query.q)),
                ilike(customers.email, likeArg(query.q)),
              ),
            )
          : isNull(customers.deletedAt);
        const rows = await t
          .select()
          .from(customers)
          .where(filter)
          .orderBy(desc(customers.updatedAt))
          .limit(query.limit)
          .offset(query.offset);
        return { items: rows.map(customerDto), limit: query.limit, offset: query.offset };
      }),
  );

  route(
    {
      method: "POST",
      url: "/v1/customers",
      summary: "Create a customer",
      tag: "CRM",
      permission: "customers:write",
      body: CustomerInput,
      successStatus: 201,
    },
    async ({ body, principal, req, tx }) =>
      tx(async (t) => {
        const [row] = await t
          .insert(customers)
          .values({ ...body, tenantId: principal.tenantId })
          .returning();
        await audit(t, principal, req.id, "create", "customer", row!.id, diff(null, customerDto(row!)));
        return customerDto(row!);
      }),
  );

  route(
    {
      method: "GET",
      url: "/v1/customers/:id",
      summary: "Get a customer with contacts and sites",
      tag: "CRM",
      permission: "customers:read",
      params: IdParams,
    },
    async ({ params, tx }) =>
      tx(async (t) => {
        const c = await loadCustomer(t, params.id);
        const cs = await t.select().from(contacts).where(eq(contacts.customerId, c.id));
        const ss = await t.select().from(sites).where(eq(sites.customerId, c.id));
        return {
          ...customerDto(c),
          contacts: cs.map((x) => ({
            id: x.id,
            customerId: x.customerId,
            name: x.name,
            role: x.role,
            phone: x.phone,
            email: x.email,
          })),
          sites: ss.map(siteDto),
        };
      }),
  );

  route(
    {
      method: "PATCH",
      url: "/v1/customers/:id",
      summary: "Update a customer",
      tag: "CRM",
      permission: "customers:write",
      params: IdParams,
      body: CustomerPatch,
    },
    async ({ params, body, principal, req, tx }) =>
      tx(async (t) => {
        const before = await loadCustomer(t, params.id);
        const [after] = await t.update(customers).set(body).where(eq(customers.id, params.id)).returning();
        await audit(
          t,
          principal,
          req.id,
          "update",
          "customer",
          params.id,
          diff(customerDto(before), customerDto(after!)),
        );
        return customerDto(after!);
      }),
  );

  route(
    {
      method: "DELETE",
      url: "/v1/customers/:id",
      summary: "Delete a customer (soft delete)",
      tag: "CRM",
      permission: "customers:write",
      params: IdParams,
      successStatus: 204,
    },
    async ({ params, principal, req, tx }) =>
      tx(async (t) => {
        await loadCustomer(t, params.id);
        await t.update(customers).set({ deletedAt: new Date() }).where(eq(customers.id, params.id));
        await audit(t, principal, req.id, "delete", "customer", params.id, null);
        return undefined;
      }),
  );

  route(
    {
      method: "POST",
      url: "/v1/customers/:id/contacts",
      summary: "Add a contact person",
      tag: "CRM",
      permission: "customers:write",
      params: IdParams,
      body: ContactInput,
      successStatus: 201,
    },
    async ({ params, body, principal, req, tx }) =>
      tx(async (t) => {
        await loadCustomer(t, params.id);
        const [row] = await t
          .insert(contacts)
          .values({ ...body, customerId: params.id, tenantId: principal.tenantId })
          .returning();
        await audit(t, principal, req.id, "create", "contact", row!.id, { customerId: params.id });
        return {
          id: row!.id,
          customerId: row!.customerId,
          name: row!.name,
          role: row!.role,
          phone: row!.phone,
          email: row!.email,
        };
      }),
  );

  route(
    {
      method: "POST",
      url: "/v1/customers/:id/sites",
      summary: "Add a site (installation address)",
      tag: "CRM",
      permission: "customers:write",
      params: IdParams,
      body: SiteInput,
      successStatus: 201,
    },
    async ({ params, body, principal, req, tx }) =>
      tx(async (t) => {
        await loadCustomer(t, params.id);
        const [row] = await t
          .insert(sites)
          .values({ ...body, customerId: params.id, tenantId: principal.tenantId })
          .returning();
        await audit(t, principal, req.id, "create", "site", row!.id, diff(null, siteDto(row!)));
        return siteDto(row!);
      }),
  );

  route(
    {
      method: "PATCH",
      url: "/v1/sites/:id",
      summary: "Update a site",
      tag: "CRM",
      permission: "customers:write",
      params: IdParams,
      body: SiteInput.partial(),
    },
    async ({ params, body, principal, req, tx }) =>
      tx(async (t) => {
        const [before] = await t.select().from(sites).where(eq(sites.id, params.id));
        if (!before) throw notFound("Site");
        const [after] = await t.update(sites).set(body).where(eq(sites.id, params.id)).returning();
        await audit(
          t,
          principal,
          req.id,
          "update",
          "site",
          params.id,
          diff(siteDto(before), siteDto(after!)),
        );
        return siteDto(after!);
      }),
  );
}
