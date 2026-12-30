import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { Input } from "@/components/ui/input";

const meta = {
  title: "UI/Input",
  component: Input,
  args: { "aria-label": "Name of the customer", className: "w-72" },
  argTypes: {
    type: { control: "select", options: ["text", "email", "number", "search"] },
    disabled: { control: "boolean" },
    placeholder: { control: "text" },
  },
} satisfies Meta<typeof Input>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = { args: { defaultValue: "Blue Harbor Bakery" } };
export const Placeholder: Story = {
  args: { placeholder: "Blue Harbor Bakery" },
};
export const Disabled: Story = {
  args: { defaultValue: "Blue Harbor Bakery", disabled: true },
};
export const WithError: Story = { args: { "aria-invalid": true } };
export const LongText: Story = {
  args: {
    defaultValue:
      "Blue Harbor Bakery, the shop at the old railway station and the summer stand",
  },
};
