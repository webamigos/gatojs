import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { within } from "storybook/test";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { FormField, FormLabel } from "@/components/ui/form";
import { Input } from "@/components/ui/input";

interface RenameCustomerProps {
  description: string;
  showCloseButton: boolean;
}

function RenameCustomer({ description, showCloseButton }: RenameCustomerProps) {
  return (
    <Dialog>
      <DialogTrigger render={<Button variant="outline" />}>
        Rename the customer
      </DialogTrigger>
      <DialogContent showCloseButton={showCloseButton}>
        <DialogHeader>
          <DialogTitle>Rename the customer</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <FormField>
          <FormLabel htmlFor="customer-name" required>
            Name
          </FormLabel>
          <Input id="customer-name" defaultValue="Blue Harbor Bakery" />
        </FormField>
        <DialogFooter>
          <DialogClose render={<Button variant="outline" />}>
            Cancel
          </DialogClose>
          <Button>Save</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const meta = {
  title: "UI/Dialog",
  component: RenameCustomer,
  args: {
    description: "The new name appears on the next invoice.",
    showCloseButton: true,
  },
  play: async ({ canvas, canvasElement, userEvent }) => {
    await userEvent.click(canvas.getByRole("button"));
    await within(canvasElement.ownerDocument.body).findByRole("dialog");
  },
} satisfies Meta<typeof RenameCustomer>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Open: Story = {};
export const WithoutCloseButton: Story = { args: { showCloseButton: false } };
export const LongText: Story = {
  args: {
    description:
      "The new name appears on the next invoice and in every list. Invoices that you have already sent keep the old name, because a sent document must not change. If the customer needs a corrected document, make a correction in the list of invoices.",
  },
};
