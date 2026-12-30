import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { Badge } from "@/components/ui/badge";

const VARIANTS = [
  "default",
  "secondary",
  "destructive",
  "success",
  "warning",
  "info",
  "violet",
  "cyan",
  "outline",
  "ghost",
  "link",
] as const;

const meta = {
  title: "UI/Badge",
  component: Badge,
  args: { children: "In progress", variant: "default", size: "default" },
  argTypes: {
    variant: { control: "select", options: VARIANTS },
    size: { control: "select", options: ["sm", "default", "lg"] },
  },
} satisfies Meta<typeof Badge>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Variants: Story = {
  render: ({ size }) => (
    <div className="flex max-w-md flex-wrap gap-2">
      {VARIANTS.map((variant) => (
        <Badge key={variant} variant={variant} size={size}>
          {variant}
        </Badge>
      ))}
    </div>
  ),
};
export const Sizes: Story = {
  args: { variant: "success", children: "Paid" },
  render: (args) => (
    <div className="flex items-center gap-2">
      <Badge {...args} size="sm" />
      <Badge {...args} size="default" />
      <Badge {...args} size="lg" />
    </div>
  ),
};
