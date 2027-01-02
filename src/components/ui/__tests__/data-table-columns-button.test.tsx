import { useState } from "react";
import type { VisibilityState } from "@tanstack/react-table";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { TestIntlProvider } from "@/test/intl";
import corePl from "@/app/messages/pl.json";
import coreEn from "@/app/messages/en.json";
import { DataTable, type ColumnDef } from "../data-table";
import { DataTableColumnVisibility } from "../data-table-column-visibility";

interface Offer {
  number: string;
  customer: string;
  validUntil: string;
}

const OFFERS: Offer[] = [
  { number: "Q-1", customer: "Acme", validUntil: "2027-02-01" },
];

const COLUMNS: ColumnDef<Offer>[] = [
  {
    accessorKey: "number",
    header: "Number",
    meta: { className: "w-24" },
  },
  {
    accessorKey: "customer",
    header: "Customer",
    meta: { className: "w-40" },
  },
  {
    accessorKey: "validUntil",
    header: "Valid until",
    meta: { className: "text-right" },
  },
];

const ONE_HIDEABLE: ColumnDef<Offer>[] = [
  { accessorKey: "number", header: "Number", enableHiding: false },
  { accessorKey: "customer", header: "Customer" },
  { accessorKey: "validUntil", header: "Valid until", enableHiding: false },
];

const TWO_HIDEABLE_AND_FIXED_LAST: ColumnDef<Offer>[] = [
  { accessorKey: "number", header: "Number" },
  { accessorKey: "customer", header: "Customer" },
  {
    id: "actions",
    header: "Actions",
    enableHiding: false,
    enableSorting: false,
  },
];

const NAMED_COLUMNS: ColumnDef<Offer>[] = [
  {
    accessorKey: "number",
    header: "No.",
    meta: { label: "Offer number" },
  },
  { accessorKey: "validUntil", header: "Valid until" },
  { accessorKey: "customer", header: () => <em>Buyer</em> },
  {
    id: "owner",
    header: () => <em>Seller</em>,
    meta: { label: "Account manager" },
  },
];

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

function header(name: string): HTMLElement {
  return screen.getByRole("columnheader", { name });
}

function headerTexts(): (string | null)[] {
  return [...document.querySelectorAll("th")].map((cell) => cell.textContent);
}

function columnsButton(): HTMLElement {
  return screen.getByRole("button", { name: "Columns" });
}

function ControlledOffers() {
  const [visibility, setVisibility] = useState<VisibilityState>({});
  return (
    <DataTable
      columns={COLUMNS}
      data={OFFERS}
      columnVisibility={visibility}
      onColumnVisibilityChange={setVisibility}
    />
  );
}

beforeAll(() => {
  global.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});

describe("the button of columns in a table", () => {
  it.each([
    ["en", "Columns"],
    ["pl", "Kolumny"],
  ] as const)(
    "in %s is one icon named %s, with the same title and no visible text",
    (locale, name) => {
      inLocale(locale, <DataTable columns={COLUMNS} data={OFFERS} />);

      const buttons = screen.getAllByRole("button", { name });
      expect(buttons).toHaveLength(1);
      const [button] = buttons;
      expect(button).toHaveAttribute("title", name);
      expect(button.querySelectorAll("svg")).toHaveLength(1);
      expect(
        within(button).queryByText(/\S/, { ignore: ".sr-only" }),
      ).not.toBeInTheDocument();
      expect(
        [...button.childNodes].filter(
          (node) => node.nodeType === Node.TEXT_NODE,
        ),
      ).toEqual([]);
    },
  );

  it("is outside the table and adds no column header", () => {
    inLocale("en", <DataTable columns={COLUMNS} data={OFFERS} />);

    expect(columnsButton()).toHaveAttribute("title", "Columns");
    expect(columnsButton().closest("table")).toBeNull();
    expect(headerTexts()).toEqual(["Number", "Customer", "Valid until"]);
  });

  it("is there as an icon also when the table has no rows", () => {
    inLocale("en", <DataTable columns={COLUMNS} data={[]} />);

    expect(columnsButton()).toHaveAttribute("title", "Columns");
    expect(header("Valid until")).toHaveClass("pr-10");
  });

  it("is there with exactly two hideable columns", () => {
    inLocale(
      "en",
      <DataTable columns={TWO_HIDEABLE_AND_FIXED_LAST} data={OFFERS} />,
    );

    expect(columnsButton()).toHaveAttribute("title", "Columns");
  });

  it("lies above the sticky cells of the header", () => {
    inLocale("en", <DataTable columns={COLUMNS} data={OFFERS} />);

    const box = columnsButton().closest(".z-20");
    expect(box).not.toBeNull();
    expect(box?.querySelector("table")).toBeNull();
  });

  it("is not there with one hideable column", () => {
    inLocale("en", <DataTable columns={ONE_HIDEABLE} data={OFFERS} />);

    expect(headerTexts()).toEqual(["Number", "Customer", "Valid until"]);
    expect(
      screen.queryByRole("button", { name: "Columns" }),
    ).not.toBeInTheDocument();
  });

  it("is not there when the page controls the visibility", () => {
    inLocale("en", <ControlledOffers />);

    expect(headerTexts()).toEqual(["Number", "Customer", "Valid until"]);
    expect(
      screen.queryByRole("button", { name: "Columns" }),
    ).not.toBeInTheDocument();
  });
});

describe("hiding columns with the button of a table", () => {
  it("a click opens the panel, a switch hides its column and Reset brings it back", async () => {
    const user = userEvent.setup();
    inLocale("en", <DataTable columns={COLUMNS} data={OFFERS} />);

    await user.click(columnsButton());
    await user.click(await screen.findByRole("switch", { name: "Customer" }));

    expect(headerTexts()).toEqual(["Number", "Valid until"]);
    expect(screen.queryByText("Acme")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Reset" }));

    expect(headerTexts()).toEqual(["Number", "Customer", "Valid until"]);
    expect(screen.getByText("Acme")).toBeInTheDocument();
  });

  it.each([
    ["Enter", "{Enter}"],
    ["Space", " "],
  ])(
    "is reached with Tab, opens with %s and a switch works from the keyboard",
    async (_name, key) => {
      const user = userEvent.setup();
      inLocale(
        "en",
        <DataTable columns={COLUMNS} data={OFFERS} enableSorting={false} />,
      );

      await user.tab();
      expect(columnsButton()).toHaveFocus();
      await user.keyboard(key);
      const customer = await screen.findByRole("switch", { name: "Customer" });
      act(() => customer.focus());
      await user.keyboard(" ");

      expect(headerTexts()).toEqual(["Number", "Valid until"]);
    },
  );

  it("stays when every column is hidden, so Reset can bring them back", async () => {
    const user = userEvent.setup();
    inLocale("en", <DataTable columns={COLUMNS} data={OFFERS} />);

    await user.click(columnsButton());
    await user.click(await screen.findByRole("switch", { name: "Number" }));
    await user.click(screen.getByRole("switch", { name: "Customer" }));
    await user.click(screen.getByRole("switch", { name: "Valid until" }));

    expect(headerTexts()).toEqual([]);
    expect(columnsButton()).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Reset" }));

    expect(headerTexts()).toEqual(["Number", "Customer", "Valid until"]);
  });
});

describe("room for the button in the header", () => {
  it("only the last header has it, and every header keeps its own class", () => {
    inLocale("en", <DataTable columns={COLUMNS} data={OFFERS} />);

    expect(header("Valid until")).toHaveClass("pr-10", "text-right");
    expect(header("Number")).toHaveClass("w-24");
    expect(header("Number")).not.toHaveClass("pr-10");
    expect(header("Customer")).toHaveClass("w-40");
    expect(header("Customer")).not.toHaveClass("pr-10");
  });

  it("the last header has it also when that column cannot be hidden", () => {
    inLocale(
      "en",
      <DataTable columns={TWO_HIDEABLE_AND_FIXED_LAST} data={OFFERS} />,
    );

    expect(header("Actions")).toHaveClass("pr-10");
    expect(header("Customer")).not.toHaveClass("pr-10");
    expect(header("Number")).not.toHaveClass("pr-10");
  });

  it("moves to the new last header when the last column is hidden, and back after Reset", async () => {
    const user = userEvent.setup();
    inLocale("en", <DataTable columns={COLUMNS} data={OFFERS} />);

    await user.click(columnsButton());
    await user.click(
      await screen.findByRole("switch", { name: "Valid until" }),
    );

    expect(headerTexts()).toEqual(["Number", "Customer"]);
    const [number, customer] = document.querySelectorAll("th");
    expect(customer).toHaveClass("pr-10", "w-40");
    expect(number).not.toHaveClass("pr-10");

    await user.click(screen.getByRole("button", { name: "Reset" }));

    const [, customerAgain, validUntil] = document.querySelectorAll("th");
    expect(validUntil).toHaveClass("pr-10", "text-right");
    expect(customerAgain).not.toHaveClass("pr-10");
  });

  it.each([
    [
      "one hideable column",
      <DataTable key="one" columns={ONE_HIDEABLE} data={OFFERS} />,
    ],
    ["controlled visibility", <ControlledOffers key="controlled" />],
  ])("no header has it with %s", (_case, table) => {
    inLocale("en", table);

    expect(header("Number")).not.toHaveClass("pr-10");
    expect(header("Customer")).not.toHaveClass("pr-10");
    expect(header("Valid until")).not.toHaveClass("pr-10");
  });
});

describe("names of columns in the panel", () => {
  it.each([
    ["the label before the text of the header", "Offer number", "No."],
    ["the text of the header without a label", "Valid until", "validUntil"],
    ["the id when the header is a function", "customer", "Buyer"],
    ["the label when the header is a function", "Account manager", "owner"],
  ])("shows %s", async (_case, name, otherName) => {
    const user = userEvent.setup();
    inLocale("en", <DataTable columns={NAMED_COLUMNS} data={OFFERS} />);

    await user.click(columnsButton());
    const panel = within(
      await screen.findByRole("dialog", { name: "Show or hide table columns" }),
    );

    expect(panel.getByText(name)).toBeInTheDocument();
    expect(panel.getByRole("switch", { name })).toBeChecked();
    expect(panel.queryByText(otherName)).not.toBeInTheDocument();
    expect(
      panel.queryByRole("switch", { name: otherName }),
    ).not.toBeInTheDocument();
    expect(panel.getAllByRole("switch")).toHaveLength(4);
  });
});

describe("DataTableColumnVisibility used alone", () => {
  it.each([
    ["en", "Columns"],
    ["pl", "Kolumny"],
  ] as const)("in %s shows the text %s and has no title", (locale, text) => {
    inLocale(
      locale,
      <DataTableColumnVisibility
        columns={COLUMNS}
        visibility={{}}
        onVisibilityChange={vi.fn()}
      />,
    );

    const button = screen.getByRole("button", { name: text });
    expect(
      within(button.parentElement!).getByText(text, { ignore: ".sr-only" }),
    ).toBeInTheDocument();
    expect(button).not.toHaveAttribute("title");
  });

  it("with iconOnly is an icon with the name and the title, and still hides a column", async () => {
    const user = userEvent.setup();
    const onVisibilityChange = vi.fn();
    inLocale(
      "en",
      <DataTableColumnVisibility
        iconOnly
        columns={COLUMNS}
        visibility={{ number: false }}
        onVisibilityChange={onVisibilityChange}
      />,
    );

    expect(columnsButton()).toHaveAttribute("title", "Columns");
    expect(
      screen.queryByText("Columns", { ignore: ".sr-only" }),
    ).not.toBeInTheDocument();
    await user.click(columnsButton());
    await user.click(await screen.findByRole("switch", { name: "Customer" }));

    expect(onVisibilityChange.mock.calls).toEqual([
      [{ number: false, customer: false }],
    ]);
  });
});
