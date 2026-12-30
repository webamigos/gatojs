import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { useState } from "react";
import { DataTablePagination } from "@/components/ui/data-table";

interface OrderPagesProps {
  page: number;
  pageSize: number;
  total: number;
}

function OrderPages({ page, pageSize, total }: OrderPagesProps) {
  const [currentPage, setCurrentPage] = useState(page);
  const [size, setSize] = useState(pageSize);
  return (
    <DataTablePagination
      page={currentPage}
      pageSize={size}
      total={total}
      onPageChange={setCurrentPage}
      onPageSizeChange={(next) => {
        setSize(next);
        setCurrentPage(1);
      }}
    />
  );
}

const meta = {
  title: "Lists/Pagination",
  component: OrderPages,
  parameters: { layout: "padded" },
  args: { page: 2, pageSize: 10, total: 42 },
} satisfies Meta<typeof OrderPages>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const FirstPage: Story = { args: { page: 1 } };
export const LastPage: Story = { args: { page: 5 } };
export const NoResults: Story = { args: { page: 1, total: 0 } };
