import { screen, within } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock(
  "@/i18n/routing",
  async () => (await import("./inquiries-ui-fixture")).routing,
);
vi.mock(
  "next/navigation",
  async () => (await import("./inquiries-ui-fixture")).navigation,
);

import type { InquiryStatus } from "../../contracts/inquiry-status";
import { openTable } from "./inquiries-table-fixture";
import {
  button,
  navigate,
  prepareBrowser,
  resetInquiriesUi,
} from "./inquiries-ui-fixture";
import { FIRST, SECOND } from "./inquiry-data";

const row = (name: RegExp) => screen.getByRole("row", { name });
const header = (name: string) => screen.getByRole("columnheader", { name });

beforeAll(prepareBrowser);

beforeEach(resetInquiriesUi);

describe("the list of inquiries", () => {
  it("has a row for each inquiry, with a link to its page", () => {
    openTable([FIRST, SECOND]);

    expect(screen.getByRole("link", { name: "Anna Kowalska" })).toHaveAttribute(
      "href",
      "/inquiries/0190a000-0000-7000-8000-000000000101",
    );
    expect(
      screen.getByRole("link", { name: "jan@example.com" }),
    ).toHaveAttribute(
      "href",
      "/inquiries/0190a000-0000-7000-8000-000000000102",
    );
  });

  it("shows the order in which the inquiries came from the server", () => {
    openTable([SECOND, FIRST]);

    expect(
      screen.getAllByRole("link").map(({ textContent }) => textContent),
    ).toEqual(["jan@example.com", "Anna Kowalska"]);
  });

  it.each([
    "Northwind Traders",
    "Website",
    "In progress",
    "Marta Nowak",
    "2/28/27, 10:30 PM",
  ])(
    "has %s in the row, with the time in the zone of the organization",
    (value) => {
      openTable([FIRST]);

      expect(row(/Anna Kowalska/)).toHaveTextContent(value);
    },
  );

  it("is in the language of the page", () => {
    openTable([FIRST], { locale: "pl" });

    expect(row(/Anna Kowalska/)).toHaveTextContent("W toku");
    expect(row(/Anna Kowalska/)).toHaveTextContent("28.02.2027, 22:30");
    expect(
      screen
        .getAllByRole("columnheader")
        .map(({ textContent }) => textContent)
        .toSorted(),
    ).toEqual(["Firma", "Formularz", "Od", "Otrzymano", "Prowadzi", "Status"]);
  });

  it("says that nobody is in charge and that there is no company", () => {
    openTable([SECOND]);

    const cells = within(row(/jan@example.com/))
      .getAllByRole("cell")
      .map(({ textContent }) => textContent ?? "");
    expect(
      cells.filter((text) => ["Nobody", "Not given", "–"].includes(text)),
    ).toHaveLength(2);
  });

  it.each([
    ["en", "Personal data removed"],
    ["pl", "Dane osobowe usunięte"],
  ] as const)(
    "opens in %s also an inquiry without the personal data of the sender",
    (locale, name) => {
      openTable([{ ...SECOND, sender: null }], { locale });

      expect(screen.getByRole("link", { name })).toHaveAttribute(
        "href",
        "/inquiries/0190a000-0000-7000-8000-000000000102",
      );
    },
  );

  it.each<[InquiryStatus, string, string]>([
    ["new", "New", "info"],
    ["in_progress", "In progress", "warning"],
    ["done", "Done", "success"],
    ["spam", "Spam", "outline"],
  ])("names the status %s", (status, text, variant) => {
    openTable([{ ...FIRST, status }]);

    expect(
      within(row(/Anna Kowalska/)).getByText(text, { selector: "span" }),
    ).toHaveAttribute("data-variant", variant);
  });
});

describe("the order of the list of inquiries", () => {
  it("is from the oldest, and only the time can change it", () => {
    openTable([FIRST]);

    expect(header("Received")).toHaveAttribute("aria-sort", "ascending");
    for (const name of ["From", "Company", "Form", "Status", "In charge"]) {
      expect(within(header(name)).queryByRole("button")).toBeNull();
    }
  });

  it("is turned around with one click, and the filters stay", async () => {
    const user = openTable([FIRST], { query: "status=done&page=2" });

    await user.click(within(header("Received")).getByRole("button"));

    expect(navigate.mock.calls).toEqual([
      ["/inquiries?status=done&sortBy=createdAt&sortDir=desc"],
    ]);
  });

  it("goes back to the oldest first with the next click", async () => {
    const user = openTable([FIRST], {
      query: "sortBy=createdAt&sortDir=desc",
      filters: { sortDir: "desc" },
    });
    expect(header("Received")).toHaveAttribute("aria-sort", "descending");

    await user.click(within(header("Received")).getByRole("button"));

    expect(navigate).toHaveBeenCalledOnce();
    expect(["/inquiries", "/inquiries?sortBy=createdAt&sortDir=asc"]).toContain(
      navigate.mock.calls[0]?.[0],
    );
  });
});

describe("the pages of the list of inquiries", () => {
  it("can be turned, and the filters stay", async () => {
    const user = openTable([FIRST], { totalItems: 51, query: "status=spam" });

    await user.click(button("Next"));

    expect(navigate.mock.calls).toEqual([["/inquiries?status=spam&page=2"]]);
  });
});
