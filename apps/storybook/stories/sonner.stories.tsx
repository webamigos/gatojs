import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, waitFor } from "storybook/test";
import { Toaster } from "@/components/ui/sonner";
import { RestoreButton } from "@/shared/components/archive/restore-button";

interface SavedToastProps {
  recordId: string;
  error?: string;
}

function SavedToast({ recordId, error }: SavedToastProps) {
  return (
    <>
      <RestoreButton
        recordId={recordId}
        action={async () =>
          error === undefined
            ? { success: true, data: { recordId } }
            : { success: false, error }
        }
      />
      <Toaster duration={Infinity} />
    </>
  );
}

const meta = {
  title: "UI/Sonner",
  component: SavedToast,
  args: { recordId: "order-1042" },
  play: async ({ canvas, canvasElement, userEvent }) => {
    await userEvent.click(canvas.getByRole("button"));
    const page = canvasElement.ownerDocument;
    await waitFor(() =>
      expect(page.querySelector("[data-sonner-toast]")).not.toBeNull(),
    );
  },
} satisfies Meta<typeof SavedToast>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Success: Story = {};
export const Failure: Story = {
  args: { error: "Someone else has changed this order" },
};
export const LongText: Story = {
  args: {
    error:
      "The order was not restored, because its customer is in the archive. Restore the customer first and try again.",
  },
};
