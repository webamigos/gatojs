import { screen, waitFor, within } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("sonner", async () => ({
  toast: (await import("./quotes-ui-fixture")).toast,
}));
vi.mock(
  "@/i18n/routing",
  async () => (await import("./quotes-ui-fixture")).routing,
);
vi.mock(
  "../../services/commands/record-answer-command",
  async () => (await import("./quotes-ui-fixture")).commandFiles.recordAnswer,
);

import { answerQuestion } from "@/test/confirm-dialog";
import { RecordAnswerCard } from "../record-answer-card";
import {
  answerLater,
  button,
  commands,
  CONNECTION_TEXT,
  open,
  ORGANIZATION_ID,
  prepareBrowser,
  radio,
  refresh,
  region,
  resetQuotesUi,
  retype,
  textbox,
  toast,
  type AppOptions,
  type User,
} from "./quotes-ui-fixture";

const VERSION_ID = "0190a000-0000-7000-8000-000000000101";
const SAVE = "Save the answer";
const DAY_PROBLEM = "Choose a day from the day of sending until today";
const SAVED = { success: true, data: { answeredOn: "2027-03-01" } };

function openCard(options: AppOptions = {}): User {
  return open(
    <RecordAnswerCard versionId={VERSION_ID} today="2027-03-01" />,
    options,
  );
}

async function fillNames(user: User): Promise<void> {
  await user.type(textbox(/^First name/), "Ewa");
  await user.type(textbox(/^Last name/), "Adamska");
}

beforeAll(prepareBrowser);

beforeEach(() => {
  resetQuotesUi();
  commands.recordAnswer.mockResolvedValue(SAVED);
});

describe("the card for an answer given outside of the page", () => {
  it.each([
    [
      "en",
      "Write down the answer",
      "Use it when the customer answered by mail, by phone or on paper.",
      "Answer",
      ["Accepted", "Rejected"],
    ],
    [
      "pl",
      "Zapisz odpowiedź klienta",
      "Użyj, gdy klient odpowiedział mailem, telefonicznie albo na papierze.",
      "Odpowiedź",
      ["Akceptacja", "Odrzucenie"],
    ],
  ] as const)(
    "has in %s only a choice at first",
    (locale, title, hint, legend, names) => {
      openCard({ locale });

      const card = region(title);
      expect(card).toHaveTextContent(hint);
      const choices = within(
        screen.getByRole("radiogroup", { name: legend }),
      ).getAllByRole("radio");
      expect(choices).toHaveLength(2);
      names.forEach((name, index) => {
        expect(choices[index]).toHaveAccessibleName(name);
        expect(choices[index]).not.toBeChecked();
      });
      expect(screen.queryByRole("textbox")).toBeNull();
      expect(screen.queryByRole("button")).toBeNull();
    },
  );

  it("saves an acceptance with the name and today, and says so", async () => {
    const user = openCard();
    await user.click(radio("Accepted"));
    expect(textbox(/^Day/)).toHaveValue("03/01/2027");
    await fillNames(user);

    await user.click(button(SAVE));

    await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
    expect(commands.recordAnswer).toHaveBeenCalledOnce();
    expect(commands.recordAnswer.mock.calls[0]?.[0]).toMatchObject({
      versionId: "0190a000-0000-7000-8000-000000000101",
      answer: "accepted",
      day: "2027-03-01",
      firstName: "Ewa",
      lastName: "Adamska",
    });
    expect(toast.success.mock.calls).toEqual([["Answer saved"]]);
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("saves a rejection with the comment and another day, and no name typed before", async () => {
    const user = openCard();
    await user.click(radio("Accepted"));
    await fillNames(user);
    await user.click(radio("Rejected"));
    expect(screen.queryByRole("textbox", { name: /^First name/ })).toBeNull();
    await user.type(textbox(/^Comment/), "Too expensive");
    await retype(user, textbox(/^Day/), "2/27/2027");

    await user.click(button(SAVE));

    await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
    expect(commands.recordAnswer.mock.calls[0]?.[0]).toEqual({
      versionId: "0190a000-0000-7000-8000-000000000101",
      answer: "rejected",
      day: "2027-02-27",
      firstName: null,
      lastName: null,
      comment: "Too expensive",
    });
  });

  it("saves once after a double click", async () => {
    const answer = answerLater(commands.recordAnswer);
    const user = openCard();
    await user.click(radio("Rejected"));

    await user.dblClick(button(SAVE));

    expect(commands.recordAnswer).toHaveBeenCalledOnce();
    await answer(SAVED);
    await waitFor(() => expect(toast.success).toHaveBeenCalledOnce());
    expect(commands.recordAnswer).toHaveBeenCalledOnce();
  });
});

describe("an answer that is not written down", () => {
  it("needs both names for an acceptance", async () => {
    const user = openCard();
    await user.click(radio("Accepted"));

    await user.click(button(SAVE));

    for (const name of [/^First name/, /^Last name/]) {
      expect(textbox(name)).toHaveAccessibleDescription(
        "Enter a name of up to 100 characters",
      );
      expect(textbox(name)).toBeInvalid();
    }
    expect(textbox(/^Day/)).toBeValid();
    expect(commands.recordAnswer).not.toHaveBeenCalled();
  });

  it("needs a day", async () => {
    const user = openCard();
    await user.click(radio("Rejected"));
    await user.clear(textbox(/^Day/));

    await user.click(button(SAVE));

    expect(textbox(/^Day/)).toHaveAccessibleDescription(DAY_PROBLEM);
    expect(commands.recordAnswer).not.toHaveBeenCalled();
  });

  it("has a day that the server refused, and keeps what was typed", async () => {
    commands.recordAnswer.mockResolvedValueOnce({
      success: false,
      code: "core.invalid-input",
      error: "Invalid data",
    });
    const user = openCard();
    await user.click(radio("Accepted"));
    await fillNames(user);

    await user.click(button(SAVE));

    await waitFor(() =>
      expect(textbox(/^Day/)).toHaveAccessibleDescription(DAY_PROBLEM),
    );
    expect(textbox(/^Day/)).toBeInvalid();
    expect(textbox(/^First name/)).toHaveValue("Ewa");
    expect(toast.success).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
  });

  it("says why for another refusal, and that the connection was lost", async () => {
    commands.recordAnswer.mockResolvedValueOnce({
      success: false,
      code: "quotes.expired",
      error: "The quote is no longer valid. Ask for a new one",
    });
    commands.recordAnswer.mockRejectedValueOnce(new Error("offline"));
    const user = openCard();
    await user.click(radio("Rejected"));

    await user.click(button(SAVE));
    await waitFor(() =>
      expect(toast.error.mock.calls).toEqual([
        ["The quote is no longer valid. Ask for a new one"],
      ]),
    );
    expect(textbox(/^Day/)).toBeValid();
    await user.click(button(SAVE));

    await waitFor(() =>
      expect(toast.error).toHaveBeenLastCalledWith(CONNECTION_TEXT),
    );
    expect(toast.success).not.toHaveBeenCalled();
  });
});

describe("the card in service mode", () => {
  it("asks for the confirmation, and saves nothing after Cancel", async () => {
    const user = openCard({ serviceMode: true });
    await user.click(radio("Rejected"));
    await user.click(button(SAVE));
    await answerQuestion("Service mode", "Cancel");
    expect(commands.recordAnswer).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();

    await user.click(button(SAVE));
    await answerQuestion("Service mode", "Change");

    await waitFor(() => expect(commands.recordAnswer).toHaveBeenCalledOnce());
    expect(commands.recordAnswer.mock.calls[0]?.[1]).toEqual({
      serviceModeConfirmed: true,
      organizationId: ORGANIZATION_ID,
    });
  });
});
