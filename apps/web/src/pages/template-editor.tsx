import type {
  ProposalTemplate,
  TemplateBody,
  TemplateList,
  TemplateSection,
  TemplateShowIf,
} from "@spark/api-client";
import { ApiError } from "@spark/api-client";
import type { MessageKey } from "@spark/i18n";
import {
  Alert,
  Button,
  Dialog,
  Loading,
  PageHeader,
  SelectField,
  TableScroll,
  TextAreaField,
  TextField,
  useToast,
} from "@spark/ui";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Link, useParams } from "react-router";
import { DocumentFrame } from "../components/document-frame";
import { errorMessage, useApp } from "../lib/context";
import { ImageThumb, useImages } from "./catalog-images";
import { CopyForm, templateName } from "./templates";

/**
 * The proposal template editor (Q-03): the company's own templates are edited section by section, with a
 * preview rendered by the server from made-up data; built-in templates are shown read-only, to be copied.
 */

type Kind = TemplateSection["kind"];
const KINDS: Kind[] = [
  "cover",
  "header",
  "text",
  "system",
  "pricing",
  "economics",
  "assumptions",
  "signature",
  "image",
  "pageBreak",
];
const MAX_HEADING = 200;
const MAX_TEXT = 10_000;
const MAX_CAPTION = 500;
const FIELD = /\{\{\s*([a-zA-Z0-9.]+)\s*\}\}/g;

interface Item {
  key: number;
  section: TemplateSection;
}

type ImageSection = Extract<TemplateSection, { kind: "image" }>;

/** The text of a section, field by field (what a person types; data sections have a heading only). */
function textsOf(s: TemplateSection): { field: "title" | "heading" | "body" | "caption"; value: string }[] {
  switch (s.kind) {
    case "cover":
    case "header":
      return [{ field: "title", value: s.title }];
    case "text":
      return [
        { field: "heading", value: s.heading ?? "" },
        { field: "body", value: s.body },
      ];
    case "signature":
      return [
        { field: "heading", value: s.heading },
        { field: "body", value: s.body ?? "" },
      ];
    case "pageBreak":
      return [];
    case "image":
      return [{ field: "caption", value: s.caption ?? "" }];
    default:
      return [{ field: "heading", value: s.heading }];
  }
}

/** Merge fields a text uses that the renderer does not know. */
export function unknownIn(text: string, known: readonly string[]): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(FIELD)) {
    const name = m[1]!;
    if (!known.includes(name) && !out.includes(name)) out.push(name);
  }
  return out;
}

/** What is sent: an empty optional heading is left out, so the server's schema accepts it. */
function bodyOf(name: string, accent: string, items: Item[]): TemplateBody {
  return {
    name: name.trim(),
    accent,
    sections: items.map(({ section: s }) => {
      if (s.kind === "text" && !s.heading?.trim()) {
        const { heading: _drop, ...rest } = s;
        return rest;
      }
      if (s.kind === "signature" && !s.body?.trim()) {
        const { body: _drop, ...rest } = s;
        return rest;
      }
      if (s.kind === "image") {
        // an empty caption is left out; a picture belongs only to a library section
        const { caption, imageId, ...rest } = s;
        return {
          ...rest,
          ...(caption?.trim() ? { caption } : {}),
          ...(s.source === "library" && imageId ? { imageId } : {}),
        };
      }
      return s;
    }),
  };
}

/**
 * Field errors, keyed "name", "accent" or "<section key>.<field>". A merge field that does not exist is a typing
 * slip, so it is shown at once (`live`); the rest wait until a save is tried.
 */
function validate(
  t: ReturnType<typeof useApp>["t"],
  name: string,
  accent: string,
  items: Item[],
  known: readonly string[],
): { errors: Record<string, string>; live: Set<string> } {
  const errors: Record<string, string> = {};
  const live = new Set<string>();
  if (!name.trim()) errors.name = t.t("errors.required");
  else if (name.trim().length > MAX_HEADING) errors.name = t.t("errors.invalid");
  if (!/^#[0-9a-fA-F]{6}$/.test(accent)) errors.accent = t.t("errors.invalid");
  for (const { key, section } of items) {
    if (section.kind === "image" && section.source === "library" && !section.imageId) {
      errors[`${key}.imageId`] = t.t("tpl.pictureRequired");
    }
    for (const { field, value } of textsOf(section)) {
      const optional =
        field === "body" || field === "caption" || (section.kind === "text" && field === "heading");
      const id = `${key}.${field}`;
      const max = field === "body" ? MAX_TEXT : field === "caption" ? MAX_CAPTION : MAX_HEADING;
      if (!optional && !value.trim()) errors[id] = t.t("errors.required");
      else if (value.length > max) errors[id] = t.t("errors.invalid");
      else {
        const unknown = unknownIn(value, known);
        if (unknown.length > 0) {
          errors[id] = t.t("tpl.unknownFields", { fields: unknown.join(", ") });
          live.add(id);
        }
      }
    }
  }
  return { errors, live };
}

function useDebounced<T>(value: T, ms: number): T {
  const [current, setCurrent] = useState(value);
  useEffect(() => {
    const handle = setTimeout(() => setCurrent(value), ms);
    return () => clearTimeout(handle);
  }, [value, ms]);
  return current;
}

export function TemplateEditorPage() {
  const { id = "" } = useParams();
  const { api, t } = useApp();
  const me = useQuery({ queryKey: ["me"], queryFn: api.me });
  const list = useQuery({ queryKey: ["templates"], queryFn: api.templates.list });
  const one = useQuery({ queryKey: ["template", id], queryFn: () => api.templates.get(id) });

  const back = (
    <Link className="sp-button sp-button--quiet" to="/settings">
      {t.t("tpl.back")}
    </Link>
  );
  const error = one.error ?? list.error ?? me.error;
  if (error) {
    return (
      <>
        <PageHeader title={t.t("tpl.title")} action={back} />
        <Alert title={errorMessage(t, error)} />
      </>
    );
  }
  if (!one.data || !list.data || !me.data) return <Loading label={t.t("common.loading")} />;
  const canEdit = me.data.permissions.includes("settings:write");
  return one.data.builtIn || !canEdit ? (
    <TemplateView
      key={id}
      template={one.data.template}
      builtIn={one.data.builtIn}
      canCopy={canEdit}
      back={back}
    />
  ) : (
    <TemplateEditor key={id} template={one.data.template} list={list.data} back={back} />
  );
}

/** A template one may not change: its sections and how it looks, with a way to copy it. */
function TemplateView({
  template,
  builtIn,
  canCopy,
  back,
}: {
  template: ProposalTemplate;
  builtIn: boolean;
  canCopy: boolean;
  back: ReactNode;
}) {
  const { t } = useApp();
  const [copying, setCopying] = useState(false);
  const name = templateName(t, { ...template, builtIn });
  return (
    <>
      <PageHeader
        title={name}
        lead={builtIn ? t.t("tpl.viewTitle") : undefined}
        action={
          <div className="sp-cluster">
            {canCopy ? (
              <Button variant="secondary" onClick={() => setCopying(true)}>
                {t.t("tpl.copy")}
              </Button>
            ) : null}
            {back}
          </div>
        }
      />
      {builtIn ? <Alert tone="info" title={t.t("tpl.readOnly")} /> : null}
      <div className="tpl-layout">
        <section aria-labelledby="tpl-outline">
          <h2 id="tpl-outline" className="tpl-heading">
            {t.t("tpl.outline")}
          </h2>
          <ol className="tpl-outline">
            {template.sections.map((s, i) => {
              const text = textsOf(s).find((x) => x.field !== "body" && x.value)?.value;
              return (
                <li key={i}>
                  <span>{t.t(`tpl.kind.${s.kind}` as MessageKey)}</span>
                  {text ? <span className="sp-muted">: {text}</span> : null}
                  {s.showIf ? (
                    <span className="sp-muted"> ({t.t(`tpl.showIf.${s.showIf}` as MessageKey)})</span>
                  ) : null}
                </li>
              );
            })}
          </ol>
        </section>
        <TemplatePreview
          body={{ name: template.name, accent: template.accent, sections: template.sections }}
        />
      </div>
      <Dialog open={copying} title={t.t("tpl.copyTitle")} onClose={() => setCopying(false)}>
        {copying ? <CopyForm source={{ ...template, builtIn }} onClose={() => setCopying(false)} /> : null}
      </Dialog>
    </>
  );
}

function TemplateEditor({
  template,
  list,
  back,
}: {
  template: ProposalTemplate;
  list: TemplateList;
  back: ReactNode;
}) {
  const { api, t } = useApp();
  const toast = useToast();
  const qc = useQueryClient();
  const nextKey = useRef(0);
  const wrap = (section: TemplateSection): Item => ({ key: nextKey.current++, section });
  const [name, setName] = useState(template.name);
  const [accent, setAccent] = useState(template.accent);
  const [items, setItems] = useState<Item[]>(() => template.sections.map(wrap));
  const [submitted, setSubmitted] = useState(false);
  const [focusKey, setFocusKey] = useState<number | "add" | null>(null);
  const [addKind, setAddKind] = useState<Kind>("text");

  const { errors, live } = useMemo(
    () => validate(t, name, accent, items, list.mergeFields),
    [t, name, accent, items, list.mergeFields],
  );
  const valid = Object.keys(errors).length === 0;
  const body = useMemo(() => bodyOf(name, accent, items), [name, accent, items]);
  const shown = (id: string) => (submitted || live.has(id) ? errors[id] : undefined);

  useEffect(() => {
    if (focusKey === null) return;
    const target =
      focusKey === "add"
        ? document.querySelector<HTMLElement>("#tpl-add select")
        : document.querySelector<HTMLElement>(`#tpl-s-${focusKey} :is(input, textarea, select)`);
    target?.focus();
    setFocusKey(null);
  }, [focusKey]);

  const save = useMutation({
    mutationFn: () => api.templates.save(template.id, body),
    onSuccess: async (r) => {
      qc.setQueryData(["template", template.id], r);
      await qc.invalidateQueries({ queryKey: ["templates"] });
      toast.show(t.t("tpl.saved"));
    },
  });
  function submit(e: FormEvent) {
    e.preventDefault();
    setSubmitted(true);
    if (!valid) return;
    save.mutate();
  }

  const patch = (key: number, change: Record<string, unknown>) =>
    setItems((xs) =>
      xs.map((x) => {
        if (x.key !== key) return x;
        const next = { ...x.section, ...change } as Record<string, unknown>;
        for (const k of Object.keys(change)) if (change[k] === undefined) delete next[k];
        return { ...x, section: next as TemplateSection };
      }),
    );
  const move = (index: number, delta: -1 | 1) => {
    const to = index + delta;
    if (to < 0 || to >= items.length) return;
    setItems((xs) => {
      const ys = [...xs];
      const [moved] = ys.splice(index, 1);
      ys.splice(to, 0, moved!);
      return ys;
    });
  };
  const removeAt = (index: number) => {
    if (items.length <= 1) return;
    const after = items[index + 1] ?? items[index - 1];
    setItems((xs) => xs.filter((_, i) => i !== index));
    setFocusKey(after ? after.key : "add");
  };
  const add = () => {
    const item = wrap(newSection(t, addKind));
    setItems((xs) => [...xs, item]);
    setFocusKey(item.key);
  };

  const fieldsDetail =
    save.error instanceof ApiError && save.error.code === "UNKNOWN_MERGE_FIELDS"
      ? ((save.error.details as { fields?: string[] } | null)?.fields ?? [])
      : [];

  return (
    <>
      <PageHeader title={t.t("tpl.editTitle")} action={back} />
      <div className="tpl-layout">
        <form className="sp-form tpl-editor" onSubmit={submit} noValidate>
          <div className="sp-form__row">
            <TextField
              label={t.t("tpl.name")}
              value={name}
              onChange={(e) => setName(e.target.value)}
              error={shown("name")}
              maxLength={MAX_HEADING}
            />
            <TextField
              label={t.t("tpl.accent")}
              hint={t.t("tpl.accentHint")}
              type="color"
              value={accent}
              onChange={(e) => setAccent(e.target.value)}
              error={shown("accent")}
              className="sp-input tpl-color"
            />
          </div>

          <h2 className="tpl-heading">{t.t("tpl.sections")}</h2>
          {items.map((item, index) => (
            <SectionFields
              key={item.key}
              item={item}
              index={index}
              count={items.length}
              showIf={list.showIf}
              error={(field) => shown(`${item.key}.${field}`)}
              onPatch={(change) => patch(item.key, change)}
              onMove={(delta) => move(index, delta)}
              onRemove={() => removeAt(index)}
            />
          ))}

          <div className="tpl-add" id="tpl-add">
            <SelectField
              label={t.t("tpl.addKind")}
              value={addKind}
              onChange={(e) => setAddKind(e.target.value as Kind)}
              options={KINDS.map((k) => ({ value: k, label: t.t(`tpl.kind.${k}` as MessageKey) }))}
            />
            <Button onClick={add}>{t.t("tpl.add")}</Button>
          </div>

          <details className="tpl-fields">
            <summary>{t.t("tpl.fields")}</summary>
            <p className="sp-muted">{t.t("tpl.fieldsLead")}</p>
            <TableScroll label={t.t("common.table", { name: t.t("tpl.fields") })}>
              <table className="sp-table">
                <thead>
                  <tr>
                    <th scope="col">{t.t("tpl.fieldCode")}</th>
                    <th scope="col">{t.t("tpl.fieldMeaning")}</th>
                  </tr>
                </thead>
                <tbody>
                  {list.mergeFields.map((f) => {
                    const key = `mf.${f}` as MessageKey;
                    const meaning = t.t(key);
                    return (
                      <tr key={f}>
                        <td>
                          <code dir="ltr">{`{{${f}}}`}</code>
                        </td>
                        <td>{meaning === key ? "" : meaning}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </TableScroll>
          </details>

          {save.error ? (
            <Alert title={errorMessage(t, save.error)}>
              {fieldsDetail.length > 0 ? (
                <p>
                  <bdi dir="ltr">{fieldsDetail.join(", ")}</bdi>
                </p>
              ) : null}
            </Alert>
          ) : null}
          <div className="sp-form__actions">
            <Button type="submit" variant="primary" busy={save.isPending}>
              {t.t("common.save")}
            </Button>
          </div>
        </form>
        <TemplatePreview body={body} enabled={valid} />
      </div>
    </>
  );
}

/** The starting content of a new section: its kind's name as the heading, so it is valid at once. */
function newSection(t: ReturnType<typeof useApp>["t"], kind: Kind): TemplateSection {
  const label = t.t(`tpl.kind.${kind}` as MessageKey);
  switch (kind) {
    case "cover":
    case "header":
      return { kind, title: label };
    case "text":
      return { kind, body: "" };
    case "economics":
      return { kind, heading: label, detail: "full" };
    case "image":
      // the components' pictures need no choice, so the new section is valid at once
      return { kind, source: "equipment", size: "full" };
    case "pageBreak":
      return { kind };
    default:
      return { kind, heading: label };
  }
}

function SectionFields({
  item,
  index,
  count,
  showIf,
  error,
  onPatch,
  onMove,
  onRemove,
}: {
  item: Item;
  index: number;
  count: number;
  showIf: TemplateShowIf[];
  error: (field: string) => string | undefined;
  onPatch: (change: Record<string, unknown>) => void;
  onMove: (delta: -1 | 1) => void;
  onRemove: () => void;
}) {
  const { t } = useApp();
  const s = item.section;
  const n = index + 1;
  const kindLabel = t.t(`tpl.kind.${s.kind}` as MessageKey);
  const first = index === 0;
  const last = index === count - 1;
  const only = count === 1;
  return (
    <fieldset className="settings-group tpl-section" id={`tpl-s-${item.key}`}>
      <legend>{t.t("tpl.section", { n, kind: kindLabel })}</legend>
      {s.kind === "cover" || s.kind === "header" ? (
        <TextField
          label={t.t("tpl.field.title")}
          value={s.title}
          onChange={(e) => onPatch({ title: e.target.value })}
          error={error("title")}
        />
      ) : null}
      {s.kind !== "cover" && s.kind !== "header" && s.kind !== "pageBreak" && s.kind !== "image" ? (
        <TextField
          label={t.t("tpl.field.heading")}
          optionalLabel={s.kind === "text" ? t.t("common.optional") : undefined}
          value={s.heading ?? ""}
          onChange={(e) => onPatch({ heading: e.target.value })}
          error={error("heading")}
        />
      ) : null}
      {s.kind === "text" || s.kind === "signature" ? (
        <TextAreaField
          label={t.t("tpl.field.body")}
          optionalLabel={s.kind === "signature" ? t.t("common.optional") : undefined}
          value={s.body ?? ""}
          onChange={(e) => onPatch({ body: e.target.value })}
          error={error("body")}
          rows={s.kind === "text" ? 5 : 3}
        />
      ) : null}
      {s.kind === "image" ? <PictureFields section={s} error={error} onPatch={onPatch} /> : null}
      {s.kind === "economics" ? (
        <SelectField
          label={t.t("tpl.field.detail")}
          value={s.detail ?? "full"}
          onChange={(e) => onPatch({ detail: e.target.value })}
          options={(["full", "summary"] as const).map((d) => ({ value: d, label: t.t(`tpl.detail.${d}`) }))}
        />
      ) : null}
      <SelectField
        label={t.t("tpl.field.showIf")}
        value={s.showIf ?? ""}
        onChange={(e) => onPatch({ showIf: e.target.value === "" ? undefined : e.target.value })}
        options={[
          { value: "", label: t.t("tpl.showIf.always") },
          ...showIf.map((c) => ({ value: c, label: t.t(`tpl.showIf.${c}` as MessageKey) })),
        ]}
      />
      <div className="sp-cluster">
        <Button
          variant="quiet"
          aria-label={t.t("tpl.upFor", { n })}
          aria-disabled={first || undefined}
          onClick={() => onMove(-1)}
        >
          {t.t("tpl.up")}
        </Button>
        <Button
          variant="quiet"
          aria-label={t.t("tpl.downFor", { n })}
          aria-disabled={last || undefined}
          onClick={() => onMove(1)}
        >
          {t.t("tpl.down")}
        </Button>
        <Button
          variant="quiet"
          aria-label={t.t("tpl.removeSectionFor", { n })}
          aria-disabled={only || undefined}
          title={only ? t.t("tpl.lastSection") : undefined}
          onClick={onRemove}
        >
          {t.t("tpl.removeSection")}
        </Button>
      </div>
    </fieldset>
  );
}

/** A picture section: where its pictures come from, which one, the caption and the size. */
function PictureFields({
  section,
  error,
  onPatch,
}: {
  section: ImageSection;
  error: (field: string) => string | undefined;
  onPatch: (change: Record<string, unknown>) => void;
}) {
  const { t } = useApp();
  const images = useImages();
  const pictures = images.data?.items ?? [];
  const chosen = section.imageId ? pictures.find((p) => p.id === section.imageId) : undefined;
  return (
    <>
      <SelectField
        label={t.t("tpl.field.source")}
        value={section.source}
        onChange={(e) =>
          onPatch({
            source: e.target.value,
            ...(e.target.value === "equipment" ? { imageId: undefined } : {}),
          })
        }
        options={(["library", "equipment"] as const).map((v) => ({
          value: v,
          label: t.t(`tpl.source.${v}`),
        }))}
      />
      {section.source === "library" ? (
        <div className="tpl-picture">
          <SelectField
            label={t.t("tpl.field.picture")}
            value={section.imageId ?? ""}
            onChange={(e) => onPatch({ imageId: e.target.value || undefined })}
            options={[
              { value: "", label: t.t("tpl.pictureNone") },
              ...pictures.map((p) => ({ value: p.id, label: p.name })),
            ]}
            hint={images.data && pictures.length === 0 ? t.t("tpl.pictureEmptyLibrary") : undefined}
            error={error("imageId")}
          />
          {chosen ? <ImageThumb image={chosen} size={72} alt={chosen.name} /> : null}
        </div>
      ) : (
        <p className="sp-muted">{t.t("tpl.equipmentHint")}</p>
      )}
      <TextField
        label={t.t("tpl.field.caption")}
        optionalLabel={t.t("common.optional")}
        value={section.caption ?? ""}
        onChange={(e) => onPatch({ caption: e.target.value })}
        error={error("caption")}
        maxLength={MAX_CAPTION}
      />
      <SelectField
        label={t.t("tpl.field.size")}
        value={section.size ?? "full"}
        onChange={(e) => onPatch({ size: e.target.value })}
        options={(["full", "half"] as const).map((v) => ({ value: v, label: t.t(`tpl.size.${v}`) }))}
      />
    </>
  );
}

/** The server renders the template with made-up data; the frame keeps the last good one while it updates. */
function TemplatePreview({ body, enabled = true }: { body: TemplateBody; enabled?: boolean }) {
  const { api, t } = useApp();
  const debounced = useDebounced(body, 500);
  const preview = useQuery({
    queryKey: ["template-preview", debounced],
    queryFn: () => api.templates.preview(debounced),
    placeholderData: keepPreviousData,
    enabled,
    retry: false,
  });
  const unknown = preview.data?.unknownFields ?? [];
  return (
    <section className="tpl-preview" aria-labelledby="tpl-preview-title">
      <h2 id="tpl-preview-title" className="tpl-heading">
        {t.t("tpl.preview")}
      </h2>
      <p className="sp-muted">{t.t("tpl.previewNote")}</p>
      {preview.error ? <Alert title={errorMessage(t, preview.error)} /> : null}
      {unknown.length > 0 ? (
        <Alert tone="warn" title={t.t("tpl.unknownFields", { fields: unknown.join(", ") })} />
      ) : null}
      {preview.data ? (
        <div className="tpl-preview__frame" tabIndex={0} role="region" aria-label={t.t("tpl.preview")}>
          <DocumentFrame html={preview.data.html} title={t.t("tpl.preview")} />
        </div>
      ) : preview.isLoading ? (
        <Loading label={t.t("common.loading")} />
      ) : null}
    </section>
  );
}
