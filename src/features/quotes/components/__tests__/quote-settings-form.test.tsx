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
  "../../services/commands/update-settings-command",
  async () => (await import("./quotes-ui-fixture")).commandFiles.updateSettings,
);

import { answerQuestion, findQuestion } from "@/test/confirm-dialog";
import type { QuoteSettingsView } from "../../contracts/quote.types";
import { updateSettingsSchema } from "../../contracts/settings.schemas";
import { SettingsForm } from "../settings-form";
import {
  answerLater,
  button,
  CHANGED,
  CHANGED_TEXT,
  commands,
  CONNECTION_TEXT,
  NEW_VERSION,
  OLD_VERSION,
  openWithRefresh,
  prepareBrowser,
  refresh,
  resetQuotesUi,
  retype,
  textbox,
  toast,
  type AppOptions,
  type User,
} from "./quotes-ui-fixture";

const SAVED: QuoteSettingsView = {
  version: OLD_VERSION,
  approvalsOn: true,
  maxDiscountPercent: "7.5",
  validForDays: 14,
  linkDaysAfterEnd: 60,
  consentText: { en: "I accept", pl: null },
};

const NOT_SET_YET: QuoteSettingsView = {
  version: null,
  approvalsOn: true,
  maxDiscountPercent: "0",
  validForDays: 30,
  linkDaysAfterEnd: 90,
  consentText: {},
};

const DISCOUNT = /^Discount without an approval/;
const VALID_DAYS = /^A new quote is valid for \(days\)/;
const LINK_DAYS = /^The link works after the last valid day \(days\)/;
const APPROVALS = { name: "Quotes need an approval" };

let inDatabase: QuoteSettingsView;

function openForm(
  settings: QuoteSettingsView = SAVED,
  options?: AppOptions,
): User {
  inDatabase = settings;
  return openWithRefresh(() => <SettingsForm settings={inDatabase} />, options);
}

function sent(call = 0): unknown {
  return commands.updateSettings.mock.calls[call]?.[0];
}

beforeAll(prepareBrowser);

beforeEach(resetQuotesUi);

describe("the settings of quotes", () => {
  it("show the saved values, with a text for each language", () => {
    openForm();

    expect(screen.getByRole("switch", APPROVALS)).toBeChecked();
    expect(textbox(DISCOUNT)).toHaveValue("7.5");
    expect(textbox(VALID_DAYS)).toHaveValue("14");
    expect(textbox(LINK_DAYS)).toHaveValue("60");
    expect(textbox("Text in: English")).toHaveValue("I accept");
    expect(textbox("Text in: Polish")).toHaveValue("");
    expect(textbox("Text in: Polish")).toHaveAccessibleDescription(
      "Empty: the standard text",
    );
  });

  it("are in the language of the page", () => {
    openForm(SAVED, { locale: "pl" });

    expect(textbox(/^Rabat bez akceptacji/)).toHaveValue("7,5");
    expect(textbox("Tekst, język: angielski")).toHaveValue("I accept");
    expect(textbox("Tekst, język: polski")).toHaveValue("");
  });

  it("say what is turned off without approvals, before it is saved", async () => {
    const user = openForm();
    expect(document.body).toHaveTextContent(
      "A quote with a large discount, a low or unknown margin or a price typed by hand waits for another person.",
    );

    await user.click(screen.getByRole("switch", APPROVALS));

    expect(screen.getByRole("switch", APPROVALS)).not.toBeChecked();
    expect(document.body).toHaveTextContent(
      "Nobody checks the discount, the margin or prices typed by hand. Good for a company with one person.",
    );
    expect(document.body).not.toHaveTextContent("waits for another person");
    expect(commands.updateSettings).not.toHaveBeenCalled();
  });

  it("are saved with every value, the days as numbers", async () => {
    const user = openForm();
    await retype(user, textbox(DISCOUNT), "12.25");
    await retype(user, textbox(VALID_DAYS), "45");
    await retype(user, textbox(LINK_DAYS), "0");
    await user.type(textbox("Text in: Polish"), "Akceptuję");
    await user.click(screen.getByRole("switch", APPROVALS));

    await user.click(button("Save"));

    await waitFor(() => expect(refresh).toHaveBeenCalled());
    expect(commands.updateSettings).toHaveBeenCalledOnce();
    expect(sent()).toEqual({
      version: "2027-03-01T10:00:00.123Z",
      approvalsOn: false,
      maxDiscountPercent: "12.25",
      validForDays: 45,
      linkDaysAfterEnd: 0,
      consentText: { en: "I accept", pl: "Akceptuję" },
    });
    expect(toast.success.mock.calls).toEqual([["Settings saved"]]);
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("can lose a text, which is then the standard one", async () => {
    const user = openForm();
    await user.clear(textbox("Text in: English"));

    await user.click(button("Save"));

    await waitFor(() => expect(commands.updateSettings).toHaveBeenCalledOnce());
    expect(updateSettingsSchema.parse(sent())).toMatchObject({
      consentText: { en: null },
    });
  });

  it("are saved for the first time without a version, and then with the one that came back", async () => {
    const user = openForm(NOT_SET_YET);
    commands.updateSettings.mockImplementationOnce(async () => {
      inDatabase = { ...SAVED, version: NEW_VERSION, validForDays: 30 };
      return { success: true };
    });
    await user.click(button("Save"));
    await waitFor(() => expect(textbox(LINK_DAYS)).toHaveValue("60"));
    expect(sent()).toMatchObject({
      version: null,
      approvalsOn: true,
      maxDiscountPercent: "0",
      validForDays: 30,
      linkDaysAfterEnd: 90,
    });

    await user.click(button("Save"));

    await waitFor(() =>
      expect(commands.updateSettings).toHaveBeenCalledTimes(2),
    );
    expect(sent(1)).toMatchObject({ version: "2027-03-01T10:05:00.000Z" });
  });
});

describe("wrong settings of quotes", () => {
  it.each([
    [DISCOUNT, "100.01", /^Enter a discount from 0 to 100%/],
    [DISCOUNT, "", /^Enter a discount from 0 to 100%/],
    [VALID_DAYS, "0", "Enter a whole number from 1 to 365"],
    [VALID_DAYS, "366", "Enter a whole number from 1 to 365"],
    [VALID_DAYS, "1.5", "Enter a whole number from 1 to 365"],
    [VALID_DAYS, "", "Enter a whole number from 1 to 365"],
    [LINK_DAYS, "3651", "Enter a whole number from 0 to 3650"],
    [LINK_DAYS, "", "Enter a whole number from 0 to 3650"],
    [LINK_DAYS, "-1", "Enter a whole number from 0 to 3650"],
  ])("in %s with “%s” are explained and not sent", async (name, text, why) => {
    const user = openForm();
    await user.clear(textbox(name));
    if (text !== "") {
      await user.type(textbox(name), text);
    }

    await user.click(button("Save"));

    await waitFor(() => expect(textbox(name)).toHaveAccessibleDescription(why));
    expect(textbox(name)).toBeInvalid();
    expect(textbox("Text in: English")).not.toBeInvalid();
    expect(commands.updateSettings).not.toHaveBeenCalled();
  });

  it("have a text that is too long, marked in its own language", async () => {
    const user = openForm();
    await user.click(textbox("Text in: Polish"));
    await user.paste("x".repeat(2001));

    await user.click(button("Save"));

    await waitFor(() =>
      expect(textbox("Text in: Polish")).toHaveAccessibleDescription(
        "Enter up to 2000 characters",
      ),
    );
    expect(textbox("Text in: English")).not.toBeInvalid();
    expect(commands.updateSettings).not.toHaveBeenCalled();
  });
});

describe("settings of quotes that are not saved", () => {
  it("keep what was typed after a lost connection, and can be sent again", async () => {
    commands.updateSettings.mockRejectedValueOnce(new Error("offline"));
    const user = openForm();
    await retype(user, textbox(DISCOUNT), "20");
    await user.click(button("Save"));

    await waitFor(() =>
      expect(toast.error.mock.calls).toEqual([[CONNECTION_TEXT]]),
    );
    expect(textbox(DISCOUNT)).toHaveValue("20");

    await user.click(button("Save"));

    await waitFor(() => expect(toast.success).toHaveBeenCalledOnce());
  });

  it("have a notice when somebody else saved first, and then the fresh values", async () => {
    const user = openForm();
    commands.updateSettings.mockResolvedValueOnce(CHANGED);
    inDatabase = { ...SAVED, version: NEW_VERSION, maxDiscountPercent: "30" };
    await retype(user, textbox(DISCOUNT), "20");

    await user.click(button("Save"));

    expect(await screen.findByRole("alert")).toHaveTextContent(CHANGED_TEXT);
    expect(textbox(DISCOUNT)).toHaveValue("20");
    expect(toast.error).not.toHaveBeenCalled();
    await user.click(button("Load the current version"));
    await waitFor(() => expect(textbox(DISCOUNT)).toHaveValue("30"));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("are sent once and cannot be changed while they are saved", async () => {
    const answer = answerLater(commands.updateSettings);
    const user = openForm();

    await user.dblClick(button("Save"));

    expect(commands.updateSettings).toHaveBeenCalledOnce();
    for (const field of screen.getAllByRole("textbox")) {
      expect(field.matches("[readonly], :disabled")).toBe(true);
    }
    await user.click(screen.getByRole("switch", APPROVALS));
    expect(screen.getByRole("switch", APPROVALS)).toBeChecked();
    await answer({ success: false, error: "No" });
    await waitFor(() =>
      expect(textbox(DISCOUNT)).not.toHaveAttribute("readonly"),
    );
  });

  it("wait in service mode for the confirmation", async () => {
    const user = openForm(SAVED, { serviceMode: true });
    await user.click(button("Save"));
    await answerQuestion("Service mode", "Cancel");
    expect(commands.updateSettings).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();

    await user.click(button("Save"));
    await findQuestion("Service mode");
    await answerQuestion("Service mode", "Change");

    await waitFor(() => expect(commands.updateSettings).toHaveBeenCalledOnce());
    expect(commands.updateSettings.mock.calls[0]?.[1]).toEqual({
      serviceModeConfirmed: true,
      organizationId: "0190a000-0000-7000-8000-00000000000a",
    });
  });
});
