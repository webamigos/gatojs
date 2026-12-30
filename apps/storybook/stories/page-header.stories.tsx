import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/shared/components/page-header";

const meta = {
  title: "Layout/PageHeader",
  component: PageHeader,
  parameters: { layout: "padded" },
  args: {
    title: "Orders",
    description: "All orders of your organization.",
  },
  argTypes: {
    title: { control: "text" },
    description: { control: "text" },
    actions: { control: false },
  },
} satisfies Meta<typeof PageHeader>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const TitleOnly: Story = { args: { description: undefined } };
export const WithActions: Story = {
  args: {
    actions: (
      <>
        <Button variant="outline">Export</Button>
        <Button>
          <Plus data-icon="inline-start" aria-hidden="true" />
          Add an order
        </Button>
      </>
    ),
  },
};
export const LongText: Story = {
  args: {
    ...WithActions.args,
    title: "Orders that wait for a delivery from the northern warehouse",
    description:
      "The list has the orders of the last thirty days. Older orders are in the archive, and an order without an address is on the list of orders to correct.",
  },
};
