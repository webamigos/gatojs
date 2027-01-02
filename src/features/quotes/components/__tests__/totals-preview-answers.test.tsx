import { cleanup, fireEvent, waitFor } from "@testing-library/react";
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

import { CABLE, CABLE_ITEM, DELIVERY_ITEM, PAINT } from "./quote-data";
import {
  answerLikeServer,
  answerPreviewLater,
  askPreview,
  chooseProduct,
  findTotal,
  openNewForm,
  openSavedForm,
  questions,
  refusal,
  resetQuoteForm,
  TOTALS,
  totals,
  totalsOf,
  withItems,
} from "./quote-form-fixture";
import {
  button,
  chooseIn,
  combobox,
  CONNECTION_TEXT,
  fieldOf,
  itemRow,
  prepareBrowser,
} from "./quotes-ui-fixture";

const CABLE_NOTE = "€100.00 net per m, from the list Standard";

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

beforeAll(prepareBrowser);

beforeEach(resetQuoteForm);

afterEach(() => {
  vi.useRealTimers();
});

describe("an answer about older values", () => {
  async function askTwice(): Promise<{
    first: (answer: Response) => Promise<void>;
    second: (answer: Response) => Promise<void>;
  }> {
    const first = answerPreviewLater();
    const second = answerPreviewLater();
    openSavedForm(withItems(CABLE_ITEM));
    await waitFor(() => expect(askPreview).toHaveBeenCalledTimes(1));
    setQuantity("3");
    await waitFor(() => expect(askPreview).toHaveBeenCalledTimes(2));
    return { first, second };
  }

  it("is ignored when it comes after the newer one", async () => {
    const { first, second } = await askTwice();
    await second(counted("300"));
    await findTotal("€300.00");

    await first(counted("111"));

    expect(totals()).toHaveTextContent("€300.00");
    expect(totals()).not.toHaveTextContent("€111.00");
  });

  it("is not shown while the newer one is awaited", async () => {
    const { first, second } = await askTwice();

    await first(counted("111"));
    expect(totals()).not.toHaveTextContent("€111.00");
    await second(counted("300"));

    await findTotal("€300.00");
  });

  it("does not bring its refusal either", async () => {
    const { first, second } = await askTwice();
    await second(counted("300"));
    await findTotal("€300.00");

    await first(refusal("quotes.amount-too-large"));

    expect(totals()).toHaveTextContent("€300.00");
    expect(totals()).not.toHaveTextContent("too large");
  });

  it("is given up, and that is not a lost connection", async () => {
    askPreview.mockImplementationOnce(
      (_, signal) =>
        new Promise((_resolve, reject) => {
          signal.addEventListener("abort", () => reject(signal.reason));
        }),
    );
    const answer = answerPreviewLater();
    openSavedForm(withItems(CABLE_ITEM));
    await waitFor(() => expect(askPreview).toHaveBeenCalledTimes(1));

    setQuantity("3");
    await waitFor(() => expect(askPreview).toHaveBeenCalledTimes(2));

    expect(askPreview.mock.calls[0]?.[1].aborted).toBe(true);
    expect(askPreview.mock.calls[1]?.[1].aborted).toBe(false);
    expect(totals()).not.toHaveTextContent(CONNECTION_TEXT);
    await answer(counted("300"));
    await findTotal("€300.00");
  });

  it("is given up when the form is closed", async () => {
    answerPreviewLater();
    openSavedForm();
    await waitFor(() => expect(askPreview).toHaveBeenCalledOnce());

    cleanup();

    expect(askPreview.mock.calls[0]?.[1].aborted).toBe(true);
  });
});

describe("what a row knows about its product", () => {
  it("stays while the server counts again and after it refuses", async () => {
    openSavedForm(withItems(CABLE_ITEM));
    await findTotal("€221.40");
    const answer = answerPreviewLater();

    setQuantity("3");
    await waitFor(() => expect(questions()).toHaveLength(2));
    expect(itemRow(1).getByText(CABLE_NOTE)).toBeInTheDocument();
    await answer(refusal("quotes.amount-too-large"));

    await waitFor(() => expect(totals()).toHaveTextContent("too large"));
    expect(itemRow(1).getByText(CABLE_NOTE)).toBeInTheDocument();
  });

  it("moves with the row when an earlier one is removed", async () => {
    const user = openSavedForm(withItems(DELIVERY_ITEM, CABLE_ITEM));
    await waitFor(() =>
      expect(itemRow(2).getByText(CABLE_NOTE)).toBeInTheDocument(),
    );
    answerPreviewLater();

    await user.click(button("Remove item 1"));

    expect(itemRow(1).getByText(CABLE_NOTE)).toBeInTheDocument();
  });

  it("does not stay next to another product", async () => {
    const user = openSavedForm(withItems(CABLE_ITEM));
    await findTotal("€221.40");
    answerPreviewLater();

    await chooseProduct(user, 1, PAINT);

    expect(itemRow(1).queryByText(CABLE_NOTE)).toBeNull();
  });

  it("belongs to its own row when a row before it is not complete", async () => {
    const user = openNewForm();
    await user.click(button("Add a product"));
    await chooseProduct(user, 2, CABLE);

    await waitFor(() =>
      expect(itemRow(2).getByText(CABLE_NOTE)).toBeInTheDocument(),
    );
    expect(itemRow(1).queryByText(CABLE_NOTE)).toBeNull();
  });

  it("is in the language of the page", async () => {
    askPreview.mockImplementation(async (question) =>
      question.items.length === 1
        ? Response.json({ items: [CABLE_FACTS], totals: TOTALS })
        : answerLikeServer(question),
    );
    const user = openNewForm({ locale: "pl" });
    await chooseIn(user, combobox(/^Produkt/), "cab", CABLE);

    await waitFor(() =>
      expect(document.body).toHaveTextContent(
        "100,00 € netto za m, z cennika Standard",
      ),
    );
    expect(document.body).toHaveTextContent("221,40 €");
    expect(document.body).toHaveTextContent("Podatek Full od 180,00 €");
  });
});
