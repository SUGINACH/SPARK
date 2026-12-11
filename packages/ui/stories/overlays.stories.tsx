import type { Meta, StoryObj } from "@storybook/react-vite";
import { useEffect, useState } from "react";
import { Button, Dialog, TextField, ToastProvider, useToast } from "../src/index";
import { say } from "./text";

const meta = { title: "Overlays" } satisfies Meta;
export default meta;
type Story = StoryObj;

/** Opens on load. Esc or the close button closes it; the page behind it is inert while it is open. */
export const DialogOpen: Story = {
  render: function Render(_, ctx) {
    const s = say(ctx);
    const [open, setOpen] = useState(true);
    return (
      <>
        <Button onClick={() => setOpen(true)}>{s("הצעה חדשה", "New proposal")}</Button>
        <Dialog open={open} title={s("הצעה חדשה", "New proposal")} onClose={() => setOpen(false)}>
          <div className="sp-stack">
            <TextField
              label={s("כותרת", "Title")}
              defaultValue={s("מערכת לגג המפעל", "A system for the factory roof")}
            />
            <div className="sp-cluster">
              <Button variant="primary" onClick={() => setOpen(false)}>
                {s("יצירה", "Create")}
              </Button>
              <Button onClick={() => setOpen(false)}>{s("ביטול", "Cancel")}</Button>
            </div>
          </div>
        </Dialog>
      </>
    );
  },
};

function ShowsToast({ message, again }: { message: string; again: string }) {
  const toast = useToast();
  useEffect(() => toast.show(message), [toast, message]);
  return <Button onClick={() => toast.show(message)}>{again}</Button>;
}

/** A short confirmation, read out politely by screen readers; it goes away after 4 seconds. */
export const Toast: Story = {
  render: (_, ctx) => {
    const s = say(ctx);
    return (
      <ToastProvider>
        <ShowsToast message={s("נשמר", "Saved")} again={s("שוב", "Again")} />
      </ToastProvider>
    );
  },
};
