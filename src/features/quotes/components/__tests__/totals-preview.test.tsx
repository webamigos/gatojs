import { act, cleanup, fireEvent, waitFor } from "@testing-library/react";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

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

import { CABLE_ITEM } from "./quote-data";
import {
  askPreview,
  findTotal,
  openNewForm,
  openSavedForm,
  questions,
  refusal,
  resetQuoteForm,
  totals,
  totalsOf,
  withItems,
} from "./quote-form-fixture";
import {
  button,
  chooseIn,
  combobox,
  CONNECTION_TEXT,
  CONTOSO_ID,
  fieldOf,
  prepareBrowser,
  productOf,
  retype,
  textbox,
  toast,
} from "./quotes-ui-fixture";

const INCOMPLETE = "Fill in the items to see the total.";
const CABLE_FACTS = {
  code: "CAB-1",
  name: "Copper cable",
  unitName: "m",
  quantityDigits: 2,
  taxRateName: "Full",
  listPrice: "100",
  priceListName: "Standard",
  unitPrice: "100",
  net: "180",
};

function counted(gross: string): Response {
  return Response.json({ items: [CABLE_FACTS], totals: totalsOf(gross) });
}

function setQuantity(quantity: string): void {
  const field = fieldOf(1, /^Quantity/);
  fireEvent.change(field, { target: { value: quantity } });
  fireEvent.blur(field);
}

function pass(milliseconds: number): Promise<void> {
  return act(async () => {
    await vi.advanceTimersByTimeAsync(milliseconds);
  });
}

beforeAll(prepareBrowser);

beforeEach(resetQuoteForm);

afterEach(() => {
  vi.useRealTimers();
});

describe("the question about the amounts", () => {
  it("has the company, the currency and only what the server needs of the items", async () => {
    openSavedForm();

    await findTotal("€221.40");

    expect(questions()).toHaveLength(1);
    expect(questions()[0]).toMatchObject({
      companyId: "0190a000-0000-7000-8000-000000000301",
      currency: "EUR",
      items: [
        { quantity: "2", discountPercent: "10" },
        {
          variantId: null,
          name: "Delivery",
          quantity: "1",
          unitPrice: "20",
          discountPercent: "0",
        },
      ],
    });
    expect(questions()[0]?.items[0]).toEqual({
      variantId: "0190a000-0000-7000-8000-0000000000e1",
      quantity: "2",
      discountPercent: "10",
    });
  });

  it("is asked again for another company, because its prices may differ", async () => {
    const user = openSavedForm(withItems(CABLE_ITEM));
    await findTotal("€221.40");
    askPreview.mockImplementation(async ({ companyId }) =>
      counted(companyId === CONTOSO_ID ? "199.99" : "250"),
    );

    await chooseIn(user, combobox(/^Company/), "cont", "Contoso");

    await waitFor(() =>
      expect(questions().at(-1)).toMatchObject({
        companyId: "0190a000-0000-7000-8000-000000000302",
      }),
    );
    await findTotal("€199.99");
  });

  it("is not asked while no row is complete, or without a currency", async () => {
    vi.useFakeTimers();
    openNewForm();
    await pass(5_000);
    expect(totals()).toHaveTextContent(INCOMPLETE);
    cleanup();

    openNewForm({ choices: { currency: null } });
    await pass(5_000);

    expect(askPreview).not.toHaveBeenCalled();
  });

  it("never has the row that is not complete, and there is no total of a part", async () => {
    const user = openSavedForm(withItems(CABLE_ITEM));
    await findTotal("€221.40");

    await user.click(button("Add a product"));
    await user.click(button("Add an item by hand"));
    vi.useFakeTimers();
    setQuantity("3");
    await pass(5_000);

    expect(totals()).toHaveTextContent(INCOMPLETE);
    expect(totals()).not.toHaveTextContent("€");
    expect(questions().filter(({ items }) => items.length !== 1)).toEqual([]);
  });

  it("is not asked again for a change that does not touch the amounts", async () => {
    const user = openSavedForm();
    await findTotal("€221.40");
    vi.useFakeTimers({ shouldAdvanceTime: true });

    await retype(user, textbox(/^Terms/), "Paid at once");
    await pass(5_000);

    expect(questions()).toHaveLength(1);
  });

  it("waits until the changes stop, and is asked once with the last values", async () => {
    openSavedForm(withItems(CABLE_ITEM));
    await findTotal("€221.40");
    askPreview.mockClear();
    vi.useFakeTimers();

    setQuantity("3");
    await pass(200);
    setQuantity("4");
    await pass(200);
    setQuantity("5");
    await pass(200);
    expect(askPreview).not.toHaveBeenCalled();

    await pass(2_000);

    expect(questions()).toMatchObject([{ items: [{ quantity: "5" }] }]);
  });

  it("is not asked after the form is closed", async () => {
    vi.useFakeTimers();
    openSavedForm();
    cleanup();

    await pass(5_000);

    expect(askPreview).not.toHaveBeenCalled();
  });
});

describe("amounts that cannot be counted", () => {
  it.each([
    [
      "quotes.amount-too-large",
      "The amount is too large. Check the price and the quantity",
    ],
    [
      "catalog.invalid-quantity",
      "A quantity does not fit the unit of its product.",
    ],
  ])(
    "say why for %s, without the old total, until a change",
    async (code, text) => {
      openSavedForm(withItems(CABLE_ITEM));
      await findTotal("€221.40");
      askPreview.mockResolvedValueOnce(refusal(code));

      setQuantity("3");

      await waitFor(() => expect(totals()).toHaveTextContent(text));
      expect(totals()).not.toHaveTextContent("€221.40");
      expect(toast.error).not.toHaveBeenCalled();

      setQuantity("2");

      await findTotal("€221.40");
      expect(totals()).not.toHaveTextContent(text);
    },
  );

  it("can be asked about again after a lost connection, and the form keeps its values", async () => {
    askPreview.mockRejectedValueOnce(new TypeError("offline"));
    const user = openSavedForm();
    await waitFor(() => expect(totals()).toHaveTextContent(CONNECTION_TEXT));
    expect(productOf(1)).toHaveValue("Copper cable");
    expect(fieldOf(2, /^Net price/)).toHaveValue("20.00");

    await user.click(button("Count again"));

    await findTotal("€221.40");
    expect(totals()).not.toHaveTextContent(CONNECTION_TEXT);
    expect(questions()).toHaveLength(2);
    expect(questions()[1]).toEqual(questions()[0]);
  });
});
