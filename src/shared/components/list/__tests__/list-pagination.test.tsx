import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import enMessages from "@/app/messages/en.json";
import plMessages from "@/app/messages/pl.json";
import { TestIntlProvider } from "@/test/intl";

const { stableRouter, currentSearch } = vi.hoisted(() => ({
  stableRouter: { push: vi.fn(), replace: vi.fn(), refresh: vi.fn() },
  currentSearch: { value: "" },
}));

vi.mock("@/i18n/routing", () => ({ useRouter: () => stableRouter }));
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(currentSearch.value),
}));

import { useListUrlParams } from "@/shared/hooks/use-list-url-params";
import { ListPagination, type ListPaginationProps } from "../list-pagination";

const PAGE_TWO_OF_THREE = {
  items: [],
  totalItems: 120,
  totalPages: 3,
  currentPage: 2,
  pageSize: 50,
};

type Props = Partial<Omit<ListPaginationProps, "update">>;

function PeoplePagination(props: Props) {
  const { update } = useListUrlParams("/users");
  return (
    <ListPagination result={PAGE_TWO_OF_THREE} {...props} update={update} />
  );
}

function renderPagination(props: Props = {}, locale: "en" | "pl" = "en") {
  return render(
    <TestIntlProvider
      locale={locale}
      messages={locale === "en" ? enMessages : plMessages}
    >
      <PeoplePagination {...props} />
    </TestIntlProvider>,
  );
}

function pushedParams(): Record<string, string> {
  expect(stableRouter.push).toHaveBeenCalledTimes(1);
  const url = new URL(
    String(stableRouter.push.mock.calls[0][0]),
    "http://test",
  );
  expect(url.pathname).toBe("/users");
  return Object.fromEntries(url.searchParams);
}

async function offeredSizes(name: string): Promise<(string | null)[]> {
  const user = userEvent.setup();
  await user.click(screen.getByRole("combobox", { name }));
  const options = await screen.findAllByRole("option");
  return options.map((option) => option.textContent);
}

beforeAll(() => {
  Element.prototype.scrollIntoView = () => {};
});

beforeEach(() => {
  currentSearch.value = "search=jan&sortBy=name&pageSize=50&page=2";
});

describe("ListPagination", () => {
  it.each([
    ["en", "51–100 of 120", "Rows per page", "Previous", "Next"],
    ["pl", "51–100 z 120", "Wierszy na stronę", "Poprzednia", "Następna"],
  ] as const)(
    "shows the range and the shared labels in %s",
    (locale, range, sizeLabel, previous, next) => {
      renderPagination({}, locale);

      expect(screen.getByText(range)).toBeInTheDocument();
      expect(
        screen.getByRole("combobox", { name: sizeLabel }),
      ).toHaveTextContent("50");
      expect(screen.getByRole("button", { name: previous })).toBeEnabled();
      expect(screen.getByRole("button", { name: next })).toBeEnabled();
    },
  );

  it.each([
    ["en", 5000, 1, "1–50 of 5,000"],
    ["en", 5000, 100, "4,951–5,000 of 5,000"],
    ["pl", 5000, 1, "1–50 z 5000"],
    ["pl", 12000, 240, "11 951–12 000 z 12 000"],
  ] as const)(
    "writes large numbers as %s does: %i rows, page %i",
    (locale, totalItems, currentPage, range) => {
      renderPagination(
        {
          result: {
            items: [],
            totalItems,
            totalPages: totalItems / 50,
            currentPage,
            pageSize: 50,
          },
        },
        locale,
      );

      expect(screen.getByText(range)).toBeInTheDocument();
    },
  );

  it("the next page keeps the other parameters", async () => {
    const user = userEvent.setup();
    renderPagination();

    await user.click(screen.getByRole("button", { name: "Next" }));

    expect(pushedParams()).toEqual({
      search: "jan",
      sortBy: "name",
      pageSize: "50",
      page: "3",
    });
  });

  it("another page size drops the page and keeps the other parameters", async () => {
    const user = userEvent.setup();
    renderPagination();

    await user.click(screen.getByRole("combobox", { name: "Rows per page" }));
    await user.click(await screen.findByRole("option", { name: "100" }));

    expect(pushedParams()).toEqual({
      search: "jan",
      sortBy: "name",
      pageSize: "100",
    });
  });

  it("counts from the page that was shown, not from the page in the address", async () => {
    const user = userEvent.setup();
    currentSearch.value = "page=9";
    renderPagination({ result: { ...PAGE_TWO_OF_THREE, currentPage: 3 } });

    expect(screen.getByText("101–120 of 120")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Next" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Previous" }));

    expect(pushedParams()).toEqual({ page: "2" });
  });

  it("offers 25, 50 and 100 rows", async () => {
    renderPagination();

    expect(await offeredSizes("Rows per page")).toEqual(["25", "50", "100"]);
  });

  it("takes the sizes and the labels of the list that uses it", async () => {
    renderPagination({
      pageSizeOptions: [10, 50],
      resultsLabel: (from, to, total) => `${from} to ${to} (${total})`,
      pageSizeLabel: "Entries per page",
      previousLabel: "Back",
      nextLabel: "Forward",
    });

    expect(screen.getByText("51 to 100 (120)")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Back" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Forward" })).toBeInTheDocument();
    expect(await offeredSizes("Entries per page")).toEqual(["10", "50"]);
  });

  it("shows no page size select when the only size is the current one", async () => {
    const user = userEvent.setup();
    currentSearch.value = "search=jan";
    renderPagination({
      result: {
        items: [],
        totalItems: 50,
        totalPages: 3,
        currentPage: 1,
        pageSize: 24,
      },
      pageSizeOptions: [24],
    });

    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
    expect(screen.queryByText("Rows per page")).not.toBeInTheDocument();
    expect(screen.getByText("1–24 of 50")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Previous" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Next" }));

    expect(pushedParams()).toEqual({ search: "jan", page: "2" });
  });

  it("lets a person leave a size that the list does not offer", async () => {
    const user = userEvent.setup();
    currentSearch.value = "search=jan&pageSize=10&page=2";
    renderPagination({
      result: {
        items: [],
        totalItems: 50,
        totalPages: 5,
        currentPage: 2,
        pageSize: 10,
      },
      pageSizeOptions: [24],
    });

    await user.click(screen.getByRole("combobox", { name: "Rows per page" }));
    await user.click(await screen.findByRole("option", { name: "24" }));

    expect(pushedParams()).toEqual({ search: "jan", pageSize: "24" });
  });

  it("shows the page size select when two sizes are offered", () => {
    renderPagination({
      result: {
        items: [],
        totalItems: 50,
        totalPages: 5,
        currentPage: 1,
        pageSize: 10,
      },
      pageSizeOptions: [10, 25],
    });

    expect(screen.getByText("Rows per page")).toBeInTheDocument();
    expect(
      screen.getByRole("combobox", { name: "Rows per page" }),
    ).toHaveTextContent("10");
  });
});
