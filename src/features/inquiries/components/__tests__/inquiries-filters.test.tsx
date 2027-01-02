import { screen } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock(
  "@/i18n/routing",
  async () => (await import("./inquiries-ui-fixture")).routing,
);
vi.mock(
  "next/navigation",
  async () => (await import("./inquiries-ui-fixture")).navigation,
);

import type { InquiryListFilters } from "../../contracts/inquiry-list.schemas";
import { FORMS, openTable } from "./inquiries-table-fixture";
import {
  button,
  chooseIn,
  MARTA_ID,
  navigate,
  OTHER_FORM_ID,
  prepareBrowser,
  resetInquiriesUi,
} from "./inquiries-ui-fixture";
import { FIRST } from "./inquiry-data";

const WAITING = "No inquiry is waiting.";
const NONE_FOUND = "No inquiry fits these filters.";

const filter = (placeholder: string) =>
  screen.getByPlaceholderText(placeholder);

beforeAll(prepareBrowser);

beforeEach(resetInquiriesUi);

describe("the filters of the list of inquiries", () => {
  it("offer every status and all of them, next to the open ones at the start", async () => {
    const user = openTable([FIRST]);
    expect(filter("New and in progress")).toHaveValue("");

    await user.click(filter("New and in progress"));

    await screen.findByRole("option", { name: "Spam" });
    expect(
      screen.getAllByRole("option").map(({ textContent }) => textContent),
    ).toEqual(["New", "In progress", "Done", "Spam", "All except spam"]);
  });

  it.each([
    ["New and in progress", "Done", "status=done"],
    ["New and in progress", "Spam", "status=spam"],
    ["New and in progress", "All except spam", "status=all"],
    [
      "All people",
      "Marta Nowak",
      "ownerId=0190a000-0000-7000-8000-0000000000c2",
    ],
    ["All forms", "Old fair", "formId=0190a000-0000-7000-8000-000000000002"],
  ])(
    "put the choice from “%s”, %s, in the address, on the first page, next to the others",
    async (placeholder, option, added) => {
      const user = openTable([FIRST], {
        query: "search=anna&page=3",
        filters: { search: "anna" },
      });

      await chooseIn(user, filter(placeholder), option);

      expect(navigate.mock.calls).toEqual([
        [`/inquiries?search=anna&${added}`],
      ]);
    },
  );

  it.each<[string, string, string, Partial<InquiryListFilters>]>([
    ["New and in progress", "Spam", "status=spam", { status: "spam" }],
    ["New and in progress", "All except spam", "status=all", { status: "all" }],
    ["All people", "Marta Nowak", `ownerId=${MARTA_ID}`, { ownerId: MARTA_ID }],
    [
      "All forms",
      "Old fair",
      `formId=${OTHER_FORM_ID}`,
      { formId: OTHER_FORM_ID },
    ],
  ])(
    "show the choice from “%s”, %s, and take it out of the address",
    async (placeholder, shown, query, filters) => {
      const user = openTable([FIRST], { query: `${query}&page=2`, filters });
      expect(filter(placeholder)).toHaveValue(shown);

      await user.click(button("Clear"));

      expect(navigate.mock.calls).toEqual([["/inquiries"]]);
    },
  );

  it.each([
    [0, 0],
    [1, 0],
    [2, 1],
  ])("with %i forms have the filter of a form %i times", (count, times) => {
    openTable([FIRST], { forms: FORMS.slice(0, count) });

    expect(filter("All people")).toBeInTheDocument();
    expect(screen.queryAllByPlaceholderText("All forms")).toHaveLength(times);
  });

  it("search by name, email or company, on the first page", async () => {
    const user = openTable([FIRST], { query: "status=done&page=2" });

    await user.type(
      screen.getByRole("searchbox", {
        name: "Search by name, email or company",
      }),
      "anna@example.com{Enter}",
    );

    expect(navigate.mock.calls).toEqual([
      ["/inquiries?status=done&search=anna%40example.com"],
    ]);
  });

  it("have every control with a name", () => {
    openTable([FIRST]);

    for (const placeholder of [
      "New and in progress",
      "All people",
      "All forms",
    ]) {
      expect(filter(placeholder)).toHaveAccessibleName();
    }
  });
});

describe("an empty list of inquiries", () => {
  it.each<[string, string, Partial<InquiryListFilters>]>([
    ["that nothing waits", WAITING, {}],
    ["that the search found nothing", NONE_FOUND, { search: "zzz" }],
    ["that the status has nothing", NONE_FOUND, { status: "spam" }],
    ["that the person has nothing", NONE_FOUND, { ownerId: MARTA_ID }],
    ["that the form has nothing", NONE_FOUND, { formId: OTHER_FORM_ID }],
  ])("says %s, and the filters stay", (_, text, filters) => {
    openTable([], { filters });

    expect(
      [WAITING, NONE_FOUND].filter(
        (known) => screen.queryByText(known) !== null,
      ),
    ).toEqual([text]);
    expect(filter("New and in progress")).toBeInTheDocument();
  });

  it("is in Polish for a Polish address", () => {
    openTable([], { locale: "pl" });

    expect(screen.getByText("Żadne zapytanie nie czeka.")).toBeInTheDocument();
  });

  it("has none of these texts when there is an inquiry", () => {
    openTable([FIRST]);

    expect(screen.getByRole("link", { name: "Anna Kowalska" })).toBeVisible();
    expect(screen.queryByText(WAITING)).toBeNull();
    expect(screen.queryByText(NONE_FOUND)).toBeNull();
  });
});
