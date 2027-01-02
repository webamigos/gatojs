import { screen } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next-intl/server", async () => ({
  ...(await import("../../__tests__/quotes-pages-fixture")).pageIntl,
}));
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/env", () => ({ env: { MULTI_ORG: true } }));
vi.mock("@/gato.config", async () => ({
  ...(await import("../../__tests__/quotes-pages-fixture")).config,
}));
vi.mock("@/modules.data.generated", async () => ({
  ...(await import("../../__tests__/quotes-pages-fixture")).registry,
}));
vi.mock("@/shared/lib/auth/require-module-access", async () => ({
  ...(await import("../../__tests__/quotes-pages-fixture")).session,
}));
vi.mock(
  "@/features/quotes/services/queries/get-form-choices-query",
  async () =>
    (await import("../../__tests__/quotes-pages-fixture")).queryFiles.choices,
);
vi.mock(
  "@/features/quotes/services/queries/list-salespeople-query",
  async () =>
    (await import("../../__tests__/quotes-pages-fixture")).queryFiles
      .salespeople,
);
vi.mock(
  "@/features/quotes/services/queries/get-new-customer-query",
  async () =>
    (await import("../../__tests__/quotes-pages-fixture")).queryFiles.customer,
);
vi.mock("sonner", async () => ({
  toast: (
    await import("@/features/quotes/components/__tests__/quotes-ui-fixture")
  ).toast,
}));
vi.mock(
  "@/i18n/routing",
  async () =>
    (await import("@/features/quotes/components/__tests__/quotes-ui-fixture"))
      .routing,
);
vi.mock(
  "@/features/quotes/services/commands/create-quote-command",
  async () =>
    (await import("@/features/quotes/components/__tests__/quotes-ui-fixture"))
      .commandFiles.createQuote,
);
vi.mock(
  "@/features/quotes/services/commands/update-draft-command",
  async () =>
    (await import("@/features/quotes/components/__tests__/quotes-ui-fixture"))
      .commandFiles.updateDraft,
);

import {
  combobox,
  prepareBrowser,
  radio,
  type Locale,
} from "@/features/quotes/components/__tests__/quotes-ui-fixture";
import {
  NOT_FOUND,
  queries,
  readQueries,
  resetPages,
  showPage,
  signInAs,
  signOut,
} from "../../__tests__/quotes-pages-fixture";
import NewQuotePage from "../page";

const NORTHWIND = {
  id: "0190a000-0000-7000-8000-000000000301",
  name: "Northwind Traders",
};
const ANNA = {
  id: "0190a000-0000-7000-8000-000000000401",
  name: "Anna Kowalska",
};

const page = (
  locale: Locale = "en",
  searchParams: Record<string, string | string[]> = {},
) =>
  NewQuotePage({
    params: Promise.resolve({ locale }),
    searchParams: Promise.resolve(searchParams),
  });

beforeAll(prepareBrowser);

beforeEach(resetPages);

describe("/quotes/new", () => {
  it.each([
    ["en", "New quote", "Quotes", "Save the draft"],
    ["pl", "Nowa oferta", "Oferty", "Zapisz szkic"],
  ] as const)(
    "has a heading, a way back and the form in %s",
    async (locale, title, back, save) => {
      showPage(await page(locale), locale);

      expect(
        screen.getByRole("heading", { level: 1, name: title }),
      ).toBeInTheDocument();
      expect(screen.getByRole("link", { name: back })).toHaveAttribute(
        "href",
        "/quotes",
      );
      expect(screen.getByRole("button", { name: save })).toBeVisible();
    },
  );

  it.each(["owner", "seller"] as const)(
    "starts with the defaults for the %s",
    async (person) => {
      signInAs(person);

      showPage(await page());

      expect(screen.getByRole("textbox", { name: /^Valid until/ })).toHaveValue(
        "03/31/2027",
      );
      expect(
        screen.getByRole("combobox", { name: /^Salesperson/ }),
      ).toHaveValue("Olga Owner");
    },
  );

  it.each(["reader", "manager", "stranger"] as const)(
    "does not exist for the %s, who may not edit",
    async (person) => {
      signInAs(person);

      await expect(page()).rejects.toMatchObject(NOT_FOUND);
      expect(readQueries()).toEqual([]);
    },
  );

  it("reads nothing for a visitor without a session", async () => {
    signOut();

    await expect(page()).rejects.toThrow("NEXT_REDIRECT /sign-in");
    expect(readQueries()).toEqual([]);
  });
});

describe("/quotes/new with a customer in the address", () => {
  it.each([
    [{ companyId: NORTHWIND.id, personId: ANNA.id }],
    [{ companyId: [NORTHWIND.id, "other"] }],
    [{}],
  ])("asks for the customer with the address as it is: %j", async (params) => {
    await page("en", params);

    expect(queries.customer.mock.calls).toEqual([[params]]);
  });

  it("starts with the company and the recipient", async () => {
    queries.customer.mockResolvedValue({ company: NORTHWIND, person: ANNA });

    showPage(await page());

    expect(radio("Company")).toBeChecked();
    expect(combobox(/^Company/)).toHaveValue("Northwind Traders");
    expect(combobox(/^Recipient/)).toHaveValue("Anna Kowalska");
  });

  it("starts with a private person", async () => {
    queries.customer.mockResolvedValue({ company: null, person: ANNA });

    showPage(await page());

    expect(radio("Private person")).toBeChecked();
    expect(combobox(/^Person/)).toHaveValue("Anna Kowalska");
  });

  it("starts empty when the query finds no customer", async () => {
    showPage(await page("en", { companyId: NORTHWIND.id }));

    expect(radio("Company")).toBeChecked();
    expect(combobox(/^Company/)).toHaveValue("");
    expect(combobox(/^Recipient/)).toHaveValue("");
  });

  it("does not exist for a person who may not edit, and reads no customer", async () => {
    signInAs("reader");

    await expect(page("en", { companyId: NORTHWIND.id })).rejects.toMatchObject(
      NOT_FOUND,
    );
    expect(queries.customer).not.toHaveBeenCalled();
  });
});
