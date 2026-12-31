import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { useState } from "react";
import { MoneyField } from "@/shared/components/fields/money-field";

interface PriceProps {
  value: string;
  currency: string;
  disabled: boolean;
  readOnly: boolean;
  invalid: boolean;
}

function Price({ value, invalid, ...props }: PriceProps) {
  const [price, setPrice] = useState(value);
  return (
    <div className="w-48">
      <MoneyField
        {...props}
        aria-label="Price"
        aria-invalid={invalid}
        value={price}
        onChange={setPrice}
      />
    </div>
  );
}

const meta = {
  title: "Fields/MoneyField",
  component: Price,
  args: {
    value: "1500.5",
    currency: "USD",
    disabled: false,
    readOnly: false,
    invalid: false,
  },
} satisfies Meta<typeof Price>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Empty: Story = { args: { value: "" } };
export const CurrencyWithoutFraction: Story = {
  args: { value: "1500", currency: "JPY" },
};
export const CurrencyWithCode: Story = { args: { currency: "CHF" } };
export const Disabled: Story = { args: { disabled: true } };
export const ReadOnly: Story = { args: { readOnly: true } };
export const WithError: Story = {
  args: { value: "15 00.50", invalid: true },
};
