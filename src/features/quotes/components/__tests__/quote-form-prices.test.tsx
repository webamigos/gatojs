import { waitFor } from "@testing-library/react";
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

import { CABLE, CABLE_ITEM, LAMP, LAMP_ID, PAINT } from "./quote-data";
import {
  chooseProduct,
  fillNewQuote,
  findTotal,
  openNewForm,
  openSavedForm,
  resetQuoteForm,
  saveDraft,
  sentDraft,
  sentQuote,
  withItems,
} from "./quote-form-fixture";
import {
  button,
  commands,
  fieldOf,
  itemRow,
  prepareBrowser,
  productOf,
  retype,
  textbox,
} from "./quotes-ui-fixture";

const LAMP_AT_50 = {
  ...CABLE_ITEM,
  id: "0190a000-0000-7000-8000-000000000203",
  variantId: LAMP_ID,
  code: "LAMP",
  name: "Desk lamp",
  unitName: "pcs",
  quantityDigits: 0,
  quantity: "1",
  listPrice: null,
  priceListName: null,
  unitPrice: "50",
  discountPercent: "0",
  net: "50",
};

beforeAll(prepareBrowser);

beforeEach(resetQuoteForm);

describe("the price of a product", () => {
  it("is shown with its list, and cannot be typed", async () => {
    const user = openNewForm();
    await chooseProduct(user, 1, CABLE);

    await waitFor(() =>
      expect(
        itemRow(1).getByText("€100.00 net per m, from the list Standard"),
      ).toBeInTheDocument(),
    );
    expect(itemRow(1).getByText("Net: €180.00")).toBeInTheDocument();
    expect(
      itemRow(1).queryByRole("textbox", { name: /^Net price/ }),
    ).toBeNull();
  });

  it("is typed for a product without a price on any list, and is sent", async () => {
    const user = openNewForm();
    await fillNewQuote(user);
    await chooseProduct(user, 1, LAMP);
    const price = await itemRow(1).findByRole("textbox", {
      name: /^Net price/,
    });
    expect(price).toHaveAccessibleDescription(
      /^The product has no price on any list\./,
    );
    await retype(user, price, "50");

    await saveDraft(user);

    await waitFor(() => expect(commands.createQuote).toHaveBeenCalledOnce());
    expect(sentQuote()).toMatchObject({
      items: [{ variantId: LAMP_ID, unitPrice: "50" }],
    });
  });

  it("that was typed is not sent for another product that has one", async () => {
    const user = openSavedForm(withItems(LAMP_AT_50));
    await findTotal("€221.40");
    expect(fieldOf(1, /^Net price/)).toHaveValue("50.00");

    await chooseProduct(user, 1, CABLE);

    await waitFor(() =>
      expect(itemRow(1).getByText("Net: €180.00")).toBeInTheDocument(),
    );
    await findTotal("€221.40");
    await saveDraft(user);
    await waitFor(() => expect(commands.updateDraft).toHaveBeenCalledOnce());
    expect(sentDraft()).toMatchObject({
      items: [
        {
          variantId: "0190a000-0000-7000-8000-0000000000e1",
          quantity: "1",
          discountPercent: "0",
        },
      ],
    });
    expect(JSON.stringify(sentDraft())).not.toContain("unitPrice");
  });

  it("is missing for a product that is no longer available, and the row says so", async () => {
    const user = openNewForm();
    await fillNewQuote(user);
    await chooseProduct(user, 1, PAINT);

    await waitFor(() =>
      expect(
        itemRow(1).getByText(
          "This product is no longer available. Choose another one or remove the item.",
        ),
      ).toBeInTheDocument(),
    );
    expect(productOf(1)).toBeInvalid();
    await saveDraft(user);

    expect(commands.createQuote).not.toHaveBeenCalled();
  });
});

describe("the discount for all items", () => {
  it("is set in every row, and only after the button", async () => {
    const user = openSavedForm();
    await user.type(textbox("Discount for all items"), "7.5");
    expect(fieldOf(1, /^Discount/)).toHaveValue("10");
    expect(fieldOf(2, /^Discount/)).toHaveValue("0");

    await user.click(button("Set"));

    expect(fieldOf(1, /^Discount/)).toHaveValue("7.5");
    expect(fieldOf(2, /^Discount/)).toHaveValue("7.5");
    expect(commands.updateDraft).not.toHaveBeenCalled();
    await saveDraft(user);
    await waitFor(() => expect(commands.updateDraft).toHaveBeenCalledOnce());
    expect(sentDraft()).toMatchObject({
      items: [{ discountPercent: "7.5" }, { discountPercent: "7.5" }],
    });
  });

  it.each(["100.01", "-1", "ten"])(
    "changes nothing and says why for %s",
    async (typed) => {
      const user = openSavedForm();

      await user.type(textbox("Discount for all items"), typed);
      await user.click(button("Set"));

      expect(textbox("Discount for all items")).toHaveAccessibleDescription(
        /Enter a discount from 0 to 100%/,
      );
      expect(fieldOf(1, /^Discount/)).toHaveValue("10");
      expect(fieldOf(2, /^Discount/)).toHaveValue("0");
    },
  );

  it("can be 0 and 100", async () => {
    const user = openSavedForm();
    await user.type(textbox("Discount for all items"), "100");
    await user.click(button("Set"));
    expect(fieldOf(1, /^Discount/)).toHaveValue("100");

    await retype(user, textbox("Discount for all items"), "0");
    await user.click(button("Set"));

    expect(fieldOf(1, /^Discount/)).toHaveValue("0");
    expect(fieldOf(2, /^Discount/)).toHaveValue("0");
  });
});
