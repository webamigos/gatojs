import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

interface OrderTabsProps {
  variant: "default" | "line";
  orientation: "horizontal" | "vertical";
}

function OrderTabs({ variant, orientation }: OrderTabsProps) {
  return (
    <Tabs defaultValue="lines" orientation={orientation} className="w-96">
      <TabsList variant={variant} aria-label="Order 1042">
        <TabsTrigger value="lines">Lines</TabsTrigger>
        <TabsTrigger value="deliveries">Deliveries</TabsTrigger>
        <TabsTrigger value="returns" disabled>
          Returns
        </TabsTrigger>
      </TabsList>
      <TabsContent value="lines">Two chairs and one desk.</TabsContent>
      <TabsContent value="deliveries">Planned for Thursday.</TabsContent>
      <TabsContent value="returns">No returns.</TabsContent>
    </Tabs>
  );
}

const meta = {
  title: "UI/Tabs",
  component: OrderTabs,
  args: { variant: "default", orientation: "horizontal" },
  argTypes: {
    variant: { control: "select", options: ["default", "line"] },
    orientation: { control: "select", options: ["horizontal", "vertical"] },
  },
} satisfies Meta<typeof OrderTabs>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Line: Story = { args: { variant: "line" } };
export const Vertical: Story = { args: { orientation: "vertical" } };
