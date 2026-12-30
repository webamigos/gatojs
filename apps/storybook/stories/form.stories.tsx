import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import {
  FormError,
  FormField,
  FormHint,
  FormLabel,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";

interface EmailFieldProps {
  id: string;
  label: string;
  required: boolean;
  tooltip?: string;
  hint?: string;
  error?: string;
  disabled: boolean;
  defaultValue: string;
}

function EmailField({
  id,
  label,
  required,
  tooltip,
  hint,
  error,
  disabled,
  defaultValue,
}: EmailFieldProps) {
  const messageId = `${id}-message`;
  return (
    <FormField className="w-80">
      <FormLabel htmlFor={id} required={required} tooltip={tooltip}>
        {label}
      </FormLabel>
      <Input
        id={id}
        type="email"
        defaultValue={defaultValue}
        disabled={disabled}
        aria-required={required}
        aria-invalid={error !== undefined}
        aria-describedby={messageId}
      />
      {error === undefined ? (
        <FormHint id={messageId}>{hint}</FormHint>
      ) : (
        <FormError id={messageId}>{error}</FormError>
      )}
    </FormField>
  );
}

const meta = {
  title: "UI/Form",
  component: EmailField,
  args: {
    id: "email",
    label: "Email for invoices",
    required: false,
    hint: "We send one message a month.",
    disabled: false,
    defaultValue: "office@example.com",
  },
} satisfies Meta<typeof EmailField>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Required: Story = { args: { id: "required", required: true } };
export const WithTooltip: Story = {
  args: { id: "tooltip", tooltip: "Only administrators see this address" },
};
export const WithError: Story = {
  args: {
    id: "error",
    required: true,
    defaultValue: "office@",
    error: "Enter an address such as office@example.com",
  },
};
export const Disabled: Story = { args: { id: "disabled", disabled: true } };
export const LongText: Story = {
  args: {
    id: "long",
    label: "Email of the person who accepts invoices above the monthly limit",
    hint: "The person gets a message with a link for every invoice above the limit, and a reminder after three working days.",
  },
};
