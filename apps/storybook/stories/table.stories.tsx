import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

const LINES = [
  { name: "Office chair", quantity: 2, price: "240.00" },
  { name: "Standing desk", quantity: 1, price: "610.00" },
  {
    name: "Lamp with a long arm, a heavy base and a spare bulb",
    quantity: 4,
    price: "180.00",
  },
];

const meta = {
  title: "UI/Table",
  component: Table,
  args: { className: "w-[32rem]" },
} satisfies Meta<typeof Table>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  render: (args) => (
    <Table {...args}>
      <TableCaption>Lines of order 1042</TableCaption>
      <TableHeader>
        <TableRow>
          <TableHead>Product</TableHead>
          <TableHead className="text-right">Quantity</TableHead>
          <TableHead className="text-right">Price in EUR</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {LINES.map(({ name, quantity, price }) => (
          <TableRow key={name}>
            <TableCell>{name}</TableCell>
            <TableCell className="text-right">{quantity}</TableCell>
            <TableCell className="text-right">{price}</TableCell>
          </TableRow>
        ))}
      </TableBody>
      <TableFooter>
        <TableRow>
          <TableCell colSpan={2}>Total</TableCell>
          <TableCell className="text-right">1030.00</TableCell>
        </TableRow>
      </TableFooter>
    </Table>
  ),
};
