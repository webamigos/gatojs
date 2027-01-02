import { screen, waitFor } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("sonner", async () => ({
  toast: (await import("./quotes-ui-fixture")).toast,
}));
vi.mock(
  "@/i18n/routing",
  async () => (await import("./quotes-ui-fixture")).routing,
);
vi.mock(
  "../../services/commands/create-quote-command",
  async () => (await import("./quotes-ui-fixture")).commandFiles.createQuote,
);
vi.mock(
  "../../services/commands/update-draft-command",
  async () => (await import("./quotes-ui-fixture")).commandFiles.updateDraft,
);

import type { NewCustomer } from "../../contracts/quote.types";
import { QuoteForm } from "../quote-form";
import { CABLE, CHOICES, DRAFT } from "./quote-data";
import {
  askedOptions,
  chooseProduct,
  questions,
  resetQuoteForm,
  saveDraft,
  sentQuote,
} from "./quote-form-fixture";
import {
  ANNA_ID,
  asksBeforeLeaving,
  chooseIn,
  combobox,
  commands,
  EWA_ID,
  NORTHWIND_ID,
  open,
  OWNERS,
  prepareBrowser,
  radio,
  type User,
} from "./quotes-ui-fixture";

const NORTHWIND = { id: NORTHWIND_ID, name: "Northwind Traders" };
const ANNA = { id: ANNA_ID, name: "Anna Kowalska" };
const EWA = { id: EWA_ID, name: "Ewa Adamska" };

const openFor = (customer: NewCustomer | null): User =>
  open(<QuoteForm choices={CHOICES} owners={OWNERS} customer={customer} />);

beforeAll(prepareBrowser);

beforeEach(resetQuoteForm);

describe("a new quote for a company that is already chosen", () => {
  it("has its name and the name of the recipient without a search", () => {
    openFor({ company: NORTHWIND, person: ANNA });

    expect(radio("Company")).toBeChecked();
    expect(combobox(/^Company/)).toHaveValue("Northwind Traders");
    expect(combobox(/^Recipient/)).toHaveValue("Anna Kowalska");
    expect(askedOptions).toEqual([]);
  });

  it("is saved for them and counted with the prices of the company", async () => {
    const user = openFor({ company: NORTHWIND, person: ANNA });
    await chooseProduct(user, 1, CABLE);
    await waitFor(() =>
      expect(questions().at(-1)).toMatchObject({
        companyId: "0190a000-0000-7000-8000-000000000301",
      }),
    );

    await saveDraft(user);

    await waitFor(() => expect(commands.createQuote).toHaveBeenCalledOnce());
    expect(sentQuote()).toMatchObject({
      companyId: "0190a000-0000-7000-8000-000000000301",
      personId: "0190a000-0000-7000-8000-000000000401",
    });
  });

  it("can be without a recipient, who can then be chosen", async () => {
    const user = openFor({ company: NORTHWIND, person: null });
    expect(combobox(/^Company/)).toHaveValue("Northwind Traders");
    expect(combobox(/^Recipient/)).toHaveValue("");
    expect(combobox(/^Recipient/)).toBeEnabled();

    await chooseIn(user, combobox(/^Recipient/), "ewa", "Ewa Adamska");
    await chooseProduct(user, 1, CABLE);
    await saveDraft(user);

    await waitFor(() => expect(commands.createQuote).toHaveBeenCalledOnce());
    expect(sentQuote()).toMatchObject({
      companyId: "0190a000-0000-7000-8000-000000000301",
      personId: "0190a000-0000-7000-8000-000000000402",
    });
  });

  it("loses the recipient when another company is chosen", async () => {
    const user = openFor({ company: NORTHWIND, person: ANNA });

    await chooseIn(user, combobox(/^Company/), "cont", "Contoso");

    expect(combobox(/^Recipient/)).toHaveValue("");
    await chooseProduct(user, 1, CABLE);
    await saveDraft(user);
    await waitFor(() => expect(commands.createQuote).toHaveBeenCalledOnce());
    expect(sentQuote()).toMatchObject({
      companyId: "0190a000-0000-7000-8000-000000000302",
      personId: null,
    });
  });
});

describe("a new quote for a private person who is already chosen", () => {
  it("has the choice of a private person and the name", () => {
    openFor({ company: null, person: EWA });

    expect(radio("Private person")).toBeChecked();
    expect(combobox(/^Person/)).toHaveValue("Ewa Adamska");
    expect(screen.queryByRole("combobox", { name: /^Company/ })).toBeNull();
    expect(askedOptions).toEqual([]);
  });

  it("is saved for this person and no company", async () => {
    const user = openFor({ company: null, person: EWA });
    await chooseProduct(user, 1, CABLE);

    await saveDraft(user);

    await waitFor(() => expect(commands.createQuote).toHaveBeenCalledOnce());
    expect(sentQuote()).toMatchObject({
      companyId: null,
      personId: "0190a000-0000-7000-8000-000000000402",
    });
  });

  it("loses the person when the customer becomes a company", async () => {
    const user = openFor({ company: null, person: EWA });

    await user.click(radio("Company"));

    expect(combobox(/^Company/)).toHaveValue("");
    expect(combobox(/^Recipient/)).toHaveValue("");
    await user.click(radio("Private person"));
    expect(combobox(/^Person/)).toHaveValue("");
  });
});

describe("a new quote with and without a chosen customer", () => {
  it.each<[string, NewCustomer | null]>([
    ["a company", { company: NORTHWIND, person: ANNA }],
    ["a private person", { company: null, person: EWA }],
    ["nobody", null],
  ])("for %s can be left without a question", (_, customer) => {
    openFor(customer);

    expect(combobox(/^Salesperson/)).toHaveValue("Olga Owner");
    expect(asksBeforeLeaving()).toBe(false);
  });

  it("can be left without a question after a person was chosen and taken back", async () => {
    const user = openFor(null);
    await user.click(radio("Private person"));
    await chooseIn(user, combobox(/^Person/), "ewa", "Ewa Adamska");
    expect(asksBeforeLeaving()).toBe(true);

    await user.click(radio("Company"));

    expect(combobox(/^Recipient/)).toHaveValue("");
    expect(asksBeforeLeaving()).toBe(false);
  });

  it("starts as before when nobody is chosen", () => {
    openFor(null);

    expect(radio("Company")).toBeChecked();
    expect(combobox(/^Company/)).toHaveValue("");
    expect(combobox(/^Recipient/)).toHaveValue("");
    expect(combobox(/^Recipient/)).toBeDisabled();
  });
});

describe("a saved quote", () => {
  it("keeps its own customer", () => {
    open(
      <QuoteForm
        quote={DRAFT}
        choices={CHOICES}
        owners={OWNERS}
        customer={{ company: null, person: EWA }}
      />,
    );

    expect(radio("Company")).toBeChecked();
    expect(combobox(/^Company/)).toHaveValue("Northwind Traders");
  });
});
