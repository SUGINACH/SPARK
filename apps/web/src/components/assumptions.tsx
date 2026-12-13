import type { MessageKey } from "@spark/i18n";
import { Alert } from "@spark/ui";
import { useApp } from "../lib/context";

export interface AssumptionItem {
  code: string;
  params?: Record<string, string | number> | undefined;
}

/** The assumptions behind a calculation in words, and its warnings (designs, sizing runs). */
export function AssumptionList({
  assumptions,
  warnings,
}: {
  assumptions: readonly AssumptionItem[];
  warnings: readonly { code: string; message: string; params?: Record<string, string> }[];
}) {
  const { t } = useApp();
  return (
    <>
      <ul className="plain-list">
        {assumptions.map((a) => (
          <li key={a.code}>
            {t.t(`assumption.${a.code}` as MessageKey, {
              ...a.params,
              ...(typeof a.params?.from === "string" ? { from: t.date(`${a.params.from}T12:00:00Z`) } : {}),
              ...(typeof a.params?.to === "string" ? { to: t.date(`${a.params.to}T12:00:00Z`) } : {}),
              ...(a.params?.propertyType
                ? { propertyType: t.t(`propertyType.${a.params.propertyType}` as MessageKey) }
                : {}),
              ...(a.params?.kind ? { kind: t.t(`wizard.property.${a.params.kind}` as MessageKey) } : {}),
              ...(a.params?.timing ? { timing: t.t(`wizard.timing.${a.params.timing}` as MessageKey) } : {}),
              ...(a.params?.roofType
                ? { roofType: t.t(`wizard.roof.${a.params.roofType}` as MessageKey) }
                : {}),
              ...(a.params?.shading
                ? { shading: t.t(`wizard.shading.${a.params.shading}` as MessageKey) }
                : {}),
              ...(a.params?.model ? { model: t.t(`metering.${a.params.model}` as MessageKey) } : {}),
            })}
          </li>
        ))}
      </ul>
      {warnings.length > 0 ? (
        <Alert tone="warn" title={t.t("designs.warnings")}>
          <ul className="plain-list">
            {warnings.map((w, i) => (
              <li key={`${w.code}-${i}`}>
                {t.t(`warning.${w.code}` as MessageKey) === `warning.${w.code}`
                  ? w.message
                  : t.t(`warning.${w.code}` as MessageKey, w.params ?? {})}
              </li>
            ))}
          </ul>
        </Alert>
      ) : null}
    </>
  );
}
