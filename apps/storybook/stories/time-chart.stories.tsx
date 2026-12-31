import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { daysOf } from "@/features/charts/periods";
import { TimeChart } from "@/features/charts/components/time-chart";

const DECEMBER = daysOf({ from: "2026-12-02", to: "2026-12-31" });
const MONTHS = [
  "2026-01-01",
  "2026-02-01",
  "2026-03-01",
  "2026-04-01",
  "2026-05-01",
  "2026-06-01",
  "2026-07-01",
  "2026-08-01",
  "2026-09-01",
  "2026-10-01",
  "2026-11-01",
  "2026-12-01",
];

function wave(base: number, height: number, shift: number): number[] {
  return DECEMBER.map((_, index) =>
    Number((base + height * Math.sin((index + shift) / 3)).toFixed(2)),
  );
}

function without(values: number[], missing: number[]): (number | null)[] {
  return values.map((value, index) => (missing.includes(index) ? null : value));
}

const meta = {
  title: "Charts/TimeChart",
  component: TimeChart,
  args: {
    title: "Orders",
    kind: "line",
    step: "day",
    days: DECEMBER,
    series: [{ key: "orders", label: "Orders", values: wave(1400, 520, 0) }],
    format: { kind: "number" },
  },
  parameters: { layout: "fullscreen" },
  decorators: [
    (Story) => (
      <div className="rounded-xl bg-card p-4 text-card-foreground ring-1 ring-foreground/10">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof TimeChart>;

export default meta;
type Story = StoryObj<typeof meta>;

export const OneSeries: Story = {};
export const LinesWithGaps: Story = {
  args: {
    title: "Response time by region",
    series: [
      {
        key: "europe",
        label: "Europe",
        values: without(wave(120, 30, 0), [8, 9, 20, 22]),
      },
      {
        key: "america",
        label: "North America",
        values: without(wave(180, 25, 4), [14, 15, 16]),
      },
      {
        key: "asia",
        label: "Asia",
        values: without(wave(240, 35, 8), [1, 29]),
      },
    ],
    format: { kind: "number", unit: "ms" },
  },
};
export const StackedWithOther: Story = {
  args: {
    title: "Cost of AI by feature",
    kind: "stacked",
    series: [
      "Summaries",
      "Search",
      "Translations",
      "Replies",
      "Reports",
      "Tagging",
      "Transcripts",
      "Tests",
    ].map((label, index) => ({
      key: label,
      label,
      values: wave(14 - index, 5, index * 2),
    })),
    format: { kind: "money", currency: "EUR" },
  },
};
export const Months: Story = {
  args: {
    title: "Revenue by month",
    kind: "stacked",
    step: "month",
    days: MONTHS,
    series: [
      {
        key: "shop",
        label: "Shop",
        values: [
          "41250.5",
          "38900",
          "45100",
          "47320.8",
          "52010",
          "50480",
          "46900",
          "44150",
          "53800",
          "58200",
          "71350",
          "88420",
        ],
      },
      {
        key: "services",
        label: "Services",
        values: [
          "12000",
          "12600",
          "11800",
          "14100",
          "13900",
          "15200",
          "9800",
          "9100",
          "16400",
          "17100",
          "16800",
          "14300",
        ],
      },
    ],
    format: { kind: "money", currency: "PLN" },
  },
};
export const NegativeValues: Story = {
  args: {
    title: "Money in and out",
    kind: "stacked",
    step: "month",
    days: MONTHS,
    series: [
      {
        key: "sales",
        label: "Sales",
        values: [420, 380, 450, 470, 520, 500, 460, 440, 530, 580, 710, 880],
      },
      {
        key: "refunds",
        label: "Refunds",
        values: [-40, -55, -38, -60, -72, -41, 0, -39, -66, -58, -90, -120],
      },
      {
        key: "costs",
        label: "Costs",
        values: [
          -210, -205, -220, -240, -260, -250, -245, -230, -255, -270, -310,
          -360,
        ],
      },
    ],
    format: { kind: "money", currency: "EUR" },
  },
};
export const NegativeLine: Story = {
  args: {
    title: "Balance",
    series: [{ key: "balance", label: "Balance", values: wave(-20, 160, 2) }],
    format: { kind: "money", currency: "EUR" },
  },
};
export const LongNames: Story = {
  args: {
    title:
      "Working time on height-adjustable standing desks with two drawers and a cable tray",
    kind: "stacked",
    step: "week",
    days: ["2026-12-07", "2026-12-14", "2026-12-21", "2026-12-28"],
    series: [
      {
        key: "assembly",
        label:
          "Assembly of the frame, the drawers and the cable tray in the first hall",
        values: [120, 135.5, 98, null],
      },
      {
        key: "code",
        label: "SD-160-80-OAK-".repeat(5),
        values: [40, 38, 51.25, null],
      },
    ],
    format: { kind: "number", unit: "h" },
  },
};
export const Zeros: Story = {
  args: {
    title: "Failed jobs",
    series: [{ key: "failed", label: "Failed", values: DECEMBER.map(() => 0) }],
  },
};
export const Empty: Story = {
  args: { series: [], emptyText: "No orders in this period" },
};
