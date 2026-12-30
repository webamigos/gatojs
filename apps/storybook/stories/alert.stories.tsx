import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { InlineAlert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";

const meta = {
  title: "UI/Alert",
  component: InlineAlert,
  decorators: [
    (Story) => (
      <div className="w-96 max-w-full">
        <Story />
      </div>
    ),
  ],
  args: {
    variant: "warning",
    title: "The invoice is due tomorrow",
    description: "Send a reminder to the customer.",
  },
  argTypes: { action: { control: false } },
} satisfies Meta<typeof InlineAlert>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Warning: Story = {};
export const Destructive: Story = {
  args: {
    variant: "destructive",
    title: "The order was not saved",
    description: "Check the fields below and try again.",
  },
};
export const TitleOnly: Story = { args: { description: undefined } };
export const WithAction: Story = {
  args: {
    action: (
      <Button variant="outline" size="sm">
        Send a reminder
      </Button>
    ),
  },
};
export const LongText: Story = {
  args: {
    title:
      "Three of the orders in this delivery have no address, so the courier cannot collect them today",
    description:
      "Open each order, add the street and the postal code, and plan the delivery again. Orders with an address leave the warehouse as planned.",
  },
};
