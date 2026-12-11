import { FileUploadInput, MeterRoles } from "@spark/domain";
import { localYearGrid, pvPerKwpTmy, TimeZone } from "@spark/engine";
import { israelRegulation } from "@spark/regulation";
import { asc, eq, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { audit } from "../../audit/audit";
import { designs, files } from "../../db/schema";
import { attachment } from "../../export/xlsx";
import { FILE_COLUMNS, fileDto, loadFile, putFile, readThumbnail, readUpload } from "../../files/store";
import { HttpError, notFound } from "../../http/errors";
import { IdParams, routeFactory, type AppDeps, type RouteRegistry } from "../../http/route";
import { weatherYear } from "../designs/evaluate";
import { loadProjectContext, weatherFor } from "../designs/routes";
import { loadCompanySettings } from "../settings/routes";
import { todayInIsrael } from "../../util/today";
import { insertMeterProfile, readMeterProfile } from "../load-profiles/routes";

const UPLOAD_LIMIT = 15 * 1024 * 1024;

const ImportMeterInput = z
  .object({
    name: z.string().trim().min(1).max(200).optional(),
    decimalFormat: z.enum(["dot", "comma"]).optional(),
    productionWithoutExport: z.enum(["assumeAllExported", "assumeAllSelfConsumed"]).optional(),
    meterRoles: MeterRoles,
  })
  .default({});

/** A CSV meter export is UTF-8 or Windows-1255 (Hebrew Excel); the first that decodes cleanly wins. */
function decodeText(bytes: Uint8Array): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1255").decode(bytes);
  }
}

/** Files of a project (B-06): bills, photos and meter exports, from the team or from the customer's form. */
export function registerFileRoutes(app: FastifyInstance, deps: AppDeps, registry: RouteRegistry): void {
  const route = routeFactory(app, deps, registry);

  route(
    {
      method: "GET",
      url: "/v1/projects/:id/files",
      summary: "Files of a project (without their content)",
      tag: "Files",
      permission: "projects:read",
      params: IdParams,
    },
    async ({ params, tx }) =>
      tx(async (t) => {
        await loadProjectContext(t, params.id);
        const rows = await t
          .select(FILE_COLUMNS)
          .from(files)
          .where(eq(files.projectId, params.id))
          .orderBy(asc(files.createdAt));
        return { items: rows.map(fileDto) };
      }),
  );

  route(
    {
      method: "POST",
      url: "/v1/projects/:id/files",
      summary: "Add a file to a project (PDF, photo, or a CSV/XLSX meter export; up to 10 MB)",
      tag: "Files",
      permission: "projects:write",
      params: IdParams,
      body: FileUploadInput,
      successStatus: 201,
      bodyLimit: UPLOAD_LIMIT,
    },
    async ({ params, body, principal, req, tx }) => {
      const { bytes, type } = readUpload(body.name, body.base64);
      const thumbnail = readThumbnail(body.thumbnail, type);
      return tx(async (t) => {
        await loadProjectContext(t, params.id);
        const dto = await putFile(
          t,
          {
            tenantId: principal.tenantId,
            projectId: params.id,
            name: body.name,
            origin: "staff",
            createdBy: principal.userId,
          },
          bytes,
          type,
          thumbnail,
        );
        await audit(t, principal, req.id, "create", "file", dto.id, {
          name: { from: null, to: dto.name },
          bytes: { from: null, to: dto.sizeBytes },
        });
        return dto;
      });
    },
  );

  route(
    {
      method: "GET",
      url: "/v1/files/:id/content",
      summary: "Download a file (always as an attachment)",
      tag: "Files",
      permission: "projects:read",
      params: IdParams,
    },
    async ({ params, reply, tx }) =>
      tx(async (t) => {
        const f = await loadFile(t, params.id);
        reply
          .type(f.contentType)
          .header("content-disposition", attachment(f.name))
          .header("cache-control", "private, no-store");
        return Buffer.from(f.data);
      }),
  );

  route(
    {
      method: "GET",
      url: "/v1/files/:id/thumbnail",
      summary: "A preview of an image file (B-06), made by the browser that uploaded it",
      tag: "Files",
      permission: "projects:read",
      params: IdParams,
    },
    async ({ params, reply, tx }) =>
      tx(async (t) => {
        const [row] = await t
          .select({ thumbnail: files.thumbnail, type: files.thumbnailType })
          .from(files)
          .where(eq(files.id, params.id));
        if (!row?.thumbnail || !row.type) throw notFound("Thumbnail");
        reply
          .type(row.type)
          .header("cache-control", "private, max-age=3600")
          .header("x-content-type-options", "nosniff")
          .header("content-security-policy", "default-src 'none'; sandbox");
        return Buffer.from(row.thumbnail);
      }),
  );

  route(
    {
      method: "DELETE",
      url: "/v1/files/:id",
      summary: "Delete a file",
      tag: "Files",
      permission: "projects:write",
      params: IdParams,
      successStatus: 204,
    },
    async ({ params, principal, req, tx }) =>
      tx(async (t) => {
        const f = await loadFile(t, params.id);
        const [used] = await t
          .select({ id: designs.id })
          .from(designs)
          .where(sql`${designs.input} ->> 'weatherFileId' = ${f.id}`)
          .limit(1);
        if (used) throw new HttpError(409, "FILE_IN_USE", "A design uses this weather file, so it is kept.");
        await t.delete(files).where(eq(files.id, f.id));
        await audit(t, principal, req.id, "delete", "file", f.id, { name: { from: f.name, to: null } });
        return undefined;
      }),
  );

  route(
    {
      method: "GET",
      url: "/v1/files/:id/weather",
      summary:
        "What an EPW weather file gives on the project's site (E-09): place, irradiance and expected kWh per kWp",
      tag: "Files",
      permission: "projects:read",
      params: IdParams,
    },
    async ({ params, principal, tx }) =>
      tx(async (t) => {
        const f = await loadFile(t, params.id);
        const { site } = await loadProjectContext(t, f.projectId);
        const settings = await loadCompanySettings(t, principal.tenantId);
        const w = weatherYear(await weatherFor(t, f.id, f.projectId));
        const tilt = site?.pvTiltDeg ?? null;
        const azimuth = site?.pvAzimuthDeg ?? null;
        const p = settings.production;
        const tz = TimeZone.of(israelRegulation().timezone);
        const pv = pvPerKwpTmy(localYearGrid(tz, Number(todayInIsrael().slice(0, 4))), w, {
          tiltDeg: tilt ?? p.defaultTiltDeg,
          azimuthDeg: azimuth ?? p.defaultAzimuthDeg,
          albedo: p.albedo,
          noctC: p.noctC,
          tempCoeffPerC: p.tempCoeffPerC,
          systemLosses: p.systemLosses,
        });
        return {
          place: w.place,
          lat: w.lat,
          lon: w.lon,
          ghiKwhPerM2: Math.round(w.ghi.reduce((a, v) => a + v, 0) / 1000),
          kwhPerKwp: Math.round(pv.reduce((a, v) => a + v, 0)),
          tiltDeg: tilt ?? p.defaultTiltDeg,
          azimuthDeg: azimuth ?? p.defaultAzimuthDeg,
          orientation: tilt === null || azimuth === null ? ("default" as const) : ("site" as const),
          companyYield: p.yieldKwhPerKwp,
        };
      }),
  );

  route(
    {
      method: "POST",
      url: "/v1/files/:id/import-meter",
      summary: "Read a stored CSV or XLSX meter export into a meter file of its project (F-05)",
      tag: "Files",
      permission: "projects:write",
      params: IdParams,
      body: ImportMeterInput,
      successStatus: 201,
    },
    async ({ params, body, principal, req, tx }) => {
      const f = await tx((t) => loadFile(t, params.id));
      const ext = f.name.toLowerCase().split(".").pop();
      if (!(f.contentType === "text/csv" || ext === "xlsx")) {
        throw new HttpError(
          415,
          "NOT_A_METER_FILE",
          "Only a CSV or XLSX export of an IEC meter can be read.",
        );
      }
      const options = {
        ...(body.decimalFormat ? { decimalFormat: body.decimalFormat } : {}),
        ...(body.productionWithoutExport ? { productionWithoutExport: body.productionWithoutExport } : {}),
        ...(body.meterRoles ? { meterRoles: body.meterRoles } : {}),
      };
      const read = readMeterProfile(
        f.contentType === "text/csv"
          ? { csv: decodeText(f.data), ...options }
          : { xlsx: Buffer.from(f.data).toString("base64"), ...options },
      );
      const name = body.name ?? f.name.replace(/\.[^.]+$/, "");
      return tx((t) => insertMeterProfile(t, principal, req.id, f.projectId, name, read));
    },
  );
}
