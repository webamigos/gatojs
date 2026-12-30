import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { Check } from "lucide-react";
import {
  Avatar,
  AvatarBadge,
  AvatarFallback,
  AvatarGroup,
  AvatarGroupCount,
  AvatarImage,
} from "@/components/ui/avatar";

const PICTURE = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"><rect width="40" height="40" fill="#0891b2"/><circle cx="20" cy="15" r="7" fill="#fff"/><path d="M6 40a14 14 0 0 1 28 0" fill="#fff"/></svg>',
)}`;

const meta = {
  title: "UI/Avatar",
  component: Avatar,
  args: { size: "default" },
  argTypes: {
    size: { control: "select", options: ["sm", "default", "lg"] },
  },
} satisfies Meta<typeof Avatar>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Initials: Story = {
  render: (args) => (
    <Avatar {...args}>
      <AvatarFallback>AK</AvatarFallback>
    </Avatar>
  ),
};
export const Picture: Story = {
  render: (args) => (
    <Avatar {...args}>
      <AvatarImage src={PICTURE} alt="Alex Kim" />
      <AvatarFallback>AK</AvatarFallback>
    </Avatar>
  ),
};
export const WithBadge: Story = {
  args: { size: "lg" },
  render: (args) => (
    <Avatar {...args}>
      <AvatarFallback>AK</AvatarFallback>
      <AvatarBadge>
        <Check aria-hidden="true" />
      </AvatarBadge>
    </Avatar>
  ),
};
export const Group: Story = {
  render: (args) => (
    <AvatarGroup>
      <Avatar {...args}>
        <AvatarFallback>AK</AvatarFallback>
      </Avatar>
      <Avatar {...args}>
        <AvatarFallback>JD</AvatarFallback>
      </Avatar>
      <Avatar {...args}>
        <AvatarFallback>SO</AvatarFallback>
      </Avatar>
      <AvatarGroupCount>+4</AvatarGroupCount>
    </AvatarGroup>
  ),
};
