import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { within } from "storybook/test";
import { Trash2 } from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogMedia,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";

interface DeleteOrderProps {
  size: "default" | "sm";
  title: string;
  description: string;
  withIcon: boolean;
}

function DeleteOrder({ size, title, description, withIcon }: DeleteOrderProps) {
  return (
    <AlertDialog>
      <AlertDialogTrigger render={<Button variant="outline" />}>
        Delete the order
      </AlertDialogTrigger>
      <AlertDialogContent size={size}>
        <AlertDialogHeader>
          {withIcon && (
            <AlertDialogMedia>
              <Trash2 aria-hidden="true" />
            </AlertDialogMedia>
          )}
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Keep it</AlertDialogCancel>
          <AlertDialogAction variant="destructive">Delete</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

const meta = {
  title: "UI/AlertDialog",
  component: DeleteOrder,
  args: {
    size: "default",
    title: "Delete this order?",
    description: "The order and its notes disappear for everyone.",
    withIcon: false,
  },
  argTypes: { size: { control: "select", options: ["default", "sm"] } },
  play: async ({ canvas, canvasElement, userEvent }) => {
    await userEvent.click(canvas.getByRole("button"));
    await within(canvasElement.ownerDocument.body).findByRole("alertdialog");
  },
} satisfies Meta<typeof DeleteOrder>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Open: Story = {};
export const Small: Story = { args: { size: "sm" } };
export const WithIcon: Story = { args: { withIcon: true } };
export const LongText: Story = {
  args: {
    title: "Delete this order together with its deliveries and all its notes?",
    description:
      "The order has two planned deliveries and seven notes. All of them disappear for everyone in the organization, and the warehouse no longer sees the reserved goods. You cannot undo this.",
  },
};
