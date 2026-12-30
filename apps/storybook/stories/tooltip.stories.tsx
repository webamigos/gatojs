import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";

interface ExportTooltipProps {
  defaultOpen: boolean;
  text: string;
  side: "top" | "right" | "bottom" | "left";
}

function ExportTooltip({ defaultOpen, text, side }: ExportTooltipProps) {
  return (
    <TooltipProvider>
      <Tooltip defaultOpen={defaultOpen}>
        <TooltipTrigger render={<Button variant="outline" />}>
          Export
        </TooltipTrigger>
        <TooltipContent side={side}>{text}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

const meta = {
  title: "UI/Tooltip",
  component: ExportTooltip,
  args: { defaultOpen: true, text: "A file with all orders", side: "top" },
  argTypes: {
    side: { control: "select", options: ["top", "right", "bottom", "left"] },
  },
} satisfies Meta<typeof ExportTooltip>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Open: Story = {};
export const Closed: Story = { args: { defaultOpen: false } };
export const LongText: Story = {
  args: {
    text: "A file with all orders of this year, also the archived ones. It can take a few minutes.",
    side: "bottom",
  },
};
