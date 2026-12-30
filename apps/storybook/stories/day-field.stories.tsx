import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { useState } from "react";
import { within } from "storybook/test";
import { DayField } from "@/shared/components/fields/day-field";

interface DueDateProps {
  value: string;
  min?: string;
  max?: string;
  disabled: boolean;
  readOnly: boolean;
  invalid: boolean;
}

function DueDate({ value, invalid, ...props }: DueDateProps) {
  const [day, setDay] = useState(value);
  return (
    <div className="w-48">
      <DayField
        {...props}
        aria-label="Due date"
        aria-invalid={invalid}
        value={day}
        onChange={setDay}
      />
    </div>
  );
}

const meta = {
  title: "Fields/DayField",
  component: DueDate,
  args: {
    value: "2026-03-04",
    disabled: false,
    readOnly: false,
    invalid: false,
  },
} satisfies Meta<typeof DueDate>;

export default meta;
type Story = StoryObj<typeof meta>;

const openCalendar: Story["play"] = async ({
  canvas,
  canvasElement,
  userEvent,
}) => {
  await userEvent.click(canvas.getByRole("button"));
  await within(canvasElement.ownerDocument.body).findByRole("grid");
};

export const Default: Story = {};
export const Empty: Story = { args: { value: "" } };
export const Open: Story = { play: openCalendar };
export const WithLimits: Story = {
  args: { min: "2026-03-02", max: "2026-03-20" },
  play: openCalendar,
};
export const Disabled: Story = { args: { disabled: true } };
export const ReadOnly: Story = { args: { readOnly: true } };
export const WithError: Story = {
  args: { value: "31 February", invalid: true },
};
