import { screen, waitFor } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("sonner", async () => (await import("./inquiries-ui-fixture")).sonner);
vi.mock(
  "@/i18n/routing",
  async () => (await import("./inquiries-ui-fixture")).routing,
);
vi.mock(
  "../../services/commands/create-form-command",
  async () => (await import("./inquiries-ui-fixture")).commandFiles.createForm,
);
vi.mock(
  "../../services/commands/update-form-command",
  async () => (await import("./inquiries-ui-fixture")).commandFiles.updateForm,
);

import { answerQuestion, findQuestion } from "@/test/confirm-dialog";
import { FormEditor } from "../form-editor";
import {
  answerLater,
  button,
  choose,
  combobox,
  commands,
  CONFIRMATION,
  CONNECTION_TEXT,
  DENIED,
  DENIED_TEXT,
  MEMBERS,
  NEW_FORM_ID,
  navigate,
  OLGA_ID,
  open,
  pasteInto,
  prepareBrowser,
  resetInquiriesUi,
  retype,
  textbox,
  toast,
  type AppOptions,
  type User,
} from "./inquiries-ui-fixture";

const TITLE_PROBLEM = "Type a title of at most 120 characters";
const LONG_TEXT_PROBLEM = "Type at most 2000 characters";
const CONSENT_START =
  "I agree to the processing of my data so that I can get an answer to this inquiry.";

const show = (options: AppOptions = {}) =>
  open(<FormEditor members={MEMBERS} currentUserId={OLGA_ID} />, options);

async function save(user: User, title = "Website") {
  await retype(user, textbox(/^Title/), title);
  await user.click(button("Save"));
}

const sent = () => commands.createForm.mock.calls.map(([input]) => input);

beforeAll(prepareBrowser);

beforeEach(resetInquiriesUi);

describe("the editor of a new form", () => {
  it.each([
    ["en", /^Title/, /^Text of the consent/, CONSENT_START, "Save"],
    [
      "pl",
      /^Tytuł/,
      /^Treść zgody/,
      "Zgadzam się na przetwarzanie moich danych, aby otrzymać odpowiedź na to zapytanie.",
      "Zapisz",
    ],
  ] as const)(
    "starts in %s without a title and with a text of the consent",
    (locale, title, consent, text, save) => {
      show({ locale });

      expect(textbox(title)).toHaveValue("");
      expect(textbox(title)).toBeRequired();
      expect(textbox(consent)).toHaveValue(text);
      expect(button(save)).toBeEnabled();
    },
  );

  it("explains what the texts do and which fields are always there", () => {
    show();

    expect(textbox(/^Title/)).toHaveAccessibleDescription(
      "The person who fills in the form sees it.",
    );
    expect(textbox(/^Text of the consent/)).toHaveAccessibleDescription(
      "An empty field means a form without a consent.",
    );
    expect(combobox(/^Language of the form/)).toHaveAccessibleDescription(
      "The page of the form is always in this language.",
    );
    expect(
      screen.getByText("The email and the message are always required."),
    ).toBeVisible();
  });

  it("saves every value and opens the saved form or the list", async () => {
    const user = show();
    await retype(user, textbox(/^Title/), "Website");
    await retype(user, textbox(/^Text above the form/), "Hello");
    await retype(user, textbox(/^Text of the consent/), "I agree");
    await choose(user, /^Language of the form/, /^(pl|polish|polski)/i);
    await choose(user, /^Name/, "Required");
    await choose(user, /^Phone/, "Do not ask");
    await choose(user, /^Company/, "Optional");

    await user.click(button("Save"));

    await waitFor(() => expect(navigate).toHaveBeenCalledOnce());
    expect(sent()).toEqual([
      {
        title: "Website",
        introduction: "Hello",
        consentText: "I agree",
        locale: "pl",
        nameField: "required",
        phoneField: "off",
        companyField: "optional",
        isConfirmationOn: true,
        notifiedUserIds: ["0190a000-0000-7000-8000-0000000000c1"],
      },
    ]);
    expect([
      "/inquiries/forms",
      "/inquiries/forms/0190a000-0000-7000-8000-000000000009",
    ]).toContain(navigate.mock.calls[0]?.[0]);
    expect(toast.success.mock.calls).toEqual([["Form saved"]]);
    expect(commands.updateForm).not.toHaveBeenCalled();
  });

  it.each(["en", "pl"] as const)(
    "is in the language of the page, %s, until another one is chosen",
    async (locale) => {
      const user = show({ locale });
      await retype(user, textbox(/^(Title|Tytuł)/), "Website");

      await user.click(button(/^(Save|Zapisz)$/));

      await waitFor(() => expect(commands.createForm).toHaveBeenCalledOnce());
      expect(sent()).toMatchObject([{ locale }]);
    },
  );

  it("has no consent when its text is cleared", async () => {
    const user = show();
    await user.clear(textbox(/^Text of the consent/));

    await save(user);

    await waitFor(() => expect(commands.createForm).toHaveBeenCalledOnce());
    const [input] = sent() as [{ consentText: unknown; introduction: unknown }];
    expect(["", null]).toContain(input.consentText);
    expect(["", null]).toContain(input.introduction);
  });
});

describe("wrong values in the editor", () => {
  it.each([
    ["an empty title", ""],
    ["a title of spaces", "   "],
    ["a title of 121 characters", "a".repeat(121)],
  ])("are shown next to %s, and nothing is sent", async (_name, title) => {
    const user = show();
    await user.click(textbox(/^Title/));
    await user.paste(title);

    await user.click(button("Save"));

    expect(textbox(/^Title/)).toBeInvalid();
    expect(textbox(/^Title/)).toHaveAccessibleDescription(TITLE_PROBLEM);
    expect(textbox(/^Title/)).toHaveValue(title);
    expect(textbox(/^Text of the consent/)).toBeValid();
    expect(commands.createForm).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
  });

  it.each([/^Text above the form/, /^Text of the consent/])(
    "are shown next to the long text %s only",
    async (field) => {
      const user = show();
      await pasteInto(user, textbox(field), "a".repeat(2001));

      await save(user);

      expect(textbox(field)).toHaveAccessibleDescription(LONG_TEXT_PROBLEM);
      expect(textbox(field)).toBeInvalid();
      expect(screen.getAllByText(LONG_TEXT_PROBLEM)).toHaveLength(1);
      expect(screen.queryByText(TITLE_PROBLEM)).toBeNull();
      expect(commands.createForm).not.toHaveBeenCalled();
    },
  );

  it("go away after a correction that reaches the limits exactly", async () => {
    const user = show();
    await user.click(button("Save"));
    expect(screen.getByText(TITLE_PROBLEM)).toBeVisible();
    await pasteInto(user, textbox(/^Title/), "a".repeat(120));
    await pasteInto(user, textbox(/^Text above the form/), "b".repeat(2000));
    await pasteInto(user, textbox(/^Text of the consent/), "c".repeat(2000));

    await user.click(button("Save"));

    await waitFor(() => expect(commands.createForm).toHaveBeenCalledOnce());
    expect(screen.queryByText(TITLE_PROBLEM)).toBeNull();
    expect(sent()).toMatchObject([
      {
        title: "a".repeat(120),
        introduction: "b".repeat(2000),
        consentText: "c".repeat(2000),
      },
    ]);
  });
});

describe("a new form that is not saved", () => {
  it("shows the message of a refusal and keeps what was typed", async () => {
    commands.createForm.mockResolvedValueOnce(DENIED);
    const user = show();

    await save(user);

    await waitFor(() =>
      expect(toast.error.mock.calls).toEqual([[DENIED_TEXT]]),
    );
    expect(textbox(/^Title/)).toHaveValue("Website");
    expect(navigate).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("can be sent again after a lost connection", async () => {
    commands.createForm.mockRejectedValueOnce(new Error("offline"));
    const user = show();
    await save(user);
    await waitFor(() =>
      expect(toast.error.mock.calls).toEqual([[CONNECTION_TEXT]]),
    );
    expect(textbox(/^Title/)).toHaveValue("Website");

    await user.click(button("Save"));

    await waitFor(() => expect(navigate).toHaveBeenCalledOnce());
    expect(commands.createForm).toHaveBeenCalledTimes(2);
  });

  it("is added once after a double click", async () => {
    const answer = answerLater(commands.createForm);
    const user = show();
    await retype(user, textbox(/^Title/), "Website");

    await user.dblClick(button("Save"));
    await user.click(button("Save"));
    await user.type(textbox(/^Title/), "{Enter}");

    expect(commands.createForm).toHaveBeenCalledOnce();
    await answer({ success: true, data: { id: NEW_FORM_ID } });
    await waitFor(() => expect(navigate).toHaveBeenCalledOnce());
    expect(commands.createForm).toHaveBeenCalledOnce();
  });
});

describe("a new form in service mode", () => {
  it("is added only with the confirmation of the organization", async () => {
    const user = show({ serviceMode: true });

    await save(user);
    expect(await findQuestion("Service mode")).toBeVisible();
    expect(commands.createForm).not.toHaveBeenCalled();
    await answerQuestion("Service mode", "Change");

    await waitFor(() => expect(commands.createForm).toHaveBeenCalledOnce());
    expect(commands.createForm.mock.calls[0]?.[1]).toEqual(CONFIRMATION);
  });

  it("is not added after Cancel, and the text stays", async () => {
    const user = show({ serviceMode: true });
    await save(user);

    await answerQuestion("Service mode", "Cancel");

    expect(textbox(/^Title/)).toHaveValue("Website");
    expect(commands.createForm).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
  });
});
