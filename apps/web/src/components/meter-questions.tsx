import { ApiError } from "@spark/api-client";
import type { MeterRoles } from "@spark/domain";
import { Alert, Button } from "@spark/ui";
import { useId, useState, type FormEvent } from "react";
import { useApp } from "../lib/context";

/** The answers to the meter-file reader's questions (V-31, CALC-02): it asks instead of guessing. */
export interface MeterAnswers {
  decimalFormat?: "dot" | "comma";
  productionWithoutExport?: "assumeAllExported" | "assumeAllSelfConsumed";
  meterRoles?: MeterRoles;
}

interface OpenMeter {
  code: string;
  label: string;
  suggestion?: "production";
}

type Question = { kind: "decimal" } | { kind: "production" } | { kind: "meterRoles"; meters: OpenMeter[] };

/** The reader's question in this error, or null when the error is something else. */
export function meterQuestion(error: unknown): Question | null {
  if (!(error instanceof ApiError)) return null;
  if (error.code === "AMBIGUOUS_NUMBER_FORMAT") return { kind: "decimal" };
  if (error.code !== "MISSING_PARAMETER") return null;
  const details = error.details as { needs?: string; meters?: OpenMeter[] } | undefined;
  if (details?.needs === "productionWithoutExport") return { kind: "production" };
  if (details?.needs === "meterRoles" && Array.isArray(details.meters) && details.meters.length > 0)
    return { kind: "meterRoles", meters: details.meters };
  return null;
}

/**
 * Asks the reader's question, if `error` is one, and hands back the answer to merge into the next attempt.
 * Renders nothing for any other error.
 */
export function MeterQuestions({
  error,
  answers,
  onAnswer,
}: {
  error: unknown;
  answers: MeterAnswers;
  onAnswer: (next: MeterAnswers) => void;
}) {
  const { t } = useApp();
  const q = meterQuestion(error);
  if (!q) return null;
  if (q.kind === "decimal") {
    return (
      <Alert tone="warn" title={t.t("analysis.ambiguousTitle")}>
        <p>{t.t("analysis.ambiguousHelp")}</p>
        <div className="sp-cluster">
          <Button variant="secondary" onClick={() => onAnswer({ ...answers, decimalFormat: "comma" })}>
            {t.t("analysis.comma")}
          </Button>
          <Button variant="secondary" onClick={() => onAnswer({ ...answers, decimalFormat: "dot" })}>
            {t.t("analysis.dot")}
          </Button>
        </div>
      </Alert>
    );
  }
  if (q.kind === "production") {
    return (
      <Alert tone="warn" title={t.t("analysis.productionTitle")}>
        <p>{t.t("analysis.productionHelp")}</p>
        <div className="sp-cluster">
          <Button
            variant="secondary"
            onClick={() => onAnswer({ ...answers, productionWithoutExport: "assumeAllExported" })}
          >
            {t.t("analysis.exported")}
          </Button>
          <Button
            variant="secondary"
            onClick={() => onAnswer({ ...answers, productionWithoutExport: "assumeAllSelfConsumed" })}
          >
            {t.t("analysis.selfConsumed")}
          </Button>
        </div>
      </Alert>
    );
  }
  return (
    <MeterRolesForm
      key={q.meters.map((m) => m.code).join("|")}
      meters={q.meters}
      onAnswer={(roles) => onAnswer({ ...answers, meterRoles: { ...answers.meterRoles, ...roles } })}
    />
  );
}

type Role = "production" | "consumption" | "ignore";

function MeterRolesForm({
  meters,
  onAnswer,
}: {
  meters: OpenMeter[];
  onAnswer: (roles: Record<string, Role>) => void;
}) {
  const { t } = useApp();
  const id = useId();
  // the reader's suggestion is chosen to start with; a meter without one waits for the user
  const [roles, setRoles] = useState<Record<string, Role | undefined>>(() =>
    Object.fromEntries(meters.map((m) => [m.code, m.suggestion])),
  );
  const complete = meters.every((m) => roles[m.code] !== undefined);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (complete) onAnswer(roles as Record<string, Role>);
  };
  return (
    <Alert tone="warn" title={t.t("meters.question.title")}>
      <p>{t.t("meters.question.help")}</p>
      <form onSubmit={submit} className="meter-roles">
        {meters.map((m, i) => {
          const options: Role[] =
            m.suggestion === "production"
              ? ["production", "consumption", "ignore"]
              : ["consumption", "production", "ignore"];
          return (
            <fieldset key={m.code} className="settings-group">
              <legend>{t.t("meters.question.meter", { code: m.code })}</legend>
              {m.suggestion === "production" ? (
                <p className="sp-muted">{t.t("meters.question.looksLikeProduction")}</p>
              ) : null}
              {options.map((role) => (
                <label key={role} className="sp-check">
                  <input
                    type="radio"
                    name={`${id}-${i}`}
                    value={role}
                    checked={roles[m.code] === role}
                    onChange={() => setRoles((r) => ({ ...r, [m.code]: role }))}
                  />
                  {t.t(`meters.answer.${role}`)}
                  {m.suggestion === role ? ` (${t.t("meters.question.suggested")})` : ""}
                </label>
              ))}
            </fieldset>
          );
        })}
        <div>
          <Button type="submit" disabled={!complete}>
            {t.t("analysis.continue")}
          </Button>
        </div>
      </form>
    </Alert>
  );
}
