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

import { createQuoteSchema } from "../../contracts/quote.schemas";
import { CABLE } from "./quote-data";
import {
  askedOptions,
  chooseProduct,
  fillNewQuote,
  openNewForm,
  resetQuoteForm,
  saveDraft,
  sentQuote,
} from "./quote-form-fixture";
import {
  button,
  chooseIn,
  combobox,
  commands,
  fieldOf,
  navigate,
  prepareBrowser,
  productOf,
  retype,
  textbox,
  toast,
} from "./quotes-ui-fixture";

function isLocked(field: HTMLElement): boolean {
  return field.matches("[readonly], :disabled");
}

beforeAll(prepareBrowser);

beforeEach(resetQuoteForm);

describe("the form of a new quote", () => {
  it("starts with the defaults of the organization and one empty product", () => {
    openNewForm();

    expect(combobox(/^Company/)).toHaveValue("");
    expect(combobox(/^Recipient/)).toHaveValue("");
    expect(textbox(/^Valid until/)).toHaveValue("03/31/2027");
    expect(combobox(/^Currency/)).toHaveValue("EUR · Euro");
    expect(combobox(/^Salesperson/)).toHaveValue("Olga Owner");
    for (const name of [/^Introduction/, /^Terms/, /^Internal note/]) {
      expect(textbox(name)).toHaveValue("");
    }
    expect(screen.getAllByRole("group", { name: /^Item \d+$/ })).toHaveLength(
      1,
    );
    expect(productOf(1)).toHaveValue("");
    expect(fieldOf(1, /^Quantity/)).toHaveValue("1");
    expect(fieldOf(1, /^Discount/)).toHaveValue("0");
    expect(screen.queryByRole("button", { name: /^Remove item/ })).toBeNull();
  });

  it("requires the company, the day and the currency, and not the people or the texts", () => {
    openNewForm();

    for (const field of [
      combobox(/^Company/),
      textbox(/^Valid until/),
      combobox(/^Currency/),
    ]) {
      expect(field).toBeRequired();
    }
    for (const field of [
      combobox(/^Recipient/),
      combobox(/^Salesperson/),
      textbox(/^Introduction/),
      textbox(/^Terms/),
      textbox(/^Internal note/),
    ]) {
      expect(field).not.toBeRequired();
    }
  });

  it("says what the day means and who sees the note", () => {
    openNewForm();

    expect(textbox(/^Valid until/)).toHaveAccessibleDescription(
      "The last day when the customer can accept",
    );
    expect(textbox(/^Internal note/)).toHaveAccessibleDescription(
      "The customer never sees it",
    );
  });

  it("stays empty where the organization has no defaults", () => {
    openNewForm({ choices: { ownerId: null, currency: null } });

    expect(combobox(/^Currency/)).toHaveValue("");
    expect(combobox(/^Salesperson/)).toHaveValue("");
  });

  it("has a way back to the list", () => {
    openNewForm();

    expect(screen.getByRole("link", { name: "Cancel" })).toHaveAttribute(
      "href",
      "/quotes",
    );
  });

  it("sends everything that was typed once, tells about it and opens the quote", async () => {
    const user = openNewForm();
    await fillNewQuote(user);
    await chooseIn(user, combobox(/^Recipient/), "anna", "Anna Kowalska");
    await chooseIn(user, combobox(/^Salesperson/), "Marta", "Marta Nowak");
    await chooseIn(user, combobox(/^Currency/), "USD", /^USD/);
    await retype(user, textbox(/^Valid until/), "4/15/2027");
    await retype(user, fieldOf(1, /^Quantity/), "2.5");
    await retype(user, fieldOf(1, /^Discount/), "10");
    await user.type(textbox(/^Introduction/), "Good morning");
    await user.type(textbox(/^Terms/), "Paid in 14 days");
    await user.type(textbox(/^Internal note/), "Asks for more");

    await saveDraft(user);

    await waitFor(() =>
      expect(navigate.mock.calls).toEqual([
        ["/quotes/0190a000-0000-7000-8000-000000000009"],
      ]),
    );
    expect(commands.createQuote).toHaveBeenCalledOnce();
    expect(sentQuote()).toEqual({
      companyId: "0190a000-0000-7000-8000-000000000301",
      personId: "0190a000-0000-7000-8000-000000000401",
      ownerId: "0190a000-0000-7000-8000-0000000000c2",
      currency: "USD",
      validUntil: "2027-04-15",
      introduction: "Good morning",
      terms: "Paid in 14 days",
      internalNote: "Asks for more",
      items: [
        {
          variantId: "0190a000-0000-7000-8000-0000000000e1",
          quantity: "2.5",
          discountPercent: "10",
        },
      ],
    });
    expect(toast.success.mock.calls).toEqual([["Quote saved as a draft"]]);
    expect(toast.error).not.toHaveBeenCalled();
    expect(commands.updateDraft).not.toHaveBeenCalled();
  });

  it("can be sent without a recipient, a salesperson and texts", async () => {
    const user = openNewForm({ choices: { ownerId: null } });
    await fillNewQuote(user);

    await saveDraft(user);

    await waitFor(() => expect(navigate).toHaveBeenCalledOnce());
    expect(sentQuote()).toMatchObject({ personId: null, ownerId: null });
    expect(createQuoteSchema.safeParse(sentQuote()).success).toBe(true);
  });

  it("is in the language of the address, also its numbers and days", async () => {
    const user = openNewForm({ locale: "pl" });
    expect(textbox(/^Ważna do/)).toHaveValue("31.03.2027");
    await chooseIn(user, combobox(/^Firma/), "north", "Northwind Traders");
    await chooseIn(user, combobox(/^Produkt/), "cab", CABLE);
    await retype(user, textbox(/^Ilość/), "1,5");
    await retype(user, textbox(/^Rabat$|^Rabat\*$/), "2,25");

    await user.click(button("Zapisz szkic"));

    await waitFor(() => expect(navigate).toHaveBeenCalledOnce());
    expect(sentQuote()).toMatchObject({
      items: [{ quantity: "1.5", discountPercent: "2.25" }],
    });
    expect(toast.success.mock.calls).toEqual([["Oferta zapisana jako szkic"]]);
  });
});

describe("the recipient of a new quote", () => {
  it("waits for the company, and then is searched in this company", async () => {
    const user = openNewForm();
    expect(isLocked(combobox(/^Recipient/))).toBe(true);
    expect(combobox(/^Recipient/)).toHaveAccessibleDescription(
      "Choose a company first",
    );

    await chooseIn(user, combobox(/^Company/), "north", "Northwind Traders");

    expect(isLocked(combobox(/^Recipient/))).toBe(false);
    expect(combobox(/^Recipient/)).not.toHaveAccessibleDescription(
      "Choose a company first",
    );
    await chooseIn(user, combobox(/^Recipient/), "anna", "Anna Kowalska");
    const searches = askedOptions.filter(
      ({ pathname }) => pathname === "/api/contacts/people/options",
    );
    expect(searches).not.toEqual([]);
    for (const { searchParams } of searches) {
      expect(searchParams.get("companyId")).toBe(
        "0190a000-0000-7000-8000-000000000301",
      );
    }
  });

  it("is removed when another company is chosen", async () => {
    const user = openNewForm();
    await fillNewQuote(user);
    await chooseIn(user, combobox(/^Recipient/), "anna", "Anna Kowalska");

    await chooseIn(user, combobox(/^Company/), "cont", "Contoso");

    expect(combobox(/^Recipient/)).toHaveValue("");
    await saveDraft(user);
    await waitFor(() => expect(commands.createQuote).toHaveBeenCalledOnce());
    expect(sentQuote()).toMatchObject({
      companyId: "0190a000-0000-7000-8000-000000000302",
      personId: null,
    });
  });

  it("is searched in the other company after the change", async () => {
    const user = openNewForm();
    await chooseIn(user, combobox(/^Company/), "north", "Northwind Traders");
    await chooseProduct(user, 1, CABLE);
    await chooseIn(user, combobox(/^Company/), "cont", "Contoso");
    askedOptions.length = 0;

    await chooseIn(user, combobox(/^Recipient/), "anna", "Anna Kowalska");

    expect(
      askedOptions.map(({ searchParams }) => searchParams.get("companyId")),
    ).toContain("0190a000-0000-7000-8000-000000000302");
  });
});
