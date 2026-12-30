import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { Search, X } from "lucide-react";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
  InputGroupText,
  InputGroupTextarea,
} from "@/components/ui/input-group";

const meta = {
  title: "UI/InputGroup",
  component: InputGroup,
  args: { className: "w-72" },
} satisfies Meta<typeof InputGroup>;

export default meta;
type Story = StoryObj<typeof meta>;

export const WithIcon: Story = {
  render: (args) => (
    <InputGroup {...args}>
      <InputGroupAddon>
        <Search aria-hidden="true" />
      </InputGroupAddon>
      <InputGroupInput aria-label="Search orders" placeholder="Order number" />
    </InputGroup>
  ),
};
export const WithButton: Story = {
  render: (args) => (
    <InputGroup {...args}>
      <InputGroupInput aria-label="Search orders" defaultValue="1042" />
      <InputGroupAddon align="inline-end">
        <InputGroupButton size="icon-xs" aria-label="Clear the search">
          <X aria-hidden="true" />
        </InputGroupButton>
      </InputGroupAddon>
    </InputGroup>
  ),
};
export const WithText: Story = {
  render: (args) => (
    <InputGroup {...args}>
      <InputGroupInput aria-label="Net price" defaultValue="1250.00" />
      <InputGroupAddon align="inline-end">
        <InputGroupText>EUR</InputGroupText>
      </InputGroupAddon>
    </InputGroup>
  ),
};
export const WithError: Story = {
  render: (args) => (
    <InputGroup {...args}>
      <InputGroupInput
        aria-label="Net price"
        aria-invalid
        defaultValue="12,50,00"
      />
      <InputGroupAddon align="inline-end">
        <InputGroupText>EUR</InputGroupText>
      </InputGroupAddon>
    </InputGroup>
  ),
};
export const Disabled: Story = {
  render: (args) => (
    <InputGroup {...args} data-disabled="true">
      <InputGroupAddon>
        <Search aria-hidden="true" />
      </InputGroupAddon>
      <InputGroupInput aria-label="Search orders" disabled />
    </InputGroup>
  ),
};
export const Multiline: Story = {
  render: (args) => (
    <InputGroup {...args}>
      <InputGroupTextarea
        aria-label="Note for the driver"
        defaultValue="The gate is closed after six. Call the porter."
      />
      <InputGroupAddon align="block-end">
        <InputGroupText>46 of 200 characters</InputGroupText>
      </InputGroupAddon>
    </InputGroup>
  ),
};
