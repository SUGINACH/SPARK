import type { InvitationDto, TeamMember } from "@spark/api-client";
import { InvitationInput, Role } from "@spark/domain";
import { isolate, type MessageKey } from "@spark/i18n";
import {
  Alert,
  Badge,
  Button,
  Checkbox,
  Dialog,
  Loading,
  Section,
  SelectField,
  TableScroll,
  TextField,
  useToast,
} from "@spark/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { errorMessage, useApp } from "../lib/context";

const STATUS_TONE = { open: "neutral", accepted: "ok", revoked: "warn", expired: "warn" } as const;

/** The company's team (IAM-06), for owners and admins: roles, deactivation, hand-over and invitations. */
export function TeamSection({ isOwner }: { isOwner: boolean }) {
  const { api, t } = useApp();
  const toast = useToast();
  const qc = useQueryClient();
  const team = useQuery({ queryKey: ["team"], queryFn: api.team.get });
  const [inviting, setInviting] = useState(false);
  const [editing, setEditing] = useState<TeamMember | null>(null);
  const [disabling, setDisabling] = useState<TeamMember | null>(null);
  const [moving, setMoving] = useState<TeamMember | null>(null);
  const refresh = async () => {
    await qc.invalidateQueries({ queryKey: ["team"] });
    await qc.invalidateQueries({ queryKey: ["members"] });
  };
  const toggle = useMutation({
    mutationFn: ({ userId, active }: { userId: string; active: boolean }) =>
      api.team.update(userId, { active }),
    onSuccess: async (r) => {
      await refresh();
      setDisabling(null);
      toast.show(r.active ? t.t("team.enabled") : t.t("team.disabled"));
    },
  });
  const revoke = useMutation({
    mutationFn: (id: string) => api.team.revoke(id),
    onSuccess: async () => {
      await refresh();
      toast.show(t.t("team.revoked"));
    },
  });

  const name = (m: { displayName: string | null; email: string }) => m.displayName ?? m.email;
  const roles = (rs: Role[]) => rs.map((r) => t.t(`role.${r}` as MessageKey)).join(", ");
  // an admin may not touch an owner (the server says so too)
  const canTouch = (m: TeamMember) => isOwner || !m.roles.includes("owner");
  const members = team.data?.members ?? [];
  const invitations = (team.data?.invitations ?? []).filter((i) => i.status === "open");

  return (
    <Section
      title={t.t("team.title")}
      action={
        <Button variant="secondary" onClick={() => setInviting(true)}>
          {t.t("team.invite")}
        </Button>
      }
    >
      <p className="sp-muted" style={{ marginBlockEnd: "var(--sp-space-4)" }}>
        {t.t("team.help")}
      </p>
      {team.isLoading ? <Loading label={t.t("common.loading")} /> : null}
      {team.error ? <Alert title={errorMessage(t, team.error)} /> : null}
      {toggle.error ? <Alert title={errorMessage(t, toggle.error)} /> : null}
      {members.length > 0 ? (
        <TableScroll label={t.t("common.table", { name: t.t("team.title") })}>
          <table className="sp-table">
            <thead>
              <tr>
                <th scope="col">{t.t("team.member")}</th>
                <th scope="col">{t.t("team.roles")}</th>
                <th scope="col">{t.t("team.status")}</th>
                <th scope="col" className="sp-num">
                  {t.t("team.projects")}
                </th>
                <th scope="col">{t.t("team.actions")}</th>
              </tr>
            </thead>
            <tbody>
              {members.map((m) => (
                <tr key={m.userId}>
                  <th scope="row">
                    {name(m)} {m.self ? <span className="sp-muted">{t.t("team.you")}</span> : null}
                    {m.displayName ? (
                      <div className="sp-muted">
                        <bdi dir="ltr">{m.email}</bdi>
                      </div>
                    ) : null}
                  </th>
                  <td>{roles(m.roles)}</td>
                  <td>
                    <Badge tone={m.active ? "ok" : "warn"}>
                      {m.active ? t.t("team.active") : t.t("team.inactive")}
                    </Badge>
                  </td>
                  <td className="sp-num">{t.number(m.projects)}</td>
                  <td>
                    {canTouch(m) ? (
                      <div className="sp-cluster">
                        <Button variant="quiet" onClick={() => setEditing(m)}>
                          {t.t("team.editRoles")}
                        </Button>
                        {m.self ? null : m.active ? (
                          <Button variant="quiet" onClick={() => setDisabling(m)}>
                            {t.t("team.disable")}
                          </Button>
                        ) : (
                          <Button
                            variant="quiet"
                            busy={toggle.isPending && toggle.variables?.userId === m.userId}
                            onClick={() => toggle.mutate({ userId: m.userId, active: true })}
                          >
                            {t.t("team.enable")}
                          </Button>
                        )}
                        {m.projects > 0 && !m.self ? (
                          <Button variant="quiet" onClick={() => setMoving(m)}>
                            {t.t("team.transfer")}
                          </Button>
                        ) : null}
                      </div>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
      ) : null}

      <h3 style={{ marginBlock: "var(--sp-space-5) var(--sp-space-3)" }}>{t.t("team.invitations")}</h3>
      {invitations.length === 0 ? <p className="sp-muted">{t.t("team.noInvitations")}</p> : null}
      {invitations.length > 0 ? (
        <TableScroll label={t.t("common.table", { name: t.t("team.invitations") })}>
          <table className="sp-table">
            <thead>
              <tr>
                <th scope="col">{t.t("team.email")}</th>
                <th scope="col">{t.t("team.roles")}</th>
                <th scope="col">{t.t("team.status")}</th>
                <th scope="col">{t.t("team.expires")}</th>
                <th scope="col">{t.t("team.actions")}</th>
              </tr>
            </thead>
            <tbody>
              {invitations.map((i: InvitationDto) => (
                <tr key={i.id}>
                  <th scope="row">
                    <bdi dir="ltr">{i.email}</bdi>
                  </th>
                  <td>{roles(i.roles)}</td>
                  <td>
                    <Badge tone={STATUS_TONE[i.status]}>{t.t(`team.inviteStatus.${i.status}`)}</Badge>
                  </td>
                  <td>{t.date(i.expiresAt)}</td>
                  <td>
                    {isOwner || !i.roles.includes("owner") ? (
                      <Button
                        variant="quiet"
                        busy={revoke.isPending && revoke.variables === i.id}
                        onClick={() => revoke.mutate(i.id)}
                      >
                        {t.t("team.revoke")}
                      </Button>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
      ) : null}
      {revoke.error ? <Alert title={errorMessage(t, revoke.error)} /> : null}

      <Dialog open={inviting} title={t.t("team.invite")} onClose={() => setInviting(false)}>
        <InviteForm isOwner={isOwner} onDone={refresh} onClose={() => setInviting(false)} />
      </Dialog>
      <Dialog
        open={!!editing}
        title={editing ? t.t("team.editRolesFor", { name: name(editing) }) : ""}
        onClose={() => setEditing(null)}
      >
        {editing ? (
          <RolesForm
            member={editing}
            isOwner={isOwner}
            onDone={async () => {
              await refresh();
              setEditing(null);
              toast.show(t.t("team.rolesSaved"));
            }}
            onClose={() => setEditing(null)}
          />
        ) : null}
      </Dialog>
      <Dialog
        open={!!disabling}
        title={disabling ? t.t("team.disableTitle", { name: name(disabling) }) : ""}
        onClose={() => setDisabling(null)}
      >
        <p>{t.t("team.disableConfirm")}</p>
        {toggle.error ? <Alert title={errorMessage(t, toggle.error)} /> : null}
        <div className="sp-form__actions">
          <Button
            variant="danger"
            busy={toggle.isPending}
            onClick={() => disabling && toggle.mutate({ userId: disabling.userId, active: false })}
          >
            {t.t("team.disable")}
          </Button>
          <Button variant="quiet" onClick={() => setDisabling(null)}>
            {t.t("common.cancel")}
          </Button>
        </div>
      </Dialog>
      <Dialog
        open={!!moving}
        title={moving ? t.t("team.transferTitle", { name: name(moving) }) : ""}
        onClose={() => setMoving(null)}
      >
        {moving ? (
          <TransferForm
            from={moving}
            options={members.filter((m) => m.active && m.userId !== moving.userId)}
            onDone={async () => {
              await refresh();
              setMoving(null);
              toast.show(t.t("team.transferDone"));
            }}
            onClose={() => setMoving(null)}
          />
        ) : null}
      </Dialog>
    </Section>
  );
}

function RoleChoices({
  value,
  onChange,
  isOwner,
}: {
  value: Role[];
  onChange: (roles: Role[]) => void;
  isOwner: boolean;
}) {
  const { t } = useApp();
  return (
    <fieldset className="settings-group">
      <legend>{t.t("team.roles")}</legend>
      <p className="sp-muted">{t.t("team.rolesHint")}</p>
      {Role.options.map((r) => (
        <Checkbox
          key={r}
          label={t.t(`role.${r}` as MessageKey)}
          checked={value.includes(r)}
          // only an owner may make someone an owner
          disabled={r === "owner" && !isOwner}
          onChange={(e) => onChange(e.target.checked ? [...value, r] : value.filter((x) => x !== r))}
        />
      ))}
    </fieldset>
  );
}

function InviteForm({
  isOwner,
  onDone,
  onClose,
}: {
  isOwner: boolean;
  onDone: () => Promise<void>;
  onClose: () => void;
}) {
  const { api, t } = useApp();
  const [email, setEmail] = useState("");
  const [roles, setRoles] = useState<Role[]>(["sales"]);
  const [error, setError] = useState<string | null>(null);
  const [link, setLink] = useState<{ url: string; email: string; emailed: boolean } | null>(null);
  const mail = useQuery({ queryKey: ["email-status"], queryFn: api.email.status, staleTime: 300_000 });
  const [sendEmail, setSendEmail] = useState(true);
  const create = useMutation({
    mutationFn: () =>
      api.team.invite({ email, roles, ...(mail.data?.enabled && sendEmail ? { sendEmail: true } : {}) }),
    onSuccess: async (r) => {
      setLink({
        url: `${window.location.origin}/invite/${r.token}`,
        email: r.invitation.email,
        emailed: !!r.emailed,
      });
      await onDone();
    },
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    const parsed = InvitationInput.safeParse({ email, roles });
    if (!parsed.success) {
      const bad = parsed.error.issues[0]?.path[0];
      setError(bad === "roles" ? t.t("team.chooseRole") : t.t("errors.email"));
      return;
    }
    setError(null);
    create.mutate();
  }

  if (link) {
    return (
      <div className="share-box" role="status">
        <p>{t.t(link.emailed ? "team.inviteEmailed" : "team.inviteReady", { email: isolate(link.email) })}</p>
        <div className="sp-cluster">
          <bdi dir="ltr" className="share-url">
            {link.url}
          </bdi>
          <Button
            variant="secondary"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(link.url);
              } catch {
                /* clipboard unavailable: the link stays on screen to copy by hand */
              }
            }}
          >
            {t.t("proposals.copy")}
          </Button>
          <a
            className="sp-button sp-button--secondary"
            href={`https://wa.me/?text=${encodeURIComponent(t.t("team.whatsappText", { url: link.url }))}`}
            target="_blank"
            rel="noopener noreferrer"
          >
            {t.t("proposals.whatsapp")}
          </a>
        </div>
        <div className="sp-form__actions">
          <Button variant="primary" onClick={onClose}>
            {t.t("common.close")}
          </Button>
        </div>
      </div>
    );
  }
  return (
    <form className="sp-form" onSubmit={submit} noValidate>
      <p className="sp-muted">{t.t("team.inviteHelp")}</p>
      <TextField
        label={t.t("team.email")}
        type="email"
        dir="ltr"
        autoComplete="off"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        error={error === t.t("errors.email") ? error : undefined}
        required
      />
      <RoleChoices value={roles} onChange={setRoles} isOwner={isOwner} />
      {mail.data?.enabled ? (
        <Checkbox
          label={t.t("team.inviteByEmail")}
          checked={sendEmail}
          onChange={(e) => setSendEmail(e.target.checked)}
        />
      ) : null}
      {error && error !== t.t("errors.email") ? <Alert title={error} /> : null}
      {create.error ? <Alert title={errorMessage(t, create.error)} /> : null}
      <div className="sp-form__actions">
        <Button type="submit" variant="primary" busy={create.isPending}>
          {t.t("team.inviteSend")}
        </Button>
        <Button variant="quiet" onClick={onClose}>
          {t.t("common.cancel")}
        </Button>
      </div>
    </form>
  );
}

function RolesForm({
  member,
  isOwner,
  onDone,
  onClose,
}: {
  member: TeamMember;
  isOwner: boolean;
  onDone: () => Promise<void>;
  onClose: () => void;
}) {
  const { api, t } = useApp();
  const [roles, setRoles] = useState<Role[]>(member.roles);
  const save = useMutation({
    mutationFn: () => api.team.update(member.userId, { roles }),
    onSuccess: onDone,
  });
  return (
    <form
      className="sp-form"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        if (roles.length > 0) save.mutate();
      }}
    >
      <RoleChoices value={roles} onChange={setRoles} isOwner={isOwner} />
      {roles.length === 0 ? <Alert tone="warn" title={t.t("team.chooseRole")} /> : null}
      {save.error ? <Alert title={errorMessage(t, save.error)} /> : null}
      <div className="sp-form__actions">
        <Button type="submit" variant="primary" busy={save.isPending} disabled={roles.length === 0}>
          {t.t("common.save")}
        </Button>
        <Button variant="quiet" onClick={onClose}>
          {t.t("common.cancel")}
        </Button>
      </div>
    </form>
  );
}

function TransferForm({
  from,
  options,
  onDone,
  onClose,
}: {
  from: TeamMember;
  options: TeamMember[];
  onDone: () => Promise<void>;
  onClose: () => void;
}) {
  const { api, t } = useApp();
  const [to, setTo] = useState(options[0]?.userId ?? "");
  const move = useMutation({ mutationFn: () => api.team.transfer(from.userId, to), onSuccess: onDone });
  return (
    <form
      className="sp-form"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        if (to) move.mutate();
      }}
    >
      <SelectField
        label={t.t("team.transferTo")}
        value={to}
        onChange={(e) => setTo(e.target.value)}
        options={options.map((m) => ({ value: m.userId, label: m.displayName ?? m.email }))}
      />
      {move.error ? <Alert title={errorMessage(t, move.error)} /> : null}
      <div className="sp-form__actions">
        <Button type="submit" variant="primary" busy={move.isPending} disabled={!to}>
          {t.t("team.transfer")}
        </Button>
        <Button variant="quiet" onClick={onClose}>
          {t.t("common.cancel")}
        </Button>
      </div>
    </form>
  );
}
