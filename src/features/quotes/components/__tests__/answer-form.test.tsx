import { screen, within } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock(
  "@/i18n/routing",
  async () => (await import("./quotes-ui-fixture")).routing,
);
vi.mock(
  "../../services/commands/answer-quote",
  async () => (await import("./quotes-ui-fixture")).commandFiles.answerQuote,
);

import { AnswerForm } from "../answer-form";
import {
  ACCEPT,
  ACCEPTED_INPUT,
  fillAcceptance,
  openForm,
  REJECT,
  TOKEN,
} from "./answer-form-fixture";
import {
  button,
  commands,
  open,
  prepareBrowser,
  radio,
  refresh,
  resetQuotesUi,
  retype,
  textbox,
} from "./quotes-ui-fixture";

const NAME_PROBLEM = "Enter a name of up to 100 characters";

function fieldsShown(): (string | null)[] {
  return ["First name", "Last name", "Email", "Comment"].filter(
    (name) =>
      screen.queryByRole("textbox", { name: new RegExp(`^${name}`) }) !== null,
  );
}

beforeAll(prepareBrowser);

beforeEach(resetQuotesUi);

describe("the form before a choice", () => {
  it.each([
    [
      "en",
      "Your answer",
      "Accept the quote",
      "Reject the quote",
      "Anyone who has this link can accept the quote.",
    ],
    [
      "pl",
      "Twoja odpowiedź",
      "Akceptuję ofertę",
      "Odrzucam ofertę",
      "Ofertę może zaakceptować każdy, kto ma ten link.",
    ],
  ] as const)(
    "has in %s the note and two answers, none of them chosen",
    (locale, legend, accept, reject, note) => {
      openForm({ locale });

      expect(screen.getByText(note)).toBeInTheDocument();
      const choices = within(
        screen.getByRole("radiogroup", { name: legend }),
      ).getAllByRole("radio");
      expect(choices).toHaveLength(2);
      expect(choices[0]).toHaveAccessibleName(accept);
      expect(choices[1]).toHaveAccessibleName(reject);
      for (const choice of choices) {
        expect(choice).not.toBeChecked();
      }
    },
  );

  it("has no field, no checkbox and no button", () => {
    openForm();

    expect(screen.getAllByRole("radio")).toHaveLength(2);
    for (const role of ["textbox", "checkbox", "button"]) {
      expect(screen.queryByRole(role)).toBeNull();
    }
  });
});

describe("the form of an acceptance", () => {
  it("asks for the name, the email and the agreement, and not for a comment", async () => {
    const user = openForm();

    await user.click(radio(ACCEPT));

    expect(radio(ACCEPT)).toBeChecked();
    expect(fieldsShown()).toEqual(["First name", "Last name", "Email"]);
    const checkbox = screen.getByRole("checkbox", {
      name: /^I accept this quote\.\s+I may do it for the company\.$/,
    });
    expect(checkbox).not.toBeChecked();
    expect(checkbox).toBeRequired();
    expect(
      screen.getAllByRole("button").map(({ textContent }) => textContent),
    ).toEqual(["Accept the quote"]);
    expect(screen.getByText(/^I accept this quote\./).textContent).toBe(
      "I accept this quote.\nI may do it for the company.",
    );
  });

  it("shows HTML in the text of the agreement as text", async () => {
    const user = open(
      <AnswerForm
        token={TOKEN}
        consentText={"<b>Terms</b><script>1</script>"}
      />,
    );

    await user.click(radio(ACCEPT));

    expect(
      screen.getByText("<b>Terms</b><script>1</script>"),
    ).toBeInTheDocument();
    expect(document.body.querySelector("script, b")).toBeNull();
  });

  it("says what is missing next to each field, and sends nothing", async () => {
    const user = openForm();
    await user.click(radio(ACCEPT));

    await user.click(button(ACCEPT));

    expect(textbox(/^First name/)).toHaveAccessibleDescription(NAME_PROBLEM);
    expect(textbox(/^Last name/)).toHaveAccessibleDescription(NAME_PROBLEM);
    expect(textbox(/^Email/)).toHaveAccessibleDescription(
      "Enter a correct email address",
    );
    expect(screen.getByRole("checkbox")).toHaveAccessibleDescription(
      "Check this box to accept the quote",
    );
    for (const field of [
      textbox(/^First name/),
      textbox(/^Last name/),
      textbox(/^Email/),
      screen.getByRole("checkbox"),
    ]) {
      expect(field).toBeInvalid();
    }
    expect(commands.answerQuote).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
  });

  it("is not sent without the agreement, and says only that", async () => {
    const user = openForm();
    await fillAcceptance(user);
    await user.click(screen.getByRole("checkbox"));

    await user.click(button(ACCEPT));

    expect(
      screen.getByText("Check this box to accept the quote"),
    ).toBeInTheDocument();
    expect(screen.queryByText(NAME_PROBLEM)).toBeNull();
    expect(screen.queryByText("Enter a correct email address")).toBeNull();
    expect(commands.answerQuote).not.toHaveBeenCalled();

    await user.click(screen.getByRole("checkbox"));
    await user.click(button(ACCEPT));
    expect(commands.answerQuote.mock.calls.map(([input]) => input)).toEqual([
      ACCEPTED_INPUT,
    ]);
    expect(screen.queryByText("Check this box to accept the quote")).toBeNull();
  });

  it("is not sent with a wrong email, which stays in the field", async () => {
    const user = openForm();
    await fillAcceptance(user);
    await retype(user, textbox(/^Email/), "ewa@");

    await user.click(button(ACCEPT));

    expect(textbox(/^Email/)).toHaveAccessibleDescription(
      "Enter a correct email address",
    );
    expect(textbox(/^Email/)).toHaveValue("ewa@");
    expect(textbox(/^First name/)).toBeValid();
    expect(commands.answerQuote).not.toHaveBeenCalled();
  });
});

describe("the form of a rejection", () => {
  it("has only a comment", async () => {
    const user = openForm();

    await user.click(radio(REJECT));

    expect(fieldsShown()).toEqual(["Comment"]);
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(
      screen.getAllByRole("button").map(({ textContent }) => textContent),
    ).toEqual(["Reject the quote"]);
  });

  it("is not sent with a comment that is too long", async () => {
    const user = openForm();
    await user.click(radio(REJECT));
    await user.click(textbox(/^Comment/));
    await user.paste("a".repeat(2001));

    await user.click(button(REJECT));

    expect(textbox(/^Comment/)).toHaveAccessibleDescription(
      "Enter up to 2000 characters",
    );
    expect(textbox(/^Comment/)).toHaveValue("a".repeat(2001));
    expect(commands.answerQuote).not.toHaveBeenCalled();
  });
});

describe("a changed choice", () => {
  it("keeps what was typed for both answers", async () => {
    const user = openForm();
    await fillAcceptance(user);

    await user.click(radio(REJECT));
    await user.type(textbox(/^Comment/), "Too expensive");
    await user.click(radio(ACCEPT));

    expect(textbox(/^First name/)).toHaveValue("Ewa");
    expect(textbox(/^Last name/)).toHaveValue("Adamska");
    expect(textbox(/^Email/)).toHaveValue("ewa@northwind.example");
    await user.click(radio(REJECT));
    expect(textbox(/^Comment/)).toHaveValue("Too expensive");
    expect(radio(ACCEPT)).not.toBeChecked();
  });
});
