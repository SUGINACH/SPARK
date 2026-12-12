import { ImagePatch, ImageUploadInput, MAX_IMAGE_BYTES } from "@spark/domain";
import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { audit } from "../../audit/audit";
import type { Tx } from "../../db/database";
import { catalogItems, companyImages, proposalTemplates } from "../../db/schema";
import { readThumbnail, sniff } from "../../files/store";
import { HttpError, notFound } from "../../http/errors";
import { IdParams, routeFactory, type AppDeps, type RouteRegistry } from "../../http/route";
import { sha256 } from "../../util/hash";

/**
 * The company's picture library (CAT-06): pictures of products and the company's own photos, for the catalog
 * and for proposals (PRO-05). JPEG, PNG or WebP only, which a PDF can show; at most 1 MB each (the browser
 * shrinks a larger photo first). A proposal copies the pictures it shows into its version, so deleting a
 * picture here never changes a sent document.
 */

const IMAGE_COLUMNS = {
  id: companyImages.id,
  name: companyImages.name,
  contentType: companyImages.contentType,
  sizeBytes: companyImages.sizeBytes,
  thumbnailType: companyImages.thumbnailType,
  createdAt: companyImages.createdAt,
};

function imageDto(r: {
  id: string;
  name: string;
  contentType: string;
  sizeBytes: number;
  thumbnailType: string | null;
  createdAt: Date;
}) {
  return {
    id: r.id,
    name: r.name,
    contentType: r.contentType,
    sizeBytes: r.sizeBytes,
    hasThumbnail: r.thumbnailType !== null,
    createdAt: r.createdAt.toISOString(),
  };
}

/** The pictures with these ids, as data URLs, for a proposal or a preview (missing ones are left out). */
export async function imageDataUrls(t: Tx, ids: readonly string[]) {
  const unique = [...new Set(ids)];
  if (!unique.length) return new Map<string, { dataUrl: string; alt: string }>();
  const rows = await t
    .select({
      id: companyImages.id,
      name: companyImages.name,
      type: companyImages.contentType,
      data: companyImages.data,
    })
    .from(companyImages)
    .where(inArray(companyImages.id, unique));
  return new Map(
    rows.map((r) => [
      r.id,
      { dataUrl: `data:${r.type};base64,${Buffer.from(r.data).toString("base64")}`, alt: r.name },
    ]),
  );
}

/** Refuses ids that are not pictures of this company (row-level security hides other companies'). */
export async function checkImagesExist(t: Tx, ids: readonly string[]): Promise<void> {
  const unique = [...new Set(ids)];
  if (!unique.length) return;
  const rows = await t
    .select({ id: companyImages.id })
    .from(companyImages)
    .where(inArray(companyImages.id, unique));
  const found = new Set(rows.map((r) => r.id));
  const missing = unique.filter((id) => !found.has(id));
  if (missing.length) {
    throw new HttpError(400, "IMAGE_NOT_FOUND", "The picture is not in the company's library.", { missing });
  }
}

export function registerImageRoutes(app: FastifyInstance, deps: AppDeps, registry: RouteRegistry): void {
  const route = routeFactory(app, deps, registry);

  route(
    {
      method: "GET",
      url: "/v1/images",
      summary: "The company's picture library (without the pictures themselves)",
      tag: "Catalog",
      permission: "catalog:read",
    },
    async ({ tx }) =>
      tx(async (t) => {
        const rows = await t.select(IMAGE_COLUMNS).from(companyImages).orderBy(desc(companyImages.createdAt));
        return { items: rows.map(imageDto) };
      }),
  );

  route(
    {
      method: "POST",
      url: "/v1/images",
      summary: "Add a picture to the library (JPEG, PNG or WebP, up to 1 MB)",
      tag: "Catalog",
      permission: "catalog:write",
      body: ImageUploadInput,
      successStatus: 201,
      bodyLimit: 2 * 1024 * 1024,
    },
    async ({ body, principal, req, tx }) => {
      const bytes = new Uint8Array(Buffer.from(body.base64.replace(/\s/g, ""), "base64"));
      if (bytes.length === 0) throw new HttpError(400, "EMPTY_FILE", "The picture is empty.");
      if (bytes.length > MAX_IMAGE_BYTES) {
        throw new HttpError(413, "IMAGE_TOO_LARGE", "The picture is larger than 1 MB.");
      }
      const type = sniff(bytes, body.name);
      if (!type || !["jpeg", "png", "webp"].includes(type.kind)) {
        throw new HttpError(415, "UNSUPPORTED_IMAGE_TYPE", "Send a JPEG, PNG or WebP picture.");
      }
      const thumbnail = readThumbnail(body.thumbnail, type);
      return tx(async (t) => {
        const [row] = await t
          .insert(companyImages)
          .values({
            tenantId: principal.tenantId,
            name: body.name,
            contentType: type.contentType,
            sizeBytes: bytes.length,
            sha256: sha256(bytes),
            data: bytes,
            ...(thumbnail ? { thumbnail: thumbnail.bytes, thumbnailType: thumbnail.contentType } : {}),
            createdBy: principal.userId,
          })
          .returning(IMAGE_COLUMNS);
        await audit(t, principal, req.id, "create", "image", row!.id, {
          name: { from: null, to: row!.name },
          bytes: { from: null, to: row!.sizeBytes },
        });
        return imageDto(row!);
      });
    },
  );

  const serve = (column: "data" | "thumbnail") =>
    route(
      {
        method: "GET",
        url: column === "data" ? "/v1/images/:id/content" : "/v1/images/:id/thumbnail",
        summary: column === "data" ? "The picture itself" : "A small preview of the picture",
        tag: "Catalog",
        permission: "catalog:read",
        params: IdParams,
      },
      async ({ params, reply, tx }) =>
        tx(async (t) => {
          const [row] = await t
            .select({
              bytes: column === "data" ? companyImages.data : companyImages.thumbnail,
              type: column === "data" ? companyImages.contentType : companyImages.thumbnailType,
            })
            .from(companyImages)
            .where(eq(companyImages.id, params.id));
          if (!row?.bytes || !row.type) throw notFound(column === "data" ? "Picture" : "Thumbnail");
          reply
            .type(row.type)
            .header("cache-control", "private, max-age=3600")
            .header("x-content-type-options", "nosniff")
            .header("content-security-policy", "default-src 'none'; sandbox");
          return Buffer.from(row.bytes);
        }),
    );
  serve("data");
  serve("thumbnail");

  route(
    {
      method: "PATCH",
      url: "/v1/images/:id",
      summary: "Rename a picture",
      tag: "Catalog",
      permission: "catalog:write",
      params: IdParams,
      body: ImagePatch,
    },
    async ({ params, body, principal, req, tx }) =>
      tx(async (t) => {
        const [before] = await t
          .select({ name: companyImages.name })
          .from(companyImages)
          .where(eq(companyImages.id, params.id));
        if (!before) throw notFound("Picture");
        const [row] = await t
          .update(companyImages)
          .set({ name: body.name })
          .where(eq(companyImages.id, params.id))
          .returning(IMAGE_COLUMNS);
        if (before.name !== body.name) {
          await audit(t, principal, req.id, "update", "image", params.id, {
            name: { from: before.name, to: body.name },
          });
        }
        return imageDto(row!);
      }),
  );

  route(
    {
      method: "DELETE",
      url: "/v1/images/:id",
      summary: "Delete a picture (items lose it; refused while a proposal template shows it)",
      tag: "Catalog",
      permission: "catalog:write",
      params: IdParams,
      successStatus: 204,
    },
    async ({ params, principal, req, tx }) =>
      tx(async (t) => {
        const [image] = await t
          .select({ name: companyImages.name })
          .from(companyImages)
          .where(eq(companyImages.id, params.id));
        if (!image) throw notFound("Picture");
        const using = (
          await t
            .select({ name: proposalTemplates.name })
            .from(proposalTemplates)
            .where(
              and(
                isNull(proposalTemplates.archivedAt),
                sql`jsonb_path_exists(${proposalTemplates.template}, '$.sections[*] ? (@.imageId == $id)', jsonb_build_object('id', ${params.id}::text))`,
              ),
            )
        ).map((r) => r.name);
        if (using.length) {
          throw new HttpError(409, "IMAGE_IN_USE", "A proposal template shows this picture.", {
            templates: using,
          });
        }
        const items = await t
          .select({ id: catalogItems.id })
          .from(catalogItems)
          .where(eq(catalogItems.imageId, params.id));
        await t.delete(companyImages).where(eq(companyImages.id, params.id));
        await audit(t, principal, req.id, "delete", "image", params.id, {
          name: { from: image.name, to: null },
          ...(items.length ? { itemsWithout: { from: null, to: items.length } } : {}),
        });
        return null;
      }),
  );
}
