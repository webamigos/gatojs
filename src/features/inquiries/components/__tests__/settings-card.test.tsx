import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("sonner", async () => (await import("./inquiries-ui-fixture")).sonner);
vi.mock(
  "@/i18n/routing",
  async () => (await import("./inquiries-ui-fixture")).routing,
);
vi.mock(
  "../../services/commands/update-settings-command",
  async () =>
    (await import("./inquiries-ui-fixture")).commandFiles.updateSettings,
);

import { answerQuestion } from "@/test/confirm-dialog";
import type { InquirySettingsView } from "../../contracts/inquiry.types";
import { SettingsCard } from "../settings-card";
import {
  answerLater,
  button,
  CHANGED,
  CHANGED_TEXT,
  commands,
  CONFIRMATION,
  CONNECTION_TEXT,
  DENIED,
  DENIED_TEXT,
  formOf,
  NEW_VERSION,
  OLD_VERSION,
  openWithRefresh,
  page,
  prepareBrowser,
  refresh,
  region,
  resetInquiriesUi,
  retype,
  textbox,
  toast,
  type AppOptions,
  type User,
} from "./inquiries-ui-fixture";

const SAVED: InquirySettingsView = { version: OLD_VERSION, keepMonths: 24 };
const NOT_SET_YET: InquirySettingsView = { version: null, keepMonths: 12 };
const WRONG = "Type a whole number from 1 to 120";

let inDatabase: InquirySettingsView;

function show(settings = SAVED, options: AppOptions = {}): User {
  inDatabase = settings;
  return openWithRefresh(() => <SettingsCard settings={inDatabase} />, options);
}

const months = () => textbox(/^Months to keep finished inquiries/);
const sent = () => commands.updateSettings.mock.calls.map(([input]) => input);

async function save(user: User, text: string) {
  await retype(user, months(), text);
  await user.click(button("Save"));
}

beforeAll(prepareBrowser);

beforeEach(resetInquiriesUi);

describe("the time of keeping inquiries", () => {
  it("is shown in months, with what is deleted and what stays", () => {
    show();

    expect(region("Deleting old inquiries")).toContainElement(months());
    expect(months()).toHaveValue("24");
    expect(months()).toHaveAccessibleDescription(
      "A finished inquiry is deleted for good after this time, together with its history. Spam is deleted after 30 days. Contacts and quotes stay.",
    );
  });

  it("is in the language of the page", () => {
    show(NOT_SET_YET, { locale: "pl" });

    expect(region("Usuwanie starych zapytań")).toContainElement(
      textbox(/^Ile miesięcy trzymać zakończone zapytania/),
    );
    expect(button("Zapisz")).toBeVisible();
  });

  it.each([
    ["1", 1],
    ["36", 36],
    ["120", 120],
  ])("is saved as a number: %s", async (text, keepMonths) => {
    const user = show();

    await save(user, text);

    await waitFor(() => expect(refresh).toHaveBeenCalled());
    expect(sent()).toEqual([
      { version: "2027-03-01T10:00:00.123Z", keepMonths },
    ]);
    expect(toast.success.mock.calls).toEqual([["Settings saved"]]);
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("is saved for the first time without a version, and then with the new one", async () => {
    const user = show(NOT_SET_YET);
    expect(months()).toHaveValue("12");
    commands.updateSettings.mockImplementationOnce(async () => {
      inDatabase = { version: NEW_VERSION, keepMonths: 6 };
      return { success: true };
    });
    await save(user, "6");
    await waitFor(() => expect(toast.success).toHaveBeenCalledOnce());
    await waitFor(() => expect(button("Save")).toBeEnabled());

    await save(user, "7");

    await waitFor(() => expect(sent()).toHaveLength(2));
    expect(sent()).toEqual([
      { version: null, keepMonths: 6 },
      { version: "2027-03-01T10:05:00.000Z", keepMonths: 7 },
    ]);
  });

  it.each(["0", "121", "1.5", "-3"])(
    "is not sent when it is %s",
    async (text) => {
      const user = show();

      await save(user, text);

      await waitFor(() => expect(months()).toBeInvalid());
      expect(months()).toHaveAccessibleDescription(WRONG);
      expect(commands.updateSettings).not.toHaveBeenCalled();
    },
  );

  it("is not sent empty, and can be corrected", async () => {
    const user = show();
    await user.clear(months());
    await user.click(button("Save"));
    await waitFor(() => expect(months()).toHaveAccessibleDescription(WRONG));
    expect(commands.updateSettings).not.toHaveBeenCalled();

    await save(user, "12");

    await waitFor(() => expect(commands.updateSettings).toHaveBeenCalledOnce());
    expect(screen.queryByText(WRONG)).toBeNull();
  });

  it("is saved without a reload of the page", async () => {
    show();

    const isLeftToBrowser = fireEvent.submit(formOf(months()));

    expect(isLeftToBrowser).toBe(false);
    await waitFor(() => expect(toast.success).toHaveBeenCalledOnce());
  });

  it("is sent once after a double click", async () => {
    const answer = answerLater(commands.updateSettings);
    const user = show();

    await user.dblClick(button("Save"));
    await user.click(button("Save"));

    expect(commands.updateSettings).toHaveBeenCalledOnce();
    await answer({ success: true });
    await waitFor(() => expect(toast.success).toHaveBeenCalledOnce());
    expect(commands.updateSettings).toHaveBeenCalledOnce();
  });
});

describe("the time of keeping inquiries that is not saved", () => {
  it.each([
    ["a refusal", () => Promise.resolve(DENIED), DENIED_TEXT],
    [
      "a lost connection",
      () => Promise.reject(new Error("offline")),
      CONNECTION_TEXT,
    ],
  ])("because of %s stays in the field", async (_, answer, text) => {
    commands.updateSettings.mockImplementationOnce(answer);
    const user = show();

    await save(user, "36");

    await waitFor(() => expect(toast.error.mock.calls).toEqual([[text]]));
    expect(months()).toHaveValue("36");
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("because somebody changed it shows a notice, and then the value of that person", async () => {
    commands.updateSettings.mockResolvedValueOnce(CHANGED);
    const user = show();
    inDatabase = { version: NEW_VERSION, keepMonths: 48 };
    await save(user, "36");
    expect(await screen.findByRole("alert")).toHaveTextContent(CHANGED_TEXT);
    expect(months()).toHaveValue("36");
    expect(toast.error).not.toHaveBeenCalled();

    await user.click(button("Load the current version"));

    await waitFor(() => expect(months()).toHaveValue("48"));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("stays in the field when the page refreshes, and never replaces a value of somebody else", async () => {
    const user = show();
    await retype(user, months(), "36");

    inDatabase = { version: NEW_VERSION, keepMonths: 48 };
    act(() => page.refresh());

    expect(months()).toHaveValue("36");
    await user.click(button("Save"));
    await waitFor(() => expect(commands.updateSettings).toHaveBeenCalled());
    expect(sent()).toEqual([
      { version: "2027-03-01T10:00:00.123Z", keepMonths: 36 },
    ]);
  });

  it("waits in service mode for the confirmation", async () => {
    const user = show(SAVED, { serviceMode: true });
    await save(user, "36");
    await answerQuestion("Service mode", "Cancel");
    expect(commands.updateSettings).not.toHaveBeenCalled();
    expect(months()).toHaveValue("36");

    await user.click(button("Save"));
    await answerQuestion("Service mode", "Change");

    await waitFor(() => expect(commands.updateSettings).toHaveBeenCalledOnce());
    expect(commands.updateSettings.mock.calls[0]?.[1]).toEqual(CONFIRMATION);
  });
});
