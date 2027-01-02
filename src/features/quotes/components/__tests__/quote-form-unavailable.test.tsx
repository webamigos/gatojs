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

import { savedQuoteValues } from "../quote-form-values";
import { CABLE_ITEM, LAMP, PAINT_ID } from "./quote-data";
import {
  chooseProduct,
  openSavedForm,
  resetQuoteForm,
  saveDraft,
  withItems,
} from "./quote-form-fixture";
import { commands, fieldOf, prepareBrowser } from "./quotes-ui-fixture";

const GONE = {
  ...CABLE_ITEM,
  variantId: PAINT_ID,
  code: "RED",
  name: "Red paint",
  listPrice: null,
  priceListName: null,
  unitPrice: "0",
  net: "0",
  isAvailable: false,
};

beforeAll(prepareBrowser);

beforeEach(resetQuoteForm);

describe("an item whose product is gone, in the form", () => {
  it("has no price, and a typed price of a product that is there stays", () => {
    const { items } = savedQuoteValues(
      withItems(GONE, { ...GONE, unitPrice: "50", isAvailable: true }),
    );

    expect(items.map(({ unitPrice }) => unitPrice)).toEqual(["", "50"]);
  });

  it("is named as gone, and is not saved", async () => {
    const user = openSavedForm(withItems(GONE));
    expect(
      await screen.findByText(
        "This product is no longer available. Choose another one or remove the item.",
      ),
    ).toBeInTheDocument();

    await saveDraft(user);

    expect(commands.updateDraft).not.toHaveBeenCalled();
  });

  it("asks for the price of the product chosen instead, and does not take 0", async () => {
    const user = openSavedForm(withItems(GONE));

    await chooseProduct(user, 1, LAMP);

    await waitFor(() => expect(fieldOf(1, /^Net price/)).toHaveValue(""));
    await saveDraft(user);
    expect(commands.updateDraft).not.toHaveBeenCalled();
  });
});
