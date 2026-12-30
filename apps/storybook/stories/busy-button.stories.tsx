import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { BusyButton } from "@/shared/components/busy-button";

const meta = {
  title: "UI/BusyButton",
  component: BusyButton,
  args: { children: "Send the invoice", busy: false, disabled: false },
  argTypes: {
    busy: { control: "boolean" },
    disabled: { control: "boolean" },
    variant: {
      control: "select",
      options: ["default", "outline", "secondary", "destructive"],
    },
  },
} satisfies Meta<typeof BusyButton>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Busy: Story = { args: { busy: true } };
export const BusyOutline: Story = { args: { busy: true, variant: "outline" } };
export const Disabled: Story = { args: { disabled: true } };
