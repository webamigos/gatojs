import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { StatTile } from "@/features/charts/components/stat-tile";

const meta = {
  title: "Charts/StatTile",
  component: StatTile,
  args: {
    label: "Revenue",
    value: "48250.5",
    previous: "42100",
    format: { kind: "money", currency: "EUR" },
    goodDirection: "up",
  },
  argTypes: {
    goodDirection: { control: "select", options: ["up", "down", "none"] },
  },
  decorators: [
    (Story) => (
      <div className="w-64">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof StatTile>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const WithTrend: Story = {
  args: { trend: [31, 34, 33, 38, 36, 42, 48], hint: "Without tax" },
};
export const TrendWithMissingDays: Story = {
  args: { trend: [31, 34, null, 38, null, 42, 48] },
};
export const Worse: Story = {
  args: {
    label: "Failed jobs",
    value: 18,
    previous: 12,
    format: { kind: "number" },
    goodDirection: "down",
  },
};
export const WithoutJudgement: Story = {
  args: {
    label: "Working time",
    value: 1200,
    previous: 1350,
    format: { kind: "number", unit: "h" },
    goodDirection: "none",
  },
};
export const NoChange: Story = { args: { previous: "48250.5" } };
export const NothingToCompare: Story = { args: { previous: null } };
export const NoData: Story = { args: { value: null, previous: undefined } };
