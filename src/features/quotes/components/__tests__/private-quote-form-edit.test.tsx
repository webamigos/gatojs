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

import { updateDraftSchema } from "../../contracts/quote.schemas";
import {
  DRAFT,
  PRIVATE_DRAFT,
  PRIVATE_ERASED,
  PRIVATE_SENT_BEFORE,
  TWO_VERSIONS,
  WITHOUT_CUSTOMER,
} from "./quote-data";
import {
  database,
  openSavedForm,
  questions,
  resetQuoteForm,
  saveDraft,
  sentDraft,
} from "./quote-form-fixture";
import {
  asksBeforeLeaving,
  button,
  CHANGED,
  chooseIn,
  combobox,
  commands,
  fieldOf,
  NEW_VERSION,
  prepareBrowser,
  radio,
  retype,
  toast,
} from "./quotes-ui-fixture";

const FIXED = "It cannot change after the quote was sent";

const field = (name: RegExp) => screen.queryByRole("combobox", { name });

function isLocked(control: HTMLElement): boolean {
  return control.matches("[readonly], :disabled");
}

function isChoiceLocked(): boolean {
  return screen
    .getByRole("radiogroup", { name: "Customer" })
    .matches('[aria-readonly="true"], [aria-disabled="true"]');
}

beforeAll(prepareBrowser);

beforeEach(resetQuoteForm);

describe("the form of a saved quote for a private person", () => {
  it("opens with the person", async () => {
    openSavedForm(PRIVATE_DRAFT);

    expect(radio("Private person")).toBeChecked();
    expect(combobox(/^Person/)).toHaveValue("Anna Nowak");
    expect(isLocked(combobox(/^Person/))).toBe(false);
    expect(isChoiceLocked()).toBe(false);
    expect(field(/^Company/)).toBeNull();
    expect(field(/^Recipient/)).toBeNull();
    expect(screen.queryByText(FIXED)).toBeNull();
    await waitFor(() => expect(questions()).not.toEqual([]));
    expect(questions()[0]?.companyId).toBeNull();
  });

  it("sends the same person, no company and no new field", async () => {
    const user = openSavedForm(PRIVATE_DRAFT);
    await retype(user, fieldOf(1, /^Quantity/), "3");

    await saveDraft(user);

    await waitFor(() =>
      expect(toast.success.mock.calls).toEqual([["Quote saved"]]),
    );
    expect(sentDraft()).toMatchObject({
      versionId: "0190a000-0000-7000-8000-000000000101",
      companyId: null,
      personId: "0190a000-0000-7000-8000-000000000401",
      items: [{ quantity: "3" }, { name: "Delivery" }],
    });
    expect(updateDraftSchema.safeParse(sentDraft()).success).toBe(true);
  });

  it("can have another person while nothing was sent", async () => {
    const user = openSavedForm(PRIVATE_DRAFT);
    await chooseIn(user, combobox(/^Person/), "ewa", "Ewa Adamska");

    await saveDraft(user);

    await waitFor(() => expect(commands.updateDraft).toHaveBeenCalledOnce());
    expect(sentDraft()).toMatchObject({
      companyId: null,
      personId: "0190a000-0000-7000-8000-000000000402",
    });
  });

  it("is not sent after the person was cleared", async () => {
    const user = openSavedForm(PRIVATE_DRAFT);
    await user.clear(combobox(/^Person/));

    await saveDraft(user);

    await waitFor(() =>
      expect(combobox(/^Person/)).toHaveAccessibleDescription(
        "Choose a person",
      ),
    );
    expect(commands.updateDraft).not.toHaveBeenCalled();
  });

  it("can become a quote for a company, without the person", async () => {
    const user = openSavedForm(PRIVATE_DRAFT);
    await user.click(radio("Company"));
    expect(combobox(/^Recipient/)).toHaveValue("");
    await chooseIn(user, combobox(/^Company/), "cont", "Contoso");

    await saveDraft(user);

    await waitFor(() => expect(commands.updateDraft).toHaveBeenCalledOnce());
    expect(sentDraft()).toMatchObject({
      companyId: "0190a000-0000-7000-8000-000000000302",
      personId: null,
    });
  });
});

describe("the form of a saved quote for a company", () => {
  it("can become a quote for a private person, without the company", async () => {
    const user = openSavedForm(DRAFT);
    expect(radio("Company")).toBeChecked();
    expect(asksBeforeLeaving()).toBe(false);

    await user.click(radio("Private person"));

    expect(asksBeforeLeaving()).toBe(true);
    expect(combobox(/^Person/)).toHaveValue("");
    await chooseIn(user, combobox(/^Person/), "ewa", "Ewa Adamska");
    await saveDraft(user);
    await waitFor(() => expect(commands.updateDraft).toHaveBeenCalledOnce());
    expect(sentDraft()).toMatchObject({
      companyId: null,
      personId: "0190a000-0000-7000-8000-000000000402",
    });
  });

  it("shows the person after somebody else made it private and the fresh version was loaded", async () => {
    const user = openSavedForm(DRAFT);
    commands.updateDraft.mockResolvedValueOnce(CHANGED);
    database.current = {
      ...PRIVATE_DRAFT,
      current: { ...PRIVATE_DRAFT.current, version: NEW_VERSION },
    };
    await saveDraft(user);
    await screen.findByRole("alert");
    expect(radio("Company")).toBeChecked();

    await user.click(button("Load the current version"));

    await waitFor(() => expect(radio("Private person")).toBeChecked());
    expect(combobox(/^Person/)).toHaveValue("Anna Nowak");
  });
});

describe("the form of a quote that lost its customer", () => {
  it("opens with an empty person and waits for a new one", async () => {
    const user = openSavedForm(WITHOUT_CUSTOMER);
    expect(radio("Private person")).toBeChecked();
    expect(combobox(/^Person/)).toHaveValue("");

    await saveDraft(user);

    await waitFor(() =>
      expect(combobox(/^Person/)).toHaveAccessibleDescription(
        "Choose a person",
      ),
    );
    expect(commands.updateDraft).not.toHaveBeenCalled();
    await chooseIn(user, combobox(/^Person/), "ewa", "Ewa Adamska");
    await saveDraft(user);
    await waitFor(() => expect(commands.updateDraft).toHaveBeenCalledOnce());
    expect(sentDraft()).toMatchObject({
      companyId: null,
      personId: "0190a000-0000-7000-8000-000000000402",
    });
  });
});

describe("the customer after an earlier version was sent", () => {
  it("is locked for a private person, and the field says why", async () => {
    const user = openSavedForm(PRIVATE_SENT_BEFORE);

    expect(isChoiceLocked()).toBe(true);
    expect(isLocked(combobox(/^Person/))).toBe(true);
    expect(combobox(/^Person/)).toHaveValue("Anna Nowak");
    expect(combobox(/^Person/)).toHaveAccessibleDescription(FIXED);

    await user.click(radio("Company"));

    expect(radio("Private person")).toBeChecked();
    expect(combobox(/^Person/)).toHaveValue("Anna Nowak");
    expect(field(/^Company/)).toBeNull();
  });

  it("cannot become a private person for a company", async () => {
    const user = openSavedForm(TWO_VERSIONS);
    expect(isChoiceLocked()).toBe(true);

    await user.click(radio("Private person"));

    expect(radio("Company")).toBeChecked();
    expect(combobox(/^Company/)).toHaveValue("Northwind Traders");
    expect(isLocked(combobox(/^Recipient/))).toBe(false);
  });

  it("is sent unchanged with another salesperson and other items", async () => {
    const user = openSavedForm(PRIVATE_SENT_BEFORE);
    await chooseIn(user, combobox(/^Salesperson/), "Marta", "Marta Nowak");
    await retype(user, fieldOf(1, /^Quantity/), "3");

    await saveDraft(user);

    await waitFor(() => expect(commands.updateDraft).toHaveBeenCalledOnce());
    expect(sentDraft()).toMatchObject({
      companyId: null,
      personId: "0190a000-0000-7000-8000-000000000401",
      ownerId: "0190a000-0000-7000-8000-0000000000c2",
      items: [{ quantity: "3" }, { name: "Delivery" }],
    });
  });

  it("is named as removed when the personal data is gone", () => {
    openSavedForm(PRIVATE_ERASED);

    expect(radio("Private person")).toBeChecked();
    expect(combobox(/^Person/)).toHaveValue("Personal data removed");
    expect(isLocked(combobox(/^Person/))).toBe(true);
    expect(isChoiceLocked()).toBe(true);
  });
});
