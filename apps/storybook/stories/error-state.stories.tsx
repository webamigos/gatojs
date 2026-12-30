import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/error-state";

const meta = {
  title: "UI/ErrorState",
  component: ErrorState,
  args: {
    variant: "warning",
    title: "The list did not load",
    description: "Check your connection and try again.",
    className: "w-96 max-w-full",
  },
  argTypes: { action: { control: false } },
} satisfies Meta<typeof ErrorState>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Warning: Story = {};
export const Destructive: Story = {
  args: {
    variant: "destructive",
    title: "You cannot open this order",
    description: "Ask an administrator of your organization for access.",
  },
};
export const WithAction: Story = {
  args: { action: <Button variant="outline">Try again</Button> },
};
export const LongText: Story = {
  args: {
    title: "The report for the whole year is too large to show on one page",
    description:
      "Choose a shorter period or a single warehouse. You can also export the report to a file: it arrives in your mailbox within a few minutes.",
  },
};
