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

import { answerQuestion, findQuestion } from "@/test/confirm-dialog";
import {
  fillNewQuote,
  fillTypedItem,
  openNewForm,
  openSavedForm,
  resetQuoteForm,
  saveDraft,
} from "./quote-form-fixture";
import {
  answerLater,
  button,
  combobox,
  commands,
  CONNECTION_TEXT,
  fieldOf,
  navigate,
  prepareBrowser,
  productOf,
  retype,
  textbox,
  toast,
  type User,
} from "./quotes-ui-fixture";

async function saveFilled(serviceMode = false): Promise<User> {
  const user = openNewForm({ serviceMode });
  await fillNewQuote(user);
  await retype(user, fieldOf(1, /^Quantity/), "2.5");
  await user.type(textbox(/^Terms/), "Paid in 14 days");
  await user.click(button("Add an item by hand"));
  await fillTypedItem(user, 2);
  await saveDraft(user);
  return user;
}

function expectStillTyped(): void {
  expect(combobox(/^Company/)).toHaveValue("Northwind Traders");
  expect(textbox(/^Terms/)).toHaveValue("Paid in 14 days");
  expect(productOf(1)).toHaveValue("CAB-1 · Copper cable");
  expect(fieldOf(1, /^Quantity/)).toHaveValue("2.5");
  expect(fieldOf(2, /^Name/)).toHaveValue("Delivery");
  expect(fieldOf(2, /^Unit/)).toHaveValue("pcs");
  expect(fieldOf(2, /^Net price/)).toHaveValue("20.00");
}

beforeAll(prepareBrowser);

beforeEach(resetQuoteForm);

describe("a quote that is not saved", () => {
  it.each([
    [
      "quotes.amount-too-large",
      "The amount is too large. Check the price and the quantity",
    ],
    ["quotes.price-missing", "An item has no price. Enter it"],
    ["quotes.not-a-draft", "This version can no longer be changed"],
  ])("shows the reason %s and keeps the values", async (code, error) => {
    commands.createQuote.mockResolvedValue({ success: false, code, error });

    await saveFilled();

    await waitFor(() => expect(toast.error.mock.calls).toEqual([[error]]));
    expectStillTyped();
    expect(toast.success).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
  });

  it("tells about a lost connection, keeps the values and can be sent again", async () => {
    commands.createQuote.mockRejectedValueOnce(new Error("offline"));
    const user = await saveFilled();

    await waitFor(() =>
      expect(toast.error.mock.calls).toEqual([[CONNECTION_TEXT]]),
    );
    expectStillTyped();

    await saveDraft(user);

    await waitFor(() => expect(navigate).toHaveBeenCalledOnce());
    expect(commands.createQuote).toHaveBeenCalledTimes(2);
    expect(commands.createQuote.mock.calls[1]?.[0]).toEqual(
      commands.createQuote.mock.calls[0]?.[0],
    );
  });

  it("keeps the changes of a saved draft after a lost connection", async () => {
    commands.updateDraft.mockRejectedValueOnce(new Error("offline"));
    const user = openSavedForm();
    await user.click(button("Remove item 1"));
    await retype(user, fieldOf(1, /^Name/), "Express delivery");

    await saveDraft(user);

    await waitFor(() =>
      expect(toast.error.mock.calls).toEqual([[CONNECTION_TEXT]]),
    );
    expect(fieldOf(1, /^Name/)).toHaveValue("Express delivery");
    expect(screen.queryByRole("group", { name: "Item 2" })).toBeNull();
  });

  it("is sent once and cannot be changed while it is saved", async () => {
    const answer = answerLater(commands.createQuote);
    const user = openNewForm();
    await fillNewQuote(user);
    await user.click(button("Add an item by hand"));
    await fillTypedItem(user, 2);

    await user.dblClick(button("Save the draft"));
    await user.type(fieldOf(2, /^Name/), " again{Enter}");

    expect(commands.createQuote).toHaveBeenCalledOnce();
    for (const field of [
      ...screen.getAllByRole("textbox"),
      ...screen.getAllByRole("combobox"),
    ]) {
      expect(field.matches("[readonly], :disabled")).toBe(true);
    }
    for (const name of ["Remove item 1", "Add a product"]) {
      expect(button(name)).toBeDisabled();
    }

    await answer({ success: false, error: "No" });

    await waitFor(() =>
      expect(fieldOf(2, /^Name/)).not.toHaveAttribute("readonly"),
    );
    expect(fieldOf(2, /^Name/)).toHaveValue("Delivery");
  });
});

describe("a quote in service mode", () => {
  it("is not saved when the question is cancelled, and the form stays as it was", async () => {
    await saveFilled(true);

    await answerQuestion("Service mode", "Cancel");

    expect(commands.createQuote).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
    expectStillTyped();
  });

  it("is saved with the confirmation for this organization", async () => {
    await saveFilled(true);
    await findQuestion("Service mode");
    expect(commands.createQuote).not.toHaveBeenCalled();

    await answerQuestion("Service mode", "Change");

    await waitFor(() => expect(commands.createQuote).toHaveBeenCalledOnce());
    expect(commands.createQuote.mock.calls[0]?.[1]).toEqual({
      serviceModeConfirmed: true,
      organizationId: "0190a000-0000-7000-8000-00000000000a",
    });
  });

  it("is changed only with the confirmation", async () => {
    const user = openSavedForm(undefined, { serviceMode: true });
    await saveDraft(user);
    await findQuestion("Service mode");
    expect(commands.updateDraft).not.toHaveBeenCalled();

    await answerQuestion("Service mode", "Change");

    await waitFor(() => expect(commands.updateDraft).toHaveBeenCalledOnce());
    expect(commands.updateDraft.mock.calls[0]?.[1]).toEqual({
      serviceModeConfirmed: true,
      organizationId: "0190a000-0000-7000-8000-00000000000a",
    });
  });
});
