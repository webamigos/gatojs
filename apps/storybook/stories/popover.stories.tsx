import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { within } from "storybook/test";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/popover";

interface DeliveryDetailsProps {
  description: string;
}

function DeliveryDetails({ description }: DeliveryDetailsProps) {
  return (
    <Popover>
      <PopoverTrigger render={<Button variant="outline" />}>
        Delivery
      </PopoverTrigger>
      <PopoverContent>
        <PopoverHeader>
          <PopoverTitle>Planned for Thursday</PopoverTitle>
          <PopoverDescription>{description}</PopoverDescription>
        </PopoverHeader>
        <Button size="sm" variant="outline">
          Change the day
        </Button>
      </PopoverContent>
    </Popover>
  );
}

const meta = {
  title: "UI/Popover",
  component: DeliveryDetails,
  args: { description: "Between 8 and 12, two parcels." },
  play: async ({ canvas, canvasElement, userEvent }) => {
    await userEvent.click(canvas.getByRole("button"));
    await within(canvasElement.ownerDocument.body).findByRole("dialog");
  },
} satisfies Meta<typeof DeliveryDetails>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Open: Story = {};
export const LongText: Story = {
  args: {
    description:
      "Between 8 and 12, two parcels and one pallet. The driver calls half an hour earlier, because the gate of the warehouse is closed in the morning.",
  },
};
