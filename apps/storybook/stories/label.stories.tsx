import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const meta = {
  title: "UI/Label",
  component: Label,
  args: { htmlFor: "city", children: "City" },
  render: (args) => (
    <div className="grid w-72 gap-2">
      <Label {...args} />
      <Input id={args.htmlFor} />
    </div>
  ),
} satisfies Meta<typeof Label>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const LongText: Story = {
  args: {
    htmlFor: "city-long",
    children: "City of the warehouse that sends the goods to this customer",
  },
};
export const OfDisabledField: Story = {
  args: { htmlFor: "city-disabled" },
  render: (args) => (
    <div className="group grid w-72 gap-2" data-disabled="true">
      <Label {...args} />
      <Input id={args.htmlFor} disabled />
    </div>
  ),
};
