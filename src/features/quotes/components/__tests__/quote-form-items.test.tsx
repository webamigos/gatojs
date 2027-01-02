import { fireEvent, screen, waitFor } from "@testing-library/react";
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
import {
  CABLE,
  CABLE_ITEM,
  CABLE_ID,
  DELIVERY_ITEM,
  LAMP,
  PAINT,
} from "./quote-data";
import {
  chooseProduct,
  fillNewQuote,
  fillTypedItem,
  openNewForm,
  openSavedForm,
  resetQuoteForm,
  saveDraft,
  sentQuote,
  withItems,
} from "./quote-form-fixture";
import {
  button,
  chooseIn,
  commands,
  fieldOf,
  itemRow,
  prepareBrowser,
  productOf,
  retype,
} from "./quotes-ui-fixture";

const ADD = "Add a product";
const ADD_TYPED = "Add an item by hand";

function itemCount(): number {
  return screen.queryAllByText(/^Item \d+$/).length;
}

beforeAll(prepareBrowser);

beforeEach(resetQuoteForm);

describe("the name of a product in its row", () => {
  it("stays after another row is added", async () => {
    const user = openNewForm();
    await chooseProduct(user, 1, CABLE);

    await user.click(button(ADD));

    expect(productOf(1)).toHaveValue("CAB-1 · Copper cable");
    expect(productOf(2)).toHaveValue("");
    await user.click(button(ADD_TYPED));
    expect(productOf(1)).toHaveValue("CAB-1 · Copper cable");
  });

  it("stays with its product after an earlier row is removed", async () => {
    const user = openNewForm();
    await chooseProduct(user, 1, CABLE);
    await user.click(button(ADD));
    await chooseProduct(user, 2, LAMP);
    await user.click(button(ADD));
    await chooseProduct(user, 3, PAINT);

    await user.click(button("Remove item 1"));

    expect(productOf(1)).toHaveValue("LAMP · Desk lamp");
    expect(productOf(2)).toHaveValue("RED · Red paint");
    expect(itemCount()).toBe(2);
  });

  it("is the one of a product that was chosen instead of a saved one", async () => {
    const user = openSavedForm();
    expect(productOf(1)).toHaveValue("Copper cable");

    await chooseProduct(user, 1, LAMP);

    expect(productOf(1)).toHaveValue("LAMP · Desk lamp");
    await user.click(button(ADD));
    expect(productOf(1)).toHaveValue("LAMP · Desk lamp");
    await user.click(button("Remove item 2"));
    expect(productOf(1)).toHaveValue("LAMP · Desk lamp");
  });

  it("stays for a saved product after rows around it are removed and added", async () => {
    const user = openSavedForm(withItems(DELIVERY_ITEM, CABLE_ITEM));

    await user.click(button("Remove item 1"));
    expect(productOf(1)).toHaveValue("Copper cable");
    await user.click(button(ADD));

    expect(productOf(1)).toHaveValue("Copper cable");
    expect(fieldOf(1, /^Quantity/)).toHaveValue("2");
    expect(fieldOf(1, /^Discount/)).toHaveValue("10");
  });

  it("stays when the first choice is changed twice", async () => {
    const user = openNewForm();
    await chooseProduct(user, 1, CABLE);
    await chooseProduct(user, 1, LAMP);
    await chooseProduct(user, 1, CABLE);

    await user.click(button(ADD));

    expect(productOf(1)).toHaveValue("CAB-1 · Copper cable");
  });
});

describe("the rows of a quote", () => {
  it("are sent in the order of the screen, each with its own values", async () => {
    const user = openNewForm();
    await fillNewQuote(user);
    await user.click(button(ADD_TYPED));
    await fillTypedItem(user, 2);
    await user.click(button(ADD));
    await chooseProduct(user, 3, CABLE);
    await retype(user, fieldOf(3, /^Quantity/), "7");
    await user.click(button("Remove item 1"));

    await saveDraft(user);

    await waitFor(() => expect(commands.createQuote).toHaveBeenCalledOnce());
    expect(sentQuote()).toMatchObject({
      items: [
        { variantId: null, name: "Delivery", quantity: "1" },
        {
          variantId: "0190a000-0000-7000-8000-0000000000e1",
          quantity: "7",
          discountPercent: "0",
        },
      ],
    });
  });

  it("have no button to remove the last one", async () => {
    const user = openSavedForm();

    await user.click(button("Remove item 1"));

    expect(itemCount()).toBe(1);
    expect(fieldOf(1, /^Name/)).toHaveValue("Delivery");
    expect(screen.queryByRole("button", { name: /^Remove item/ })).toBeNull();
  });

  it("end at 200", async () => {
    openSavedForm(
      withItems(
        ...Array.from({ length: 199 }, (_, index) => ({
          ...DELIVERY_ITEM,
          id: `item-${index}`,
        })),
      ),
    );

    fireEvent.click(screen.getByText(ADD_TYPED));
    expect(itemCount()).toBe(200);
    for (const name of [ADD, ADD_TYPED]) {
      const add = screen.queryByText(name);
      if (add !== null) {
        fireEvent.click(add);
      }
    }

    expect(itemCount()).toBe(200);
  }, 60_000);
});

describe("an item typed by hand", () => {
  it("has its own fields, the tax rate of the settings and no product", async () => {
    const user = openNewForm();

    await user.click(button(ADD_TYPED));

    for (const name of [/^Name/, /^Unit/, /^Net price/, /^Quantity/]) {
      expect(fieldOf(2, name)).toBeRequired();
    }
    for (const name of [/^Code/, /^Description/]) {
      expect(fieldOf(2, name)).not.toBeRequired();
    }
    const row = itemRow(2);
    expect(row.getByRole("combobox", { name: /^Tax rate/ })).toHaveValue(
      "Full",
    );
    expect(row.queryByRole("combobox", { name: /^Product/ })).toBeNull();
  });

  it("is sent with everything that was typed", async () => {
    const user = openNewForm();
    await fillNewQuote(user);
    await user.click(button(ADD_TYPED));
    await fillTypedItem(user, 2);
    await user.type(fieldOf(2, /^Code/), "DEL");
    await user.type(fieldOf(2, /^Description/), "To the door");
    await retype(user, fieldOf(2, /^Quantity/), "3");
    await retype(user, fieldOf(2, /^Discount/), "5.5");
    await chooseIn(
      user,
      itemRow(2).getByRole("combobox", { name: /^Tax rate/ }),
      "Reduced",
    );

    await saveDraft(user);

    await waitFor(() => expect(commands.createQuote).toHaveBeenCalledOnce());
    expect(sentQuote()).toMatchObject({
      items: [
        { variantId: CABLE_ID },
        {
          variantId: null,
          code: "DEL",
          name: "Delivery",
          description: "To the door",
          unitName: "pcs",
          quantity: "3",
          unitPrice: "20",
          discountPercent: "5.5",
          taxRateId: "0190a000-0000-7000-8000-0000000000d2",
        },
      ],
    });
    expect(createQuoteSchema.safeParse(sentQuote()).success).toBe(true);
  });
});
