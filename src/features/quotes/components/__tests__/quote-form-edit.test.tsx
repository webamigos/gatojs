import { act, screen, waitFor } from "@testing-library/react";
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

import { updateDraftSchema } from "../../contracts/quote.schemas";
import { DRAFT } from "./quote-data";
import {
  database,
  openSavedForm,
  resetQuoteForm,
  saveDraft,
  sentDraft,
} from "./quote-form-fixture";
import {
  button,
  CHANGED,
  CHANGED_TEXT,
  chooseIn,
  combobox,
  commands,
  fieldOf,
  itemRow,
  navigate,
  NEW_VERSION,
  page,
  prepareBrowser,
  productOf,
  refresh,
  retype,
  textbox,
  toast,
  type User,
} from "./quotes-ui-fixture";

const SENT_BEFORE = { ...DRAFT, wasSent: true };

const CHANGED_BY_ANOTHER = {
  ...DRAFT,
  current: {
    ...DRAFT.current,
    version: NEW_VERSION,
    terms: "Paid in 30 days",
  },
};

async function refusedBecauseOfAnother(): Promise<User> {
  const user = openSavedForm();
  commands.updateDraft.mockResolvedValueOnce(CHANGED);
  database.current = CHANGED_BY_ANOTHER;
  await retype(user, textbox(/^Terms/), "Paid at once");
  await saveDraft(user);
  await screen.findByRole("alert");
  return user;
}

beforeAll(prepareBrowser);

beforeEach(resetQuoteForm);

describe("the form of a saved draft", () => {
  it("shows the saved values", () => {
    openSavedForm();

    expect(combobox(/^Company/)).toHaveValue("Northwind Traders");
    expect(combobox(/^Recipient/)).toHaveValue("Anna Kowalska");
    expect(combobox(/^Salesperson/)).toHaveValue("Olga Owner");
    expect(combobox(/^Currency/)).toHaveValue("EUR · Euro");
    expect(textbox(/^Valid until/)).toHaveValue("04/15/2027");
    expect(textbox(/^Introduction/)).toHaveValue("Good morning");
    expect(textbox(/^Terms/)).toHaveValue("Paid in 14 days");
    expect(textbox(/^Internal note/)).toHaveValue("Asks for more");
  });

  it("shows the saved items in their order", () => {
    openSavedForm();

    expect(productOf(1)).toHaveValue("Copper cable");
    expect(fieldOf(1, /^Quantity/)).toHaveValue("2");
    expect(fieldOf(1, /^Discount/)).toHaveValue("10");
    expect(fieldOf(2, /^Name/)).toHaveValue("Delivery");
    expect(fieldOf(2, /^Code/)).toHaveValue("");
    expect(fieldOf(2, /^Description/)).toHaveValue("To the door");
    expect(fieldOf(2, /^Unit/)).toHaveValue("pcs");
    expect(fieldOf(2, /^Net price/)).toHaveValue("20.00");
    expect(itemRow(2).getByRole("combobox", { name: /^Tax rate/ })).toHaveValue(
      "Reduced",
    );
  });

  it("sends the id and the version of the draft with the whole content", async () => {
    const user = openSavedForm();
    await user.clear(combobox(/^Recipient/));
    await user.clear(textbox(/^Introduction/));
    await retype(user, fieldOf(1, /^Quantity/), "3");

    await saveDraft(user);

    await waitFor(() =>
      expect(toast.success.mock.calls).toEqual([["Quote saved"]]),
    );
    expect(commands.updateDraft).toHaveBeenCalledOnce();
    expect(sentDraft()).toMatchObject({
      versionId: "0190a000-0000-7000-8000-000000000101",
      version: "2027-03-01T10:00:00.123Z",
      companyId: "0190a000-0000-7000-8000-000000000301",
      personId: null,
      ownerId: "0190a000-0000-7000-8000-0000000000c1",
      currency: "EUR",
      validUntil: "2027-04-15",
      terms: "Paid in 14 days",
      internalNote: "Asks for more",
      items: [
        {
          variantId: "0190a000-0000-7000-8000-0000000000e1",
          quantity: "3",
          discountPercent: "10",
        },
        {
          variantId: null,
          name: "Delivery",
          description: "To the door",
          unitName: "pcs",
          quantity: "1",
          unitPrice: "20",
          discountPercent: "0",
          taxRateId: "0190a000-0000-7000-8000-0000000000d2",
        },
      ],
    });
    expect(updateDraftSchema.parse(sentDraft())).toMatchObject({
      introduction: null,
    });
    expect(commands.createQuote).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("has a way back to the page of the quote", () => {
    openSavedForm();

    expect(screen.getByRole("link", { name: "Cancel" })).toHaveAttribute(
      "href",
      "/quotes/0190a000-0000-7000-8000-000000000001",
    );
  });

  it("can have another company and currency while nothing was sent", async () => {
    const user = openSavedForm();
    await chooseIn(user, combobox(/^Company/), "cont", "Contoso");
    await chooseIn(user, combobox(/^Currency/), "USD", /^USD/);

    await saveDraft(user);

    await waitFor(() => expect(commands.updateDraft).toHaveBeenCalledOnce());
    expect(sentDraft()).toMatchObject({
      companyId: "0190a000-0000-7000-8000-000000000302",
      personId: null,
      currency: "USD",
    });
    expect(
      screen.queryByText("It cannot change after the quote was sent"),
    ).toBeNull();
  });
});

describe("the form of a draft after an earlier version was sent", () => {
  it("locks the company and the currency, and says why", () => {
    openSavedForm(SENT_BEFORE);

    for (const field of [combobox(/^Company/), combobox(/^Currency/)]) {
      expect(field.matches("[readonly], :disabled")).toBe(true);
      expect(field).toHaveAccessibleDescription(
        "It cannot change after the quote was sent",
      );
    }
    for (const field of [combobox(/^Recipient/), combobox(/^Salesperson/)]) {
      expect(field.matches("[readonly], :disabled")).toBe(false);
    }
  });

  it("still sends the locked values with the changed ones", async () => {
    const user = openSavedForm(SENT_BEFORE);
    await retype(user, textbox(/^Terms/), "Paid at once");

    await saveDraft(user);

    await waitFor(() => expect(commands.updateDraft).toHaveBeenCalledOnce());
    expect(sentDraft()).toMatchObject({
      companyId: "0190a000-0000-7000-8000-000000000301",
      personId: "0190a000-0000-7000-8000-000000000401",
      currency: "EUR",
      terms: "Paid at once",
    });
  });
});

describe("a draft that somebody else saved first", () => {
  it("shows the notice instead of a message and keeps what was typed", async () => {
    await refusedBecauseOfAnother();

    expect(screen.getByRole("alert")).toHaveTextContent(CHANGED_TEXT);
    expect(textbox(/^Terms/)).toHaveValue("Paid at once");
    expect(toast.error).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
  });

  it("shows the fresh values after the button of the notice, and saves with their version", async () => {
    const user = await refusedBecauseOfAnother();

    await user.click(button("Load the current version"));

    await waitFor(() =>
      expect(textbox(/^Terms/)).toHaveValue("Paid in 30 days"),
    );
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
    await retype(user, textbox(/^Terms/), "Paid at once");
    await saveDraft(user);

    await waitFor(() => expect(commands.updateDraft).toHaveBeenCalledTimes(2));
    expect(sentDraft(1)).toMatchObject({
      version: "2027-03-01T10:05:00.000Z",
      terms: "Paid at once",
    });
  });

  it("does not replace what was typed after a refresh that nobody asked for", async () => {
    const user = openSavedForm();
    await retype(user, textbox(/^Terms/), "Paid at once");

    database.current = CHANGED_BY_ANOTHER;
    act(() => page.refresh());

    expect(textbox(/^Terms/)).toHaveValue("Paid at once");
    await saveDraft(user);
    await waitFor(() => expect(commands.updateDraft).toHaveBeenCalledOnce());
    expect(sentDraft()).toMatchObject({ version: "2027-03-01T10:00:00.123Z" });
  });
});
