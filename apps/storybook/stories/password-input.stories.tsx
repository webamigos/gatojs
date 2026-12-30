import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { PasswordInput } from "@/components/ui/password-input";

const meta = {
  title: "UI/PasswordInput",
  component: PasswordInput,
  decorators: [
    (Story) => (
      <div className="w-72">
        <Story />
      </div>
    ),
  ],
  args: {
    "aria-label": "Password",
    autoComplete: "off",
    defaultValue: "correct horse",
  },
  argTypes: { disabled: { control: "boolean" } },
} satisfies Meta<typeof PasswordInput>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Visible: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(
      canvas.getByRole("button", { name: "Show password" }),
    );
  },
};
export const WithError: Story = { args: { "aria-invalid": true } };
export const Disabled: Story = { args: { disabled: true } };
