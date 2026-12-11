import type { FileDto } from "@spark/api-client";
import { SelectField } from "@spark/ui";
import { useQuery } from "@tanstack/react-query";
import { useApp } from "../lib/context";

export const isWeatherFile = (f: FileDto) => f.name.toLowerCase().endsWith(".epw");

/**
 * Where a design's production comes from (E-09): the company's yield with its seasonal shape, or an EPW
 * weather file of the project, with what that file gives on the site.
 */
export function ProductionSource({
  files,
  value,
  onChange,
  companyYield,
}: {
  files: FileDto[];
  value: string;
  onChange: (fileId: string) => void;
  companyYield: number | null;
}) {
  const { api, t } = useApp();
  const weatherFiles = files.filter(isWeatherFile);
  const summary = useQuery({
    queryKey: ["weather", value],
    queryFn: () => api.files.weather(value),
    enabled: !!value,
    staleTime: 60_000,
  });
  if (weatherFiles.length === 0) return <p className="sp-muted">{t.t("designs.production.hint")}</p>;
  return (
    <div>
      <SelectField
        label={t.t("designs.production")}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        options={[
          {
            value: "",
            label: t.t("designs.production.company", {
              kwh: companyYield === null ? "—" : t.number(companyYield),
            }),
          },
          ...weatherFiles.map((f) => ({
            value: f.id,
            label: t.t("designs.production.file", { name: f.name }),
          })),
        ]}
      />
      {value && summary.data ? (
        <p className="sp-muted" aria-live="polite">
          {t.t("designs.production.summary", {
            place: summary.data.place,
            kwh: t.number(summary.data.kwhPerKwp),
            tilt: String(summary.data.tiltDeg),
            azimuth: String(summary.data.azimuthDeg),
          })}{" "}
          {t.t(
            summary.data.orientation === "site"
              ? "designs.production.siteOrientation"
              : "designs.production.defaultOrientation",
          )}
        </p>
      ) : null}
    </div>
  );
}
