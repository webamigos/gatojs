import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { useState } from "react";
import { DayRangeField } from "@/shared/components/fields/day-range-field";
import type { DayRange } from "@/shared/lib/list/day-range";

interface DeliveryDaysProps {
  id: string;
  from?: string;
  to?: string;
}

function DeliveryDays({ id, from, to }: DeliveryDaysProps) {
  const [range, setRange] = useState<DayRange>({ from, to });
  return (
    <div className="pb-8">
      <DayRangeField
        id={id}
        label="Delivery"
        from={range.from}
        to={range.to}
        onChange={setRange}
      />
    </div>
  );
}

const meta = {
  title: "Fields/DayRangeField",
  component: DeliveryDays,
  args: { id: "delivery", from: "2026-03-04", to: "2026-03-12" },
} satisfies Meta<typeof DeliveryDays>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Empty: Story = {
  args: { id: "empty", from: undefined, to: undefined },
};
export const WrongOrder: Story = {
  args: { id: "wrong-order", from: "2026-03-31", to: "2026-03-01" },
};
