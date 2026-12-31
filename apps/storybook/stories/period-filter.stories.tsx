import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { PeriodFilter } from "@/features/charts/components/period-filter";

const meta = {
  title: "Charts/PeriodFilter",
  component: PeriodFilter,
  args: {
    pathname: "/costs",
    chosen: { choice: "30d", from: "2026-12-02", to: "2026-12-31" },
  },
} satisfies Meta<typeof PeriodFilter>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const OwnRange: Story = {
  args: { chosen: { choice: "custom", from: "2026-01-05", to: "2026-01-20" } },
};
