import { FileUploadInput } from "@spark/domain";
import { asc, eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { audit } from "../../audit/audit";
import { files } from "../../db/schema";
import { attachment } from "../../export/xlsx";
import { FILE_COLUMNS, fileDto, loadFile, putFile, readUpload } from "../../files/store";
import { HttpError } from "../../http/errors";
import { IdParams, routeFactory, type AppDeps, type RouteRegistry } from "../../http/route";
import { loadProjectContext } from "../designs/routes";
import { insertMeterProfile, readMeterProfile } from "../load-profiles/routes";

const UPLOAD_LIMIT = 15 * 1024 * 1024;

const ImportMeterInput = z
  .object({
    name: z.string().trim().min(1).max(200).optional(),
    decimalFormat: z.enum(["dot", "comma"]).optional(),
    productionWithoutExport: z.enum(["assumeAllExported", "assumeAllSelfConsumed"]).optional(),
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
        await t.delete(files).where(eq(files.id, f.id));
        await audit(t, principal, req.id, "delete", "file", f.id, { name: { from: f.name, to: null } });
        return undefined;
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
