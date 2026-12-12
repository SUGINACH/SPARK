import type { ImageDto } from "@spark/api-client";
import { ApiError } from "@spark/api-client";
import { MAX_IMAGE_BYTES, type ImageUploadInput } from "@spark/domain";
import { Alert, Button, EmptyState, Loading, TextField, useToast } from "@spark/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { errorMessage, useApp } from "../lib/context";
import { makeThumbnail, toBase64 } from "../lib/files";
import { sizeLabel } from "./project-files";

/**
 * The company's picture library (CAT-06): pictures of components and of installations, shown in the catalog
 * and in proposals (PRO-05). The server keeps JPEG, PNG or WebP up to 1 MB and has no image library, so a
 * picture that is larger is redrawn smaller here, in the browser, before it is sent.
 */

/** The longest side a library picture keeps: enough for a printed A4 page. */
export const MAX_IMAGE_SIDE = 1600;
const LIBRARY_TYPE = /^image\/(jpeg|png|webp)$/;
export const IMAGE_ACCEPT = "image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp,.heic,.heif";

/** This browser cannot read the picture (HEIC outside Safari, a damaged file, not a picture). */
export class ImageUnreadableError extends Error {
  constructor() {
    super("The browser could not read the picture.");
    this.name = "ImageUnreadableError";
  }
}
/** The picture stays over 1 MB even redrawn smaller. */
export class ImageTooLargeError extends Error {
  constructor() {
    super("The picture is larger than 1 MB even after it was made smaller.");
    this.name = "ImageTooLargeError";
  }
}

/** A file's name without its extension, as the picture's name in the library. */
export const pictureName = (fileName: string) => fileName.replace(/\.[a-z0-9]{2,5}$/i, "").trim() || fileName;

async function blobOf(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

/**
 * The picture as the library takes it: its own bytes when they already fit (no quality is lost), otherwise
 * redrawn at most {@link MAX_IMAGE_SIDE} pixels on its long side, keeping transparency when it can.
 */
export async function readLibraryImage(file: File): Promise<ImageUploadInput> {
  const [thumbnail, bitmap] = await Promise.all([
    makeThumbnail(file),
    typeof createImageBitmap === "function"
      ? createImageBitmap(file).catch(() => null)
      : Promise.resolve(null),
  ]);
  const name = pictureName(file.name);
  const extra = thumbnail ? { thumbnail } : {};
  const fits = LIBRARY_TYPE.test(file.type) && file.size <= MAX_IMAGE_BYTES;
  const asIs = async () => ({ name, base64: toBase64(new Uint8Array(await file.arrayBuffer())), ...extra });
  if (!bitmap) {
    // the server reads the type from the bytes and refuses what it does not keep
    if (fits) return asIs();
    throw new ImageUnreadableError();
  }
  try {
    const side = Math.max(bitmap.width, bitmap.height);
    if (fits && side <= MAX_IMAGE_SIDE) return await asIs();
    const scale = Math.min(1, MAX_IMAGE_SIDE / side);
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new ImageUnreadableError();
    const draw = (background?: string) => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      if (background) {
        ctx.fillStyle = background;
        ctx.fillRect(0, 0, canvas.width, canvas.height);
      }
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    };
    // a PNG or WebP may be transparent (a logo, a drawing): try formats that keep it first
    const attempts: { type: string; quality?: number; background?: string }[] = [
      ...(file.type === "image/png" || file.type === "image/webp"
        ? [{ type: "image/png" }, { type: "image/webp", quality: 0.85 }]
        : []),
      { type: "image/jpeg", quality: 0.85, background: "#ffffff" },
      { type: "image/jpeg", quality: 0.7, background: "#ffffff" },
      { type: "image/jpeg", quality: 0.55, background: "#ffffff" },
    ];
    for (const a of attempts) {
      draw(a.background);
      const blob = await blobOf(canvas, a.type, a.quality);
      if (blob && blob.type === a.type && blob.size <= MAX_IMAGE_BYTES) {
        return { name, base64: toBase64(new Uint8Array(await blob.arrayBuffer())), ...extra };
      }
    }
    throw new ImageTooLargeError();
  } finally {
    bitmap.close();
  }
}

/** The library, shared by every screen that shows pictures. */
export function useImages() {
  const { api } = useApp();
  return useQuery({ queryKey: ["images"], queryFn: api.images.list, staleTime: 60_000 });
}

/** A picture's preview: fetched with the session, shown from memory, released when it leaves. */
export function ImageThumb({
  image,
  size = 48,
  alt = "",
}: {
  image: Pick<ImageDto, "id" | "hasThumbnail">;
  size?: number;
  alt?: string;
}) {
  const { api } = useApp();
  const blob = useQuery({
    queryKey: ["image-thumb", image.id],
    queryFn: () => (image.hasThumbnail ? api.images.thumbnail(image.id) : api.images.content(image.id)),
    staleTime: Infinity,
  });
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!blob.data) return;
    const u = URL.createObjectURL(blob.data);
    setUrl(u);
    return () => {
      URL.revokeObjectURL(u);
    };
  }, [blob.data]);
  return url ? (
    <img className="image-thumb" src={url} alt={alt} width={size} height={size} />
  ) : (
    <span className="image-thumb image-thumb--empty" style={{ inlineSize: size, blockSize: size }} />
  );
}

/** A catalog item's picture in a list, if it has one that is still in the library. */
export function ItemPicture({ imageId }: { imageId: string }) {
  const images = useImages();
  const image = images.data?.items.find((i) => i.id === imageId);
  return image ? <ImageThumb image={image} size={40} /> : null;
}

/** The message for a failed upload: the browser's own problems first, then the server's. */
function uploadMessage(t: ReturnType<typeof useApp>["t"], error: unknown): string {
  if (error instanceof ImageUnreadableError) return t.t("images.unreadable");
  if (error instanceof ImageTooLargeError) return t.t("errors.code.IMAGE_TOO_LARGE");
  return errorMessage(t, error);
}

/**
 * The library: pictures with their previews. Those who edit the catalog add, rename and delete; given
 * `onPick`, each picture can also be chosen (for a catalog item), and a new upload is chosen at once.
 */
export function ImageLibrary({
  canWrite,
  selected = null,
  onPick,
}: {
  canWrite: boolean;
  selected?: string | null;
  onPick?: (image: ImageDto) => void;
}) {
  const { api, t } = useApp();
  const toast = useToast();
  const qc = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const images = useImages();
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const refresh = () => qc.invalidateQueries({ queryKey: ["images"] });

  const upload = useMutation({
    mutationFn: async (file: File) => api.images.upload(await readLibraryImage(file)),
    onSuccess: async (image) => {
      await refresh();
      toast.show(t.t("images.uploaded", { name: image.name }));
      onPick?.(image);
    },
  });
  const rename = useMutation({
    mutationFn: (r: { id: string; name: string }) => api.images.rename(r.id, r.name.trim()),
    onSuccess: async () => {
      setRenaming(null);
      await refresh();
      toast.show(t.t("images.renamed"));
    },
  });
  const remove = useMutation({
    mutationFn: (id: string) => api.images.remove(id),
    onSuccess: async () => {
      setConfirming(null);
      await refresh();
      // items that showed it have lost it
      await qc.invalidateQueries({ queryKey: ["catalog"] });
      toast.show(t.t("images.deleted"));
    },
  });
  const inUse =
    remove.error instanceof ApiError && remove.error.code === "IMAGE_IN_USE"
      ? ((remove.error.details as { templates?: string[] } | null)?.templates ?? [])
      : [];
  const items = images.data?.items ?? [];

  function submitRename(e: FormEvent) {
    e.preventDefault();
    if (renaming && renaming.name.trim()) rename.mutate(renaming);
  }

  return (
    <div className="image-library">
      <p className="sp-muted">{t.t("images.lead")}</p>
      {canWrite ? (
        <>
          <input
            ref={input}
            type="file"
            accept={IMAGE_ACCEPT}
            className="sp-visually-hidden"
            aria-label={t.t("images.upload")}
            tabIndex={-1}
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) upload.mutate(file);
            }}
          />
          <Button variant="secondary" busy={upload.isPending} onClick={() => input.current?.click()}>
            {t.t("images.upload")}
          </Button>
        </>
      ) : null}
      {upload.error ? <Alert title={uploadMessage(t, upload.error)} /> : null}
      {rename.error ? <Alert title={errorMessage(t, rename.error)} /> : null}
      {remove.error ? (
        <Alert title={errorMessage(t, remove.error)}>
          {inUse.length > 0 ? <p>{t.t("images.inUseBy", { names: inUse.join(", ") })}</p> : null}
        </Alert>
      ) : null}
      {images.isLoading ? <Loading label={t.t("common.loading")} /> : null}
      {images.error ? <Alert title={errorMessage(t, images.error)} /> : null}
      {images.data && items.length === 0 ? <EmptyState title={t.t("images.empty")} /> : null}
      {items.length > 0 ? (
        <ul className="image-grid" aria-label={t.t("images.title")}>
          {items.map((i) => (
            <li key={i.id} className={i.id === selected ? "image-card image-card--selected" : "image-card"}>
              <ImageThumb image={i} size={112} />
              {renaming?.id === i.id ? (
                <RenameForm
                  value={renaming.name}
                  busy={rename.isPending}
                  onChange={(name) => setRenaming({ id: i.id, name })}
                  onSubmit={submitRename}
                  onCancel={() => setRenaming(null)}
                />
              ) : (
                <div className="image-card__text">
                  <span className="image-card__name">{i.name}</span>
                  <span className="sp-muted">
                    <bdi dir="ltr">{sizeLabel(i.sizeBytes)}</bdi>
                  </span>
                </div>
              )}
              {confirming === i.id ? (
                <div
                  className="image-card__confirm"
                  role="group"
                  aria-label={t.t("images.deleteFor", { name: i.name })}
                >
                  <p>{t.t("images.confirmDelete", { name: i.name })}</p>
                  <div className="sp-cluster">
                    <Button variant="danger" busy={remove.isPending} onClick={() => remove.mutate(i.id)}>
                      {t.t("common.delete")}
                    </Button>
                    <Button variant="quiet" onClick={() => setConfirming(null)}>
                      {t.t("common.cancel")}
                    </Button>
                  </div>
                </div>
              ) : renaming?.id === i.id ? null : (
                <div className="sp-cluster">
                  {onPick ? (
                    <Button
                      variant={i.id === selected ? "primary" : "secondary"}
                      aria-pressed={i.id === selected}
                      aria-label={t.t("images.pickFor", { name: i.name })}
                      onClick={() => onPick(i)}
                    >
                      {i.id === selected ? t.t("images.picked") : t.t("images.pick")}
                    </Button>
                  ) : null}
                  {canWrite && !onPick ? (
                    <>
                      <Button
                        variant="quiet"
                        aria-label={t.t("images.renameFor", { name: i.name })}
                        onClick={() => {
                          rename.reset();
                          setRenaming({ id: i.id, name: i.name });
                        }}
                      >
                        {t.t("images.rename")}
                      </Button>
                      <Button
                        variant="quiet"
                        aria-label={t.t("images.deleteFor", { name: i.name })}
                        onClick={() => {
                          remove.reset();
                          setConfirming(i.id);
                        }}
                      >
                        {t.t("common.delete")}
                      </Button>
                    </>
                  ) : null}
                </div>
              )}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function RenameForm({
  value,
  busy,
  onChange,
  onSubmit,
  onCancel,
}: {
  value: string;
  busy: boolean;
  onChange: (v: string) => void;
  onSubmit: (e: FormEvent) => void;
  onCancel: () => void;
}) {
  const { t } = useApp();
  const id = useId();
  const field = useRef<HTMLDivElement>(null);
  useEffect(() => {
    field.current?.querySelector("input")?.focus();
  }, []);
  return (
    <form className="image-card__rename" onSubmit={onSubmit} noValidate aria-labelledby={id}>
      <span id={id} className="sp-visually-hidden">
        {t.t("images.rename")}
      </span>
      <div ref={field}>
        <TextField
          label={t.t("images.name")}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          maxLength={200}
          error={value.trim() ? undefined : t.t("errors.required")}
        />
      </div>
      <div className="sp-cluster">
        <Button type="submit" variant="primary" busy={busy}>
          {t.t("common.save")}
        </Button>
        <Button variant="quiet" onClick={onCancel}>
          {t.t("common.cancel")}
        </Button>
      </div>
    </form>
  );
}

/** A catalog item's picture: the one it shows, and the library to choose another from. */
export function ItemPictureField({
  imageId,
  onChange,
}: {
  imageId: string | null;
  onChange: (id: string | null) => void;
}) {
  const { t } = useApp();
  const images = useImages();
  const [choosing, setChoosing] = useState(false);
  const panel = useId();
  const current = imageId ? (images.data?.items.find((i) => i.id === imageId) ?? null) : null;
  return (
    <fieldset className="settings-group">
      <legend>{t.t("images.itemPicture")}</legend>
      <div className="item-picture">
        {current ? <ImageThumb image={current} size={72} alt={current.name} /> : null}
        <p className={current ? undefined : "sp-muted"}>{current ? current.name : t.t("images.none")}</p>
        <div className="sp-cluster">
          <Button
            variant="secondary"
            aria-expanded={choosing}
            aria-controls={panel}
            onClick={() => setChoosing(!choosing)}
          >
            {current ? t.t("images.change") : t.t("images.choose")}
          </Button>
          {imageId ? (
            <Button variant="quiet" onClick={() => onChange(null)}>
              {t.t("images.removeFromItem")}
            </Button>
          ) : null}
        </div>
      </div>
      <div id={panel} hidden={!choosing}>
        {choosing ? (
          <ImageLibrary
            canWrite
            selected={imageId}
            onPick={(image) => {
              onChange(image.id);
              setChoosing(false);
            }}
          />
        ) : null}
      </div>
    </fieldset>
  );
}
