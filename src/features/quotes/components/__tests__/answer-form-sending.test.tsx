import { screen, waitFor } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock(
  "@/i18n/routing",
  async () => (await import("./quotes-ui-fixture")).routing,
);
vi.mock(
  "../../services/commands/answer-quote",
  async () => (await import("./quotes-ui-fixture")).commandFiles.answerQuote,
);

import {
  ACCEPT,
  ACCEPTED_INPUT,
  fillAcceptance,
  openForm,
  REJECT,
  sendAcceptance,
  sendRejection,
  TOKEN,
} from "./answer-form-fixture";
import {
  answerLater,
  button,
  commands,
  CONNECTION_TEXT,
  prepareBrowser,
  radio,
  refresh,
  resetQuotesUi,
  textbox,
} from "./quotes-ui-fixture";

const SAVED = { success: true, data: { answeredOn: "2027-03-01" } };

beforeAll(prepareBrowser);

beforeEach(() => {
  resetQuotesUi();
  commands.answerQuote.mockResolvedValue(SAVED);
});

function sentInputs(): unknown[] {
  return commands.answerQuote.mock.calls.map(([input]) => input);
}

describe("an answer that is saved", () => {
  it("sends what was typed for an acceptance, and loads the page again", async () => {
    const user = openForm();

    await sendAcceptance(user);

    await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
    expect(sentInputs()).toEqual([ACCEPTED_INPUT]);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("sends for a rejection only the comment, also when a name was typed before", async () => {
    const user = openForm();
    await fillAcceptance(user);

    await sendRejection(user);

    await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
    expect(sentInputs()).toEqual([
      {
        token: TOKEN,
        locale: "en",
        answer: "rejected",
        comment: "Too expensive",
      },
    ]);
  });

  it("needs no comment for a rejection", async () => {
    const user = openForm();
    await user.click(radio(REJECT));

    await user.click(button(REJECT));

    await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
    const [input] = sentInputs() as [{ comment: unknown }];
    expect(["", null]).toContain(input.comment);
  });

  it("is sent in the language of the page", async () => {
    const user = openForm({ locale: "pl" });
    await user.click(radio("Odrzucam ofertę"));

    await user.click(button("Odrzucam ofertę"));

    await waitFor(() => expect(commands.answerQuote).toHaveBeenCalledOnce());
    expect(sentInputs()).toMatchObject([{ locale: "pl" }]);
  });

  it("is sent once after a double click, and nothing more while it waits", async () => {
    const answer = answerLater(commands.answerQuote);
    const user = openForm();
    await fillAcceptance(user);

    await user.dblClick(button(ACCEPT));
    await user.click(button(ACCEPT));
    await user.type(textbox(/^First name/), "{Enter}");

    expect(commands.answerQuote).toHaveBeenCalledOnce();
    expect(refresh).not.toHaveBeenCalled();
    await answer(SAVED);
    await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
    expect(commands.answerQuote).toHaveBeenCalledOnce();
  });
});

describe("an answer that can work in a moment", () => {
  it.each([
    ["quotes.answer-not-saved", "The answer could not be saved. Try again"],
    ["quotes.too-many-attempts", "Too many attempts. Try again in a minute"],
    ["core.invalid-input", "Invalid data"],
  ])(
    "keeps the page and what was typed after %s, and can be sent again",
    async (code, error) => {
      commands.answerQuote.mockResolvedValueOnce({
        success: false,
        code,
        error,
      });
      const user = openForm();

      await sendAcceptance(user);

      expect(await screen.findByRole("alert")).toHaveTextContent(error);
      expect(refresh).not.toHaveBeenCalled();
      expect(textbox(/^First name/)).toHaveValue("Ewa");
      expect(textbox(/^Last name/)).toHaveValue("Adamska");
      expect(textbox(/^Email/)).toHaveValue("ewa@northwind.example");
      expect(screen.getByRole("checkbox")).toBeChecked();

      await user.click(button(ACCEPT));
      await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
      expect(sentInputs()).toEqual([ACCEPTED_INPUT, ACCEPTED_INPUT]);
      expect(screen.queryByRole("alert")).toBeNull();
    },
  );

  it("keeps the page and the comment after a lost connection", async () => {
    commands.answerQuote.mockRejectedValueOnce(new Error("offline"));
    const user = openForm();

    await sendRejection(user);

    expect(await screen.findByRole("alert")).toHaveTextContent(CONNECTION_TEXT);
    expect(refresh).not.toHaveBeenCalled();
    expect(textbox(/^Comment/)).toHaveValue("Too expensive");

    await user.click(button(REJECT));
    await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
    expect(commands.answerQuote).toHaveBeenCalledTimes(2);
  });
});

describe("a quote that changed in the meantime", () => {
  it.each([
    ["quotes.already-accepted", "The customer has already accepted this quote"],
    ["quotes.already-rejected", "This quote was already rejected"],
    ["quotes.outdated", "This quote is outdated. Ask for the new version"],
    ["quotes.expired", "The quote is no longer valid. Ask for a new one"],
    [
      "quotes.link-closed",
      "This link does not work. Ask the person who sent it for a new one",
    ],
    ["quotes.not-sent", "This version was not sent"],
  ])("says why after %s, and loads the page again", async (code, error) => {
    commands.answerQuote.mockResolvedValueOnce({ success: false, code, error });
    const user = openForm();

    await sendRejection(user);

    await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
    expect(screen.getByRole("alert")).toHaveTextContent(error);
    expect(commands.answerQuote).toHaveBeenCalledOnce();
  });
});
