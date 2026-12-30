import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { useState } from "react";
import { within } from "storybook/test";
import { Toaster } from "@/components/ui/sonner";
import { ArchiveButton } from "@/shared/components/archive/archive-button";
import { RestoreButton } from "@/shared/components/archive/restore-button";

interface OrderArchiveProps {
  archived: boolean;
  reason?: "required" | "optional";
}

function OrderArchive({ archived, reason }: OrderArchiveProps) {
  const [isArchived, setIsArchived] = useState(archived);
  const record = {
    recordId: "order-1042",
    recordLabel: "1042",
    action: async () => ({ success: true, data: { recordId: "order-1042" } }),
    onChanged: () => setIsArchived((current) => !current),
  };
  return (
    <>
      {isArchived ? (
        <RestoreButton {...record} />
      ) : (
        <ArchiveButton {...record} reason={reason} />
      )}
      <Toaster />
    </>
  );
}

const meta = {
  title: "Lists/ArchiveButtons",
  component: OrderArchive,
  args: { archived: false },
  argTypes: {
    reason: { control: "select", options: [undefined, "optional", "required"] },
  },
} satisfies Meta<typeof OrderArchive>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Archive: Story = {};
export const Restore: Story = { args: { archived: true } };
export const Question: Story = {
  play: async ({ canvas, canvasElement, userEvent }) => {
    await userEvent.click(canvas.getByRole("button"));
    await within(canvasElement.ownerDocument.body).findByRole("alertdialog");
  },
};
export const QuestionWithReason: Story = {
  args: { reason: "required" },
  play: async ({ canvas, canvasElement, userEvent }) => {
    await userEvent.click(canvas.getByRole("button"));
    const page = within(canvasElement.ownerDocument.body);
    const dialog = within(await page.findByRole("dialog"));
    await userEvent.click(
      dialog.getByRole("button", { name: /^(Archive|Archiwizuj)$/ }),
    );
  },
};
