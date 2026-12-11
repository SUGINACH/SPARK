import type { StorybookConfig } from "@storybook/react-vite";

/** The design system's catalog (F-01): every component in Hebrew right to left and in English left to right. */
const config: StorybookConfig = {
  framework: "@storybook/react-vite",
  stories: ["../stories/*.stories.tsx"],
  addons: ["@storybook/addon-a11y"],
  // nothing about who runs it leaves the machine
  core: { disableTelemetry: true, disableWhatsNewNotifications: true },
  // the catalog is a tool for the team, never shipped: its own bundle may be large
  viteFinal: (config) => ({ ...config, build: { ...config.build, chunkSizeWarningLimit: 2_000 } }),
};

export default config;
