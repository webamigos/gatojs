import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { useState } from "react";
import { DecimalField } from "@/shared/components/fields/decimal-field";

interface WidthProps {
  value: string;
  unit?: string;
  unitPosition?: "start" | "end";
  minimumFractionDigits?: number;
  disabled: boolean;
  readOnly: boolean;
  invalid: boolean;
}

function Width({ value, invalid, ...props }: WidthProps) {
  const [width, setWidth] = useState(value);
  return (
    <div className="w-48">
      <DecimalField
        {...props}
        aria-label="Width"
        aria-invalid={invalid}
        value={width}
        onChange={setWidth}
      />
    </div>
  );
}

const meta = {
  title: "Fields/DecimalField",
  component: Width,
  args: {
    value: "1500.5",
    unit: "mm",
    disabled: false,
    readOnly: false,
    invalid: false,
  },
} satisfies Meta<typeof Width>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Empty: Story = { args: { value: "" } };
export const WithoutUnit: Story = { args: { unit: undefined } };
export const UnitBefore: Story = { args: { unit: "⌀", unitPosition: "start" } };
export const FractionDigits: Story = { args: { minimumFractionDigits: 3 } };
export const Disabled: Story = { args: { disabled: true } };
export const ReadOnly: Story = { args: { readOnly: true } };
export const WithError: Story = {
  args: { value: "15 00.50", invalid: true },
};
