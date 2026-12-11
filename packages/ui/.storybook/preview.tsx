import type { Decorator, Preview } from "@storybook/react-vite";
import "../src/styles.css";

/** A company's brand colour, as a company would set it (contrast-checked like the settings screen does). */
export const BRAND_ACCENT = "#7a1f3d";

/**
 * Sets the page as the app does: Hebrew right to left by default, English left to right from the toolbar,
 * and the accent colour a company can choose. Set before the story renders, so the first frame is right.
 */
const withPage: Decorator = (Story, context) => {
  const ltr = context.globals.dir === "ltr";
  const root = document.documentElement;
  root.dir = ltr ? "ltr" : "rtl";
  root.lang = ltr ? "en" : "he";
  if (context.globals.accent === "brand") root.style.setProperty("--sp-accent", BRAND_ACCENT);
  else root.style.removeProperty("--sp-accent");
  return <Story />;
};

const preview: Preview = {
  decorators: [withPage],
  globalTypes: {
    dir: {
      description: "Direction and language",
      toolbar: {
        icon: "transfer",
        title: "Direction",
        dynamicTitle: true,
        items: [
          { value: "rtl", title: "עברית, מימין לשמאל" },
          { value: "ltr", title: "English, left to right" },
        ],
      },
    },
    accent: {
      description: "The company's accent colour",
      toolbar: {
        icon: "paintbrush",
        title: "Accent",
        dynamicTitle: true,
        items: [
          { value: "default", title: "Default accent" },
          { value: "brand", title: "A company's brand colour" },
        ],
      },
    },
  },
  initialGlobals: { dir: "rtl", accent: "default" },
  parameters: {
    layout: "padded",
    // WCAG 2.1 AA, as in the app's browser tests
    a11y: { options: { runOnly: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] } },
  },
};

export default preview;
