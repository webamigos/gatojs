import { screen, waitFor, within } from "@testing-library/react";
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

import { createQuoteSchema } from "../../contracts/quote.schemas";
import { CABLE } from "./quote-data";
import {
  askedOptions,
  askPreview,
  chooseProduct,
  fillNewQuote,
  fillTypedItem,
  findTotal,
  openNewForm,
  questions,
  resetQuoteForm,
  saveDraft,
  sentQuote,
} from "./quote-form-fixture";
import {
  answerLater,
  button,
  chooseIn,
  combobox,
  commands,
  fieldOf,
  navigate,
  prepareBrowser,
  productOf,
  radio,
  retype,
  textbox,
} from "./quotes-ui-fixture";

const field = (name: RegExp) => screen.queryByRole("combobox", { name });

beforeAll(prepareBrowser);

beforeEach(resetQuoteForm);

describe("the customer of a new quote", () => {
  it("is a company or a private person, and a company at the start", () => {
    openNewForm();

    const group = within(screen.getByRole("radiogroup", { name: "Customer" }));
    expect(group.getAllByRole("radio")).toHaveLength(2);
    expect(group.getByRole("radio", { name: "Company" })).toBeChecked();
    expect(
      group.getByRole("radio", { name: "Private person" }),
    ).not.toBeChecked();
    expect(field(/^Company/)).toBeRequired();
    expect(field(/^Recipient/)).toBeInTheDocument();
    expect(field(/^Person/)).toBeNull();
  });

  it("as a private person is one required field instead of the company and the recipient", async () => {
    const user = openNewForm();

    await user.click(radio("Private person"));

    expect(radio("Private person")).toBeChecked();
    expect(radio("Company")).not.toBeChecked();
    expect(field(/^Person/)).toBeRequired();
    expect(field(/^Person/)).toHaveValue("");
    expect(field(/^Person/)).toBeEnabled();
    expect(field(/^Company/)).toBeNull();
    expect(field(/^Recipient/)).toBeNull();
  });

  it("as a private person is searched among all people", async () => {
    const user = openNewForm();
    await user.click(radio("Private person"));

    await chooseIn(user, combobox(/^Person/), "ewa", "Ewa Adamska");

    expect(combobox(/^Person/)).toHaveValue("Ewa Adamska");
    expect(askedOptions).not.toEqual([]);
    for (const { pathname, searchParams } of askedOptions) {
      expect(pathname).toBe("/api/contacts/people/options");
      expect(searchParams.has("companyId")).toBe(false);
    }
  });

  it("as a private person is saved without a company and without any new field", async () => {
    const user = openNewForm();
    await user.click(radio("Private person"));
    await chooseIn(user, combobox(/^Person/), "ewa", "Ewa Adamska");
    await chooseProduct(user, 1, CABLE);
    await user.type(textbox(/^Introduction/), "Good morning");
    await user.type(textbox(/^Terms/), "Paid at once");
    await user.type(textbox(/^Internal note/), "New windows");

    await saveDraft(user);

    await waitFor(() =>
      expect(navigate.mock.calls).toEqual([
        ["/quotes/0190a000-0000-7000-8000-000000000009"],
      ]),
    );
    expect(commands.createQuote).toHaveBeenCalledOnce();
    expect(sentQuote()).toStrictEqual({
      companyId: null,
      personId: "0190a000-0000-7000-8000-000000000402",
      ownerId: "0190a000-0000-7000-8000-0000000000c1",
      currency: "EUR",
      validUntil: "2027-03-31",
      introduction: "Good morning",
      terms: "Paid at once",
      internalNote: "New windows",
      items: [
        {
          variantId: "0190a000-0000-7000-8000-0000000000e1",
          quantity: "1",
          discountPercent: "0",
        },
      ],
    });
    expect(createQuoteSchema.safeParse(sentQuote()).success).toBe(true);
  });

  it("as a company is saved without any new field", async () => {
    const user = openNewForm();
    await fillNewQuote(user);
    await chooseIn(user, combobox(/^Recipient/), "anna", "Anna Kowalska");

    await saveDraft(user);

    await waitFor(() => expect(navigate).toHaveBeenCalledOnce());
    expect(sentQuote()).toMatchObject({
      companyId: "0190a000-0000-7000-8000-000000000301",
      personId: "0190a000-0000-7000-8000-000000000401",
    });
    expect(createQuoteSchema.safeParse(sentQuote()).success).toBe(true);
  });

  it("cannot change while the quote is being saved", async () => {
    const user = openNewForm();
    await user.click(radio("Private person"));
    await chooseIn(user, combobox(/^Person/), "ewa", "Ewa Adamska");
    await chooseProduct(user, 1, CABLE);
    const answer = answerLater(commands.createQuote);
    await saveDraft(user);
    await waitFor(() => expect(commands.createQuote).toHaveBeenCalledOnce());

    await user.click(radio("Company"));

    expect(radio("Private person")).toBeChecked();
    expect(combobox(/^Person/)).toHaveValue("Ewa Adamska");
    await answer({ success: false, error: "No", code: "core.denied" });
    await user.click(radio("Company"));
    expect(radio("Company")).toBeChecked();
  });

  it("is named in Polish", async () => {
    const user = openNewForm({ locale: "pl" });
    expect(
      screen.getByRole("radiogroup", { name: "Klient" }),
    ).toBeInTheDocument();
    expect(radio("Firma")).toBeChecked();

    await user.click(radio("Osoba prywatna"));
    await user.click(button("Zapisz szkic"));

    await waitFor(() =>
      expect(combobox(/^Osoba/)).toHaveAccessibleDescription("Wybierz osobę"),
    );
    expect(commands.createQuote).not.toHaveBeenCalled();
  });
});

describe("a change of the kind of customer", () => {
  it("to a private person clears the company and the recipient", async () => {
    const user = openNewForm();
    await fillNewQuote(user);
    await chooseIn(user, combobox(/^Recipient/), "anna", "Anna Kowalska");

    await user.click(radio("Private person"));

    expect(combobox(/^Person/)).toHaveValue("");
    await saveDraft(user);
    await waitFor(() => expect(combobox(/^Person/)).toBeInvalid());
    expect(commands.createQuote).not.toHaveBeenCalled();
    await user.click(radio("Company"));
    expect(combobox(/^Company/)).toHaveValue("");
    expect(combobox(/^Recipient/)).toHaveValue("");
  });

  it("to a company clears the person", async () => {
    const user = openNewForm();
    await user.click(radio("Private person"));
    await chooseIn(user, combobox(/^Person/), "ewa", "Ewa Adamska");

    await user.click(radio("Company"));

    expect(field(/^Person/)).toBeNull();
    expect(combobox(/^Recipient/)).toHaveValue("");
    await fillNewQuote(user);
    await saveDraft(user);
    await waitFor(() => expect(commands.createQuote).toHaveBeenCalledOnce());
    expect(sentQuote()).toMatchObject({
      companyId: "0190a000-0000-7000-8000-000000000301",
      personId: null,
    });
  });

  it("keeps the items and asks for the prices without a company", async () => {
    const user = openNewForm();
    await fillNewQuote(user);
    await retype(user, fieldOf(1, /^Quantity/), "2.5");
    await retype(user, fieldOf(1, /^Discount/), "10");
    await user.click(button("Add an item by hand"));
    await fillTypedItem(user, 2);
    await findTotal("€221.40");
    await waitFor(() =>
      expect(questions().at(-1)).toMatchObject({
        companyId: "0190a000-0000-7000-8000-000000000301",
        items: [{ quantity: "2.5" }, { name: "Delivery" }],
      }),
    );
    askPreview.mockClear();

    await user.click(radio("Private person"));

    await waitFor(() => expect(askPreview).toHaveBeenCalledOnce());
    expect(questions()[0]).toMatchObject({
      companyId: null,
      currency: "EUR",
      items: [
        {
          variantId: "0190a000-0000-7000-8000-0000000000e1",
          quantity: "2.5",
          discountPercent: "10",
        },
        { variantId: null, name: "Delivery", unitPrice: "20" },
      ],
    });
    expect(productOf(1)).toHaveValue("CAB-1 · Copper cable");
    expect(fieldOf(1, /^Quantity/)).toHaveValue("2.5");
    expect(fieldOf(1, /^Discount/)).toHaveValue("10");
    expect(fieldOf(2, /^Name/)).toHaveValue("Delivery");
    await findTotal("€221.40");
  });

  it("does not happen when the chosen kind is clicked again", async () => {
    const user = openNewForm();
    await chooseIn(user, combobox(/^Company/), "north", "Northwind Traders");

    await user.click(radio("Company"));

    expect(combobox(/^Company/)).toHaveValue("Northwind Traders");
  });
});

describe("a quote without a customer", () => {
  it("is not sent for a private person, and the field says why", async () => {
    const user = openNewForm();
    await user.click(radio("Private person"));
    await chooseProduct(user, 1, CABLE);

    await saveDraft(user);

    await waitFor(() =>
      expect(combobox(/^Person/)).toHaveAccessibleDescription(
        "Choose a person",
      ),
    );
    expect(combobox(/^Person/)).toBeInvalid();
    expect(combobox(/^Person/)).toHaveFocus();
    expect(screen.queryByText("Choose a company")).toBeNull();
    expect(commands.createQuote).not.toHaveBeenCalled();

    await chooseIn(user, combobox(/^Person/), "ewa", "Ewa Adamska");

    expect(combobox(/^Person/)).not.toBeInvalid();
    expect(screen.queryByText("Choose a person")).toBeNull();
  });

  it("is not sent for a company, and the field says why", async () => {
    const user = openNewForm();
    await chooseProduct(user, 1, CABLE);

    await saveDraft(user);

    await waitFor(() =>
      expect(combobox(/^Company/)).toHaveAccessibleDescription(
        "Choose a company",
      ),
    );
    expect(combobox(/^Company/)).toHaveFocus();
    expect(combobox(/^Recipient/)).not.toBeInvalid();
    expect(screen.queryByText("Choose a person")).toBeNull();
    expect(commands.createQuote).not.toHaveBeenCalled();
  });
});
