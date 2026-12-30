import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

const meta = {
  title: "UI/Card",
  component: Card,
  args: { size: "default", className: "w-80" },
  argTypes: { size: { control: "select", options: ["default", "sm"] } },
} satisfies Meta<typeof Card>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  render: (args) => (
    <Card {...args}>
      <CardHeader>
        <CardTitle>Order 1042</CardTitle>
        <CardDescription>Placed on 4 March</CardDescription>
        <CardAction>
          <Badge variant="success">Paid</Badge>
        </CardAction>
      </CardHeader>
      <CardContent>Two office chairs and one standing desk.</CardContent>
      <CardFooter>
        <Button size="sm">Plan the delivery</Button>
      </CardFooter>
    </Card>
  ),
};
export const Small: Story = { ...Default, args: { size: "sm" } };
export const LongText: Story = {
  render: (args) => (
    <Card {...args}>
      <CardHeader>
        <CardTitle>
          Replacement parts for the packing line in the northern warehouse
        </CardTitle>
        <CardDescription>
          The supplier sends the parts in three deliveries, the last one in the
          second half of the month.
        </CardDescription>
      </CardHeader>
      <CardContent>
        The line works at half its speed until the second delivery arrives, so
        the evening shift packs the small orders by hand.
      </CardContent>
    </Card>
  ),
};
