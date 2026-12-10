import type { TemplateSummary } from "@spark/api-client";
import type { MessageKey, Translator } from "@spark/i18n";
import { Alert, Badge, Button, Dialog, Loading, Section, TableScroll, TextField, useToast } from "@spark/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router";
import { errorMessage, useApp } from "../lib/context";

/** A template's name for people: the built-in ones have a translated name, the company's their own. */
export function templateName(t: Translator, x: { id: string; name: string; builtIn?: boolean }): string {
  if (x.builtIn === false) return x.name;
  const key = `proposals.template.${x.id}` as MessageKey;
  const label = t.t(key);
  return label === key ? x.name : label;
}

/** The company's proposal templates (Q-03): copy a built-in one, edit the copy, pick the default. */
export function TemplatesSection({ canEdit }: { canEdit: boolean }) {
  const { api, t } = useApp();
  const toast = useToast();
  const qc = useQueryClient();
  const list = useQuery({ queryKey: ["templates"], queryFn: api.templates.list });
  const [copying, setCopying] = useState<TemplateSummary | null>(null);
  const [removing, setRemoving] = useState<TemplateSummary | null>(null);
  const refresh = async () => {
    await qc.invalidateQueries({ queryKey: ["templates"] });
    await qc.invalidateQueries({ queryKey: ["company-settings"] });
  };
  const makeDefault = useMutation({
    mutationFn: (id: string) => api.templates.makeDefault(id),
    onSuccess: async () => {
      await refresh();
      toast.show(t.t("tpl.defaultSet"));
    },
  });
  const remove = useMutation({
    mutationFn: (id: string) => api.templates.remove(id),
    onSuccess: async () => {
      await refresh();
      setRemoving(null);
      toast.show(t.t("tpl.removed"));
    },
  });

  const items = list.data?.items ?? [];
  return (
    <Section title={t.t("tpl.title")}>
      <p className="sp-muted" style={{ marginBlockEnd: "var(--sp-space-4)" }}>
        {t.t("tpl.lead")}
      </p>
      {list.isLoading ? <Loading label={t.t("common.loading")} /> : null}
      {list.error ? <Alert title={errorMessage(t, list.error)} /> : null}
      {makeDefault.error ? <Alert title={errorMessage(t, makeDefault.error)} /> : null}
      {items.length > 0 ? (
        <TableScroll label={t.t("common.table", { name: t.t("tpl.title") })}>
          <table className="sp-table">
            <thead>
              <tr>
                <th scope="col">{t.t("tpl.col.name")}</th>
                <th scope="col">{t.t("tpl.col.kind")}</th>
                <th scope="col" className="sp-num">
                  {t.t("tpl.col.sections")}
                </th>
                <th scope="col">{t.t("team.actions")}</th>
              </tr>
            </thead>
            <tbody>
              {items.map((x) => {
                const name = templateName(t, x);
                const editable = canEdit && !x.builtIn;
                return (
                  <tr key={x.id}>
                    <th scope="row">
                      {name} {x.isDefault ? <Badge tone="ok">{t.t("tpl.default")}</Badge> : null}
                    </th>
                    <td>{x.builtIn ? t.t("tpl.builtIn") : t.t("tpl.own")}</td>
                    <td className="sp-num">{t.number(x.sections)}</td>
                    <td>
                      <div className="sp-cluster">
                        <Link
                          className="sp-button sp-button--quiet"
                          to={`/settings/templates/${x.id}`}
                          aria-label={t.t(editable ? "tpl.editFor" : "tpl.viewFor", { name })}
                        >
                          {t.t(editable ? "tpl.edit" : "tpl.view")}
                        </Link>
                        {canEdit ? (
                          <Button
                            variant="quiet"
                            aria-label={t.t("tpl.copyFor", { name })}
                            onClick={() => setCopying(x)}
                          >
                            {t.t("tpl.copy")}
                          </Button>
                        ) : null}
                        {canEdit && !x.isDefault ? (
                          <Button
                            variant="quiet"
                            aria-label={t.t("tpl.makeDefaultFor", { name })}
                            busy={makeDefault.isPending && makeDefault.variables === x.id}
                            onClick={() => makeDefault.mutate(x.id)}
                          >
                            {t.t("tpl.makeDefault")}
                          </Button>
                        ) : null}
                        {editable ? (
                          <Button
                            variant="quiet"
                            aria-label={t.t("tpl.removeFor", { name })}
                            onClick={() => setRemoving(x)}
                          >
                            {t.t("tpl.remove")}
                          </Button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </TableScroll>
      ) : null}

      <Dialog open={!!copying} title={t.t("tpl.copyTitle")} onClose={() => setCopying(null)}>
        {copying ? <CopyForm source={copying} onClose={() => setCopying(null)} /> : null}
      </Dialog>
      <Dialog
        open={!!removing}
        title={removing ? t.t("tpl.removeFor", { name: templateName(t, removing) }) : ""}
        onClose={() => setRemoving(null)}
      >
        {removing ? <p>{t.t("tpl.removeConfirm", { name: templateName(t, removing) })}</p> : null}
        {remove.error ? <Alert title={errorMessage(t, remove.error)} /> : null}
        <div className="sp-form__actions">
          <Button
            variant="danger"
            busy={remove.isPending}
            onClick={() => removing && remove.mutate(removing.id)}
          >
            {t.t("tpl.remove")}
          </Button>
          <Button variant="quiet" onClick={() => setRemoving(null)}>
            {t.t("common.cancel")}
          </Button>
        </div>
      </Dialog>
    </Section>
  );
}

/** Names the copy, makes it, and opens it for editing. */
export function CopyForm({
  source,
  onClose,
}: {
  source: { id: string; name: string; builtIn?: boolean };
  onClose: () => void;
}) {
  const { api, t } = useApp();
  const toast = useToast();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [name, setName] = useState(t.t("tpl.copyName", { name: templateName(t, source) }));
  const [error, setError] = useState<string | undefined>();
  const copy = useMutation({
    mutationFn: () => api.templates.copy(source.id, name.trim()),
    onSuccess: async (r) => {
      await qc.invalidateQueries({ queryKey: ["templates"] });
      onClose();
      toast.show(t.t("tpl.copied"));
      void navigate(`/settings/templates/${r.template.id}`);
    },
  });
  function submit(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) {
      setError(t.t("errors.required"));
      return;
    }
    setError(undefined);
    copy.mutate();
  }
  return (
    <form className="sp-form" onSubmit={submit} noValidate>
      <p className="sp-muted">{t.t("tpl.copyLead")}</p>
      <TextField
        label={t.t("tpl.name")}
        value={name}
        onChange={(e) => setName(e.target.value)}
        error={error}
        maxLength={200}
      />
      {copy.error ? <Alert title={errorMessage(t, copy.error)} /> : null}
      <div className="sp-form__actions">
        <Button type="submit" variant="primary" busy={copy.isPending}>
          {t.t("tpl.copy")}
        </Button>
        <Button variant="quiet" onClick={onClose}>
          {t.t("common.cancel")}
        </Button>
      </div>
    </form>
  );
}
