import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { FileText, Settings, Users } from "lucide-react";
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
  CommandShortcut,
} from "@/components/ui/command";

function Commands() {
  return (
    <Command label="Commands">
      <CommandInput placeholder="Type a command" aria-label="Search commands" />
      <CommandList>
        <CommandEmpty>No command has this name.</CommandEmpty>
        <CommandGroup heading="Go to">
          <CommandItem>
            <FileText aria-hidden="true" />
            Orders
            <CommandShortcut>G O</CommandShortcut>
          </CommandItem>
          <CommandItem>
            <Users aria-hidden="true" />
            Customers
          </CommandItem>
        </CommandGroup>
        <CommandSeparator />
        <CommandGroup heading="Settings">
          <CommandItem disabled>
            <Settings aria-hidden="true" />
            Settings of the organization
          </CommandItem>
        </CommandGroup>
      </CommandList>
    </Command>
  );
}

const meta = {
  title: "UI/Command",
  component: Commands,
} satisfies Meta<typeof Commands>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  render: () => (
    <div className="w-80 rounded-xl border">
      <Commands />
    </div>
  ),
};
export const NothingFound: Story = {
  ...Default,
  play: async ({ canvas, userEvent }) => {
    await userEvent.type(canvas.getByRole("combobox"), "invoice");
  },
};
export const InDialog: Story = {
  tags: ["!autodocs"],
  render: () => (
    <CommandDialog
      defaultOpen
      title="Commands"
      description="Find a page or a setting"
    >
      <Commands />
    </CommandDialog>
  ),
};
