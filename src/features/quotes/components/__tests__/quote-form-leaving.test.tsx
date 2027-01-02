import { cleanup, screen, waitFor } from "@testing-library/react";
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

import { CABLE, DRAFT } from "./quote-data";
import {
  chooseProduct,
  database,
  fillNewQuote,
  findTotal,
  openNewForm,
  openSavedForm,
  resetQuoteForm,
  saveDraft,
} from "./quote-form-fixture";
import {
  asksBeforeLeaving,
  button,
  CHANGED,
  combobox,
  commands,
  fieldOf,
  navigate,
  NEW_VERSION,
  prepareBrowser,
  retype,
  textbox,
  toast,
  type User,
} from "./quotes-ui-fixture";

const CHANGES: [string, (user: User) => Promise<void>][] = [
  ["a text", (user) => user.type(textbox(/^Terms/), ".")],
  ["a product", (user) => chooseProduct(user, 1, CABLE)],
  [
    "a quantity",
    async (user) => {
      await retype(user, fieldOf(1, /^Quantity/), "5");
      await user.tab();
    },
  ],
  ["the salesperson", (user) => user.clear(combobox(/^Salesperson/))],
  ["a new row", (user) => user.click(button("Add a product"))],
];

beforeAll(prepareBrowser);

beforeEach(resetQuoteForm);

describe("leaving the form of a quote", () => {
  it("asks nothing while nothing was changed, also after the amounts are counted", async () => {
    openSavedForm();
    expect(asksBeforeLeaving()).toBe(false);

    await findTotal("€221.40");

    expect(asksBeforeLeaving()).toBe(false);
  });

  it("asks nothing in a new form with only the defaults", () => {
    openNewForm();

    expect(asksBeforeLeaving()).toBe(false);
  });

  it.each(CHANGES)("asks after a change of %s", async (_, change) => {
    const user = openNewForm();

    await change(user);

    expect(asksBeforeLeaving()).toBe(true);
  });

  it("asks after a saved row is removed and after a discount for all", async () => {
    const user = openSavedForm();
    await user.click(button("Remove item 2"));
    expect(asksBeforeLeaving()).toBe(true);
    cleanup();

    const another = openSavedForm();
    await another.type(textbox("Discount for all items"), "5");
    await another.click(button("Set"));
    expect(asksBeforeLeaving()).toBe(true);
  });

  it("asks nothing again when a text is as it was", async () => {
    const user = openSavedForm();
    await user.type(textbox(/^Terms/), "!");
    expect(asksBeforeLeaving()).toBe(true);

    await user.type(textbox(/^Terms/), "{Backspace}");

    expect(asksBeforeLeaving()).toBe(false);
  });

  it("still asks after a save that failed", async () => {
    commands.createQuote.mockRejectedValueOnce(new Error("offline"));
    const user = openNewForm();
    await fillNewQuote(user);

    await saveDraft(user);

    await waitFor(() => expect(toast.error).toHaveBeenCalledOnce());
    expect(asksBeforeLeaving()).toBe(true);
  });

  it("asks nothing after the quote is saved", async () => {
    const user = openNewForm();
    await fillNewQuote(user);
    expect(asksBeforeLeaving()).toBe(true);

    await saveDraft(user);

    await waitFor(() => expect(navigate).toHaveBeenCalledOnce());
    await waitFor(() => expect(asksBeforeLeaving()).toBe(false));
  });

  it("asks nothing after the version of another person is loaded", async () => {
    const user = openSavedForm();
    await user.type(textbox(/^Terms/), "!");
    commands.updateDraft.mockResolvedValueOnce(CHANGED);
    database.current = {
      ...DRAFT,
      current: { ...DRAFT.current, version: NEW_VERSION, terms: "Other" },
    };
    await saveDraft(user);
    await screen.findByRole("alert");
    expect(asksBeforeLeaving()).toBe(true);

    await user.click(button("Load the current version"));

    await waitFor(() => expect(textbox(/^Terms/)).toHaveValue("Other"));
    expect(asksBeforeLeaving()).toBe(false);
  });

  it("asks nothing once the form is gone", async () => {
    const user = openNewForm();
    await user.type(textbox(/^Terms/), "Paid at once");
    expect(asksBeforeLeaving()).toBe(true);

    cleanup();

    expect(asksBeforeLeaving()).toBe(false);
  });
});
