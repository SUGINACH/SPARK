/**
 * The tariff ribbon: today's 24 hours on a clock axis, evening peak hours in magenta, the current hour marked.
 * It answers the question salespeople get all day ("is it expensive now?") and teaches the colour language
 * used by every chart (peak magenta, off-peak slate, production amber).
 */
export interface TariffRibbonProps {
  peakHours: readonly number[];
  currentHour: number | null;
  labels: {
    title: string;
    peak: string;
    offPeak: string;
    nowPeak: string;
    nowOffPeak: string;
    season: string;
    dayNote?: string;
  };
}

export function TariffRibbon({ peakHours, currentHour, labels }: TariffRibbonProps) {
  const peak = new Set(peakHours);
  const nowPeak = currentHour !== null && peak.has(currentHour);
  const range = peakHours.length ? `${Math.min(...peakHours)}:00–${Math.max(...peakHours) + 1}:00` : null;
  return (
    <div className="sp-ribbon" aria-label={labels.title} role="group">
      <div className="sp-ribbon__meta">
        <span className={`sp-ribbon__state${nowPeak ? " sp-ribbon__state--peak" : ""}`}>
          {nowPeak ? labels.nowPeak : labels.nowOffPeak}
        </span>
        <span className="sp-muted">{labels.season}</span>
        {range ? (
          <span className="sp-muted">
            {labels.peak} <bdi className="sp-num">{range}</bdi>
          </span>
        ) : (
          <span className="sp-muted">{labels.dayNote ?? labels.offPeak}</span>
        )}
      </div>
      <div className="sp-ribbon__track" aria-hidden="true">
        {Array.from({ length: 24 }, (_, h) => (
          <span
            key={h}
            className={`sp-ribbon__hour${peak.has(h) ? " sp-ribbon__hour--peak" : ""}${h === currentHour ? " sp-ribbon__hour--now" : ""}`}
            title={`${h}:00 ${peak.has(h) ? labels.peak : labels.offPeak}`}
          />
        ))}
      </div>
      <div className="sp-ribbon__axis" aria-hidden="true">
        <span>00</span>
        <span>06</span>
        <span>12</span>
        <span>18</span>
      </div>
    </div>
  );
}
