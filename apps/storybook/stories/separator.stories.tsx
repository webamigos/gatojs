import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { Separator } from "@/components/ui/separator";

const meta = {
  title: "UI/Separator",
  component: Separator,
  args: { orientation: "horizontal" },
} satisfies Meta<typeof Separator>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Horizontal: Story = {
  render: (args) => (
    <div className="w-72 space-y-3 text-sm">
      <p>Order 1042</p>
      <Separator {...args} />
      <p>Two parcels, planned for Thursday</p>
    </div>
  ),
};
export const Vertical: Story = {
  args: { orientation: "vertical" },
  render: (args) => (
    <div className="flex h-5 items-center gap-3 text-sm">
      <span>Orders</span>
      <Separator {...args} />
      <span>Deliveries</span>
      <Separator {...args} />
      <span>Returns</span>
    </div>
  ),
};
