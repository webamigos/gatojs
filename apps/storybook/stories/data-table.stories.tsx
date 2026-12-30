import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { DataTable, type ColumnDef } from "@/components/ui/data-table";

interface Order {
  number: string;
  customer: string;
  status: "paid" | "waiting";
  total: number;
}

const ORDERS: Order[] = [
  {
    number: "1042",
    customer: "Blue Harbor Bakery",
    status: "paid",
    total: 1030,
  },
  {
    number: "1043",
    customer: "Green Valley Garden Centre and its summer stand by the lake",
    status: "waiting",
    total: 245.5,
  },
  { number: "1044", customer: "Paper Boat Books", status: "paid", total: 89 },
];

const COLUMNS: ColumnDef<Order>[] = [
  {
    accessorKey: "number",
    header: "Number",
    enableHiding: false,
    meta: { label: "Number" },
  },
  {
    accessorKey: "customer",
    header: "Customer",
    meta: { label: "Customer" },
  },
  {
    accessorKey: "status",
    header: "Status",
    meta: { label: "Status" },
    cell: ({ row }) =>
      row.original.status === "paid" ? (
        <Badge variant="success">Paid</Badge>
      ) : (
        <Badge variant="warning">Waiting</Badge>
      ),
  },
  {
    accessorKey: "total",
    header: "Total in EUR",
    meta: {
      label: "Total in EUR",
      className: "text-right",
      cellClassName: "text-right",
    },
    cell: ({ row }) => row.original.total.toFixed(2),
  },
];

interface OrdersTableProps {
  orders: Order[];
  paginated: boolean;
  expandable: boolean;
  emptyMessage?: string;
}

function OrdersTable({
  orders,
  paginated,
  expandable,
  emptyMessage,
}: OrdersTableProps) {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  return (
    <DataTable
      aria-label="Orders"
      columns={COLUMNS}
      data={orders}
      getRowId={({ number }) => number}
      emptyMessage={emptyMessage}
      renderSubRow={
        expandable
          ? ({ original }) => (
              <p className="p-4 text-sm">
                Order {original.number} leaves the warehouse on Thursday.
              </p>
            )
          : undefined
      }
      pagination={
        paginated
          ? {
              page,
              pageSize,
              total: 42,
              onPageChange: setPage,
              onPageSizeChange: setPageSize,
            }
          : undefined
      }
    />
  );
}

const meta = {
  title: "Lists/DataTable",
  component: OrdersTable,
  parameters: { layout: "padded" },
  args: { orders: ORDERS, paginated: false, expandable: false },
  argTypes: { orders: { control: false } },
} satisfies Meta<typeof OrdersTable>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Sorted: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Customer" }));
  },
};
export const WithPagination: Story = { args: { paginated: true } };
export const WithDetails: Story = {
  args: { expandable: true },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByText("Paper Boat Books"));
  },
};
export const Empty: Story = { args: { orders: [] } };
export const EmptyWithOwnText: Story = {
  args: { orders: [], emptyMessage: "No order waits for a delivery." },
};
