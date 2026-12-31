import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { useState } from "react";
import { PercentField } from "@/shared/components/fields/percent-field";

interface DiscountProps {
  value: string;
  disabled: boolean;
  readOnly: boolean;
  invalid: boolean;
}

function Discount({ value, invalid, ...props }: DiscountProps) {
  const [discount, setDiscount] = useState(value);
  return (
    <div className="w-48">
      <PercentField
        {...props}
        aria-label="Discount"
        aria-invalid={invalid}
        value={discount}
        onChange={setDiscount}
      />
    </div>
  );
}

const meta = {
  title: "Fields/PercentField",
  component: Discount,
  args: {
    value: "7.25",
    disabled: false,
    readOnly: false,
    invalid: false,
  },
} satisfies Meta<typeof Discount>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Empty: Story = { args: { value: "" } };
export const Disabled: Story = { args: { disabled: true } };
export const ReadOnly: Story = { args: { readOnly: true } };
export const WithError: Story = {
  args: { value: "7.25 per cent", invalid: true },
};
