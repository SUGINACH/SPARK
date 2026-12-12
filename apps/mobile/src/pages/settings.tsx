import { Button } from "@spark/ui";
import { useState } from "react";
import { useNavigate } from "react-router";
import { Screen } from "../app";
import { live, useField } from "../field";

declare const __APP_VERSION__: string;

/** The connection: who the phone is signed in as, when it last read the sheet, and signing out. */
export function SettingsPage() {
  const { t, saved, readAt, reload, reading, signOut, data } = useField();
  const navigate = useNavigate();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!saved) return null;
  return (
    <Screen title={t.t("field.settings.title")}>
      <section className="fa-section">
        <dl className="fa-facts">
          <dt>{t.t("field.settings.user")}</dt>
          <dd>{saved.username}</dd>
          <dt>{t.t("field.settings.role")}</dt>
          <dd>{t.t(`sheets.role.${saved.role}`)}</dd>
          <dt>{t.t("field.settings.sheet")}</dt>
          <dd>
            <bdi dir="ltr" className="fa-url">
              {saved.url}
            </bdi>
          </dd>
          <dt>{t.t("field.settings.readAt")}</dt>
          <dd>{readAt ? t.dateTime(readAt) : t.t("field.neverRead")}</dd>
          <dt>{t.t("field.settings.copy")}</dt>
          <dd>
            {t.t("field.settings.copyCounts", {
              customers: live(data.customers).length,
              projects: live(data.projects).length,
              items: live(data.items).length,
            })}
          </dd>
          <dt>{t.t("field.settings.remembered")}</dt>
          <dd>
            {saved.deviceToken ? t.t("field.settings.rememberedYes") : t.t("field.settings.rememberedNo")}
          </dd>
          <dt>{t.t("field.settings.version")}</dt>
          <dd>
            <bdi dir="ltr">{typeof __APP_VERSION__ === "string" ? __APP_VERSION__ : "-"}</bdi>
          </dd>
        </dl>
        <div className="fa-actions">
          <Button busy={reading} onClick={() => void reload().catch(() => undefined)}>
            {t.t("field.refresh")}
          </Button>
          <Button variant="quiet" onClick={() => setConfirming(true)}>
            {t.t("field.settings.signOut")}
          </Button>
        </div>
        {confirming ? (
          <div className="fa-confirm" role="group" aria-label={t.t("field.settings.signOut")}>
            <p>{t.t("field.settings.confirmSignOut")}</p>
            <div className="fa-actions">
              <Button
                variant="danger"
                busy={busy}
                onClick={() => {
                  setBusy(true);
                  void signOut().finally(() => {
                    setBusy(false);
                    navigate("/connect", { replace: true });
                  });
                }}
              >
                {t.t("field.settings.signOut")}
              </Button>
              <Button variant="quiet" onClick={() => setConfirming(false)}>
                {t.t("common.cancel")}
              </Button>
            </div>
          </div>
        ) : null}
      </section>
    </Screen>
  );
}
