import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { Card, CardContent } from "@/components/ui/card";
import { BarList } from "@/features/charts/components/bar-list";

const meta = {
  title: "Charts/BarList",
  component: BarList,
  args: {
    label: "Revenue by product",
    items: [
      { key: "desk", label: "Standing desk", value: "18400" },
      { key: "chair", label: "Office chair", value: "12150.5" },
      { key: "lamp", label: "Desk lamp", value: "3275" },
      { key: "shelf", label: "Wall shelf", value: "940" },
    ],
    format: { kind: "money", currency: "EUR" },
  },
  decorators: [
    (Story) => (
      <Card className="w-[min(20rem,calc(100vw-3rem))]">
        <CardContent>
          <Story />
        </CardContent>
      </Card>
    ),
  ],
} satisfies Meta<typeof BarList>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const WithLinks: Story = {
  args: {
    items: [
      { key: "desk", label: "Standing desk", value: 184, href: "/desk" },
      { key: "chair", label: "Office chair", value: 121, href: "/chair" },
    ],
    format: { kind: "number" },
  },
};
export const ShareOfWhole: Story = {
  args: {
    label: "Used storage",
    items: [
      { key: "documents", label: "Documents", value: 42.5 },
      { key: "photos", label: "Photos", value: 18 },
    ],
    format: { kind: "percent" },
    max: 100,
  },
};
export const ZeroAndNoData: Story = {
  args: {
    items: [
      { key: "desk", label: "Standing desk", value: "18400" },
      { key: "chair", label: "Office chair", value: 0 },
      { key: "lamp", label: "Desk lamp", value: null },
    ],
  },
};
export const LongName: Story = {
  args: {
    items: [
      {
        key: "long",
        label:
          "Height-adjustable standing desk with two drawers and a cable tray",
        value: "18400",
      },
      { key: "code", label: "SD-160-80-OAK-".repeat(6), value: "940" },
    ],
  },
};
export const Empty: Story = {
  args: { items: [], emptyText: "No sales in this period" },
};
