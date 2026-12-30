import { useState } from "react";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { TestIntlProvider } from "@/test/intl";
import corePl from "@/app/messages/pl.json";
import coreEn from "@/app/messages/en.json";
import { DataTable, DataTablePagination, type ColumnDef } from "../data-table";

interface Row {
  name: string;
}

const COLUMNS: ColumnDef<Row>[] = [{ accessorKey: "name", header: "Name" }];
const ROWS: Row[] = [{ name: "Alpha" }];

const PAGINATION = {
  page: 1,
  pageSize: 10,
  total: 42,
  onPageChange: vi.fn(),
  onPageSizeChange: vi.fn(),
};

function inLocale(locale: "pl" | "en", ui: React.ReactElement) {
  return render(
    <TestIntlProvider
      locale={locale}
      messages={locale === "pl" ? corePl : coreEn}
    >
      {ui}
    </TestIntlProvider>,
  );
}

beforeAll(() => {
  global.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  Element.prototype.scrollIntoView = () => {};
});

describe("DataTable default empty message", () => {
  it("shows No results in en", () => {
    inLocale("en", <DataTable columns={COLUMNS} data={[]} />);

    expect(screen.getByText("No results")).toBeInTheDocument();
  });

  it("shows Brak wyników in pl", () => {
    inLocale("pl", <DataTable columns={COLUMNS} data={[]} />);

    expect(screen.getByText("Brak wyników")).toBeInTheDocument();
  });

  it("shows the explicit emptyMessage instead of the default", () => {
    inLocale(
      "en",
      <DataTable columns={COLUMNS} data={[]} emptyMessage="Nothing here" />,
    );

    expect(screen.getByText("Nothing here")).toBeInTheDocument();
    expect(screen.queryByText("No results")).not.toBeInTheDocument();
  });

  it("does not show the empty message when there are rows", () => {
    inLocale("en", <DataTable columns={COLUMNS} data={ROWS} />);

    expect(screen.getByText("Alpha")).toBeInTheDocument();
    expect(screen.queryByText("No results")).not.toBeInTheDocument();
  });
});

describe("DataTable empty message next to a hidden column", () => {
  it("spans the two columns that are left of three", () => {
    const columns: ColumnDef<Row>[] = [
      { id: "first", header: "First" },
      { id: "second", header: "Second" },
      { id: "third", header: "Third" },
    ];
    inLocale(
      "en",
      <DataTable
        columns={columns}
        data={[]}
        columnVisibility={{ second: false }}
        onColumnVisibilityChange={vi.fn()}
      />,
    );

    expect(screen.getAllByRole("columnheader")).toHaveLength(2);
    expect(screen.getByRole("cell", { name: "No results" })).toHaveAttribute(
      "colspan",
      "2",
    );
  });
});

describe("DataTablePagination default labels", () => {
  it("uses English labels in en", () => {
    inLocale("en", <DataTablePagination {...PAGINATION} />);

    expect(screen.getByText("1–10 of 42")).toBeInTheDocument();
    expect(screen.getByText("Rows per page")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Previous" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Next" })).toBeEnabled();
  });

  it("uses Polish labels in pl", () => {
    inLocale("pl", <DataTablePagination {...PAGINATION} />);

    expect(screen.getByText("1–10 z 42")).toBeInTheDocument();
    expect(screen.getByText("Wierszy na stronę")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Poprzednia" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Następna" })).toBeEnabled();
  });

  it("shows the last partial range", () => {
    inLocale("en", <DataTablePagination {...PAGINATION} page={5} />);

    expect(screen.getByText("41–42 of 42")).toBeInTheDocument();
  });

  it("explicit label props win over the defaults", () => {
    inLocale(
      "en",
      <DataTablePagination
        {...PAGINATION}
        previousLabel="Back"
        nextLabel="Forward"
        pageSizeLabel="Per page"
        resultsLabel={(from, to, total) => `${from} to ${to} (${total})`}
      />,
    );

    expect(screen.getByRole("button", { name: "Forward" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Back" })).toBeInTheDocument();
    expect(screen.getByText("Per page")).toBeInTheDocument();
    expect(screen.getByText("1 to 10 (42)")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Next" }),
    ).not.toBeInTheDocument();
    expect(screen.queryByText("Rows per page")).not.toBeInTheDocument();
    expect(screen.queryByText("1–10 of 42")).not.toBeInTheDocument();
  });
});

describe("DataTablePagination page size select", () => {
  it("is hidden with its label when the only size is the current one", async () => {
    const user = userEvent.setup();
    const onPageChange = vi.fn();
    inLocale(
      "en",
      <DataTablePagination
        {...PAGINATION}
        pageSize={24}
        total={50}
        pageSizeOptions={[24]}
        onPageChange={onPageChange}
      />,
    );

    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
    expect(screen.queryByText("Rows per page")).not.toBeInTheDocument();
    expect(screen.getByText("1–24 of 50")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Previous" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Next" }));

    expect(onPageChange.mock.calls).toEqual([[2]]);
  });

  it("stays when the current size is not the only one offered, so it can be left", async () => {
    const user = userEvent.setup();
    const onPageSizeChange = vi.fn();
    inLocale(
      "en",
      <DataTablePagination
        {...PAGINATION}
        pageSizeOptions={[24]}
        onPageSizeChange={onPageSizeChange}
      />,
    );

    expect(screen.getByText("Rows per page")).toBeInTheDocument();
    await user.click(screen.getByRole("combobox", { name: "Rows per page" }));
    await user.click(await screen.findByRole("option", { name: "24" }));

    expect(onPageSizeChange.mock.calls).toEqual([[24]]);
  });

  it.each([
    ["two sizes are offered", [10, 25]],
    ["the list names no sizes", undefined],
  ])("stays when %s", (_case, pageSizeOptions) => {
    inLocale(
      "en",
      <DataTablePagination {...PAGINATION} pageSizeOptions={pageSizeOptions} />,
    );

    expect(screen.getByText("Rows per page")).toBeInTheDocument();
    expect(
      screen.getByRole("combobox", { name: "Rows per page" }),
    ).toHaveTextContent("10");
  });
});

describe("DataTable pagination footer", () => {
  it("uses the translated defaults in pl", () => {
    inLocale(
      "pl",
      <DataTable columns={COLUMNS} data={ROWS} pagination={PAGINATION} />,
    );

    expect(screen.getByText("1–10 z 42")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Następna" }),
    ).toBeInTheDocument();
  });

  it("passes explicit labels through to the footer", () => {
    inLocale(
      "en",
      <DataTable
        columns={COLUMNS}
        data={ROWS}
        pagination={PAGINATION}
        nextLabel="Forward"
        previousLabel="Back"
        pageSizeLabel="Per page"
        resultsLabel={(from, to, total) => `${from} to ${to} (${total})`}
      />,
    );

    expect(screen.getByRole("button", { name: "Forward" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Back" })).toBeInTheDocument();
    expect(screen.getByText("Per page")).toBeInTheDocument();
    expect(screen.getByText("1 to 10 (42)")).toBeInTheDocument();
  });
});

describe("DataTable: focus in the pagination", () => {
  function Pages({ first }: { first: number }) {
    const [page, setPage] = useState(first);
    return (
      <>
        <button onClick={() => setPage(1)}>To the start</button>
        <button onClick={() => setPage(3)}>To the end</button>
        <DataTable
          columns={COLUMNS}
          data={ROWS}
          pagination={{
            page,
            pageSize: 10,
            total: 30,
            onPageChange: setPage,
            onPageSizeChange: () => {},
          }}
        />
      </>
    );
  }

  function button(name: string): HTMLElement {
    return screen.getByRole("button", { name });
  }

  it.each([
    ["Next", 2, "21–30 of 30", "Next", "Previous"],
    ["Previous", 2, "1–10 of 30", "Previous", "Next"],
  ])(
    "%s from page %i to %s disables %s and moves the focus to %s",
    async (pressed, first, range, disabled, focused) => {
      const user = userEvent.setup();
      inLocale("en", <Pages first={first} />);
      act(() => button(pressed).focus());

      await user.keyboard("{Enter}");

      expect(screen.getByText(range)).toBeInTheDocument();
      expect(button(disabled)).toBeDisabled();
      expect(button(focused)).toHaveFocus();
    },
  );

  it.each([
    ["Next", 1],
    ["Previous", 3],
  ])("%s from page %i to page 2 keeps the focus", async (pressed, first) => {
    const user = userEvent.setup();
    inLocale("en", <Pages first={first} />);
    act(() => button(pressed).focus());

    await user.keyboard("{Enter}");

    expect(screen.getByText("11–20 of 30")).toBeInTheDocument();
    expect(button(pressed)).toHaveFocus();
  });

  it.each([
    ["To the end", "21–30 of 30"],
    ["To the start", "1–10 of 30"],
  ])(
    "%s leaves the focus where it was, outside the pagination",
    async (pressed, range) => {
      const user = userEvent.setup();
      inLocale("en", <Pages first={2} />);

      await user.click(button(pressed));

      expect(screen.getByText(range)).toBeInTheDocument();
      expect(button(pressed)).toHaveFocus();
    },
  );

  it.each([[1], [3]])(
    "opening the table on page %i takes no focus",
    (first) => {
      inLocale("en", <Pages first={first} />);

      expect(document.body).toHaveFocus();
    },
  );
});
