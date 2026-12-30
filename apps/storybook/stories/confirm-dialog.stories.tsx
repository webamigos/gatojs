import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { useState } from "react";
import { within } from "storybook/test";
import { Button } from "@/components/ui/button";
import {
  useConfirmDialog,
  type ConfirmQuestion,
} from "@/shared/components/use-confirm-dialog";

function CancelDelivery(question: ConfirmQuestion) {
  const [answer, setAnswer] = useState("No answer yet");
  const { confirm, dialog } = useConfirmDialog();

  async function ask() {
    const confirmed = await confirm(question);
    setAnswer(confirmed ? "Confirmed" : "Cancelled");
  }

  return (
    <div className="flex items-center gap-3">
      <Button variant="outline" onClick={() => void ask()}>
        Cancel the delivery
      </Button>
      <output className="text-sm text-muted-foreground">{answer}</output>
      {dialog}
    </div>
  );
}

const meta = {
  title: "UI/ConfirmDialog",
  component: CancelDelivery,
  args: {
    title: "Cancel this delivery?",
    description: "The courier gets a message at once.",
    action: "Cancel the delivery",
    destructive: false,
  },
} satisfies Meta<typeof CancelDelivery>;

export default meta;
type Story = StoryObj<typeof meta>;

const askQuestion: Story["play"] = async ({
  canvas,
  canvasElement,
  userEvent,
}) => {
  await userEvent.click(canvas.getByRole("button"));
  await within(canvasElement.ownerDocument.body).findByRole("alertdialog");
};

export const Closed: Story = {};
export const Open: Story = { play: askQuestion };
export const Destructive: Story = {
  args: { destructive: true },
  play: askQuestion,
};
