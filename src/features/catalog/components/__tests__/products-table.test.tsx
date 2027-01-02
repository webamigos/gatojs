import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const { current } = vi.hoisted(() => ({
  current: { params: new URLSearchParams() },
}));

vi.mock("next/navigation", () => ({
  useSearchParams: () => current.params,
}));
vi.mock("sonner", async () => ({
  toast: (await import("./catalog-ui-fixture")).toast,
}));
vi.mock(
  "@/i18n/routing",
  async () => (await import("./catalog-ui-fixture")).routing,
);
vi.mock(
  "../../services/commands/archive-product-command",
  async () =>
    (await import("./catalog-ui-fixture")).commandFiles.archiveProduct,
);
vi.mock(
  "../../services/commands/restore-product-command",
  async () =>
    (await import("./catalog-ui-fixture")).commandFiles.restoreProduct,
);

import { answerQuestion } from "@/test/confirm-dialog";
import type { ProductRow } from "../../contracts/catalog.types";
import type { ProductListFilters } from "../../contracts/product-list.schemas";
import { ProductsTable } from "../products-table";
import {
  button,
  commands,
  inCatalogApp,
  navigate,
  OTHER_PRODUCT_ID,
  prepareBrowser,
  PRODUCT_ID,
  resetCatalogUi,
} from "./catalog-ui-fixture";

const DESK: ProductRow = {
  id: PRODUCT_ID,
  name: "Oak desk",
  codes: ["DESK-S", "DESK-M", "DESK-L"],
  unitName: "pcs",
  taxRateName: "Full",
};

const PAINT: ProductRow = {
  id: OTHER_PRODUCT_ID,
  name: "Paint",
  codes: ["RED", "GREEN", "BLUE", "WHITE", "BLACK"],
  unitName: "l",
  taxRateName: "Reduced",
};

const EMPTY_TEXTS = [
  "No products yet. Add the first one.",
  "No products yet.",
  "No product matches the search.",
  "The archive is empty.",
];

interface TableOptions {
  filters?: Partial<ProductListFilters>;
  canEdit?: boolean;
  query?: string;
}

function openTable(
  rows: ProductRow[],
  { filters, canEdit = true, query = "" }: TableOptions = {},
) {
  current.params = new URLSearchParams(query);
  render(
    inCatalogApp(
      <ProductsTable
        result={{
          items: rows,
          totalItems: rows.length,
          totalPages: 1,
          currentPage: 1,
          pageSize: 50,
        }}
        filters={{
          page: 1,
          pageSize: 50,
          search: undefined,
          sortBy: "name",
          sortDir: "asc",
          archived: false,
          ...filters,
        }}
        canEdit={canEdit}
      />,
    ),
  );
  return userEvent.setup();
}

function row(name: RegExp) {
  return within(screen.getByRole("row", { name }));
}

function header(name: string) {
  return within(screen.getByRole("columnheader", { name }));
}

beforeAll(prepareBrowser);

beforeEach(resetCatalogUi);

describe("the list of products", () => {
  it("has a row for each product: a link, the unit and the tax rate", () => {
    openTable([DESK, PAINT]);

    expect(screen.getByRole("link", { name: "Oak desk" })).toHaveAttribute(
      "href",
      "/catalog/products/0190a000-0000-7000-8000-000000000001",
    );
    expect(screen.getByRole("link", { name: "Paint" })).toHaveAttribute(
      "href",
      "/catalog/products/0190a000-0000-7000-8000-000000000002",
    );
    for (const value of ["l", "Reduced"]) {
      expect(row(/Paint/).getByRole("cell", { name: value })).toBeVisible();
    }
    for (const name of ["Name", "Code", "Unit", "Tax rate"]) {
      expect(screen.getByRole("columnheader", { name })).toBeInTheDocument();
    }
  });

  it("has all of three codes", () => {
    openTable([DESK]);

    const codes = row(/Oak desk/).getByRole("cell", { name: /DESK-S/ });
    expect(codes).toHaveTextContent(/DESK-S.*DESK-M.*DESK-L$/);
  });

  it("has the first three of more codes and the number of the others", () => {
    openTable([PAINT]);

    const codes = row(/Paint/).getByRole("cell", { name: /RED/ });
    expect(codes).toHaveTextContent(/^RED.*GREEN.*BLUE.*\+2$/);
    expect(codes).not.toHaveTextContent(/WHITE|BLACK/);
  });

  it("is searched by code or name, from the first page", async () => {
    const user = openTable([DESK], { query: "page=3" });

    await user.type(
      screen.getByRole("searchbox", { name: "Search by code or name" }),
      "desk{Enter}",
    );

    expect(navigate.mock.calls).toEqual([["/catalog/products?search=desk"]]);
  });

  it("opens the archive", async () => {
    const user = openTable([DESK]);

    await user.click(button("Archived"));

    expect(navigate.mock.calls).toEqual([["/catalog/products?archived=true"]]);
  });

  it("can be sorted by name only", async () => {
    const user = openTable([DESK]);
    for (const name of ["Code", "Unit", "Tax rate", "Actions"]) {
      expect(header(name).queryByRole("button")).toBeNull();
    }

    await user.click(header("Name").getByRole("button"));

    expect(navigate.mock.calls).toEqual([
      ["/catalog/products?sortBy=name&sortDir=desc"],
    ]);
  });
});

describe("archiving from the list of products", () => {
  it("archives the product of the row after a question", async () => {
    const user = openTable([DESK, PAINT]);

    await user.click(button("Archive: Paint"));
    await answerQuestion("Archive this record?", "Archive");

    await waitFor(() => expect(commands.archiveProduct).toHaveBeenCalledOnce());
    expect(commands.archiveProduct.mock.calls[0]?.[0]).toEqual({
      recordId: "0190a000-0000-7000-8000-000000000002",
    });
    expect(screen.queryByRole("button", { name: /^Restore/ })).toBeNull();
  });

  it("restores the product of the row in the archive", async () => {
    const user = openTable([DESK, PAINT], { filters: { archived: true } });

    await user.click(button("Restore: Paint"));

    await waitFor(() => expect(commands.restoreProduct).toHaveBeenCalledOnce());
    expect(commands.restoreProduct.mock.calls[0]?.[0]).toEqual({
      recordId: "0190a000-0000-7000-8000-000000000002",
    });
    expect(screen.queryByRole("button", { name: /^Archive:/ })).toBeNull();
  });

  it.each([false, true])(
    "is not offered without the permission, with archived=%s",
    (archived) => {
      openTable([DESK], { canEdit: false, filters: { archived } });

      expect(screen.getByRole("link", { name: "Oak desk" })).toBeVisible();
      expect(
        screen.queryByRole("button", { name: /^(Archive|Restore):/ }),
      ).toBeNull();
    },
  );
});

describe("an empty list of products", () => {
  it.each([
    [
      "asks a person who may edit for the first one",
      "No products yet. Add the first one.",
      { canEdit: true },
    ],
    [
      "asks a person who may not edit for nothing",
      "No products yet.",
      { canEdit: false },
    ],
    [
      "says that the search found nothing",
      "No product matches the search.",
      { filters: { search: "zzz" } },
    ],
    [
      "says that the archive is empty",
      "The archive is empty.",
      { filters: { archived: true } },
    ],
    [
      "says that the search in the archive found nothing",
      "No product matches the search.",
      { filters: { archived: true, search: "zzz" } },
    ],
  ])("%s", (_, text, options: TableOptions) => {
    openTable([], options);

    expect(
      EMPTY_TEXTS.filter((known) => screen.queryByText(known) !== null),
    ).toEqual([text]);
  });
});
