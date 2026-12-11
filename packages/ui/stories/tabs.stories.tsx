import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { Tabs } from "../src/index";
import { say } from "./text";

const meta = { title: "Tabs" } satisfies Meta;
export default meta;
type Story = StoryObj;

/** The arrow keys move in reading order (right to left in Hebrew), Home and End go to the ends. */
export const ProjectTabs: Story = {
  render: function Render(_, ctx) {
    const s = say(ctx);
    const items = [
      { id: "activity", label: s("פעילות", "Activity") },
      { id: "data", label: s("נתונים", "Data") },
      { id: "sizing", label: s("תכנון", "Design") },
      { id: "proposals", label: s("הצעות", "Proposals") },
    ];
    const [selected, setSelected] = useState("data");
    const text: Record<string, string> = {
      activity: s("שיחה עם הלקוח ביום ראשון.", "A call with the customer on Sunday."),
      data: s("קובץ מונה של 13 חודשים.", "A 13-month meter file."),
      sizing: s("שני תכנונים.", "Two designs."),
      proposals: s("עוד אין הצעות.", "No proposals yet."),
    };
    return (
      <Tabs label={s("הפרויקט", "The project")} items={items} selected={selected} onSelect={setSelected}>
        <p>{text[selected]}</p>
      </Tabs>
    );
  },
};
