import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import enMessages from "@/app/messages/en.json";
import type { ColumnDef } from "@/components/ui/data-table";
import { DataTableColumnVisibility } from "@/components/ui/data-table-column-visibility";
import { TestIntlProvider } from "@/test/intl";
import { AccountListToolbar } from "../account-list-toolbar";

interface Person {
  name: string;
  email: string;
}

const COLUMNS: ColumnDef<Person>[] = [
  { accessorKey: "name", header: "Name" },
  { accessorKey: "email", header: "Email" },
];

function columnsButton(size?: "default") {
  return (
    <DataTableColumnVisibility
      columns={COLUMNS}
      visibility={{}}
      onVisibilityChange={vi.fn()}
      size={size}
    />
  );
}

function renderToolbar() {
  render(
    <TestIntlProvider locale="en" messages={enMessages}>
      <AccountListToolbar
        searchLabel="Search people"
        statusLabels={{ all: "All", suspended: "Suspended" }}
        filters={{ search: undefined, status: undefined }}
        update={vi.fn()}
        setFilter={vi.fn()}
      >
        {columnsButton()}
      </AccountListToolbar>
    </TestIntlProvider>,
  );
}

describe("the height of the buttons above a list", () => {
  it.each(["All", "Suspended", "Columns"])(
    "%s is 44 px high on a phone and 28 px on a wider screen",
    (name) => {
      renderToolbar();

      const button = screen.getByRole("button", { name });
      expect(button).toHaveClass("h-7", "max-sm:h-11");
      expect(button).not.toHaveClass("h-8");
    },
  );

  it("Columns next to the filter fields of the audit log keeps the height of the fields", () => {
    render(
      <TestIntlProvider locale="en" messages={enMessages}>
        {columnsButton("default")}
      </TestIntlProvider>,
    );

    const button = screen.getByRole("button", { name: "Columns" });
    expect(button).toHaveClass("h-8");
    expect(button).not.toHaveClass("max-sm:h-11");
  });
});
