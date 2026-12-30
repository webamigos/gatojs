import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { within } from "storybook/test";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

const WAREHOUSES = {
  north: "North warehouse",
  south: "South warehouse",
  returns: "Returns, only for goods that a customer has sent back",
};

interface WarehouseSelectProps {
  defaultValue: string | null;
  disabled: boolean;
  invalid: boolean;
  size: "default" | "sm";
}

function WarehouseSelect({
  defaultValue,
  disabled,
  invalid,
  size,
}: WarehouseSelectProps) {
  return (
    <Select items={WAREHOUSES} defaultValue={defaultValue} disabled={disabled}>
      <SelectTrigger
        aria-label="Warehouse"
        aria-invalid={invalid}
        size={size}
        className="w-64"
      >
        <SelectValue placeholder="Choose a warehouse" />
      </SelectTrigger>
      <SelectContent alignItemWithTrigger={false} className="min-w-fit">
        <SelectGroup>
          <SelectLabel>Goods for sale</SelectLabel>
          <SelectItem value="north">{WAREHOUSES.north}</SelectItem>
          <SelectItem value="south">{WAREHOUSES.south}</SelectItem>
        </SelectGroup>
        <SelectSeparator />
        <SelectGroup>
          <SelectLabel>Other</SelectLabel>
          <SelectItem value="returns">{WAREHOUSES.returns}</SelectItem>
        </SelectGroup>
      </SelectContent>
    </Select>
  );
}

const meta = {
  title: "UI/Select",
  component: WarehouseSelect,
  args: {
    defaultValue: "north",
    disabled: false,
    invalid: false,
    size: "default",
  },
  argTypes: { size: { control: "select", options: ["default", "sm"] } },
} satisfies Meta<typeof WarehouseSelect>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Open: Story = {
  play: async ({ canvas, canvasElement, userEvent }) => {
    await userEvent.click(canvas.getByRole("combobox", { name: "Warehouse" }));
    await within(canvasElement.ownerDocument.body).findByRole("listbox");
  },
};
export const Placeholder: Story = { args: { defaultValue: null } };
export const Small: Story = { args: { size: "sm" } };
export const Disabled: Story = { args: { disabled: true } };
export const WithError: Story = {
  args: { defaultValue: null, invalid: true },
};
export const LongText: Story = { args: { defaultValue: "returns" } };
