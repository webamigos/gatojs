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

import { CABLE_ITEM, LAMP } from "./quote-data";
import {
  chooseProduct,
  fillNewQuote,
  findTotal,
  openNewForm,
  openSavedForm,
  resetQuoteForm,
  saveDraft,
  withItems,
} from "./quote-form-fixture";
import {
  button,
  combobox,
  commands,
  fieldOf,
  itemRow,
  navigate,
  prepareBrowser,
  productOf,
  retype,
  textbox,
} from "./quotes-ui-fixture";

beforeAll(prepareBrowser);

beforeEach(resetQuoteForm);

describe("empty and wrong fields of a quote", () => {
  it("have their own messages, and nothing is sent", async () => {
    const user = openNewForm({ choices: { currency: null } });
    await user.clear(textbox(/^Valid until/));

    await saveDraft(user);

    await waitFor(() =>
      expect(combobox(/^Company/)).toHaveAccessibleDescription(
        "Choose a company",
      ),
    );
    expect(textbox(/^Valid until/)).toHaveAccessibleDescription("Choose a day");
    expect(combobox(/^Currency/)).toHaveAccessibleDescription(
      "Choose a currency",
    );
    expect(productOf(1)).toHaveAccessibleDescription("Choose a product");
    for (const field of [
      combobox(/^Company/),
      textbox(/^Valid until/),
      combobox(/^Currency/),
      productOf(1),
    ]) {
      expect(field).toBeInvalid();
    }
    expect(combobox(/^Recipient/)).not.toBeInvalid();
    expect(combobox(/^Salesperson/)).not.toBeInvalid();
    expect(commands.createQuote).not.toHaveBeenCalled();
  });

  it("are explained in the row they belong to", async () => {
    const user = openNewForm({ choices: { taxRateId: null } });
    await fillNewQuote(user);
    await user.click(button("Add an item by hand"));

    await saveDraft(user);

    await waitFor(() =>
      expect(fieldOf(2, /^Name/)).toHaveAccessibleDescription(
        "Enter a name of up to 300 characters",
      ),
    );
    expect(fieldOf(2, /^Unit/)).toHaveAccessibleDescription(
      "Enter a unit, for example pcs",
    );
    expect(fieldOf(2, /^Net price/)).toHaveAccessibleDescription(
      /^Enter a price/,
    );
    expect(
      itemRow(2).getByRole("combobox", { name: /^Tax rate/ }),
    ).toHaveAccessibleDescription("Choose a tax rate");
    expect(fieldOf(2, /^Quantity/)).not.toBeInvalid();
    expect(productOf(1)).not.toBeInvalid();
    expect(combobox(/^Company/)).not.toBeInvalid();
    expect(commands.createQuote).not.toHaveBeenCalled();
  });

  it.each([
    ["0", "2", /^Quantity/, /^Enter a quantity that fits the unit/],
    ["", "2", /^Quantity/, /^Enter a quantity that fits the unit/],
    ["1", "100.01", /^Discount/, /^Enter a discount from 0 to 100%/],
  ])(
    "are refused with quantity “%s” and discount “%s”",
    async (quantity, discount, name, text) => {
      const user = openNewForm();
      await fillNewQuote(user);
      await user.clear(fieldOf(1, /^Quantity/));
      if (quantity !== "") {
        await user.type(fieldOf(1, /^Quantity/), quantity);
      }
      await retype(user, fieldOf(1, /^Discount/), discount);

      await saveDraft(user);

      await waitFor(() =>
        expect(fieldOf(1, name)).toHaveAccessibleDescription(text),
      );
      expect(fieldOf(1, name)).toBeInvalid();
      expect(commands.createQuote).not.toHaveBeenCalled();
    },
  );

  it("have a quantity with more digits than the unit of the product allows", async () => {
    const user = openSavedForm(withItems(CABLE_ITEM));
    await findTotal("€221.40");
    await retype(user, fieldOf(1, /^Quantity/), "1.234");

    await saveDraft(user);

    await waitFor(() =>
      expect(fieldOf(1, /^Quantity/)).toHaveAccessibleDescription(
        /^Enter a quantity that fits the unit/,
      ),
    );
    expect(commands.updateDraft).not.toHaveBeenCalled();
  });

  it("have a missing price of a product without a price on any list", async () => {
    const user = openNewForm();
    await fillNewQuote(user);
    await chooseProduct(user, 1, LAMP);
    await itemRow(1).findByRole("textbox", { name: /^Net price/ });

    await saveDraft(user);

    await waitFor(() =>
      expect(fieldOf(1, /^Net price/)).toHaveAccessibleDescription(
        /^Enter a price/,
      ),
    );
    expect(commands.createQuote).not.toHaveBeenCalled();
  });

  it("have a text that is too long", async () => {
    const user = openNewForm();
    await fillNewQuote(user);
    await user.click(textbox(/^Terms/));
    await user.paste("x".repeat(5001));

    await saveDraft(user);

    await waitFor(() =>
      expect(textbox(/^Terms/)).toHaveAccessibleDescription(
        "Enter up to 5000 characters",
      ),
    );
    expect(textbox(/^Introduction/)).not.toBeInvalid();
    expect(commands.createQuote).not.toHaveBeenCalled();
  });

  it("can be repaired and sent", async () => {
    const user = openNewForm();
    await saveDraft(user);
    await screen.findByText("Choose a company");

    await fillNewQuote(user);
    await saveDraft(user);

    await waitFor(() => expect(navigate).toHaveBeenCalledOnce());
    expect(screen.queryByText("Choose a company")).toBeNull();
  });
});
