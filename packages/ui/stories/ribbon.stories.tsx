import type { Meta, StoryObj } from "@storybook/react-vite";
import { TariffRibbon } from "../src/index";
import { say, type StoryGlobals } from "./text";

/**
 * The tariff ribbon: today's hours with the evening peak, and whether it is peak now. The peak hours here are
 * an example, not the current tariff; the app takes them from the regulation pack.
 */
const meta = { title: "Tariff ribbon" } satisfies Meta;
export default meta;
type Story = StoryObj;

const labels = (ctx: StoryGlobals) => {
  const s = say(ctx);
  return {
    title: s("תעריף תעו״ז היום", "Today's time-of-use tariff"),
    peak: s("פסגה", "Peak"),
    offPeak: s("שפל", "Off-peak"),
    nowPeak: s("עכשיו שעת פסגה", "Peak now"),
    nowOffPeak: s("עכשיו שעת שפל", "Off-peak now"),
    season: s("חורף", "Winter"),
  };
};

export const PeakNow: Story = {
  render: (_, ctx) => <TariffRibbon peakHours={[17, 18, 19, 20, 21]} currentHour={19} labels={labels(ctx)} />,
};

export const OffPeakNow: Story = {
  render: (_, ctx) => <TariffRibbon peakHours={[17, 18, 19, 20, 21]} currentHour={10} labels={labels(ctx)} />,
};

/** A day without peak hours, with the reason in place of the peak range. */
export const NoPeakToday: Story = {
  render: (_, ctx) => (
    <TariffRibbon
      peakHours={[]}
      currentHour={12}
      labels={{ ...labels(ctx), dayNote: say(ctx)("היום אין שעות פסגה", "No peak hours today") }}
    />
  ),
};
