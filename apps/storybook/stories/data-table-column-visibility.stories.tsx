import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { useState } from "react";
import type { ColumnDef } from "@/components/ui/data-table";
import { DataTableColumnVisibility } from "@/components/ui/data-table-column-visibility";

interface Order {
  number: string;
  customer: string;
  total: number;
}

const COLUMNS: ColumnDef<Order>[] = [
  { accessorKey: "number", meta: { label: "Number" } },
  { accessorKey: "customer", meta: { label: "Customer" } },
  { accessorKey: "total", meta: { label: "Total in EUR" } },
];

function OrderColumns({ hidden }: { hidden: string[] }) {
  const [visibility, setVisibility] = useState<Record<string, boolean>>(
    Object.fromEntries(hidden.map((column) => [column, false])),
  );
  return (
    <DataTableColumnVisibility
      columns={COLUMNS}
      visibility={visibility}
      onVisibilityChange={setVisibility}
    />
  );
}

const meta = {
  title: "Lists/ColumnVisibility",
  component: OrderColumns,
  args: { hidden: [] },
} satisfies Meta<typeof OrderColumns>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Closed: Story = {};
export const Open: Story = {
  args: { hidden: ["total"] },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button"));
  },
};
