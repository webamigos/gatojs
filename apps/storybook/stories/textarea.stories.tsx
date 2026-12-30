import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { Textarea } from "@/components/ui/textarea";

const meta = {
  title: "UI/Textarea",
  component: Textarea,
  args: { "aria-label": "Note for the driver", className: "w-80" },
  argTypes: {
    disabled: { control: "boolean" },
    placeholder: { control: "text" },
  },
} satisfies Meta<typeof Textarea>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  args: { defaultValue: "The gate is closed after six." },
};
export const Placeholder: Story = {
  args: { placeholder: "What should the driver know?" },
};
export const Disabled: Story = {
  args: { defaultValue: "The gate is closed after six.", disabled: true },
};
export const WithError: Story = { args: { "aria-invalid": true } };
export const LongText: Story = {
  args: {
    defaultValue:
      "The gate is closed after six. Call the porter from the main road, wait for the green light and drive to the second building on the left. The goods go to the first floor, and the lift is behind the reception desk.",
  },
};
