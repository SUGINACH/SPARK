import type { LoadEstimateData } from "@spark/domain";
import {
  profileFromBills,
  profileFromInventory,
  propertyType,
  type Device,
  type EngineWarning,
  type HourContext,
  type HourlySeries,
} from "@spark/engine";

/** The hourly consumption an estimate describes, on the context's grid (DAT-05, DAT-06). */
export function estimateSeries(
  ctx: HourContext,
  data: LoadEstimateData,
  location?: { lat: number; lon: number },
): { series: HourlySeries; warnings: EngineWarning[] } {
  if (data.kind === "inventory") {
    const devices: Device[] = data.devices.map((d) => ({
      name: d.name,
      ...(d.watts !== undefined ? { watts: d.watts } : {}),
      ...(d.horsepower !== undefined ? { horsepower: d.horsepower } : {}),
      quantity: d.quantity,
      dutyFactor: d.dutyFactor,
      schedule: {
        days: d.schedule.days,
        fromHour: d.schedule.fromHour,
        toHour: d.schedule.toHour,
        ...(d.schedule.months ? { months: d.schedule.months } : {}),
        ...(d.schedule.hebrewRanges ? { hebrewRanges: d.schedule.hebrewRanges } : {}),
        offOnHolyDays: d.schedule.offOnHolyDays,
      },
    }));
    return { series: profileFromInventory(ctx, devices, data.diversity), warnings: [] };
  }
  const r = profileFromBills(
    ctx,
    data.periods,
    propertyType(data.propertyType),
    location ? { location } : {},
  );
  return { series: r.series, warnings: r.warnings };
}

/** What the comparison shows of a source (E-07): totals by month and the average day. */
export interface SourceShape {
  /** kWh of each calendar month; null where the source has no reading in that month. */
  monthlyKwh: (number | null)[];
  /** Average kWh in each hour of a weekday (Sunday–Thursday) and of a Saturday. */
  weekdayHourly: number[];
  saturdayHourly: number[];
  /** Sum of the hours with a value. */
  kwh: number;
  /** Share of the grid's hours with a value. */
  coverage: number;
}

export function sourceShape(ctx: HourContext, series: HourlySeries): SourceShape {
  const month = new Array<number>(13).fill(0);
  const monthSeen = new Array<boolean>(13).fill(false);
  const wd = new Array<number>(24).fill(0);
  const wdN = new Array<number>(24).fill(0);
  const sat = new Array<number>(24).fill(0);
  const satN = new Array<number>(24).fill(0);
  let kwh = 0;
  let finite = 0;
  for (let i = 0; i < ctx.grid.length; i++) {
    const v = series.values[i]!;
    if (!Number.isFinite(v)) continue;
    finite++;
    kwh += v;
    const m = ctx.month[i]!;
    month[m]! += v;
    monthSeen[m] = true;
    const h = ctx.hour[i]!;
    const d = ctx.weekday[i]!;
    if (d <= 4) {
      wd[h]! += v;
      wdN[h]!++;
    } else if (d === 6) {
      sat[h]! += v;
      satN[h]!++;
    }
  }
  const round = (v: number) => Math.round(v * 1000) / 1000;
  return {
    monthlyKwh: month.slice(1).map((v, k) => (monthSeen[k + 1] ? round(v) : null)),
    weekdayHourly: wd.map((v, h) => round(wdN[h]! ? v / wdN[h]! : 0)),
    saturdayHourly: sat.map((v, h) => round(satN[h]! ? v / satN[h]! : 0)),
    kwh: round(kwh),
    coverage: ctx.grid.length ? finite / ctx.grid.length : 0,
  };
}
