import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";

const DELIVERIES = [
  { value: "courier", label: "Courier" },
  { value: "pickup", label: "Pickup at the warehouse" },
  { value: "own", label: "Our own transport" },
];

const meta = {
  title: "UI/RadioGroup",
  component: RadioGroup,
  args: {
    "aria-label": "Delivery",
    defaultValue: "courier",
    id: "delivery",
  },
  argTypes: { disabled: { control: "boolean" } },
  render: (args) => (
    <RadioGroup {...args}>
      {DELIVERIES.map(({ value, label }) => (
        <div key={value} className="flex items-center gap-2">
          <RadioGroupItem id={`${args.id}-${value}`} value={value} />
          <Label htmlFor={`${args.id}-${value}`}>{label}</Label>
        </div>
      ))}
    </RadioGroup>
  ),
} satisfies Meta<typeof RadioGroup>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const NothingChosen: Story = {
  args: { id: "nothing-chosen", defaultValue: undefined },
};
export const Disabled: Story = { args: { id: "disabled", disabled: true } };
