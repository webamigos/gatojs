import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { useState } from "react";
import { Calendar, type CalendarProps } from "@/components/ui/calendar";

type DeliveryCalendarProps = Omit<CalendarProps, "onChoose">;

function DeliveryCalendar({ value, ...props }: DeliveryCalendarProps) {
  const [day, setDay] = useState(value);
  return <Calendar {...props} value={day} onChoose={setDay} />;
}

const meta = {
  title: "UI/Calendar",
  component: DeliveryCalendar,
  args: {
    value: "2026-03-12",
    today: "2026-03-04",
    locale: "en",
    previousMonthLabel: "Previous month",
    nextMonthLabel: "Next month",
  },
  argTypes: { locale: { control: false } },
  render: (args, { globals }) => (
    <DeliveryCalendar {...args} locale={globals.locale} />
  ),
} satisfies Meta<typeof DeliveryCalendar>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const NothingChosen: Story = { args: { value: null } };
export const WithLimits: Story = {
  args: { min: "2026-03-04", max: "2026-03-20" },
};
export const Range: Story = {
  args: { range: { from: "2026-03-09", to: "2026-03-12" } },
};
